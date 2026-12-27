import { LocalInventoryStore } from '@shelftotable/core/inventory/store'

async function stocked() {
  window.localStorage.clear()
  const store = new LocalInventoryStore(window.localStorage, 'store-test')
  const product = await store.addProduct({ name: 'Rice', brand: null, category: 'dry_goods' })
  const batch = await store.addBatch({
    productId: product.id,
    quantity: 2,
    unit: 'kg',
    location: 'pantry',
    expiryDate: null,
  })
  return { store, batch }
}

describe('LocalInventoryStore.useSome', () => {
  it.each([0, -1, Number.NaN])(
    'rejects an amount of %s and leaves the stock alone',
    async (amount) => {
      const { store, batch } = await stocked()
      await expect(store.useSome(batch.id, amount)).rejects.toThrow('Enter an amount above 0')
      expect((await store.listBatches())[0].quantity).toBe(2)
    },
  )

  it('rejects a batch that is gone', async () => {
    const { store } = await stocked()
    await expect(store.useSome('missing', 1)).rejects.toThrow('no longer in the inventory')
  })
})

describe('LocalInventoryStore last location', () => {
  it('follows moves, but not other edits, and outlasts the stock', async () => {
    const { store, batch } = await stocked()
    const last = async () => (await store.listProducts())[0].lastLocation
    const { id: _id, createdAt: _createdAt, ...input } = batch
    const second = await store.addBatch({ ...input, location: 'freezer' })
    expect(await last()).toBe('freezer')
    await store.updateBatch(batch.id, { ...input, quantity: 1 })
    expect(await last()).toBe('freezer')
    await store.updateBatch(batch.id, { location: 'fridge' })
    expect(await last()).toBe('fridge')
    await store.removeBatch(batch.id)
    await store.removeBatch(second.id)
    expect(await last()).toBe('fridge')
  })
})

describe('LocalInventoryStore products', () => {
  it('stores missing optional fields as null, even when passed as undefined', async () => {
    window.localStorage.clear()
    const store = new LocalInventoryStore(window.localStorage, 'store-test')
    const product = await store.addProduct({
      name: 'Jam',
      brand: null,
      category: 'condiments',
      barcode: undefined,
    })
    expect(product).toMatchObject({ barcode: null, packageSize: null, packageUnit: null })
    expect(await store.findByBarcode('96385074')).toBeUndefined()
  })
})

describe('LocalInventoryStore barcodes', () => {
  it('allows one product per barcode, like the database', async () => {
    window.localStorage.clear()
    const store = new LocalInventoryStore(window.localStorage, 'store-test')
    const jam = await store.addProduct({
      name: 'Jam',
      brand: null,
      category: 'condiments',
      barcode: '96385074',
    })
    const honey = await store.addProduct({ name: 'Honey', brand: null, category: 'condiments' })

    await expect(
      store.addProduct({ name: 'Other', brand: null, category: 'other', barcode: '96385074' }),
    ).rejects.toThrow('already has this barcode')
    await expect(store.updateProduct(honey.id, { barcode: '96385074' })).rejects.toThrow(
      'already has this barcode',
    )
    await expect(store.updateProduct(jam.id, { barcode: '96385074' })).resolves.toMatchObject({
      name: 'Jam',
    })
  })
})
