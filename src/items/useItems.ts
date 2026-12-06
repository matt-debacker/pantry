import { useCallback, useEffect, useState } from 'react'
import type { ItemStore } from './store'
import type { Item, ItemInput } from './types'

export function useItems(store: ItemStore) {
  const [items, setItems] = useState<Item[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(
    () =>
      store.list().then(
        (next) => {
          setItems(next)
          setError(null)
          setLoading(false)
        },
        (err: unknown) => {
          setError(err instanceof Error ? err.message : 'Could not load items')
          setLoading(false)
        },
      ),
    [store],
  )

  useEffect(() => {
    void reload()
    return store.subscribe?.(() => void reload())
  }, [store, reload])

  const run = useCallback(
    async (action: () => Promise<unknown>) => {
      try {
        await action()
        await reload()
        return true
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Something went wrong')
        return false
      }
    },
    [reload],
  )

  return {
    items,
    loading,
    error,
    add: (input: ItemInput) => run(() => store.add(input)),
    update: (id: string, changes: Partial<ItemInput>) => run(() => store.update(id, changes)),
    remove: (id: string) => run(() => store.remove(id)),
  }
}
