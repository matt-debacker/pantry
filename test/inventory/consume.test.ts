import {
  availableToUse,
  planConsumption,
  planProductUse,
} from '@shelftotable/core/inventory/consume'
import { BUILT_IN_UNITS } from '@shelftotable/core/inventory/reference'
import type { Product, StockedBatch } from '@shelftotable/core/inventory/types'

const flour: Product = {
  id: 'flour',
  householdId: 'h',
  name: 'Flour',
  brand: null,
  category: 'dry_goods',
  barcode: null,
  packageSize: null,
  packageUnit: null,
}
const rice: Product = { ...flour, id: 'rice', name: 'Rice' }

function batch(
  id: string,
  quantity: number,
  unit: string,
  expiryDate: string | null,
  product = flour,
): StockedBatch {
  return {
    id,
    productId: product.id,
    product,
    quantity,
    unit,
    location: 'pantry',
    expiryDate,
    createdAt: '2026-12-01T00:00:00Z',
  }
}

const plan = (chosen: StockedBatch, amount: number, batches: StockedBatch[]) =>
  planConsumption(chosen, amount, batches, BUILT_IN_UNITS).map((c) => [c.batch.id, c.left])

describe('planConsumption', () => {
  it('takes only from the chosen batch when it has enough', () => {
    const a = batch('a', 2, 'kg', '2027-01-01')
    const b = batch('b', 1, 'kg', '2026-12-20')
    expect(plan(a, 0.5, [a, b])).toEqual([['a', 1.5]])
  })

  it('spills into the other batches, soonest expiring first', () => {
    const a = batch('a', 1, 'kg', '2027-01-01')
    const later = batch('later', 1, 'kg', '2027-06-01')
    const sooner = batch('sooner', 1, 'kg', '2026-12-20')
    expect(plan(a, 2.5, [a, later, sooner])).toEqual([
      ['a', 0],
      ['sooner', 0],
      ['later', 0.5],
    ])
  })

  it('takes the older batch first when expiry dates tie', () => {
    const a = batch('a', 1, 'kg', '2026-12-20')
    const newer = { ...batch('newer', 1, 'kg', '2027-01-01'), createdAt: '2026-12-05T00:00:00Z' }
    const older = { ...batch('older', 1, 'kg', '2027-01-01'), createdAt: '2026-12-02T00:00:00Z' }
    expect(plan(a, 1.5, [a, newer, older])).toEqual([
      ['a', 0],
      ['older', 0.5],
    ])
  })

  it('converts units between batches', () => {
    const a = batch('a', 0.5, 'kg', '2026-12-20')
    const b = batch('b', 800, 'g', '2027-01-01')
    expect(plan(a, 1, [a, b])).toEqual([
      ['a', 0],
      ['b', 300],
    ])
  })

  it('carries the exact leftover across units that convert inexactly', () => {
    const a = batch('a', 1, 'cups', '2026-12-20')
    const b = batch('b', 100, 'ml', '2026-12-25')
    const c = batch('c', 1, 'L', '2027-01-01')
    // 2 cups = 473.176 ml: 236.588 from a, 100 from b, 136.588 ml from c.
    expect(plan(a, 2, [a, b, c])).toEqual([
      ['a', 0],
      ['b', 0],
      ['c', 0.863],
    ])
  })

  it('skips batches whose unit does not convert', () => {
    const a = batch('a', 1, 'kg', '2026-12-20')
    const cans = batch('cans', 3, 'cans', '2026-12-25')
    const b = batch('b', 2, 'kg', '2027-01-01')
    expect(plan(a, 2, [a, cans, b])).toEqual([
      ['a', 0],
      ['b', 1],
    ])
  })

  it('leaves other products alone and empties everything when using more than is stocked', () => {
    const a = batch('a', 1, 'kg', '2026-12-20')
    const b = batch('b', 1, 'kg', '2027-01-01')
    const other = batch('other', 5, 'kg', '2026-12-10', rice)
    expect(plan(a, 10, [a, b, other])).toEqual([
      ['a', 0],
      ['b', 0],
    ])
  })

  it("converts between a product's pack and its contents", () => {
    const tea: Product = {
      ...flour,
      id: 'tea',
      name: 'Tea',
      pack: { unit: 'boxes', amount: 20, contentsUnit: 'bags' },
    }
    const loose = batch('loose', 5, 'bags', '2026-12-20', tea)
    const box = batch('box', 2, 'boxes', '2027-01-01', tea)
    // 8 bags: the 5 loose bags, then 3 bags (0.15 of a box) from the boxes.
    expect(plan(loose, 8, [loose, box])).toEqual([
      ['loose', 0],
      ['box', 1.85],
    ])
    // Half a box is 10 bags.
    expect(plan(box, 0.5, [box, loose])).toEqual([['box', 1.5]])
  })

  it('does not convert pack units for a product without a pack', () => {
    const loose = batch('loose', 5, 'bags', '2026-12-20')
    const box = batch('box', 2, 'boxes', '2027-01-01')
    expect(plan(loose, 8, [loose, box])).toEqual([['loose', 0]])
  })
})

describe('availableToUse', () => {
  it("adds up the product's batches in the chosen batch's unit", () => {
    const a = batch('a', 1, 'kg', '2026-12-20')
    const b = batch('b', 500, 'g', '2027-01-01')
    const other = batch('other', 5, 'kg', '2026-12-10', rice)
    expect(availableToUse(a, [a, b, other], BUILT_IN_UNITS)).toEqual({
      amount: 1.5,
      skipped: false,
    })
  })

  it('leaves out batches that do not convert, and says so', () => {
    const a = batch('a', 1, 'kg', '2026-12-20')
    const cans = batch('cans', 3, 'cans', '2026-12-25')
    expect(availableToUse(a, [a, cans], BUILT_IN_UNITS)).toEqual({ amount: 1, skipped: true })
  })

  it('is an amount that empties every batch it counted, even when units convert inexactly', () => {
    const a = batch('a', 1, 'cups', '2026-12-20')
    const b = batch('b', 100, 'ml', '2026-12-25')
    const c = batch('c', 0.7, 'quarts', '2027-01-01')
    const { amount } = availableToUse(a, [a, b, c], BUILT_IN_UNITS)
    expect(plan(a, amount, [a, b, c])).toEqual([
      ['a', 0],
      ['b', 0],
      ['c', 0],
    ])
  })
})

describe('planProductUse', () => {
  it('takes from the soonest-expiring batch first, converting units', () => {
    const batches = [
      batch('late', 1, 'kg', '2027-01-01'),
      batch('none', 1, 'kg', null),
      batch('soon', 300, 'g', '2026-12-20'),
    ]
    const result = planProductUse(batches, 0.5, 'kg', BUILT_IN_UNITS)
    expect(result.map((c) => [c.batch.id, c.left])).toEqual([
      ['soon', 0],
      ['late', 0.8],
    ])
  })

  it('skips batches that do not convert and stops when stock runs out', () => {
    const batches = [batch('cans', 3, 'cans', '2026-12-01'), batch('g', 100, 'g', null)]
    expect(
      planProductUse(batches, 1, 'kg', BUILT_IN_UNITS).map((c) => [c.batch.id, c.left]),
    ).toEqual([['g', 0]])
  })
})
