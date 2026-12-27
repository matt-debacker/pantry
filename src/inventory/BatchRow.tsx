import { useState, type FormEvent } from 'react'
import { describeExpiry, expiryStatus } from '@shelftotable/core/inventory/dates'
import { describeAmount } from './pantryView'
import { availableToUse } from '@shelftotable/core/inventory/consume'
import { formatAmount, unitFactor, unitLabel } from '@shelftotable/core/inventory/reference'
import { LOCATION_LABELS, type StockedBatch, type Unit } from '@shelftotable/core/inventory/types'
import { roundTo3Decimals } from '@shelftotable/core/lib/round'
import { ErrorMessage } from '../ui/ErrorMessage'

type Item = StockedBatch

export interface BatchRowProps {
  item: Item
  /** Everything in stock, to know how much of this product there is in total. */
  stock: Item[]
  units: Unit[]
  categoryLabel: string
  onEdit: (item: Item) => void
  onUseSome: (item: Item, amount: number) => void
  onUseUp: (item: Item) => void
  onDelete: (item: Item) => void
}

export function BatchRow({
  item,
  stock,
  units,
  categoryLabel,
  onEdit,
  onUseSome,
  onUseUp,
  onDelete,
}: BatchRowProps) {
  const pack = item.product.pack
  // A batch in packs also says how much that is in the contents: "0.98 boxes (49 bags)".
  const amountText = describeAmount(item.quantity, item.unit, pack, units)
  // "Used some" can be entered in the batch's unit or the other unit of the product's pack.
  const useUnits = [
    ...new Set([pack?.contentsUnit, pack?.unit, item.unit].filter((u) => u !== undefined)),
  ].filter((u) => unitFactor(u, item.unit, units, pack) !== null)
  const [mode, setMode] = useState<'idle' | 'using' | 'confirmUseAll' | 'confirmDelete'>('idle')
  const [amount, setAmount] = useState('')
  const [useUnit, setUseUnit] = useState(useUnits[0])
  const [error, setError] = useState<string | null>(null)
  // onUseSome takes the amount in the batch's own unit.
  const toBatchUnit = unitFactor(useUnit, item.unit, units, pack) ?? 1
  const available = availableToUse(item, stock, units)
  const availableInUseUnit = available.amount / toBatchUnit
  const status = expiryStatus(item.expiryDate)

  function submitUse(event: FormEvent) {
    event.preventDefault()
    const value = Number(amount)
    if (!Number.isFinite(value) || value <= 0) return setError('Enter an amount above 0.')
    setError(null)
    // Stock is stored and shown to 3 decimals, so only a difference that shows in both the unit
    // entered and the batch's unit counts: entering exactly the amount shown is never too much.
    if (
      roundTo3Decimals(value) > roundTo3Decimals(availableInUseUnit) &&
      roundTo3Decimals(value * toBatchUnit) > roundTo3Decimals(available.amount)
    ) {
      return setMode('confirmUseAll')
    }
    submit(value * toBatchUnit)
  }

  function submit(quantity: number) {
    closeUse()
    setAmount('')
    onUseSome(item, quantity)
  }

  function closeUse() {
    setMode('idle')
    setError(null)
  }

  return (
    <li className="batch" aria-label={`${item.product.name}, ${amountText}`}>
      <div className="batch-info">
        <span className="qty">{amountText}</span>
        <span className="meta">
          {LOCATION_LABELS[item.location]} · {categoryLabel}
        </span>
        <span className={status === 'ok' || status === 'none' ? 'meta' : `badge expiry-${status}`}>
          {describeExpiry(item.expiryDate)}
        </span>
      </div>

      {mode === 'using' && (
        <form className="inline-form" onSubmit={submitUse} noValidate>
          <label>
            {useUnits.length > 1 ? 'Amount used' : `Amount used (${unitLabel(item.unit, units)})`}
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              autoFocus
            />
          </label>
          {useUnits.length > 1 && (
            <label>
              Unit used
              <select value={useUnit} onChange={(e) => setUseUnit(e.target.value)}>
                {useUnits.map((code) => (
                  <option key={code} value={code}>
                    {unitLabel(code, units)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="submit" className="primary">
            Save
          </button>
          <button type="button" onClick={closeUse}>
            Cancel
          </button>
          <ErrorMessage>{error}</ErrorMessage>
        </form>
      )}

      {mode === 'confirmUseAll' && (
        <div className="inline-form" role="group" aria-label="Confirm using it all">
          <span role="alert" className="question">
            You only have {formatAmount(availableInUseUnit, useUnit, units)}
            {available.skipped && ', not counting batches in other units'}. Use it all?
          </span>
          <button type="button" className="primary" onClick={() => submit(available.amount)}>
            Yes
          </button>
          <button type="button" onClick={() => setMode('using')}>
            Change amount
          </button>
        </div>
      )}

      {mode === 'confirmDelete' && (
        <div className="inline-form" role="group" aria-label="Confirm delete">
          <span>Delete this batch?</span>
          <button type="button" className="danger" onClick={() => onDelete(item)}>
            Yes, delete
          </button>
          <button type="button" onClick={() => setMode('idle')}>
            Keep
          </button>
        </div>
      )}

      {mode === 'idle' && (
        <div className="batch-actions">
          <button type="button" className="quiet" onClick={() => setMode('using')}>
            Used some
          </button>
          <button type="button" className="quiet" onClick={() => onUseUp(item)}>
            Used it up
          </button>
          <button type="button" className="quiet" onClick={() => onEdit(item)}>
            Edit
          </button>
          <button
            type="button"
            className="quiet danger-text"
            onClick={() => setMode('confirmDelete')}
          >
            Delete
          </button>
        </div>
      )}
    </li>
  )
}
