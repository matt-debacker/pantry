import { useCallback, useMemo, useRef } from 'react'

export interface DigestTaps {
  /** A digest push was tapped. */
  tap: () => void
  /**
   * Calls back on each tap, and at once for one that came before anyone listened, as when the tap
   * started the app. Returns a function that stops listening.
   */
  listen: (handler: () => void) => () => void
}

/** Carries a tapped daily digest to the tabs, which may not be on screen yet. */
export function useDigestTaps(): DigestTaps {
  const waiting = useRef(false)
  const listener = useRef<(() => void) | null>(null)
  const tap = useCallback(() => {
    if (listener.current) listener.current()
    else waiting.current = true
  }, [])
  const listen = useCallback((handler: () => void) => {
    listener.current = handler
    if (waiting.current) {
      waiting.current = false
      handler()
    }
    return () => {
      listener.current = null
    }
  }, [])
  return useMemo(() => ({ tap, listen }), [tap, listen])
}
