import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import { shortExpiry, toLocalDate } from '@shelftotable/core/inventory/dates'
import { guessCategoryFromName } from '@shelftotable/core/inventory/guessCategory'
import { formatAmount, unitLabel } from '@shelftotable/core/inventory/reference'
import {
  LOCATION_LABELS,
  LOCATIONS,
  type Location,
  type Product,
  type Reference,
} from '@shelftotable/core/inventory/types'
import { usualLocation } from '@shelftotable/core/inventory/usualLocation'
import {
  linesCovered,
  type ReceiptReview,
  type ReceiptRow,
  type RowGroup,
} from '@shelftotable/core/receipts/review'
import { shoppingLines, type ShoppingLine } from '@shelftotable/core/shopping/lines'
import { useHouseholdData } from '../household/useHouseholdData'
import { DEFAULT_UNIT, suggestedExpiry } from '../inventory/suggestions'
import { findProduct } from '../inventory/useInventory'
import { ErrorMessage } from '../ui/ErrorMessage'
import { Icon } from '../ui/icons'
import { useOneAtATime } from '../ui/useOneAtATime'

/** How much a receipt changed, for the message that follows. */
export interface AddedReceipt {
  added: number
  offList: number
}

/** What the person changed on a row. Anything left out keeps following the suggestions. */
interface Changes {
  ticked?: boolean
  open?: boolean
  name?: string
  category?: string
  quantity?: string
  location?: Location
  expiryDate?: string
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** A row's fields, suggested by the same rules as the add form. */
function fieldsOf(
  row: ReceiptRow,
  changes: Changes,
  products: Product[],
  { categories }: Reference,
  purchasedOn: Date | undefined,
) {
  const name = changes.name ?? row.name
  const known = findProduct(products, name)
  // A shared product's category is read-only.
  const shared = known?.householdId === null
  // Claude's category is about the name it read. For another one it could suggest a date that
  // hides spoiled food.
  const suggested =
    known?.category ??
    (sameName(name, row.name) ? row.category : null) ??
    guessCategoryFromName(name, categories) ??
    ''
  const category = shared ? known.category : (changes.category ?? suggested)
  const ticked = changes.ticked ?? row.group !== 'other'
  return {
    row,
    ticked,
    open: ticked && (changes.open ?? row.group === 'unsure'),
    name,
    /** What to call it, also when its name couldn't be read. */
    label: name.trim() || row.receiptText,
    shared,
    category,
    quantity: changes.quantity ?? String(row.quantity),
    location: changes.location ?? known?.lastLocation ?? usualLocation(category),
    expiryDate: changes.expiryDate ?? suggestedExpiry(category, categories, purchasedOn),
  }
}

type Fields = ReturnType<typeof fieldsOf>

const goodQuantity = ({ quantity }: Fields) =>
  Number.isFinite(Number(quantity)) && Number(quantity) > 0
const complete = (fields: Fields) =>
  fields.name.trim() !== '' && fields.category !== '' && goodQuantity(fields)

const countText = (count: number) => (count === 1 ? '1 item' : `${count} items`)

const GROUPS: { group: RowGroup; heading: string; hint?: string }[] = [
  { group: 'unsure', heading: 'Needs a look', hint: 'Claude wasn’t sure about these.' },
  { group: 'ready', heading: 'Ready to add' },
  { group: 'other', heading: 'Not food', hint: 'Tick one to add it anyway.' },
]

/**
 * What Claude read on a receipt, to look over before any of it is saved. Everything ticked is then
 * added in one go, and what was on the shopping list can come off it.
 */
export function ReceiptCheck({
  review,
  onAdded,
  onCancel,
}: {
  review: ReceiptReview
  onAdded: (added: AddedReceipt) => void
  onCancel: () => void
}) {
  const { inventory, recipes } = useHouseholdData()
  const { products, reference } = inventory
  const [changes, setChanges] = useState<Record<string, Changes>>({})
  /** Set by a try at saving, after which rows say what they still need. */
  const [checked, setChecked] = useState(false)
  const [clearList, setClearList] = useState(true)
  const { busy: saving, run } = useOneAtATime()
  const form = useRef<HTMLFormElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  // The screen changed by itself, so this is where a screen reader should carry on.
  useEffect(() => heading.current?.focus({ preventScroll: true }), [])
  const lines = useMemo(
    () => shoppingLines(recipes.shoppingList, recipes.recipes),
    [recipes.shoppingList, recipes.recipes],
  )

  if (!reference) return null
  const bought = review.purchasedOn ? toLocalDate(review.purchasedOn) : undefined
  const rows = review.rows.map((row) => {
    const fields = fieldsOf(row, changes[row.id] ?? {}, products, reference, bought)
    const listed: ShoppingLine[] = fields.ticked
      ? linesCovered(fields, lines, products, reference.categories)
      : []
    return { ...fields, listed }
  })
  const ticked = rows.filter((row) => row.ticked)
  const offList = [...new Set(ticked.flatMap((row) => row.listed))]
  const change = (id: string, next: Changes) =>
    setChanges((now) => ({ ...now, [id]: { ...now[id], ...next } }))

  async function submit(event: FormEvent) {
    event.preventDefault()
    const wrong = ticked.filter((row) => !complete(row))
    if (wrong.length > 0) {
      // Opened at once, so the first field that needs fixing is there to take the focus.
      flushSync(() => {
        setChecked(true)
        for (const { row } of wrong) change(row.id, { open: true })
      })
      form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      return
    }
    await run(async () => {
      const gone = clearList ? offList : []
      const saved = await inventory.addReceipt(
        ticked.map((fields) => ({
          name: fields.name.trim(),
          category: fields.category,
          quantity: Number(fields.quantity),
          unit: fields.row.unit,
          location: fields.location,
          expiryDate: fields.expiryDate || null,
          receiptKeys: fields.row.receiptKeys,
        })),
        gone.flatMap((line) => line.items.map((item) => item.id)),
      )
      if (saved) onAdded({ added: ticked.length, offList: gone.length })
    })
  }

  const from = [
    review.store,
    bought && `bought ${bought.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`,
  ]
    .filter(Boolean)
    .join(', ')

  return (
    <form
      ref={form}
      className="receipt-check"
      aria-label="Check your receipt"
      onSubmit={(event) => void submit(event)}
      noValidate
    >
      <div>
        <h2 ref={heading} tabIndex={-1}>
          Check your receipt
        </h2>
        <p className="hint">
          {from && `${from[0].toUpperCase()}${from.slice(1)}. `}Locations and dates are suggestions.
          Untick anything you don’t want to add.
        </p>
      </div>
      <fieldset disabled={saving}>
        {GROUPS.map(({ group, heading: title, hint }) => {
          const mine = rows.filter(({ row }) => row.group === group)
          if (mine.length === 0) return null
          return (
            <section key={group} aria-label={title}>
              <h3 className="overline">
                {title} · {mine.length}
              </h3>
              {hint && <p className="hint">{hint}</p>}
              <ul>
                {mine.map((fields) => (
                  <li key={fields.row.id}>
                    <RowSummary
                      fields={fields}
                      onList={fields.listed.length > 0}
                      reference={reference}
                      onChange={(next) => change(fields.row.id, next)}
                    />
                    {fields.open && (
                      <RowFields
                        fields={fields}
                        reference={reference}
                        checked={checked}
                        onChange={(next) => change(fields.row.id, next)}
                      />
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
        {offList.length > 0 && (
          <label className="receipt-list-check">
            <input
              type="checkbox"
              checked={clearList}
              onChange={(e) => setClearList(e.target.checked)}
            />
            Take {countText(offList.length)} off your shopping list
          </label>
        )}
      </fieldset>
      <div className="stacked-actions">
        <ErrorMessage>{!saving && inventory.error}</ErrorMessage>
        <button type="submit" className="primary" disabled={saving || ticked.length === 0}>
          {saving ? 'Adding…' : `Add ${countText(ticked.length)}`}
        </button>
        {/* Leaving can't stop a save under way, so the same receipt could be added again. */}
        <button type="button" className="quiet" disabled={saving} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}

/** A row in short: whether it's added, what it is, and a button to change it. */
function RowSummary({
  fields,
  onList,
  reference,
  onChange,
}: {
  fields: Fields
  onList: boolean
  reference: Reference
  onChange: (next: Changes) => void
}) {
  const { row, ticked, open, label } = fields
  const amount =
    row.unit === DEFAULT_UNIT || !goodQuantity(fields)
      ? fields.quantity
      : formatAmount(Number(fields.quantity), row.unit, reference.units)
  const about = [
    amount,
    LOCATION_LABELS[fields.location],
    shortExpiry(fields.expiryDate || null) || 'No date',
  ]
  return (
    <div className="receipt-row">
      <label className="check-target">
        <input
          type="checkbox"
          aria-label={`Add ${label}`}
          checked={ticked}
          onChange={(e) =>
            onChange(
              // One that can't be added as it is opens, to show what it needs.
              e.target.checked && !complete(fields)
                ? { ticked: true, open: true }
                : { ticked: e.target.checked },
            )
          }
        />
      </label>
      <div className="receipt-row-text">
        <div className="receipt-row-name">{fields.name.trim() || 'Couldn’t read the name'}</div>
        <div className="meta">
          <span>{ticked ? about.filter(Boolean).join(' · ') : 'Won’t be added'}</span>
          {onList && (
            <span className="on-list">
              <Icon name="cart" size={16} />
              On your list
            </span>
          )}
        </div>
      </div>
      {ticked && (
        <button
          type="button"
          className="quiet"
          aria-expanded={open}
          aria-label={open ? `Done changing ${label}` : `Change ${label}`}
          onClick={() => onChange({ open: !open })}
        >
          {open ? 'Done' : 'Change'}
        </button>
      )}
    </div>
  )
}

/** An open row's fields, with the line as printed to compare them with. */
function RowFields({
  fields,
  reference,
  checked,
  onChange,
}: {
  fields: Fields
  reference: Reference
  checked: boolean
  onChange: (next: Changes) => void
}) {
  const { row } = fields
  const id = `receipt-${row.id}`
  const problems = {
    name: checked && !fields.name.trim() && 'Enter a name, or untick this line.',
    category: checked && !fields.category && 'Choose a category.',
    quantity: checked && !goodQuantity(fields) && 'Enter a quantity above 0.',
  }
  const describe = (field: keyof typeof problems) => ({
    'aria-invalid': Boolean(problems[field]),
    'aria-describedby': problems[field] ? `${id}-${field}` : undefined,
  })
  const problem = (field: keyof typeof problems) =>
    problems[field] && (
      <p role="alert" id={`${id}-${field}`} className="field-error">
        {problems[field]}
      </p>
    )
  return (
    <div role="group" aria-label={fields.label} className="put-away-fields">
      <p className="hint">
        On the receipt: <span className="receipt-text">{row.receiptText}</span>
      </p>
      <label>
        Name
        <input
          value={fields.name}
          onChange={(e) => onChange({ name: e.target.value })}
          autoComplete="off"
          maxLength={200}
          required
          {...describe('name')}
        />
      </label>
      {problem('name')}
      <div className="receipt-field-pair">
        <label>
          Category
          <select
            value={fields.category}
            onChange={(e) => onChange({ category: e.target.value })}
            disabled={fields.shared}
            required
            {...describe('category')}
          >
            {!fields.category && (
              <option value="" disabled>
                Choose one
              </option>
            )}
            {reference.categories.map((c) => (
              <option key={c.code} value={c.code}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Location
          <select
            value={fields.location}
            onChange={(e) => onChange({ location: e.target.value as Location })}
          >
            {LOCATIONS.map((l) => (
              <option key={l} value={l}>
                {LOCATION_LABELS[l]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {problem('category')}
      <div className="receipt-field-pair">
        <label>
          {row.unit === DEFAULT_UNIT ? 'Quantity' : `Qty (${unitLabel(row.unit, reference.units)})`}
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={fields.quantity}
            onChange={(e) => onChange({ quantity: e.target.value })}
            required
            {...describe('quantity')}
          />
        </label>
        <label>
          Expiry date
          <input
            type="date"
            value={fields.expiryDate}
            onChange={(e) => onChange({ expiryDate: e.target.value })}
          />
        </label>
      </div>
      {problem('quantity')}
    </div>
  )
}
