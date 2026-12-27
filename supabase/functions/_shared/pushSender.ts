// Sends pushes to people's iPhones, for the Edge Functions (Deno) that notify them.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { apnsConfigFromEnv, createApnsSender } from './apns.ts'
import type { PushSender, PushTarget } from './push.ts'

const env = (name: string) => Deno.env.get(name) ?? ''

/** Returns the result's data, or throws its error. */
export function unwrap<T>({ data, error }: { data: T | null; error: unknown }): T {
  if (error) throw error
  return data as T
}

/** The database with full access, past row-level security. */
export const adminClient = () =>
  createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false },
  })

export function createPushSender(supabase: SupabaseClient): PushSender {
  // Without the APNs secrets no pushes go out, and iPhone tokens are left alone.
  const apnsConfig = apnsConfigFromEnv(env)
  const sendApns = apnsConfig ? createApnsSender(apnsConfig) : null
  if (!sendApns) console.error('The APNs secrets are missing or incomplete, so no pushes are sent')

  return {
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
  }
}
