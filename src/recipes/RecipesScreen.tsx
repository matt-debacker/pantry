import { useMemo, useState } from 'react'
import type { AddRequest } from '../nav/AddSheet'
import type { InventoryStore } from '@shelftotable/core/inventory/store'
import { useInventory } from '../inventory/useInventory'
import { cookSummary } from '@shelftotable/core/recipes/format'
import type { ImportResult } from '@shelftotable/core/recipes/importClient'
import { ImportLinkForm } from './ImportLinkForm'
import { monogram, stockSummary, tintFor } from '@shelftotable/core/recipes/look'
import { RecipeForm } from './RecipeForm'
import { RecipeView } from './RecipeView'
import { WhatToCook } from './WhatToCook'
import { rankRecipes } from '@shelftotable/core/recipes/rank'
import { checkRecipe } from '@shelftotable/core/recipes/stock'
import type { RecipeStore } from '@shelftotable/core/recipes/store'
import type { SuggestClient } from '@shelftotable/core/recipes/suggestClient'
import type { Unit } from '@shelftotable/core/inventory/types'
import type { Cook, Recipe, RecipeInput } from '@shelftotable/core/recipes/types'
import { useRecipes } from './useRecipes'
import { LoadingOrRetry } from '../ui/LoadingOrRetry'

type View =
  | { name: 'list' }
  | { name: 'add'; imported?: RecipeInput & { sourceUrl: string } }
  | { name: 'import' }
  | { name: 'show'; id: string }
  | { name: 'edit'; recipe: Recipe }

export function RecipesScreen({
  store,
  inventory,
  request,
  importRecipe,
  suggest,
}: {
  store: RecipeStore
  inventory: InventoryStore
  /** A pick from the Add sheet: open the new recipe form or the link import. */
  request?: AddRequest | null
  /** Reads the recipe at a link; left out where importing isn't available. */
  importRecipe?: (url: string, units: Unit[]) => Promise<ImportResult>
  /** AI suggestions; left out where they aren't available. */
  suggest?: SuggestClient
}) {
  const recipes = useRecipes(store, inventory)
  const stocked = useInventory(inventory)
  const [view, setView] = useState<View>(() => viewFor(request) ?? { name: 'list' })
  // Kept apart from the view, so going back from a recipe returns to the same list.
  const [suggesting, setSuggesting] = useState(false)
  // A new pick while this screen is already open; a half-filled form of the same kind is kept.
  const [handled, setHandled] = useState(request?.id)
  if (request && request.id !== handled) {
    setHandled(request.id)
    const next = viewFor(request)
    // A blank new recipe replaces an imported draft; otherwise a half-filled form is kept.
    const replacesImported = next?.name === 'add' && view.name === 'add' && view.imported
    if (next && (view.name !== next.name || replacesImported)) setView(next)
  }
  const toList = () => setView({ name: 'list' })

  // Each recipe's cooks, newest first (listCooks is already in that order).
  const cooksByRecipe = useMemo(() => {
    const map = new Map<string, Cook[]>()
    for (const cook of recipes.cooks) {
      map.set(cook.recipeId, [...(map.get(cook.recipeId) ?? []), cook])
    }
    return map
  }, [recipes.cooks])

  const error = recipes.error && (
    <p role="alert" className="error">
      {recipes.error}
    </p>
  )

  if (recipes.loading || !recipes.reference) {
    return <LoadingOrRetry loading={recipes.loading} error={error} onRetry={recipes.retry} />
  }
  const { units } = recipes.reference

  // A recipe deleted on another phone drops back to the list.
  const recipe = view.name === 'show' ? recipes.recipes.find((r) => r.id === view.id) : undefined
  if (recipe) {
    return (
      <>
        {error}
        <RecipeView
          key={recipe.id}
          recipe={recipe}
          cooks={cooksByRecipe.get(recipe.id) ?? []}
          units={units}
          inventory={inventory}
          onBack={toList}
          onEdit={() => setView({ name: 'edit', recipe })}
          matches={recipes.matches}
          onCook={(input, uses) => recipes.cookRecipe(input, uses)}
          onRemoveCook={(id) => void recipes.removeCook(id)}
          onAddToList={recipes.addToShoppingList}
        />
      </>
    )
  }

  if (view.name === 'import') {
    return (
      <ImportLinkForm
        recipes={recipes.recipes}
        importRecipe={importRecipe && ((url) => importRecipe(url, units))}
        onImported={(imported) => setView({ name: 'add', imported })}
        onOpen={(id) => setView({ name: 'show', id })}
        onAddByHand={() => setView({ name: 'add' })}
        onCancel={toList}
      />
    )
  }

  if (view.name === 'add' || view.name === 'edit') {
    const editing = view.name === 'edit' ? view.recipe : undefined
    const imported = view.name === 'add' ? view.imported : undefined
    return (
      <>
        {error}
        <RecipeForm
          key={editing?.id ?? imported?.sourceUrl ?? 'new'}
          units={units}
          initial={editing}
          imported={imported}
          onSubmit={async (input) => {
            const saved = await recipes.saveRecipe(editing?.id ?? null, input)
            if (saved) setView({ name: 'show', id: saved.id })
          }}
          onCancel={() => {
            recipes.clearError()
            setView(editing ? { name: 'show', id: editing.id } : { name: 'list' })
          }}
          onDelete={
            editing &&
            (async () => {
              if (!window.confirm(`Delete ${editing.title} and its cook log?`)) return
              if (await recipes.removeRecipe(editing.id)) toList()
            })
          }
        />
      </>
    )
  }

  function suggestions() {
    // Without the inventory every recipe would look like it's missing everything.
    if (stocked.loading) return <p className="hint">Checking what’s in stock…</p>
    if (stocked.error) {
      return (
        <p role="alert" className="error">
          {stocked.error}
        </p>
      )
    }
    return (
      <WhatToCook
        ranked={rankRecipes({
          recipes: recipes.recipes,
          stocked: stocked.batches,
          units,
          matches: recipes.matches,
          cooks: recipes.cooks,
        })}
        cooksByRecipe={cooksByRecipe}
        shoppingList={recipes.shoppingList}
        stocked={stocked.batches}
        suggest={suggest}
        onOpen={(id) => setView({ name: 'show', id })}
        onAddToList={recipes.addToShoppingList}
      />
    )
  }

  return (
    <>
      {error}
      {recipes.recipes.length === 0 ? (
        <p className="hint">No recipes yet. Tap + to add one the household cooks.</p>
      ) : (
        <div className="toolbar" role="group" aria-label="Show">
          <button type="button" aria-pressed={!suggesting} onClick={() => setSuggesting(false)}>
            All recipes
          </button>
          <button type="button" aria-pressed={suggesting} onClick={() => setSuggesting(true)}>
            What can I cook?
          </button>
        </div>
      )}
      {suggesting && recipes.recipes.length > 0 ? (
        suggestions()
      ) : (
        <ul className="recipes">
          {recipes.recipes.map((recipe) => {
            const summary = stocked.loading
              ? null
              : stockSummary(checkRecipe(recipe, stocked.batches, units))
            return (
              <li key={recipe.id}>
                <button
                  type="button"
                  className="recipe-card"
                  onClick={() => setView({ name: 'show', id: recipe.id })}
                >
                  <span className={`monogram tint-${tintFor(recipe.id)}`} aria-hidden="true">
                    {monogram(recipe.title)}
                  </span>
                  <span className="recipe-text">
                    <span className="recipe-title">{recipe.title}</span>
                    {summary && (
                      <span className={`stock-line tone-${summary.tone}`}>{summary.text}</span>
                    )}
                    <span className="meta">{cookSummary(cooksByRecipe.get(recipe.id) ?? [])}</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}

function viewFor(request: AddRequest | null | undefined): View | null {
  if (request?.action === 'recipe') return { name: 'add' }
  if (request?.action === 'importRecipe') return { name: 'import' }
  return null
}
