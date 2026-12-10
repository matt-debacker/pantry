import { useRef, useState, type FormEvent } from 'react'
import { UNIT_GROUPS } from '../inventory/reference'
import type { Unit } from '../inventory/types'
import { parseAmount } from './format'
import type { Recipe, RecipeInput } from './types'

interface IngredientDraft {
  key: number
  amount: string
  unit: string
  name: string
  note: string
}

interface Props {
  units: Unit[]
  /** The recipe being edited; leave out to add a new one. */
  initial?: Recipe
  onSubmit: (input: RecipeInput) => void | Promise<void>
  onCancel: () => void
  onDelete?: () => void
}

let nextKey = 0
const draft = (i?: Recipe['ingredients'][number]): IngredientDraft => ({
  key: nextKey++,
  amount: i?.amount === null || i?.amount === undefined ? '' : String(i.amount),
  unit: i?.unit ?? '',
  name: i?.name ?? '',
  note: i?.note ?? '',
})

export function RecipeForm({ units, initial, onSubmit, onCancel, onDelete }: Props) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [ingredients, setIngredients] = useState<IngredientDraft[]>(() =>
    initial?.ingredients.length ? initial.ingredients.map(draft) : [draft(), draft()],
  )
  const [steps, setSteps] = useState(initial?.steps.join('\n') ?? '')
  const [error, setError] = useState<string | null>(null)
  // Stops a double tap from saving a new recipe twice. The ref blocks at once;
  // the state disables the button.
  const savingRef = useRef(false)
  const [saving, setSaving] = useState(false)

  const change = (key: number, patch: Partial<IngredientDraft>) =>
    setIngredients((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row)))

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (savingRef.current) return
    if (!title.trim()) return setError('Enter a title.')
    // A row with only an amount, unit or note is missing its name, not empty.
    const blank = (row: IngredientDraft) =>
      !row.name.trim() && !row.amount.trim() && !row.unit && !row.note.trim()
    const unnamed = ingredients.findIndex((row) => !blank(row) && !row.name.trim())
    if (unnamed !== -1) return setError(`Enter a name for ingredient ${unnamed + 1}, or remove it.`)
    const filled = ingredients.filter((row) => !blank(row))
    for (const row of filled) {
      // Checked as saved: rounded to 3 decimals, like the database column.
      const amount = Math.round(parseAmount(row.amount) * 1000) / 1000
      if (row.amount.trim() && !(Number.isFinite(amount) && amount > 0))
        return setError(`Enter an amount above 0 for ${row.name.trim()}, or leave it empty.`)
      if (row.unit && !row.amount.trim())
        return setError(`Enter an amount for ${row.name.trim()}, or clear its unit.`)
    }
    setError(null)
    savingRef.current = true
    setSaving(true)
    try {
      await onSubmit({
        title,
        steps: steps.split('\n'),
        ingredients: filled.map((row) => ({
          name: row.name,
          amount: row.amount.trim() ? Math.round(parseAmount(row.amount) * 1000) / 1000 : null,
          unit: row.unit || null,
          note: row.note || null,
        })),
      })
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  const heading = initial ? `Edit ${initial.title}` : 'New recipe'

  return (
    <form className="item-form recipe-form" onSubmit={submit} aria-label={heading} noValidate>
      <h2>{heading}</h2>
      <label>
        Title
        <input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus required />
      </label>

      <fieldset className="ingredients">
        <legend>Ingredients</legend>
        {ingredients.map((row, index) => (
          <div className="ingredient-row" key={row.key}>
            <input
              aria-label={`Amount ${index + 1}`}
              inputMode="decimal"
              placeholder="2"
              value={row.amount}
              onChange={(e) => change(row.key, { amount: e.target.value })}
            />
            <select
              aria-label={`Unit ${index + 1}`}
              value={row.unit}
              onChange={(e) => change(row.key, { unit: e.target.value })}
            >
              <option value="">no unit</option>
              {UNIT_GROUPS.map((group) => (
                <optgroup key={group.dimension} label={group.label}>
                  {units
                    .filter((u) => u.dimension === group.dimension)
                    .map((u) => (
                      <option key={u.code} value={u.code}>
                        {u.label}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
            <input
              aria-label={`Ingredient ${index + 1}`}
              placeholder="flour"
              value={row.name}
              onChange={(e) => change(row.key, { name: e.target.value })}
            />
            <input
              aria-label={`Note ${index + 1}`}
              placeholder="note (optional)"
              value={row.note}
              onChange={(e) => change(row.key, { note: e.target.value })}
            />
            <button
              type="button"
              aria-label={`Remove ingredient ${index + 1}`}
              onClick={() => setIngredients((rows) => rows.filter((r) => r.key !== row.key))}
            >
              ✕
            </button>
          </div>
        ))}
        <button type="button" onClick={() => setIngredients((rows) => [...rows, draft()])}>
          Add ingredient
        </button>
      </fieldset>

      <label>
        Steps, one per line
        <textarea rows={6} value={steps} onChange={(e) => setSteps(e.target.value)} />
      </label>

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="submit" className="primary" disabled={saving}>
          Save recipe
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        {onDelete && (
          <button type="button" className="danger" onClick={onDelete}>
            Delete recipe
          </button>
        )}
      </div>
    </form>
  )
}
