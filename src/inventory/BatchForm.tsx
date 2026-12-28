import { useRef, useState, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import { guessCategoryFromName } from '@shelftotable/core/inventory/guessCategory'
import { usualLocation } from '@shelftotable/core/inventory/usualLocation'
import { PackField, type PackDraft } from './PackField'
import { LOCATION_ICONS } from './locationIcons'
import {
  DEFAULT_UNIT,
  lastUnitFor as lastUnitOf,
  listAmount,
  stockUnit,
  suggestedExpiry,
} from './suggestions'
import { Icon } from '../ui/icons'
import { unitFactor, usEquivalent } from '@shelftotable/core/inventory/reference'
import {
  LOCATION_LABELS,
  LOCATIONS,
  type Location,
  type PackContents,
  type Product,
  type Reference,
} from '@shelftotable/core/inventory/types'
import {
  findByCode,
  findProduct,
  isRename,
  productForName,
  type ScanDetails,
  type StockForm,
} from './useInventory'
import { ErrorMessage } from '../ui/ErrorMessage'
import { UnitSelect } from '../ui/UnitSelect'
import { useOneAtATime } from '../ui/useOneAtATime'

/** What a scan filled in. Every field can still be changed before saving. */
export interface ScanPrefill extends ScanDetails {
  name: string
  /** Null when the barcode doesn't settle it, so the form guesses from the name or asks. */
  category: string | null
  /** Says where the details came from, or that the code wasn't found. */
  note: string
  /** What one package holds, read from the label or the saved item; prefills the pack field. */
  pack: PackContents | null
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
  /** The item that batch belongs to, which a new name renames. */
  editedProduct?: Product
  /** Details from a barcode scan, for a new batch. */
  scan?: ScanPrefill
  /** A bought shopping list line, for a new batch: its name, and amount when it has one. */
  fromList?: ListPrefill
  /** Shows a button under the heading to fill the form from a scan instead. */
  onScanInstead?: () => void
  /** Why the last change to the pantry failed; shown once this form has tried to save. */
  saveError: string | null
  onSubmit: (form: StockForm) => void | Promise<void>
  onCancel: () => void
}

export function BatchForm({
  reference,
  products,
  lastUnits = {},
  initial,
  editedProduct,
  scan,
  fromList,
  onScanInstead,
  saveError,
  onSubmit,
  onCancel,
}: Props) {
  const inventoryUnits = reference.units.filter((u) => u.forInventory)

  /** The saved item this form was opened from, by editing its batch or scanning its barcode. */
  const origin = editedProduct ?? (scan && findByCode(products, scan.barcode))

  // A scan's name wins over the list's; a barcode nobody knows yet keeps the list's name.
  const startName = initial?.name ?? (scan?.name || fromList?.name || '')
  const [name, setName] = useState(startName)
  const offered = (code: string | undefined) => stockUnit(code, reference.units)
  const lastUnitFor = (productName: string) =>
    lastUnitOf(productName, products, lastUnits, reference.units)
  const scannedUnit = scan && lastUnitFor(scan.name)
  const list = fromList && listAmount(fromList, lastUnitFor(fromList.name), reference.units)
  const listUnit = list?.unit
  // A list amount keeps its own unit even after a scan, so "2 L" can't become "2 g".
  const listAmountUnit = fromList?.quantity != null ? listUnit : undefined
  const [quantity, setQuantity] = useState(String(initial?.quantity ?? list?.quantity ?? 1))
  const [unit, setUnit] = useState(
    initial?.unit ??
      listAmountUnit ??
      scannedUnit ??
      offered(scan?.pack?.unit) ??
      listUnit ??
      DEFAULT_UNIT,
  )
  // A new batch follows the product's last unit until the user picks one themselves.
  // A unit a scan or the list already settled counts as picked, so fixing the name keeps it.
  const [unitTouched, setUnitTouched] = useState(Boolean(initial || scannedUnit || listUnit))
  /** What the person chose themselves; null until then, so the suggestions below apply. */
  const [pickedLocation, setPickedLocation] = useState<Location | null>(initial?.location ?? null)
  const [pickedCategory, setPickedCategory] = useState<string | null>(null)
  const [pickedDate, setPickedDate] = useState<string | null>(
    initial ? (initial.expiryDate ?? '') : null,
  )
  const [error, setError] = useState<string | null>(null)
  const { busy: saving, run } = useOneAtATime()
  /** Until this form has tried to save, `saveError` is about something else, such as the list. */
  const [tried, setTried] = useState(false)
  /** Set when saving without a category; shown at the field, since the form's end is off screen. */
  const [categoryMissing, setCategoryMissing] = useState(false)
  const categorySelect = useRef<HTMLSelectElement>(null)

  const draftOf = (pack: PackContents | null | undefined): PackDraft =>
    pack
      ? { unit: pack.unit, amount: String(pack.amount), contentsUnit: pack.contentsUnit }
      : { unit: 'boxes', amount: '', contentsUnit: 'bags' }
  const startProduct = origin ?? findProduct(products, scan?.name ?? '')
  const [pack, setPack] = useState(draftOf(startProduct?.pack ?? scan?.pack))
  // Like the unit, the pack follows the name until the user changes it.
  const [packTouched, setPackTouched] = useState(Boolean(initial || startProduct?.pack))

  /** Set once the person opens or changes the pack, so clearing its amount doesn't fold it away. */
  const [packOpened, setPackOpened] = useState(false)
  const packAmountInput = useRef<HTMLInputElement>(null)

  const known = productForName(products, origin, name)
  const shared = known !== undefined && known.householdId === null
  // Few items need a pack, so it's folded away until there is one to show. A shared product's
  // can't be changed here, so without one there's nothing to open.
  const packShown = pack.amount !== '' || (packOpened && !shared)

  // A shared product's category is read-only. Empty when nothing settles it, so the person has
  // to choose: a wrong guess would suggest a date that hides spoiled food.
  const suggestedCategory =
    known?.category ??
    initial?.category ??
    scan?.category ??
    guessCategoryFromName(name, reference.categories) ??
    ''
  const category = shared ? known.category : (pickedCategory ?? suggestedCategory)
  const chosenCategory = reference.categories.find((c) => c.code === category)
  const expiryDate = pickedDate ?? suggestedExpiry(category, reference.categories)
  // Where the item was last kept, else the usual place for its category. A name no item has
  // renames `origin`, or copies it when shared, so it's still the same food.
  const location = pickedLocation ?? (known ?? origin)?.lastLocation ?? usualLocation(category)

  /** The unit a name suggests without a typed pack: its last unit, its pack unit, or the default. */
  const unitForName = (productName: string) =>
    lastUnitFor(productName) ??
    offered(findProduct(products, productName)?.pack?.unit) ??
    offered(scan?.pack?.unit) ??
    DEFAULT_UNIT
  const filledIn = (draft: PackDraft) => Number(draft.amount) > 0

  function changeName(next: string) {
    setName(next)
    const match = productForName(products, origin, next)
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

  function openPack() {
    // Rendered at once so the amount can take over the focus from the button this replaces.
    flushSync(() => setPackOpened(true))
    packAmountInput.current?.focus()
    // Focus alone can leave it behind the pinned buttons.
    packAmountInput.current?.scrollIntoView?.({ block: 'nearest' })
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const amount = Number(quantity)
    if (!name.trim()) return setError('Enter a name.')
    if (!category) {
      setError(null)
      setCategoryMissing(true)
      categorySelect.current?.focus()
      return
    }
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
    setTried(true)
    await run(async () =>
      onSubmit({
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
      }),
    )
  }

  const packageText = (size: number, code: string | null) => {
    const us = code && usEquivalent(size, code, reference.units)
    return `${size} ${code}${us ? ` (${us})` : ''}`
  }

  const heading = initial ? `Edit ${initial.name}` : 'Add item'

  return (
    <form className="item-form" onSubmit={submit} aria-label={heading} noValidate>
      <h2>{heading}</h2>
      {scan && <p className="hint">{scan.note}</p>}
      {onScanInstead && (
        <button type="button" className="scan-instead" disabled={saving} onClick={onScanInstead}>
          Scan barcode instead
        </button>
      )}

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
      {origin && isRename(products, origin, name) && (
        <p className="hint">
          Saving renames “{origin.name}” to “{name.trim()}” everywhere.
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
      {shared && <p className="hint">Shared product</p>}
      {known && !shared && !initial && <p className="hint">Adds a batch to an existing product</p>}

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
          <UnitSelect
            required
            units={inventoryUnits}
            value={unit}
            onChange={(next) => {
              setUnitTouched(true)
              setUnit(next)
            }}
          />
        </label>
      </div>

      <div className="row">
        <label>
          Category
          <select
            ref={categorySelect}
            value={category}
            onChange={(e) => setPickedCategory(e.target.value)}
            disabled={shared}
            required
          >
            {!category && (
              <option value="" disabled>
                Choose a category
              </option>
            )}
            {reference.categories.map((c) => (
              <option key={c.code} value={c.code}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <ErrorMessage>{categoryMissing && !category && 'Choose a category.'}</ErrorMessage>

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
                onChange={() => setPickedLocation(l)}
                // Tapping the suggested place is a pick too, and changes nothing.
                onClick={() => setPickedLocation(l)}
              />
              <Icon name={LOCATION_ICONS[l]} size={18} />
              {LOCATION_LABELS[l]}
            </label>
          ))}
        </div>
      </fieldset>

      <label>
        Expiry date
        <input type="date" value={expiryDate} onChange={(e) => setPickedDate(e.target.value)} />
      </label>
      {pickedDate === null && (
        <p className="hint">
          {chosenCategory
            ? `Suggested from the usual shelf life for ${chosenCategory.label.toLowerCase()}.`
            : 'Choose a category to get a suggested date.'}
        </p>
      )}

      {packShown ? (
        <PackField
          value={pack}
          units={inventoryUnits}
          disabled={shared}
          amountRef={packAmountInput}
          onChange={(next) => {
            setPackOpened(true)
            setPackTouched(true)
            setPack(next)
            // Filling in a pack means the batch is counted in packs, unless a unit was picked.
            // Clearing it goes back to what the unit would be without one.
            if (!unitTouched) setUnit(filledIn(next) ? next.unit : unitForName(name))
          }}
        />
      ) : (
        !shared && (
          <button type="button" className="add-pack" disabled={saving} onClick={openPack}>
            Add package contents
          </button>
        )
      )}

      <div className="actions sheet-footer">
        {/* Pinned with the buttons, so it's in view however far the sheet is scrolled. */}
        <ErrorMessage>{error ?? (tried && saveError)}</ErrorMessage>
        <button type="submit" className="primary" disabled={saving}>
          {saving ? 'Saving…' : initial ? 'Save changes' : 'Add item'}
        </button>
        {/* Leaving can't stop a save under way, so an item "cancelled" and added again would double. */}
        <button type="button" disabled={saving} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
