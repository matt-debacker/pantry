import { Fragment, useId, useMemo, useState } from 'react'
import { describeExpiry } from '@shelftotable/core/inventory/dates'
import { formatAmount } from '@shelftotable/core/inventory/reference'
import type { StockedBatch, Unit } from '@shelftotable/core/inventory/types'
import { Icon, type IconName } from '../ui/icons'
import { Sheet } from '../ui/Sheet'
import { addedText, notYetListed } from '@shelftotable/core/shopping/lines'
import { AiMark } from './AiMark'
import { CookConfirm } from './CookConfirm'
import { CookForm } from './CookForm'
import { cookSummary, formatDate } from '@shelftotable/core/recipes/format'
import { stockSummary, tintFor } from '@shelftotable/core/recipes/look'
import { allOfIngredient, checkRecipe } from '@shelftotable/core/recipes/matching'
import { bySection } from '@shelftotable/core/recipes/sections'
import {
  missingItems,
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
  ShoppingItem,
  ShoppingItemInput,
} from '@shelftotable/core/recipes/types'
import { recipeTier, tierOf } from '@shelftotable/core/recipes/tiers'
import { RecipePhoto } from './RecipePhoto'
import { TierLabel } from './TierLabel'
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
  /** Opens on the first step of logging a cook. */
  startCooking?: boolean
  onEdit: () => void
  /** Remembered ingredient-to-product matches. */
  matches: IngredientMatch[]
  /** Names of what the household always has. */
  staples: string[]
  shoppingList: ShoppingItem[]
  /** Logs the cook and takes the confirmed amounts off the inventory. */
  onCook: (input: CookInput, uses: CookUse[]) => Promise<boolean>
  onRemoveCook: (id: string) => void
  /** Adds the items not on the list yet; resolves to how many, or null when it failed. */
  onAddToList: (items: ShoppingItemInput[]) => Promise<number | null>
  /** Loads the photo it was imported from; left out where photos aren't kept. */
  loadPhoto?: (path: string) => Promise<Blob>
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
  const { recipe, cooks, units, matches, staples, shoppingList, batches } = props
  const loading = props.stockLoading
  // The open step of logging a cook: the form, then confirming the ingredients.
  const [logging, setLogging] = useState<'form' | 'confirm' | null>(
    props.startCooking ? 'form' : null,
  )
  // The date, rating and notes from the form, kept so that Back shows them again.
  const [draft, setDraft] = useState<CookInput | null>(null)
  const [cookStatus, setCookStatus] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  const stock = useMemo(
    () => checkRecipe(recipe, batches, units, matches, staples),
    [recipe, batches, units, matches, staples],
  )
  const toBuy = useMemo(() => missingItems(recipe, stock), [recipe, stock])
  const summary = loading ? null : stockSummary(stock)

  const { busy, run } = useOneAtATime()
  const sectionId = useId()

  // Read from the list itself, so it still holds after leaving the recipe and coming back.
  const isListed = (items: ShoppingItemInput[]) =>
    items.length > 0 && notYetListed(items, shoppingList).length === 0
  const missingListed = isListed(toBuy)

  /** Adds the items unless an add is already running; resolves to how many, or null. */
  async function addItems(items: ShoppingItemInput[]) {
    return (await run(() => props.onAddToList(items))) ?? null
  }
  async function addMissing() {
    const added = await addItems(toBuy)
    if (added === null) return
    setStatus(addedText(added))
  }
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
        <TierLabel tier={recipeTier(cooks)} badge />
        {summary && <span className={`badge tone-${summary.tone}`}>{summary.text}</span>}
        {recipe.source === 'ai' && <AiMark />}
        <span className="meta">{cookSummary(cooks)}</span>
      </p>
      {!!recipe.tags?.length && (
        <ul className="recipe-tags" aria-label="Tags">
          {recipe.tags.map((tag) => (
            <li key={tag}>{tag}</li>
          ))}
        </ul>
      )}
      {original && (
        <p className="meta recipe-source">
          <a href={original.href} target="_blank" rel="noopener noreferrer">
            View original
          </a>{' '}
          on {original.hostname.replace(/^www\./, '')}
        </p>
      )}
      {recipe.photoPath && props.loadPhoto && (
        <RecipePhoto title={recipe.title} path={recipe.photoPath} loadPhoto={props.loadPhoto} />
      )}

      <h3>Ingredients</h3>
      {recipe.ingredients.length === 0 ? (
        <p className="empty">No ingredients listed.</p>
      ) : (
        bySection(stock, (s) => s.ingredient.section).map(({ section, items }, group) => (
          <Fragment key={group}>
            {section && (
              <h4 className="ingredient-section" id={`${sectionId}-${group}`}>
                {section}
              </h4>
            )}
            <ul
              className={
                !section && group > 0 ? 'ingredient-stock after-section' : 'ingredient-stock'
              }
              aria-labelledby={section ? `${sectionId}-${group}` : undefined}
              aria-label={!section && group > 0 ? 'Not in a section' : undefined}
            >
              {items.map((s, index) => (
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
                    <AddAnyway
                      name={s.ingredient.name}
                      listed={isListed(allOfIngredient(recipe, s.ingredient.name))}
                      busy={busy}
                      onAdd={() => void addItems(allOfIngredient(recipe, s.ingredient.name))}
                    />
                  )}
                </li>
              ))}
            </ul>
          </Fragment>
        ))
      )}
      <div className="actions recipe-actions">
        <button
          type="button"
          disabled={loading || busy || missingListed || toBuy.length === 0}
          onClick={addMissing}
        >
          {missingListed ? 'On the shopping list' : 'Add missing to list'}
        </button>
        <button
          type="button"
          className="primary"
          // The confirm step needs the inventory; without it every line would read "nothing in stock".
          disabled={loading}
          onClick={() => {
            setCookStatus(null)
            setDraft(null)
            setLogging('form')
          }}
        >
          Mark as cooked
        </button>
      </div>
      {status && missingListed && <p role="status">{status}</p>}
      {cookStatus && !logging && <p role="status">{cookStatus}</p>}

      {logging && (
        <Sheet
          label="Log a cook"
          onClose={() => {
            setLogging(null)
            setDraft(null)
          }}
          closeOn="buttons"
          className="form-sheet"
        >
          {logging === 'confirm' && draft ? (
            <CookConfirm
              recipe={recipe}
              batches={batches}
              units={units}
              matches={matches}
              staples={staples}
              onBack={() => setLogging('form')}
              onConfirm={async (uses) => {
                if (await props.onCook(draft, uses)) {
                  setLogging(null)
                  setDraft(null)
                  setCookStatus('Cook logged and ingredients taken off.')
                } else {
                  throw new Error('Couldn’t save the cook. Try again.')
                }
              }}
            />
          ) : (
            <CookForm
              recipeId={recipe.id}
              initial={draft}
              onNext={(input) => {
                setDraft(input)
                setLogging('confirm')
              }}
              onCancel={() => setLogging(null)}
            />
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
                <TierLabel tier={tierOf(cook.rating)} />
              </span>
              {cook.notes && <p>{cook.notes}</p>}
              <button
                type="button"
                className="quiet danger-text"
                aria-label={`Delete cook on ${formatDate(cook.cookedOn)}`}
                onClick={() => {
                  if (
                    window.confirm(
                      'Delete this cook from the log? Its ingredients won’t be put back in the pantry.',
                    )
                  )
                    props.onRemoveCook(cook.id)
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

/** Lists an ingredient although something similar is in stock. */
function AddAnyway(props: { name: string; listed: boolean; busy: boolean; onAdd: () => void }) {
  return (
    <button
      type="button"
      className="quiet"
      aria-label={`Add ${props.name} to shopping list`}
      disabled={props.busy || props.listed}
      onClick={props.onAdd}
    >
      {props.listed ? 'On the list' : 'Add to list'}
    </button>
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
