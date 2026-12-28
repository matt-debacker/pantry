import { roundTo3Decimals } from '../lib/round'
import { planProductUse } from '../inventory/consume'
import { unitFactor } from '../inventory/reference'
import type { StockedBatch, Unit } from '../inventory/types'
import {
  batchesNamed,
  cookableStock,
  isExpiredMeat,
  isStaple,
  isWater,
  missingItems,
  similarBatches,
  wholeIngredient,
  words,
  type IngredientStock,
  type StockStatus,
} from './stock'
import type { CookUse, Ingredient, IngredientMatch, Recipe, ShoppingItemInput } from './types'

/**
 * An ingredient's name as the database keys remembered matches: lower case,
 * trimmed, runs of spaces collapsed ("  Plain  FLOUR " becomes "plain flour").
 */
export function ingredientKey(name: string): string {
  return name.replace(/\s+/g, ' ').trim().toLowerCase()
}

/**
 * What needs a look before cooking:
 * - missing: nothing in stock to match
 * - similar: only a more general item is in stock (`similar` names it); nothing is subtracted
 * - unconvertible: the amount's unit doesn't convert to any batch's unit, so nothing is subtracted
 * - short: less in stock than needed; what is there is subtracted
 * - unsure: short going by the batches that convert, but others can't be compared (a bag of flour
 *   against grams), so there may be enough; what converts is subtracted
 * - check: several products fit the name and none was remembered
 */
export type LineFlag = 'missing' | 'similar' | 'unconvertible' | 'short' | 'unsure' | 'check'

export interface Candidate {
  productId: string
  name: string
}

/** The person's changes to one line of the plan. */
export interface LineChange {
  /** Use this product instead of the suggestion (any in-stock product). */
  productId?: string
  skip?: boolean
  /** An amount in a unit that converts, for lines that can't convert or have no amount. */
  override?: { amount: number; unit: string }
}

export interface PlanLine {
  ingredient: Ingredient
  key: string
  /** The product to subtract from, or null when nothing matches. */
  productId: string | null
  /** In-stock products that fit by name, best first, with the remembered one (if in stock) first. */
  candidates: Candidate[]
  /** Where the suggestion came from; unchanged when the person swaps products. */
  source: 'remembered' | 'name' | 'none'
  /** Several name matches and no remembered one, and the person hasn't chosen yet. */
  ambiguous: boolean
  flag: LineFlag | null
  /** To subtract, in `unit`; null when nothing is subtracted (no amount, or can't convert). */
  amount: number | null
  unit: string | null
  /** In stock in `unit` (the amount's unit, even when nothing is subtracted); null when not comparable. */
  have: number | null
  /** An in-stock item that may do when nothing matches, such as Tomatoes for beefsteak tomatoes. */
  similar: string | null
  /** Something the household always has, so nothing is subtracted (unless the person picks a product). */
  staple: boolean
  /** The earliest date of the expired meat or fish this line would use; null when there is none. */
  expiredOn: string | null
  skipped: boolean
}

type Evaluation = Pick<PlanLine, 'flag' | 'amount' | 'unit' | 'have'>

/**
 * How one ingredient stands against one product's in-stock batches. `available`
 * holds batches with what's left of them (quantity 0 or less is ignored). An
 * override replaces the ingredient's own amount and unit. Call it again with a
 * different product when the person swaps one in.
 */
export function evaluateLine(
  ingredient: Ingredient,
  productId: string | null,
  available: StockedBatch[],
  units: Unit[],
  override?: { amount: number; unit: string },
): Evaluation {
  const batches = available.filter((b) => b.productId === productId && b.quantity > 0)
  const none = { amount: null, unit: null, have: null }
  if (productId === null || batches.length === 0) return { flag: 'missing', ...none }

  const use = override && override.amount > 0 ? override : null
  const amount = use ? use.amount : ingredient.amount
  if (amount === null) return { flag: null, ...none }
  // No unit means a plain count ("2 eggs").
  const unit = use ? use.unit : (ingredient.unit ?? 'count')

  let have = 0
  let converts = false
  let skipped = false
  for (const batch of batches) {
    const factor = unitFactor(batch.unit, unit, units, batch.product.pack)
    if (factor === null) {
      skipped = true
      continue
    }
    have += batch.quantity * factor
    converts = true
  }
  if (!converts) return { flag: 'unconvertible', ...none }
  have = roundTo3Decimals(have)
  if (have >= roundTo3Decimals(amount)) return { flag: null, amount, unit, have }
  return { flag: skipped ? 'unsure' : 'short', amount, unit, have }
}

/** Soonest expiry among a product's in-stock batches; undated last. */
const soonest = (batches: StockedBatch[]) =>
  batches.reduce(
    (min, b) => (b.expiryDate && b.expiryDate < min ? b.expiryDate : min),
    '9999-99-99',
  )

/** In-stock products whose names fit the ingredient, closest name first (fewest words, then soonest expiring). */
function nameCandidates(name: string, inStock: StockedBatch[]): Candidate[] {
  const byProduct = new Map<string, StockedBatch[]>()
  for (const batch of batchesNamed(name, inStock)) {
    byProduct.set(batch.productId, [...(byProduct.get(batch.productId) ?? []), batch])
  }
  return [...byProduct.values()]
    .sort(
      (a, b) =>
        words(a[0].product.name).length - words(b[0].product.name).length ||
        soonest(a).localeCompare(soonest(b)) ||
        a[0].product.name.localeCompare(b[0].product.name),
    )
    .map((batches) => ({ productId: batches[0].productId, name: batches[0].product.name }))
}

/**
 * Plans what cooking a recipe takes out of stock, one line per ingredient.
 * Each ingredient gets the household's remembered product if it's still in
 * stock, otherwise the closest name match. Expired meat and fish are suggested only when nothing
 * else fits, as they may still need taking off the pantry. `changes` (by ingredient index) holds
 * the person's swaps, skips and overrides. Lines are planned in order against
 * what earlier lines leave, so flour listed twice needs both amounts. `staples` names what the
 * household always has, which counts as in stock and isn't taken off.
 */
export function planCook(
  recipe: Recipe,
  stocked: StockedBatch[],
  units: Unit[],
  remembered: Map<string, string> | IngredientMatch[],
  changes: Record<number, LineChange | undefined> = {},
  staples: string[] = [],
  today: Date = new Date(),
): PlanLine[] {
  const memory = Array.isArray(remembered)
    ? new Map(remembered.map((m) => [m.ingredientKey, m.productId]))
    : remembered
  const inStock = stocked.filter((b) => b.quantity > 0)
  const cookable = cookableStock(stocked, today)
  const left = new Map(stocked.map((b) => [b.id, b.quantity]))

  return recipe.ingredients.map((ingredient, index) => {
    const change = changes[index] ?? {}
    const key = ingredientKey(ingredient.name)
    // Water comes from the tap, so it needs no product unless the person picks one.
    const water = isWater(ingredient.name)
    const always = isStaple(ingredient.name, staples)
    const fits = (batches: StockedBatch[]) => ({
      byName: water || always ? [] : nameCandidates(ingredient.name, batches),
      // One remembered from before it was a staple would still be taken off.
      memorized: always ? undefined : batches.find((b) => b.productId === memory.get(key))?.product,
    })
    let found = fits(cookable)
    if (!found.memorized && found.byName.length === 0) found = fits(inStock)
    const { byName, memorized } = found
    const candidates = memorized
      ? [
          { productId: memorized.id, name: memorized.name },
          ...byName.filter((c) => c.productId !== memorized.id),
        ]
      : byName
    const source = memorized ? 'remembered' : byName.length > 0 ? 'name' : 'none'
    const suggested = candidates[0]?.productId ?? null
    const productId = change.productId ?? suggested
    const staple = always && productId === null
    const ambiguous = source === 'name' && byName.length > 1 && change.productId === undefined

    const skipped = change.skip === true
    const available = stocked.map((b) => ({ ...b, quantity: left.get(b.id) ?? 0 }))
    const result = skipped
      ? { flag: null, amount: null, unit: null, have: null }
      : evaluateLine(ingredient, productId, available, units, change.override)
    const similar =
      result.flag === 'missing' && productId === null && !water && !staple
        ? (similarBatches(ingredient.name, available)[0]?.product.name ?? null)
        : null
    let flag = result.flag ?? (ambiguous && !skipped ? 'check' : null)
    if (similar) flag = 'similar'
    else if (staple || (water && productId === null)) flag = null

    // Without an amount that converts, one can still be entered, and it comes off the soonest-expiring
    // batch first. So an expired batch counts even beside a fresh one.
    let used = skipped ? [] : available.filter((b) => b.productId === productId && b.quantity > 0)
    // Set aside what this line takes, so later lines see the rest.
    if (result.amount !== null && result.unit !== null) {
      const taken = planProductUse(used, result.amount, result.unit, units)
      for (const c of taken) left.set(c.batch.id, c.left)
      used = taken.map((c) => c.batch)
    }
    const expired = used.filter((b) => isExpiredMeat(b, today))
    return {
      ingredient,
      key,
      productId,
      candidates,
      source,
      ambiguous,
      ...result,
      flag,
      similar,
      staple,
      expiredOn: expired.length > 0 ? soonest(expired) : null,
      skipped,
    }
  })
}

/** Every line of a recipe for one ingredient, which can be in several sections, for the shopping list. */
export function allOfIngredient(recipe: Recipe, name: string): ShoppingItemInput[] {
  const key = ingredientKey(name)
  return recipe.ingredients
    .filter((ingredient) => ingredientKey(ingredient.name) === key)
    .map((ingredient) => wholeIngredient(recipe, ingredient))
}

/** The cook_recipe uses for the lines to keep: matched, not skipped. */
export function cookUses(lines: PlanLine[]): CookUse[] {
  return lines.flatMap((line): CookUse[] =>
    line.skipped || line.productId === null
      ? []
      : [
          {
            ingredientKey: line.key,
            productId: line.productId,
            amount: line.amount,
            unit: line.unit,
          },
        ],
  )
}

const FLAG_STATUS: Record<LineFlag, StockStatus> = {
  missing: 'missing',
  similar: 'similar',
  unconvertible: 'unknown',
  short: 'some',
  unsure: 'unknown',
  // The product may be the wrong one, but there is enough of it.
  check: 'enough',
}

/** A plan line as the recipe screens show it. */
function lineStock(line: PlanLine): IngredientStock {
  const { ingredient, flag, similar, productId, candidates } = line
  if (isWater(ingredient.name))
    return { ingredient, status: 'enough', matches: [], have: null, expiredOn: null }
  if (line.staple)
    return {
      ingredient,
      status: 'enough',
      matches: [],
      have: null,
      expiredOn: null,
      staple: true,
    }
  let status = flag ? FLAG_STATUS[flag] : 'enough'
  // In stock, but the recipe doesn't say how much it needs.
  if (status === 'enough' && line.amount === null) status = 'unknown'
  const matched = candidates.find((c) => c.productId === productId)?.name
  const name = similar ?? (status === 'missing' ? null : matched)
  return {
    ingredient,
    status,
    matches: name ? [name] : [],
    have: status === 'unknown' ? null : line.have,
    expiredOn: null,
  }
}

/**
 * How each ingredient of a recipe stands against the inventory. It reads the same plan that cooking
 * uses, so every screen agrees on what is in stock and what to buy. An ingredient with only expired
 * meat or fish to use is marked expired.
 */
export function checkRecipe(
  recipe: Recipe,
  stocked: StockedBatch[],
  units: Unit[],
  remembered: IngredientMatch[],
  staples: string[],
  today: Date = new Date(),
): IngredientStock[] {
  const plan = (batches: StockedBatch[]) =>
    planCook(recipe, batches, units, remembered, {}, staples, today)
  // Both plans have one line per ingredient, in the recipe's order.
  const withExpired = plan(stocked)
  return plan(cookableStock(stocked, today)).map((line, index) => {
    const stock = lineStock(line)
    const { expiredOn, productId, candidates } = withExpired[index]
    if (stock.status !== 'missing' || expiredOn === null) return stock
    const matches = candidates.filter((c) => c.productId === productId).map((c) => c.name)
    return { ...stock, status: 'expired', matches, expiredOn }
  })
}

/** What a plan leaves to buy: missing ingredients in full, and the shortfall of short ones. */
export function plannedPurchases(recipe: Recipe, lines: PlanLine[]): ShoppingItemInput[] {
  return missingItems(recipe, lines.map(lineStock))
}
