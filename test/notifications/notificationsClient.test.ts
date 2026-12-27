import type { SupabaseClient } from '@supabase/supabase-js'
import { vi } from 'vitest'
import { supabaseNotificationsClient } from '@shelftotable/core/notifications/notificationsClient'

function clientWith(result: { data: unknown; error: unknown }) {
  const rows: Record<string, unknown> = {}
  for (const method of ['select', 'eq', 'order', 'update', 'in', 'is', 'delete'])
    rows[method] = vi.fn(() => rows)
  rows.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve)
  const client = { from: vi.fn(() => rows) } as unknown as SupabaseClient
  return { rows, notifications: supabaseNotificationsClient(client) }
}

const invite = (id: string, expires_at: string) => ({
  id,
  kind: 'household_invite',
  source_key: id,
  created_at: '2030-01-10T07:00:00Z',
  data: { household_name: 'The Smiths', invited_by: 'Fay', code: 'abc', expires_at },
  read_at: null,
})

describe('supabaseNotificationsClient', () => {
  it('reads notifications, newest first, without expired invites', async () => {
    const milk = { name: 'Milk', brand: null, location: 'fridge', quantity: 1, unit: 'count' }
    const { rows, notifications } = clientWith({
      data: [
        {
          id: 'n1',
          kind: 'expiry_digest',
          source_key: '2030-01-10',
          created_at: '2030-01-10T08:00:00Z',
          data: { items: [{ ...milk, expiry_date: '2030-01-12' }] },
          read_at: null,
        },
        invite('n2', '2999-01-01T00:00:00Z'),
        invite('n3', '2020-01-01T00:00:00Z'),
        {
          id: 'n4',
          kind: 'member_joined',
          source_key: 'i4',
          created_at: '2030-01-09T08:00:00Z',
          data: { name: 'Gus', household_name: 'The Smiths' },
          read_at: '2030-01-09T09:00:00Z',
        },
      ],
      error: null,
    })
    expect(await notifications.list()).toEqual([
      {
        id: 'n1',
        kind: 'expiry_digest',
        localDate: '2030-01-10',
        items: [{ ...milk, expiryDate: '2030-01-12' }],
        read: false,
      },
      {
        id: 'n2',
        kind: 'household_invite',
        householdName: 'The Smiths',
        invitedBy: 'Fay',
        code: 'abc',
        expiresAt: '2999-01-01T00:00:00Z',
        read: false,
      },
      {
        id: 'n4',
        kind: 'member_joined',
        name: 'Gus',
        householdName: 'The Smiths',
        joinedAt: '2030-01-09T08:00:00Z',
        read: true,
      },
    ])
    expect(rows.order).toHaveBeenCalledWith('created_at', { ascending: false })
  })

  it('marks only the given notifications read', async () => {
    const { rows, notifications } = clientWith({ data: null, error: null })
    await notifications.markRead(['n1', 'n2'])
    expect(rows.update).toHaveBeenCalledWith({ read_at: expect.any(String) })
    expect(rows.in).toHaveBeenCalledWith('id', ['n1', 'n2'])
  })

  it('removes one notification', async () => {
    const { rows, notifications } = clientWith({ data: null, error: null })
    await notifications.remove('n1')
    expect(rows.delete).toHaveBeenCalled()
    expect(rows.eq).toHaveBeenCalledWith('id', 'n1')
  })
})
