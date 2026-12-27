import type { SupabaseClient } from '@supabase/supabase-js'
import { vi } from 'vitest'
import { supabaseAccountClient } from '@shelftotable/core/household/accountClient'

const withInvoke = (result: unknown) => {
  const invoke = vi.fn(async () => result)
  return {
    invoke,
    client: supabaseAccountClient({ functions: { invoke } } as unknown as SupabaseClient),
  }
}
const failure = (status: number, code: string) => ({
  data: null,
  error: { context: Response.json({ error: code }, { status }) },
})

describe('supabaseAccountClient', () => {
  it('asks the function to delete the account', async () => {
    const { invoke, client } = withInvoke({
      data: { deleted: true, appleAccessLeft: true },
      error: null,
    })
    const request = { alsoRecipes: true, appleCode: 'code' }
    expect(await client.deleteAccount(request)).toEqual({ deleted: true, appleAccessLeft: true })
    expect(invoke).toHaveBeenCalledWith(
      'delete-account',
      expect.objectContaining({ body: request }),
    )
  })

  it('explains a failure', async () => {
    const ended = withInvoke(failure(401, 'signed_out'))
    await expect(ended.client.deleteAccount({ alsoRecipes: false })).rejects.toThrow(
      /Sign in again/,
    )
    const down = withInvoke(failure(502, 'unavailable'))
    await expect(down.client.deleteAccount({ alsoRecipes: false })).rejects.toThrow(/try again/)
  })

  it('counts as deleted when a retry finds the account gone', async () => {
    const { invoke, client } = withInvoke({ data: null, error: new Error('Failed to fetch') })
    const request = { alsoRecipes: false, appleCode: 'code' }
    await expect(client.deleteAccount(request)).rejects.toThrow(/try again/)
    invoke.mockResolvedValueOnce(failure(401, 'signed_out'))
    expect(await client.deleteAccount(request)).toEqual({ deleted: true, appleAccessLeft: true })
  })

  it('counts other members and the recipes this person added', async () => {
    const query = (result: unknown) => {
      const chain: Record<string, unknown> = {
        then: (resolve: (value: unknown) => void) => resolve(result),
      }
      for (const step of ['select', 'eq', 'neq', 'limit']) chain[step] = vi.fn(() => chain)
      return chain
    }
    const tables: Record<string, Record<string, unknown>> = {
      household_members: query({ data: [{ user_id: 'u2' }], error: null }),
      recipes: query({ data: null, count: 3, error: null }),
    }
    const from = (table: string) => tables[table]
    const client = supabaseAccountClient({ from } as unknown as SupabaseClient)
    expect(await client.householdShare('h1', 'u1')).toEqual({ shared: true, ownRecipes: 3 })
    expect(tables.household_members.neq).toHaveBeenCalledWith('user_id', 'u1')
    expect(tables.recipes.eq).toHaveBeenCalledWith('created_by', 'u1')
  })
})
