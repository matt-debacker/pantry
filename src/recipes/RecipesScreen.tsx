import { useMemo, useState } from 'react'
import type { InventoryStore } from '../inventory/store'
import { cookSummary } from './format'
import { RecipeForm } from './RecipeForm'
import type { RecipeStore } from './store'
import type { Cook, Recipe } from './types'
import { useRecipes } from './useRecipes'

type View = { name: 'list' } | { name: 'add' } | { name: 'edit'; recipe: Recipe }

export function RecipesScreen({
  store,
  inventory,
}: {
  store: RecipeStore
  inventory: InventoryStore
}) {
  const recipes = useRecipes(store, inventory)
  const [view, setView] = useState<View>({ name: 'list' })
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

  if (view.name !== 'list') {
    const editing = view.name === 'edit' ? view.recipe : undefined
    return (
      <>
        {error}
        <RecipeForm
          key={editing?.id ?? 'new'}
          units={units}
          initial={editing}
          onSubmit={async (input) => {
            if (await recipes.saveRecipe(editing?.id ?? null, input)) toList()
          }}
          onCancel={() => {
            recipes.clearError()
            toList()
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
      <div className="toolbar">
        <h2>Recipes</h2>
        <button type="button" className="primary" onClick={() => setView({ name: 'add' })}>
          New recipe
        </button>
      </div>
      {recipes.recipes.length === 0 ? (
        <p className="hint">No recipes yet. Add one the household cooks.</p>
      ) : (
        <ul className="recipes">
          {recipes.recipes.map((recipe) => (
            <li key={recipe.id}>
              <button
                type="button"
                className="recipe-link"
                onClick={() => setView({ name: 'edit', recipe })}
              >
                <span className="recipe-title">{recipe.title}</span>
                <span className="meta">{cookSummary(cooksByRecipe.get(recipe.id) ?? [])}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
