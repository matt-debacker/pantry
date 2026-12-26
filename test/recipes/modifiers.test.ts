import { takeModifiers } from '@shelftotable/core/recipes/modifiers'

describe('takeModifiers', () => {
  it.each([
    ['extra-large eggs', 'eggs', ['extra-large']],
    ['extra large eggs', 'eggs', ['extra large']],
    ['room temperature butter', 'butter', ['room temperature']],
    ['peeled and diced carrots', 'carrots', ['peeled and diced']],
    ['small onions finely chopped', 'onions', ['small', 'finely chopped']],
    ['cold water', 'water', ['cold']],
    // An adverb, "and" or "extra" counts only beside a modifier.
    ['well water', 'well water', []],
    ['macaroni and cheese', 'macaroni and cheese', []],
    ['extra-virgin olive oil', 'extra-virgin olive oil', []],
    ['Large', 'Large', []],
  ])('%s', (text, rest, modifiers) => {
    expect(takeModifiers(text)).toEqual({ rest, modifiers })
  })

  it('stops at the first other word with leadingOnly', () => {
    expect(takeModifiers('large eggs beaten', { leadingOnly: true })).toEqual({
      rest: 'eggs beaten',
      modifiers: ['large'],
    })
  })
})
