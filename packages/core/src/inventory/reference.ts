import { roundTo3Decimals } from '../lib/round'
import type { Category, PackContents, Reference, Unit } from './types'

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
  return roundTo3Decimals((amount * from.toBase) / to.toBase)
}

/**
 * How many `to` units make one `from` unit, or null when they don't convert.
 * Units of one dimension convert by their factors (kg to g). With a pack, the
 * pack unit converts to its contents unit and to anything that converts to the
 * contents unit (a 500 g box to kg). The unit_factor SQL function matches this.
 */
export function unitFactor(
  from: string,
  to: string,
  units: Unit[],
  pack?: PackContents | null,
): number | null {
  if (from === to) return 1
  const unitOf = (code: string) => units.find((u) => u.code === code)
  const direct = (a: string, b: string) => {
    const ua = unitOf(a)
    const ub = unitOf(b)
    if (!ua || !ub || ua.dimension !== ub.dimension) return null
    if (ua.toBase === null || ub.toBase === null) return null
    return ua.toBase / ub.toBase
  }
  const plain = direct(from, to)
  if (plain !== null || !pack) return plain

  // Express both units in the contents unit, then divide.
  const inContents = (code: string) =>
    code === pack.unit
      ? pack.amount
      : code === pack.contentsUnit
        ? 1
        : direct(code, pack.contentsUnit)
  const fromIn = inContents(from)
  const toIn = inContents(to)
  return fromIn === null || toIn === null ? null : fromIn / toIn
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

/**
 * A US equivalent for a metric package size, such as "14.1 oz" for 400 g or
 * "33.8 fl oz" for 1 L, or null when the size is already US or doesn't convert.
 */
export function usEquivalent(size: number, code: string, units: Unit[]): string | null {
  const unit = units.find((u) => u.code === code)
  if (!unit || !['g', 'kg', 'ml', 'L'].includes(code)) return null
  const target = unit.dimension === 'weight' ? 'oz' : 'fl_oz'
  const factor = unitFactor(code, target, units)
  if (factor === null) return null
  return `${Math.round(size * factor * 10) / 10} ${unitLabel(target, units)}`
}
