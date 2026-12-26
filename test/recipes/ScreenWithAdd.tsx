import { useState } from 'react'
import type { InventoryStore } from '@shelftotable/core/inventory/store'
import type { Unit } from '@shelftotable/core/inventory/types'
import type { AddAction, AddRequest } from '../../src/nav/AddSheet'
import type { ImportResult } from '@shelftotable/core/recipes/importClient'
import { useRecipeIdeas } from '../../src/recipes/useRecipeIdeas'
import type { SuggestClient } from '@shelftotable/core/recipes/suggestClient'
import { RecipesScreen } from '../../src/recipes/RecipesScreen'
import type { RecipeStore } from '@shelftotable/core/recipes/store'

/** The Recipes screen with stand-ins for the Add sheet's New recipe and Import from link picks. */
export function ScreenWithAdd({
  store,
  inventory,
  importRecipe,
  suggest,
}: {
  store: RecipeStore
  inventory: InventoryStore
  importRecipe?: (url: string, units: Unit[]) => Promise<ImportResult>
  suggest?: SuggestClient
}) {
  const ideas = useRecipeIdeas(suggest)
  const [request, setRequest] = useState<AddRequest | null>(null)
  const pick = (action: AddAction) => setRequest((prev) => ({ action, id: (prev?.id ?? 0) + 1 }))
  return (
    <>
      <button type="button" onClick={() => pick('recipe')}>
        New recipe
      </button>
      <button type="button" onClick={() => pick('importRecipe')}>
        Import from link
      </button>
      <RecipesScreen
        store={store}
        inventory={inventory}
        request={request}
        importRecipe={importRecipe}
        ideas={ideas}
      />
    </>
  )
}
