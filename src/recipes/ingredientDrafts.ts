import { bySection } from '@shelftotable/core/recipes/sections'
import type { Ingredient } from '@shelftotable/core/recipes/types'

/** One ingredient row of the recipe form, as typed. */
export interface IngredientDraft {
  key: number
  amount: string
  unit: string
  name: string
  note: string
}

/** Rows shown together in the form: a named section, or rows in no section (name null). */
export interface SectionDraft {
  key: number
  name: string | null
  rows: IngredientDraft[]
}

let nextKey = 0

export const draft = (i?: Ingredient): IngredientDraft => ({
  key: nextKey++,
  amount: i?.amount === null || i?.amount === undefined ? '' : String(i.amount),
  unit: i?.unit ?? '',
  name: i?.name ?? '',
  note: i?.note ?? '',
})

const sectionDraft = (name: string | null, rows: IngredientDraft[]): SectionDraft => ({
  key: nextKey++,
  name,
  rows,
})

/** An untouched row, which isn't saved. */
export const isBlank = (row: IngredientDraft) =>
  !row.name.trim() && !row.amount.trim() && !row.unit && !row.note.trim()

/** The form's rows for a recipe's ingredients; two empty ones when it has none. */
export function sectionDrafts(ingredients: Ingredient[] = []): SectionDraft[] {
  if (ingredients.length === 0) return [sectionDraft(null, [draft(), draft()])]
  return bySection(ingredients, (i) => i.section).map(({ section, items }) =>
    sectionDraft(section, items.map(draft)),
  )
}

/** Puts rows in no section that ended up side by side together, and leaves at least one group. */
function tidy(sections: SectionDraft[]): SectionDraft[] {
  const tidied: SectionDraft[] = []
  for (const section of sections) {
    const last = tidied[tidied.length - 1]
    if (section.name !== null) tidied.push(section)
    else if (last?.name === null)
      tidied[tidied.length - 1] = { ...last, rows: [...last.rows, ...section.rows] }
    else if (section.rows.length > 0) tidied.push(section)
  }
  return tidied.length > 0 ? tidied : [sectionDraft(null, [])]
}

/** Takes the picked rows out, along with any section that has nothing left once they are gone. */
const withoutPicked = (sections: SectionDraft[], picked: ReadonlySet<number>) =>
  sections.flatMap((section) => {
    const rows = section.rows.filter((row) => !picked.has(row.key))
    if (rows.length === section.rows.length) return [section]
    return rows.every(isBlank) ? [] : [{ ...section, rows }]
  })

const pickedRows = (sections: SectionDraft[], picked: ReadonlySet<number>) =>
  sections.flatMap((section) => section.rows.filter((row) => picked.has(row.key)))

/**
 * Adds a section with the picked rows. It goes where the first of them was or, when that is inside
 * another section, right after that one. With none picked it goes last, with an empty row.
 */
export function addSection(
  sections: SectionDraft[],
  name: string,
  picked: ReadonlySet<number>,
): SectionDraft[] {
  // The empty rows a new recipe starts with would otherwise stay above its first section.
  const filled = sections.map((s) =>
    s.name === null ? { ...s, rows: s.rows.filter((row) => !isBlank(row)) } : s,
  )
  const rows = pickedRows(filled, picked)
  const added = sectionDraft(name, rows.length > 0 ? rows : [draft()])
  if (rows.length === 0) return tidy([...filled, added])

  const at = filled.findIndex((s) => s.rows.includes(rows[0]))
  const home = filled[at]
  const split = home.name === null ? home.rows.indexOf(rows[0]) : home.rows.length
  return tidy([
    ...withoutPicked(filled.slice(0, at), picked),
    ...withoutPicked([{ ...home, rows: home.rows.slice(0, split) }], picked),
    added,
    ...withoutPicked([sectionDraft(null, home.rows.slice(split))], picked),
    ...withoutPicked(filled.slice(at + 1), picked),
  ])
}

/**
 * Renames a section and sets which rows are in it. Rows picked from elsewhere move to its end, and
 * its own rows that aren't picked land just below it, in no section.
 */
export function editSection(
  sections: SectionDraft[],
  key: number,
  name: string,
  picked: ReadonlySet<number>,
): SectionDraft[] {
  return tidy(
    sections.flatMap((section) => {
      if (section.key !== key) return withoutPicked([section], picked)
      // An empty row can't be picked, so it stays.
      const stays = (row: IngredientDraft) => picked.has(row.key) || isBlank(row)
      const others = sections.filter((s) => s.key !== key)
      return [
        { ...section, name, rows: [...section.rows.filter(stays), ...pickedRows(others, picked)] },
        sectionDraft(
          null,
          section.rows.filter((row) => !stays(row)),
        ),
      ]
    }),
  )
}

/** Takes away a section's heading. Its rows stay where they are. */
export const removeSection = (sections: SectionDraft[], key: number) =>
  tidy(sections.map((s) => (s.key === key ? { ...s, name: null } : s)))

export const addRow = (sections: SectionDraft[], key: number) =>
  sections.map((s) => (s.key === key ? { ...s, rows: [...s.rows, draft()] } : s))

export const changeRow = (sections: SectionDraft[], key: number, patch: Partial<IngredientDraft>) =>
  sections.map((s) => ({
    ...s,
    rows: s.rows.map((row) => (row.key === key ? { ...row, ...patch } : row)),
  }))

export const removeRow = (sections: SectionDraft[], key: number) =>
  tidy(sections.map((s) => ({ ...s, rows: s.rows.filter((row) => row.key !== key) })))
