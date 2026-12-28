// @vitest-environment node
import { z } from 'zod'
import {
  createGenerateStructured,
  defineTool,
  MAX_TOOL_CALLS,
  MAX_TOOL_RESULT_CHARS,
  type Tool,
} from '../../supabase/functions/_shared/ai'

const schema = z.object({ dish: z.string() })

const reply = (stop_reason: string, content: object[]) =>
  Response.json({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-haiku-5-5',
    content,
    stop_reason,
    usage: { input_tokens: 100, output_tokens: 10 },
  })
const thinking = { type: 'thinking', thinking: '', signature: 's' }
const ask = (name: string, input: unknown, id = 'call_1') => ({
  type: 'tool_use',
  id,
  name,
  input,
})
const answer = () => reply('end_turn', [{ type: 'text', text: '{"dish":"Dal"}' }])

const lookUp = defineTool({
  name: 'look_up',
  description: 'Looks a food up.',
  input: z.strictObject({ food: z.string().max(10) }),
  run: ({ food }) => ({ food, amount: '1 kg' }),
})

/** Runs the wrapper with tools, answering each API request with the next reply. */
async function generate(replies: Response[], tools: Tool[] = [lookUp]) {
  const sent: { messages: { role: string; content: unknown }[]; tools: unknown }[] = []
  const fetchFn: typeof fetch = async (_url, init) => {
    sent.push(JSON.parse(String(init?.body)))
    return replies.shift()!
  }
  const result = await createGenerateStructured('key', { fetch: fetchFn })({
    schema,
    system: 'Be brief.',
    input: 'What now?',
    model: 'claude-haiku-5-5',
    effort: 'low',
    timeoutMs: 5000,
    tools,
  })
  return { result, sent }
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('createGenerateStructured with tools', () => {
  it('looks up what Claude asks for, sends it back and returns the reply', async () => {
    const turn = [thinking, ask('look_up', { food: 'rice' })]
    const { result, sent } = await generate([reply('tool_use', turn), answer()])

    expect(result).toMatchObject({
      data: { dish: 'Dal' },
      stats: {
        inputTokens: 200,
        outputTokens: 20,
        stopReason: 'end_turn',
        toolCalls: [{ name: 'look_up', inputChars: 15, latencyMs: expect.any(Number) }],
      },
    })
    expect(sent[0].tools).toMatchObject([
      { name: 'look_up', strict: true, input_schema: { additionalProperties: false } },
    ])
    // Claude's turn goes back as it came, followed by the results.
    expect(sent[1].messages.slice(1)).toEqual([
      { role: 'assistant', content: turn },
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'call_1',
            content: '{"food":"rice","amount":"1 kg"}',
            is_error: false,
          },
        ],
      },
    ])
  })

  it('tells Claude about a bad request without running anything', async () => {
    const run = vi.fn()
    const { result, sent } = await generate(
      [
        reply('tool_use', [
          ask('look_up', { food: 'far too long a name' }, 'a'),
          ask('delete_pantry', {}, 'b'),
        ]),
        answer(),
      ],
      [{ ...lookUp, run }],
    )
    expect(run).not.toHaveBeenCalled()
    expect(sent[1].messages[2].content).toMatchObject([
      { tool_use_id: 'a', content: 'Invalid arguments.', is_error: true },
      { tool_use_id: 'b', content: 'No such tool.', is_error: true },
    ])
    expect(result.stats.toolCalls?.map((call) => call.name)).toEqual(['look_up', 'unknown'])
  })

  it('tells Claude when a tool throws, and carries on', async () => {
    const broken = {
      ...lookUp,
      run: () => {
        throw new Error('secret detail')
      },
    }
    const { result, sent } = await generate(
      [reply('tool_use', [ask('look_up', { food: 'rice' })]), answer()],
      [broken],
    )
    expect(sent[1].messages[2].content).toMatchObject([
      { content: 'The tool failed.', is_error: true },
    ])
    expect(result).toMatchObject({ data: { dish: 'Dal' } })
  })

  it('gives up when Claude asks for too many look-ups', async () => {
    const calls = Array.from({ length: MAX_TOOL_CALLS + 1 }, (_, i) =>
      ask('look_up', { food: 'rice' }, `call_${i}`),
    )
    const { result, sent } = await generate([reply('tool_use', calls)])
    expect(result).toMatchObject({ failure: 'tool_limit', stats: { inputTokens: 100 } })
    expect(sent).toHaveLength(1)
  })

  it('gives up rather than send a result that is too big', async () => {
    const huge = { ...lookUp, run: () => 'x'.repeat(MAX_TOOL_RESULT_CHARS) }
    const { result, sent } = await generate(
      [reply('tool_use', [ask('look_up', { food: 'rice' })])],
      [huge],
    )
    expect(result).toMatchObject({ failure: 'tool_limit' })
    expect(sent).toHaveLength(1)
  })

  it('does not run tools from a reply that was cut off', async () => {
    const run = vi.fn()
    const { result } = await generate(
      [reply('max_tokens', [ask('look_up', { food: 'rice' })])],
      [{ ...lookUp, run }],
    )
    expect(result).toMatchObject({ failure: 'truncated' })
    expect(run).not.toHaveBeenCalled()
  })
})
