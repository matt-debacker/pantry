import { useState, type FormEvent } from 'react'
import { defaultExpiryDate } from './dates'
import { UNIT_GROUPS } from './reference'
import { LOCATION_LABELS, LOCATIONS, type Location, type Product, type Reference } from './types'
import { findProduct, type ScanDetails, type StockForm } from './useInventory'

/** What a scan filled in. Every field can still be changed before saving. */
export interface ScanPrefill extends ScanDetails {
  name: string
  /** Null when the barcode wasn't found, so the form's default applies. */
  category: string | null
  /** Says where the details came from, or that the code wasn't found. */
  note: string
  /** The saved item's name, when the code was already saved. */
  savedName?: string
}

interface Props {
  reference: Reference
  products: Product[]
  /** Each product's most recent unit, by product id, used as the default when adding it. */
  lastUnits?: Record<string, string>
  /** The batch being edited; leave out to add a new one. */
  initial?: StockForm
  /** Details from a barcode scan, for a new batch. */
  scan?: ScanPrefill
  onSubmit: (form: StockForm) => void | Promise<void>
  onCancel: () => void
}

export function BatchForm({
  reference,
  products,
  lastUnits = {},
  initial,
  scan,
  onSubmit,
  onCancel,
}: Props) {
  const fallbackCategory =
    reference.categories.find((c) => c.code === 'other')?.code ?? reference.categories[0].code
  const shelfLife = (code: string) =>
    reference.categories.find((c) => c.code === code)?.shelfLifeDays ?? 30
  const inventoryUnits = reference.units.filter((u) => u.forInventory)

  const startCategory = initial?.category ?? scan?.category ?? fallbackCategory
  const [name, setName] = useState(initial?.name ?? scan?.name ?? '')
  const [quantity, setQuantity] = useState(initial ? String(initial.quantity) : '1')
  const defaultUnit = 'count'
  /** The unit a known product was last stocked in, if it's one the picker offers. */
  const lastUnitFor = (productName: string) => {
    const product = findProduct(products, productName)
    const code = product && lastUnits[product.id]
    return inventoryUnits.some((u) => u.code === code) ? code : undefined
  }
  const scannedUnit = scan && lastUnitFor(scan.savedName ?? scan.name)
  const [unit, setUnit] = useState(initial?.unit ?? scannedUnit ?? defaultUnit)
  // A new batch follows the product's last unit until the user picks one themselves.
  // A unit a scan already settled counts as picked, so fixing the name keeps it.
  const [unitTouched, setUnitTouched] = useState(Boolean(initial || scannedUnit))
  const [location, setLocation] = useState<Location>(initial?.location ?? 'pantry')
  const [category, setCategory] = useState(startCategory)
  const [expiryDate, setExpiryDate] = useState(
    initial ? (initial.expiryDate ?? '') : defaultExpiryDate(shelfLife(startCategory)),
  )
  // New batches follow the category's shelf life until the user picks a date themselves.
  const [dateTouched, setDateTouched] = useState(Boolean(initial))
  const [error, setError] = useState<string | null>(null)

  const known = findProduct(products, name)
  const shared = known !== undefined && known.householdId === null

  function applyCategory(next: string) {
    setCategory(next)
    if (!dateTouched) setExpiryDate(defaultExpiryDate(shelfLife(next)))
  }

  function changeName(next: string) {
    setName(next)
    const match = findProduct(products, next)
    if (match) applyCategory(match.category)
    // Untouched, the unit follows the name: the product's last unit, or the default again.
    if (!unitTouched) setUnit(lastUnitFor(next) ?? defaultUnit)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const amount = Number(quantity)
    if (!name.trim()) return setError('Enter a name.')
    if (!Number.isFinite(amount) || amount <= 0) return setError('Enter a quantity above 0.')
    setError(null)
    await onSubmit({
      name: name.trim(),
      category,
      quantity: amount,
      unit,
      location,
      expiryDate: expiryDate || null,
      ...(scan && {
        scan: {
          barcode: scan.barcode,
          brand: scan.brand,
          packageSize: scan.packageSize,
          packageUnit: scan.packageUnit,
        },
      }),
    })
  }

  const heading = initial ? `Edit ${initial.name}` : 'Add item'
  const categoryLabel = reference.categories.find((c) => c.code === category)?.label ?? category

  return (
    <form className="item-form" onSubmit={submit} aria-label={heading} noValidate>
      <h2>{heading}</h2>
      {scan && <p className="hint">{scan.note}</p>}

      <label>
        Name
        <input
          value={name}
          onChange={(e) => changeName(e.target.value)}
          list="known-products"
          autoFocus
          required
        />
      </label>
      <datalist id="known-products">
        {products.map((p) => (
          <option key={p.id} value={p.name} />
        ))}
      </datalist>
      {scan?.savedName && name.trim() && !findProduct(products, name) && (
        <p className="hint">
          Saving renames “{scan.savedName}” to “{name.trim()}” everywhere.
        </p>
      )}
      {scan && (scan.brand || scan.packageSize) && (
        <p className="hint">
          {[
            scan.brand,
            scan.packageSize && `each package is ${scan.packageSize} ${scan.packageUnit}`,
          ]
            .filter(Boolean)
            .join(', ')}
        </p>
      )}
      {known && (
        <p className="hint">{shared ? 'Shared product' : 'Adds a batch to an existing product'}</p>
      )}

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
          <select
            value={unit}
            onChange={(e) => {
              setUnitTouched(true)
              setUnit(e.target.value)
            }}
          >
            {UNIT_GROUPS.map((g) => (
              <optgroup key={g.dimension} label={g.label}>
                {inventoryUnits
                  .filter((u) => u.dimension === g.dimension)
                  .map((u) => (
                    <option key={u.code} value={u.code}>
                      {u.label}
                    </option>
                  ))}
              </optgroup>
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
          <select
            value={category}
            onChange={(e) => applyCategory(e.target.value)}
            disabled={shared}
          >
            {reference.categories.map((c) => (
              <option key={c.code} value={c.code}>
                {c.label}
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
      {!initial && !dateTouched && (
        <p className="hint">
          Suggested from the usual shelf life for {categoryLabel.toLowerCase()}.
        </p>
      )}

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      <div className="actions">
        <button type="submit" className="primary">
          {initial ? 'Save changes' : 'Add item'}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
