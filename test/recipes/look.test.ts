import { monogram, stockSummary, tintFor } from '@shelftotable/core/recipes/look'
import type { IngredientStock, StockStatus } from '@shelftotable/core/recipes/stock'

const stock = (...statuses: StockStatus[]): IngredientStock[] =>
  statuses.map((status) => ({
    ingredient: { name: 'x', amount: null, unit: null, note: null },
    status,
    matches: [],
    have: null,
    expiredOn: null,
  }))

describe('recipe look', () => {
  it('makes a monogram from the first two words', () => {
    expect(monogram('Lemon chicken orzo')).toBe('LC')
    expect(monogram('  pancakes ')).toBe('P')
  })

  it('always gives the same recipe the same tint', () => {
    expect(tintFor('abc')).toBe(tintFor('abc'))
    expect(['herb', 'paprika', 'warn', 'sunk']).toContain(tintFor('abc'))
  })

  it('sums up stock in words with a tone', () => {
    expect(stockSummary([])).toBeNull()
    expect(stockSummary(stock('enough', 'enough'))).toEqual({
      text: 'Have all 2 ingredients',
      tone: 'good',
    })
    expect(stockSummary(stock('enough', 'unknown'))?.tone).toBe('warn')
    expect(stockSummary(stock('enough'))?.text).toBe('Have the one ingredient')
    expect(stockSummary(stock('enough', 'some', 'missing'))).toEqual({
      text: 'Have 1 of 3',
      tone: 'warn',
    })
    expect(stockSummary(stock('some', 'some'))).toEqual({ text: 'Have 0 of 2', tone: 'danger' })
    expect(stockSummary(stock('missing', 'missing'))?.tone).toBe('danger')
  })
})
