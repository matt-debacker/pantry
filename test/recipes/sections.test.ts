import { bySection } from '@shelftotable/core/recipes/sections'

describe('bySection', () => {
  it('groups a list by section in its own order, with the ones in none where they are', () => {
    const items = [
      { name: 'lemons', section: 'Curd' },
      { name: 'sugar', section: 'Curd' },
      { name: 'mint' },
      { name: 'salt', section: null },
      { name: 'eggs', section: 'Curd' },
    ]
    const groups = bySection(items, (item) => item.section)
    expect(groups.map((g) => [g.section, g.items.map((i) => i.name)])).toEqual([
      ['Curd', ['lemons', 'sugar']],
      [null, ['mint', 'salt']],
      ['Curd', ['eggs']],
    ])
    expect(bySection([], () => null)).toEqual([])
  })
})
