import type { AiFailure, CallStats, Effort, GenerateStructured } from '../_shared/ai.ts'
import {
  suggestionsSchema,
  suggestRequestSchema,
  type SuggestError,
  type Suggestions,
} from '../_shared/suggestions.ts'
import { suggestInput, SYSTEM_PROMPT } from './prompt.ts'

export type SuggestResponse = Suggestions | { error: SuggestError }

/** How a call ended, for the log. */
export type CallRecord = CallStats & { outcome: 'passed' | AiFailure }

export interface Deps {
  /** The signed-in user the Authorization header belongs to, or null. */
  userIdFor: (authorization: string) => Promise<string | null>
  /** Checks the household, its setting and the daily cap, and logs the call's start. */
  startCall: (
    userId: string,
  ) => Promise<{ callId: string } | { refused: 'no_household' | 'ai_off' | 'daily_cap' }>
  finishCall: (callId: string, record: CallRecord) => Promise<void>
  generate: GenerateStructured
  model: string
  effort: Effort
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const STATUS: Record<SuggestError, number> = {
  invalid_request: 400,
  signed_out: 401,
  no_household: 403,
  ai_off: 403,
  daily_cap: 429,
  unavailable: 502,
}

const MAX_BODY_CHARS = 200_000
/** The app gives up a little later than this, so it hears about a timeout. */
const TIMEOUT_MS = 20_000

function reply(body: SuggestResponse): Response {
  return new Response(JSON.stringify(body), {
    status: 'error' in body ? STATUS[body.error] : 200,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** Handles POST SuggestRequest: asks Claude about the shortlist, or says why it couldn't. */
export async function handleSuggest(request: Request, deps: Deps): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS })
  try {
    return reply(await suggest(request, deps))
  } catch (error) {
    // Supabase itself couldn't be reached.
    console.error('suggest-recipes failed', error)
    return reply({ error: 'unavailable' })
  }
}

async function suggest(request: Request, deps: Deps): Promise<SuggestResponse> {
  const authorization = request.headers.get('Authorization')
  const userId = authorization ? await deps.userIdFor(authorization) : null
  if (!userId) return { error: 'signed_out' }

  // Turned away before reading when it says it's too big; checked again once read.
  if (Number(request.headers.get('Content-Length')) > MAX_BODY_CHARS * 4)
    return { error: 'invalid_request' }
  const text = await request.text()
  const body =
    text.length <= MAX_BODY_CHARS ? suggestRequestSchema.safeParse(parseJson(text)) : null
  if (!body?.success) return { error: 'invalid_request' }

  const call = await deps.startCall(userId)
  if ('refused' in call) return { error: call.refused }

  const result = await deps.generate({
    schema: suggestionsSchema,
    system: SYSTEM_PROMPT,
    input: suggestInput(body.data),
    model: deps.model,
    effort: deps.effort,
    timeoutMs: TIMEOUT_MS,
  })
  const outcome = 'failure' in result ? result.failure : 'passed'
  // Losing a log line shouldn't lose the suggestions.
  await deps
    .finishCall(call.callId, { ...result.stats, outcome })
    .catch((error: unknown) => console.error('could not log the AI call', error))

  return 'failure' in result ? { error: 'unavailable' } : result.data
}
