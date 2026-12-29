import { useState } from 'react'
import type { InventoryStore } from '@shelftotable/core/inventory/store'
import type { Unit } from '@shelftotable/core/inventory/types'
import type { AddAction, AddRequest } from '../../src/nav/AddSheet'
import type { ImportResult } from '@shelftotable/core/recipes/importClient'
import type { PhotoImportResult } from '@shelftotable/core/recipes/photoClient'
import { AiSetting } from '../../src/recipes/AiSetting'
import { useRecipeIdeas } from '../../src/recipes/useRecipeIdeas'
import type { SuggestClient } from '@shelftotable/core/recipes/suggestClient'
import { HouseholdData } from '../../src/household/HouseholdData'
import { RecipesScreen } from '../../src/recipes/RecipesScreen'
import type { RecipeStore } from '@shelftotable/core/recipes/store'

/**
 * The Recipes screen with stand-ins for the Add sheet's New recipe and import picks, and
 * for the Household tab's AI setting.
 */
export function ScreenWithAdd({
  store,
  inventory,
  importRecipe,
  importPhoto,
  suggest,
}: {
  store: RecipeStore
  inventory: InventoryStore
  importRecipe?: (url: string, units: Unit[]) => Promise<ImportResult>
  importPhoto?: (photo: string, units: Unit[]) => Promise<PhotoImportResult>
  suggest?: SuggestClient
}) {
  const ideas = useRecipeIdeas(suggest)
  const [search, setSearch] = useState('')
  const [tagFilter, setTagFilter] = useState<string[]>([])
  const [inHousehold, setInHousehold] = useState(false)
  const [request, setRequest] = useState<AddRequest | null>(null)
  const pick = (action: AddAction) => setRequest((prev) => ({ action, id: (prev?.id ?? 0) + 1 }))
  return (
    <HouseholdData store={inventory} recipeStore={store}>
      <button type="button" onClick={() => pick('recipe')}>
        New recipe
      </button>
      <button type="button" onClick={() => pick('importRecipe')}>
        Import from link
      </button>
      <button type="button" onClick={() => pick('importPhoto')}>
        Import from photo
      </button>
      <RecipesScreen
        request={request}
        importRecipe={importRecipe}
        importPhoto={importPhoto}
        ideas={ideas}
        search={search}
        onSearch={setSearch}
        tagFilter={tagFilter}
        onTagFilter={setTagFilter}
        onOpenAiSetting={() => setInHousehold(true)}
      />
      {inHousehold && <AiSetting ideas={ideas} />}
    </HouseholdData>
  )
}
