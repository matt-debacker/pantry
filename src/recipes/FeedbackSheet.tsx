import { useState } from 'react'
import {
  FEEDBACK_REASONS,
  type Feedback,
  type FeedbackReason,
} from '@shelftotable/core/recipes/feedback'
import { ErrorMessage } from '../ui/ErrorMessage'
import { Icon } from '../ui/icons'
import { Sheet } from '../ui/Sheet'
import { useOneAtATime } from '../ui/useOneAtATime'

export interface SheetActions {
  /** Opens "Log a cook"; left out for an idea, which has no recipe to log yet. */
  onCooked?: () => void
  /** Saves more or less like this, or takes it back (null). Resolves to whether it was saved. */
  onMark: (kind: 'up' | 'down' | null, reason: FeedbackReason | null) => Promise<boolean>
  onNotTonight: () => Promise<boolean>
}

interface Props extends SheetActions {
  title: string
  /** What stands now. */
  mark?: Feedback
  onClose: () => void
}

/** What the household can say about one suggestion. */
export function FeedbackSheet({ title, mark, onCooked, onMark, onNotTonight, onClose }: Props) {
  const [failed, setFailed] = useState(false)
  const { busy, run } = useOneAtATime()

  const save = (action: () => Promise<boolean>, done?: () => void) =>
    run(async () => {
      setFailed(false)
      if (await action()) done?.()
      else setFailed(true)
    })

  const option = (kind: 'up' | 'down', label: string) => (
    <button
      type="button"
      className="feedback-option"
      aria-pressed={mark?.kind === kind}
      disabled={busy}
      // Tapping the picked one takes it back.
      onClick={() => void save(() => onMark(mark?.kind === kind ? null : kind, null))}
    >
      {label}
      {mark?.kind === kind && <Icon name="check" size={20} />}
    </button>
  )

  return (
    <Sheet label={title} onClose={onClose} className="feedback-sheet">
      <h2>{title}</h2>
      {onCooked && (
        <button type="button" className="feedback-option" onClick={onCooked}>
          <span>
            Cooked it<span className="feedback-hint">Log it and take food off the pantry</span>
          </span>
        </button>
      )}
      {option('up', 'More like this')}
      {option('down', 'Less like this')}
      {mark?.kind === 'down' && (
        <div className="feedback-why">
          <p className="hint">Why? (optional)</p>
          <div role="group" aria-label="Why less like this" className="reasons">
            {FEEDBACK_REASONS.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={mark.reason === value}
                disabled={busy}
                onClick={() =>
                  void save(() => onMark('down', mark.reason === value ? null : value))
                }
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
      <button
        type="button"
        className="feedback-option"
        disabled={busy}
        onClick={() => void save(onNotTonight, onClose)}
      >
        <span>
          Not tonight<span className="feedback-hint">Hide until tomorrow</span>
        </span>
      </button>
      {!onCooked && <p className="hint">Save the recipe first to log that you cooked it.</p>}
      <ErrorMessage>{failed ? 'Couldn’t save that. Try again.' : null}</ErrorMessage>
    </Sheet>
  )
}
