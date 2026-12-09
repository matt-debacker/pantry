import { useMemo, useState } from 'react'
import { formatAmount } from '../inventory/reference'
import type { InventoryStore } from '../inventory/store'
import type { Unit } from '../inventory/types'
import { useInventory } from '../inventory/useInventory'
import { cookSummary } from './format'
import { checkRecipe, missingItems, type StockStatus } from './stock'
import type { Cook, Ingredient, Recipe, ShoppingItemInput } from './types'

interface Props {
  recipe: Recipe
  /** This recipe's cooks, newest first. */
  cooks: Cook[]
  units: Unit[]
  inventory: InventoryStore
  onBack: () => void
  onEdit: () => void
  onAddToList: (items: ShoppingItemInput[]) => Promise<boolean>
}

const STATUS_TEXT: Record<StockStatus, string> = {
  enough: 'In stock',
  some: 'Not enough',
  unknown: 'In stock, check amount',
  missing: 'Missing',
}

function ingredientText(i: Ingredient, units: Unit[]) {
  const amount =
    i.amount === null ? '' : i.unit ? `${formatAmount(i.amount, i.unit, units)} ` : `${i.amount} `
  return `${amount}${i.name}${i.note ? `, ${i.note}` : ''}`
}

export function RecipeView(props: Props) {
  const { recipe, cooks, units } = props
  const { batches, loading } = useInventory(props.inventory)
  const [status, setStatus] = useState<string | null>(null)

  const stock = useMemo(() => checkRecipe(recipe, batches, units), [recipe, batches, units])
  const toBuy = useMemo(() => missingItems(recipe, stock), [recipe, stock])

  async function addMissing() {
    if (await props.onAddToList(toBuy)) {
      const n = toBuy.length
      setStatus(`Added ${n} item${n === 1 ? '' : 's'} to the shopping list.`)
    }
  }

  return (
    <article className="recipe-view" aria-label={recipe.title}>
      <div className="toolbar">
        <button type="button" onClick={props.onBack}>
          ← Recipes
        </button>
        <h2>{recipe.title}</h2>
        <button type="button" onClick={props.onEdit}>
          Edit
        </button>
      </div>
      <p className="meta">{cookSummary(cooks)}</p>

      <h3>Ingredients</h3>
      {recipe.ingredients.length === 0 ? (
        <p className="empty">No ingredients listed.</p>
      ) : (
        <ul className="ingredient-stock">
          {stock.map((s, index) => (
            <li key={index} className={`stock-${s.status}`}>
              <span>{ingredientText(s.ingredient, units)}</span>
              <span className="stock-status" title={s.matches.join(', ')}>
                {loading ? '…' : STATUS_TEXT[s.status]}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="actions">
        <button type="button" disabled={loading || toBuy.length === 0} onClick={addMissing}>
          Add missing to shopping list
        </button>
      </div>
      {status && <p role="status">{status}</p>}

      {recipe.steps.length > 0 && (
        <>
          <h3>Steps</h3>
          <ol className="steps">
            {recipe.steps.map((step, index) => (
              <li key={index}>{step}</li>
            ))}
          </ol>
        </>
      )}
    </article>
  )
}
