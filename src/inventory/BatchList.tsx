import { useMemo, useState, type FormEvent } from 'react'
import { compareByExpiry, describeExpiry, expiryStatus } from './dates'
import { formatAmount, unitFactor, unitLabel } from './reference'
import { LOCATION_LABELS, LOCATIONS, type Location, type StockedBatch, type Unit } from './types'

type Item = StockedBatch

interface Props {
  items: Item[]
  units: Unit[]
  categoryLabels: Record<string, string>
  onAdd: () => void
  onScan: () => void
  onEdit: (item: Item) => void
  onUseSome: (item: Item, amount: number) => void
  onUseUp: (item: Item) => void
  onDelete: (item: Item) => void
}

interface Group {
  key: string
  name: string
  batches: Item[]
}

/** Batches of the same product are shown together, soonest expiry first. */
function groupItems(items: Item[]): Group[] {
  const groups = new Map<string, Group>()
  for (const item of [...items].sort(compareByExpiry)) {
    const key = item.productId
    const group = groups.get(key) ?? { key, name: item.product.name, batches: [] }
    group.batches.push(item)
    groups.set(key, group)
  }
  return [...groups.values()]
}

function groupTotal(batches: Item[], units: Unit[]) {
  const unit = batches[0].unit
  if (batches.some((b) => b.unit !== unit)) return null
  return formatAmount(
    batches.reduce((sum, b) => sum + b.quantity, 0),
    unit,
    units,
  )
}

export function BatchList({
  items,
  units,
  categoryLabels,
  onAdd,
  onScan,
  onEdit,
  onUseSome,
  onUseUp,
  onDelete,
}: Props) {
  const [query, setQuery] = useState('')
  const [location, setLocation] = useState<Location | 'all'>('all')

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase()
    return groupItems(
      items.filter(
        (item) =>
          (location === 'all' || item.location === location) &&
          (!q || item.product.name.toLowerCase().includes(q)),
      ),
    )
  }, [items, query, location])

  return (
    <section aria-label="Inventory">
      <div className="toolbar">
        <input
          type="search"
          placeholder="Search items"
          aria-label="Search items"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="button" onClick={onScan}>
          Scan
        </button>
        <button type="button" className="primary" onClick={onAdd}>
          Add item
        </button>
      </div>

      <div className="filters" role="group" aria-label="Filter by location">
        {(['all', ...LOCATIONS] as const).map((l) => (
          <button
            key={l}
            type="button"
            aria-pressed={location === l}
            onClick={() => setLocation(l)}
          >
            {l === 'all' ? 'All' : LOCATION_LABELS[l]}
          </button>
        ))}
      </div>

      {groups.length === 0 ? (
        <p className="empty">
          {items.length === 0 ? 'Nothing here yet. Add your first item.' : 'No items match.'}
        </p>
      ) : (
        <ul className="groups">
          {groups.map((group) => {
            const total = group.batches.length > 1 ? groupTotal(group.batches, units) : null
            return (
              <li key={group.key} className="group">
                <h3>
                  {group.name}
                  {group.batches.length > 1 && (
                    <span className="meta">
                      {' '}
                      · {group.batches.length} batches{total ? `, ${total}` : ''}
                    </span>
                  )}
                </h3>
                <ul className="batches">
                  {group.batches.map((item) => (
                    <BatchRow
                      key={item.id}
                      item={item}
                      units={units}
                      categoryLabel={categoryLabels[item.product.category] ?? item.product.category}
                      onEdit={onEdit}
                      onUseSome={onUseSome}
                      onUseUp={onUseUp}
                      onDelete={onDelete}
                    />
                  ))}
                </ul>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

type BatchProps = Pick<Props, 'units' | 'onEdit' | 'onUseSome' | 'onUseUp' | 'onDelete'> & {
  item: Item
  categoryLabel: string
}

function BatchRow({
  item,
  units,
  categoryLabel,
  onEdit,
  onUseSome,
  onUseUp,
  onDelete,
}: BatchProps) {
  const pack = item.product.pack
  // A batch in packs also says how much that is in the contents: "0.98 boxes (49 bags)".
  const inContents =
    pack && item.unit === pack.unit
      ? ` (${formatAmount(item.quantity * pack.amount, pack.contentsUnit, units)})`
      : ''
  const amountText = formatAmount(item.quantity, item.unit, units) + inContents
  // "Used some" can be entered in the batch's unit or the other unit of the product's pack.
  const useUnits = [
    ...new Set([pack?.contentsUnit, pack?.unit, item.unit].filter((u) => u !== undefined)),
  ].filter((u) => unitFactor(u, item.unit, units, pack) !== null)
  const [mode, setMode] = useState<'idle' | 'using' | 'confirmDelete'>('idle')
  const [amount, setAmount] = useState('')
  const [useUnit, setUseUnit] = useState(useUnits[0])
  const [error, setError] = useState<string | null>(null)
  const status = expiryStatus(item.expiryDate)

  function submitUse(event: FormEvent) {
    event.preventDefault()
    const value = Number(amount)
    if (!Number.isFinite(value) || value <= 0) return setError('Enter an amount above 0.')
    // onUseSome takes the amount in the batch's own unit.
    const factor = unitFactor(useUnit, item.unit, units, pack) ?? 1
    setError(null)
    setMode('idle')
    setAmount('')
    onUseSome(item, value * factor)
  }

  return (
    <li className="batch" aria-label={`${item.product.name}, ${amountText}`}>
      <div className="batch-info">
        <span className="qty">{amountText}</span>
        <span className="meta">
          {LOCATION_LABELS[item.location]} · {categoryLabel}
        </span>
        <span className={`expiry expiry-${status}`}>{describeExpiry(item.expiryDate)}</span>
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
          <button type="button" onClick={() => setMode('idle')}>
            Cancel
          </button>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </form>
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
          <button type="button" onClick={() => setMode('using')}>
            Used some
          </button>
          <button type="button" onClick={() => onUseUp(item)}>
            Used it up
          </button>
          <button type="button" onClick={() => onEdit(item)}>
            Edit
          </button>
          <button type="button" onClick={() => setMode('confirmDelete')}>
            Delete
          </button>
        </div>
      )}
    </li>
  )
}
