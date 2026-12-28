import type { SupabaseClient } from '@supabase/supabase-js'
import { FunctionsHttpError } from '@supabase/supabase-js'
import { toISODate } from '@shelftotable/core/inventory/dates'
import { BUILT_IN_REFERENCE } from '@shelftotable/core/inventory/reference'
import { scanReceipt, type ReceiptReply } from '@shelftotable/core/receipts/receiptClient'

const receipt: ReceiptReply = {
  store: null,
  purchasedOn: null,
  lines: [
    {
      receiptText: 'EGGS',
      name: 'Eggs',
      quantity: 1,
      unit: null,
      packageSize: 12,
      packageUnit: 'count',
      category: 'dairy',
      isFood: true,
      unsure: false,
    },
  ],
}

function scan(answer: () => Promise<{ data: unknown; error: unknown }>) {
  const invoke = vi.fn((_name: string, _options: { body: unknown }) => answer())
  const client = { functions: { invoke } } as unknown as SupabaseClient
  const photos = ['data:image/jpeg;base64,/9j/1', 'data:image/jpeg;base64,/9j/2']
  return { invoke, result: scanReceipt(client, photos, BUILT_IN_REFERENCE) }
}

const failsWith = (status: number, error: string) => async () => ({
  data: null,
  error: new FunctionsHttpError(new Response(JSON.stringify({ error }), { status })),
})

describe('scanReceipt', () => {
  it('sends the photos and the codes stock can use, and nothing about the household', async () => {
    const { invoke, result } = scan(async () => ({ data: receipt, error: null }))
    expect(await result).toEqual({ receipt })
    const [name, { body }] = invoke.mock.calls[0]
    expect(name).toBe('scan-receipt')
    expect(body).toEqual({
      photos: ['/9j/1', '/9j/2'],
      today: toISODate(new Date()),
      units: expect.arrayContaining(['g', 'cans']),
      categories: expect.arrayContaining(['dairy']),
    })
    // A batch can't be counted in spoons.
    expect((body as { units: string[] }).units).not.toContain('tbsp')
  })

  it.each([
    ['no_items', async () => ({ data: { ...receipt, lines: [] }, error: null })],
    ['unavailable', async () => ({ data: { lines: 'none' }, error: null })],
    ['unavailable', failsWith(502, 'unavailable')],
    ['ai_off', failsWith(403, 'ai_off')],
    ['daily_cap', failsWith(429, 'daily_cap')],
    ['unavailable', () => Promise.reject(new TypeError('offline'))],
  ])('answers %s', async (error, answer) => {
    expect(await scan(answer).result).toEqual({ error })
  })
})
