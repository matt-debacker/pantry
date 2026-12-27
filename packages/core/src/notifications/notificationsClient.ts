import type { SupabaseClient } from '@supabase/supabase-js'
import type { Location } from '../inventory/types'
import { unwrap } from '../lib/supabaseError'

/** A batch on a digest, as it was when the digest was sent. */
export interface DigestItem {
  name: string
  brand: string | null
  /** YYYY-MM-DD */
  expiryDate: string
  location: Location
  quantity: number
  unit: string
}

/** One day's expiry digest, kept for the Notifications screen. */
export interface AppNotification {
  id: string
  /** The day it was sent, in the member's own time zone (YYYY-MM-DD). */
  localDate: string
  items: DigestItem[]
  read: boolean
}

export interface NotificationsClient {
  /** The signed-in member's notifications, newest first. */
  list(): Promise<AppNotification[]>
  markRead(ids: string[]): Promise<void>
}

interface NotificationRow {
  id: string
  source_key: string
  data: { items: (Omit<DigestItem, 'expiryDate'> & { expiry_date: string })[] }
  read_at: string | null
}

export function supabaseNotificationsClient(client: SupabaseClient): NotificationsClient {
  return {
    async list() {
      const rows = unwrap<NotificationRow[]>(
        await client
          .from('notifications')
          .select('id, source_key, data, read_at')
          // An older app must not choke on kinds added later.
          .eq('kind', 'expiry_digest')
          .order('created_at', { ascending: false }),
      )
      return rows.map((row) => ({
        id: row.id,
        localDate: row.source_key,
        items: row.data.items.map(({ expiry_date, ...item }) => ({
          ...item,
          expiryDate: expiry_date,
        })),
        read: row.read_at !== null,
      }))
    },
    async markRead(ids) {
      unwrap(
        await client
          .from('notifications')
          .update({ read_at: new Date().toISOString() })
          .in('id', ids)
          .is('read_at', null),
      )
    },
  }
}
