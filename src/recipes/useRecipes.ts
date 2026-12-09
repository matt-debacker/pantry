import { useCallback, useEffect, useState } from 'react'
import type { InventoryStore } from '../inventory/store'
import type { Reference } from '../inventory/types'
import type { RecipeStore } from './store'
import type { Cook, CookInput, Recipe, RecipeInput, ShoppingItemInput } from './types'

interface State {
  reference: Reference | null
  recipes: Recipe[]
  cooks: Cook[]
}

const message = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong')

/** Loads the household's recipes and cook log, and keeps them in step with other devices. */
export function useRecipes(store: RecipeStore, inventory: InventoryStore) {
  const [state, setState] = useState<State>({ reference: null, recipes: [], cooks: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(
    () =>
      Promise.all([inventory.loadReference(), store.listRecipes(), store.listCooks()]).then(
        ([reference, recipes, cooks]) => {
          setState({ reference, recipes, cooks })
          setError(null)
          setLoading(false)
        },
        (err: unknown) => {
          setError(message(err))
          setLoading(false)
        },
      ),
    [store, inventory],
  )

  useEffect(() => {
    void reload()
    return store.subscribe?.(() => void reload())
  }, [store, reload])

  /** Runs a change, reloads, and reports whether it worked. */
  const run = useCallback(
    async (change: () => Promise<unknown>) => {
      try {
        await change()
        await reload()
        return true
      } catch (err) {
        setError(message(err))
        return false
      }
    },
    [reload],
  )

  return {
    ...state,
    loading,
    error,
    clearError: () => setError(null),
    saveRecipe: async (id: string | null, input: RecipeInput): Promise<Recipe | null> => {
      const saved: Recipe[] = []
      const ok = await run(async () => saved.push(await store.saveRecipe(id, input)))
      return ok ? saved[0] : null
    },
    removeRecipe: (id: string) => run(() => store.removeRecipe(id)),
    logCook: (input: CookInput) => run(() => store.logCook(input)),
    addToShoppingList: (items: ShoppingItemInput[]) => run(() => store.addToShoppingList(items)),
    removeCook: (id: string) => run(() => store.removeCook(id)),
  }
}
