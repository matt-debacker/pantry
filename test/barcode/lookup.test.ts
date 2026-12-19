import { LocalInventoryStore } from '@shelftotable/core/inventory/store'
import { lookupBarcode } from '@shelftotable/core/barcode/lookup'

function storeWith() {
  window.localStorage.clear()
  return new LocalInventoryStore(window.localStorage, 'lookup-test')
}

const found = vi.fn<typeof fetch>().mockImplementation(
  async () =>
    new Response(JSON.stringify({ status: 1, product: { product_name: 'Oat milk' } }), {
      status: 200,
    }),
)

describe('lookupBarcode', () => {
  it('finds a code the household saved without calling Open Food Facts', async () => {
    const store = storeWith()
    const saved = await store.addProduct({
      name: 'Grandma’s jam',
      brand: null,
      category: 'condiments',
      barcode: '96385074',
    })
    const fetchFn = vi.fn<typeof fetch>()
    expect(await lookupBarcode('96385074', store, fetchFn)).toEqual({
      kind: 'saved',
      barcode: '96385074',
      product: saved,
    })
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('suggests what Open Food Facts knows', async () => {
    const result = await lookupBarcode('3017624010701', storeWith(), found)
    expect(result).toMatchObject({ kind: 'suggested', suggestion: { name: 'Oat milk' } })
  })

  it('says when nobody knows the code', async () => {
    const notFound = vi.fn<typeof fetch>().mockResolvedValue(new Response('{"status":0}'))
    expect(await lookupBarcode('3017624010701', storeWith(), notFound)).toEqual({
      kind: 'unknown',
      barcode: '3017624010701',
    })
  })

  it('says when Open Food Facts is unreachable', async () => {
    const offline = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await lookupBarcode('3017624010701', storeWith(), offline)).toEqual({
      kind: 'unavailable',
      barcode: '3017624010701',
    })
  })

  it('still tries Open Food Facts when the saved codes cannot be read', async () => {
    const failing = { findByBarcode: vi.fn().mockRejectedValue(new Error('Failed to fetch')) }
    expect(await lookupBarcode('3017624010701', failing, found)).toMatchObject({
      kind: 'suggested',
    })
    const offline = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await lookupBarcode('3017624010701', failing, offline)).toEqual({
      kind: 'unavailable',
      barcode: '3017624010701',
    })
  })
})
