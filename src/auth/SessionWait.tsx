import { useEffect, useState } from 'react'
import { connectionMessage } from '@shelftotable/core/lib/connection'
import { platform } from '../platform'
import { ErrorMessage } from '../ui/ErrorMessage'
import { LoadingOrRetry } from '../ui/LoadingOrRetry'

/** Long enough that an ordinary start, which takes a few milliseconds, never flashes a message. */
const QUIET_MS = 500
/** How long to wait on a poor connection before offering to try again. */
const PATIENCE_MS = 8000

/**
 * Shown while a saved sign-in can't be renewed yet. Supabase renews an expired one before the app
 * can use it, and keeps trying for about 25 seconds with no connection. Without a saved sign-in
 * there is nothing to renew, so a signed-out person never waits here.
 */
export function SessionWait({ failed }: { failed: boolean }) {
  const [waited, setWaited] = useState<'moment' | 'while' | 'long'>('moment')
  const [offline, setOffline] = useState(() => !navigator.onLine)

  useEffect(() => {
    const quiet = setTimeout(() => setWaited('while'), QUIET_MS)
    const patience = setTimeout(() => setWaited('long'), PATIENCE_MS)
    const goOffline = () => setOffline(true)
    window.addEventListener('offline', goOffline)
    // Supabase would sit out the rest of its wait between tries, so start afresh instead.
    window.addEventListener('online', platform.restart)
    return () => {
      clearTimeout(quiet)
      clearTimeout(patience)
      window.removeEventListener('offline', goOffline)
      window.removeEventListener('online', platform.restart)
    }
  }, [])

  if (waited === 'moment' && !failed) return null
  const stuck = failed || offline || waited === 'long'
  return (
    <div className="auth">
      <LoadingOrRetry
        loading={!stuck}
        error={stuck && <ErrorMessage>{connectionMessage()}</ErrorMessage>}
        onRetry={platform.restart}
      />
    </div>
  )
}
