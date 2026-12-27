import { useEffect, useState } from 'react'
import { registerPhone } from './registerPhone'
import type { DigestClient, DigestSettings } from '@shelftotable/core/digest/digestClient'
import { ErrorMessage } from '../ui/ErrorMessage'
import { errorText } from '../lib/errorText'

const HOURS = Array.from({ length: 24 }, (_, hour) => hour)

const hourLabel = (hour: number) =>
  new Date(2000, 0, 1, hour).toLocaleTimeString(undefined, { hour: 'numeric' })

const localTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

/** The signed-in member's daily expiry digest: on or off, and when it arrives. */
export function DigestSettingsSection({ client }: { client: DigestClient }) {
  const [settings, setSettings] = useState<DigestSettings | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Why this phone can't get the digest although it is on, such as blocked notifications.
  const [phoneError, setPhoneError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    client.settings().then(
      (saved) =>
        active && setSettings(saved ?? { enabled: false, sendHour: 8, timeZone: localTimeZone() }),
      (err: unknown) => active && setError(errorText(err, 'Could not load your digest settings')),
    )
    return () => {
      active = false
    }
  }, [client, attempt])

  const enabled = settings?.enabled ?? false
  useEffect(() => {
    if (!enabled) return
    let active = true
    let failed = false
    const settle = (message: string | null) => {
      failed = message !== null
      if (active) setPhoneError(message)
    }
    const register = () =>
      void registerPhone(client).then(
        () => settle(null),
        (err: unknown) => settle(errorText(err, 'Could not set up notifications on this phone')),
      )
    // Someone may come back from allowing notifications in the phone's Settings.
    const registerOnReturn = () => {
      if (failed && document.visibilityState === 'visible') register()
    }
    register()
    document.addEventListener('visibilitychange', registerOnReturn)
    return () => {
      active = false
      setPhoneError(null)
      document.removeEventListener('visibilitychange', registerOnReturn)
    }
  }, [client, enabled])

  if (!settings) {
    return (
      <section className="digest">
        <h3>Daily expiry digest</h3>
        {error && (
          <>
            <ErrorMessage>{error}</ErrorMessage>
            <button type="button" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </button>
          </>
        )}
      </section>
    )
  }

  async function save(changes: Partial<DigestSettings>) {
    const next = { ...settings!, ...changes, timeZone: localTimeZone() }
    setBusy(true)
    setError(null)
    setStatus(null)
    try {
      // Turning on needs the phone's permission first.
      if (changes.enabled) await registerPhone(client)
      await client.save(next)
      setSettings(next)
      setStatus(
        next.enabled
          ? `Your digest arrives around ${hourLabel(next.sendHour)}, on days something is expiring.`
          : 'Daily digest turned off.',
      )
    } catch (err) {
      setError(errorText(err, 'Could not save your digest settings'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="digest">
      <h3>Daily expiry digest</h3>
      <p className="hint">
        One notification a day when food has expired or expires in the next 3 days. Tap it, or the
        bell at the top, for the list. Nothing is sent on days with nothing to report.
      </p>
      <div className="digest-row">
        <label className="digest-toggle">
          <input
            type="checkbox"
            checked={settings.enabled}
            disabled={busy}
            onChange={(event) => void save({ enabled: event.target.checked })}
          />
          Send me a daily digest
        </label>
        {settings.enabled && (
          <select
            aria-label="Digest time"
            value={settings.sendHour}
            disabled={busy}
            onChange={(event) => void save({ sendHour: Number(event.target.value) })}
          >
            {HOURS.map((hour) => (
              <option key={hour} value={hour}>
                {hourLabel(hour)}
              </option>
            ))}
          </select>
        )}
      </div>
      <ErrorMessage>{phoneError}</ErrorMessage>
      <ErrorMessage>{error}</ErrorMessage>
      {status && <p role="status">{status}</p>}
    </section>
  )
}
