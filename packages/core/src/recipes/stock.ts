import { roundTo3Decimals } from '../lib/round'
import { expiryStatus } from '../inventory/dates'
import type { StockedBatch } from '../inventory/types'
import { takeModifiers } from './modifiers'
import type { Ingredient, Recipe, ShoppingItemInput } from './types'

/**
 * How an ingredient stands against the inventory:
 * - enough: in stock, at least the amount needed
 * - some: in stock, but less than needed
 * - unknown: in stock, but the amount can't be compared (no amount, or units that don't convert)
 * - similar: only a more general item is in stock ("Tomatoes" for beefsteak tomatoes), which may do
 * - expired: only expired meat or fish is in stock, so it has to be bought
 * - missing: nothing in stock
 */
export type StockStatus = 'enough' | 'some' | 'unknown' | 'similar' | 'expired' | 'missing'

export interface IngredientStock {
  ingredient: Ingredient
  status: StockStatus
  /** Name of the inventory item it matched, or that may do when the status is similar; else empty. */
  matches: string[]
  /** How much is in stock in the ingredient's unit, when it could be added up. */
  have: number | null
  /** The date it expired, when the status is expired; else null. */
  expiredOn: string | null
  /** On the household's list of things it always has, so its amount isn't tracked. */
  staple?: boolean
}

/** Expired meat or fish, which nobody should be told to cook. */
export const isExpiredMeat = ({ product, expiryDate }: StockedBatch, today: Date = new Date()) =>
  product.category === 'meat_fish' && expiryStatus(expiryDate, today) === 'expired'

/** What saved recipes and new ideas can count on: everything in stock but expired meat and fish. */
export const cookableStock = (stocked: StockedBatch[], today: Date = new Date()) =>
  stocked.filter((batch) => batch.quantity > 0 && !isExpiredMeat(batch, today))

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
 * It's still loose: "butter" finds "Peanut butter". It only decides when the
 * household has no remembered match in stock (see planCook in matching.ts).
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
// "Cooked" too: cooked pasta is made from the dry pasta in stock, so that is what gets used up.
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
export function looselyMatches(ingredientName: string, productName: string): boolean {
  const product = words(productName)
  if (words(ingredientName).includes('fresh') && NOT_FRESH.some((w) => product.includes(w)))
    return false
  return nameMatches(coreWords(ingredientName).join(' '), coreWords(productName).join(' '))
}

/**
 * Whether two names say the same thing, looking past size and preparation: "Large eggs" and "Egg",
 * but not "Butter" and "Peanut butter". For when nobody is asked which one was meant.
 */
export const sameFood = (a: string, b: string): boolean =>
  looselyMatches(a, b) && looselyMatches(b, a)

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

/** Water comes from the tap: "ice water", "reserved pasta water", but not "coconut water". */
const WATER_WORDS = new Set(
  'water tap ice iced hot plain filtered reserved pasta starchy cooking for'.split(' '),
)

/** Whether an ingredient is plain water, which is never bought, stocked or taken off. */
export function isWater(ingredientName: string): boolean {
  const all = words(takeModifiers(ingredientName).rest)
  return all.includes('water') && all.every((w) => WATER_WORDS.has(w))
}

/** Words that name a kind of a staple which any other kind will do for: kosher salt is salt. */
const STAPLE_KINDS: Record<string, string[]> = {
  salt: 'sea kosher table fine coarse flaky iodized'.split(' '),
  pepper: 'black ground cracked'.split(' '),
  oil: 'extra virgin'.split(' '),
  flour: 'all purpose plain'.split(' '),
  sugar: 'white granulated'.split(' '),
}

/** The words that must agree for an ingredient to be a staple, in one order. */
function stapleWords(name: string): string {
  const core = coreWords(name)
  const kinds = STAPLE_KINDS[core[core.length - 1]] ?? []
  return core
    .filter((w) => !kinds.includes(w))
    .sort()
    .join(' ')
}

/**
 * Whether an ingredient is on the household's list of things it always has. Stricter than matching
 * stock, as nobody is asked to check it: "salt" covers "kosher salt" but not "celery salt", and
 * "peanut butter" doesn't cover "butter".
 */
export function isStaple(ingredientName: string, staples: string[]): boolean {
  const wanted = stapleWords(ingredientName)
  // Names without Latin letters have no words, so they have to be the same.
  const same = ingredientName.trim().toLowerCase()
  return staples.some((name) =>
    wanted ? stapleWords(name) === wanted : name.trim().toLowerCase() === same,
  )
}

/** Things where the word before says what it is: butter won't do for peanut butter. */
const NEVER_SIMILAR = new Set(
  `butter milk cream oil flour sauce vinegar powder syrup paste pepper water wine juice extract seed
  bread cheese`.split(/\s+/),
)
/** The same for the word before: potatoes won't do for sweet potatoes. */
const DIFFERENT_KIND = 'sweet green spring coffee vanilla cocoa coconut cauliflower jelly'.split(
  ' ',
)

/**
 * In-stock batches of a more general item than the ingredient asks for: "Tomatoes" for beefsteak
 * tomatoes, "Sugar" for brown sugar. They may do, so they are offered and never counted as in stock.
 * Only for an ingredient that batchesNamed finds nothing for.
 */
export function similarBatches(ingredientName: string, stocked: StockedBatch[]): StockedBatch[] {
  const wanted = coreWords(ingredientName)
  const thing = wanted[wanted.length - 1]
  // Names without Latin letters have no words to compare.
  if (!thing || NEVER_SIMILAR.has(thing) || DIFFERENT_KIND.some((w) => wanted.includes(w)))
    return []
  return stocked.filter((b) => {
    if (b.quantity <= 0) return false
    const product = coreWords(b.product.name)
    return product[product.length - 1] === thing && product.every((w) => wanted.includes(w))
  })
}

/** An ingredient in full, as an item for the shopping list. */
export function wholeIngredient(recipe: Recipe, ingredient: Ingredient): ShoppingItemInput {
  const { name, amount, unit } = ingredient
  return { name, amount, unit, recipeId: recipe.id }
}

/**
 * What to put on the shopping list: missing and expired ingredients in full, and the
 * shortfall of ones there's not enough of. Ones where something similar may do are left out.
 */
export function missingItems(recipe: Recipe, stock: IngredientStock[]): ShoppingItemInput[] {
  return stock.flatMap(({ ingredient, status, have }): ShoppingItemInput[] => {
    if (status === 'missing' || status === 'expired') return [wholeIngredient(recipe, ingredient)]
    if (status === 'some' && ingredient.amount !== null && have !== null) {
      const short = roundTo3Decimals(ingredient.amount - have)
      return [{ name: ingredient.name, amount: short, unit: ingredient.unit, recipeId: recipe.id }]
    }
    return []
  })
}
