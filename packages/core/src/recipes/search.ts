import type { Recipe } from './types'

/** Lower case, without accents or apostrophes: "Crème" and "creme" are the same search. */
const plain = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’]/g, '')

/**
 * The recipes with every word of the search in their title or an ingredient's name, so "chicken
 * rice" finds a chicken soup made with rice. An empty search finds them all.
 */
export function searchRecipes(recipes: Recipe[], query: string): Recipe[] {
  const words = plain(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return recipes
  return recipes.filter((recipe) => {
    const texts = [recipe.title, ...recipe.ingredients.map((i) => i.name)].map(plain)
    return words.every((word) => texts.some((text) => text.includes(word)))
  })
}
