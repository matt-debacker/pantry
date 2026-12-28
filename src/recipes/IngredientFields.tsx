import { Fragment } from 'react'
import type { Unit } from '@shelftotable/core/inventory/types'
import { GrowingInput } from '../ui/GrowingInput'
import { UnitSelect } from '../ui/UnitSelect'
import {
  addRow,
  changeRow,
  removeRow,
  type IngredientDraft,
  type SectionDraft,
} from './ingredientDrafts'

interface Props {
  sections: SectionDraft[]
  units: Unit[]
  onChange: (change: (sections: SectionDraft[]) => SectionDraft[]) => void
  onAddSection: () => void
  onEditSection: (key: number) => void
}

/** The recipe form's ingredients, under their sections once it has any. */
export function IngredientFields({
  sections,
  units,
  onChange,
  onAddSection,
  onEditSection,
}: Props) {
  const sectioned = sections.some((section) => section.name !== null)
  // Numbered through the whole list, as the form's messages count them.
  const numbers = new Map(
    sections.flatMap((section) => section.rows).map((row, index) => [row.key, index + 1]),
  )
  const addIngredient = (key: number) => (
    <button type="button" onClick={() => onChange((now) => addRow(now, key))}>
      Add ingredient
    </button>
  )

  return (
    <fieldset className="ingredients">
      <legend>Ingredients</legend>
      {sections.map((section) => {
        const rows = section.rows.map((row) => (
          <IngredientRow
            key={row.key}
            row={row}
            number={numbers.get(row.key) ?? 0}
            units={units}
            onChange={(patch) => onChange((now) => changeRow(now, row.key, patch))}
            onRemove={() => onChange((now) => removeRow(now, row.key))}
          />
        ))
        if (!sectioned) return <Fragment key={section.key}>{rows}</Fragment>
        return (
          <div
            key={section.key}
            className="ingredient-group"
            role="group"
            aria-label={section.name ?? 'Not in a section'}
          >
            {section.name === null ? (
              <p className="group-head hint">Not in a section</p>
            ) : (
              <div className="group-head">
                <h3>{section.name}</h3>
                <button
                  type="button"
                  className="quiet"
                  aria-label={`Edit section ${section.name}`}
                  onClick={() => onEditSection(section.key)}
                >
                  Edit
                </button>
              </div>
            )}
            {rows}
            {addIngredient(section.key)}
          </div>
        )
      })}
      <div className={sectioned ? 'ingredient-actions sectioned' : 'ingredient-actions'}>
        {!sectioned && addIngredient(sections[0].key)}
        <button key="section" type="button" onClick={onAddSection}>
          Add section
        </button>
      </div>
    </fieldset>
  )
}

function IngredientRow({
  row,
  number,
  units,
  onChange,
  onRemove,
}: {
  row: IngredientDraft
  number: number
  units: Unit[]
  onChange: (patch: Partial<IngredientDraft>) => void
  onRemove: () => void
}) {
  return (
    <div className="ingredient-row">
      <GrowingInput
        className="ingredient-name"
        label={`Ingredient ${number}`}
        placeholder="flour"
        value={row.name}
        onChange={(name) => onChange({ name })}
      />
      <input
        aria-label={`Amount ${number}`}
        inputMode="decimal"
        placeholder="2"
        value={row.amount}
        onChange={(e) => onChange({ amount: e.target.value })}
      />
      <UnitSelect
        label={`Unit ${number}`}
        units={units}
        value={row.unit}
        onChange={(unit) => onChange({ unit })}
      />
      <GrowingInput
        className="ingredient-note"
        label={`Note ${number}`}
        placeholder="note (optional)"
        value={row.note}
        onChange={(note) => onChange({ note })}
      />
      <button
        type="button"
        className="ingredient-remove"
        aria-label={`Remove ingredient ${number}`}
        onClick={onRemove}
      >
        ✕
      </button>
    </div>
  )
}
