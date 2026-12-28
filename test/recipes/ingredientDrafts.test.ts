import { removeRow, sectionDrafts, type SectionDraft } from '../../src/recipes/ingredientDrafts'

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

it('keeps somewhere to add an ingredient once every row is removed', () => {
  const start = sections({ '-': 'a' })
  expect(shown(removeRow(start, start[0].rows[0].key))).toEqual(['-: '])
})
