import { useState, type FormEvent } from 'react'
import type { Unit } from '@shelftotable/core/inventory/types'
import { amountToSave } from '@shelftotable/core/recipes/format'
import type { ShoppingItemChange } from '@shelftotable/core/recipes/types'
import { UnitSelect } from '../ui/UnitSelect'
import type { ShoppingLine } from '@shelftotable/core/shopping/lines'
import { ErrorMessage } from '../ui/ErrorMessage'
import { useOneAtATime } from '../ui/useOneAtATime'

/**
 * Edits a shopping list line: one name and unit, and an amount for each recipe on a merged line
 * (so each recipe keeps its own share). Deleting removes the whole line.
 */
export function LineForm({
  line,
  recipeTitles,
  units,
  saveError,
  onSave,
  onDelete,
  onCancel,
}: {
  line: ShoppingLine
  /** Recipe titles by id, to label each amount on a merged line. */
  recipeTitles: Map<string, string>
  units: Unit[]
  /** Why the last save or delete failed. */
  saveError: string | null
  onSave: (changes: ShoppingItemChange[]) => void | Promise<void>
  onDelete: () => void
  onCancel: () => void
}) {
  const [name, setName] = useState(line.name)
  const [unit, setUnit] = useState(line.unit ?? '')
  // The rows as the sheet opened. Live sync can merge another row into the line meanwhile;
  // that row is left as it is rather than given an amount nobody typed.
  const [items] = useState(line.items)
  const [amounts, setAmounts] = useState(() =>
    items.map((item) => (item.amount === null ? '' : String(item.amount))),
  )
  const [error, setError] = useState<string | null>(null)
  const { busy: saving, run } = useOneAtATime()

  const amountLabel = (index: number) => {
    if (items.length === 1) return 'Amount'
    const recipeId = items[index].recipeId
    return `Amount for ${(recipeId && recipeTitles.get(recipeId)) || 'extra'}`
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return setError('Enter what to buy.')
    const parsed = amounts.map(amountToSave)
    if (parsed.some((amount) => Number.isNaN(amount))) {
      return setError('Enter amounts above 0, or leave them empty.')
    }
    if (unit && parsed.some((amount) => amount === null)) {
      return setError('Enter every amount, or set the unit to no unit.')
    }
    setError(null)
    await run(async () =>
      onSave(
        items.map((item, index) => ({
          id: item.id,
          edit: { name, amount: parsed[index], unit: unit || null },
        })),
      ),
    )
  }

  return (
    <form className="item-form" onSubmit={submit} aria-label="Edit item" noValidate>
      <h2>Edit item</h2>
      <label>
        Item
        <input value={name} onChange={(e) => setName(e.target.value)} required />
      </label>
      {amounts.map((amount, index) => (
        <label key={items[index].id}>
          {amountLabel(index)}
          <input
            inputMode="decimal"
            placeholder="optional"
            value={amount}
            onChange={(e) =>
              setAmounts((all) => all.map((a, i) => (i === index ? e.target.value : a)))
            }
          />
        </label>
      ))}
      <label>
        Unit
        <UnitSelect label="Unit" units={units} value={unit} onChange={setUnit} />
      </label>
      <ErrorMessage>{error ?? saveError}</ErrorMessage>
      <div className="actions sheet-footer">
        <button type="submit" className="primary" disabled={saving}>
          {saving ? 'Saving…' : 'Save changes'}
        </button>
        <button type="button" disabled={saving} onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="quiet danger-text" disabled={saving} onClick={onDelete}>
          Delete
        </button>
      </div>
    </form>
  )
}
