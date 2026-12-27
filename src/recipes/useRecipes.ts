import { useCallback } from 'react'
import { useStoreData } from '../household/useStoreData'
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
  /** Names of what the household always has, such as salt. */
  staples: string[]
  shoppingList: ShoppingItem[]
}

const EMPTY: State = {
  reference: null,
  recipes: [],
  cooks: [],
  matches: [],
  staples: [],
  shoppingList: [],
}

/**
 * Loads the household's recipes, cook log and shopping list, and changes them. HouseholdData calls
 * this once for all screens.
 */
export function useRecipes(store: RecipeStore, inventory: InventoryStore) {
  const load = useCallback(async (): Promise<State> => {
    const [reference, saved, cooks, matches, staples, shoppingList] = await Promise.all([
      inventory.loadReference(),
      store.listRecipes(),
      store.listCooks(),
      store.listMatches(),
      store.listStaples(),
      store.listShoppingList(),
    ])
    const recipes = saved.map((recipe) => ({
      ...recipe,
      ingredients: splitCombined(recipe.ingredients, reference.units),
    }))
    return { reference, recipes, cooks, matches, staples, shoppingList }
  }, [store, inventory])
  const { data: state, run, ...status } = useStoreData(store, load, EMPTY)

  return {
    ...state,
    ...status,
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
    /** Cooks a recipe: logs it, remembers the matches and subtracts the uses from stock. */
    cookRecipe: (input: CookInput, uses: CookUse[]) => run(() => store.cookRecipe(input, uses)),
    addStaple: (name: string) => run(() => store.addStaple(name)),
    removeStaple: (name: string) => run(() => store.removeStaple(name)),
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
    restoreShoppingItems: (items: ShoppingItem[]) =>
      run(async () => {
        // A recipe deleted since leaves its lines as one-offs, as the database does. Asked afresh:
        // Undo is offered by an earlier render, whose recipes may be out of date.
        const saved = new Set((await store.listRecipes()).map((r) => r.id))
        await store.restoreShoppingItems(
          items.map((item) =>
            item.recipeId && !saved.has(item.recipeId) ? { ...item, recipeId: null } : item,
          ),
        )
      }),
    removeCook: (id: string) => run(() => store.removeCook(id)),
  }
}
