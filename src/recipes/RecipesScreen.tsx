import { useMemo, useState } from 'react'
import type { AddRequest } from '../nav/AddSheet'
import type { InventoryStore } from '../inventory/store'
import { useInventory } from '../inventory/useInventory'
import { cookSummary } from './format'
import { monogram, stockSummary, tintFor } from './look'
import { RecipeForm } from './RecipeForm'
import { RecipeView } from './RecipeView'
import { checkRecipe } from './stock'
import type { RecipeStore } from './store'
import type { Cook, Recipe } from './types'
import { useRecipes } from './useRecipes'

type View =
  | { name: 'list' }
  | { name: 'add' }
  | { name: 'show'; id: string }
  | { name: 'edit'; recipe: Recipe }

export function RecipesScreen({
  store,
  inventory,
  request,
}: {
  store: RecipeStore
  inventory: InventoryStore
  /** A pick from the Add sheet: open the new recipe form. */
  request?: AddRequest | null
}) {
  const recipes = useRecipes(store, inventory)
  const stocked = useInventory(inventory)
  const [view, setView] = useState<View>(() =>
    request?.action === 'recipe' ? { name: 'add' } : { name: 'list' },
  )
  // A new pick while this screen is already open; a half-filled new recipe is kept.
  const [handled, setHandled] = useState(request?.id)
  if (request && request.id !== handled) {
    setHandled(request.id)
    if (request.action === 'recipe' && view.name !== 'add') setView({ name: 'add' })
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
    return (
      <>
        {error}
        {recipes.loading ? (
          <p role="status">Loading…</p>
        ) : (
          <button type="button" onClick={recipes.retry}>
            Try again
          </button>
        )}
      </>
    )
  }
  const { units } = recipes.reference

  // A recipe deleted on another phone drops back to the list.
  const recipe = view.name === 'show' ? recipes.recipes.find((r) => r.id === view.id) : undefined
  if (recipe) {
    return (
      <>
        {error}
        <RecipeView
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

  if (view.name === 'add' || view.name === 'edit') {
    const editing = view.name === 'edit' ? view.recipe : undefined
    return (
      <>
        {error}
        <RecipeForm
          key={editing?.id ?? 'new'}
          units={units}
          initial={editing}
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

  return (
    <>
      {error}
      {recipes.recipes.length === 0 ? (
        <p className="hint">No recipes yet. Tap + to add one the household cooks.</p>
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
