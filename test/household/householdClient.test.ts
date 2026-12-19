import type { SupabaseClient } from '@supabase/supabase-js'
import { vi } from 'vitest'
import { supabaseHouseholdClient } from '@shelftotable/core/household/householdClient'

/** A chainable stand-in for the query builder that resolves to `result`. */
function query(result: { data: unknown; error: unknown }) {
  const builder: Record<string, unknown> = {}
  for (const method of ['select', 'order', 'limit', 'single']) {
    builder[method] = vi.fn(() => builder)
  }
  builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve)
  return builder
}

describe('supabaseHouseholdClient', () => {
  it('returns the first household the person belongs to', async () => {
    const households = query({ data: [{ id: 'h1', name: 'The Smiths' }], error: null })
    const client = { from: vi.fn(() => households) } as unknown as SupabaseClient
    expect(await supabaseHouseholdClient(client).current()).toEqual({
      id: 'h1',
      name: 'The Smiths',
    })
    expect(client.from).toHaveBeenCalledWith('households')
  })

  it('returns null before the person has a household', async () => {
    const client = {
      from: vi.fn(() => query({ data: [], error: null })),
    } as unknown as SupabaseClient
    expect(await supabaseHouseholdClient(client).current()).toBeNull()
  })

  it('creates a household through the create_household function', async () => {
    const rpc = vi.fn(() =>
      query({ data: { id: 'h1', name: 'The Smiths', created_by: 'u1' }, error: null }),
    )
    const client = { rpc } as unknown as SupabaseClient
    expect(await supabaseHouseholdClient(client).create('The Smiths')).toEqual({
      id: 'h1',
      name: 'The Smiths',
    })
    expect(rpc).toHaveBeenCalledWith('create_household', { household_name: 'The Smiths' })
  })

  it('throws the database error as an Error, such as already belonging to a household', async () => {
    // Supabase returns query errors as plain objects, not Error instances.
    const error = {
      message: 'You already belong to a household',
      code: 'P0001',
      details: null,
      hint: null,
    }
    const client = { rpc: vi.fn(() => query({ data: null, error })) } as unknown as SupabaseClient
    const thrown = await supabaseHouseholdClient(client)
      .create('Again')
      .catch((err: unknown) => err)
    expect(thrown).toBeInstanceOf(Error)
    expect((thrown as Error).message).toBe('You already belong to a household')
  })
})
