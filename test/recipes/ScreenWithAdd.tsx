import { useState } from 'react'
import type { InventoryStore } from '../../src/inventory/store'
import type { AddRequest } from '../../src/nav/AddSheet'
import { RecipesScreen } from '../../src/recipes/RecipesScreen'
import type { RecipeStore } from '../../src/recipes/store'

/** The Recipes screen with a stand-in for the Add sheet's New recipe pick. */
export function ScreenWithAdd({
  store,
  inventory,
}: {
  store: RecipeStore
  inventory: InventoryStore
}) {
  const [request, setRequest] = useState<AddRequest | null>(null)
  return (
    <>
      <button
        type="button"
        onClick={() => setRequest((prev) => ({ action: 'recipe', id: (prev?.id ?? 0) + 1 }))}
      >
        New recipe
      </button>
      <RecipesScreen store={store} inventory={inventory} request={request} />
    </>
  )
}
