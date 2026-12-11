import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { InventoryStore } from '../inventory/store'
import type { AddRequest } from '../nav/AddSheet'
import type { RecipeStore } from '../recipes/store'
import { useRecipes } from '../recipes/useRecipes'
import { Icon } from '../ui/icons'
import { LoadingOrRetry } from '../ui/LoadingOrRetry'
import { lineText, shoppingLines, type ShoppingLine } from './lines'

const itemIds = (lines: ShoppingLine[]) => lines.flatMap((line) => line.items.map((i) => i.id))

/**
 * The household's shared shopping list: lines still to buy, then a Bought section. Changes from
 * other members arrive live through the recipe store's subscription.
 */
export function ShoppingScreen({
  store,
  inventory,
  request,
}: {
  store: RecipeStore
  inventory: InventoryStore
  /** A pick from the Add sheet: focus the new item field. */
  request?: AddRequest | null
}) {
  const recipes = useRecipes(store, inventory)
  const [name, setName] = useState('')
  const [adding, setAdding] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const lines = useMemo(
    () => shoppingLines(recipes.shoppingList, recipes.recipes),
    [recipes.shoppingList, recipes.recipes],
  )

  const loaded = !recipes.loading && recipes.reference !== null
  useEffect(() => {
    if (loaded && request?.action === 'listItem') field.current?.focus()
  }, [loaded, request])

  const error = recipes.error && (
    <p role="alert" className="error">
      {recipes.error}
    </p>
  )
  if (!loaded || !recipes.reference) {
    return <LoadingOrRetry loading={recipes.loading} error={error} onRetry={recipes.retry} />
  }
  const { units } = recipes.reference
  const toBuy = lines.filter((line) => !line.bought)
  const bought = lines.filter((line) => line.bought)

  async function add(event: FormEvent) {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || adding) return
    setAdding(true)
    const item = { name: trimmed, amount: null, unit: null, recipeId: null }
    if (await recipes.addToShoppingList([item])) setName('')
    setAdding(false)
  }

  const row = (line: ShoppingLine) => {
    const text = lineText(line, units)
    return (
      <li key={line.key} className={line.bought ? 'shopping-line bought' : 'shopping-line'}>
        <label>
          <input
            type="checkbox"
            checked={line.bought}
            onChange={() => void recipes.checkShoppingItems(itemIds([line]), !line.bought)}
          />
          <span className="line-text">
            <span className="line-name">{text}</span>
            {line.recipes.length > 0 && <span className="meta">For {line.recipes.join(', ')}</span>}
          </span>
        </label>
        <button
          type="button"
          className="icon-button"
          aria-label={`Remove ${text}`}
          onClick={() => void recipes.removeShoppingItems(itemIds([line]))}
        >
          <Icon name="cross" size={18} />
        </button>
      </li>
    )
  }

  return (
    <>
      {error}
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
            <button
              type="button"
              className="quiet"
              onClick={() => void recipes.removeShoppingItems(itemIds(bought))}
            >
              Clear bought
            </button>
          </div>
          <ul className="shopping-lines" aria-label="Bought">
            {bought.map(row)}
          </ul>
        </section>
      )}
    </>
  )
}
