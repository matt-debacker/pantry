import type { SupabaseClient } from '@supabase/supabase-js'
import { unwrap } from '../lib/supabaseError'

/** Something the app told the member, for the Notifications screen. */
export type AppNotification = { id: string; read: boolean } & (
  | {
      kind: 'household_invite'
      householdName: string
      /** Null when the inviter's name is gone. */
      invitedBy: string | null
      code: string
      expiresAt: string
    }
  | { kind: 'member_joined'; name: string; householdName: string; joinedAt: string }
)

export interface NotificationsClient {
  /** The signed-in member's notifications, newest first, without invites that have expired. */
  list(): Promise<AppNotification[]>
  markRead(ids: string[]): Promise<void>
  remove(id: string): Promise<void>
}

type NotificationRow = {
  id: string
  created_at: string
  read_at: string | null
} & (
  | {
      kind: 'household_invite'
      data: { household_name: string; invited_by: string | null; code: string; expires_at: string }
    }
  | { kind: 'member_joined'; data: { name: string; household_name: string } }
)

function toNotification(row: NotificationRow): AppNotification {
  const common = { id: row.id, read: row.read_at !== null }
  switch (row.kind) {
    case 'household_invite':
      return {
        ...common,
        kind: row.kind,
        householdName: row.data.household_name,
        invitedBy: row.data.invited_by,
        code: row.data.code,
        expiresAt: row.data.expires_at,
      }
    case 'member_joined':
      return {
        ...common,
        kind: row.kind,
        name: row.data.name,
        householdName: row.data.household_name,
        joinedAt: row.created_at,
      }
  }
}

export function supabaseNotificationsClient(client: SupabaseClient): NotificationsClient {
  return {
    async list() {
      const rows = unwrap<NotificationRow[]>(
        await client
          .from('notifications')
          .select('id, kind, data, created_at, read_at')
          // An older app must not choke on kinds added later. The server also keeps each
          // digest's list, for older builds; this app shows the food on the Pantry page instead.
          .in('kind', ['household_invite', 'member_joined'])
          .order('created_at', { ascending: false }),
      )
      return rows
        .map(toNotification)
        .filter((n) => n.kind !== 'household_invite' || Date.parse(n.expiresAt) > Date.now())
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
    async remove(id) {
      unwrap(await client.from('notifications').delete().eq('id', id))
    },
  }
}
