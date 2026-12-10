import { useCallback, useEffect, useRef, useState } from 'react'
import type { InventoryStore } from '../inventory/store'
import type { Reference } from '../inventory/types'
import type { RecipeStore } from './store'
import type {
  Cook,
  CookInput,
  CookUse,
  IngredientMatch,
  Recipe,
  RecipeInput,
  ShoppingItemInput,
} from './types'

interface State {
  reference: Reference | null
  recipes: Recipe[]
  cooks: Cook[]
  matches: IngredientMatch[]
}

const message = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong')

/** Loads the household's recipes and cook log, and keeps them in step with other devices. */
export function useRecipes(store: RecipeStore, inventory: InventoryStore) {
  const [state, setState] = useState<State>({
    reference: null,
    recipes: [],
    cooks: [],
    matches: [],
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Only the newest load may update state, so a slow older one can't overwrite it.
  const latest = useRef(0)
  const reload = useCallback(() => {
    const request = ++latest.current
    return Promise.all([
      inventory.loadReference(),
      store.listRecipes(),
      store.listCooks(),
      store.listMatches(),
    ]).then(
      ([reference, recipes, cooks, matches]) => {
        if (request !== latest.current) return
        setState({ reference, recipes, cooks, matches })
        setError(null)
        setLoading(false)
      },
      (err: unknown) => {
        if (request !== latest.current) return
        setError(message(err))
        setLoading(false)
      },
    )
  }, [store, inventory])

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
    retry: () => {
      setLoading(true)
      void reload()
    },
    saveRecipe: async (id: string | null, input: RecipeInput): Promise<Recipe | null> => {
      const saved: Recipe[] = []
      const ok = await run(async () => saved.push(await store.saveRecipe(id, input)))
      return ok ? saved[0] : null
    },
    removeRecipe: (id: string) => run(() => store.removeRecipe(id)),
    logCook: (input: CookInput) => run(() => store.logCook(input)),
    /** Cooks a recipe: logs it, remembers the matches and subtracts the uses from stock. */
    cookRecipe: (input: CookInput, uses: CookUse[]) => run(() => store.cookRecipe(input, uses)),
    addToShoppingList: (items: ShoppingItemInput[]) => run(() => store.addToShoppingList(items)),
    removeCook: (id: string) => run(() => store.removeCook(id)),
  }
}
