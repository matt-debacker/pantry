import type { Category, Reference, Unit } from './types'

/**
 * Built-in copy of the units and categories seeded by the migration. Used only
 * when Supabase isn't configured; otherwise the app reads the tables.
 * reference.test.ts checks that the two stay in step.
 */
export const BUILT_IN_UNITS: Unit[] = [
  { code: 'g', label: 'g', dimension: 'weight', toBase: 1, forInventory: true },
  { code: 'kg', label: 'kg', dimension: 'weight', toBase: 1000, forInventory: true },
  { code: 'ml', label: 'ml', dimension: 'volume', toBase: 1, forInventory: true },
  { code: 'L', label: 'L', dimension: 'volume', toBase: 1000, forInventory: true },
  { code: 'cups', label: 'cups', dimension: 'volume', toBase: 236.588, forInventory: true },
  { code: 'cans', label: 'cans', dimension: 'each', toBase: null, forInventory: true },
  { code: 'count', label: 'count', dimension: 'each', toBase: null, forInventory: true },
  { code: 'tsp', label: 'tsp', dimension: 'volume', toBase: 4.92892, forInventory: false },
  { code: 'tbsp', label: 'tbsp', dimension: 'volume', toBase: 14.7868, forInventory: false },
  { code: 'oz', label: 'oz', dimension: 'weight', toBase: 28.3495, forInventory: false },
  { code: 'lb', label: 'lb', dimension: 'weight', toBase: 453.592, forInventory: false },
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
