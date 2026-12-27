import type { SupabaseClient } from '@supabase/supabase-js'
import { unwrap } from '../lib/supabaseError'

export interface Member {
  userId: string
  displayName: string
}

export interface Invite {
  id: string
  code: string
  createdBy: string | null
  /** Who it was sent to, or null for a link anyone can use. */
  invitedEmail: string | null
  expiresAt: string
}

/** Renaming, members, invites and leaving for one household. */
export interface HouseholdSettingsClient {
  /** Saves a trimmed name of 1 to 100 characters. */
  rename(householdId: string, name: string): Promise<void>
  members(householdId: string): Promise<Member[]>
  /** Invites that are not yet used, cancelled or expired. */
  invites(householdId: string): Promise<Invite[]>
  createInvite(householdId: string): Promise<Invite>
  /**
   * Invites whoever has an account with this email, and notifies them. The invite looks the
   * same when nobody does, so the inviter can't find out who has an account.
   */
  inviteByEmail(householdId: string, email: string): Promise<Invite>
  cancelInvite(inviteId: string): Promise<void>
  leave(householdId: string): Promise<void>
  /**
   * Calls back when invites change; an accepted invite means someone joined.
   * Members aren't sent live (see the migration), so callers also re-check on focus.
   * Returns an unsubscribe function.
   */
  subscribe(householdId: string, onChange: () => void): () => void
}

// Aliased so rows come back already shaped as `Invite`.
const INVITE_COLUMNS =
  'id, code, createdBy:created_by, invitedEmail:invited_email, expiresAt:expires_at'

export function supabaseHouseholdSettingsClient(client: SupabaseClient): HouseholdSettingsClient {
  return {
    async rename(householdId, name) {
      // Select the row back so a rename that row-level security blocks fails loudly.
      unwrap(
        await client
          .from('households')
          .update({ name: name.trim() })
          .eq('id', householdId)
          .select('id')
          .single(),
      )
    },
    async members(householdId) {
      const rows = unwrap<{ user_id: string }[]>(
        await client
          .from('household_members')
          .select('user_id')
          .eq('household_id', householdId)
          .order('joined_at'),
      )
      const ids = rows.map((r) => r.user_id)
      // No foreign key links members to profiles, so names are a second query.
      const profiles = unwrap<{ id: string; display_name: string }[]>(
        await client.from('profiles').select('id, display_name').in('id', ids),
      )
      const names = new Map(profiles.map((p) => [p.id, p.display_name]))
      return ids.map((userId) => ({ userId, displayName: names.get(userId) ?? 'Member' }))
    },
    async invites(householdId) {
      return unwrap<Invite[]>(
        await client
          .from('household_invites')
          .select(INVITE_COLUMNS)
          .eq('household_id', householdId)
          .is('accepted_at', null)
          .is('cancelled_at', null)
          .gt('expires_at', new Date().toISOString())
          .order('created_at'),
      )
    },
    async createInvite(householdId) {
      // The function returns the whole row, so pick and alias the columns here too.
      return unwrap<Invite>(
        await client
          .rpc('create_invite', { target_household: householdId })
          .select(INVITE_COLUMNS)
          .single(),
      )
    },
    async inviteByEmail(householdId, email) {
      const invite = unwrap<Invite>(
        await client
          .rpc('invite_by_email', { target_household: householdId, email: email.trim() })
          .select(INVITE_COLUMNS)
          .single(),
      )
      // Pushes the invite. If it fails, the person still sees it in the app.
      void client.functions.invoke('send-notifications').catch(() => {})
      return invite
    },
    async cancelInvite(inviteId) {
      unwrap(await client.rpc('cancel_invite', { invite_id: inviteId }))
    },
    async leave(householdId) {
      unwrap(await client.rpc('leave_household', { target_household: householdId }))
    },
    subscribe(householdId, onChange) {
      const channel = client
        .channel(`household-settings:${householdId}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'household_invites',
            filter: `household_id=eq.${householdId}`,
          },
          onChange,
        )
        .subscribe()
      return () => {
        void client.removeChannel(channel)
      }
    },
  }
}
