// What every function that asks Claude has in common: who may call, the household's setting and
// daily cap, the log, and turning a failure into an error code.
import type { z } from 'zod'
import type { AiFailure, CallStats, Effort, GenerateStructured, StructuredRequest } from './ai.ts'
import { preflightReply, replier } from './http.ts'
import type { AiError } from './suggestions.ts'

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

/** One function's part: what the app sends and what to ask Claude. */
export interface AiTask<Body, Reply> {
  /** The function's name, for its logs. */
  name: string
  /** Unknown fields should be refused, so nothing else can be asked of Claude. */
  bodySchema: z.ZodType<Body>
  maxBodyChars: number
  ask: (
    body: Body,
  ) => Pick<
    StructuredRequest<z.ZodType<Reply>>,
    'schema' | 'system' | 'input' | 'photos' | 'maxTokens'
  >
  /** What to answer with, when it is more than Claude's reply. */
  answerWith?: (data: Reply, callId: string) => Reply
  /** How long Claude gets, when the usual time is too short. */
  timeoutMs?: number
}

const STATUS: Record<AiError, number> = {
  invalid_request: 400,
  signed_out: 401,
  no_household: 403,
  ai_off: 403,
  daily_cap: 429,
  unavailable: 502,
}

/** The app gives up a little later than this, so it hears about a timeout. */
const TIMEOUT_MS = 45_000

const reply = replier<object, AiError>(STATUS)

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** Handles a POST: asks Claude and answers with its reply, or says why it couldn't. */
export async function handleAiRequest<Body, Reply extends object>(
  request: Request,
  deps: Deps,
  task: AiTask<Body, Reply>,
): Promise<Response> {
  if (request.method === 'OPTIONS') return preflightReply()
  try {
    return reply(await answer(request, deps, task))
  } catch (error) {
    // Supabase itself couldn't be reached.
    console.error(`${task.name} failed`, error)
    return reply({ error: 'unavailable' })
  }
}

async function answer<Body, Reply extends object>(
  request: Request,
  deps: Deps,
  task: AiTask<Body, Reply>,
): Promise<Reply | { error: AiError }> {
  const authorization = request.headers.get('Authorization')
  const userId = authorization ? await deps.userIdFor(authorization) : null
  if (!userId) return { error: 'signed_out' }

  // Turned away before reading when it says it's too big; checked again once read.
  if (Number(request.headers.get('Content-Length')) > task.maxBodyChars * 4)
    return { error: 'invalid_request' }
  const text = await request.text()
  const body = text.length <= task.maxBodyChars ? task.bodySchema.safeParse(parseJson(text)) : null
  if (!body?.success) return { error: 'invalid_request' }

  const call = await deps.startCall(userId)
  if ('refused' in call) return { error: call.refused }

  const result = await deps.generate({
    ...task.ask(body.data),
    model: deps.model,
    effort: deps.effort,
    timeoutMs: task.timeoutMs ?? TIMEOUT_MS,
  })
  const outcome = 'failure' in result ? result.failure : 'passed'
  // Losing a log line shouldn't lose the reply.
  await deps
    .finishCall(call.callId, { ...result.stats, outcome })
    .catch((error: unknown) => console.error('could not log the AI call', error))

  if ('failure' in result) return { error: 'unavailable' }
  return task.answerWith?.(result.data, call.callId) ?? result.data
}
