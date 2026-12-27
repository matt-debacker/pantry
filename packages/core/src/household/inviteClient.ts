import type { SupabaseClient } from '@supabase/supabase-js'
import { unwrap } from '../lib/supabaseError'
import type { Household } from './householdClient'

export type InviteStatus = 'valid' | 'used' | 'cancelled' | 'expired'

export interface InvitePreview {
  householdName: string
  invitedBy: string | null
  status: InviteStatus
  alreadyMember: boolean
  /** The household the person would leave by joining, if any. */
  currentHouseholdName: string | null
}

/** Looks up and accepts household invite links for the signed-in person. */
export interface InviteClient {
  /** What the invite is for, or null when no invite has this code. */
  preview(code: string): Promise<InvitePreview | null>
  /** Joins the invite's household, leaving any current one, and returns it. */
  accept(code: string): Promise<Household>
}

interface PreviewRow {
  household_name: string
  invited_by: string | null
  status: InviteStatus
  already_member: boolean
  current_household_name: string | null
}

export function supabaseInviteClient(client: SupabaseClient): InviteClient {
  return {
    async preview(code) {
      const rows = unwrap<PreviewRow[]>(await client.rpc('invite_preview', { invite_code: code }))
      const row = rows?.[0]
      if (!row) return null
      return {
        householdName: row.household_name,
        invitedBy: row.invited_by,
        status: row.status,
        alreadyMember: row.already_member,
        currentHouseholdName: row.current_household_name,
      }
    },
    async accept(code) {
      const row = unwrap<Household>(
        await client.rpc('accept_invite', { invite_code: code }).single(),
      )
      // Tells the household's other members. If it fails they still see it in the app.
      void client.functions.invoke('send-notifications').catch(() => {})
      return { id: row.id, name: row.name }
    },
  }
}
