// Sends pushes to people's browsers and iPhones, for the Edge Functions (Deno) that notify them.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import {
  ApplicationServer,
  importVapidKeys,
  PushMessageError,
  Urgency,
} from 'jsr:@negrel/webpush@0.5.0'
import { apnsConfigFromEnv, createApnsSender } from './apns.ts'
import { pushResultForStatus, type PushSender, type PushTarget } from './push.ts'
import { vapidJwks } from './vapid.ts'

const env = (name: string) => Deno.env.get(name) ?? ''

const ONE_DAY_SECONDS = 24 * 60 * 60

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

export async function createPushSender(supabase: SupabaseClient): Promise<PushSender> {
  const pushServer = await ApplicationServer.new({
    // Push services may use this to reach whoever runs the app about problems.
    contactInformation: env('VAPID_SUBJECT') || 'https://github.com/matt-debacker/pantry',
    vapidKeys: await importVapidKeys(vapidJwks(env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'))),
  })

  // Optional: without the APNs secrets, iPhone tokens are left alone and only web push is sent.
  const apnsConfig = apnsConfigFromEnv(env)
  const sendApns = apnsConfig ? createApnsSender(apnsConfig) : null

  return {
    pushTargets: async (userIds) => {
      const [web, phones] = await Promise.all([
        supabase
          .from('push_subscriptions')
          .select('endpoint, user_id, p256dh, auth')
          .in('user_id', userIds),
        // Without APNs set up there is nothing to send iPhone tokens with, so don't count them.
        sendApns
          ? supabase.from('device_tokens').select('token, user_id').in('user_id', userIds)
          : { data: [], error: null },
      ])
      return [
        ...(unwrap<PushTarget[]>(web) ?? []),
        ...(unwrap<{ token: string; user_id: string }[]>(phones) ?? []).map(
          ({ token, user_id }): PushTarget => ({
            endpoint: token,
            user_id,
            p256dh: '',
            auth: '',
            kind: 'apns',
          }),
        ),
      ]
    },
    sendPush: async (target, message) => {
      if (target.kind === 'apns') {
        if (!sendApns) return 'rejected'
        return sendApns(target.endpoint, message)
      }
      const subscriber = pushServer.subscribe({
        endpoint: target.endpoint,
        keys: { p256dh: target.p256dh, auth: target.auth },
      })
      try {
        await subscriber.pushTextMessage(JSON.stringify(message), {
          urgency: Urgency.Normal,
          ttl: ONE_DAY_SECONDS,
          topic: message.topic,
        })
        return 'sent'
      } catch (error) {
        if (error instanceof PushMessageError) {
          const result = pushResultForStatus(error.response.status)
          if (result !== 'gone') console.error('push refused', error.response.status)
          return result
        }
        console.error('push failed', String(error))
        return 'failed'
      }
    },
    removePushTargets: async (endpoints) => {
      // An address is either a web endpoint or an iPhone token, never both, so clear both tables.
      unwrap(await supabase.from('push_subscriptions').delete().in('endpoint', endpoints))
      unwrap(await supabase.from('device_tokens').delete().in('token', endpoints))
    },
  }
}
