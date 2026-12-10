import { useRef, useState, type FormEvent } from 'react'
import { toISODate } from '../inventory/dates'
import type { CookInput } from './types'

interface Props {
  recipeId: string
  onSubmit: (input: CookInput) => void | Promise<void>
  onCancel: () => void
}

/** Logs one cook: the date (today by default), an optional 1 to 5 rating and notes. */
export function CookForm({ recipeId, onSubmit, onCancel }: Props) {
  const [cookedOn, setCookedOn] = useState(() => toISODate(new Date()))
  const [rating, setRating] = useState<number | null>(null)
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  // Stops a double tap from logging the same cook twice.
  const saving = useRef(false)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving.current) return
    if (!cookedOn) return setError('Pick the date you cooked it.')
    setError(null)
    saving.current = true
    setBusy(true)
    try {
      await onSubmit({ recipeId, cookedOn, rating, notes: notes || null })
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  return (
    <form className="item-form cook-form" onSubmit={submit} aria-label="Log a cook" noValidate>
      <h2>Log a cook</h2>
      <label>
        Date cooked
        <input type="date" value={cookedOn} onChange={(e) => setCookedOn(e.target.value)} />
      </label>
      <fieldset className="rating">
        <legend>Rating</legend>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            aria-label={`${n} star${n === 1 ? '' : 's'}`}
            aria-pressed={rating === n}
            className={rating !== null && n <= rating ? 'star on' : 'star'}
            // Tapping the current rating clears it.
            onClick={() => setRating((r) => (r === n ? null : n))}
          >
            ★
          </button>
        ))}
      </fieldset>
      <label>
        Notes
        <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <p className="hint">Ingredients aren’t taken off the pantry yet; that comes next.</p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="actions sheet-footer">
        <button type="submit" className="primary" disabled={busy}>
          Save cook
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
