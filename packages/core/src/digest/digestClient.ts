import type { SupabaseClient } from '@supabase/supabase-js'
import { unwrap } from '../lib/supabaseError'

/** One member's daily expiry digest choices. */
export interface DigestSettings {
  enabled: boolean
  /** 0 to 23, in `timeZone`. */
  sendHour: number
  /** An IANA name such as 'America/New_York'. */
  timeZone: string
}

/** What a browser hands back when it allows push: where to send, and the keys. */
export interface BrowserPushSubscription {
  endpoint: string
  p256dh: string
  auth: string
}

export interface DigestClient {
  /** The signed-in member's settings, or null before they have saved any. */
  settings(): Promise<DigestSettings | null>
  save(settings: DigestSettings): Promise<void>
  /** Remembers this browser for the digest, taking it over from anyone else who used it. */
  savePushSubscription(subscription: BrowserPushSubscription): Promise<void>
  /** Remembers this phone (the iOS app's push token) for the digest, taking it over from anyone else who used it. */
  saveDeviceToken(token: string): Promise<void>
  /** Stops the digest on this phone. The member's other phones keep getting it. */
  removeDeviceToken(token: string): Promise<void>
}

export function supabaseDigestClient(client: SupabaseClient): DigestClient {
  return {
    async settings() {
      return unwrap<DigestSettings | null>(
        await client
          .from('digest_settings')
          .select('enabled, sendHour:send_hour, timeZone:time_zone')
          .maybeSingle(),
      )
    },
    async save({ enabled, sendHour, timeZone }) {
      unwrap(
        await client
          .from('digest_settings')
          .upsert({ enabled, send_hour: sendHour, time_zone: timeZone }, { onConflict: 'user_id' }),
      )
    },
    async savePushSubscription({ endpoint, p256dh, auth }) {
      unwrap(await client.rpc('save_push_subscription', { endpoint, p256dh, auth }))
    },
    async saveDeviceToken(token) {
      unwrap(await client.rpc('save_device_token', { token }))
    },
    async removeDeviceToken(token) {
      unwrap(await client.from('device_tokens').delete().eq('token', token))
    },
  }
}
