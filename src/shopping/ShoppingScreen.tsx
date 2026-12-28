import { useEffect, useMemo, useRef, useState } from 'react'
import { useHouseholdData } from '../household/useHouseholdData'
import { toSections } from '../inventory/pantryView'
import { settledCategory } from '../inventory/suggestions'
import type { AddRequest } from '../nav/AddSheet'
import { checkRecipe } from '@shelftotable/core/recipes/matching'
import { parseTypedItem } from '@shelftotable/core/recipes/parseIngredient'
import { missingItems } from '@shelftotable/core/recipes/stock'
import type { Recipe } from '@shelftotable/core/recipes/types'
import { LoadingOrRetry } from '../ui/LoadingOrRetry'
import { Sheet } from '../ui/Sheet'
import { LineForm } from './LineForm'
import { PutAwaySheet } from './PutAwaySheet'
import { StockLine } from './StockLine'
import {
  addedText,
  lineListing,
  lineText,
  shoppingLines,
  type ShoppingLine,
} from '@shelftotable/core/shopping/lines'
import { AddLine } from '../ui/AddLine'
import { ErrorMessage } from '../ui/ErrorMessage'
import { ErrorToast } from '../ui/ErrorToast'
import { Tabs } from '../ui/Tabs'
import { tabPanelProps } from '../ui/tabPanelProps'
import { useUndo } from '../ui/useUndo'

/** Where lines go when nothing says what category they are. */
const OTHER = 'other'

/** How long a status message stays up. */
const STATUS_MS = 5000

const itemIds = (lines: ShoppingLine[]) => lines.flatMap((line) => line.items.map((i) => i.id))

/**
 * The household's shared shopping list, with a tab for the lines still to buy, grouped by category,
 * and one for those bought. Changes from other members arrive live through the recipe store's subscription.
 */
export function ShoppingScreen({
  request,
}: {
  /** A pick from the Add sheet: focus the new item field. */
  request?: AddRequest | null
}) {
  const { store, recipes, inventory: stocked } = useHouseholdData()
  const [name, setName] = useState('')
  // The line being edited or added to the pantry, by key, the bought lines being added together, or
  // the recipe picker. Those lines are kept as they were, so one bought meanwhile isn't added unseen.
  const [sheet, setSheet] = useState<
    { edit: string } | { stock: string } | { stockAll: ShoppingLine[] } | 'recipes' | null
  >(null)
  const [status, setStatus] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [tab, setTab] = useState<'buy' | 'bought'>('buy')
  // A pick from the Add sheet is for the new item field, which is on the To buy tab.
  const [handled, setHandled] = useState(request?.id)
  if (request && request.id !== handled) {
    setHandled(request.id)
    setTab('buy')
  }
  const field = useRef<HTMLInputElement>(null)
  const { offer: offerUndo, toast: undoToast } = useUndo()
  const lines = useMemo(
    () => shoppingLines(recipes.shoppingList, recipes.recipes),
    [recipes.shoppingList, recipes.recipes],
  )

  // A status message fades after a few seconds, so it can't go stale.
  useEffect(() => {
    if (!status) return
    const timer = setTimeout(() => setStatus(null), STATUS_MS)
    return () => clearTimeout(timer)
  }, [status])

  const loaded = !recipes.loading && recipes.reference !== null
  useEffect(() => {
    if (loaded && request?.action === 'listItem') field.current?.focus()
  }, [loaded, request])

  if (!loaded || !recipes.reference) {
    return (
      <LoadingOrRetry
        loading={recipes.loading}
        error={<ErrorMessage>{recipes.error}</ErrorMessage>}
        onRetry={recipes.retry}
      />
    )
  }
  const { units, categories } = recipes.reference
  const categoryOf = (name: string) => settledCategory(name, stocked.products, categories) ?? OTHER
  const categoryLabel = (code: string) => categories.find((c) => c.code === code)?.label ?? code
  const recipeTitles = new Map(recipes.recipes.map((r) => [r.id, r.title]))
  // A line deleted or merged away on another phone closes its sheet.
  const lineFor = (key: string | undefined) => lines.find((l) => l.key === key)
  const editing = lineFor(
    typeof sheet === 'object' && sheet && 'edit' in sheet ? sheet.edit : undefined,
  )
  const stocking = lineFor(
    typeof sheet === 'object' && sheet && 'stock' in sheet ? sheet.stock : undefined,
  )
  // Lines taken off the list or unticked on another phone leave the sheet too.
  const boughtIds = new Set(recipes.shoppingList.flatMap((i) => (i.checkedAt ? [i.id] : [])))
  const stockingAll =
    typeof sheet === 'object' && sheet && 'stockAll' in sheet
      ? sheet.stockAll.filter((line) => line.items.some((i) => boughtIds.has(i.id)))
      : []
  const closeSheet = () => setSheet(null)
  const toBuy = lines.filter((line) => !line.bought)
  const bought = lines.filter((line) => line.bought)
  const groups = toSections(
    toBuy.map((line) => ({ line, category: categoryOf(line.name) })),
    categories.map((c) => c.code),
  )

  async function add() {
    setAdding(true)
    const item = { ...parseTypedItem(name, units), recipeId: null }
    const added = await recipes.addToShoppingList([item])
    // The next item may have been typed while this one was saving.
    if (added !== null) setName((now) => (now === name ? '' : now))
    if (added === 0) {
      const listed = lineListing(item, lines)
      setStatus(
        listed && item.amount !== null && listed.amount !== item.amount
          ? `Already on the list: ${lineText(listed, units)}. Tap it to change the amount.`
          : `${lineText(item, units)} is already on the list.`,
      )
    } else if (added !== null) {
      // The item joins its group, which can be off screen, so say which one.
      setStatus(null)
      offerUndo(`${lineText(item, units)} added to ${categoryLabel(categoryOf(item.name))}.`)
    }
    setAdding(false)
  }

  async function addFromRecipe(recipe: Recipe) {
    setSheet(null)
    const stock = checkRecipe(recipe, stocked.batches, units, recipes.matches, recipes.staples)
    const missing = missingItems(recipe, stock)
    if (missing.length === 0) {
      return setStatus(
        stock.some((s) => s.status === 'similar')
          ? `Nothing added: what’s in stock may work for ${recipe.title}. Open the recipe to check.`
          : `Everything for ${recipe.title} is in stock.`,
      )
    }
    const added = await recipes.addToShoppingList(missing)
    if (added !== null) setStatus(addedText(added))
  }

  /** Ticks a line as bought, or back to buy. Either way it moves to the other tab. */
  async function toggle(line: ShoppingLine) {
    const ids = itemIds([line])
    const checked = !line.bought
    const saved = recipes.checkShoppingItems(ids, checked)
    const text = lineText(line, units)
    const withdraw = offerUndo(
      checked ? `${text} marked as bought.` : `${text} moved back to To buy.`,
      () => void recipes.checkShoppingItems(ids, !checked),
    )
    if (!(await saved)) withdraw()
  }

  /** Removes lines, then offers to bring them back. `many` says what several of them were. */
  async function remove(gone: ShoppingLine[], many = 'items') {
    const items = gone.flatMap((line) => line.items)
    const what = gone.length === 1 ? lineText(gone[0], units) : `${gone.length} ${many}`
    if (!(await recipes.removeShoppingItems(itemIds(gone), { atOnce: true }))) return
    offerUndo(`Removed ${what}.`, () => void recipes.restoreShoppingItems(items))
  }

  /** Takes lines now in the pantry off the list. Any that failed to save stay in the sheet. */
  async function putAway(added: ShoppingLine[], all: boolean) {
    const count = added.length
    if (all) {
      closeSheet()
      offerUndo(`Added ${count === 1 ? '1 item' : `${count} items`} to the pantry.`)
    } else {
      // Out of the sheet before the list, so a failed removal can't lead to a second add.
      setSheet((now) =>
        typeof now === 'object' && now && 'stockAll' in now
          ? { stockAll: now.stockAll.filter((line) => !added.includes(line)) }
          : now,
      )
    }
    await recipes.removeShoppingItems(itemIds(added), { atOnce: true })
  }

  /** How many lines the tab holds, beside the button that clears them all. */
  const listBar = (count: number, clear: string, onClear: () => void) => (
    <div className="section-bar">
      <span className="meta">{count === 1 ? '1 item' : `${count} items`}</span>
      <button type="button" className="quiet" onClick={onClear}>
        {clear}
      </button>
    </div>
  )

  const row = (line: ShoppingLine) => {
    const text = lineText(line, units)
    return (
      <li key={line.key} className={line.bought ? 'shopping-line bought' : 'shopping-line'}>
        {/* The label widens the checkbox's tap target to 44px. */}
        <label className="check-target">
          <input
            type="checkbox"
            aria-label={text}
            checked={line.bought}
            onChange={() => void toggle(line)}
          />
        </label>
        <button
          type="button"
          className="line-text"
          aria-label={`Edit ${text}`}
          onClick={() => {
            // The sheet shows its own failed save, not one from the list behind it.
            recipes.clearError()
            setSheet({ edit: line.key })
          }}
        >
          <span className="line-name">{text}</span>
          {line.recipes.length > 0 && <span className="meta">For {line.recipes.join(', ')}</span>}
        </button>
        {line.bought ? (
          <button
            type="button"
            className="quiet"
            aria-label={`Add ${text} to pantry`}
            onClick={() => setSheet({ stock: line.key })}
          >
            Add to pantry
          </button>
        ) : (
          <button
            type="button"
            className="quiet remove-line"
            aria-label={`Remove ${text} from the list`}
            onClick={() => void remove([line])}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        )}
      </li>
    )
  }

  return (
    <>
      {!editing && <ErrorToast onDismiss={recipes.clearError}>{recipes.error}</ErrorToast>}
      {!recipes.error && undoToast}
      <Tabs
        name="shopping"
        label="Shopping list"
        tabs={[
          { id: 'buy', label: `To buy (${toBuy.length})` },
          { id: 'bought', label: `Bought (${bought.length})` },
        ]}
        selected={tab}
        onSelect={setTab}
      />
      <div {...tabPanelProps('shopping', tab)}>
        {tab === 'buy' ? (
          <>
            <AddLine
              inputRef={field}
              label="Item to buy"
              placeholder="Add an item, like 2 lb apples"
              value={name}
              onChange={setName}
              onAdd={() => void add()}
              busy={adding}
              primary
            />
            <div className="toolbar">
              <button
                type="button"
                disabled={recipes.recipes.length === 0 || stocked.loading}
                onClick={() => setSheet('recipes')}
              >
                Add from a recipe
              </button>
            </div>
            {status && <p role="status">{status}</p>}

            {toBuy.length === 0 ? (
              <p className="hint">
                {bought.length === 0
                  ? 'The list is empty. Add an item above, or add a recipe’s missing ingredients from its page.'
                  : 'Nothing left to buy. Add an item above, or add from a recipe.'}
              </p>
            ) : (
              <>
                {listBar(toBuy.length, 'Clear all', () => void remove(toBuy))}
                {groups.map(({ category, rows }) => (
                  <section key={category} aria-label={categoryLabel(category)}>
                    <h2 className="overline">
                      {categoryLabel(category)} · {rows.length}
                    </h2>
                    <ul className="shopping-lines">{rows.map(({ line }) => row(line))}</ul>
                  </section>
                ))}
              </>
            )}
          </>
        ) : bought.length === 0 ? (
          <p className="hint">Nothing bought yet. Items you tick off under To buy show up here.</p>
        ) : (
          <>
            {/* A single line's own button does the same. */}
            {bought.length > 1 && (
              <button
                type="button"
                className="primary wide put-away-all"
                disabled={!stocked.reference}
                onClick={() => {
                  // The sheet shows its own failed save, not an older one.
                  stocked.clearError()
                  setSheet({ stockAll: bought })
                }}
              >
                Add all to pantry
              </button>
            )}
            {listBar(bought.length, 'Clear bought', () => void remove(bought, 'bought items'))}
            <ul className="shopping-lines" aria-label="Bought">
              {bought.map(row)}
            </ul>
          </>
        )}
      </div>

      {sheet === 'recipes' && (
        <Sheet label="Add from a recipe" onClose={closeSheet} className="list-sheet">
          <h2>Add from a recipe</h2>
          <p className="hint">Adds what the recipe needs and the pantry doesn&apos;t have.</p>
          <ul className="sheet-options">
            {recipes.recipes.map((recipe) => (
              <li key={recipe.id}>
                <button
                  type="button"
                  className="sheet-option"
                  onClick={() => void addFromRecipe(recipe)}
                >
                  {recipe.title}
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}

      {editing && (
        <Sheet label="Edit item" onClose={closeSheet} closeOn="buttons" className="form-sheet">
          <LineForm
            key={editing.key}
            line={editing}
            recipeTitles={recipeTitles}
            units={units}
            saveError={recipes.error}
            onSave={async (edits) => {
              if (await recipes.editShoppingItems(edits)) closeSheet()
            }}
            onDelete={async () => {
              if (await recipes.removeShoppingItems(itemIds([editing]))) closeSheet()
            }}
            onCancel={() => {
              recipes.clearError()
              closeSheet()
            }}
          />
        </Sheet>
      )}

      {stockingAll.length > 0 && (
        <PutAwaySheet
          lines={stockingAll}
          inventory={stocked}
          onAdded={putAway}
          onClose={closeSheet}
        />
      )}

      {stocking && (
        <StockLine
          key={stocking.key}
          line={stocking}
          store={store}
          inventory={stocked}
          onAdded={(batch) => {
            offerUndo(`Added ${batch.product.name} to the pantry.`)
            return recipes.removeShoppingItems(itemIds([stocking]))
          }}
          onClose={closeSheet}
        />
      )}
    </>
  )
}
