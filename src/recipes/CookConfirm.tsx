import { useMemo, useRef, useState } from 'react'
import { formatAmount } from '../inventory/reference'
import type { StockedBatch, Unit } from '../inventory/types'
import { cookUses, planCook, type LineChange, type PlanLine } from './matching'
import type { CookUse, IngredientMatch, Recipe } from './types'

interface Props {
  recipe: Recipe
  batches: StockedBatch[]
  units: Unit[]
  matches: IngredientMatch[]
  onConfirm: (uses: CookUse[]) => void | Promise<void>
  onBack: () => void
}

const SKIP = ''

/** What to tell the person about one line, or null when it needs no comment. */
function lineNote(line: PlanLine, units: Unit[]): string | null {
  if (line.skipped) return 'Skipped: nothing is taken off.'
  switch (line.flag) {
    case 'missing':
      return 'Nothing in stock matches. Pick an item, or skip it.'
    case 'unconvertible':
      return 'This unit doesn’t convert to what’s in stock. Enter an amount below, or nothing is taken off.'
    case 'short':
      return line.unit && line.have !== null && line.ingredient.amount !== null
        ? `Only ${formatAmount(line.have, line.unit, units)} of ${formatAmount(line.amount ?? 0, line.unit, units)} in stock. All of it is taken off.`
        : 'Not enough in stock. All of it is taken off.'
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
export function CookConfirm({ recipe, batches, units, matches, onConfirm, onBack }: Props) {
  const [changes, setChanges] = useState<Record<number, LineChange | undefined>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)

  const lines = useMemo(
    () => planCook(recipe, batches, units, matches, changes),
    [recipe, batches, units, matches, changes],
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
      Object.fromEntries(lines.map((_, i) => [i, { ...c[i], skip: !everySkipped }])),
    )
  }

  /** The unit an override is entered in: the unit of the chosen product's soonest batch. */
  function overrideUnit(line: PlanLine) {
    return batches.find((b) => b.productId === line.productId && b.quantity > 0)?.unit ?? 'count'
  }

  async function confirm() {
    if (saving.current) return
    saving.current = true
    setBusy(true)
    setError(null)
    try {
      await onConfirm(cookUses(lines))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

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
                      ? change(index, { skip: true })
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
                <label>
                  Amount to take off ({formatAmount(1, overrideUnit(line), units).slice(2)})
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    aria-label={`Amount to take off for ${line.ingredient.name}`}
                    onChange={(e) => {
                      const amount = Number(e.target.value)
                      change(index, {
                        override:
                          e.target.value && amount > 0
                            ? { amount, unit: overrideUnit(line) }
                            : undefined,
                      })
                    }}
                  />
                </label>
              )}
              {note && <p className="hint">{note}</p>}
            </li>
          )
        })}
      </ul>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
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
