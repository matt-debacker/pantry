import type { SupabaseClient } from '@supabase/supabase-js'
import { unwrap } from '../lib/supabaseError'

export interface Household {
  id: string
  name: string
}

/** Looks up and creates the signed-in person's household. */
export interface HouseholdClient {
  /** The household this person belongs to, or null before they've made one. */
  current(): Promise<Household | null>
  create(name: string): Promise<Household>
  /** Calls back when any household or membership changes. Returns an unsubscribe function. */
  subscribe?(onChange: () => void): () => void
}

export function supabaseHouseholdClient(client: SupabaseClient): HouseholdClient {
  return {
    async current() {
      // Row-level security returns only households this person is a member of.
      const rows = unwrap<Household[]>(
        await client.from('households').select('id, name').order('created_at').limit(1),
      )
      return rows[0] ?? null
    },
    async create(name) {
      const row = unwrap<Household>(
        await client.rpc('create_household', { household_name: name }).single(),
      )
      return { id: row.id, name: row.name }
    },
    subscribe(onChange) {
      const channel = client
        .channel('household-membership')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'household_members' },
          onChange,
        )
        .on('postgres_changes', { event: '*', schema: 'public', table: 'households' }, onChange)
        .subscribe()
      return () => {
        void client.removeChannel(channel)
      }
    },
  }
}
