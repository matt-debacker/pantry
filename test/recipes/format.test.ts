import {
  amountToSave,
  cookSummary,
  formatDate,
  parseAmount,
} from '@shelftotable/core/recipes/format'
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

describe('parseAmount', () => {
  it.each([
    ['2', 2],
    ['1.5', 1.5],
    ['1,5', 1.5],
    ['.5', 0.5],
    ['1/2', 0.5],
    ['1 1/2', 1.5],
  ])('reads %s', (text, expected) => {
    expect(parseAmount(text)).toBe(expected)
  })

  it.each(['abc', '1/0', '1-2', '2 eggs'])('refuses %s', (text) => {
    expect(parseAmount(text)).toBeNaN()
  })
})

describe('formatDate', () => {
  it('reads the date as a local calendar day, not UTC', () => {
    expect(formatDate('2026-12-01')).toBe(
      new Date(2026, 11, 1).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    )
  })
})

describe('amountToSave', () => {
  it('reads an empty field as no amount and rounds to 3 decimals', () => {
    expect(amountToSave('  ')).toBeNull()
    expect(amountToSave('1/3')).toBe(0.333)
    expect(amountToSave('0')).toBeNaN()
    expect(amountToSave('lots')).toBeNaN()
  })
})
