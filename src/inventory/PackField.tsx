import type { Ref } from 'react'
import type { Unit } from '@shelftotable/core/inventory/types'

/** The pack field's raw values; an empty amount means the product has no pack. */
export interface PackDraft {
  unit: string
  amount: string
  contentsUnit: string
}

interface Props {
  value: PackDraft
  units: Unit[]
  disabled?: boolean
  /** For a form that moves the focus to the amount itself. */
  amountRef?: Ref<HTMLInputElement>
  onChange: (next: PackDraft) => void
}

/** "Each [box] holds [20] [bags]": what one package of the product holds. */
export function PackField({ value, units, disabled, amountRef, onChange }: Props) {
  // "Each box holds 20 bags": singular for the package, plural for its contents.
  const options = (plural: boolean) =>
    units.map((u) => (
      <option key={u.code} value={u.code}>
        {plural ? u.label : u.labelOne}
      </option>
    ))
  return (
    <fieldset className="pack" disabled={disabled}>
      <legend>Package contents (optional)</legend>
      <div className="row">
        <label>
          Each
          <select value={value.unit} onChange={(e) => onChange({ ...value, unit: e.target.value })}>
            {options(false)}
          </select>
        </label>
        <label>
          holds
          <input
            ref={amountRef}
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={value.amount}
            onChange={(e) => onChange({ ...value, amount: e.target.value })}
          />
        </label>
        <label>
          of
          <select
            value={value.contentsUnit}
            onChange={(e) => onChange({ ...value, contentsUnit: e.target.value })}
          >
            {options(true)}
          </select>
        </label>
      </div>
    </fieldset>
  )
}
