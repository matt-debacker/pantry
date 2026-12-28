import { BUILT_IN_UNITS } from '@shelftotable/core/inventory/reference'
import {
  feedbackForClaude,
  feedbackNote,
  hiddenTonight,
  markFor,
  type Feedback,
} from '@shelftotable/core/recipes/feedback'
import { RANKING, rankRecipes } from '@shelftotable/core/recipes/rank'
import { suggestRequest } from '@shelftotable/core/recipes/suggestClient'
import type { Recipe } from '@shelftotable/core/recipes/types'

const today = new Date(2026, 11, 28, 18)

/** Given `daysAgo` days before today. */
const given = (
  title: string,
  kind: Feedback['kind'],
  daysAgo = 0,
  rest: Partial<Feedback> = {},
): Feedback => ({
  id: `${title}-${kind}-${daysAgo}`,
  recipeId: null,
  title,
  kind,
  reason: null,
  createdAt: new Date(2026, 11, 28 - daysAgo, 12).toISOString(),
  ...rest,
})

const recipe = (id: string): Recipe => ({
  id,
  title: id,
  steps: [],
  ingredients: [],
  sourceUrl: null,
  createdAt: '',
  updatedAt: '',
})

const rank = (feedback: Feedback[]) =>
  rankRecipes({
    recipes: [recipe('a'), recipe('b')],
    // Nothing to weigh but the feedback: a recipe with no ingredients needs the threshold at zero.
    stocked: [],
    units: BUILT_IN_UNITS,
    matches: [],
    staples: [],
    cooks: [],
    feedback,
    today,
  })

const on = (id: string, kind: Feedback['kind'], daysAgo = 0) =>
  given(id, kind, daysAgo, { recipeId: id })

describe('ranking with feedback', () => {
  const minCoverage = RANKING.minCoverage
  beforeAll(() => void (RANKING.minCoverage = 0))
  afterAll(() => void (RANKING.minCoverage = minCoverage))

  it('lifts a recipe asked for more of', () => {
    const [first] = rank([on('b', 'up')])
    expect(first.recipe.id).toBe('b')
    expect(first.parts.feedback).toBe(RANKING.moreLike)
  })

  it('lowers one asked for less of, fading over four weeks', () => {
    const part = (daysAgo: number) =>
      rank([on('a', 'down', daysAgo)]).find((r) => r.recipe.id === 'a')?.parts.feedback
    expect(part(0)).toBe(-RANKING.lessLike)
    expect(part(14)).toBe(-RANKING.lessLike / 2)
    expect(part(28)).toBe(0)
  })

  it('leaves one out for the rest of the day only', () => {
    expect(rank([on('a', 'not_tonight')]).map((r) => r.recipe.id)).toEqual(['b'])
    expect(rank([on('a', 'not_tonight', 1)])).toHaveLength(2)
  })
})

describe('feedback', () => {
  it('goes by the newest mark, and forgets an old dislike', () => {
    const list = [given('Stew', 'up'), given('Stew', 'down', 3)]
    expect(markFor(list, { recipeId: null, title: 'Stew' }, today)?.kind).toBe('up')
    expect(
      markFor([given('Pie', 'down', 28)], { recipeId: null, title: 'Pie' }, today),
    ).toBeUndefined()
    expect(hiddenTonight(list, { recipeId: null, title: 'Stew' }, today)).toBe(false)
  })

  it('says when less like this was asked for', () => {
    expect(feedbackNote(given('x', 'down', 9), today)).toBe(
      'You asked for less like this last week',
    )
    expect(feedbackNote(given('x', 'up'), today)).toBe('You asked for more like this')
    expect(feedbackNote(undefined, today)).toBeNull()
  })

  it('sends Claude only the titles and reasons for its own ideas', () => {
    const feedback = [
      given('Liked soup', 'up'),
      given('Slow stew', 'down', 2, { reason: 'too_long' }),
      given('Old dislike', 'down', 40),
      given('Skipped tonight', 'not_tonight'),
      given('Our own curry', 'down', 0, { recipeId: 'r1' }),
    ]
    const request = suggestRequest(
      [
        {
          id: 'b1',
          productId: 'p1',
          quantity: 1,
          unit: 'count',
          location: 'fridge',
          expiryDate: null,
          createdAt: '',
          product: {
            id: 'p1',
            householdId: 'h1',
            name: 'Egg',
            brand: null,
            category: 'other',
            barcode: null,
            packageSize: null,
            packageUnit: null,
          },
        },
      ],
      BUILT_IN_UNITS,
      { today, ...feedbackForClaude(feedback, today) },
    )
    expect(request?.liked).toEqual(['Liked soup'])
    expect(request?.disliked).toEqual([{ title: 'Slow stew', reason: 'too_long' }])
    expect(JSON.stringify(request)).not.toMatch(/curry|tonight|Old dislike/)
  })
})
