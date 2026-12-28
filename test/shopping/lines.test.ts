import { BUILT_IN_UNITS } from '@shelftotable/core/inventory/reference'
import type { Recipe, ShoppingItem } from '@shelftotable/core/recipes/types'
import {
  addedText,
  lineText,
  matchingOneOffs,
  notYetListed,
  shoppingLines,
} from '@shelftotable/core/shopping/lines'

const recipe = (id: string, title: string) => ({ id, title }) as Recipe
const item = (id: string, fields: Partial<ShoppingItem>): ShoppingItem => ({
  id,
  name: 'flour',
  amount: null,
  unit: null,
  recipeId: null,
  checkedAt: null,
  addedBy: null,
  createdAt: '2026-12-10T00:00:00Z',
  ...fields,
})

describe('shoppingLines', () => {
  const recipes = [recipe('r1', 'Pancakes'), recipe('r2', 'Bread')]

  it('merges the same name and unit across recipes, adding up the amounts', () => {
    const [flour, eggs] = shoppingLines(
      [
        item('a', { amount: 2, unit: 'cups', recipeId: 'r1' }),
        item('b', { name: 'eggs', amount: 3 }),
        item('c', { name: ' Flour ', amount: 1, unit: 'cups', recipeId: 'r2' }),
      ],
      recipes,
    )
    expect(flour).toMatchObject({ key: 'a', name: 'flour', amount: 3, unit: 'cups' })
    expect(flour.recipes).toEqual(['Pancakes', 'Bread'])
    expect(flour.items.map((i) => i.id)).toEqual(['a', 'c'])
    expect(eggs).toMatchObject({ key: 'b', amount: 3, recipes: [] })
  })

  it('keeps different units, and bought and to-buy items, on separate lines', () => {
    const lines = shoppingLines(
      [
        item('a', { amount: 2, unit: 'cups' }),
        item('b', { amount: 500, unit: 'g' }),
        item('c', { amount: 1, unit: 'cups', checkedAt: '2026-12-10T01:00:00Z' }),
      ],
      recipes,
    )
    expect(lines.map((l) => [l.key, l.bought])).toEqual([
      ['a', false],
      ['b', false],
      ['c', true],
    ])
  })

  it('keeps an item without an amount apart from one with an amount', () => {
    const lines = shoppingLines([item('a', { amount: 2 }), item('b', { amount: null })], recipes)
    expect(lines.map((l) => [l.key, l.amount])).toEqual([
      ['a', 2],
      ['b', null],
    ])
  })

  it('shows a deleted recipe or a one-off without a recipe name', () => {
    const [line] = shoppingLines(
      [item('a', { recipeId: 'gone' }), item('b', { recipeId: null })],
      recipes,
    )
    expect(line.recipes).toEqual([])
    expect(line.amount).toBeNull()
  })
})

describe('notYetListed', () => {
  it('skips items already to buy for the same recipe, name and unit', () => {
    const list = [
      item('a', { name: 'Flour', unit: 'cups', recipeId: 'r1' }),
      item('b', { name: 'egg', recipeId: 'r1', checkedAt: '2026-12-10T01:00:00Z' }),
    ]
    const add = (name: string, unit: string | null, recipeId: string | null) => ({
      name,
      amount: 1,
      unit,
      recipeId,
    })
    expect(
      notYetListed(
        [
          add('flour ', 'cups', 'r1'),
          add('flour', 'cups', 'r2'),
          add('flour', 'g', 'r1'),
          add('egg', null, 'r1'),
          // A different amount is still the same item: its line keeps the amount listed first.
          { ...add('flour', 'cups', 'r1'), amount: 3 },
        ],
        list,
      ).map((i) => [i.name, i.unit, i.recipeId]),
    ).toEqual([
      ['flour', 'cups', 'r2'],
      ['flour', 'g', 'r1'],
      ['egg', null, 'r1'],
    ])
  })

  it('keeps both lines of an ingredient that a recipe uses in two sections', () => {
    const sugar = { name: 'sugar', amount: 150, unit: 'g', recipeId: 'r1' }
    const both = [sugar, { ...sugar, amount: 200 }]
    expect(notYetListed(both, [])).toEqual(both)
  })

  it('words how many were added', () => {
    expect(addedText(1)).toBe('Added 1 item to the shopping list.')
    expect(addedText(3)).toBe('Added 3 items to the shopping list.')
    expect(addedText(0)).toBe('Those items are already on the shopping list.')
  })
})

describe('lineText', () => {
  it('reads an amount with its unit, a plain count, or just the name', () => {
    const units = BUILT_IN_UNITS
    expect(lineText({ name: 'flour', amount: 2, unit: 'cups' }, units)).toBe('2 cups flour')
    expect(lineText({ name: 'eggs', amount: 0.1 + 0.2, unit: null }, units)).toBe('0.3 eggs')
    expect(lineText({ name: 'bread', amount: null, unit: null }, units)).toBe('bread')
  })
})

describe('matchingOneOffs', () => {
  it('finds only the same thing and amount, still to buy and for no recipe', () => {
    const list = [
      item('same', { name: 'Feta', amount: 100, unit: 'g' }),
      item('other amount', { name: 'feta', amount: 200, unit: 'g' }),
      item('bought', { name: 'feta', amount: 100, unit: 'g', checkedAt: '2026-12-10T01:00:00Z' }),
      item('for a recipe', { name: 'feta', amount: 100, unit: 'g', recipeId: 'r1' }),
    ]
    const wanted = [{ name: 'feta', amount: 100, unit: 'g', recipeId: null }]
    expect(matchingOneOffs(wanted, list).map((i) => i.id)).toEqual(['same'])
    expect(matchingOneOffs([], list)).toEqual([])
  })
})
