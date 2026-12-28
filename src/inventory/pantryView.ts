import { platform } from '../platform'
import { compareByExpiry, expiryStatus } from '@shelftotable/core/inventory/dates'
import { formatAmount, unitFactor } from '@shelftotable/core/inventory/reference'
import type { Location, PackContents, StockedBatch, Unit } from '@shelftotable/core/inventory/types'

export type SortKey = 'expiry' | 'name'

export interface Filters {
  location: Location | 'all'
  /** A category code, or 'all'. */
  category: string
  sort: SortKey
}

export const DEFAULT_FILTERS: Filters = { location: 'all', category: 'all', sort: 'expiry' }

/** One product with the batches that survive the current filters. */
export interface ProductRow {
  productId: string
  name: string
  category: string
  /** Soonest expiry first, items without a date last. */
  batches: StockedBatch[]
  /** Where the batches are, in the order the app lists locations. */
  locations: Location[]
  /** Soonest expiry date among the batches, or null when none has one. */
  soonest: string | null
}

const LOCATION_ORDER: Location[] = ['pantry', 'fridge', 'freezer']

/** Groups batches into one row per product, unsorted. */
export function groupByProduct(items: StockedBatch[]): ProductRow[] {
  const rows = new Map<string, ProductRow>()
  for (const item of [...items].sort(compareByExpiry)) {
    const row = rows.get(item.productId) ?? {
      productId: item.productId,
      name: item.product.name,
      category: item.product.category,
      batches: [],
      locations: [],
      soonest: null,
    }
    row.batches.push(item)
    if (!row.locations.includes(item.location)) row.locations.push(item.location)
    row.soonest ??= item.expiryDate
    rows.set(item.productId, row)
  }
  for (const row of rows.values()) {
    row.locations.sort((a, b) => LOCATION_ORDER.indexOf(a) - LOCATION_ORDER.indexOf(b))
  }
  return [...rows.values()]
}

export function matchesQuery(item: StockedBatch, query: string): boolean {
  const q = query.trim().toLowerCase()
  return !q || item.product.name.toLowerCase().includes(q)
}

/** Soonest expiry first (no date last), or by name. */
export function sortRows(rows: ProductRow[], sort: SortKey): ProductRow[] {
  const byName = (a: ProductRow, b: ProductRow) => a.name.localeCompare(b.name)
  return [...rows].sort((a, b) => {
    if (sort === 'name' || a.soonest === b.soonest) return byName(a, b)
    if (!a.soonest) return 1
    if (!b.soonest) return -1
    return a.soonest < b.soonest ? -1 : 1
  })
}

/** Products with a batch that is expired or expires within 3 days, soonest first, in any location. */
export function urgentRows(items: StockedBatch[], today: Date = new Date()): ProductRow[] {
  const urgent = items.filter((i) => {
    const status = expiryStatus(i.expiryDate, today)
    return status === 'expired' || status === 'soon'
  })
  return sortRows(groupByProduct(urgent), 'expiry')
}

/** One line for the closed Use soon strip, such as "2 expired, 5 expiring". */
export function urgentSummary(urgent: ProductRow[], today: Date = new Date()): string {
  const expired = urgent.filter((row) => expiryStatus(row.soonest, today) === 'expired').length
  const expiring = urgent.length - expired
  return [expired && `${expired} expired`, expiring && `${expiring} expiring`]
    .filter(Boolean)
    .join(', ')
}

/** How many products each location tab holds (ignoring search and category). */
export function locationCounts(items: StockedBatch[]): Record<Location | 'all', number> {
  const sets: Record<Location | 'all', Set<string>> = {
    all: new Set(),
    pantry: new Set(),
    fridge: new Set(),
    freezer: new Set(),
  }
  for (const item of items) {
    sets.all.add(item.productId)
    sets[item.location].add(item.productId)
  }
  return {
    all: sets.all.size,
    pantry: sets.pantry.size,
    fridge: sets.fridge.size,
    freezer: sets.freezer.size,
  }
}

/** Category codes that have stock in the chosen location, for the category chips. */
export function availableCategories(items: StockedBatch[], location: Location | 'all'): string[] {
  const codes = new Set<string>()
  for (const item of items) {
    if (location === 'all' || item.location === location) codes.add(item.product.category)
  }
  return [...codes]
}

export interface Section<Row = ProductRow> {
  /** The category these rows share, or null when the section is the whole list. */
  category: string | null
  rows: Row[]
}

/**
 * Splits rows into category sections in the given order (the seeded order);
 * categories the order doesn't know go last.
 */
export function toSections<Row extends { category: string }>(
  rows: Row[],
  categoryOrder: string[],
): (Section<Row> & { category: string })[] {
  const byCategory = new Map<string, Row[]>()
  for (const row of rows)
    byCategory.set(row.category, [...(byCategory.get(row.category) ?? []), row])
  const rank = (code: string) => {
    const i = categoryOrder.indexOf(code)
    return i === -1 ? categoryOrder.length : i
  }
  return [...byCategory.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([category, list]) => ({ category, rows: list }))
}

/**
 * The sorted list as the screen shows it. By name, it's split into categories. By expiry, it's
 * one section, as splitting it would put an expired item below fresher ones in another category.
 */
export function listSections(
  rows: ProductRow[],
  sort: SortKey,
  categoryOrder: string[],
): Section[] {
  const sorted = sortRows(rows, sort)
  if (sort === 'name') return toSections(sorted, categoryOrder)
  return sorted.length > 0 ? [{ category: null, rows: sorted }] : []
}

/** "1 box (50 bags)": an amount, and what a pack of it holds when the unit is the pack. */
export function describeAmount(
  quantity: number,
  unit: string,
  pack: PackContents | null | undefined,
  units: Unit[],
): string {
  const inContents =
    pack && unit === pack.unit
      ? ` (${formatAmount(quantity * pack.amount, pack.contentsUnit, units)})`
      : ''
  return formatAmount(quantity, unit, units) + inContents
}

/**
 * The combined amount of a product's batches, such as "1.25 boxes (25 bags)"
 * or "1.5 lb", in the largest unit they share. Null when the units don't convert.
 */
export function combinedTotal(batches: StockedBatch[], units: Unit[]): string | null {
  const pack = batches[0].product.pack
  const used = [...new Set(batches.map((b) => b.unit))]
  const totalIn = (target: string) => {
    let total = 0
    for (const b of batches) {
      const factor = unitFactor(b.unit, target, units, pack)
      if (factor === null) return null
      total += b.quantity * factor
    }
    return total
  }
  let best: { unit: string; total: number } | null = null
  for (const unit of used) {
    const total = totalIn(unit)
    if (total !== null && (!best || total < best.total)) best = { unit, total }
  }
  return best && describeAmount(best.total, best.unit, pack, units)
}

/** What a row's amount column says: the combined total, or "N batches" when units don't mix. */
export function rowAmount(row: ProductRow, units: Unit[]): string {
  return combinedTotal(row.batches, units) ?? `${row.batches.length} batches`
}

const STORAGE_KEY = 'pantry.inventoryFilters'

/** The saved filters for this device; anything missing or invalid falls back to the defaults. */
export function loadFilters(storage?: Pick<Storage, 'getItem'>): Filters {
  try {
    // Touching localStorage can itself throw (blocked cookies), so it's resolved inside the try.
    const saved: unknown = JSON.parse(
      (storage ?? platform.storage()).getItem(STORAGE_KEY) ?? 'null',
    )
    if (typeof saved !== 'object' || saved === null) return DEFAULT_FILTERS
    const { location, category, sort } = saved as Record<string, unknown>
    return {
      location:
        location === 'all' || LOCATION_ORDER.includes(location as Location)
          ? (location as Filters['location'])
          : DEFAULT_FILTERS.location,
      category: typeof category === 'string' && category ? category : DEFAULT_FILTERS.category,
      sort: sort === 'name' ? 'name' : 'expiry',
    }
  } catch {
    return DEFAULT_FILTERS
  }
}

export function saveFilters(filters: Filters, storage?: Pick<Storage, 'setItem'>) {
  try {
    ;(storage ?? platform.storage()).setItem(STORAGE_KEY, JSON.stringify(filters))
  } catch {
    // Storage can be full or blocked (private mode); the filters just won't be remembered.
  }
}

const USE_SOON_KEY = 'pantry.useSoonOpen'

/** Whether this device left the Use soon strip open; closed until someone opens it. */
export function loadUseSoonOpen(storage?: Pick<Storage, 'getItem'>): boolean {
  try {
    return (storage ?? platform.storage()).getItem(USE_SOON_KEY) === 'true'
  } catch {
    return false
  }
}

export function saveUseSoonOpen(open: boolean, storage?: Pick<Storage, 'setItem'>) {
  try {
    ;(storage ?? platform.storage()).setItem(USE_SOON_KEY, String(open))
  } catch {
    // As with the filters, blocked storage just means the choice won't be remembered.
  }
}
