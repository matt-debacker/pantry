import { UNIT_GROUPS } from '@shelftotable/core/inventory/reference'
import type { Unit } from '@shelftotable/core/inventory/types'

/** A unit picker grouped by kind (weight, volume, count), with "no unit" first. */
export function UnitSelect({
  label,
  units,
  value,
  onChange,
}: {
  label: string
  units: Unit[]
  /** A unit code, or '' for no unit. */
  value: string
  onChange: (code: string) => void
}) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">no unit</option>
      {UNIT_GROUPS.map((group) => (
        <optgroup key={group.dimension} label={group.label}>
          {units
            .filter((u) => u.dimension === group.dimension)
            .map((u) => (
              <option key={u.code} value={u.code}>
                {u.label}
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  )
}
