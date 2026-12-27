import type { SupabaseClient } from '@supabase/supabase-js'
import { vi } from 'vitest'
import { supabaseDigestClient } from '@shelftotable/core/digest/digestClient'

/** A chainable stand-in for the query builder that resolves to `result`. */
function query(result: { data: unknown; error: unknown }) {
  const builder: Record<string, unknown> = {}
  for (const method of ['select', 'upsert', 'maybeSingle', 'delete', 'eq'])
    builder[method] = vi.fn(() => builder)
  builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve)
  return builder as Record<string, ReturnType<typeof vi.fn>>
}

const clientWith = (rows: ReturnType<typeof query>, rpc = vi.fn()) =>
  ({ from: vi.fn(() => rows), rpc }) as unknown as SupabaseClient

describe('supabaseDigestClient', () => {
  it('reads the member’s own settings, or null before any are saved', async () => {
    const saved = { enabled: true, sendHour: 7, timeZone: 'Europe/London' }
    const rows = query({ data: saved, error: null })
    expect(await supabaseDigestClient(clientWith(rows)).settings()).toEqual(saved)
    expect(rows.select).toHaveBeenCalledWith('enabled, sendHour:send_hour, timeZone:time_zone')

    const none = query({ data: null, error: null })
    expect(await supabaseDigestClient(clientWith(none)).settings()).toBeNull()
  })

  it('saves settings as one row per member', async () => {
    const rows = query({ data: null, error: null })
    await supabaseDigestClient(clientWith(rows)).save({
      enabled: true,
      sendHour: 18,
      timeZone: 'America/Chicago',
    })
    expect(rows.upsert).toHaveBeenCalledWith(
      { enabled: true, send_hour: 18, time_zone: 'America/Chicago' },
      { onConflict: 'user_id' },
    )
  })

  it('throws the database’s message when saving fails', async () => {
    const rows = query({ data: null, error: { message: 'violates check constraint' } })
    await expect(
      supabaseDigestClient(clientWith(rows)).save({ enabled: true, sendHour: 8, timeZone: 'x' }),
    ).rejects.toThrow('violates check constraint')
  })

  it('saves a browser’s push subscription through the function', async () => {
    const rpc = vi.fn(async () => ({ data: null, error: null }))
    const subscription = { endpoint: 'https://push.example/1', p256dh: 'key', auth: 'secret' }
    await supabaseDigestClient(
      clientWith(query({ data: null, error: null }), rpc),
    ).savePushSubscription(subscription)
    expect(rpc).toHaveBeenCalledWith('save_push_subscription', subscription)
  })

  it('saves an iPhone push token through the function', async () => {
    const rpc = vi.fn(async () => ({ data: null, error: null }))
    await supabaseDigestClient(clientWith(query({ data: null, error: null }), rpc)).saveDeviceToken(
      'abc123',
    )
    expect(rpc).toHaveBeenCalledWith('save_device_token', { token: 'abc123' })
  })

  it('removes only the given iPhone, leaving the member’s other phones', async () => {
    const rows = query({ data: null, error: null })
    const client = clientWith(rows)
    await supabaseDigestClient(client).removeDeviceToken('abc123')
    expect(client.from).toHaveBeenCalledWith('device_tokens')
    expect(rows.delete).toHaveBeenCalled()
    expect(rows.eq).toHaveBeenCalledWith('token', 'abc123')
  })
})
