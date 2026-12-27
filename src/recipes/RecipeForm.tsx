import { useEffect, useState, type FormEvent } from 'react'
import type { Unit } from '@shelftotable/core/inventory/types'
import { amountToSave } from '@shelftotable/core/recipes/format'
import { UnitSelect } from '../ui/UnitSelect'
import type { Recipe, RecipeInput } from '@shelftotable/core/recipes/types'
import { ErrorMessage } from '../ui/ErrorMessage'
import { GrowingInput } from '../ui/GrowingInput'
import { PhotoViewer } from './PhotoViewer'
import { useOneAtATime } from '../ui/useOneAtATime'

interface IngredientDraft {
  key: number
  amount: string
  unit: string
  name: string
  note: string
}

/**
 * What would be lost by closing the form: typing in a blank new recipe ('new') or in one that
 * started filled in ('changed'), or a recipe read from a link or photo that isn't saved yet ('imported').
 */
export type UnsavedRecipe = 'new' | 'changed' | 'imported'

interface Props {
  units: Unit[]
  /** The recipe being edited; leave out to add a new one. */
  initial?: Recipe
  /** A recipe read from a link or photo, to check and save as a new one. */
  imported?: RecipeInput
  /** A recipe Claude wrote, to check and save as a new one. */
  idea?: RecipeInput
  onSubmit: (input: RecipeInput) => void | Promise<void>
  /** Why the last save or delete failed. */
  saveError: string | null
  onCancel: () => void
  onDelete?: () => void
  /** Told when there starts or stops being something to lose; null when there's nothing. */
  onUnsaved?: (unsaved: UnsavedRecipe | null) => void
}

let nextKey = 0
const draft = (i?: RecipeInput['ingredients'][number]): IngredientDraft => ({
  key: nextKey++,
  amount: i?.amount === null || i?.amount === undefined ? '' : String(i.amount),
  unit: i?.unit ?? '',
  name: i?.name ?? '',
  note: i?.note ?? '',
})

/** An untouched row, which isn't saved. */
const isBlank = (row: IngredientDraft) =>
  !row.name.trim() && !row.amount.trim() && !row.unit && !row.note.trim()

/** The form's contents as text, to tell whether anything was changed. */
const contents = (title: string, ingredients: IngredientDraft[], steps: string) =>
  JSON.stringify([
    title,
    ingredients
      .filter((row) => !isBlank(row))
      .map(({ amount, unit, name, note }) => [amount, unit, name, note]),
    steps,
  ])

export function RecipeForm({
  units,
  initial,
  imported,
  idea,
  onSubmit,
  saveError,
  onCancel,
  onDelete,
  onUnsaved,
}: Props) {
  const start = initial ?? imported ?? idea
  const [title, setTitle] = useState(start?.title ?? '')
  const [ingredients, setIngredients] = useState<IngredientDraft[]>(() =>
    start?.ingredients.length ? start.ingredients.map(draft) : [draft(), draft()],
  )
  const [steps, setSteps] = useState(start?.steps.join('\n') ?? '')
  const [error, setError] = useState<string | null>(null)
  const [viewing, setViewing] = useState(false)
  const { busy: saving, run } = useOneAtATime()

  const now = contents(title, ingredients, steps)
  const [before] = useState(now)
  const unsaved = now !== before ? (start ? 'changed' : 'new') : imported ? 'imported' : null
  useEffect(() => {
    onUnsaved?.(unsaved)
    return () => onUnsaved?.(null)
  }, [onUnsaved, unsaved])

  const change = (key: number, patch: Partial<IngredientDraft>) =>
    setIngredients((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row)))

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!title.trim()) return setError('Enter a title.')
    // A row with only an amount, unit or note is missing its name, not empty.
    const unnamed = ingredients.findIndex((row) => !isBlank(row) && !row.name.trim())
    if (unnamed !== -1) return setError(`Enter a name for ingredient ${unnamed + 1}, or remove it.`)
    const filled = ingredients.filter((row) => !isBlank(row))
    for (const row of filled) {
      if (Number.isNaN(amountToSave(row.amount)))
        return setError(`Enter an amount above 0 for ${row.name.trim()}, or leave it empty.`)
      if (row.unit && !row.amount.trim())
        return setError(`Enter an amount for ${row.name.trim()}, or clear its unit.`)
    }
    setError(null)
    await run(async () =>
      onSubmit({
        title,
        steps: steps.split('\n'),
        ingredients: filled.map((row) => ({
          name: row.name,
          amount: amountToSave(row.amount),
          unit: row.unit || null,
          note: row.note || null,
        })),
        sourceUrl: imported?.sourceUrl,
        photo: imported?.photo,
      }),
    )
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
      {imported?.photo && (
        <>
          <button type="button" className="photo-card" onClick={() => setViewing(true)}>
            <img src={imported.photo} alt="" />
            <span>
              <span className="photo-card-title">View photo</span>
              <span className="hint">Compare the amounts and steps with it before you save.</span>
            </span>
          </button>
          <p className="hint">
            Cups and ounces are changed to metric, so those amounts won’t match the photo.
          </p>
        </>
      )}
      {imported && !imported.photo && (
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
            <GrowingInput
              className="ingredient-name"
              label={`Ingredient ${index + 1}`}
              placeholder="flour"
              value={row.name}
              onChange={(name) => change(row.key, { name })}
            />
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
            <GrowingInput
              className="ingredient-note"
              label={`Note ${index + 1}`}
              placeholder="note (optional)"
              value={row.note}
              onChange={(note) => change(row.key, { note })}
            />
            <button
              type="button"
              className="ingredient-remove"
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

      <ErrorMessage>{error ?? saveError}</ErrorMessage>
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
      {viewing && imported?.photo && (
        <PhotoViewer
          title={title.trim() || 'Recipe photo'}
          src={imported.photo}
          onClose={() => setViewing(false)}
        />
      )}
    </form>
  )
}
