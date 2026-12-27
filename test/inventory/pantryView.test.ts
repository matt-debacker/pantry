import { describe, expect, it, vi } from 'vitest'
import { BUILT_IN_UNITS } from '@shelftotable/core/inventory/reference'
import {
  availableCategories,
  combinedTotal,
  DEFAULT_FILTERS,
  groupByProduct,
  describeAmount,
  listSections,
  loadFilters,
  loadUseSoonOpen,
  matchesQuery,
  locationCounts,
  rowAmount,
  saveFilters,
  saveUseSoonOpen,
  sortRows,
  toSections,
  urgentRows,
  urgentSummary,
} from '../../src/inventory/pantryView'
import type { Location, PackContents, StockedBatch } from '@shelftotable/core/inventory/types'

let n = 0
function batch(
  name: string,
  quantity: number,
  unit: string,
  opts: {
    category?: string
    location?: Location
    expiryDate?: string | null
    pack?: PackContents
  } = {},
): StockedBatch {
  n += 1
  return {
    id: `b${n}`,
    productId: `p-${name}`,
    quantity,
    unit,
    location: opts.location ?? 'pantry',
    expiryDate: opts.expiryDate ?? null,
    createdAt: '2026-01-01',
    product: {
      id: `p-${name}`,
      householdId: 'h',
      name,
      brand: null,
      category: opts.category ?? 'other',
      barcode: null,
      packageSize: null,
      packageUnit: null,
      pack: opts.pack ?? null,
    },
  }
}

const units = BUILT_IN_UNITS

describe('groupByProduct', () => {
  it('makes one row per product with soonest expiry and locations', () => {
    const rows = groupByProduct([
      batch('Milk', 1, 'L', { location: 'freezer', expiryDate: '2026-03-01' }),
      batch('Rice', 1, 'kg'),
      batch('Milk', 2, 'L', { location: 'fridge', expiryDate: '2026-02-01' }),
    ])
    expect(rows.map((r) => r.name)).toEqual(['Milk', 'Rice'])
    expect(rows[0]).toMatchObject({ soonest: '2026-02-01', locations: ['fridge', 'freezer'] })
    expect(rows[0].batches.map((b) => b.quantity)).toEqual([2, 1])
  })
})

describe('sortRows', () => {
  const rows = groupByProduct([
    batch('Rice', 1, 'kg'),
    batch('Beans', 1, 'cans', { expiryDate: '2026-05-01' }),
    batch('Apple', 1, 'count', { expiryDate: '2026-06-01' }),
  ])
  it('sorts by soonest expiry with undated last', () => {
    expect(sortRows(rows, 'expiry').map((r) => r.name)).toEqual(['Beans', 'Apple', 'Rice'])
  })
  it('sorts by name', () => {
    expect(sortRows(rows, 'name').map((r) => r.name)).toEqual(['Apple', 'Beans', 'Rice'])
  })
})

describe('counts and categories', () => {
  const items = [
    batch('Milk', 1, 'L', { category: 'dairy', location: 'fridge' }),
    batch('Milk', 1, 'L', { category: 'dairy', location: 'freezer' }),
    batch('Beans', 1, 'cans', { category: 'canned' }),
  ]
  it('counts products, not batches, per location', () => {
    expect(locationCounts(items)).toEqual({ all: 2, pantry: 1, fridge: 1, freezer: 1 })
  })
  it('lists only categories present in the location', () => {
    expect(availableCategories(items, 'fridge')).toEqual(['dairy'])
    expect(availableCategories(items, 'all').sort()).toEqual(['canned', 'dairy'])
  })
})

describe('toSections', () => {
  it('follows the category order and puts unknown categories last', () => {
    const rows = groupByProduct([
      batch('Beans', 1, 'cans', { category: 'canned' }),
      batch('Milk', 1, 'L', { category: 'dairy' }),
      batch('Mystery', 1, 'count', { category: 'zzz' }),
      batch('Kale', 1, 'bunches', { category: 'produce' }),
    ])
    const order = ['produce', 'dairy', 'canned']
    expect(toSections(rows, order).map((s) => s.category)).toEqual([
      'produce',
      'dairy',
      'canned',
      'zzz',
    ])
  })
})

describe('listSections', () => {
  const rows = groupByProduct([
    batch('Garlic', 1, 'count', { category: 'produce', expiryDate: '2026-02-01' }),
    batch('Apple', 1, 'count', { category: 'produce' }),
    batch('Yogurt', 1, 'count', { category: 'dairy', expiryDate: '2026-01-01' }),
  ])
  const names = (sort: 'expiry' | 'name') =>
    listSections(rows, sort, ['produce', 'dairy']).map((s) => [
      s.category,
      s.rows.map((r) => r.name),
    ])
  it('keeps the whole list in one section by expiry', () => {
    expect(names('expiry')).toEqual([[null, ['Yogurt', 'Garlic', 'Apple']]])
  })
  it('splits the list into categories by name', () => {
    expect(names('name')).toEqual([
      ['produce', ['Apple', 'Garlic']],
      ['dairy', ['Yogurt']],
    ])
  })
  it('has no sections when nothing matches', () => {
    expect(listSections([], 'expiry', [])).toEqual([])
  })
})

describe('combinedTotal', () => {
  const pack: PackContents = { unit: 'boxes', amount: 20, contentsUnit: 'bags' }
  it('adds a box and loose bags', () => {
    const batches = [batch('Tea', 1, 'boxes', { pack }), batch('Tea', 5, 'bags', { pack })]
    expect(combinedTotal(batches, units)).toBe('1.25 boxes (25 bags)')
  })
  it('adds pounds and ounces in pounds', () => {
    const batches = [batch('Flour', 8, 'oz'), batch('Flour', 1, 'lb')]
    expect(combinedTotal(batches, units)).toBe('1.5 lb')
  })
  it('gives null when units do not convert', () => {
    const batches = [batch('Soup', 2, 'cans'), batch('Soup', 1, 'boxes')]
    expect(combinedTotal(batches, units)).toBeNull()
    expect(rowAmount(groupByProduct(batches)[0], units)).toBe('2 batches')
  })
  it('describes a single batch', () => {
    expect(combinedTotal([batch('Rice', 1, 'kg')], units)).toBe('1 kg')
  })
})

describe('remembered filters', () => {
  function fakeStorage() {
    const data = new Map<string, string>()
    return {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    }
  }
  it('round-trips', () => {
    const storage = fakeStorage()
    saveFilters({ location: 'fridge', category: 'dairy', sort: 'name' }, storage)
    expect(loadFilters(storage)).toEqual({ location: 'fridge', category: 'dairy', sort: 'name' })
  })
  it('falls back to defaults for nothing, junk or bad values', () => {
    expect(loadFilters(fakeStorage())).toEqual(DEFAULT_FILTERS)
    expect(loadFilters({ getItem: () => 'not json' })).toEqual(DEFAULT_FILTERS)
    expect(loadFilters({ getItem: () => '{"location":"garage","category":3,"sort":"x"}' })).toEqual(
      DEFAULT_FILTERS,
    )
  })
  it('survives storage that throws', () => {
    expect(() =>
      saveFilters(DEFAULT_FILTERS, {
        setItem: () => {
          throw new Error('full')
        },
      }),
    ).not.toThrow()
  })
})

describe('matchesQuery', () => {
  it('ignores case and surrounding spaces, and matches everything when empty', () => {
    const rice = batch('Basmati Rice', 1, 'kg')
    expect(matchesQuery(rice, ' RICE ')).toBe(true)
    expect(matchesQuery(rice, '   ')).toBe(true)
    expect(matchesQuery(rice, 'beans')).toBe(false)
  })
})

describe('describeAmount', () => {
  const pack: PackContents = { unit: 'boxes', amount: 50, contentsUnit: 'bags' }
  it('adds the contents when the unit is the pack', () => {
    expect(describeAmount(1, 'boxes', pack, units)).toBe('1 box (50 bags)')
    expect(describeAmount(2, 'bags', pack, units)).toBe('2 bags')
    expect(describeAmount(2, 'kg', null, units)).toBe('2 kg')
  })
})

describe('blocked storage', () => {
  it('falls back when localStorage itself throws', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    expect(loadFilters()).toEqual(DEFAULT_FILTERS)
    expect(() => saveFilters(DEFAULT_FILTERS)).not.toThrow()
    expect(loadUseSoonOpen()).toBe(false)
    expect(() => saveUseSoonOpen(true)).not.toThrow()
    vi.restoreAllMocks()
  })
})

describe('urgentRows', () => {
  const today = new Date(2026, 11, 6)
  it('includes expired and the next 3 days, but not day 4 or undated', () => {
    const rows = urgentRows(
      [
        batch('Old', 1, 'count', { expiryDate: '2026-12-01' }),
        batch('Edge', 1, 'count', { expiryDate: '2026-12-09' }),
        batch('Later', 1, 'count', { expiryDate: '2026-12-10' }),
        batch('Never', 1, 'count'),
        batch('Milk', 1, 'L', { location: 'fridge', expiryDate: '2026-12-08' }),
        batch('Milk', 1, 'L', { location: 'freezer', expiryDate: '2027-01-01' }),
      ],
      today,
    )
    expect(rows.map((r) => r.name)).toEqual(['Old', 'Milk', 'Edge'])
    // Only the urgent batch of a product that is stored in two places counts.
    expect(rows[1].locations).toEqual(['fridge'])
  })
})

describe('urgentSummary', () => {
  const today = new Date(2026, 11, 6)
  const old = batch('Old', 1, 'count', { expiryDate: '2026-12-01' })
  const edge = batch('Edge', 1, 'count', { expiryDate: '2026-12-09' })
  const milk = batch('Milk', 1, 'L', { expiryDate: '2026-12-06' })
  const summary = (items: StockedBatch[]) => urgentSummary(urgentRows(items, today), today)

  it('counts expired and expiring products, leaving out a zero', () => {
    expect(summary([old, edge, milk])).toBe('1 expired, 2 expiring')
    expect(summary([old])).toBe('1 expired')
    expect(summary([edge, milk])).toBe('2 expiring')
  })
})
