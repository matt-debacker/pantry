// Supabase Edge Function (Deno): the daily expiry digest (#10).
// Supabase Cron calls it every hour; each member gets at most one digest a day,
// at the hour they chose. See docs/supabase-setup.md for the secrets and schedule.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { handleDigest, type Deps, type DueDigest, type PushTarget } from './handler.ts'
import { apnsConfigFromEnv, createApnsSender } from './apns.ts'

const env = (name: string) => Deno.env.get(name) ?? ''

const supabase = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false },
})

// Without the APNs secrets no pushes go out, and iPhone tokens are left alone.
const apnsConfig = apnsConfigFromEnv(env)
const sendApns = apnsConfig ? createApnsSender(apnsConfig) : null
if (!sendApns) console.error('The APNs secrets are missing or incomplete, so no pushes are sent')

function unwrap<T>({ data, error }: { data: T | null; error: unknown }): T {
  if (error) throw error
  return data as T
}

const deps: Deps = {
  claimDueDigests: async () => unwrap<DueDigest[]>(await supabase.rpc('claim_due_digests')) ?? [],
  pushTargets: async (userIds) => {
    if (!sendApns) return []
    return (
      unwrap<PushTarget[]>(
        await supabase.from('device_tokens').select('token, user_id').in('user_id', userIds),
      ) ?? []
    )
  },
  sendPush: async (target, message) =>
    sendApns ? await sendApns(target.token, message) : 'rejected',
  removePushTargets: async (tokens) => {
    unwrap(await supabase.from('device_tokens').delete().in('token', tokens))
  },
  releaseDigest: async (digest) => {
    unwrap(
      await supabase.rpc('release_digest', {
        member: digest.user_id,
        local_date: digest.local_date,
      }),
    )
  },
}

Deno.serve((request) => handleDigest(request, deps))
