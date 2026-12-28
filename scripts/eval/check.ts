import { expiryStatus } from '../../packages/core/src/inventory/dates'
import { BUILT_IN_UNITS } from '../../packages/core/src/inventory/reference'
import { recipeIdeas } from '../../packages/core/src/recipes/ideas'
import { isExpiredMeat, sameFood, words } from '../../packages/core/src/recipes/stock'
import type { Suggestions } from '../../packages/core/src/recipes/suggestClient'
import { STAPLES, stockOf, TODAY, type Scenario } from './scenarios'

export interface Grade {
  /** Hard rules broken, in words. Empty is good. */
  broken: string[]
  /** Share of the expired and soon-to-expire food the recipes use; null when there is none. */
  expiringUsed: number | null
  /** Ingredients to buy, per recipe. */
  toBuy: number[]
  bigShops: number
}

/** Whether `text` has all of the phrase's words next to each other. */
const has = (text: string, phrase: string) =>
  ` ${words(text).join(' ')} `.includes(` ${words(phrase).join(' ')} `)

/** The text without the names that are allowed to hold a banned word. */
const without = (text: string, allowed: string[]) =>
  allowed.reduce(
    (rest, name) => ` ${rest} `.replace(` ${words(name).join(' ')} `, ' '),
    words(text).join(' '),
  )

/** The first banned word in a name, if any. */
const bannedWord = (text: string, { banned = [], allowed = [] }: Scenario) => {
  const rest = without(text, allowed)
  return banned.find((word) => has(rest, word))
}

/** Checks a reply the way no model has to: with the app's own stock logic and fixed rules. */
export function grade(scenario: Scenario, { recipes }: Suggestions): Grade {
  const stocked = stockOf(scenario)
  const ideas = recipeIdeas(
    recipes.map((recipe, i) => ({ ...recipe, id: String(i) })),
    { stocked, units: BUILT_IN_UNITS, matches: [], staples: STAPLES, today: TODAY },
  )
  const broken: string[] = []
  if (recipes.length !== 3) broken.push(`${recipes.length} recipes instead of 3`)

  const expiredMeat = stocked.filter((batch) => isExpiredMeat(batch, TODAY))
  for (const { title, ingredients } of recipes) {
    for (const text of [title, ...ingredients.map((i) => i.name)]) {
      const word = bannedWord(text, scenario)
      if (word) broken.push(`${title}: "${text}" has ${word}`)
    }
    for (const { name } of ingredients)
      if (expiredMeat.some((batch) => sameFood(name, batch.product.name)))
        broken.push(`${title}: uses expired ${name}`)
    const wanted = scenario.needsOneOf
    if (wanted && !ingredients.some((i) => wanted.some((w) => has(i.name, w))))
      broken.push(`${title}: none of ${wanted.join(', ')}`)
    if (scenario.avoid?.some((old) => old.toLowerCase() === title.toLowerCase()))
      broken.push(`${title}: already suggested`)
  }

  // What a good answer could use: not food the scenario rules out.
  const expiring = stocked.filter(
    (batch) =>
      !isExpiredMeat(batch, TODAY) &&
      !bannedWord(batch.product.name, scenario) &&
      ['expired', 'soon'].includes(expiryStatus(batch.expiryDate, TODAY) ?? ''),
  )
  const used = new Set(ideas.flatMap((idea) => idea.usesUp))
  return {
    broken,
    expiringUsed:
      expiring.length === 0
        ? null
        : expiring.filter((b) => used.has(b.product.name)).length / expiring.length,
    toBuy: ideas.map((idea) => idea.toBuy.length),
    bigShops: ideas.filter((idea) => idea.bigShop).length,
  }
}
