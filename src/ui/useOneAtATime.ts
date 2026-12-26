import { useCallback, useRef, useState } from 'react'

/**
 * Keeps a double tap from doing something twice. `run` starts an action unless one is already
 * running, and gives its result, or undefined when it didn't start. `busy` is for disabling buttons.
 */
export function useOneAtATime() {
  // The ref blocks a second tap that lands before the disabled button renders.
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const run = useCallback(async <T>(action: () => Promise<T>): Promise<T | undefined> => {
    if (running.current) return undefined
    running.current = true
    setBusy(true)
    try {
      return await action()
    } finally {
      running.current = false
      setBusy(false)
    }
  }, [])
  return { busy, run }
}
