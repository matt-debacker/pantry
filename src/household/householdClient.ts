import type { SupabaseClient } from '@supabase/supabase-js'

export interface Household {
  id: string
  name: string
}

/** Looks up and creates the signed-in person's household. */
export interface HouseholdClient {
  /** The household this person belongs to, or null before they've made one. */
  current(): Promise<Household | null>
  create(name: string): Promise<Household>
}

function check<T>({ data, error }: { data: T | null; error: unknown }): T {
  if (error) throw error
  return data as T
}

export function supabaseHouseholdClient(client: SupabaseClient): HouseholdClient {
  return {
    async current() {
      // Row-level security returns only households this person is a member of.
      const rows = check<Household[]>(
        await client.from('households').select('id, name').order('created_at').limit(1),
      )
      return rows[0] ?? null
    },
    async create(name) {
      const row = check<Household>(
        await client.rpc('create_household', { household_name: name }).single(),
      )
      return { id: row.id, name: row.name }
    },
  }
}
