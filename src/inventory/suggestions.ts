import { defaultExpiryDate } from '@shelftotable/core/inventory/dates'
import { guessCategoryFromName } from '@shelftotable/core/inventory/guessCategory'
import type { Category, Product, Unit } from '@shelftotable/core/inventory/types'
import { roundTo3Decimals } from '@shelftotable/core/lib/round'
import { findProduct } from './useInventory'

/** What a new batch is counted in when nothing else settles it. */
export const DEFAULT_UNIT = 'count'

/** The code, if it's a unit the pantry counts stock in. */
export const stockUnit = (code: string | undefined, units: Unit[]) =>
  units.some((u) => u.forInventory && u.code === code) ? code : undefined

/** The unit a known product was last stocked in, if it's one the pantry uses. */
export function lastUnitFor(
  name: string,
  products: Product[],
  lastUnits: Record<string, string>,
  units: Unit[],
) {
  const product = findProduct(products, name)
  return stockUnit(product && lastUnits[product.id], units)
}

/**
 * How much of a bought line to add. Its amount comes in its own unit (no unit is a count), and
 * only makes sense in that one: a unit the pantry doesn't use (2 tbsp) starts from 1 instead, with
 * no unit. Without an amount, it's 1 of the product's last unit.
 */
export function listAmount(
  line: { quantity: number | null; unit: string | null },
  lastUnit: string | undefined,
  units: Unit[],
): { quantity: number; unit: string | undefined } {
  if (line.quantity === null) return { quantity: 1, unit: lastUnit }
  const unit = stockUnit(line.unit ?? DEFAULT_UNIT, units)
  return { quantity: (unit && roundTo3Decimals(line.quantity)) || 1, unit }
}

/** The category of the product with this name, else one guessed from it; null when neither settles it. */
export const settledCategory = (name: string, products: Product[], categories: Category[]) =>
  findProduct(products, name)?.category ?? guessCategoryFromName(name, categories)

/**
 * The expiry date a category's usual shelf life gives, counted from the day it was bought; empty
 * when there is no such category.
 */
export function suggestedExpiry(category: string, categories: Category[], bought?: Date): string {
  const chosen = categories.find((c) => c.code === category)
  return chosen ? defaultExpiryDate(chosen.shelfLifeDays, bought) : ''
}
