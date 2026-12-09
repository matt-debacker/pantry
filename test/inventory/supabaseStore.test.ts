import type { SupabaseClient } from '@supabase/supabase-js'
import { SupabaseInventoryStore } from '../../src/inventory/supabaseStore'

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
