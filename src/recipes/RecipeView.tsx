import { useMemo, useRef, useState } from 'react'
import { formatAmount } from '../inventory/reference'
import type { InventoryStore } from '../inventory/store'
import type { Unit } from '../inventory/types'
import { useInventory } from '../inventory/useInventory'
import { CookForm } from './CookForm'
import { cookSummary, formatDate } from './format'
import { checkRecipe, missingItems, type StockStatus } from './stock'
import type { Cook, CookInput, Ingredient, Recipe, ShoppingItemInput } from './types'

interface Props {
  recipe: Recipe
  /** This recipe's cooks, newest first. */
  cooks: Cook[]
  units: Unit[]
  inventory: InventoryStore
  onBack: () => void
  onEdit: () => void
  onLogCook: (input: CookInput) => Promise<boolean>
  onRemoveCook: (id: string) => void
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
  const [logging, setLogging] = useState(false)
  const [cookStatus, setCookStatus] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  const stock = useMemo(() => checkRecipe(recipe, batches, units), [recipe, batches, units])
  const toBuy = useMemo(() => missingItems(recipe, stock), [recipe, stock])

  // What was last added, so the same items can't be added twice by a double tap
  // or a second press. A change in stock (or the recipe) allows adding again.
  const toBuyKey = JSON.stringify(toBuy)
  const [addedKey, setAddedKey] = useState<string | null>(null)
  const adding = useRef(false)
  const [busy, setBusy] = useState(false)

  async function addMissing() {
    if (adding.current) return
    adding.current = true
    setBusy(true)
    try {
      if (await props.onAddToList(toBuy)) {
        const n = toBuy.length
        setAddedKey(toBuyKey)
        setStatus(`Added ${n} item${n === 1 ? '' : 's'} to the shopping list.`)
      }
    } finally {
      adding.current = false
      setBusy(false)
    }
  }
  const alreadyAdded = addedKey === toBuyKey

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
        <button
          type="button"
          disabled={loading || busy || alreadyAdded || toBuy.length === 0}
          onClick={addMissing}
        >
          {alreadyAdded ? 'Added to shopping list' : 'Add missing to shopping list'}
        </button>
        <button
          type="button"
          className="primary"
          onClick={() => {
            setCookStatus(null)
            setLogging(true)
          }}
        >
          Mark as cooked
        </button>
      </div>
      {status && alreadyAdded && <p role="status">{status}</p>}
      {cookStatus && !logging && <p role="status">{cookStatus}</p>}

      {logging && (
        <CookForm
          recipeId={recipe.id}
          onSubmit={async (input) => {
            if (await props.onLogCook(input)) {
              setLogging(false)
              setCookStatus('Cook logged.')
            }
          }}
          onCancel={() => setLogging(false)}
        />
      )}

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

      <h3>Cook log</h3>
      {cooks.length === 0 ? (
        <p className="empty">Not cooked yet.</p>
      ) : (
        <ul className="cook-log">
          {cooks.map((cook) => (
            <li key={cook.id}>
              <span>
                <strong>{formatDate(cook.cookedOn)}</strong>
                {cook.rating !== null && (
                  <span aria-label={`${cook.rating} of 5 stars`}> {'★'.repeat(cook.rating)}</span>
                )}
              </span>
              {cook.notes && <p>{cook.notes}</p>}
              <button
                type="button"
                className="danger"
                aria-label={`Delete cook on ${formatDate(cook.cookedOn)}`}
                onClick={() => {
                  if (window.confirm('Delete this cook from the log?')) props.onRemoveCook(cook.id)
                }}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </article>
  )
}
