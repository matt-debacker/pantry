import { BUILT_IN_UNITS } from '@shelftotable/core/inventory/reference'
import type { StockedBatch } from '@shelftotable/core/inventory/types'
import { recipeIdeas, type Suggestion } from '@shelftotable/core/recipes/ideas'

const batch = (name: string, expiryDate: string | null, category = 'other') =>
  ({
    id: name,
    productId: name,
    quantity: 500,
    unit: 'g',
    expiryDate,
    product: { id: name, name, category },
  }) as StockedBatch

const stock = {
  stocked: [batch('Spinach', '2026-12-27'), batch('Yoghurt', '2026-12-25'), batch('Rice', null)],
  units: BUILT_IN_UNITS,
  matches: [],
  staples: [],
  today: new Date(2026, 11, 26),
}

type Line = Suggestion['ingredients'][number]
const line = (name: string, amount: number | null = 100, unit: string | null = 'g'): Line => ({
  name,
  amount,
  unit,
  note: null,
})
const suggestion = (id: string, ...ingredients: Line[]): Suggestion => ({
  id,
  title: id,
  description: 'Nice.',
  ingredients,
  steps: ['Cook it.'],
})
const only = (...ingredients: Line[]) => recipeIdeas([suggestion('a', ...ingredients)], stock)[0]

describe('recipeIdeas', () => {
  it('works out what is used up and what to buy from the pantry', () => {
    const idea = only(line('Spinach'), line('Yoghurt'), line('feta'), line('Rice', 700))
    expect(idea.usesUp).toEqual(['Yoghurt', 'Spinach'])
    expect(idea.toBuy).toEqual([
      { name: 'feta', amount: 100, unit: 'g', recipeId: null },
      { name: 'Rice', amount: 200, unit: 'g', recipeId: null },
    ])
  })

  it('counts expired meat as something to buy, not to use up', () => {
    const chicken = batch('Chicken', '2026-12-25', 'meat_fish')
    const [idea] = recipeIdeas([suggestion('a', line('Chicken'))], { ...stock, stocked: [chicken] })
    expect(idea.usesUp).toEqual([])
    expect(idea.toBuy).toMatchObject([{ name: 'Chicken', amount: 100 }])
  })

  it('puts the ones that use the most expiring food first, then the fewest to buy', () => {
    const ideas = recipeIdeas(
      [
        suggestion('none expiring', line('Rice')),
        suggestion('one, big list', line('Spinach'), line('feta'), line('eggs')),
        suggestion('one, short list', line('Spinach'), line('feta')),
        suggestion('two', line('Spinach'), line('Yoghurt'), line('feta')),
      ],
      stock,
    )
    expect(ideas.map((idea) => idea.id)).toEqual([
      'two',
      'one, short list',
      'one, big list',
      'none expiring',
    ])
  })

  it.each([
    ['a label for a code', line('milk', 1, 'cup'), { amount: 1, unit: 'cups', note: null }],
    ['a plain count', line('eggs', 2, 'count'), { amount: 2, unit: null, note: null }],
    [
      'an unknown unit',
      line('basil', 2, 'handfuls'),
      { amount: null, unit: null, note: '2 handfuls' },
    ],
    ['a unit without an amount', line('oil', null, 'tbsp'), { amount: null, unit: null }],
    ['an amount of zero', line('salt', 0, 'tsp'), { amount: null, unit: null }],
    ['a long fraction', line('milk', 1 / 3, 'cups'), { amount: 0.333, unit: 'cups' }],
  ])('tidies %s into what the recipe form accepts', (_what, given, expected) => {
    expect(only(given).recipe.ingredients[0]).toMatchObject(expected)
  })

  it('keeps an existing note after an unknown unit', () => {
    const idea = only({ ...line('basil', 2, 'handfuls'), note: 'torn' })
    expect(idea.recipe.ingredients[0].note).toBe('2 handfuls, torn')
  })

  it('flags a big shop above eight things to buy', () => {
    const lines = Array.from({ length: 9 }, (_, i) => line(`thing${'abcdefghi'[i]}`))
    expect(only(...lines).bigShop).toBe(true)
    expect(only(...lines.slice(1)).bigShop).toBe(false)
  })
})
