import type { ReactNode } from 'react'
import type { InventoryStore } from '@shelftotable/core/inventory/store'
import type { RecipeStore } from '@shelftotable/core/recipes/store'
import { HouseholdDataContext, useLoadedData } from './useHouseholdData'

/**
 * Loads the household's pantry and recipes once, above the tabs, for every screen to read with
 * useHouseholdData. Give it a key per household, so another household starts from clean data.
 */
export function HouseholdData({
  store,
  recipeStore,
  children,
}: {
  store: InventoryStore
  recipeStore: RecipeStore
  children: ReactNode
}) {
  return (
    <HouseholdDataContext value={useLoadedData(store, recipeStore)}>
      {children}
    </HouseholdDataContext>
  )
}
