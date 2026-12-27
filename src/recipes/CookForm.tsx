import { useState, type FormEvent } from 'react'
import { toISODate } from '@shelftotable/core/inventory/dates'
import type { CookInput } from '@shelftotable/core/recipes/types'
import { ErrorMessage } from '../ui/ErrorMessage'

interface Props {
  recipeId: string
  /** What was entered before, when coming back from the next step. */
  initial: CookInput | null
  onNext: (input: CookInput) => void
  onCancel: () => void
}

/** First step of logging a cook: the date (today by default), an optional 1 to 5 rating and notes. */
export function CookForm({ recipeId, initial, onNext, onCancel }: Props) {
  const [cookedOn, setCookedOn] = useState(() => initial?.cookedOn ?? toISODate(new Date()))
  const [rating, setRating] = useState<number | null>(initial?.rating ?? null)
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [error, setError] = useState<string | null>(null)
  function submit(event: FormEvent) {
    event.preventDefault()
    if (!cookedOn) return setError('Pick the date you cooked it.')
    setError(null)
    onNext({ recipeId, cookedOn, rating, notes: notes || null })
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
      <p className="hint">Next, you’ll check which ingredients come off the pantry.</p>
      <ErrorMessage>{error}</ErrorMessage>
      <div className="actions sheet-footer">
        <button type="submit" className="primary">
          Next
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
