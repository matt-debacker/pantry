import { useEffect, useState } from 'react'
import { Toast } from './Toast'

/** How long Undo is offered: long enough to notice a mis-tap and reach the button. */
export const UNDO_MS = 8000

interface Offer {
  message: string
  /** Left out when there is nothing to take back, so the message has no button. */
  undo?: () => void
}

/**
 * A short-lived "Removed Carrots. Undo" message. `offer` shows it, replacing any earlier one, and
 * returns a way to withdraw it, for a change that then fails. Render `toast` where the screen keeps
 * its floating messages.
 */
export function useUndo() {
  const [current, setCurrent] = useState<Offer | null>(null)

  useEffect(() => {
    if (!current) return
    const timer = setTimeout(() => setCurrent(null), UNDO_MS)
    return () => clearTimeout(timer)
  }, [current])

  return {
    offer: (message: string, undo?: () => void) => {
      const offered = { message, undo }
      setCurrent(offered)
      return () => setCurrent((now) => (now === offered ? null : now))
    },
    // The live region stays in the page, so screen readers announce what appears in it.
    toast: (
      <div aria-live="polite">
        {current && (
          <Toast className="undo">
            <p>{current.message}</p>
            {current.undo && (
              <button
                type="button"
                className="quiet"
                onClick={() => {
                  setCurrent(null)
                  current.undo?.()
                }}
              >
                Undo
              </button>
            )}
          </Toast>
        )}
      </div>
    ),
  }
}
