import { useCallback, useState } from 'react'
import { errorText } from '../lib/errorText'
import { useOneAtATime } from './useOneAtATime'

/**
 * The busy and error state of a screen whose buttons call the server. `attempt` runs one action at
 * a time and says whether it worked; when it fails, `error` is its message, or `fallback`.
 */
export function useAttempt() {
  const { busy, run } = useOneAtATime()
  const [error, setError] = useState<string | null>(null)
  const attempt = useCallback(
    async (action: () => Promise<unknown>, fallback: string): Promise<boolean> => {
      const worked = await run(async () => {
        setError(null)
        try {
          await action()
          return true
        } catch (err) {
          setError(errorText(err, fallback))
          return false
        }
      })
      return worked ?? false
    },
    [run],
  )
  return { busy, error, setError, attempt }
}
