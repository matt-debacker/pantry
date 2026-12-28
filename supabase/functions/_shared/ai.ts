// The only file that knows which AI provider the app uses. To change provider,
// replace this file and keep generateStructured's contract.
import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import type { z } from 'zod'

export type Effort = 'low' | 'medium' | 'high'

export interface StructuredRequest<Schema extends z.ZodType> {
  /** The shape of the reply. */
  schema: Schema
  system: string
  input: string
  /** JPEGs to look at, as base64, in order. */
  photos?: string[]
  model: string
  effort: Effort
  /** For the whole call, retries included. */
  timeoutMs: number
  /** Room for the model's thinking as well as the reply; both count. */
  maxTokens?: number
  /** Things Claude may look up before it replies. Each look-up round is another API call. */
  tools?: Tool[]
}

/** A read-only look-up Claude can ask for. Make one with defineTool. */
export interface Tool {
  name: string
  description: string
  /** What Claude's arguments must look like; they are checked before `run`. */
  input: z.ZodType
  run: (input: unknown) => unknown
}

/** A Tool whose `run` is typed by its input schema. */
export const defineTool = <Input extends z.ZodType>(
  tool: Omit<Tool, 'input' | 'run'> & { input: Input; run: (input: z.infer<Input>) => unknown },
): Tool => tool as Tool

/** Limits on the tool loop; going over either is a 'tool_limit' failure. */
export const MAX_TOOL_CALLS = 8
export const MAX_TOOL_RESULT_CHARS = 12_000

/** One look-up, for the log: sizes and time, never what was in it. */
export interface ToolCallStats {
  name: string
  inputChars: number
  outputChars: number
  latencyMs: number
}

/**
 * - refusal: the model declined
 * - truncated: the reply was cut off
 * - invalid: the reply doesn't fit the schema
 * - timeout: no reply in time
 * - tool_limit: Claude asked for too many look-ups, or one answered with too much
 * - unreachable: the API couldn't be reached, or was busy after the SDK's retries
 * - rejected: the API turned the request down, such as a bad key or no credit
 */
export type AiFailure =
  'refusal' | 'truncated' | 'invalid' | 'timeout' | 'tool_limit' | 'unreachable' | 'rejected'

/** What a call cost and how it ended. Tokens and stop reason are null when no reply came back. */
export interface CallStats {
  model: string
  effort: Effort
  inputTokens: number | null
  outputTokens: number | null
  latencyMs: number
  stopReason: string | null
  /** Set when tools were offered. Tokens and latency above cover every round. */
  toolCalls?: ToolCallStats[]
}

export type StructuredResult<T> =
  { data: T; stats: CallStats } | { failure: AiFailure; stats: CallStats }

export type GenerateStructured = <Schema extends z.ZodType>(
  request: StructuredRequest<Schema>,
) => Promise<StructuredResult<z.infer<Schema>>>

const DEFAULT_MAX_TOKENS = 8000

function failureOf(error: unknown): AiFailure {
  // Our own timeout aborts the request. The SDK's connection timeout error is a connection error.
  if (error instanceof Anthropic.APIUserAbortError) return 'timeout'
  if (error instanceof Anthropic.APIConnectionTimeoutError) return 'timeout'
  // 408, 409, 429 and 5xx pass with time, and the SDK has already retried them. Any
  // other status means the request itself was turned down.
  const status = error instanceof Anthropic.APIError ? error.status : undefined
  const passing = status === undefined || status >= 500 || [408, 409, 429].includes(status)
  return passing ? 'unreachable' : 'rejected'
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** The message to Claude. Photos go first, which is where it reads them best. */
function userContent(input: string, photos: string[]): Anthropic.MessageParam['content'] {
  if (photos.length === 0) return input
  return [
    ...photos.map((data) => ({
      type: 'image' as const,
      source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data },
    })),
    { type: 'text', text: input },
  ]
}

/** A tool as the API takes it. Strict makes Claude's arguments follow the schema. */
function toolParam({ name, description, input }: Tool): Anthropic.Tool {
  // The SDK's helper drops the limits the API's schemas don't support; Zod still checks them.
  const { schema } = zodOutputFormat(input)
  return { name, description, strict: true, input_schema: schema as Anthropic.Tool.InputSchema }
}

/** Runs one tool Claude asked for. A mistake in the request goes back to Claude to fix. */
async function runTool(
  tools: Tool[],
  call: Anthropic.ToolUseBlock,
): Promise<{ result: Anthropic.ToolResultBlockParam; stats: ToolCallStats }> {
  const startedAt = Date.now()
  const tool = tools.find(({ name }) => name === call.name)
  // Claude's arguments are untrusted input, so they are checked even though the tool is strict.
  const args = tool?.input.safeParse(call.input)
  let content = tool ? 'Invalid arguments.' : 'No such tool.'
  let failed = !args?.success
  if (args?.success) {
    try {
      content = JSON.stringify(await tool!.run(args.data))
    } catch (error) {
      // Claude hears that it failed; the details stay in our own log.
      console.error('AI tool failed', call.name, error)
      content = 'The tool failed.'
      failed = true
    }
  }
  return {
    result: { type: 'tool_result', tool_use_id: call.id, content, is_error: failed },
    stats: {
      // A name that isn't a tool is Claude's own text, so it stays out of the log.
      name: tool?.name ?? 'unknown',
      inputChars: JSON.stringify(call.input).length,
      outputChars: content.length,
      latencyMs: Date.now() - startedAt,
    },
  }
}

/** Sets up calls to Claude with this API key. `fetch` is passed in by tests. */
export function createGenerateStructured(
  apiKey: string,
  options: { fetch?: typeof fetch } = {},
): GenerateStructured {
  const client = new Anthropic({ apiKey, ...options })

  return async ({
    schema,
    system,
    input,
    photos = [],
    model,
    effort,
    timeoutMs,
    maxTokens = DEFAULT_MAX_TOKENS,
    tools,
  }) => {
    const startedAt = Date.now()
    // One time limit for all the rounds together.
    const signal = AbortSignal.timeout(timeoutMs)
    const messages: Anthropic.MessageParam[] = [
      { role: 'user', content: userContent(input, photos) },
    ]
    const toolCalls: ToolCallStats[] = []
    let message: Anthropic.Message | null = null
    let inputTokens: number | null = null
    let outputTokens: number | null = null
    const stats = (): CallStats => ({
      model,
      effort,
      inputTokens,
      outputTokens,
      latencyMs: Date.now() - startedAt,
      stopReason: message?.stop_reason ?? null,
      ...(tools && { toolCalls }),
    })

    // Without tools this goes round once. With them: Claude asks, we look up and send
    // the results back, until it replies.
    for (;;) {
      try {
        // create, not parse: parse throws on a cut-off reply, which would hide the
        // stop reason and the tokens it cost.
        message = await client.messages.create(
          {
            model,
            max_tokens: maxTokens,
            system,
            messages,
            ...(tools && { tools: tools.map(toolParam) }),
            output_config: { effort, format: zodOutputFormat(schema) },
          },
          { signal },
        )
      } catch (error) {
        const failure = failureOf(error)
        // The type and status say what to fix (401 is the key, 400 can be no credit).
        const { name, status, type } = error as { name?: string; status?: number; type?: string }
        console.error('AI call failed', { failure, name, status, type })
        return { failure, stats: stats() }
      }
      inputTokens = (inputTokens ?? 0) + message.usage.input_tokens
      outputTokens = (outputTokens ?? 0) + message.usage.output_tokens
      // Only this stop reason means the tool requests are complete and safe to run.
      if (!tools || message.stop_reason !== 'tool_use') break

      const calls = message.content.filter((block) => block.type === 'tool_use')
      if (calls.length === 0) break
      if (toolCalls.length + calls.length > MAX_TOOL_CALLS)
        return { failure: 'tool_limit', stats: stats() }
      const done = await Promise.all(calls.map((call) => runTool(tools, call)))
      toolCalls.push(...done.map((one) => one.stats))
      if (done.some((one) => one.stats.outputChars > MAX_TOOL_RESULT_CHARS))
        return { failure: 'tool_limit', stats: stats() }
      // Claude's turn goes back unchanged (thinking included), then all the results at once.
      messages.push(
        { role: 'assistant', content: message.content },
        { role: 'user', content: done.map((one) => one.result) },
      )
    }

    if (message.stop_reason === 'refusal') return { failure: 'refusal', stats: stats() }
    if (message.stop_reason === 'max_tokens') return { failure: 'truncated', stats: stats() }
    // A reply can start with thinking blocks, so look for the text.
    const text = message.content.find((block) => block.type === 'text')?.text
    if (message.stop_reason !== 'end_turn' || text === undefined)
      return { failure: 'invalid', stats: stats() }
    const parsed = schema.safeParse(parseJson(text))
    if (parsed.success) return { data: parsed.data, stats: stats() }
    // Which fields and limits failed, but not what the reply said.
    console.error(
      'AI reply does not fit the schema',
      parsed.error.issues.slice(0, 5).map(({ path, code }) => `${path.join('.')}: ${code}`),
    )
    return { failure: 'invalid', stats: stats() }
  }
}
