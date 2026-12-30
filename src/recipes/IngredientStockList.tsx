import { Fragment, useId } from 'react'
import { describeExpiry } from '@shelftotable/core/inventory/dates'
import { formatAmount } from '@shelftotable/core/inventory/reference'
import type { Unit } from '@shelftotable/core/inventory/types'
import { allOfIngredient } from '@shelftotable/core/recipes/matching'
import { bySection } from '@shelftotable/core/recipes/sections'
import type { IngredientStock, StockStatus } from '@shelftotable/core/recipes/stock'
import type { Ingredient, Recipe, ShoppingItemInput } from '@shelftotable/core/recipes/types'
import { Icon, type IconName } from '../ui/icons'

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

interface Props {
  recipe: Recipe
  /** The recipe's ingredients checked against what's in stock. */
  stock: IngredientStock[]
  units: Unit[]
  /** Set while what's in stock isn't known yet. */
  loading?: boolean
  isListed: (items: ShoppingItemInput[]) => boolean
  busy: boolean
  onAdd: (items: ShoppingItemInput[]) => void
}

/** A tile for each ingredient saying whether it is in stock, in the recipe's sections. */
export function IngredientStockList({ recipe, stock, units, loading, ...props }: Props) {
  const sectionId = useId()
  if (recipe.ingredients.length === 0) return <p className="empty">No ingredients listed.</p>
  return bySection(stock, (s) => s.ingredient.section).map(({ section, items }, group) => (
    <Fragment key={group}>
      {section && (
        <h4 className="ingredient-section" id={`${sectionId}-${group}`}>
          {section}
        </h4>
      )}
      <ul
        className={!section && group > 0 ? 'ingredient-stock after-section' : 'ingredient-stock'}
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
                listed={props.isListed(allOfIngredient(recipe, s.ingredient.name))}
                busy={props.busy}
                onAdd={() => props.onAdd(allOfIngredient(recipe, s.ingredient.name))}
              />
            )}
          </li>
        ))}
      </ul>
    </Fragment>
  ))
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
