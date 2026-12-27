import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useHouseholdData } from '../household/useHouseholdData'
import type { AddRequest } from '../nav/AddSheet'
import { checkRecipe } from '@shelftotable/core/recipes/matching'
import { missingItems } from '@shelftotable/core/recipes/stock'
import type { Recipe } from '@shelftotable/core/recipes/types'
import { LoadingOrRetry } from '../ui/LoadingOrRetry'
import { Sheet } from '../ui/Sheet'
import { LineForm } from './LineForm'
import { StockLine } from './StockLine'
import {
  addedText,
  lineText,
  shoppingLines,
  type ShoppingLine,
} from '@shelftotable/core/shopping/lines'
import { ErrorMessage } from '../ui/ErrorMessage'
import { ErrorToast } from '../ui/ErrorToast'
import { useUndo } from '../ui/useUndo'

/** How long a status message stays up. */
const STATUS_MS = 5000

const itemIds = (lines: ShoppingLine[]) => lines.flatMap((line) => line.items.map((i) => i.id))

/**
 * The household's shared shopping list: lines still to buy, then a Bought section. Changes from
 * other members arrive live through the recipe store's subscription.
 */
export function ShoppingScreen({
  request,
}: {
  /** A pick from the Add sheet: focus the new item field. */
  request?: AddRequest | null
}) {
  const { store, recipes, inventory: stocked } = useHouseholdData()
  const [name, setName] = useState('')
  // The line being edited or added to the pantry, by key, or the recipe picker.
  const [sheet, setSheet] = useState<{ edit: string } | { stock: string } | 'recipes' | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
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
  const { units } = recipes.reference
  const recipeTitles = new Map(recipes.recipes.map((r) => [r.id, r.title]))
  // A line deleted or merged away on another phone closes its sheet.
  const lineFor = (key: string | undefined) => lines.find((l) => l.key === key)
  const editing = lineFor(
    typeof sheet === 'object' && sheet && 'edit' in sheet ? sheet.edit : undefined,
  )
  const stocking = lineFor(
    typeof sheet === 'object' && sheet && 'stock' in sheet ? sheet.stock : undefined,
  )
  const closeSheet = () => setSheet(null)
  const toBuy = lines.filter((line) => !line.bought)
  const bought = lines.filter((line) => line.bought)

  async function add(event: FormEvent) {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || adding) return
    setAdding(true)
    const item = { name: trimmed, amount: null, unit: null, recipeId: null }
    const added = await recipes.addToShoppingList([item])
    if (added !== null) setName('')
    if (added === 0) setStatus(`${trimmed} is already on the list.`)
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

  async function clearBought() {
    const cleared = bought.flatMap((line) => line.items)
    const message =
      bought.length === 1
        ? `Removed ${lineText(bought[0], units)}.`
        : `Removed ${bought.length} bought items.`
    if (!(await recipes.removeShoppingItems(itemIds(bought)))) return
    offerUndo(message, () => void recipes.restoreShoppingItems(cleared))
  }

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
            onChange={() => void recipes.checkShoppingItems(itemIds([line]), !line.bought)}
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
        {line.bought && (
          <button
            type="button"
            className="quiet"
            aria-label={`Add ${text} to pantry`}
            onClick={() => setSheet({ stock: line.key })}
          >
            Add to pantry
          </button>
        )}
      </li>
    )
  }

  return (
    <>
      {!editing && <ErrorToast onDismiss={recipes.clearError}>{recipes.error}</ErrorToast>}
      {!recipes.error && undoToast}
      <form className="add-line" onSubmit={add} aria-label="Add to the list">
        <input
          ref={field}
          aria-label="Item to buy"
          placeholder="Add an item, like bread"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className="primary" disabled={!name.trim() || adding}>
          Add
        </button>
      </form>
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

      {lines.length === 0 && (
        <p className="hint">
          The list is empty. Add an item above, or add a recipe&apos;s missing ingredients from its
          page.
        </p>
      )}
      {toBuy.length > 0 && (
        <ul className="shopping-lines" aria-label="To buy">
          {toBuy.map(row)}
        </ul>
      )}
      {toBuy.length === 0 && bought.length > 0 && <p className="hint">Everything is bought.</p>}

      {bought.length > 0 && (
        <section className="bought" aria-labelledby="bought-heading">
          <div className="section-bar">
            <h3 id="bought-heading" className="overline">
              Bought
            </h3>
            <button type="button" className="quiet" onClick={() => void clearBought()}>
              Clear bought
            </button>
          </div>
          <ul className="shopping-lines" aria-label="Bought">
            {bought.map(row)}
          </ul>
        </section>
      )}

      {sheet === 'recipes' && (
        <Sheet label="Add from a recipe" onClose={closeSheet}>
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

      {stocking && (
        <StockLine
          key={stocking.key}
          line={stocking}
          store={store}
          inventory={stocked}
          onAdded={() => recipes.removeShoppingItems(itemIds([stocking]))}
          onClose={closeSheet}
        />
      )}
    </>
  )
}
