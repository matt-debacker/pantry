import { useRef, useState, type FormEvent } from 'react'
import type { Unit } from '@shelftotable/core/inventory/types'
import { amountToSave } from '@shelftotable/core/recipes/format'
import { UnitSelect } from './UnitSelect'
import type { Recipe, RecipeInput } from '@shelftotable/core/recipes/types'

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
  /** A recipe read from a link, to check and save as a new one. */
  imported?: RecipeInput & { sourceUrl: string }
  /** A recipe Claude wrote, to check and save as a new one. */
  idea?: RecipeInput
  onSubmit: (input: RecipeInput) => void | Promise<void>
  onCancel: () => void
  onDelete?: () => void
}

let nextKey = 0
const draft = (i?: RecipeInput['ingredients'][number]): IngredientDraft => ({
  key: nextKey++,
  amount: i?.amount === null || i?.amount === undefined ? '' : String(i.amount),
  unit: i?.unit ?? '',
  name: i?.name ?? '',
  note: i?.note ?? '',
})

export function RecipeForm({
  units,
  initial,
  imported,
  idea,
  onSubmit,
  onCancel,
  onDelete,
}: Props) {
  const start = initial ?? imported ?? idea
  const [title, setTitle] = useState(start?.title ?? '')
  const [ingredients, setIngredients] = useState<IngredientDraft[]>(() =>
    start?.ingredients.length ? start.ingredients.map(draft) : [draft(), draft()],
  )
  const [steps, setSteps] = useState(start?.steps.join('\n') ?? '')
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
      if (Number.isNaN(amountToSave(row.amount)))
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
          amount: amountToSave(row.amount),
          unit: row.unit || null,
          note: row.note || null,
        })),
        sourceUrl: imported?.sourceUrl,
      })
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  const heading = initial
    ? `Edit ${initial.title}`
    : imported
      ? 'Check the imported recipe'
      : idea
        ? 'Check the new recipe'
        : 'New recipe'

  return (
    <form className="item-form recipe-form" onSubmit={submit} aria-label={heading} noValidate>
      <h2>{heading}</h2>
      {imported && (
        <p className="hint">
          Check the amounts and units. A line the app couldn't split is kept whole in its name.
        </p>
      )}
      {idea && (
        <p className="hint">
          Claude wrote this recipe and nobody has tested it. Check the ingredients for allergies,
          and the amounts and cooking times, before you save it.
        </p>
      )}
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
            <UnitSelect
              label={`Unit ${index + 1}`}
              units={units}
              value={row.unit}
              onChange={(unit) => change(row.key, { unit })}
            />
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
