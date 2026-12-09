import { cookSummary } from '../../src/recipes/format'
import type { Cook } from '../../src/recipes/types'

const cook = (cookedOn: string, rating: number | null): Cook => ({
  id: cookedOn,
  recipeId: 'r1',
  cookedOn,
  rating,
  notes: null,
  cookedBy: null,
  createdAt: `${cookedOn}T12:00:00Z`,
})

describe('cookSummary', () => {
  it('says when a recipe has never been cooked', () => {
    expect(cookSummary([])).toBe('Not cooked yet')
  })

  it('counts cooks, names the latest date and averages the ratings given', () => {
    const text = cookSummary([
      cook('2026-12-05', 5),
      cook('2026-12-01', null),
      cook('2026-11-20', 4),
    ])
    expect(text).toMatch(/^Cooked 3 times, last on .*5.* · 4\.5★$/)
  })

  it('says once, and leaves out the rating when there is none', () => {
    expect(cookSummary([cook('2026-12-05', null)])).toMatch(/^Cooked once, last on [^★]*$/)
  })
})
