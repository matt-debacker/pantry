import { BUILT_IN_REFERENCE } from '@shelftotable/core/inventory/reference'
import type { Product, ReceiptMatch } from '@shelftotable/core/inventory/types'
import type { ReceiptReply } from '@shelftotable/core/receipts/receiptClient'
import { linesCovered, receiptKey, reviewReceipt } from '@shelftotable/core/receipts/review'
import type { ShoppingLine } from '@shelftotable/core/shopping/lines'

type Line = ReceiptReply['lines'][number]

const line = (receiptText: string, name: string, more: Partial<Line> = {}): Line => ({
  receiptText,
  name,
  quantity: 1,
  unit: null,
  packageSize: null,
  packageUnit: null,
  category: 'dry_goods',
  isFood: true,
  unsure: false,
  ...more,
})

const product = (id: string, name: string, category: string, householdId: string | null = 'h') =>
  ({ id, name, category, householdId, brand: null, barcode: null }) as Product

function review(
  lines: Line[],
  {
    products = [],
    matches = [],
    purchasedOn = null,
  }: { products?: Product[]; matches?: ReceiptMatch[]; purchasedOn?: string | null } = {},
) {
  return reviewReceipt(
    { store: ' Corner Market ', purchasedOn, lines },
    { products, matches, reference: BUILT_IN_REFERENCE, today: new Date(2026, 11, 28) },
  )
}

describe('receiptKey', () => {
  it.each([
    ['  WHL  MLK 2L ', 'whl mlk 2l'],
    ['CHKN THGH BNLS, 0.812 KG', 'chkn thgh bnls'],
    ['CHKN THGH BNLS 0.812 KG @ 7.90/KG', 'chkn thgh bnls'],
    ['CHPD TOM 400G, 4 @ 0.99', 'chpd tom 400g'],
    ['YOG 4 x 1.25', 'yog'],
    ['EGGS 3.79', 'eggs'],
    ['JUICE 1.5L', 'juice 1.5l'],
    ['7UP', '7up'],
  ])('keeps what stays the same between visits: %s', (text, key) => {
    expect(receiptKey(text)).toBe(key)
  })
})

describe('reviewReceipt', () => {
  it.each<[string, Partial<Line>, number, string]>([
    ['a plain count', {}, 1, 'count'],
    ['a size', { packageSize: 2, packageUnit: 'L' }, 2, 'L'],
    ['a dozen eggs', { packageSize: 12, packageUnit: 'count' }, 12, 'count'],
    ['several packages', { quantity: 3, packageSize: 500, packageUnit: 'g' }, 1.5, 'kg'],
    ['cans', { quantity: 4, unit: 'cans', packageSize: 400, packageUnit: 'g' }, 4, 'cans'],
    ['a unit by its label', { quantity: 1, unit: 'can' }, 1, 'cans'],
    ['a weight', { quantity: 0.812, unit: 'kg' }, 812, 'g'],
    ['a US weight, as printed', { quantity: 1.25, unit: 'lb' }, 1.25, 'lb'],
    ['a size in an unknown unit', { packageSize: 3, packageUnit: 'crates' }, 1, 'count'],
  ])('works out the amount of %s', (_what, more, quantity, unit) => {
    const [row] = review([line('X', 'Rice', more)]).rows
    expect(row).toMatchObject({ quantity, unit, group: 'ready' })
  })

  it('puts lines that need a look apart, and keeps non-food out', () => {
    const { rows } = review([
      line('ORG GRN', 'Greens', { unsure: true }),
      line('··· CHP', '', { category: 'produce' }),
      line('XYZ', 'Mystery mix', { category: null }),
      line('ABC', 'Blobs', { category: 'nonsense' }),
      line('RICE', 'Rice', { quantity: 0 }),
      line('OATS', 'Oats', { quantity: 2, unit: 'crates' }),
      line('DISH SOAP', 'Dish soap', { category: null, isFood: false }),
      line('PASTA', 'Pasta', { category: null }),
    ])
    expect(rows.map((r) => [r.name, r.group])).toEqual([
      ['Greens', 'unsure'],
      ['', 'unsure'],
      ['Mystery mix', 'unsure'],
      ['Blobs', 'unsure'],
      ['Rice', 'unsure'],
      ['Oats', 'unsure'],
      ['Dish soap', 'other'],
      ['Pasta', 'ready'],
    ])
    expect(rows[4]).toMatchObject({ quantity: 1, unit: 'count' })
    // A line nobody could read isn't remembered, as its text may fit something else next time.
    expect(rows[1]).toMatchObject({ receiptText: '··· CHP', receiptKeys: [] })
  })

  it('adds up the same thing bought twice, but not amounts that do not convert', () => {
    const spaghetti = { packageSize: 500, packageUnit: 'g' }
    const { rows } = review([
      line('SPAGHETTI 500G', 'Spaghetti', spaghetti),
      line('SPAGHETTI 500G', 'Spaghetti', spaghetti),
      line('GV SPAG', 'spaghetti', { packageSize: 250, packageUnit: 'g' }),
      line('SPAGHETTI TIN', 'Spaghetti', { unit: 'cans' }),
      line('???', '', { unsure: true }),
      line('???', '', { unsure: true }),
    ])
    expect(rows).toHaveLength(4)
    expect(rows[0]).toMatchObject({
      quantity: 1.25,
      unit: 'kg',
      receiptText: 'SPAGHETTI 500G + SPAGHETTI 500G + GV SPAG',
      receiptKeys: ['spaghetti 500g', 'gv spag'],
    })
    const twice = review([line('RICE', 'Rice'), line('RICE', 'Rice')]).rows
    expect(twice).toMatchObject([{ quantity: 2, receiptText: 'RICE (2 lines)' }])
  })

  it('knows a line again by what it stood for last time', () => {
    const { rows } = review(
      [
        line('ORG GRN 142G', 'Organic grains', { unsure: true }),
        line('DISH SOAP', 'Dish soap', { isFood: false }),
        line('GONE', 'Gone'),
        line('· HVMLK', '', { unsure: true }),
      ],
      {
        products: [product('greens', 'Baby greens', 'produce'), product('soap', 'Soap', 'other')],
        matches: [
          { receiptKey: 'org grn 142g', productId: 'greens' },
          { receiptKey: 'dish soap', productId: 'soap' },
          { receiptKey: 'gone', productId: 'deleted' },
          { receiptKey: '· hvmlk', productId: 'soap' },
        ],
      },
    )
    expect(rows.map((r) => [r.name, r.category, r.group])).toEqual([
      ['Baby greens', 'produce', 'ready'],
      ['Soap', 'other', 'ready'],
      ['Gone', 'dry_goods', 'ready'],
      ['', 'dry_goods', 'unsure'],
    ])
  })

  it('finds a product with the same name, but never a different food', () => {
    const products = [
      product('shared', 'Eggs', 'other', null),
      product('own', 'Large egg', 'dairy'),
      product('pb', 'Peanut butter', 'condiments'),
      product('oat', 'Oat milk', 'dairy'),
    ]
    const { rows } = review(
      [
        line('EGGS', 'Eggs', { category: 'dairy' }),
        line('EGG', 'Egg', { category: 'dairy' }),
        line('BTR', 'Butter', { category: 'dairy' }),
        line('MLK', 'Milk', { category: 'dairy' }),
      ],
      { products },
    )
    expect(rows.map((r) => r.name)).toEqual(['Eggs', 'Large egg', 'Butter', 'Milk'])
  })

  it.each([
    ['2026-12-27', '2026-12-27'],
    ['2026-12-28', '2026-12-28'],
    ['2026-12-29', null],
    ['2025-12-27', null],
    ['2026-11-31', null],
    ['27/12/2026', null],
    [null, null],
  ])('takes a purchase date of %s as %s', (printed, taken) => {
    const result = review([line('RICE', 'Rice')], { purchasedOn: printed })
    expect(result).toMatchObject({ purchasedOn: taken, store: 'Corner Market' })
  })
})

describe('linesCovered', () => {
  const listed = (name: string, bought = false) => ({ key: name, name, bought }) as ShoppingLine
  const covered = (name: string, category: string, lines: ShoppingLine[]) =>
    linesCovered({ name, category }, lines, [], BUILT_IN_REFERENCE.categories).map((l) => l.name)

  it('finds lines still to buy and ones already ticked', () => {
    const lines = [listed('milk'), listed('Whole milk', true), listed('oat milk')]
    expect(covered('Whole milk', 'dairy', lines)).toEqual(['milk', 'Whole milk'])
  })

  it('leaves another kind of food on the list', () => {
    expect(covered('Peanut butter', 'condiments', [listed('butter')])).toEqual([])
    expect(covered('Chopped tomatoes', 'canned', [listed('tomatoes')])).toEqual([])
    expect(covered('', 'dairy', [listed('milk')])).toEqual([])
  })
})
