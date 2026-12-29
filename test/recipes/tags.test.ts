import { cleanRecipe } from '@shelftotable/core/recipes/store'
import { cleanTags, tagCounts, withTags } from '@shelftotable/core/recipes/tags'
import type { Recipe } from '@shelftotable/core/recipes/types'

const recipe = (title: string, tags?: string[]) => ({ title, tags }) as Recipe

describe('recipe tags', () => {
  it('trims tags and keeps the first spelling of a repeated one', () => {
    expect(cleanTags([' Thai ', 'thai', '', 'Very   quick'])).toEqual(['Thai', 'Very quick'])
  })

  it('counts each tag once per recipe, in any case', () => {
    expect(
      tagCounts([recipe('a', ['Vegan', 'Thai']), recipe('b', ['vegan']), recipe('c')]),
    ).toEqual([
      { tag: 'Thai', count: 1 },
      { tag: 'Vegan', count: 2 },
    ])
  })

  it('finds the recipes with every picked tag', () => {
    const recipes = [recipe('a', ['Vegan', 'Thai']), recipe('b', ['Vegan']), recipe('c')]
    expect(withTags(recipes, ['vegan', 'Thai']).map((r) => r.title)).toEqual(['a'])
    expect(withTags(recipes, [])).toBe(recipes)
  })

  it('leaves tags out of a save that has none to change, and limits them', () => {
    const input = { title: 'Soup', steps: [], ingredients: [] }
    expect(cleanRecipe(input)).not.toHaveProperty('tags')
    expect(cleanRecipe({ ...input, tags: [] }).tags).toEqual([])
    const eleven = Array.from({ length: 11 }, (_, i) => `t${i}`)
    expect(() => cleanRecipe({ ...input, tags: eleven })).toThrow('Keep to 10 tags')
  })
})
