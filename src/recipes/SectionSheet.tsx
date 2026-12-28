import { useId, useState, type FormEvent } from 'react'
import type { Unit } from '@shelftotable/core/inventory/types'
import { amountToSave } from '@shelftotable/core/recipes/format'
import { MAX_SECTION_LENGTH } from '@shelftotable/core/recipes/store'
import { ErrorMessage } from '../ui/ErrorMessage'
import { Sheet } from '../ui/Sheet'
import { ingredientText } from './cookLineText'
import { isBlank, type IngredientDraft, type SectionDraft } from './ingredientDrafts'

interface Props {
  sections: SectionDraft[]
  units: Unit[]
  /** The section being edited; leave out to add one. */
  editing?: SectionDraft
  /** `picked` has the keys of the rows that belong in it. */
  onSave: (name: string, picked: ReadonlySet<number>) => void
  onRemove?: () => void
  onClose: () => void
}

/** A form row as one line, such as "150 g sugar, sifted". */
function rowText(row: IngredientDraft, units: Unit[]) {
  const amount = amountToSave(row.amount)
  const text = ingredientText(
    {
      name: row.name.trim() || 'Ingredient without a name',
      // One that can't be read is pointed out when the recipe is saved.
      amount: Number.isNaN(amount) ? null : amount,
      unit: row.unit || null,
      note: null,
    },
    units,
  )
  return row.note.trim() ? `${text}, ${row.note.trim()}` : text
}

/** Names a section of a recipe and picks the ingredients in it. */
export function SectionSheet({ sections, units, editing, onSave, onRemove, onClose }: Props) {
  const [name, setName] = useState(editing?.name ?? '')
  const [picked, setPicked] = useState<ReadonlySet<number>>(
    () => new Set(editing?.rows.map((row) => row.key)),
  )
  const [error, setError] = useState<string | null>(null)
  const hintId = useId()
  const heading = editing ? 'Edit section' : 'New section'
  const rows = sections.flatMap((section) =>
    section.rows.filter((row) => !isBlank(row)).map((row) => ({ row, section })),
  )

  function submit(event: FormEvent) {
    event.preventDefault()
    const wanted = name.trim()
    if (!wanted) return setError('Enter a name for the section.')
    const same = sections.find(
      (s) => s.key !== editing?.key && s.name?.toLowerCase() === wanted.toLowerCase(),
    )
    // An imported recipe can have the same heading twice, which is fine to leave.
    if (same && wanted !== editing?.name)
      return setError(`There is already a section called ${same.name}. Use another name.`)
    onSave(wanted, picked)
  }

  const toggle = (key: number) =>
    setPicked((now) => {
      const next = new Set(now)
      if (!next.delete(key)) next.add(key)
      return next
    })

  return (
    <Sheet label={heading} onClose={onClose} closeOn="buttons" className="form-sheet">
      <form className="item-form section-form" onSubmit={submit} noValidate>
        <h2>{heading}</h2>
        <label>
          Name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Filling, dough, sauce…"
            maxLength={MAX_SECTION_LENGTH}
            required
          />
        </label>
        {rows.length > 0 && (
          <fieldset aria-describedby={hintId}>
            <legend>Ingredients in this section</legend>
            <p className="hint" id={hintId}>
              {editing
                ? 'Tick one from another section to move it here.'
                : 'Tick the ones that belong together.'}
            </p>
            <ul>
              {rows.map(({ row, section }) => (
                <li key={row.key}>
                  <label>
                    <input
                      type="checkbox"
                      checked={picked.has(row.key)}
                      onChange={() => toggle(row.key)}
                    />
                    <span className="section-pick">{rowText(row, units)}</span>{' '}
                    {section.name && section.key !== editing?.key && !picked.has(row.key) && (
                      <span className="section-now">In {section.name}</span>
                    )}
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        )}
        {onRemove && (
          <div className="section-remove">
            <button type="button" className="quiet danger-text" onClick={onRemove}>
              Remove section
            </button>
            <p className="hint">Its ingredients stay in the recipe.</p>
          </div>
        )}
        <div className="actions sheet-footer">
          <ErrorMessage>{error}</ErrorMessage>
          <button type="submit" className="primary">
            {editing ? 'Save section' : 'Add section'}
          </button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Sheet>
  )
}
