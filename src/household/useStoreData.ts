import { useCallback, useEffect, useRef, useState } from 'react'
import { onAppFocus } from './onAppFocus'
import { errorText } from '../lib/errorText'

/** How long to gather live sync events, which come one per changed row, into one reload. */
const RELOAD_DELAY_MS = 250

/**
 * Loads a store's data and keeps it in step with other devices: it loads again after each change
 * made here, on live sync events, and when the app comes back into view (live sync misses what
 * happens while a phone is asleep). `load` must stay the same function between renders.
 */
export function useStoreData<T>(
  store: { subscribe?(onChange: () => void): () => void },
  load: () => Promise<T>,
  empty: T,
) {
  const [data, setData] = useState(empty)
  const [loading, setLoading] = useState(true)
  // Kept apart, so a reload that works doesn't hide that the last change failed.
  const [loadError, setLoadError] = useState<string | null>(null)
  const [changeError, setChangeError] = useState<string | null>(null)

  // A load may only update state if no newer one already has, so a slow older one can't overwrite
  // it. Loads still under way don't count: if the newer one fails, the older one's data is wanted.
  const started = useRef(0)
  const shown = useRef(0)
  const loaded = useRef(false)
  const startLoad = useCallback(
    (background: boolean) => {
      const request = ++started.current
      return load().then(
        (next) => {
          if (request < shown.current) return
          shown.current = request
          loaded.current = true
          setData(next)
          setLoadError(null)
          setLoading(false)
        },
        (err: unknown) => {
          if (request < shown.current) return
          // Nobody asked for a background load, so a failed one keeps the last good screen.
          if (!background || !loaded.current) setLoadError(errorText(err))
          setLoading(false)
        },
      )
    },
    [load],
  )
  const reload = useCallback(() => startLoad(false), [startLoad])

  useEffect(() => {
    // Drops any load from a store used before this one.
    shown.current = ++started.current
    void reload()
    let timer: ReturnType<typeof setTimeout> | undefined
    const reloadSoon = () => {
      timer ??= setTimeout(() => {
        timer = undefined
        void startLoad(true)
      }, RELOAD_DELAY_MS)
    }
    const stopSync = store.subscribe?.(reloadSoon)
    const stopFocus = onAppFocus(reloadSoon)
    return () => {
      clearTimeout(timer)
      stopSync?.()
      stopFocus()
    }
  }, [store, reload, startLoad])

  /** Forgets a failed change or reload. A failed first load stays, as there is nothing else to show. */
  const clearError = useCallback(() => {
    setChangeError(null)
    if (loaded.current) setLoadError(null)
  }, [])

  /** Runs a change, reloads, and reports whether it worked. */
  const run = useCallback(
    async (change: () => Promise<unknown>) => {
      // Taking the last error away first means the same one again is seen and read out as new.
      clearError()
      try {
        await change()
        await reload()
        return true
      } catch (err) {
        // Reload so the screen shows the current data, which may have changed under the person.
        await reload()
        setChangeError(errorText(err))
        return false
      }
    },
    [reload, clearError],
  )

  return {
    data,
    loading,
    error: changeError ?? loadError,
    clearError,
    reload,
    /** Loads again after the first load failed, showing Loading. */
    retry: () => {
      setLoading(true)
      void reload()
    },
    run,
  }
}
