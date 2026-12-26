import { useCallback, useEffect, useRef, useState } from 'react'
import type { InventoryStore } from '@shelftotable/core/inventory/store'
import type { Reference } from '@shelftotable/core/inventory/types'
import { matchingOneOffs, notYetListed } from '@shelftotable/core/shopping/lines'
import { splitCombined } from '@shelftotable/core/recipes/parseIngredient'
import type { RecipeStore } from '@shelftotable/core/recipes/store'
import type {
  Cook,
  CookInput,
  CookUse,
  IngredientMatch,
  Recipe,
  RecipeInput,
  ShoppingItem,
  ShoppingItemChange,
  ShoppingItemInput,
} from '@shelftotable/core/recipes/types'

interface State {
  reference: Reference | null
  recipes: Recipe[]
  cooks: Cook[]
  matches: IngredientMatch[]
  shoppingList: ShoppingItem[]
}

const message = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong')

/** Loads the household's recipes, cook log and shopping list, and keeps them in step with other devices. */
export function useRecipes(store: RecipeStore, inventory: InventoryStore) {
  const [state, setState] = useState<State>({
    reference: null,
    recipes: [],
    cooks: [],
    matches: [],
    shoppingList: [],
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
      store.listShoppingList(),
    ]).then(
      ([reference, saved, cooks, matches, shoppingList]) => {
        if (request !== latest.current) return
        const recipes = saved.map((recipe) => ({
          ...recipe,
          ingredients: splitCombined(recipe.ingredients, reference.units),
        }))
        setState({ reference, recipes, cooks, matches, shoppingList })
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
    /** `listed` are items that may be on the shopping list as one-offs; they become the recipe's. */
    saveRecipe: async (
      id: string | null,
      input: RecipeInput,
      listed: ShoppingItemInput[] = [],
    ): Promise<Recipe | null> => {
      const saved: Recipe[] = []
      const ok = await run(async () => {
        const recipe = await store.saveRecipe(id, input)
        saved.push(recipe)
        const oneOffs = matchingOneOffs(listed, state.shoppingList)
        if (oneOffs.length === 0) return
        try {
          // Added before removing: if this stops halfway, something is listed twice rather than lost.
          await store.addToShoppingList(
            oneOffs.map(({ name, amount, unit }) => ({ name, amount, unit, recipeId: recipe.id })),
          )
          await store.removeShoppingItems(oneOffs.map((item) => item.id))
        } catch (err) {
          // The recipe is saved; failing here would have the person save it twice.
          console.warn('Could not link the shopping list to the recipe', err)
        }
      })
      return ok ? saved[0] : null
    },
    removeRecipe: (id: string) => run(() => store.removeRecipe(id)),
    logCook: (input: CookInput) => run(() => store.logCook(input)),
    /** Cooks a recipe: logs it, remembers the matches and subtracts the uses from stock. */
    cookRecipe: (input: CookInput, uses: CookUse[]) => run(() => store.cookRecipe(input, uses)),
    /**
     * Adds the items not already on the list to buy for the same recipe. Returns how many were
     * added, or null when it failed.
     */
    addToShoppingList: async (items: ShoppingItemInput[]): Promise<number | null> => {
      const fresh = notYetListed(items, state.shoppingList)
      if (fresh.length === 0) return 0
      return (await run(() => store.addToShoppingList(fresh))) ? fresh.length : null
    },
    /** Changes several items together, such as each recipe's share of a merged line. */
    editShoppingItems: (changes: ShoppingItemChange[]) =>
      run(() => store.editShoppingItems(changes)),
    /** Marks shopping list items bought (true) or back to buy. */
    checkShoppingItems: (ids: string[], checked: boolean) =>
      run(() => store.checkShoppingItems(ids, checked)),
    removeShoppingItems: (ids: string[]) => run(() => store.removeShoppingItems(ids)),
    removeCook: (id: string) => run(() => store.removeCook(id)),
  }
}
