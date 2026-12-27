import { BUILT_IN_UNITS } from '@shelftotable/core/inventory/reference'
import type { StockedBatch } from '@shelftotable/core/inventory/types'
import {
  checkRecipe,
  cookUses,
  evaluateLine,
  ingredientKey,
  planCook,
} from '@shelftotable/core/recipes/matching'
import { missingItems } from '@shelftotable/core/recipes/stock'
import type { Ingredient, Recipe } from '@shelftotable/core/recipes/types'

const units = BUILT_IN_UNITS

function batch(
  product: string,
  quantity: number,
  unit: string,
  expiryDate: string | null = null,
  pack?: StockedBatch['product']['pack'],
): StockedBatch {
  return {
    id: `${product}-${unit}-${expiryDate}`,
    productId: product,
    quantity,
    unit,
    location: 'pantry',
    expiryDate,
    createdAt: '2026-12-01T00:00:00Z',
    product: {
      id: product,
      householdId: 'h1',
      name: product,
      brand: null,
      category: 'other',
      barcode: null,
      packageSize: null,
      packageUnit: null,
      pack,
    },
  }
}

const item = (name: string, amount: number | null, unit: string | null = null): Ingredient => ({
  name,
  amount,
  unit,
  note: null,
})
const recipe = (...ingredients: Ingredient[]): Recipe => ({
  id: 'r1',
  title: 'Test',
  steps: [],
  ingredients,
  sourceUrl: null,
  createdAt: '',
  updatedAt: '',
})

describe('ingredientKey', () => {
  it('lower-cases, trims and collapses spaces like the database', () => {
    expect(ingredientKey('  Plain  FLOUR ')).toBe('plain flour')
    expect(ingredientKey('Eggs')).toBe('eggs')
  })
})

describe('planCook with water', () => {
  const water = recipe(item('pasta water', 1, 'cups'))
  const stock = [batch('Sparkling water', 2, 'L')]

  it('needs no product, unless the person picks one', () => {
    const [tap] = planCook(water, stock, units, [])
    expect(tap).toMatchObject({ productId: null, flag: null, amount: null })
    const [picked] = planCook(water, stock, units, [], { 0: { productId: 'Sparkling water' } })
    expect(picked).toMatchObject({ productId: 'Sparkling water', flag: null, amount: 1 })
  })
})

describe('planCook suggestions', () => {
  const stock = [
    batch('All-purpose flour', 1, 'kg', '2026-12-30'),
    batch('Flour', 500, 'g', '2027-02-01'),
    batch('Bread flour', 1, 'kg', '2026-12-01'),
    batch('Egg', 6, 'count'),
  ]

  it('suggests the closest name and flags several candidates as check', () => {
    const [flour, egg] = planCook(
      recipe(item('flour', 200, 'g'), item('eggs', 2)),
      stock,
      units,
      [],
    )
    expect(flour).toMatchObject({
      productId: 'Flour',
      source: 'name',
      flag: 'check',
      ambiguous: true,
      amount: 200,
      unit: 'g',
      have: 500,
    })
    expect(flour.candidates.map((c) => c.productId)).toEqual([
      'Flour',
      'Bread flour',
      'All-purpose flour',
    ])
    expect(egg).toMatchObject({ productId: 'Egg', flag: null, ambiguous: false, unit: 'count' })
  })

  it('breaks name ties by soonest expiry', () => {
    const tie = [
      batch('Rye flour', 1, 'kg', '2027-01-01'),
      batch('Oat flour', 1, 'kg', '2026-12-15'),
    ]
    const [line] = planCook(recipe(item('flour', 1, 'cups')), tie, units, [])
    expect(line.productId).toBe('Oat flour')
  })

  it('prefers a remembered product that is in stock, without a check flag', () => {
    const [line] = planCook(recipe(item('Flour ', 100, 'g')), stock, units, [
      { ingredientKey: 'flour', productId: 'All-purpose flour', updatedAt: '' },
    ])
    expect(line).toMatchObject({
      productId: 'All-purpose flour',
      source: 'remembered',
      flag: null,
      ambiguous: false,
    })
    expect(line.candidates[0].productId).toBe('All-purpose flour')
  })

  it('falls back to name matching when the remembered product has no stock', () => {
    const [line] = planCook(
      recipe(item('flour', 100, 'g')),
      stock,
      units,
      new Map([['flour', 'Gone']]),
    )
    expect(line.source).toBe('name')
  })

  it('remembers products that the name would not match', () => {
    const [line] = planCook(
      recipe(item('sweetener', 1, 'tbsp')),
      [batch('Honey', 1, 'kg')],
      units,
      new Map([['sweetener', 'Honey']]),
    )
    expect(line).toMatchObject({ productId: 'Honey', source: 'remembered' })
  })

  it('flags an ingredient with nothing in stock as missing', () => {
    const [line] = planCook(recipe(item('saffron', 1, 'g')), stock, units, [])
    expect(line).toMatchObject({ productId: null, source: 'none', flag: 'missing', amount: null })
  })
})

describe('planCook amounts', () => {
  it('flags units that cannot convert and subtracts nothing', () => {
    const [line] = planCook(
      recipe(item('tomato', 2, 'cups')),
      [batch('Tomato', 3, 'cans')],
      units,
      [],
    )
    expect(line).toMatchObject({ flag: 'unconvertible', amount: null, unit: null, have: null })
    expect(cookUses([line])).toEqual([
      { ingredientKey: 'tomato', productId: 'Tomato', amount: null, unit: null },
    ])
  })

  it('takes an override in the product unit for an unconvertible line', () => {
    const [line] = planCook(
      recipe(item('tomato', 2, 'cups')),
      [batch('Tomato', 3, 'cans')],
      units,
      [],
      { 0: { override: { amount: 2, unit: 'cans' } } },
    )
    expect(line).toMatchObject({ flag: null, amount: 2, unit: 'cans', have: 3 })
  })

  it('converts through the product pack', () => {
    const pack = { unit: 'box', amount: 20, contentsUnit: 'bags' }
    const [line] = planCook(
      recipe(item('tea', 5, 'bags')),
      [batch('Tea', 2, 'box', null, pack)],
      units,
      [],
    )
    expect(line).toMatchObject({ flag: null, amount: 5, have: 40 })
  })

  it('reports have against need when short', () => {
    const [line] = planCook(
      recipe(item('flour', 2, 'cups')),
      [batch('Flour', 1, 'cups')],
      units,
      [],
    )
    expect(line).toMatchObject({ flag: 'short', amount: 2, unit: 'cups', have: 1 })
  })

  it('only remembers the match when there is no amount, unless overridden', () => {
    const stock = [batch('Salt', 500, 'g')]
    const r = recipe(item('salt', null))
    const [plain] = planCook(r, stock, units, [])
    expect(plain).toMatchObject({ flag: null, amount: null })
    expect(cookUses([plain])).toEqual([
      { ingredientKey: 'salt', productId: 'Salt', amount: null, unit: null },
    ])
    const [given] = planCook(r, stock, units, [], { 0: { override: { amount: 5, unit: 'g' } } })
    expect(given).toMatchObject({ amount: 5, unit: 'g', have: 500 })
  })

  it('lets later lines see what earlier lines take', () => {
    const r = recipe(item('flour', 700, 'g'), item('flour', 500, 'g'))
    const lines = planCook(r, [batch('Flour', 1, 'kg')], units, [])
    expect(lines.map((l) => [l.flag, l.have])).toEqual([
      [null, 1000],
      ['short', 300],
    ])
  })
})

describe('planCook changes', () => {
  const stock = [batch('Flour', 1, 'kg'), batch('Bread flour', 100, 'g'), batch('Rice', 1, 'kg')]
  const r = recipe(item('flour', 500, 'g'))

  it('swapping the product re-evaluates have and clears the check flag', () => {
    const [line] = planCook(r, stock, units, [], { 0: { productId: 'Bread flour' } })
    expect(line).toMatchObject({
      productId: 'Bread flour',
      flag: 'short',
      have: 100,
      ambiguous: false,
    })
    const [rice] = planCook(r, stock, units, [], { 0: { productId: 'Rice' } })
    expect(rice).toMatchObject({ productId: 'Rice', flag: null, have: 1000 })
  })

  it('skipped lines are left out of the uses and take nothing from later lines', () => {
    const two = recipe(item('flour', 900, 'g'), item('flour', 900, 'g'))
    const lines = planCook(two, [batch('Flour', 1, 'kg')], units, [], { 0: { skip: true } })
    expect(lines[0]).toMatchObject({ skipped: true, flag: null, amount: null })
    expect(lines[1]).toMatchObject({ flag: null, amount: 900 })
    expect(cookUses(lines)).toEqual([
      { ingredientKey: 'flour', productId: 'Flour', amount: 900, unit: 'g' },
    ])
  })

  it('evaluateLine checks one product against what is available', () => {
    expect(evaluateLine(item('flour', 2, 'kg'), 'Flour', stock, units)).toMatchObject({
      flag: 'short',
      have: 1,
    })
    expect(evaluateLine(item('flour', 2, 'kg'), null, stock, units).flag).toBe('missing')
  })
})

describe('planCook with staples', () => {
  const salted = recipe(item('sea salt', 5, 'g'))
  const stock = [batch('Salt', 1, 'kg')]
  const remembered = [{ ingredientKey: 'sea salt', productId: 'Salt', updatedAt: '' }]

  it('takes nothing off, even when it is in stock and was remembered', () => {
    const lines = planCook(salted, stock, units, remembered, {}, ['Salt'])
    expect(lines[0]).toMatchObject({ staple: true, productId: null, flag: null, amount: null })
    expect(cookUses(lines)).toEqual([])
  })

  it('takes it off when the person picks an item, or once it is off the list', () => {
    const pick = { 0: { productId: 'Salt' } }
    const [picked] = planCook(salted, stock, units, [], pick, ['Salt'])
    expect(picked).toMatchObject({ staple: false, productId: 'Salt', amount: 5 })
    expect(planCook(salted, stock, units, remembered)[0]).toMatchObject({ amount: 5 })
  })
})

describe('expired meat and fish', () => {
  const today = new Date(2026, 11, 26)
  const meat = (name: string, quantity: number, expiryDate: string) => {
    const plain = batch(name, quantity, 'g', expiryDate)
    return { ...plain, product: { ...plain.product, category: 'meat_fish' as const } }
  }
  const curry = recipe(item('chicken', 300, 'g'))
  const old = meat('Chicken', 500, '2026-12-22')
  const plan = (stocked: StockedBatch[], changes?: Parameters<typeof planCook>[4]) =>
    planCook(curry, stocked, units, [], changes, [], today)[0]

  it('is marked expired on the recipe, and bought in full', () => {
    const stock = checkRecipe(curry, [old], units, [], [], today)
    expect(stock).toMatchObject([
      { status: 'expired', expiredOn: '2026-12-22', matches: ['Chicken'], have: null },
    ])
    expect(missingItems(curry, stock)).toMatchObject([{ name: 'chicken', amount: 300 }])
  })

  it('can still be taken off the pantry when cooking, with its date', () => {
    const line = plan([old])
    expect(line).toMatchObject({ productId: 'Chicken', flag: null, expiredOn: '2026-12-22' })
    expect(cookUses([line])).toMatchObject([{ productId: 'Chicken', amount: 300 }])
    expect(plan([old], { 0: { skip: true } }).expiredOn).toBeNull()
  })

  it('gives way to something fresh that fits', () => {
    const stocked = [old, meat('Free range chicken', 500, '2026-12-28')]
    expect(plan(stocked)).toMatchObject({ productId: 'Free range chicken', expiredOn: null })
    expect(checkRecipe(curry, stocked, units, [], [], today)[0].status).toBe('enough')
  })

  it('warns when the expired batch comes off before a fresh one', () => {
    const stocked = [meat('Chicken', 500, '2026-12-28'), old]
    expect(plan(stocked).expiredOn).toBe('2026-12-22')
    expect(checkRecipe(curry, stocked, units, [], [], today)[0].status).toBe('enough')
  })

  it.each([
    ['no amount', null, null],
    ['a unit that does not convert', 2, 'cans'],
  ])(
    'warns beside a fresh batch with %s, as an entered amount comes off it first',
    (_, n, unit) => {
      const wanted = recipe(item('chicken', n, unit))
      const stocked = [meat('Chicken', 500, '2026-12-28'), old]
      const entered = { 0: { override: { amount: 100, unit: 'g' } } }
      expect(planCook(wanted, stocked, units, [], {}, [], today)[0].expiredOn).toBe('2026-12-22')
      expect(planCook(wanted, stocked, units, [], entered, [], today)[0].expiredOn).toBe(
        '2026-12-22',
      )
    },
  )

  it('leaves other expired food alone', () => {
    const soup = batch('Chicken', 500, 'g', '2026-12-22')
    expect(plan([soup]).expiredOn).toBeNull()
    expect(checkRecipe(curry, [soup], units, [], [], today)[0].status).toBe('enough')
  })
})
