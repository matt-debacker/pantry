import { useState, type FormEvent } from 'react'
import { defaultExpiryDate } from './dates'
import {
  CATEGORIES,
  CATEGORY_KEYS,
  LOCATION_LABELS,
  LOCATIONS,
  UNITS,
  type Category,
  type Item,
  type ItemInput,
  type Location,
  type Unit,
} from './types'

interface Props {
  /** The item being edited; leave out to add a new one. */
  item?: Item
  onSubmit: (input: ItemInput) => void | Promise<void>
  onCancel: () => void
}

export function ItemForm({ item, onSubmit, onCancel }: Props) {
  const [name, setName] = useState(item?.name ?? '')
  const [quantity, setQuantity] = useState(item ? String(item.quantity) : '1')
  const [unit, setUnit] = useState<Unit>(item?.unit ?? 'count')
  const [location, setLocation] = useState<Location>(item?.location ?? 'pantry')
  const [category, setCategory] = useState<Category>(item?.category ?? 'other')
  const [expiryDate, setExpiryDate] = useState(
    item ? (item.expiryDate ?? '') : defaultExpiryDate('other'),
  )
  // New items follow the category's shelf life until the user picks a date themselves.
  const [dateTouched, setDateTouched] = useState(Boolean(item))
  const [error, setError] = useState<string | null>(null)

  function changeCategory(next: Category) {
    setCategory(next)
    if (!dateTouched) setExpiryDate(defaultExpiryDate(next))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const amount = Number(quantity)
    if (!name.trim()) return setError('Enter a name.')
    if (!Number.isFinite(amount) || amount <= 0) return setError('Enter a quantity above 0.')
    setError(null)
    await onSubmit({
      name: name.trim(),
      quantity: amount,
      unit,
      location,
      category,
      expiryDate: expiryDate || null,
    })
  }

  const heading = item ? `Edit ${item.name}` : 'Add item'

  return (
    <form className="item-form" onSubmit={submit} aria-label={heading} noValidate>
      <h2>{heading}</h2>

      <label>
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} autoFocus required />
      </label>

      <div className="row">
        <label>
          Quantity
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            required
          />
        </label>
        <label>
          Unit
          <select value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="row">
        <label>
          Location
          <select value={location} onChange={(e) => setLocation(e.target.value as Location)}>
            {LOCATIONS.map((l) => (
              <option key={l} value={l}>
                {LOCATION_LABELS[l]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Category
          <select value={category} onChange={(e) => changeCategory(e.target.value as Category)}>
            {CATEGORY_KEYS.map((c) => (
              <option key={c} value={c}>
                {CATEGORIES[c].label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label>
        Expiry date
        <input
          type="date"
          value={expiryDate}
          onChange={(e) => {
            setDateTouched(true)
            setExpiryDate(e.target.value)
          }}
        />
      </label>
      {!item && !dateTouched && (
        <p className="hint">
          Suggested from the usual shelf life for {CATEGORIES[category].label.toLowerCase()}.
        </p>
      )}

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      <div className="actions">
        <button type="submit" className="primary">
          {item ? 'Save changes' : 'Add item'}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
