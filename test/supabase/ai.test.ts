// @vitest-environment node
import { z } from 'zod'
import { createGenerateStructured } from '../../supabase/functions/_shared/ai'

const schema = z.object({ dish: z.string().max(10) })

const message = (text: string | null, stop_reason = 'end_turn') =>
  Response.json({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-haiku-5-5',
    content: [
      { type: 'thinking', thinking: '', signature: 's' },
      ...(text === null ? [] : [{ type: 'text', text }]),
    ],
    stop_reason,
    usage: { input_tokens: 1200, output_tokens: 80 },
  })

const apiError = (status: number) =>
  Response.json(
    { type: 'error', error: { type: 'some_error', message: 'No' } },
    { status, headers: { 'x-should-retry': 'false' } },
  )

/** Calls the wrapper with the real SDK over a stand-in network. */
async function generate(respond: typeof fetch, timeoutMs = 5000, photos?: string[]) {
  const fetchFn = vi.fn(respond)
  const result = await createGenerateStructured('key', { fetch: fetchFn })({
    schema,
    system: 'Be brief.',
    input: 'What now?',
    photos,
    model: 'claude-haiku-5-5',
    effort: 'low',
    timeoutMs,
  })
  return { result, fetchFn }
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('createGenerateStructured', () => {
  it('asks for the schema and returns the checked reply with what it cost', async () => {
    const { result, fetchFn } = await generate(async () => message('{"dish":"Dal"}'))
    expect(result).toEqual({
      data: { dish: 'Dal' },
      stats: {
        model: 'claude-haiku-5-5',
        effort: 'low',
        inputTokens: 1200,
        outputTokens: 80,
        latencyMs: expect.any(Number),
        stopReason: 'end_turn',
      },
    })
    const sent = JSON.parse(String(fetchFn.mock.calls[0][1]?.body))
    expect(sent).toMatchObject({
      model: 'claude-haiku-5-5',
      system: 'Be brief.',
      output_config: { effort: 'low', format: { type: 'json_schema' } },
    })
    expect(sent.output_config.format.schema.required).toEqual(['dish'])
    // Haiku 5.5 rejects non-default sampling settings.
    expect(sent).not.toHaveProperty('temperature')
  })

  it('puts photos before the text, in order', async () => {
    const { fetchFn } = await generate(async () => message('{"dish":"Dal"}'), 5000, [
      '/9j/4AAQ',
      '/9j/4BBQ',
    ])
    const sent = JSON.parse(String(fetchFn.mock.calls[0][1]?.body))
    expect(sent.messages[0].content).toEqual([
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: '/9j/4AAQ' } },
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: '/9j/4BBQ' } },
      { type: 'text', text: 'What now?' },
    ])
  })

  it.each([
    ['refusal', '{"dish":"Dal"}', 'refusal'],
    ['truncated', '{"dish":"D', 'max_tokens'],
    ['invalid', '{"dish":"Longer than ten letters"}', 'end_turn'],
    ['invalid', '{"dish":', 'end_turn'],
    ['invalid', null, 'end_turn'],
    ['invalid', '{"dish":"Dal"}', 'schema_enforcement_failed'],
  ])('reports %s and still counts the tokens', async (failure, text, stopReason) => {
    const { result } = await generate(async () => message(text, stopReason))
    expect(result).toMatchObject({ failure, stats: { stopReason, outputTokens: 80 } })
  })

  it('logs which fields did not fit, but not the reply', async () => {
    await generate(async () => message('{"dish":"Longer than ten letters"}'))
    expect(console.error).toHaveBeenCalledWith(expect.any(String), ['dish: too_big'])
  })

  it('gives up at the timeout', async () => {
    const { result } = await generate(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          )
        }),
      50,
    )
    expect(result).toMatchObject({
      failure: 'timeout',
      stats: { inputTokens: null, stopReason: null },
    })
  })

  it('reports an API it cannot reach', async () => {
    const { result } = await generate(async () => {
      throw new TypeError('network error')
    })
    expect(result).toMatchObject({ failure: 'unreachable', stats: { outputTokens: null } })
  })

  it.each([
    [529, 'unreachable'],
    [429, 'unreachable'],
    [408, 'unreachable'],
    [401, 'rejected'],
    [400, 'rejected'],
  ])('reports a %i answer as %s', async (status, failure) => {
    const { result } = await generate(async () => apiError(status))
    expect(result).toMatchObject({ failure })
  })
})
