import {
  addSection,
  editSection,
  removeRow,
  removeSection,
  sectionDrafts,
  type SectionDraft,
} from '../../src/recipes/ingredientDrafts'

/** Sections from { Curd: 'lemons sugar' }; a name starting with "-" is for rows in none. */
const sections = (wanted: Record<string, string>) =>
  sectionDrafts(
    Object.entries(wanted).flatMap(([section, names]) =>
      names.split(' ').map((name) => ({
        name,
        amount: null,
        unit: null,
        note: null,
        section: section.startsWith('-') ? null : section,
      })),
    ),
  )
const shown = (drafts: SectionDraft[]) =>
  drafts.map((s) => `${s.name ?? '-'}: ${s.rows.map((row) => row.name || '_').join(' ')}`)
const keys = (drafts: SectionDraft[], ...names: string[]) =>
  new Set(
    drafts
      .flatMap((s) => s.rows)
      .filter((row) => names.includes(row.name))
      .map((row) => row.key),
  )

describe('addSection', () => {
  it.each([
    [
      'splits ingredients in no section',
      { '-': 'a b c d' },
      ['b', 'd'],
      ['-: a', 'New: b d', '-: c'],
    ],
    ['takes the place of the first', { '-': 'a b' }, ['a'], ['New: a', '-: b']],
    [
      'goes after the section the first one was in',
      { Curd: 'a b', '-': 'c' },
      ['a', 'c'],
      ['Curd: b', 'New: a c'],
    ],
    [
      'takes from several sections, and drops one left empty',
      { Curd: 'a', Batter: 'b c' },
      ['a', 'c'],
      ['New: a c', 'Batter: b'],
    ],
    [
      'goes last with an empty row for none',
      { Curd: 'a', '-': 'b' },
      [],
      ['Curd: a', '-: b', 'New: _'],
    ],
  ])('%s', (_what, before, picked, after) => {
    const start = sections(before as Record<string, string>)
    expect(shown(addSection(start, 'New', keys(start, ...picked)))).toEqual(after)
  })

  it('leaves out the empty rows a new recipe starts with', () => {
    expect(shown(addSection(sectionDrafts(), 'Curd', new Set()))).toEqual(['Curd: _'])
  })
})

describe('editSection', () => {
  const edit = (before: Record<string, string>, at: number, ...picked: string[]) => {
    const start = sections(before)
    return shown(editSection(start, start[at].key, 'New', keys(start, ...picked)))
  }

  it('moves in what is ticked, and puts what isn’t just below, in no section', () => {
    expect(edit({ Curd: 'a b', Batter: 'c d', '-': 'e' }, 1, 'a', 'd')).toEqual([
      'Curd: b',
      'New: d a',
      '-: c e',
    ])
    expect(edit({ Curd: 'a b', Batter: 'c' }, 0, 'a', 'b', 'c')).toEqual(['New: a b c'])
  })

  it('keeps a section that is still empty', () => {
    const start = addSection(sections({ '-': 'a' }), 'Curd', new Set())
    expect(shown(editSection(start, start[1].key, 'Filling', new Set()))).toEqual([
      '-: a',
      'Filling: _',
    ])
  })
})

it('keeps the ingredients of a removed section in place', () => {
  const start = sections({ '-': 'a', Curd: 'b c', Batter: 'd' })
  expect(shown(removeSection(start, start[1].key))).toEqual(['-: a b c', 'Batter: d'])
})

it('keeps somewhere to add an ingredient once every row is removed', () => {
  const start = sections({ '-': 'a' })
  expect(shown(removeRow(start, start[0].rows[0].key))).toEqual(['-: '])
})
