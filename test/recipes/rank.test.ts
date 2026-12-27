import { planProductUse } from '@shelftotable/core/inventory/consume'
import { BUILT_IN_UNITS } from '@shelftotable/core/inventory/reference'
import type { StockedBatch } from '@shelftotable/core/inventory/types'
import { cookUses } from '@shelftotable/core/recipes/matching'
import { RANKING, rankReason, rankRecipes } from '@shelftotable/core/recipes/rank'
import type { Cook, Ingredient, Recipe } from '@shelftotable/core/recipes/types'

const today = new Date(2026, 11, 26)

const batch = (
  name: string,
  quantity: number,
  unit: string,
  expiryDate: string | null = null,
): StockedBatch => ({
  id: `${name}-${unit}-${expiryDate}`,
  productId: name,
  quantity,
  unit,
  location: 'fridge',
  expiryDate,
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
  },
})
const item = (name: string, amount: number | null, unit: string | null = null): Ingredient => ({
  name,
  amount,
  unit,
  note: null,
})
const recipe = (title: string, ...ingredients: Ingredient[]): Recipe => ({
  id: title,
  title,
  steps: [],
  ingredients,
  sourceUrl: null,
  createdAt: '',
  updatedAt: '',
})
const cook = (recipeId: string, cookedOn: string, rating: number | null = null): Cook => ({
  id: `${recipeId}-${cookedOn}`,
  recipeId,
  cookedOn,
  rating,
  notes: null,
  cookedBy: null,
  createdAt: '',
})
const rank = (
  recipes: Recipe[],
  stocked: StockedBatch[],
  cooks: Cook[] = [],
  staples: string[] = [],
) => rankRecipes({ recipes, stocked, units: BUILT_IN_UNITS, matches: [], staples, cooks, today })
const titles = (ranked: ReturnType<typeof rank>) => ranked.map((r) => r.recipe.title)

const rice = batch('Rice', 1, 'kg')

describe('coverage', () => {
  it('counts short lines partly, missing ones not at all and ones without an amount lightly', () => {
    const [r] = rank(
      [recipe('Bowl', item('rice', 2, 'kg'), item('egg', 1), item('salt', null))],
      [batch('Rice', 1, 'kg', '2026-12-26'), batch('Salt', 1, 'kg')],
    )
    expect(r.parts.coverage).toBeCloseTo((0.5 + 0 + RANKING.noAmountLine) / 2.25)
  })

  it('counts an ingredient whose amount cannot be compared as in stock', () => {
    const [r] = rank([recipe('Bowl', item('rice', 2, 'cans'))], [rice])
    expect(r.parts.coverage).toBe(1)
    expect(rankReason(r)).toBe('Everything is in stock, but check the amounts')
  })

  it('counts what the household always has as in stock', () => {
    const salted = recipe('Salted rice', item('rice', 100, 'g'), item('salt', 1, 'tsp'))
    expect(rank([salted], [rice])[0].toBuy).toMatchObject([{ name: 'salt' }])
    const [r] = rank([salted], [rice], [], ['Salt'])
    expect(r.parts.coverage).toBe(1)
    expect(r.toBuy).toEqual([])
    expect(rankReason(r)).toBe('Everything is in stock')
  })

  it('uses remembered matches', () => {
    const [r] = rankRecipes({
      recipes: [recipe('Bread', item('plain flour', 100, 'g'))],
      stocked: [batch('White baking mix', 1, 'kg')],
      units: BUILT_IN_UNITS,
      matches: [{ ingredientKey: 'plain flour', productId: 'White baking mix', updatedAt: '' }],
      staples: [],
      cooks: [],
      today,
    })
    expect(r.parts.coverage).toBe(1)
  })
})

describe('expiring food', () => {
  it('puts a recipe using two expiring items above a fully covered one, despite things to buy', () => {
    const ranked = rank(
      [
        recipe('Plain rice', item('rice', 100, 'g')),
        recipe(
          'Spinach pie',
          item('spinach', 200, 'g'),
          item('yoghurt', 100, 'g'),
          item('feta', 100, 'g'),
          item('pastry', 1),
        ),
      ],
      [rice, batch('Spinach', 200, 'g', '2026-12-29'), batch('Yoghurt', 500, 'g', '2026-12-25')],
    )
    expect(titles(ranked)).toEqual(['Spinach pie', 'Plain rice'])
    expect(ranked[0].usesUp).toEqual(['Yoghurt', 'Spinach'])
    expect(rankReason(ranked[0])).toBe('Uses up Yoghurt and Spinach, need to buy feta and pastry')
    expect(ranked[0].toBuy).toEqual([
      { name: 'feta', amount: 100, unit: 'g', recipeId: 'Spinach pie' },
      { name: 'pastry', amount: 1, unit: null, recipeId: 'Spinach pie' },
    ])
  })

  it('ignores food past the 3-day window and batches the recipe cannot draw on', () => {
    const [r] = rank(
      [recipe('Bowl', item('rice', 100, 'g'), item('egg', 1))],
      [rice, batch('Rice', 1, 'cans', '2026-12-26'), batch('Egg', 6, 'count', '2026-12-30')],
    )
    expect(r.usesUp).toEqual([])
    expect(r.parts.expiry).toBe(0)
  })

  it('credits a small need beside a bigger fresh batch, since the expiring one is taken first', () => {
    const milk = [batch('Milk', 5, 'L', '2027-02-01'), batch('Milk', 1, 'L', '2026-12-27')]
    const [r] = rank([recipe('Tea', item('milk', 50, 'ml'))], milk)
    expect(r.usesUp).toEqual(['Milk'])
    const [first] = planProductUse(milk, r.lines[0].amount!, r.lines[0].unit!, BUILT_IN_UNITS)
    expect(first.batch.expiryDate).toBe('2026-12-27')
  })

  it('counts an item once when it is listed twice or has two expiring batches', () => {
    const [r] = rank(
      [recipe('Milk', item('milk', 100, 'ml'), item('milk', null))],
      [batch('Milk', 1, 'L', '2026-12-26'), batch('Milk', 1, 'L', '2026-12-27')],
    )
    expect(r.parts.expiry).toBe(RANKING.expiringItem)
  })
})

it('offers something similar without counting it, and leaves water out', () => {
  const pasta = recipe(
    'Pasta',
    item('rice', 100, 'g'),
    item('beefsteak tomatoes', 2),
    item('pasta water', 1, 'cups'),
  )
  const [r] = rank([pasta], [rice, batch('Tomatoes', 6, 'count', '2026-12-26')])
  expect(r.parts).toMatchObject({ coverage: 0.5, expiry: 0 })
  expect(r.toBuy).toEqual([])
  expect(r.lines.map((l) => l.flag)).toEqual([null, 'similar', null])
  expect(cookUses(r.lines)).toHaveLength(1)
  expect(rankReason(r)).toBe('Tomatoes may work for beefsteak tomatoes')
})

describe('past cooks', () => {
  const bowls = [recipe('A', item('rice', 100, 'g')), recipe('B', item('rice', 100, 'g'))]

  it('drops recently cooked recipes, fading over the window', () => {
    const ranked = rank(bowls, [rice], [cook('A', '2026-12-19'), cook('A', '2026-10-01')])
    expect(titles(ranked)).toEqual(['B', 'A'])
    expect(ranked[1].parts.recentCook).toBeCloseTo(RANKING.recentCook / 2)
    expect(rank(bowls, [rice], [cook('A', '2026-12-12')])[0].parts.recentCook).toBe(0)
  })

  it('puts a Winner above, and a Loser below, a recipe that is Just OK or unrated', () => {
    const four = ['Loser', 'OK', 'Unrated', 'Winner'].map((t) => recipe(t, item('rice', 100, 'g')))
    const cooks = [
      cook('Loser', '2026-01-01', 1),
      cook('OK', '2026-01-01', 3),
      cook('Unrated', '2026-01-01'),
      cook('Winner', '2026-01-01', 5),
    ]
    const ranked = rank(four, [rice], cooks)
    expect(titles(ranked)).toEqual(['Winner', 'OK', 'Unrated', 'Loser'])
    expect(ranked.map((r) => r.parts.tier)).toEqual([RANKING.tier.winner, 0, 0, RANKING.tier.loser])
  })

  it('goes by the latest rated cook, not the ones before it', () => {
    const cooks = [cook('B', '2026-01-03'), cook('B', '2026-01-02', 5), cook('B', '2026-01-01', 1)]
    expect(titles(rank(bowls, [rice], cooks))).toEqual(['B', 'A'])
  })

  it('still puts using up food before a Winner', () => {
    const dishes = [recipe('A', item('rice', 100, 'g')), recipe('B', item('milk', 1, 'cups'))]
    const stocked = [rice, batch('Milk', 1, 'L', '2026-12-27')]
    expect(titles(rank(dishes, stocked, [cook('A', '2026-01-01', 5)]))).toEqual(['B', 'A'])
  })

  it('breaks ties by title', () => {
    expect(titles(rank([...bowls].reverse(), [rice]))).toEqual(['A', 'B'])
  })
})

it('leaves out mostly missing recipes unless they use something expiring', () => {
  const mostlyMissing = recipe('Stew', item('beef', 1), item('leek', 1), item('milk', 1, 'cups'))
  expect(rank([mostlyMissing, recipe('Empty')], [batch('Milk', 1, 'L')])).toEqual([])
  expect(titles(rank([mostlyMissing], [batch('Milk', 1, 'L', '2026-12-27')]))).toEqual(['Stew'])
})

it('shortens long lists in the reason and lists a shortfall to buy', () => {
  const [r] = rank(
    [recipe('Feast', item('rice', 3, 'kg'), item('a', 1), item('b', 1), item('c', 1))],
    [batch('Rice', 1, 'kg', '2026-12-26')],
  )
  expect(rankReason(r)).toBe('Uses up Rice, need to buy rice, a and 2 more')
  expect(r.toBuy[0]).toMatchObject({ name: 'rice', amount: 2, unit: 'kg' })
})

describe('expired meat and fish', () => {
  const meat = (name: string, quantity: number, expiryDate: string) => {
    const plain = batch(name, quantity, 'g', expiryDate)
    return { ...plain, product: { ...plain.product, category: 'meat_fish' as const } }
  }
  const curry = recipe('Curry', item('chicken thighs', 500, 'g'), item('rice', 100, 'g'))

  it('never lifts a recipe, and is something to buy', () => {
    const [r] = rank([curry], [rice, meat('Chicken thighs', 500, '2026-12-22')])
    expect(r.usesUp).toEqual([])
    expect(r.parts).toMatchObject({ coverage: 0.5, expiry: 0 })
    expect(rankReason(r)).toBe('Need to buy chicken thighs')
  })

  it('still uses up meat on its last day, and only that part of a mix', () => {
    const [r] = rank(
      [curry],
      [rice, meat('Chicken thighs', 500, '2026-12-22'), meat('Chicken thighs', 200, '2026-12-26')],
    )
    expect(r.usesUp).toEqual(['Chicken thighs'])
    expect(r.toBuy).toMatchObject([{ name: 'chicken thighs', amount: 300 }])
  })

  it('leaves out a recipe that has nothing else going for it', () => {
    const grill = recipe('Grill', item('chicken thighs', 500, 'g'))
    expect(rank([grill], [meat('Chicken thighs', 500, '2026-12-22')])).toEqual([])
  })
})
