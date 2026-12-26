import { BUILT_IN_UNITS } from '@shelftotable/core/inventory/reference'
import type { StockedBatch } from '@shelftotable/core/inventory/types'
import {
  batchesNamed,
  checkRecipe,
  isWater,
  similarBatches,
  missingItems,
  nameMatches,
} from '@shelftotable/core/recipes/stock'
import type { Ingredient, Recipe } from '@shelftotable/core/recipes/types'

const batch = (name: string, quantity: number, unit: string): StockedBatch => ({
  id: `${name}-${unit}`,
  productId: name,
  quantity,
  unit,
  location: 'pantry',
  expiryDate: null,
  createdAt: '2026-12-01T00:00:00Z',
  product: {
    id: name,
    householdId: 'h1',
    name,
    brand: null,
    category: 'other',
    barcode: null,
    packageSize: null,
    packageUnit: null,
    pack: null,
  },
})

const item = (name: string, amount: number | null, unit: string | null = null): Ingredient => ({
  name,
  amount,
  unit,
  note: null,
})

const recipe = (ingredients: Ingredient[]): Recipe => ({
  id: 'r1',
  title: 'Test',
  steps: [],
  ingredients,
  sourceUrl: null,
  createdAt: '',
  updatedAt: '',
})

describe('nameMatches', () => {
  it.each([
    ['flour', 'All-purpose flour', true],
    ['eggs', 'Large egg', true],
    ['olive oil', 'Extra virgin olive oil', true],
    ['brown sugar', 'Sugar', false],
    ['milk', 'Oat milk', true],
    ['rice', 'Rice noodles', false],
    ['egg', 'Egg noodles', false],
    ['flour', 'Flour tortillas', false],
    // A known limit until #12: the last word matching isn't enough here.
    ['butter', 'Peanut butter', true],
    ['flour', 'Flower pot', false],
  ])('%s in %s: %s', (ingredient, product, expected) => {
    expect(nameMatches(ingredient, product)).toBe(expected)
  })
})

describe('batchesNamed', () => {
  const found = (ingredient: string, ...products: string[]) =>
    batchesNamed(
      ingredient,
      products.map((p) => batch(p, 1, 'count')),
    ).map((b) => b.product.name)

  it.each([
    ['large eggs', 'Eggs'],
    ['ripe tomatoes', 'Tomatoes'],
    ['chopped fresh basil', 'Fresh basil'],
    ['chopped fresh basil', 'Basil'],
    ['small red onion', 'Red onion'],
    ['shredded mozzarella', 'Mozzarella cheese'],
    ['grated parmesan', 'Parmesan cheese'],
    ['Freshly ground pepper', 'Black pepper'],
    ['cooked pasta', 'Penne pasta'],
    ['tomatoes', 'Tomatoes, diced'],
  ])('looks past modifiers: %s finds %s', (ingredient, product) => {
    expect(found(ingredient, product)).toEqual([product])
  })

  it.each([
    ['chopped fresh basil', 'Dried basil'],
    ['heavy cream', 'Cream cheese'],
    ['cream cheese', 'Heavy cream'],
    ['ground beef', 'Beef broth'],
    ['crushed red pepper', 'Red pepper'],
    ['small red onion', 'Yellow onion'],
  ])('still tells %s from %s', (ingredient, product) => {
    expect(found(ingredient, product)).toEqual([])
  })

  it('takes the product with every word when there is one', () => {
    expect(found('diced tomatoes', 'Tomatoes', 'Diced tomatoes')).toEqual(['Diced tomatoes'])
  })
})

describe('similarBatches', () => {
  const similar = (ingredient: string, product: string) =>
    similarBatches(ingredient, [batch(product, 1, 'count')]).length > 0

  it.each([
    ['beefsteak tomatoes', 'Tomatoes'],
    ['brown sugar', 'Sugar'],
    ['small red onion', 'Onions'],
  ])('offers what is in stock for %s: %s', (ingredient, product) => {
    expect(similar(ingredient, product)).toBe(true)
  })

  it.each([
    ['peanut butter', 'Butter'],
    ['coconut milk', 'Milk'],
    ['almond flour', 'Flour'],
    ['bell pepper', 'Pepper'],
    ['sweet potatoes', 'Potatoes'],
    ['cherry tomatoes', 'Beefsteak tomatoes'],
    ['tomato soup', 'Tomatoes'],
    ['牛乳', '小麦粉'],
    ['coffee beans', 'Beans'],
    ['vanilla beans', 'Beans'],
    ['cauliflower rice', 'Rice'],
  ])('does not offer for %s: %s', (ingredient, product) => {
    expect(similar(ingredient, product)).toBe(false)
  })
})

it.each([
  ['reserved pasta water', true],
  ['ice water', true],
  ['boiling water', true],
  ['coconut water', false],
  ['pasta', false],
  ['ice', false],
])('isWater(%s): %s', (name, expected) => {
  expect(isWater(name)).toBe(expected)
})

describe('checkRecipe', () => {
  it('does not offer something similar that an earlier line used up', () => {
    const lines = checkRecipe(
      recipe([item('tomatoes', 2), item('beefsteak tomatoes', 1)]),
      [batch('Tomatoes', 2, 'count')],
      BUILT_IN_UNITS,
    )
    expect(lines.map((l) => l.status)).toEqual(['enough', 'missing'])
  })

  it('never lists water to buy, and leaves out what something similar may do for', () => {
    const wanted = recipe([
      item('water', 2, 'cups'),
      item('beefsteak tomatoes', 2, 'lb'),
      item('vodka', 1, 'cups'),
    ])
    const lines = checkRecipe(wanted, [batch('Tomatoes', 6, 'count')], BUILT_IN_UNITS)
    expect(lines.map((l) => l.status)).toEqual(['enough', 'similar', 'missing'])
    expect(lines[1].matches).toEqual(['Tomatoes'])
    expect(missingItems(wanted, lines).map((i) => i.name)).toEqual(['vodka'])
  })

  it('does not move on to a looser match when an earlier line used up the exact one', () => {
    const lines = checkRecipe(
      recipe([item('diced tomatoes', 2, 'cans'), item('diced tomatoes', 1, 'cans')]),
      [batch('Diced tomatoes', 2, 'cans'), batch('Tomatoes', 5, 'cans')],
      BUILT_IN_UNITS,
    )
    expect(lines.map((l) => l.status)).toEqual(['enough', 'missing'])
  })

  it('sets aside what a loosely matched line uses', () => {
    const [first, second] = checkRecipe(
      recipe([item('large eggs', 2), item('eggs, beaten', 2)]),
      [batch('Egg', 3, 'count')],
      BUILT_IN_UNITS,
    )
    expect(first).toMatchObject({ status: 'enough', have: 3 })
    expect(second).toMatchObject({ status: 'some', have: 1 })
  })

  const stock = [
    batch('All-purpose flour', 1, 'kg'),
    batch('All-purpose flour', 200, 'g'),
    batch('Egg', 3, 'count'),
    batch('Tomato', 2, 'cans'),
    batch('Salt', 0, 'g'),
  ]
  const units = BUILT_IN_UNITS

  it('adds up batches across units and compares with the amount', () => {
    const [flour, eggs, moreFlour] = checkRecipe(
      recipe([item('flour', 500, 'g'), item('eggs', 4), item('flour', 2, 'kg')]),
      stock,
      units,
    )
    expect(flour).toMatchObject({ status: 'enough', have: 1200, matches: ['All-purpose flour'] })
    expect(eggs).toMatchObject({ status: 'some', have: 3 })
    // The first line already set aside 500 g of the 1200 g.
    expect(moreFlour).toMatchObject({ status: 'some', have: 0.7 })
  })

  it('is not sure when short and some batches cannot be compared', () => {
    const mixed = [batch('Flour', 100, 'g'), batch('Flour', 1, 'bags')]
    const [short, enough] = checkRecipe(
      recipe([item('flour', 500, 'g'), item('flour', 50, 'g')]),
      mixed,
      units,
    )
    expect(short).toMatchObject({ status: 'unknown', have: null })
    expect(enough).toMatchObject({ status: 'enough', have: 100 })
  })

  it('checks a repeated ingredient against what earlier lines left', () => {
    const [dough, dusting, more] = checkRecipe(
      recipe([item('flour', 1000, 'g'), item('flour', 150, 'g'), item('flour', 100, 'g')]),
      stock,
      units,
    )
    expect(dough).toMatchObject({ status: 'enough', have: 1200 })
    expect(dusting).toMatchObject({ status: 'enough', have: 200 })
    expect(more).toMatchObject({ status: 'some', have: 50 })
  })

  it('marks missing, empty, unmeasured and unconvertible ingredients', () => {
    const statuses = checkRecipe(
      recipe([
        item('basil', 1),
        item('salt', 1, 'tsp'),
        item('egg', null),
        item('tomato', 400, 'g'),
      ]),
      stock,
      units,
    ).map((s) => s.status)
    expect(statuses).toEqual(['missing', 'missing', 'unknown', 'unknown'])
  })

  it('lists missing ingredients in full and the shortfall of the rest', () => {
    const r = recipe([
      item('flour', 2, 'kg'),
      item('basil', null),
      item('egg', 1),
      item('salt', 1, 'tsp'),
    ])
    expect(missingItems(r, checkRecipe(r, stock, units))).toEqual([
      { name: 'flour', amount: 0.8, unit: 'kg', recipeId: 'r1' },
      { name: 'basil', amount: null, unit: null, recipeId: 'r1' },
      { name: 'salt', amount: 1, unit: 'tsp', recipeId: 'r1' },
    ])
  })
})
