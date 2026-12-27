import { useId, useState, type FormEvent } from 'react'
import { toISODate } from '@shelftotable/core/inventory/dates'
import type { CookInput } from '@shelftotable/core/recipes/types'
import { TIER_NAMES, TIER_RATINGS, TIERS, tierOf } from '@shelftotable/core/recipes/tiers'
import { ErrorMessage } from '../ui/ErrorMessage'
import { Icon } from '../ui/icons'
import { TIER_ICONS } from './tierIcons'

interface Props {
  recipeId: string
  /** What was entered before, when coming back from the next step. */
  initial: CookInput | null
  onNext: (input: CookInput) => void
  onCancel: () => void
}

/** First step of logging a cook: the date (today by default), an optional tier and notes. */
export function CookForm({ recipeId, initial, onNext, onCancel }: Props) {
  const [cookedOn, setCookedOn] = useState(() => initial?.cookedOn ?? toISODate(new Date()))
  const [rating, setRating] = useState<number | null>(initial?.rating ?? null)
  const picked = tierOf(rating)
  const hintId = useId()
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
      <fieldset className="turnout" aria-describedby={hintId}>
        <legend>
          How did it turn out? <span className="optional">(optional)</span>
        </legend>
        <div className="tier-options">
          {TIERS.map((tier) => (
            <button
              key={tier}
              type="button"
              className={`tier-option tier-${tier}`}
              aria-pressed={picked === tier}
              // Tapping the picked one clears it.
              onClick={() => setRating(picked === tier ? null : TIER_RATINGS[tier])}
            >
              <Icon name={TIER_ICONS[tier]} size={26} />
              {TIER_NAMES[tier]}
            </button>
          ))}
        </div>
        <p className="hint" id={hintId}>
          The recipe shows your most recent pick.
        </p>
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
