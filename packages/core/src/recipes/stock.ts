import { unitFactor } from '../inventory/reference'
import type { StockedBatch, Unit } from '../inventory/types'
import { takeModifiers } from './modifiers'
import type { Ingredient, Recipe, ShoppingItemInput } from './types'

/**
 * How an ingredient stands against the inventory:
 * - enough: in stock, at least the amount needed
 * - some: in stock, but less than needed
 * - unknown: in stock, but the amount can't be compared (no amount, or units that don't convert)
 * - missing: nothing in stock
 */
export type StockStatus = 'enough' | 'some' | 'unknown' | 'missing'

export interface IngredientStock {
  ingredient: Ingredient
  status: StockStatus
  /** Names of the inventory items it matched. */
  matches: string[]
  /** How much is in stock in the ingredient's unit, when it could be added up. */
  have: number | null
}

/** Lower case, single spaces, and a simple plural trimmed ("Eggs" → "egg"). */
export function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
}

/**
 * Whether an inventory item's name covers an ingredient: every word of the
 * ingredient appears in the item's name, and the item's name ends with the
 * ingredient's last word (the thing itself). So "flour" finds "All-purpose
 * flour" and "eggs" finds "Large egg", but "egg" doesn't find "Egg noodles".
 * It's still loose: "butter" finds "Peanut butter". Issue #12 replaces this
 * with matches the household confirms.
 */
export function nameMatches(ingredientName: string, productName: string): boolean {
  const wanted = words(ingredientName)
  const name = words(productName)
  const have = new Set(name)
  return (
    wanted.length > 0 &&
    wanted.every((w) => have.has(w)) &&
    name[name.length - 1] === wanted[wanted.length - 1]
  )
}

/** Extra words to look past when matching. They stay in an ingredient's name, as they matter when buying. */
const LOOSE_WORDS = new Set(['fresh', 'lean', 'organic', 'cooked'])
const NOT_FRESH = ['dried', 'frozen', 'canned']

/** The words that say what something is: "chopped fresh basil" → basil, "grated Parmesan cheese" → parmesan. */
function coreWords(name: string): string[] {
  const all = words(takeModifiers(name).rest)
  const core = all.filter((w) => !LOOSE_WORDS.has(w))
  // "Parmesan" and "Parmesan cheese" are the same thing; "cream" and "cream cheese" aren't.
  if (core.length > 1 && core[core.length - 1] === 'cheese' && core[core.length - 2] !== 'cream')
    core.pop()
  return core.length > 0 ? core : all
}

/** nameMatches, looking past how the ingredient is cut, sized or prepared. */
function looselyMatches(ingredientName: string, productName: string): boolean {
  const product = words(productName)
  if (words(ingredientName).includes('fresh') && NOT_FRESH.some((w) => product.includes(w)))
    return false
  return nameMatches(coreWords(ingredientName).join(' '), coreWords(productName).join(' '))
}

/**
 * The in-stock batches whose product fits an ingredient's name. A product with every word wins
 * ("diced tomatoes" takes a can of diced tomatoes); only when there is none do words like
 * "large", "chopped" and "fresh" stop counting, so "large eggs" finds "Eggs".
 */
export function batchesNamed(ingredientName: string, stocked: StockedBatch[]): StockedBatch[] {
  const inStock = stocked.filter((b) => b.quantity > 0)
  const exact = inStock.filter((b) => nameMatches(ingredientName, b.product.name))
  return exact.length > 0
    ? exact
    : inStock.filter((b) => looselyMatches(ingredientName, b.product.name))
}

export function checkIngredient(
  ingredient: Ingredient,
  stocked: StockedBatch[],
  units: Unit[],
): IngredientStock {
  const batches = batchesNamed(ingredient.name, stocked)
  const matches = [...new Set(batches.map((b) => b.product.name))]
  if (batches.length === 0) return { ingredient, status: 'missing', matches, have: null }
  if (ingredient.amount === null) return { ingredient, status: 'unknown', matches, have: null }

  // No unit means a plain count ("2 eggs").
  const unit = ingredient.unit ?? 'count'
  let have = 0
  let converted = false
  let skipped = false
  for (const batch of batches) {
    const factor = unitFactor(batch.unit, unit, units, batch.product.pack)
    if (factor === null) {
      skipped = true
      continue
    }
    have += batch.quantity * factor
    converted = true
  }
  if (!converted) return { ingredient, status: 'unknown', matches, have: null }
  have = Math.round(have * 1000) / 1000
  // Enough from the batches that convert is enough. Short, with other batches
  // that can't be compared (a bag in cups against grams), may still be enough.
  if (skipped && have < ingredient.amount)
    return { ingredient, status: 'unknown', matches, have: null }
  return { ingredient, status: have >= ingredient.amount ? 'enough' : 'some', matches, have }
}

/**
 * Checks every ingredient. Lines are checked in order against what earlier
 * lines left, so flour listed twice (dough and dusting) needs both amounts.
 */
export function checkRecipe(recipe: Recipe, stocked: StockedBatch[], units: Unit[]) {
  const left = new Map(stocked.map((b) => [b.id, b.quantity]))
  return recipe.ingredients.map((ingredient) => {
    // Which products fit is decided on the full stock, as planCook does. A line that runs out of
    // diced tomatoes is short; it doesn't move on to the plain ones.
    const available = batchesNamed(ingredient.name, stocked).map((b) => ({
      ...b,
      quantity: left.get(b.id) ?? 0,
    }))
    const result = checkIngredient(ingredient, available, units)
    if (result.have === null || ingredient.amount === null) return result
    // Set aside what this line uses, in the ingredient's unit, batch by batch.
    let need = ingredient.amount
    const unit = ingredient.unit ?? 'count'
    for (const batch of available) {
      if (batch.quantity <= 0) continue
      if (need <= 0) break
      const factor = unitFactor(batch.unit, unit, units, batch.product.pack)
      if (factor === null) continue
      const used = Math.min(batch.quantity, need / factor)
      left.set(batch.id, batch.quantity - used)
      need -= used * factor
    }
    return result
  })
}

/**
 * What to put on the shopping list: missing ingredients in full, and the
 * shortfall of ones there's not enough of.
 */
export function missingItems(recipe: Recipe, stock: IngredientStock[]): ShoppingItemInput[] {
  return stock.flatMap(({ ingredient, status, have }): ShoppingItemInput[] => {
    if (status === 'missing') {
      return [
        {
          name: ingredient.name,
          amount: ingredient.amount,
          unit: ingredient.unit,
          recipeId: recipe.id,
        },
      ]
    }
    if (status === 'some' && ingredient.amount !== null && have !== null) {
      const short = Math.round((ingredient.amount - have) * 1000) / 1000
      return [{ name: ingredient.name, amount: short, unit: ingredient.unit, recipeId: recipe.id }]
    }
    return []
  })
}
