import type { SupabaseClient } from '@supabase/supabase-js'
import { vi } from 'vitest'
import { supabaseInviteClient } from '@shelftotable/core/household/inviteClient'

/** A stand-in for an rpc call that resolves to `result`, with or without `.single()`. */
function rpcResult(result: { data: unknown; error: unknown }) {
  const builder: Record<string, unknown> = { single: vi.fn(() => builder) }
  builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve)
  return builder
}

const clientWith = (result: { data: unknown; error: unknown }) => {
  const rpc = vi.fn(() => rpcResult(result))
  // Telling the others is best effort, so joining works even when it fails.
  const invoke = vi.fn(async () => Promise.reject(new Error('Offline')))
  return { rpc, invoke, client: { rpc, functions: { invoke } } as unknown as SupabaseClient }
}

describe('supabaseInviteClient', () => {
  it('previews an invite through the invite_preview function', async () => {
    const { rpc, client } = clientWith({
      data: [
        {
          household_id: 'h2',
          household_name: 'The Joneses',
          invited_by: 'Sam',
          status: 'valid',
          already_member: false,
          current_household_name: 'The Smiths',
        },
      ],
      error: null,
    })
    expect(await supabaseInviteClient(client).preview('abc')).toEqual({
      householdName: 'The Joneses',
      invitedBy: 'Sam',
      status: 'valid',
      alreadyMember: false,
      currentHouseholdName: 'The Smiths',
    })
    expect(rpc).toHaveBeenCalledWith('invite_preview', { invite_code: 'abc' })
  })

  it('returns null for a code that matches no invite', async () => {
    const { client } = clientWith({ data: [], error: null })
    expect(await supabaseInviteClient(client).preview('nope')).toBeNull()
  })

  it('joins through the accept_invite function and returns the household', async () => {
    const { rpc, invoke, client } = clientWith({
      data: { id: 'h2', name: 'The Joneses', created_by: 'u2' },
      error: null,
    })
    expect(await supabaseInviteClient(client).accept('abc')).toEqual({
      id: 'h2',
      name: 'The Joneses',
    })
    expect(rpc).toHaveBeenCalledWith('accept_invite', { invite_code: 'abc' })
    expect(invoke).toHaveBeenCalledWith('send-notifications')
  })

  it('throws the database error as an Error', async () => {
    const { client } = clientWith({
      data: null,
      error: { message: 'This invite link has expired', code: 'P0001' },
    })
    const thrown = await supabaseInviteClient(client)
      .accept('abc')
      .catch((err: unknown) => err)
    expect(thrown).toBeInstanceOf(Error)
    expect((thrown as Error).message).toBe('This invite link has expired')
  })
})
