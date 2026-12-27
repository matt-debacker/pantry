import { searchRecipes } from '@shelftotable/core/recipes/search'
import type { Recipe } from '@shelftotable/core/recipes/types'

const recipe = (title: string, ...ingredients: string[]): Recipe => ({
  id: title,
  title,
  steps: ['Serve with parsley'],
  ingredients: ingredients.map((name) => ({ name, amount: null, unit: null, note: 'chopped' })),
  sourceUrl: null,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
})

const recipes = [
  recipe('Chicken soup', 'chicken thighs', 'rice'),
  recipe('Crème brûlée', 'cream', 'eggs'),
  recipe('Shepherd’s pie', 'lamb', 'potatoes'),
]
const found = (query: string) => searchRecipes(recipes, query).map((r) => r.title)

describe('searchRecipes', () => {
  it('finds every recipe when the search is blank', () => {
    expect(found('  ')).toHaveLength(3)
  })

  it('looks in titles and ingredient names, ignoring case and spaces around it', () => {
    expect(found(' SOUP ')).toEqual(['Chicken soup'])
    expect(found('potato')).toEqual(['Shepherd’s pie'])
  })

  it('needs every word, but not all in the same place', () => {
    expect(found('rice soup')).toEqual(['Chicken soup'])
    expect(found('lamb soup')).toEqual([])
  })

  it('ignores accents and apostrophes', () => {
    expect(found('creme brulee')).toEqual(['Crème brûlée'])
    expect(found("shepherd's")).toEqual(['Shepherd’s pie'])
    expect(found('shepherds')).toEqual(['Shepherd’s pie'])
  })

  it('leaves out notes and steps', () => {
    expect(found('chopped')).toEqual([])
    expect(found('parsley')).toEqual([])
  })
})
