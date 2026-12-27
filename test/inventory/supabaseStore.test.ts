import type { SupabaseClient } from '@supabase/supabase-js'
import { SupabaseInventoryStore } from '@shelftotable/core/inventory/supabaseStore'

/** A chainable stand-in for the query builder that resolves to `result`. */
function query(result: { data: unknown; error: unknown }) {
  const builder: Record<string, unknown> = {}
  for (const method of ['select', 'eq', 'insert', 'update', 'single']) {
    builder[method] = vi.fn(() => builder)
  }
  builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve)
  return builder
}

const row = {
  id: 'p1',
  household_id: 'h1',
  name: 'Oat milk',
  brand: 'Oatly',
  category: 'dairy',
  barcode: '7394376616228',
  package_size: '1.000',
  package_unit: 'L',
  pack_unit: null,
  pack_contents_amount: null,
  pack_contents_unit: null,
  last_location: 'fridge',
}

describe('SupabaseInventoryStore products', () => {
  it('finds a barcode, preferring the household product over a shared one', async () => {
    const builder = query({
      data: [{ ...row, id: 'shared', household_id: null }, row],
      error: null,
    })
    const store = new SupabaseInventoryStore({
      from: vi.fn(() => builder),
    } as unknown as SupabaseClient)

    expect(await store.findByBarcode('7394376616228')).toEqual({
      id: 'p1',
      householdId: 'h1',
      name: 'Oat milk',
      brand: 'Oatly',
      category: 'dairy',
      barcode: '7394376616228',
      packageSize: 1,
      packageUnit: 'L',
      pack: null,
      lastLocation: 'fridge',
    })
    expect(builder.eq).toHaveBeenCalledWith('barcode', '7394376616228')
  })

  it('falls back to a shared product, and returns undefined when none match', async () => {
    const shared = query({ data: [{ ...row, household_id: null }], error: null })
    const none = query({ data: [], error: null })
    const from = vi.fn().mockReturnValueOnce(shared).mockReturnValueOnce(none)
    const store = new SupabaseInventoryStore({ from } as unknown as SupabaseClient)

    expect((await store.findByBarcode('1'))?.householdId).toBeNull()
    expect(await store.findByBarcode('2')).toBeUndefined()
  })

  it('saves the barcode and package size with a new product', async () => {
    const builder = query({ data: row, error: null })
    const store = new SupabaseInventoryStore({
      from: vi.fn(() => builder),
    } as unknown as SupabaseClient)

    await store.addProduct({
      name: 'Oat milk',
      brand: 'Oatly',
      category: 'dairy',
      barcode: '7394376616228',
      packageSize: 1,
      packageUnit: 'L',
    })
    expect(builder.insert).toHaveBeenCalledWith({
      name: 'Oat milk',
      brand: 'Oatly',
      category: 'dairy',
      barcode: '7394376616228',
      package_size: 1,
      package_unit: 'L',
    })
  })

  it('reads and saves what one package holds', async () => {
    const builder = query({
      data: {
        ...row,
        pack_unit: 'boxes',
        pack_contents_amount: '20.000',
        pack_contents_unit: 'bags',
      },
      error: null,
    })
    const store = new SupabaseInventoryStore({
      from: vi.fn(() => builder),
    } as unknown as SupabaseClient)

    const product = await store.updateProduct('p1', {
      pack: { unit: 'boxes', amount: 20, contentsUnit: 'bags' },
    })
    expect(builder.update).toHaveBeenCalledWith({
      pack_unit: 'boxes',
      pack_contents_amount: 20,
      pack_contents_unit: 'bags',
    })
    expect(product.pack).toEqual({ unit: 'boxes', amount: 20, contentsUnit: 'bags' })

    await store.updateProduct('p1', { pack: null })
    expect(builder.update).toHaveBeenLastCalledWith({
      pack_unit: null,
      pack_contents_amount: null,
      pack_contents_unit: null,
    })
  })
})

describe('SupabaseInventoryStore reference', () => {
  const reading = (error: unknown) => {
    const builder = query({ data: [], error })
    builder.order = vi.fn(() => builder)
    return builder
  }

  it('reads units and categories once', async () => {
    const from = vi.fn(() => reading(null))
    const store = new SupabaseInventoryStore({ from } as unknown as SupabaseClient)

    await Promise.all([store.loadReference(), store.loadReference()])
    await store.loadReference()
    expect(from.mock.calls).toEqual([['units'], ['categories']])
  })

  it('reads them again after a failure', async () => {
    const from = vi.fn(() => reading(null)).mockReturnValueOnce(reading({ message: 'Offline' }))
    const store = new SupabaseInventoryStore({ from } as unknown as SupabaseClient)

    await expect(store.loadReference()).rejects.toThrow()
    await expect(store.loadReference()).resolves.toEqual({ units: [], categories: [] })
  })
})

describe('SupabaseInventoryStore subscribe', () => {
  // Two screens listen at once (a recipe over the recipe list), so a shared name would
  // hand back the already-subscribed channel and throw.
  it('subscribes on its own channel each time', () => {
    const channel = { on: vi.fn(), subscribe: vi.fn() }
    channel.on.mockReturnValue(channel)
    channel.subscribe.mockReturnValue(channel)
    const client = { channel: vi.fn(() => channel), removeChannel: vi.fn() }
    const store = new SupabaseInventoryStore(client as unknown as SupabaseClient)

    const stop = store.subscribe(() => {})
    store.subscribe(() => {})
    const [first, second] = client.channel.mock.calls.map((call: unknown[]) => call[0])
    expect(first).not.toBe(second)
    expect(channel.on.mock.calls.map((call) => call[1].table)).toEqual([
      'batches',
      'products',
      'batches',
      'products',
    ])
    stop()
    expect(client.removeChannel).toHaveBeenCalledWith(channel)
  })
})

describe('SupabaseInventoryStore restoreBatch', () => {
  it('inserts the removed batch with its id and date', async () => {
    const builder = query({ data: null, error: null })
    const from = vi.fn(() => builder)
    const store = new SupabaseInventoryStore({ from } as unknown as SupabaseClient)

    await store.restoreBatch({
      id: 'b1',
      productId: 'p1',
      quantity: 2,
      unit: 'kg',
      location: 'pantry',
      expiryDate: '2030-01-01',
      createdAt: '2026-01-01T00:00:00Z',
    })
    expect(from).toHaveBeenCalledWith('batches')
    expect(builder.insert).toHaveBeenCalledWith({
      id: 'b1',
      product_id: 'p1',
      quantity: 2,
      unit: 'kg',
      location: 'pantry',
      expiry_date: '2030-01-01',
      created_at: '2026-01-01T00:00:00Z',
    })
  })
})
