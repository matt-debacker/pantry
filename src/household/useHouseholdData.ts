import { createContext, use } from 'react'
import type { InventoryStore } from '@shelftotable/core/inventory/store'
import type { ReceiptItem } from '@shelftotable/core/inventory/types'
import type { RecipeStore } from '@shelftotable/core/recipes/store'
import type { CookInput, CookUse } from '@shelftotable/core/recipes/types'
import { useInventory } from '../inventory/useInventory'
import { useRecipes } from '../recipes/useRecipes'

/** Loads everything the screens share. Only HouseholdData calls this; screens use useHouseholdData. */
export function useLoadedData(store: InventoryStore, recipeStore: RecipeStore) {
  const inventory = useInventory(store)
  const recipes = useRecipes(recipeStore, store)
  return {
    /** For looking up barcodes and what receipt lines stood for. */
    store,
    inventory: {
      ...inventory,
      /** Adds a receipt, then loads the shopping list again too, as bought items come off it. */
      addReceipt: async (items: ReceiptItem[], boughtIds: string[]) => {
        const added = await inventory.addReceipt(items, boughtIds)
        if (added && boughtIds.length > 0) await recipes.reloadList()
        return added
      },
    },
    recipes: {
      ...recipes,
      /** Cooks a recipe, then loads the stock again too, as cooking takes food off it. */
      cookRecipe: async (input: CookInput, uses: CookUse[]) => {
        const cooked = await recipes.cookRecipe(input, uses)
        await inventory.reload()
        return cooked
      },
    },
  }
}

export const HouseholdDataContext = createContext<ReturnType<typeof useLoadedData> | null>(null)

/** The household's pantry and recipes, from the HouseholdData above the tabs. */
export function useHouseholdData() {
  const data = use(HouseholdDataContext)
  if (!data) throw new Error('useHouseholdData needs a HouseholdData above it')
  return data
}
