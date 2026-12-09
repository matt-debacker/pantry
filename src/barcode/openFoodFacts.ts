/**
 * Looks up a barcode in Open Food Facts, a free, open product database. It
 * needs no key and is called straight from the browser.
 * https://openfoodfacts.github.io/openfoodfacts-server/api/
 */

import type { PackContents } from '../inventory/types'

/** What a lookup can fill in. Everything is a suggestion the person can change. */
export interface ProductSuggestion {
  /** Empty when Open Food Facts has the product but no name for it yet. */
  name: string
  brand: string | null
  /** One of our category codes, guessed from Open Food Facts' categories. */
  category: string
  packageSize: number | null
  packageUnit: string | null
  /** What one package holds, such as 20 bags, when the label says. */
  pack: PackContents | null
}

/** Name fields, best first. Many entries only have a name in one language, or none. */
const NAME_FIELDS = ['product_name', 'product_name_en', 'generic_name', 'generic_name_en'] as const
const FIELDS = [
  ...NAME_FIELDS,
  'brands',
  'product_quantity',
  'product_quantity_unit',
  'quantity',
  'categories_tags',
].join(',')
const API = 'https://world.openfoodfacts.org/api/v2/product'
/** Open Food Facts asks clients to name themselves; browsers can't set User-Agent. */
const APP_NAME = 'Pantry'
/** Past this, a lookup counts as unavailable so the scan can fall back to manual entry. */
const TIMEOUT_MS = 8000

interface OffProduct {
  product_name?: string
  product_name_en?: string
  generic_name?: string
  generic_name_en?: string
  brands?: string
  product_quantity?: number | string
  product_quantity_unit?: string
  /** Free text from the label, such as "20 x 2 g" or "20 tea bags". */
  quantity?: string
  categories_tags?: string[]
}

/** Thrown when Open Food Facts can't be reached, as opposed to not knowing the code. */
export class LookupUnavailableError extends Error {
  constructor() {
    super('Could not reach Open Food Facts')
    this.name = 'LookupUnavailableError'
  }
}

/** Returns a suggestion for the barcode, or null when Open Food Facts doesn't know it. */
export async function lookupOpenFoodFacts(
  barcode: string,
  fetchFn: typeof fetch = fetch,
): Promise<ProductSuggestion | null> {
  let response: Response
  try {
    response = await fetchFn(
      `${API}/${encodeURIComponent(barcode)}.json?fields=${FIELDS}&app_name=${APP_NAME}`,
      { signal: AbortSignal.timeout(TIMEOUT_MS) },
    )
  } catch {
    throw new LookupUnavailableError()
  }
  if (response.status === 404) return null
  if (!response.ok) throw new LookupUnavailableError()
  let body: { status?: number; product?: OffProduct }
  try {
    body = (await response.json()) as typeof body
  } catch {
    throw new LookupUnavailableError()
  }
  if (body.status !== 1 || !body.product) return null
  return toSuggestion(body.product)
}

/**
 * Turns an Open Food Facts entry into a suggestion. Entries are often partly
 * filled in, for example a category but no name; whatever is there still
 * helps, so this returns null only when the entry has nothing usable.
 */
export function toSuggestion(product: OffProduct): ProductSuggestion | null {
  const name = NAME_FIELDS.map((field) => product[field]?.trim()).find(Boolean) ?? ''
  const brand = product.brands?.split(',')[0]?.trim() || null
  const suggestion = {
    name,
    brand,
    category: guessCategory(product.categories_tags ?? []),
    ...packageSize(product.product_quantity, product.product_quantity_unit),
    pack: parsePack(product.quantity),
  }
  const useful = name || brand || suggestion.packageSize || suggestion.category !== 'other'
  return useful ? suggestion : null
}

/** Open Food Facts reports sizes in g or ml; larger ones read better as kg or L. */
function packageSize(
  quantity: number | string | undefined,
  unit: string | undefined,
): Pick<ProductSuggestion, 'packageSize' | 'packageUnit'> {
  const amount = Number(quantity)
  const base = { g: 'g', ml: 'ml' }[unit?.toLowerCase() ?? '']
  if (!base || !Number.isFinite(amount) || amount <= 0) {
    return { packageSize: null, packageUnit: null }
  }
  const round = (value: number) => Math.round(value * 1000) / 1000
  if (amount >= 1000)
    return { packageSize: round(amount / 1000), packageUnit: base === 'g' ? 'kg' : 'L' }
  return { packageSize: round(amount), packageUnit: base }
}

/** Count words on labels, singular or plural, mapped to our unit codes. */
const COUNT_WORDS: [RegExp, string][] = [
  [/^(tea ?)?bags?$/, 'bags'],
  [/^(sachets?|pods?|capsules?|tablets?)$/, 'pods'],
  [/^(cans?|tins?)$/, 'cans'],
  [/^bottles?$/, 'bottles'],
  [/^jars?$/, 'jars'],
  [/^(packs?|packets?)$/, 'packs'],
  [/^slices?$/, 'slices'],
  [/^rolls?$/, 'rolls'],
  [/^sticks?$/, 'sticks'],
]

/**
 * Reads what one package holds from Open Food Facts' free-text quantity:
 * "20 tea bags" is 20 bags, and "6 x 330 ml" is 6 items. Bags and pods come in
 * boxes; anything else in a pack. Returns null for anything else ("500 g").
 */
export function parsePack(quantity: string | undefined): PackContents | null {
  const text = quantity?.trim().toLowerCase() ?? ''
  const multiple = text.match(/^(\d+)\s*[x×*]\s*\d/)
  const counted = text.match(/^(\d+)\s+([a-z ]+?)\s*(\(|$)/)
  const amount = Number((multiple ?? counted)?.[1])
  if (!Number.isInteger(amount) || amount < 2) return null
  const contentsUnit = multiple
    ? 'count'
    : COUNT_WORDS.find(([pattern]) => pattern.test(counted![2]))?.[1]
  if (!contentsUnit) return null
  const unit = contentsUnit === 'bags' || contentsUnit === 'pods' ? 'boxes' : 'packs'
  return { unit, amount, contentsUnit }
}

/**
 * Words in Open Food Facts category tags, matched to our categories. Tags run
 * from general to specific ("plant-based-foods-and-beverages" ... "wheat-flours"),
 * so guessCategory checks the most specific tag first. Words match whole
 * hyphen-separated parts, so "oils" doesn't match "boils".
 */
const CATEGORY_WORDS: [string[], string][] = [
  [['canned', 'tinned'], 'canned'],
  [['dairies', 'dairy', 'milks', 'cheeses', 'yogurts', 'butters', 'creams'], 'dairy'],
  [['meats', 'poultry', 'fishes', 'seafood', 'sausages', 'hams'], 'meat_fish'],
  [['breads', 'bakery', 'pastries', 'cakes'], 'bakery'],
  [['fruits', 'vegetables', 'salads'], 'produce'],
  [['condiments', 'sauces', 'spreads', 'dressings', 'vinegars', 'oils', 'spices'], 'condiments'],
  [['snacks', 'chips', 'crisps', 'chocolates', 'candies', 'confectioneries', 'biscuits'], 'snacks'],
  [['beverages', 'drinks', 'waters', 'juices', 'coffees', 'teas', 'sodas'], 'beverages'],
  [
    ['cereals', 'pastas', 'rices', 'flours', 'legumes', 'grains', 'dried', 'sugars', 'baking'],
    'dry_goods',
  ],
]

/** The words of a tag such as "en:frozen-vegetables": ["frozen", "vegetables"]. */
const words = (tag: string) => tag.replace(/^[a-z]{2}:/, '').split('-')

export function guessCategory(tags: string[]): string {
  // Tags like "en:non-alcoholic-beverages" say what something isn't; skip them.
  const usable = tags.map(words).filter((parts) => !parts.includes('non'))
  // Anything frozen (ice cream, frozen peas) is stored in the freezer, whatever else it is.
  const frozen = (parts: string[]) =>
    parts.includes('frozen') ||
    parts.some((w, i) => w === 'ice' && ['cream', 'creams'].includes(parts[i + 1]))
  if (usable.some(frozen)) return 'frozen'
  for (const parts of [...usable].reverse()) {
    const match = CATEGORY_WORDS.find(([list]) => list.some((w) => parts.includes(w)))
    if (match) return match[1]
  }
  return 'other'
}
