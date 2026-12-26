import { act, renderHook, waitFor } from '@testing-library/react'
import { LocalInventoryStore } from '@shelftotable/core/inventory/store'
import type { Batch } from '@shelftotable/core/inventory/types'
import { useInventory } from '../../src/inventory/useInventory'

describe('useInventory', () => {
  it('keeps the newest load when an older one finishes after it', async () => {
    window.localStorage.clear()
    const store = new LocalInventoryStore(window.localStorage, 'test')
    const flour = await store.addProduct({ name: 'Flour', category: 'dry_goods', brand: null })
    await store.addBatch({
      productId: flour.id,
      quantity: 1000,
      unit: 'g',
      location: 'pantry',
      expiryDate: null,
    })
    const [old] = await store.listBatches()
    const { result } = renderHook(() => useInventory(store))
    await waitFor(() => expect(result.current.loading).toBe(false))

    const answers: ((batches: Batch[]) => void)[] = []
    store.listBatches = () => new Promise((resolve) => answers.push(resolve))
    let loads: Promise<unknown>[] = []
    act(() => {
      loads = [result.current.reload(), result.current.reload()]
    })
    await act(async () => {
      answers[1]([{ ...old, quantity: 5 }])
      await loads[1]
    })
    expect(result.current.batches[0].quantity).toBe(5)
    await act(async () => {
      answers[0]([old])
      await loads[0]
    })
    expect(result.current.batches[0].quantity).toBe(5)
  })
})
