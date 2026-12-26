// Supabase Edge Function (Deno): recipe suggestions from Claude (#76).
// The app calls it with its pantry and the top of its ranked recipes; it answers
// { suggestions } or { error }. See docs/supabase-setup.md for the API key.
import { createClient } from '@supabase/supabase-js'
import { createGenerateStructured, type Effort } from '../_shared/ai.ts'
import { handleSuggest, type Deps } from './handler.ts'

const env = (name: string) => Deno.env.get(name) ?? ''

// Without the key every call fails and the app keeps showing its own ranking.
if (!env('ANTHROPIC_API_KEY')) console.error('ANTHROPIC_API_KEY is not set')

const EFFORTS: Effort[] = ['low', 'medium', 'high']
/** AI calls a household can make in 24 hours. */
const DEFAULT_DAILY_CAP = 50

/** The AI_EFFORT secret, or low when it isn't one of the levels. */
function effortFromEnv(): Effort {
  const set = env('AI_EFFORT')
  const effort = EFFORTS.find((known) => known === set)
  if (set && !effort) console.error(`AI_EFFORT must be one of ${EFFORTS.join(', ')}; using low`)
  return effort ?? 'low'
}

/** The AI_DAILY_CAP secret, or the default when it isn't a whole number. 0 means no calls. */
function dailyCapFromEnv(): number {
  const set = env('AI_DAILY_CAP').trim()
  if (/^\d{1,6}$/.test(set)) return Number(set)
  if (set) console.error(`AI_DAILY_CAP must be a whole number; using ${DEFAULT_DAILY_CAP}`)
  return DEFAULT_DAILY_CAP
}

const dailyCap = dailyCapFromEnv()

const supabase = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false },
})

const deps: Deps = {
  model: env('AI_MODEL') || 'claude-haiku-5-5',
  effort: effortFromEnv(),
  generate: createGenerateStructured(env('ANTHROPIC_API_KEY') || 'not-set'),
  userIdFor: async (authorization) => {
    const { data, error } = await supabase.auth.getUser(authorization.replace(/^Bearer\s+/i, ''))
    // A refused token has a 4xx status; anything else means Auth couldn't be asked.
    if (error && !(error.status && error.status < 500)) throw error
    return data.user?.id ?? null
  },
  startCall: async (userId) => {
    const { data, error } = await supabase
      .rpc('start_ai_call', {
        member: userId,
        daily_cap: dailyCap,
      })
      .single<{ call_id: string; refused: 'no_household' | 'ai_off' | 'daily_cap' | null }>()
    if (error) throw error
    return data.refused ? { refused: data.refused } : { callId: data.call_id }
  },
  finishCall: async (callId, record) => {
    const { error } = await supabase
      .from('ai_calls')
      .update({
        model: record.model,
        effort: record.effort,
        input_tokens: record.inputTokens,
        output_tokens: record.outputTokens,
        latency_ms: record.latencyMs,
        stop_reason: record.stopReason,
        outcome: record.outcome,
      })
      .eq('id', callId)
    if (error) throw error
  },
}

Deno.serve((request) => handleSuggest(request, deps))
