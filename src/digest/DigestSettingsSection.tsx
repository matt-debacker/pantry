import { platform } from '../platform'
import { useEffect, useState } from 'react'
import { pushSupport, subscribeThisBrowser, type PushSupport } from './browserPush'
import { registerPhone } from './registerPhone'
import type { DigestClient, DigestSettings } from '@shelftotable/core/digest/digestClient'
import { ErrorMessage } from '../ui/ErrorMessage'
import { errorText } from '../lib/errorText'

const HOURS = Array.from({ length: 24 }, (_, hour) => hour)

const hourLabel = (hour: number) =>
  new Date(2000, 0, 1, hour).toLocaleTimeString(undefined, { hour: 'numeric' })

const localTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

const SUPPORT_NOTES: Record<Exclude<PushSupport, 'ready'>, string> = {
  install:
    'On iPhone and iPad, add Shelf To Table to your Home Screen first: tap Share, then Add to Home Screen. Open Shelf To Table from there to turn this on.',
  unsupported: "This browser can't show notifications. Try Chrome, Edge, Firefox or Safari.",
  unconfigured: "Notifications aren't set up for this copy of Shelf To Table yet.",
}

/** The signed-in member's daily expiry digest: on or off, and when it arrives. */
export function DigestSettingsSection({
  client,
  support = pushSupport(),
}: {
  client: DigestClient
  /** Passed in by tests; the app reads it from the browser. */
  support?: PushSupport
}) {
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

  async function subscribeHere() {
    if (platform.nativePush) await registerPhone(client)
    else await client.savePushSubscription(await subscribeThisBrowser())
  }

  async function save(changes: Partial<DigestSettings>, subscribe: boolean) {
    const next = { ...settings!, ...changes, timeZone: localTimeZone() }
    setBusy(true)
    setError(null)
    setStatus(null)
    try {
      if (subscribe) await subscribeHere()
      await client.save(next)
      setSettings(next)
      setStatus(
        next.enabled
          ? `Your digest arrives around ${hourLabel(next.sendHour)} ${next.timeZone} time, on days something is expiring.`
          : 'Daily digest turned off.',
      )
    } catch (err) {
      setError(errorText(err, 'Could not save your digest settings'))
    } finally {
      setBusy(false)
    }
  }

  const canSubscribe = support === 'ready'
  // Turning on needs this browser's permission first, from the same tap. It
  // always saves this browser, even one already signed up, since someone else
  // may have signed it up; saving again reuses its subscription.
  const turnOn = () => void save({ enabled: true }, canSubscribe)

  return (
    <section className="digest">
      <h3>Daily expiry digest</h3>
      <p className="hint">
        One notification a day when food has expired or expires in the next 3 days. Tap it, or the
        bell at the top, for the list. Nothing is sent on days with nothing to report.
      </p>
      {support !== 'ready' && <p className="notice">{SUPPORT_NOTES[support]}</p>}
      <label className="digest-toggle">
        <input
          type="checkbox"
          checked={settings.enabled}
          disabled={busy || (!settings.enabled && !canSubscribe)}
          onChange={(event) =>
            event.target.checked ? turnOn() : void save({ enabled: false }, false)
          }
        />
        Send me a daily digest
      </label>
      {settings.enabled && (
        <label className="digest-time">
          Time
          <select
            value={settings.sendHour}
            disabled={busy}
            onChange={(event) => void save({ sendHour: Number(event.target.value) }, false)}
          >
            {HOURS.map((hour) => (
              <option key={hour} value={hour}>
                {hourLabel(hour)}
              </option>
            ))}
          </select>
        </label>
      )}
      <ErrorMessage>{phoneError}</ErrorMessage>
      <ErrorMessage>{error}</ErrorMessage>
      {status && <p role="status">{status}</p>}
    </section>
  )
}
