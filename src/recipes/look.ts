import type { IngredientStock } from './stock'

/** The first letters of a recipe's first two words, for its thumbnail: "Lemon chicken" → "LC". */
export function monogram(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean)
  return words
    .slice(0, 2)
    .map((w) => [...w][0].toUpperCase())
    .join('')
}

const TINTS = ['herb', 'paprika', 'warn', 'sunk'] as const
export type Tint = (typeof TINTS)[number]

/** A soft color for a recipe's thumbnail, picked from its id so it never changes. */
export function tintFor(id: string): Tint {
  let hash = 0
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return TINTS[hash % TINTS.length]
}

/** How much of a recipe is in stock, in words and a status tone. Null for no ingredients. */
export function stockSummary(
  stock: IngredientStock[],
): { text: string; tone: 'good' | 'warn' | 'danger' } | null {
  const total = stock.length
  if (total === 0) return null
  // In stock: enough, or there but its amount can't be compared. "Not enough" isn't had.
  const have = stock.filter((s) => s.status === 'enough' || s.status === 'unknown').length
  if (have === total) {
    const sure = stock.every((s) => s.status === 'enough')
    return {
      text: total === 1 ? 'Have the one ingredient' : `Have all ${total} ingredients`,
      tone: sure ? 'good' : 'warn',
    }
  }
  return { text: `Have ${have} of ${total}`, tone: have === 0 ? 'danger' : 'warn' }
}
