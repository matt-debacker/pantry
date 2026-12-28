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
}

/**
 * - refusal: the model declined
 * - truncated: the reply was cut off
 * - invalid: the reply doesn't fit the schema
 * - timeout: no reply in time
 * - unreachable: the API couldn't be reached, or was busy after the SDK's retries
 * - rejected: the API turned the request down, such as a bad key or no credit
 */
export type AiFailure = 'refusal' | 'truncated' | 'invalid' | 'timeout' | 'unreachable' | 'rejected'

/** What a call cost and how it ended. Tokens and stop reason are null when no reply came back. */
export interface CallStats {
  model: string
  effort: Effort
  inputTokens: number | null
  outputTokens: number | null
  latencyMs: number
  stopReason: string | null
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
  }) => {
    const startedAt = Date.now()
    let message: Anthropic.Message | null = null
    const stats = (): CallStats => ({
      model,
      effort,
      inputTokens: message?.usage.input_tokens ?? null,
      outputTokens: message?.usage.output_tokens ?? null,
      latencyMs: Date.now() - startedAt,
      stopReason: message?.stop_reason ?? null,
    })

    try {
      // create, not parse: parse throws on a cut-off reply, which would hide the
      // stop reason and the tokens it cost.
      message = await client.messages.create(
        {
          model,
          max_tokens: maxTokens,
          system,
          messages: [{ role: 'user', content: userContent(input, photos) }],
          output_config: { effort, format: zodOutputFormat(schema) },
        },
        { signal: AbortSignal.timeout(timeoutMs) },
      )
    } catch (error) {
      const failure = failureOf(error)
      // The type and status say what to fix (401 is the key, 400 can be no credit).
      const { name, status, type } = error as { name?: string; status?: number; type?: string }
      console.error('AI call failed', { failure, name, status, type })
      return { failure, stats: stats() }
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
