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

export const addRow = (sections: SectionDraft[], key: number) =>
  sections.map((s) => (s.key === key ? { ...s, rows: [...s.rows, draft()] } : s))

export const changeRow = (sections: SectionDraft[], key: number, patch: Partial<IngredientDraft>) =>
  sections.map((s) => ({
    ...s,
    rows: s.rows.map((row) => (row.key === key ? { ...row, ...patch } : row)),
  }))

export const removeRow = (sections: SectionDraft[], key: number) =>
  tidy(sections.map((s) => ({ ...s, rows: s.rows.filter((row) => row.key !== key) })))
