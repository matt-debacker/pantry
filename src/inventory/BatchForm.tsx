import { useState, type FormEvent, type ReactNode } from 'react'
import { defaultExpiryDate } from '@shelftotable/core/inventory/dates'
import { PackField, type PackDraft } from './PackField'
import { LOCATION_ICONS } from './locationIcons'
import { Icon } from '../ui/icons'
import { UNIT_GROUPS, unitFactor, usEquivalent } from '@shelftotable/core/inventory/reference'
import {
  LOCATION_LABELS,
  LOCATIONS,
  type Location,
  type PackContents,
  type Product,
  type Reference,
} from '@shelftotable/core/inventory/types'
import { findProduct, type ScanDetails, type StockForm } from './useInventory'

/** What a scan filled in. Every field can still be changed before saving. */
export interface ScanPrefill extends ScanDetails {
  name: string
  /** Null when the barcode wasn't found, so the form's default applies. */
  category: string | null
  /** Says where the details came from, or that the code wasn't found. */
  note: string
  /** What one package holds, read from the label or the saved item; prefills the pack field. */
  pack: PackContents | null
  /** The saved item's name, when the code was already saved. */
  savedName?: string
}

export interface ListPrefill {
  name: string
  quantity: number | null
  /** A unit code; null with a quantity means a plain count. */
  unit: string | null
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
  /** A bought shopping list line, for a new batch: its name, and amount when it has one. */
  fromList?: ListPrefill
  /** Shown under the heading, such as a button to scan instead. */
  action?: ReactNode
  onSubmit: (form: StockForm) => void | Promise<void>
  onCancel: () => void
}

export function BatchForm({
  reference,
  products,
  lastUnits = {},
  initial,
  scan,
  fromList,
  action,
  onSubmit,
  onCancel,
}: Props) {
  const fallbackCategory =
    reference.categories.find((c) => c.code === 'other')?.code ?? reference.categories[0].code
  const shelfLife = (code: string) =>
    reference.categories.find((c) => c.code === code)?.shelfLifeDays ?? 30
  const inventoryUnits = reference.units.filter((u) => u.forInventory)

  // A scan's name wins over the list's; a barcode nobody knows yet keeps the list's name.
  const startName = initial?.name ?? (scan?.name || fromList?.name || '')
  const startCategory =
    initial?.category ??
    scan?.category ??
    findProduct(products, startName)?.category ??
    fallbackCategory
  const [name, setName] = useState(startName)
  const defaultUnit = 'count'
  /** The code, if it's a unit the picker offers. */
  const offered = (code: string | undefined) =>
    inventoryUnits.some((u) => u.code === code) ? code : undefined
  /** The unit a known product was last stocked in, if it's one the picker offers. */
  const lastUnitFor = (productName: string) => {
    const product = findProduct(products, productName)
    return offered(product && lastUnits[product.id])
  }
  const scannedUnit = scan && lastUnitFor(scan.savedName ?? scan.name)
  // A list amount comes in its own unit (no unit is a count); without one, the product's last unit.
  const listUnit =
    fromList &&
    (fromList.quantity === null
      ? lastUnitFor(fromList.name)
      : offered(fromList.unit ?? defaultUnit))
  // A list amount keeps its own unit even after a scan, so "2 L" can't become "2 g".
  const listAmountUnit = fromList?.quantity != null ? listUnit : undefined
  // The list's amount only makes sense in its own unit. A unit the pantry doesn't use
  // (2 tbsp) leaves the quantity at 1 in the product's usual unit instead.
  const [quantity, setQuantity] = useState(
    initial ? String(initial.quantity) : String((listAmountUnit && fromList?.quantity) || 1),
  )
  const [unit, setUnit] = useState(
    initial?.unit ??
      listAmountUnit ??
      scannedUnit ??
      offered(scan?.pack?.unit) ??
      listUnit ??
      defaultUnit,
  )
  // A new batch follows the product's last unit until the user picks one themselves.
  // A unit a scan or the list already settled counts as picked, so fixing the name keeps it.
  const [unitTouched, setUnitTouched] = useState(Boolean(initial || scannedUnit || listUnit))
  const [location, setLocation] = useState<Location>(initial?.location ?? 'pantry')
  const [category, setCategory] = useState(startCategory)
  const [expiryDate, setExpiryDate] = useState(
    initial ? (initial.expiryDate ?? '') : defaultExpiryDate(shelfLife(startCategory)),
  )
  // New batches follow the category's shelf life until the user picks a date themselves.
  const [dateTouched, setDateTouched] = useState(Boolean(initial))
  const [error, setError] = useState<string | null>(null)

  const draftOf = (pack: PackContents | null | undefined): PackDraft =>
    pack
      ? { unit: pack.unit, amount: String(pack.amount), contentsUnit: pack.contentsUnit }
      : { unit: 'boxes', amount: '', contentsUnit: 'bags' }
  const startProduct = findProduct(products, initial?.name ?? scan?.savedName ?? scan?.name ?? '')
  const [pack, setPack] = useState(draftOf(startProduct?.pack ?? scan?.pack))
  // Like the unit, the pack follows the name until the user changes it.
  const [packTouched, setPackTouched] = useState(Boolean(initial || startProduct?.pack))

  const known = findProduct(products, name)
  const shared = known !== undefined && known.householdId === null

  function applyCategory(next: string) {
    setCategory(next)
    if (!dateTouched) setExpiryDate(defaultExpiryDate(shelfLife(next)))
  }

  /** The unit a name suggests without a typed pack: its last unit, its pack unit, or the default. */
  const unitForName = (productName: string) =>
    lastUnitFor(productName) ??
    offered(findProduct(products, productName)?.pack?.unit) ??
    offered(scan?.pack?.unit) ??
    defaultUnit
  const filledIn = (draft: PackDraft) => Number(draft.amount) > 0

  function changeName(next: string) {
    setName(next)
    const match = findProduct(products, next)
    if (match) applyCategory(match.category)
    // Untouched, the unit follows the name. A pack the user already filled in
    // keeps the batch in packs; otherwise the product's last unit, its pack unit
    // (a box of tea is stocked in boxes), or the default again.
    // A shared product's pack replaces the typed one below, so it doesn't count.
    const sharedMatch = match?.householdId === null
    const typedPackUnit = packTouched && filledIn(pack) && !sharedMatch ? pack.unit : undefined
    if (!unitTouched) setUnit(typedPackUnit ?? unitForName(next))
    // A shared product's pack is read-only, so always show its own, and don't
    // let it carry over to whatever name comes next.
    if (!packTouched || sharedMatch) setPack(draftOf(match?.pack ?? scan?.pack))
    if (sharedMatch) setPackTouched(false)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const amount = Number(quantity)
    if (!name.trim()) return setError('Enter a name.')
    if (!Number.isFinite(amount) || amount <= 0) return setError('Enter a quantity above 0.')
    const packAmount = Number(pack.amount)
    // Shared products' packs can't be edited here, so there's nothing to check.
    const checkPack = pack.amount && !shared
    if (checkPack && (!Number.isFinite(packAmount) || packAmount <= 0))
      return setError('Enter how many each package holds, above 0, or leave it empty.')
    if (checkPack && pack.unit === pack.contentsUnit)
      return setError('A package has to hold a different unit from itself.')
    if (checkPack && unitFactor(pack.unit, pack.contentsUnit, reference.units) !== null)
      return setError('Those units already convert, so the package size isn’t needed.')
    setError(null)
    await onSubmit({
      name: name.trim(),
      category,
      quantity: amount,
      unit,
      location,
      expiryDate: expiryDate || null,
      // Shared products are read-only, so their pack is left alone.
      ...(!shared && {
        pack: pack.amount
          ? { unit: pack.unit, amount: packAmount, contentsUnit: pack.contentsUnit }
          : null,
      }),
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

  const packageText = (size: number, code: string | null) => {
    const us = code && usEquivalent(size, code, reference.units)
    return `${size} ${code}${us ? ` (${us})` : ''}`
  }

  const heading = initial ? `Edit ${initial.name}` : 'Add item'
  const categoryLabel = reference.categories.find((c) => c.code === category)?.label ?? category

  return (
    <form className="item-form" onSubmit={submit} aria-label={heading} noValidate>
      <h2>{heading}</h2>
      {scan && <p className="hint">{scan.note}</p>}
      {action}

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
            scan.packageSize &&
              `each package is ${packageText(scan.packageSize, scan.packageUnit)}`,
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

      <fieldset className="segmented">
        <legend>Location</legend>
        <div className="segmented-track">
          {LOCATIONS.map((l) => (
            <label key={l}>
              <input
                type="radio"
                name="location"
                value={l}
                checked={location === l}
                onChange={() => setLocation(l)}
              />
              <Icon name={LOCATION_ICONS[l]} size={18} />
              {LOCATION_LABELS[l]}
            </label>
          ))}
        </div>
      </fieldset>

      <PackField
        value={pack}
        units={inventoryUnits}
        disabled={shared}
        onChange={(next) => {
          setPackTouched(true)
          setPack(next)
          // Filling in a pack means the batch is counted in packs, unless a unit was picked.
          // Clearing it goes back to what the unit would be without one.
          if (!unitTouched) setUnit(filledIn(next) ? next.unit : unitForName(name))
        }}
      />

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

      <div className="actions sheet-footer">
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
