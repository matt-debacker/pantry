import type { Cook } from './types'

/** How a cook turned out, best first. */
export const TIERS = ['winner', 'ok', 'loser'] as const
export type Tier = (typeof TIERS)[number]

export const TIER_NAMES: Record<Tier, string> = {
  winner: 'Winner',
  ok: 'Just OK',
  loser: 'Loser',
}

/**
 * The number saved for each tier. Cooks keep the 1 to 5 rating they had when it was stars, so old
 * ratings need no migration and an iPhone build that still shows stars can read new ones.
 */
export const TIER_RATINGS: Record<Tier, number> = { winner: 5, ok: 3, loser: 1 }

/** The tier for a saved rating: 4 and 5 are a Winner, 3 is Just OK, 1 and 2 are a Loser. */
export function tierOf(rating: number | null): Tier | null {
  if (rating === null) return null
  if (rating >= 4) return 'winner'
  return rating >= 3 ? 'ok' : 'loser'
}

/** A recipe's tier: the one from its latest rated cook. Takes the recipe's cooks, newest first. */
export function recipeTier(cooks: Cook[]): Tier | null {
  return tierOf(cooks.find((c) => c.rating !== null)?.rating ?? null)
}
