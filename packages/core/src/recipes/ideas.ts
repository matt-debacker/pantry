import { roundTo3Decimals } from '../lib/round'
import type { Unit } from '../inventory/types'
import { splitCombined } from './parseIngredient'
import { planStock, type StockInput, type StockPlan } from './rank'
import { suggestableStock, type SuggestedRecipe } from './suggestClient'
import type { Ingredient, RecipeInput } from './types'

/** More to buy than this is called a big shop. */
const BIG_SHOP = 8

/** A recipe Claude wrote, as it was received. */
export interface Suggestion extends SuggestedRecipe {
  id: string
}

/** A suggestion ready to show: tidied up, and checked against what's in stock. */
export interface RecipeIdea extends StockPlan {
  id: string
  description: string
  recipe: RecipeInput
  bigShop: boolean
}

/** An ingredient the recipe form accepts. A unit the app doesn't know goes in the note with its amount. */
function tidyIngredient(
  { name, amount, unit, note }: SuggestedRecipe['ingredients'][number],
  units: Unit[],
): Ingredient {
  const rounded = amount === null ? 0 : roundTo3Decimals(amount)
  if (rounded <= 0) return { name, amount: null, unit: null, note }
  const wanted = unit?.trim().toLowerCase()
  // A plain count ("2 eggs") has no unit.
  if (!wanted || wanted === 'count') return { name, amount: rounded, unit: null, note }
  const known = units.find((u) =>
    [u.code, u.label, u.labelOne].some((text) => text.toLowerCase() === wanted),
  )
  if (known) return { name, amount: rounded, unit: known.code, note }
  const measure = `${rounded} ${unit?.trim()}`
  return { name, amount: null, unit: null, note: note ? `${measure}, ${note}` : measure }
}

/**
 * Claude's recipes with what each uses up and what to buy, worked out here from the pantry rather
 * than taken from Claude. Ones that use the most expiring items come first, then the fewest to buy.
 */
export function recipeIdeas(suggestions: Suggestion[], input: StockInput): RecipeIdea[] {
  // The same food Claude was told about, so expired chicken counts as something to buy.
  const stock = { ...input, stocked: suggestableStock(input.stocked, input.today) }
  return suggestions
    .map(({ id, title, description, steps, ingredients }): RecipeIdea => {
      const recipe = {
        title,
        steps,
        ingredients: splitCombined(
          ingredients.map((ingredient) => tidyIngredient(ingredient, stock.units)),
          stock.units,
        ),
      }
      const plan = planStock(
        { ...recipe, id, sourceUrl: null, createdAt: '', updatedAt: '' },
        stock,
      )
      // Not saved yet, so there is no recipe for the shopping list to point at.
      const toBuy = plan.toBuy.map((item) => ({ ...item, recipeId: null }))
      return { ...plan, id, description, recipe, toBuy, bigShop: toBuy.length > BIG_SHOP }
    })
    .sort((a, b) => b.usesUp.length - a.usesUp.length || a.toBuy.length - b.toBuy.length)
}
