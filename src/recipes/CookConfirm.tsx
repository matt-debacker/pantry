import { useMemo, useState } from 'react'
import { compareByExpiry, describeExpiry } from '@shelftotable/core/inventory/dates'
import { formatAmount } from '@shelftotable/core/inventory/reference'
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
import { useOneAtATime } from '../ui/useOneAtATime'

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

const SKIP = ''

/**
 * An amount to take off, for lines that have none of their own. It keeps what was
 * typed itself (so "0." survives) and reports only amounts above 0. Keyed by
 * product, so picking another product starts it empty, as the plan does.
 */
function AmountField(props: {
  name: string
  unit: string
  onChange: (amount: number | null) => void
}) {
  const [text, setText] = useState('')
  return (
    <label>
      Amount to take off ({props.unit})
      <input
        type="number"
        inputMode="decimal"
        min="0"
        step="any"
        value={text}
        aria-label={`Amount to take off for ${props.name}`}
        onChange={(e) => {
          setText(e.target.value)
          const amount = Number(e.target.value)
          props.onChange(e.target.value && amount > 0 ? amount : null)
        }}
      />
    </label>
  )
}

/** What to tell the person about one line, or null when it needs no comment. */
function lineNote(line: PlanLine, units: Unit[]): string | null {
  if (line.skipped) return 'Skipped: nothing is taken off.'
  if (line.staple) return 'You always have this, so nothing is taken off.'
  switch (line.flag) {
    case 'missing':
      return 'Nothing in stock matches. Pick an item, or skip it.'
    case 'similar':
      return `You have ${line.similar}, which may work. Pick it if you used it, or nothing is taken off.`
    case 'unconvertible':
      return 'This unit doesn’t convert to what’s in stock. Enter an amount below, or nothing is taken off.'
    case 'short':
      return line.unit && line.have !== null && line.ingredient.amount !== null
        ? `Only ${formatAmount(line.have, line.unit, units)} of ${formatAmount(line.amount ?? 0, line.unit, units)} in stock. All of it is taken off.`
        : 'Not enough in stock. All of it is taken off.'
    case 'unsure':
      return line.unit && line.have !== null
        ? `${formatAmount(line.have, line.unit, units)} in stock, and more in a unit that doesn’t convert. Only the ${formatAmount(line.have, line.unit, units)} is taken off.`
        : null
    case 'check':
      return 'Several items fit. Check this is the right one.'
    default:
      return line.amount === null && line.productId
        ? 'No amount in the recipe. Enter one below, or nothing is taken off.'
        : null
  }
}

/**
 * The second step of logging a cook: each ingredient with the item it will come
 * off and how much. Nothing is subtracted until "Confirm"; lines can be changed or skipped.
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
  const [changes, setChanges] = useState<Record<number, LineChange | undefined>>({})
  const [error, setError] = useState<string | null>(null)
  const { busy, run } = useOneAtATime()

  const lines = useMemo(
    () => planCook(recipe, batches, units, matches, changes, staples),
    [recipe, batches, units, matches, changes, staples],
  )
  // Every in-stock product, once, for the pickers.
  const products = useMemo(() => {
    const byId = new Map<string, string>()
    for (const b of batches) if (b.quantity > 0) byId.set(b.productId, b.product.name)
    return [...byId].sort((a, b) => a[1].localeCompare(b[1]))
  }, [batches])

  function change(index: number, next: LineChange) {
    setChanges((c) => ({ ...c, [index]: { ...c[index], ...next } }))
  }

  function skipAll() {
    const everySkipped = lines.every((l) => l.skipped)
    setChanges((c) =>
      Object.fromEntries(
        lines.map((_, i) => [
          i,
          { ...c[i], skip: !everySkipped, ...(everySkipped ? {} : { override: undefined }) },
        ]),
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

  /** The unit's name for labels, such as "cups" or "g". */
  function unitLabel(code: string) {
    return units.find((u) => u.code === code)?.label ?? code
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

  return (
    <section className="item-form cook-confirm" aria-label="Confirm ingredients">
      <h2>Take off the pantry</h2>
      <p className="hint">
        Check what comes off. Nothing changes until you confirm, and skipped lines stay as they are.
      </p>
      {lines.length === 0 && <p className="empty">This recipe has no ingredients.</p>}
      <ul className="cook-lines">
        {lines.map((line, index) => {
          const note = lineNote(line, units)
          const needsAmount = !line.skipped && line.productId && line.amount === null
          return (
            <li key={index} className={line.flag ? `line-${line.flag}` : undefined}>
              <label>
                {line.ingredient.amount !== null && line.ingredient.unit
                  ? `${formatAmount(line.ingredient.amount, line.ingredient.unit, units)} `
                  : line.ingredient.amount !== null
                    ? `${line.ingredient.amount} `
                    : ''}
                {line.ingredient.name}
                <select
                  value={line.skipped ? SKIP : (line.productId ?? SKIP)}
                  onChange={(e) =>
                    e.target.value === SKIP
                      ? change(index, { skip: true, override: undefined })
                      : change(index, {
                          skip: false,
                          productId: e.target.value,
                          override: undefined,
                        })
                  }
                >
                  <option value={SKIP}>Skip this one</option>
                  {products.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              {!line.skipped && line.amount !== null && line.unit && (
                <span className="meta">
                  Takes off {formatAmount(line.amount, line.unit, units)}
                </span>
              )}
              {needsAmount && (
                <AmountField
                  key={line.productId}
                  name={line.ingredient.name}
                  unit={unitLabel(overrideUnit(line))}
                  onChange={(amount) =>
                    change(index, {
                      override: amount ? { amount, unit: overrideUnit(line) } : undefined,
                    })
                  }
                />
              )}
              {line.expiredOn && (
                <p className="expired-note">
                  {describeExpiry(line.expiredOn)}. Skip it if you used something else.
                </p>
              )}
              {note && <p className="hint">{note}</p>}
            </li>
          )
        })}
      </ul>
      <ErrorMessage>{error}</ErrorMessage>
      <div className="actions sheet-footer">
        <button type="button" className="primary" disabled={busy} onClick={() => void confirm()}>
          Confirm and save cook
        </button>
        <button type="button" disabled={busy} onClick={skipAll}>
          {lines.length > 0 && lines.every((l) => l.skipped) ? 'Undo skip all' : 'Skip all'}
        </button>
        <button type="button" disabled={busy} onClick={onBack}>
          Back
        </button>
      </div>
    </section>
  )
}
