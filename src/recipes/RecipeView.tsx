import { useMemo, useState } from 'react'
import { describeExpiry } from '@shelftotable/core/inventory/dates'
import { formatAmount } from '@shelftotable/core/inventory/reference'
import type { StockedBatch, Unit } from '@shelftotable/core/inventory/types'
import { Icon, type IconName } from '../ui/icons'
import { Sheet } from '../ui/Sheet'
import { addedText } from '@shelftotable/core/shopping/lines'
import { CookConfirm } from './CookConfirm'
import { CookForm } from './CookForm'
import { cookSummary, formatDate } from '@shelftotable/core/recipes/format'
import { stockSummary, tintFor } from '@shelftotable/core/recipes/look'
import { checkRecipe } from '@shelftotable/core/recipes/matching'
import {
  missingItems,
  wholeIngredient,
  type IngredientStock,
  type StockStatus,
} from '@shelftotable/core/recipes/stock'
import type {
  Cook,
  CookInput,
  CookUse,
  Ingredient,
  IngredientMatch,
  Recipe,
  ShoppingItemInput,
} from '@shelftotable/core/recipes/types'
import { useOneAtATime } from '../ui/useOneAtATime'

interface Props {
  recipe: Recipe
  /** This recipe's cooks, newest first. */
  cooks: Cook[]
  units: Unit[]
  /** What's in stock, which isn't known yet while `stockLoading`. */
  batches: StockedBatch[]
  stockLoading: boolean
  onBack: () => void
  onEdit: () => void
  /** Remembered ingredient-to-product matches. */
  matches: IngredientMatch[]
  /** Names of what the household always has. */
  staples: string[]
  /** Logs the cook and takes the confirmed amounts off the inventory. */
  onCook: (input: CookInput, uses: CookUse[]) => Promise<boolean>
  onRemoveCook: (id: string) => void
  /** Adds the items not on the list yet; resolves to how many, or null when it failed. */
  onAddToList: (items: ShoppingItemInput[]) => Promise<number | null>
}

const STATUS_ICONS: Record<StockStatus, IconName> = {
  enough: 'check',
  some: 'half',
  unknown: 'half',
  similar: 'half',
  expired: 'cross',
  missing: 'cross',
}

const STATUS_TEXT: Record<Exclude<StockStatus, 'similar' | 'expired'>, string> = {
  enough: 'In stock',
  some: 'Not enough',
  unknown: 'In stock, check amount',
  missing: 'Missing',
}

function statusText({ status, matches, expiredOn, staple }: IngredientStock) {
  if (staple) return 'Always have'
  if (status === 'similar') return `${matches[0]} may work`
  if (status === 'expired') return describeExpiry(expiredOn)
  return STATUS_TEXT[status]
}

function ingredientText(i: Ingredient, units: Unit[]) {
  const amount =
    i.amount === null ? '' : i.unit ? `${formatAmount(i.amount, i.unit, units)} ` : `${i.amount} `
  return `${amount}${i.name}${i.note ? `, ${i.note}` : ''}`
}

export function RecipeView(props: Props) {
  const { recipe, cooks, units, matches, staples, batches, stockLoading: loading } = props
  const [logging, setLogging] = useState(false)
  // The date, rating and notes from step one, while step two (confirm) is showing.
  const [draft, setDraft] = useState<CookInput | null>(null)
  const [cookStatus, setCookStatus] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  const stock = useMemo(
    () => checkRecipe(recipe, batches, units, matches, staples),
    [recipe, batches, units, matches, staples],
  )
  const toBuy = useMemo(() => missingItems(recipe, stock), [recipe, stock])
  const summary = loading ? null : stockSummary(stock)

  // What was last added, so the same items can't be added twice by a double tap
  // or a second press. A change in stock (or the recipe) allows adding again.
  const toBuyKey = JSON.stringify(toBuy)
  const [addedKey, setAddedKey] = useState<string | null>(null)
  const { busy, run } = useOneAtATime()

  // Ingredients put on the list although something similar is in stock. Adding reloads the
  // recipes, so they are remembered by name and not by object.
  const [addedAnyway, setAddedAnyway] = useState<ReadonlySet<string>>(new Set())

  /** Adds the items unless an add is already running; resolves to how many, or null. */
  async function addItems(items: ShoppingItemInput[]) {
    return (await run(() => props.onAddToList(items))) ?? null
  }
  async function addMissing() {
    const added = await addItems(toBuy)
    if (added === null) return
    setAddedKey(toBuyKey)
    setStatus(addedText(added))
  }
  async function addAnyway(ingredient: Ingredient) {
    if ((await addItems([wholeIngredient(recipe, ingredient)])) === null) return
    setAddedAnyway((names) => new Set(names).add(ingredient.name))
  }
  const alreadyAdded = addedKey === toBuyKey
  const original = webLink(recipe.sourceUrl)

  return (
    <article className="recipe-view" aria-label={recipe.title}>
      <div className={`recipe-band tint-${tintFor(recipe.id)}`} aria-hidden="true" />
      <div className="detail-bar">
        <button
          type="button"
          className="icon-button"
          aria-label="Back to recipes"
          onClick={props.onBack}
        >
          <Icon name="back" size={20} />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="Edit recipe"
          onClick={props.onEdit}
        >
          <Icon name="edit" size={20} />
        </button>
      </div>
      <h2 className="recipe-name">{recipe.title}</h2>
      <p className="recipe-meta">
        {summary && <span className={`badge tone-${summary.tone}`}>{summary.text}</span>}
        <span className="meta">{cookSummary(cooks)}</span>
      </p>
      {original && (
        <p className="meta recipe-source">
          <a href={original.href} target="_blank" rel="noopener noreferrer">
            View original
          </a>{' '}
          on {original.hostname.replace(/^www\./, '')}
        </p>
      )}

      <h3>Ingredients</h3>
      {recipe.ingredients.length === 0 ? (
        <p className="empty">No ingredients listed.</p>
      ) : (
        <ul className="ingredient-stock">
          {stock.map((s, index) => (
            <li key={index} className={loading ? 'stock-loading' : `stock-${s.status}`}>
              {!loading && (
                <span className="stock-icon">
                  <Icon name={STATUS_ICONS[s.status]} size={16} />
                </span>
              )}
              <span className="ingredient-text">{ingredientText(s.ingredient, units)}</span>
              <span className="stock-status" title={s.matches.join(', ')}>
                {loading ? '…' : statusText(s)}
              </span>
              {!loading && s.status === 'similar' && (
                <button
                  type="button"
                  className="quiet"
                  aria-label={`Add ${s.ingredient.name} to shopping list`}
                  disabled={busy || addedAnyway.has(s.ingredient.name)}
                  onClick={() => void addAnyway(s.ingredient)}
                >
                  {addedAnyway.has(s.ingredient.name) ? 'On the list' : 'Add to list'}
                </button>
              )}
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
          // The confirm step needs the inventory; without it every line would read "nothing in stock".
          disabled={loading}
          onClick={() => {
            setCookStatus(null)
            setDraft(null)
            setLogging(true)
          }}
        >
          Mark as cooked
        </button>
      </div>
      {status && alreadyAdded && <p role="status">{status}</p>}
      {cookStatus && !logging && <p role="status">{cookStatus}</p>}

      {logging && (
        <Sheet
          label="Log a cook"
          onClose={() => {
            setLogging(false)
            setDraft(null)
          }}
          closeOn="buttons"
          className="form-sheet"
        >
          {draft ? (
            <CookConfirm
              recipe={recipe}
              batches={batches}
              units={units}
              matches={matches}
              staples={staples}
              onBack={() => setDraft(null)}
              onConfirm={async (uses) => {
                if (await props.onCook(draft, uses)) {
                  setLogging(false)
                  setDraft(null)
                  setCookStatus('Cook logged and ingredients taken off.')
                } else {
                  throw new Error('Couldn’t save the cook. Try again.')
                }
              }}
            />
          ) : (
            <CookForm recipeId={recipe.id} onNext={setDraft} onCancel={() => setLogging(false)} />
          )}
        </Sheet>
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
              <span className="cook-when">
                <strong>{formatDate(cook.cookedOn)}</strong>
                {cook.rating !== null && (
                  <span className="cook-stars" aria-label={`${cook.rating} of 5 stars`}>
                    {'★'.repeat(cook.rating)}
                    <span className="stars-off">{'★'.repeat(5 - cook.rating)}</span>
                  </span>
                )}
              </span>
              {cook.notes && <p>{cook.notes}</p>}
              <button
                type="button"
                className="quiet danger-text"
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

/** The recipe's source as a link, only when it is an http(s) address. */
function webLink(url: string | null): URL | null {
  if (!url) return null
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed : null
  } catch {
    return null
  }
}
