import { useState, type FormEvent } from 'react'
import { guessCategoryFromName } from '@shelftotable/core/inventory/guessCategory'
import { unitLabel } from '@shelftotable/core/inventory/reference'
import {
  LOCATION_LABELS,
  LOCATIONS,
  type Location,
  type Reference,
} from '@shelftotable/core/inventory/types'
import { usualLocation } from '@shelftotable/core/inventory/usualLocation'
import type { ShoppingLine } from '@shelftotable/core/shopping/lines'
import { DEFAULT_UNIT, lastUnitFor, listAmount, suggestedExpiry } from '../inventory/suggestions'
import { findProduct, type useInventory } from '../inventory/useInventory'
import { ErrorMessage } from '../ui/ErrorMessage'
import { Sheet } from '../ui/Sheet'
import { useOneAtATime } from '../ui/useOneAtATime'

type Inventory = ReturnType<typeof useInventory>

/** What the person changed on a row. Anything left out keeps following the suggestions. */
interface Changes {
  skipped?: boolean
  quantity?: string
  category?: string
  location?: Location
  expiryDate?: string
}

/** A line's fields, suggested by the same rules as the add form. */
function rowFor(
  line: ShoppingLine,
  changes: Changes,
  { products, lastUnits }: Inventory,
  { units, categories }: Reference,
) {
  const known = findProduct(products, line.name)
  const amount = listAmount(
    { quantity: line.amount, unit: line.unit },
    lastUnitFor(line.name, products, lastUnits, units),
    units,
  )
  const settled = known?.category ?? guessCategoryFromName(line.name, categories)
  const category = settled ?? changes.category ?? ''
  return {
    line,
    skipped: changes.skipped ?? false,
    quantity: changes.quantity ?? String(amount.quantity),
    unit: amount.unit ?? DEFAULT_UNIT,
    /** Nothing settles the category, so the person has to choose: a wrong one hides spoiled food. */
    asksCategory: settled === null,
    category,
    location: changes.location ?? known?.lastLocation ?? usualLocation(category),
    expiryDate: changes.expiryDate ?? suggestedExpiry(category, categories),
  }
}

type Row = ReturnType<typeof rowFor>

const goodQuantity = (row: Row) => Number.isFinite(Number(row.quantity)) && Number(row.quantity) > 0

const fieldId = (row: Row, field: 'name' | 'skipped' | 'category' | 'quantity') =>
  `put-away-${row.line.key}-${field}`

const countText = (count: number) => (count === 1 ? '1 item' : `${count} items`)

/**
 * Adds several bought lines to the pantry at once, after a look over their suggested amounts,
 * places and dates. Unticked lines stay on the list. `onAdded` gets the lines that were saved, and
 * whether that was all of the ticked ones; the rest stay here to try again.
 */
export function PutAwaySheet({
  lines,
  inventory,
  onAdded,
  onClose,
}: {
  lines: ShoppingLine[]
  inventory: Inventory
  onAdded: (added: ShoppingLine[], all: boolean) => Promise<unknown>
  onClose: () => void
}) {
  const [changes, setChanges] = useState<Record<string, Changes>>({})
  /** Set by a try at saving, after which rows say what they still need. */
  const [checked, setChecked] = useState(false)
  /** How many the last try saved, when others failed. */
  const [savedCount, setSavedCount] = useState(0)
  const { busy: saving, run } = useOneAtATime()

  const { reference } = inventory
  if (!reference) return null
  const rows = lines.map((line) => rowFor(line, changes[line.key] ?? {}, inventory, reference))
  const ticked = rows.filter((row) => !row.skipped)
  const change = (row: Row, next: Changes) =>
    setChanges((now) => ({ ...now, [row.line.key]: { ...now[row.line.key], ...next } }))

  async function submit(event: FormEvent) {
    event.preventDefault()
    setChecked(true)
    const wrong = ticked.find((row) => !row.category || !goodQuantity(row))
    if (wrong) {
      document.getElementById(fieldId(wrong, wrong.category ? 'quantity' : 'category'))?.focus()
      return
    }
    await run(async () => {
      const saved = await inventory.addManyStock(
        ticked.map((row) => ({
          name: row.line.name.trim(),
          category: row.category,
          quantity: Number(row.quantity),
          unit: row.unit,
          location: row.location,
          expiryDate: row.expiryDate || null,
        })),
      )
      const added = ticked.filter((_, i) => saved[i]).map((row) => row.line)
      setSavedCount(added.length)
      if (added.length > 0) await onAdded(added, added.length === ticked.length)
    })
  }

  return (
    <Sheet label="Add to pantry" onClose={onClose} closeOn="buttons" className="form-sheet">
      <form className="put-away" aria-label="Add to pantry" onSubmit={submit} noValidate>
        <h2>Add to pantry</h2>
        <p className="hint">
          Locations and dates are suggestions. Untick anything you don’t want to add.
        </p>
        <fieldset disabled={saving}>
          <ul>
            {rows.map((row) => (
              <li key={row.line.key}>
                <label className="put-away-item">
                  <input
                    type="checkbox"
                    checked={!row.skipped}
                    // Its name stays the item's alone; that it stays on the list is a description.
                    aria-labelledby={fieldId(row, 'name')}
                    aria-describedby={row.skipped ? fieldId(row, 'skipped') : undefined}
                    onChange={(e) => change(row, { skipped: !e.target.checked })}
                  />
                  <span id={fieldId(row, 'name')} className="put-away-name">
                    {row.line.name}
                  </span>
                  {row.skipped && (
                    <span id={fieldId(row, 'skipped')} className="meta">
                      Stays on the list
                    </span>
                  )}
                </label>
                {!row.skipped && (
                  <PutAwayFields
                    row={row}
                    reference={reference}
                    checked={checked}
                    onChange={(next) => change(row, next)}
                  />
                )}
              </li>
            ))}
          </ul>
        </fieldset>
        <div className="sheet-footer">
          <ErrorMessage>
            {!saving &&
              inventory.error &&
              (savedCount > 0
                ? `Added ${countText(savedCount)}, but not the rest. ${inventory.error}`
                : inventory.error)}
          </ErrorMessage>
          <div className="put-away-actions">
            <button type="submit" className="primary" disabled={saving || ticked.length === 0}>
              {saving ? 'Adding…' : `Add ${countText(ticked.length)}`}
            </button>
            {/* Leaving can't stop a save under way, so the same items could be added again. */}
            <button type="button" disabled={saving} onClick={onClose}>
              Cancel
            </button>
          </div>
        </div>
      </form>
    </Sheet>
  )
}

/** A ticked row's fields, named after its item for screen readers. */
function PutAwayFields({
  row,
  reference,
  checked,
  onChange,
}: {
  row: Row
  reference: Reference
  checked: boolean
  onChange: (next: Changes) => void
}) {
  const categoryMissing = checked && !row.category
  const quantityWrong = checked && !goodQuantity(row)
  const categoryId = fieldId(row, 'category')
  const quantityId = fieldId(row, 'quantity')
  return (
    <div role="group" aria-label={row.line.name} className="put-away-fields">
      {row.asksCategory && (
        <>
          <label>
            Category
            <select
              id={categoryId}
              value={row.category}
              onChange={(e) => onChange({ category: e.target.value })}
              aria-invalid={categoryMissing}
              aria-describedby={categoryMissing ? `${categoryId}-error` : undefined}
              required
            >
              {!row.category && (
                <option value="" disabled>
                  Choose one to get a date
                </option>
              )}
              {reference.categories.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          {categoryMissing && (
            <p role="alert" id={`${categoryId}-error`} className="field-error">
              Choose a category.
            </p>
          )}
        </>
      )}
      <div className="put-away-row">
        <label>
          {row.unit === DEFAULT_UNIT ? 'Quantity' : `Qty (${unitLabel(row.unit, reference.units)})`}
          <input
            id={quantityId}
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={row.quantity}
            onChange={(e) => onChange({ quantity: e.target.value })}
            aria-invalid={quantityWrong}
            aria-describedby={quantityWrong ? `${quantityId}-error` : undefined}
            required
          />
        </label>
        <label>
          Location
          <select
            value={row.location}
            onChange={(e) => onChange({ location: e.target.value as Location })}
          >
            {LOCATIONS.map((l) => (
              <option key={l} value={l}>
                {LOCATION_LABELS[l]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Expiry date
          <input
            type="date"
            value={row.expiryDate}
            onChange={(e) => onChange({ expiryDate: e.target.value })}
          />
        </label>
      </div>
      {quantityWrong && (
        <p role="alert" id={`${quantityId}-error`} className="field-error">
          Enter a quantity above 0.
        </p>
      )}
    </div>
  )
}
