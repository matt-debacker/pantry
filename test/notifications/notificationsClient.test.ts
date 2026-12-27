import type { SupabaseClient } from '@supabase/supabase-js'
import { vi } from 'vitest'
import { supabaseNotificationsClient } from '@shelftotable/core/notifications/notificationsClient'

function clientWith(result: { data: unknown; error: unknown }) {
  const rows: Record<string, unknown> = {}
  for (const method of ['select', 'eq', 'order', 'update', 'in', 'is'])
    rows[method] = vi.fn(() => rows)
  rows.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve)
  const client = { from: vi.fn(() => rows) } as unknown as SupabaseClient
  return { rows, notifications: supabaseNotificationsClient(client) }
}

describe('supabaseNotificationsClient', () => {
  it('reads saved digests, newest first', async () => {
    const milk = { name: 'Milk', brand: null, location: 'fridge', quantity: 1, unit: 'count' }
    const { rows, notifications } = clientWith({
      data: [
        {
          id: 'n1',
          source_key: '2030-01-10',
          data: { items: [{ ...milk, expiry_date: '2030-01-12' }] },
          read_at: null,
        },
      ],
      error: null,
    })
    expect(await notifications.list()).toEqual([
      {
        id: 'n1',
        localDate: '2030-01-10',
        items: [{ ...milk, expiryDate: '2030-01-12' }],
        read: false,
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
})
