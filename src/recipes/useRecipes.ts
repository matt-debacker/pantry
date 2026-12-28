import { useCallback, useMemo, useState } from 'react'
import { useStoreData } from '../household/useStoreData'
import type { InventoryStore } from '@shelftotable/core/inventory/store'
import type { Reference } from '@shelftotable/core/inventory/types'
import { matchingOneOffs, notYetListed } from '@shelftotable/core/shopping/lines'
import { splitCombined } from '@shelftotable/core/recipes/parseIngredient'
import {
  sameTarget,
  type Feedback,
  type FeedbackInput,
  type FeedbackTarget,
} from '@shelftotable/core/recipes/feedback'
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
  /** Feedback on suggestions, newest first. */
  feedback: Feedback[]
}

const EMPTY: State = {
  reference: null,
  recipes: [],
  cooks: [],
  matches: [],
  staples: [],
  feedback: [],
}

/** The list before it has loaded, which is different from an empty one. */
const NOT_LOADED: ShoppingItem[] | null = null

/** What a tick still being saved shows its item as. */
interface Tick {
  checkedAt: string | null
}

/**
 * Loads the household's recipes, cook log and shopping list, and changes them. HouseholdData calls
 * this once for all screens.
 */
export function useRecipes(store: RecipeStore, inventory: InventoryStore) {
  const load = useCallback(async (): Promise<State> => {
    const [reference, saved, cooks, matches, staples, feedback] = await Promise.all([
      inventory.loadReference(),
      store.listRecipes(),
      store.listCooks(),
      store.listMatches(),
      store.listStaples(),
      store.listFeedback(),
    ])
    const recipes = saved.map((recipe) => ({
      ...recipe,
      ingredients: splitCombined(recipe.ingredients, reference.units),
    }))
    return { reference, recipes, cooks, matches, staples, feedback }
  }, [store, inventory])
  // The same function between renders, so a photo on screen isn't loaded again.
  const loadPhoto = useMemo(() => store.loadPhoto?.bind(store), [store])
  const rest = useStoreData(store, load, EMPTY)

  // The shopping list is loaded on its own, so that ticking an item off reads nothing else.
  const listSync = useMemo(() => ({ subscribe: store.subscribeShoppingList?.bind(store) }), [store])
  const loadList = useCallback(() => store.listShoppingList(), [store])
  const list = useStoreData(listSync, loadList, NOT_LOADED)

  // Ticks show at once, over the loaded list, until their save has been answered.
  const [ticks, setTicks] = useState<ReadonlyMap<string, Tick>>(new Map())
  // So do some removals: these items are left out while their save is under way.
  const [removing, setRemoving] = useState<ReadonlySet<string>>(new Set())
  const shoppingList = useMemo(
    () =>
      (list.data ?? [])
        .filter((item) => !removing.has(item.id))
        .map((item) => ({ ...item, ...ticks.get(item.id) })),
    [list.data, ticks, removing],
  )

  // A new change takes away the last error, whichever of the two it was about.
  const clearError = () => {
    rest.clearError()
    list.clearError()
  }
  const run = (change: () => Promise<unknown>) => {
    list.clearError()
    return rest.run(change)
  }
  const runOnList = (change: () => Promise<unknown>) => {
    rest.clearError()
    return list.run(change)
  }
  /** For a change to a recipe that the shopping list's items belong to. */
  const runOnBoth = async (change: () => Promise<unknown>) => {
    let listLoad: Promise<void> | undefined
    const ok = await run(async () => {
      try {
        await change()
      } finally {
        // Started here, so the list loads alongside the rest rather than after it.
        listLoad = list.reload()
      }
    })
    await listLoad
    return ok
  }

  return {
    ...rest.data,
    // Nothing shows until the list has loaded too: adding to it checks what is already there.
    reference: list.data && rest.data.reference,
    shoppingList,
    loadPhoto,
    loading: rest.loading || list.loading,
    error: list.error ?? rest.error,
    clearError,
    retry: () => {
      rest.retry()
      list.retry()
    },
    reloadList: list.reload,
    /** `listed` are items that may be on the shopping list as one-offs; they become the recipe's. */
    saveRecipe: async (
      id: string | null,
      input: RecipeInput,
      listed: ShoppingItemInput[] = [],
    ): Promise<Recipe | null> => {
      const saved: Recipe[] = []
      const ok = await runOnBoth(async () => {
        const recipe = await store.saveRecipe(id, input)
        saved.push(recipe)
        const oneOffs = matchingOneOffs(listed, shoppingList)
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
    removeRecipe: (id: string) => runOnBoth(() => store.removeRecipe(id)),
    /** Cooks a recipe: logs it, remembers the matches and subtracts the uses from stock. */
    cookRecipe: (input: CookInput, uses: CookUse[]) => run(() => store.cookRecipe(input, uses)),
    addFeedback: (input: FeedbackInput) => run(() => store.addFeedback(input)),
    removeFeedback: (ids: string[]) => run(() => store.removeFeedback(ids)),
    /** Takes back "not tonight". Asked afresh, as restoreShoppingItems is. */
    unhide: (target: FeedbackTarget) =>
      run(async () => {
        const hidden = (await store.listFeedback()).filter(
          (f) => f.kind === 'not_tonight' && sameTarget(f, target),
        )
        await store.removeFeedback(hidden.map((f) => f.id))
      }),
    addStaple: (name: string) => run(() => store.addStaple(name)),
    removeStaple: (name: string) => run(() => store.removeStaple(name)),
    /**
     * Adds the items not already on the list to buy for the same recipe. Returns how many were
     * added, or null when it failed.
     */
    addToShoppingList: async (items: ShoppingItemInput[]): Promise<number | null> => {
      const fresh = notYetListed(items, shoppingList)
      if (fresh.length === 0) return 0
      return (await runOnList(() => store.addToShoppingList(fresh))) ? fresh.length : null
    },
    /** Changes several items together, such as each recipe's share of a merged line. */
    editShoppingItems: (changes: ShoppingItemChange[]) =>
      runOnList(() => store.editShoppingItems(changes)),
    /** Marks shopping list items bought (true) or back to buy. */
    checkShoppingItems: async (ids: string[], checked: boolean) => {
      const tick = { checkedAt: checked ? new Date().toISOString() : null }
      setTicks((now) => new Map([...now, ...ids.map((id) => [id, tick] as const)]))
      const ok = await runOnList(() => store.checkShoppingItems(ids, checked))
      // A later tick of the same item stays until its own save is answered.
      setTicks((now) => new Map([...now].filter(([, other]) => other !== tick)))
      return ok
    },
    /**
     * `atOnce` takes the items off the screen before the save is answered; they come back if it
     * fails. Not for a removal made from a sheet about the item, which would close under it.
     */
    removeShoppingItems: async (ids: string[], { atOnce = false } = {}) => {
      if (atOnce) setRemoving((now) => new Set([...now, ...ids]))
      const ok = await runOnList(() => store.removeShoppingItems(ids))
      if (atOnce) setRemoving((now) => new Set([...now].filter((id) => !ids.includes(id))))
      return ok
    },
    restoreShoppingItems: (items: ShoppingItem[]) =>
      runOnList(async () => {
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
