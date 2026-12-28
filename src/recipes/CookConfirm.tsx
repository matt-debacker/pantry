import { useMemo, useState } from 'react'
import { compareByExpiry } from '@shelftotable/core/inventory/dates'
import { unitLabel } from '@shelftotable/core/inventory/reference'
import type { StockedBatch, Unit } from '@shelftotable/core/inventory/types'
import {
  cookUses,
  planCook,
  type LineChange,
  type PlanLine,
} from '@shelftotable/core/recipes/matching'
import type { CookUse, IngredientMatch, Recipe } from '@shelftotable/core/recipes/types'
import { ErrorMessage } from '../ui/ErrorMessage'
import { errorText } from '../lib/errorText'
import { Icon } from '../ui/icons'
import { useOneAtATime } from '../ui/useOneAtATime'
import {
  forSection,
  fromItem,
  ingredientText,
  missingReason,
  pickReason,
  takesOff,
  takesOffNotes,
} from './cookLineText'

interface Props {
  recipe: Recipe
  batches: StockedBatch[]
  units: Unit[]
  matches: IngredientMatch[]
  /** Names of what the household always has. */
  staples: string[]
  onConfirm: (uses: CookUse[]) => void | Promise<void>
  onBack: () => void
}

const SKIP = 'skip'
/** The picker's value while no item is chosen. */
const NONE = ''

type Changes = Record<number, LineChange | undefined>

/**
 * An amount to take off, for lines that have none of their own. It keeps what was
 * typed itself (so "0." survives) and reports only amounts above 0. Keyed by
 * product, so picking another product starts it empty, as the plan does.
 */
function AmountField(props: {
  name: string
  unit: string
  /** The amount entered before, as closing a row removes its field. */
  initial: number | undefined
  onChange: (amount: number | null) => void
}) {
  const [text, setText] = useState(props.initial?.toString() ?? '')
  return (
    <label>
      Amount ({props.unit})
      <input
        type="number"
        inputMode="decimal"
        min="0"
        step="any"
        value={text}
        aria-label={`Amount to take off for ${props.name}, in ${props.unit}`}
        onChange={(e) => {
          setText(e.target.value)
          const amount = Number(e.target.value)
          props.onChange(e.target.value && amount > 0 ? amount : null)
        }}
      />
    </label>
  )
}

/**
 * Whether the suggested item is too uncertain to take off unasked: several fit, or it is expired
 * meat or fish. Expired with no amount is left out, as entering the amount settles it.
 */
const needsPick = (suggested: PlanLine) =>
  suggested.ambiguous || (suggested.expiredOn !== null && suggested.amount !== null)

/** Whether an item still has to be picked (or skipped) for a line that needs it. */
const isUnpicked = (suggested: PlanLine, change: LineChange | undefined) =>
  needsPick(suggested) && !change?.skip && change?.productId === undefined

/** Whether a line needs a choice from the person, going by what was suggested for it. */
const needsLook = (suggested: PlanLine) =>
  needsPick(suggested) ||
  suggested.flag === 'missing' ||
  suggested.flag === 'similar' ||
  (suggested.productId !== null && suggested.amount === null)

/**
 * The second step of logging a cook: what comes off the pantry. Ingredients that need a choice are
 * open cards at the top; the rest are closed rows. Nothing is subtracted until "Confirm".
 */
export function CookConfirm({
  recipe,
  batches,
  units,
  matches,
  staples,
  onConfirm,
  onBack,
}: Props) {
  const [changes, setChanges] = useState<Changes>({})
  const [openRow, setOpenRow] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { busy, run } = useOneAtATime()

  // Kept from when the step opened, so a line never moves between the lists while someone types,
  // even when another member changes the stock.
  const [suggested] = useState(() => planCook(recipe, batches, units, matches, {}, staples))
  const lines = useMemo(() => {
    // An item still to be picked takes nothing off, and leaves the stock to the other lines.
    const settled = suggested.map((line, i) =>
      isUnpicked(line, changes[i]) ? { skip: true } : changes[i],
    )
    return planCook(recipe, batches, units, matches, { ...settled }, staples)
  }, [recipe, batches, units, matches, changes, staples, suggested])
  // Every in-stock product, once, for the pickers.
  const products = useMemo(() => {
    const byId = new Map<string, string>()
    for (const b of batches) if (b.quantity > 0) byId.set(b.productId, b.product.name)
    return new Map([...byId].sort((a, b) => a[1].localeCompare(b[1])))
  }, [batches])

  const indexes = suggested.map((_, i) => i)
  const cards = indexes.filter((i) => needsLook(suggested[i]))
  const rows = indexes.filter((i) => !needsLook(suggested[i]))
  const isSorted = (i: number) =>
    !isUnpicked(suggested[i], changes[i]) && (lines[i].skipped || lines[i].amount !== null)
  const toSort = cards.filter((i) => !isSorted(i)).length
  const everySkipped = indexes.length > 0 && indexes.every((i) => changes[i]?.skip)

  function change(index: number, next: LineChange) {
    setChanges((c) => ({ ...c, [index]: { ...c[index], ...next } }))
  }

  function skipAll() {
    setOpenRow(null)
    setChanges((c) =>
      Object.fromEntries(
        indexes.map((i) => [i, { ...c[i], skip: !everySkipped, override: undefined }]),
      ),
    )
  }

  /** The unit an override is entered in: the unit of the chosen product's soonest-expiring batch. */
  function overrideUnit(line: PlanLine) {
    const first = batches
      .filter((b) => b.productId === line.productId && b.quantity > 0)
      .sort((a, b) => compareByExpiry(a, b) || a.createdAt.localeCompare(b.createdAt))[0]
    return first?.unit ?? 'count'
  }

  const confirm = () =>
    run(async () => {
      setError(null)
      try {
        await onConfirm(cookUses(lines))
      } catch (err) {
        setError(errorText(err))
      }
    })

  /** An ingredient's name for screen readers, with its section when the recipe has it more than once. */
  function labelName(line: PlanLine) {
    const { name, section } = line.ingredient
    return forSection(line, lines) ? `${name}, ${section}` : name
  }

  /** The item picker, with an amount field when the recipe's own amount can't be used. */
  function fields(i: number) {
    const line = lines[i]
    const unpicked = isUnpicked(suggested[i], changes[i])
    const picked = unpicked ? NONE : line.skipped ? SKIP : (line.productId ?? NONE)
    const override = changes[i]?.override
    const asksAmount =
      !line.skipped &&
      line.productId !== null &&
      line.flag !== 'missing' &&
      (line.amount === null || override !== undefined)
    // The items that fit come first.
    const options = new Map([
      ...line.candidates
        .filter((c) => products.has(c.productId))
        .map((c) => [c.productId, c.name] as const),
      ...products,
    ])
    return (
      <div className={asksAmount ? 'cook-fields with-amount' : 'cook-fields'}>
        <label>
          Take off
          <select
            value={picked}
            aria-label={`Item to take off for ${labelName(line)}`}
            onChange={(e) =>
              change(
                i,
                e.target.value === SKIP
                  ? { skip: true, override: undefined }
                  : { skip: false, productId: e.target.value, override: undefined },
              )
            }
          >
            {picked === NONE && <option value={NONE}>Choose an item</option>}
            <option value={SKIP}>Skip this one</option>
            {[...options].map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {asksAmount && (
          <AmountField
            key={line.productId}
            name={labelName(line)}
            unit={unitLabel(overrideUnit(line), units)}
            initial={override?.amount}
            onChange={(amount) =>
              change(i, {
                override: amount ? { amount, unit: overrideUnit(line) } : undefined,
              })
            }
          />
        )}
      </div>
    )
  }

  function cardStatus(i: number) {
    const line = lines[i]
    if (isUnpicked(suggested[i], changes[i])) return pickReason(suggested[i])
    if (line.skipped) return 'Skipped. Nothing comes off.'
    const amount = takesOff(line, units)
    if (amount === null) return missingReason(line, overrideUnit(line), units)
    const notes = takesOffNotes(line, changes[i]?.override !== undefined, units)
    return [`Takes off ${amount}.`, ...notes].join(' ')
  }

  /** A row's second line, only when it says something the first doesn't. */
  function rowDetail(i: number) {
    const section = forSection(lines[i], lines)
    const detail = stockDetail(i)
    if (!section || !detail) return section ?? detail
    return detail.startsWith('From ') ? `${section}, f${detail.slice(1)}` : `${section}. ${detail}`
  }

  /** What to know about the item a row takes from; often nothing. */
  function stockDetail(i: number) {
    const line = lines[i]
    if (line.skipped) return ''
    if (line.staple) return 'Always in stock'
    if (line.productId === null) return ''
    const from = fromItem(line, products.get(line.productId))
    const notes =
      line.amount === null
        ? [missingReason(line, overrideUnit(line), units)]
        : takesOffNotes(line, changes[i]?.override !== undefined, units)
    if (from === null) return notes.join(' ')
    return notes.length > 0 ? `${from}. ${notes.join(' ')}` : from
  }

  return (
    <section className="item-form cook-confirm" aria-label="Confirm ingredients">
      <div>
        <div className="cook-confirm-head">
          <h2>Take off the pantry</h2>
          {lines.length > 0 && (
            <button type="button" className="quiet" disabled={busy} onClick={skipAll}>
              {everySkipped ? 'Undo skip all' : 'Skip all'}
            </button>
          )}
        </div>
        <p className="cook-confirm-hint">Nothing comes off until you confirm.</p>
      </div>
      {lines.length === 0 && <p className="empty">This recipe has no ingredients.</p>}
      {cards.length > 0 && (
        <div>
          <h3>{toSort > 0 ? `Needs a look (${toSort})` : 'All checked'}</h3>
          <ul className="cook-cards">
            {cards.map((i) => (
              <li key={i} className={isSorted(i) ? 'sorted' : undefined}>
                <div className="cook-card-head">
                  <span className="cook-card-icon">
                    <Icon name={isSorted(i) ? 'check' : 'warning'} size={20} />
                  </span>
                  <div>
                    <strong>{ingredientText(lines[i].ingredient, units)}</strong>
                    {forSection(lines[i], lines) && (
                      <div className="cook-card-section">{forSection(lines[i], lines)}</div>
                    )}
                    <div role="status">{cardStatus(i)}</div>
                  </div>
                </div>
                {fields(i)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {rows.length > 0 && (
        <div>
          <h3>Ready ({rows.length})</h3>
          <ul className="cook-rows">
            {rows.map((i) => {
              const open = openRow === i
              const detail = rowDetail(i)
              const amount = takesOff(lines[i], units)
              return (
                <li key={i}>
                  <button
                    type="button"
                    className="cook-row"
                    aria-expanded={open}
                    onClick={() => setOpenRow(open ? null : i)}
                  >
                    <span className="cook-row-main">
                      <span className="cook-row-name">{lines[i].ingredient.name}</span>{' '}
                      {detail && <span className="cook-row-detail">{detail}</span>}
                    </span>{' '}
                    <span className={amount ? 'cook-row-amount' : 'cook-row-amount none'}>
                      {amount ?? (lines[i].skipped ? 'Skipped' : 'Nothing')}
                    </span>
                    <span className="cook-row-chevron">
                      <Icon name="chevronDown" size={20} />
                    </span>
                  </button>
                  {open && fields(i)}
                </li>
              )
            })}
          </ul>
        </div>
      )}
      <ErrorMessage>{error}</ErrorMessage>
      <div className="actions sheet-footer">
        <button type="button" className="primary" disabled={busy} onClick={() => void confirm()}>
          Confirm and save cook
        </button>
        <button type="button" disabled={busy} onClick={onBack}>
          Back
        </button>
      </div>
    </section>
  )
}
