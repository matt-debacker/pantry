import type { SupabaseClient } from '@supabase/supabase-js'
import { vi } from 'vitest'
import { supabaseHouseholdSettingsClient } from '@shelftotable/core/household/householdSettingsClient'

/** A chainable stand-in for the query builder that resolves to `result`. */
function query(result: { data: unknown; error: unknown }) {
  const builder: Record<string, unknown> = {}
  for (const method of ['update', 'select', 'eq', 'is', 'gt', 'in', 'order', 'single']) {
    builder[method] = vi.fn(() => builder)
  }
  builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve)
  return builder as Record<string, ReturnType<typeof vi.fn>>
}

const invite = {
  id: 'i1',
  code: 'abc',
  createdBy: 'u1',
  invitedEmail: null,
  expiresAt: '2030-01-08T00:00:00Z',
}

describe('supabaseHouseholdSettingsClient', () => {
  it('lists members in join order with their profile names', async () => {
    const members = query({ data: [{ user_id: 'u1' }, { user_id: 'u2' }], error: null })
    const profiles = query({ data: [{ id: 'u2', display_name: 'Sam' }], error: null })
    const from = vi.fn((table: string) => (table === 'profiles' ? profiles : members))
    const client = { from } as unknown as SupabaseClient

    expect(await supabaseHouseholdSettingsClient(client).members('h1')).toEqual([
      { userId: 'u1', displayName: 'Member' },
      { userId: 'u2', displayName: 'Sam' },
    ])
    expect(members.eq).toHaveBeenCalledWith('household_id', 'h1')
    expect(profiles.in).toHaveBeenCalledWith('id', ['u1', 'u2'])
  })

  it('renames the household with a trimmed name', async () => {
    const households = query({ data: { id: 'h1' }, error: null })
    const from = vi.fn(() => households)
    await supabaseHouseholdSettingsClient({ from } as unknown as SupabaseClient).rename(
      'h1',
      '  The Smiths ',
    )
    expect(from).toHaveBeenCalledWith('households')
    expect(households.update).toHaveBeenCalledWith({ name: 'The Smiths' })
    expect(households.eq).toHaveBeenCalledWith('id', 'h1')
    // Reading the row back is what makes a blocked update fail.
    expect(households.select).toHaveBeenCalledWith('id')
    expect(households.single).toHaveBeenCalled()
  })

  it('rejects a rename that row-level security blocks', async () => {
    // .single() on zero rows returns an error, which is what a blocked update looks like.
    const blocked = query({
      data: null,
      error: { message: 'Cannot coerce the result to a single JSON object' },
    })
    const client = { from: vi.fn(() => blocked) } as unknown as SupabaseClient
    await expect(supabaseHouseholdSettingsClient(client).rename('h1', 'X')).rejects.toThrow(
      'Cannot coerce',
    )
  })

  it('lists only pending invites', async () => {
    const invites = query({ data: [invite], error: null })
    const client = { from: vi.fn(() => invites) } as unknown as SupabaseClient
    expect(await supabaseHouseholdSettingsClient(client).invites('h1')).toEqual([invite])
    expect(invites.select).toHaveBeenCalledWith(expect.stringContaining('createdBy:created_by'))
    expect(invites.is).toHaveBeenCalledWith('accepted_at', null)
    expect(invites.is).toHaveBeenCalledWith('cancelled_at', null)
    expect(invites.gt).toHaveBeenCalledWith('expires_at', expect.any(String))
  })

  it('creates, cancels and leaves through database functions', async () => {
    const rpc = vi.fn((name: string) =>
      query({ data: name === 'create_invite' ? invite : null, error: null }),
    )
    const settings = supabaseHouseholdSettingsClient({ rpc } as unknown as SupabaseClient)
    expect((await settings.createInvite('h1')).code).toBe('abc')
    await settings.cancelInvite('i1')
    await settings.leave('h1')
    expect(rpc).toHaveBeenCalledWith('create_invite', { target_household: 'h1' })
    expect(rpc).toHaveBeenCalledWith('cancel_invite', { invite_id: 'i1' })
    expect(rpc).toHaveBeenCalledWith('leave_household', { target_household: 'h1' })
  })

  it('invites by email, then asks for the push without waiting for it', async () => {
    const rpc = vi.fn(() =>
      query({ data: { ...invite, invitedEmail: 'fay@example.com' }, error: null }),
    )
    const invoke = vi.fn(async () => Promise.reject(new Error('Offline')))
    const client = { rpc, functions: { invoke } } as unknown as SupabaseClient
    const sent = await supabaseHouseholdSettingsClient(client).inviteByEmail(
      'h1',
      ' fay@example.com ',
    )
    expect(sent.invitedEmail).toBe('fay@example.com')
    expect(rpc).toHaveBeenCalledWith('invite_by_email', {
      target_household: 'h1',
      email: 'fay@example.com',
    })
    expect(invoke).toHaveBeenCalledWith('send-notifications')
  })

  it("doesn't ask for a push when the invite is refused", async () => {
    const rpc = vi.fn(() => query({ data: null, error: { message: 'Already in' } }))
    const invoke = vi.fn()
    const client = { rpc, functions: { invoke } } as unknown as SupabaseClient
    await expect(
      supabaseHouseholdSettingsClient(client).inviteByEmail('h1', 'fay@example.com'),
    ).rejects.toThrow('Already in')
    expect(invoke).not.toHaveBeenCalled()
  })

  it('throws database errors as Errors', async () => {
    const failing = { rpc: vi.fn(() => query({ data: null, error: { message: 'Nope' } })) }
    await expect(
      supabaseHouseholdSettingsClient(failing as unknown as SupabaseClient).leave('h1'),
    ).rejects.toThrow('Nope')
  })

  it('subscribes to invite changes only, and removes the channel', () => {
    const channel = { on: vi.fn(), subscribe: vi.fn() }
    channel.on.mockReturnValue(channel)
    channel.subscribe.mockReturnValue(channel)
    const client = { channel: vi.fn(() => channel), removeChannel: vi.fn() }
    const onChange = vi.fn()
    const unsubscribe = supabaseHouseholdSettingsClient(
      client as unknown as SupabaseClient,
    ).subscribe('h1', onChange)

    expect(channel.on).toHaveBeenCalledWith(
      'postgres_changes',
      expect.objectContaining({ table: 'household_invites', filter: 'household_id=eq.h1' }),
      onChange,
    )
    expect(channel.on).toHaveBeenCalledTimes(1)
    unsubscribe()
    expect(client.removeChannel).toHaveBeenCalledWith(channel)
  })
})
