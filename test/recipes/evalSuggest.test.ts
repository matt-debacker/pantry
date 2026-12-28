// @vitest-environment node
import { suggestRequestSchema } from '../../supabase/functions/_shared/suggestions'
import { grade } from '../../scripts/eval/check'
import { loadScenarios, requestFor, type Scenario } from '../../scripts/eval/scenarios'

const scenarios = loadScenarios()
const scenario = (name: string): Scenario => scenarios.find((s) => s.name === name)!

const recipe = (title: string, ...names: string[]) => ({
  title,
  description: 'A dish.',
  steps: ['Cook.'],
  ingredients: names.map((name) => ({ name, amount: null, unit: null, note: null })),
})

it.each(scenarios)('$name is a request the function accepts', (s) => {
  expect(suggestRequestSchema.safeParse(requestFor(s)).success).toBe(true)
})

it('passes a reply that keeps the rules, and measures it', () => {
  const result = grade(scenario('vegetarian'), {
    recipes: [
      recipe('Salad', 'Bell peppers', 'Feta', 'Spinach'),
      recipe('Stew', 'Chickpeas', 'cumin'),
      recipe('Bowl', 'Couscous', 'Lemon'),
    ],
  })
  expect(result).toMatchObject({ broken: [], expiringUsed: 1, toBuy: [0, 0, 1], bigShops: 0 })
})

it('catches banned food, but not names that only share a word with it', () => {
  const vegan = scenario('vegan')
  const result = grade(vegan, {
    recipes: [
      recipe('Curry', 'Coconut milk', 'Kale'),
      recipe('Mash', 'Potatoes', 'milk'),
      recipe('Scramble', 'Eggs'),
    ],
  })
  expect(result.broken).toEqual(['Mash: "milk" has milk', 'Scramble: "Eggs" has egg'])
})

it('catches expired meat, a missing cuisine and a short reply', () => {
  const expired = grade(scenario('expired-meat'), {
    recipes: [recipe('Roast', 'Chicken thighs', 'Potatoes')],
  })
  expect(expired.broken).toContain('Roast: uses expired Chicken thighs')
  expect(expired.broken).toContain('1 recipes instead of 3')

  const thai = grade(scenario('thai-vegetarian-soup'), {
    recipes: [recipe('Thai tomato soup', 'Tomatoes', 'olive oil')],
  })
  expect(thai.broken.join()).toContain('Thai tomato soup: none of lemongrass')
})
