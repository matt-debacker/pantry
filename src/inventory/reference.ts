import type { Category, Reference, Unit } from './types'

/**
 * Built-in copy of the units and categories seeded by the migrations. Used only
 * when Supabase isn't configured; otherwise the app reads the tables.
 * reference.test.ts checks that the two stay in step.
 */
// One unit per line, in the migration's order, so the two are easy to compare.
// prettier-ignore
export const BUILT_IN_UNITS: Unit[] = [
  { code: 'oz', label: 'oz', labelOne: 'oz', dimension: 'weight', toBase: 28.3495, forInventory: true },
  { code: 'lb', label: 'lb', labelOne: 'lb', dimension: 'weight', toBase: 453.592, forInventory: true },
  { code: 'g', label: 'g', labelOne: 'g', dimension: 'weight', toBase: 1, forInventory: true },
  { code: 'kg', label: 'kg', labelOne: 'kg', dimension: 'weight', toBase: 1000, forInventory: true },
  { code: 'fl_oz', label: 'fl oz', labelOne: 'fl oz', dimension: 'volume', toBase: 29.5735, forInventory: true },
  { code: 'cups', label: 'cups', labelOne: 'cup', dimension: 'volume', toBase: 236.588, forInventory: true },
  { code: 'pints', label: 'pints', labelOne: 'pint', dimension: 'volume', toBase: 473.176, forInventory: true },
  { code: 'quarts', label: 'quarts', labelOne: 'quart', dimension: 'volume', toBase: 946.353, forInventory: true },
  { code: 'gallons', label: 'gallons', labelOne: 'gallon', dimension: 'volume', toBase: 3785.41, forInventory: true },
  { code: 'ml', label: 'ml', labelOne: 'ml', dimension: 'volume', toBase: 1, forInventory: true },
  { code: 'L', label: 'L', labelOne: 'L', dimension: 'volume', toBase: 1000, forInventory: true },
  { code: 'tsp', label: 'tsp', labelOne: 'tsp', dimension: 'volume', toBase: 4.92892, forInventory: false },
  { code: 'tbsp', label: 'tbsp', labelOne: 'tbsp', dimension: 'volume', toBase: 14.7868, forInventory: false },
  { code: 'count', label: 'count', labelOne: 'count', dimension: 'each', toBase: 1, forInventory: true },
  { code: 'dozen', label: 'dozen', labelOne: 'dozen', dimension: 'each', toBase: 12, forInventory: true },
  { code: 'cans', label: 'cans', labelOne: 'can', dimension: 'each', toBase: null, forInventory: true },
  { code: 'bags', label: 'bags', labelOne: 'bag', dimension: 'each', toBase: null, forInventory: true },
  { code: 'boxes', label: 'boxes', labelOne: 'box', dimension: 'each', toBase: null, forInventory: true },
  { code: 'bottles', label: 'bottles', labelOne: 'bottle', dimension: 'each', toBase: null, forInventory: true },
  { code: 'jars', label: 'jars', labelOne: 'jar', dimension: 'each', toBase: null, forInventory: true },
  { code: 'cartons', label: 'cartons', labelOne: 'carton', dimension: 'each', toBase: null, forInventory: true },
  { code: 'packs', label: 'packs', labelOne: 'pack', dimension: 'each', toBase: null, forInventory: true },
  { code: 'pods', label: 'pods', labelOne: 'pod', dimension: 'each', toBase: null, forInventory: true },
  { code: 'slices', label: 'slices', labelOne: 'slice', dimension: 'each', toBase: null, forInventory: true },
  { code: 'loaves', label: 'loaves', labelOne: 'loaf', dimension: 'each', toBase: null, forInventory: true },
  { code: 'rolls', label: 'rolls', labelOne: 'roll', dimension: 'each', toBase: null, forInventory: true },
  { code: 'sticks', label: 'sticks', labelOne: 'stick', dimension: 'each', toBase: null, forInventory: true },
  { code: 'heads', label: 'heads', labelOne: 'head', dimension: 'each', toBase: null, forInventory: true },
  { code: 'bunches', label: 'bunches', labelOne: 'bunch', dimension: 'each', toBase: null, forInventory: true },
  { code: 'cloves', label: 'cloves', labelOne: 'clove', dimension: 'each', toBase: null, forInventory: true },
]

export const BUILT_IN_CATEGORIES: Category[] = [
  { code: 'produce', label: 'Produce', shelfLifeDays: 7 },
  { code: 'dairy', label: 'Dairy', shelfLifeDays: 7 },
  { code: 'meat_fish', label: 'Meat & fish', shelfLifeDays: 3 },
  { code: 'bakery', label: 'Bakery', shelfLifeDays: 5 },
  { code: 'frozen', label: 'Frozen', shelfLifeDays: 90 },
  { code: 'dry_goods', label: 'Dry goods', shelfLifeDays: 365 },
  { code: 'canned', label: 'Canned', shelfLifeDays: 730 },
  { code: 'condiments', label: 'Condiments', shelfLifeDays: 180 },
  { code: 'snacks', label: 'Snacks', shelfLifeDays: 90 },
  { code: 'beverages', label: 'Beverages', shelfLifeDays: 180 },
  { code: 'other', label: 'Other', shelfLifeDays: 30 },
]

export const BUILT_IN_REFERENCE: Reference = {
  units: BUILT_IN_UNITS,
  categories: BUILT_IN_CATEGORIES,
}

/**
 * Converts an amount between units of the same dimension (kg to g, cups to ml).
 * Returns null when they can't convert, such as cans to count or g to cups.
 */
export function convert(amount: number, from: Unit, to: Unit): number | null {
  if (from.code === to.code) return amount
  if (from.dimension !== to.dimension || from.toBase === null || to.toBase === null) return null
  return Math.round(((amount * from.toBase) / to.toBase) * 1000) / 1000
}

/** How the unit picker groups units, in order. */
export const UNIT_GROUPS: { dimension: Unit['dimension']; label: string }[] = [
  { dimension: 'each', label: 'Count' },
  { dimension: 'weight', label: 'Weight' },
  { dimension: 'volume', label: 'Volume' },
]

/** A unit's plural label ("cans"), or its code if the unit isn't known. */
export function unitLabel(code: string, units: Unit[]): string {
  return units.find((u) => u.code === code)?.label ?? code
}

/** An amount with its unit, singular for exactly 1: "1 can", "2 cans", "0.5 kg". */
export function formatAmount(quantity: number, code: string, units: Unit[]): string {
  const amount = Number(quantity.toFixed(3))
  const unit = units.find((u) => u.code === code)
  const label = !unit ? code : amount === 1 ? unit.labelOne : unit.label
  return `${amount} ${label}`
}
