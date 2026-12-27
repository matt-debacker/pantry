import { recipeTier, TIER_RATINGS, tierOf, TIERS } from '@shelftotable/core/recipes/tiers'
import type { Cook } from '@shelftotable/core/recipes/types'

const cook = (cookedOn: string, rating: number | null): Cook => ({
  id: cookedOn,
  recipeId: 'r1',
  cookedOn,
  rating,
  notes: null,
  cookedBy: null,
  createdAt: `${cookedOn}T12:00:00Z`,
})

it.each([
  [5, 'winner'],
  [4, 'winner'],
  [3, 'ok'],
  [2, 'loser'],
  [1, 'loser'],
  [null, null],
])('turns %s old stars into %s', (stars, tier) => {
  expect(tierOf(stars)).toBe(tier)
})

it('reads back each tier it saves', () => {
  expect(TIERS.map((tier) => tierOf(TIER_RATINGS[tier]))).toEqual([...TIERS])
})

it('takes a recipe’s tier from its latest rated cook', () => {
  expect(recipeTier([cook('2026-12-05', null), cook('2026-12-01', 2), cook('2026-11-01', 5)])).toBe(
    'loser',
  )
  expect(recipeTier([cook('2026-12-05', null)])).toBeNull()
  expect(recipeTier([])).toBeNull()
})
