import { platform } from '../platform'
import { useEffect, useState } from 'react'
import {
  isThisBrowserSubscribed,
  pushSupport,
  subscribeThisBrowser,
  type PushSupport,
} from './browserPush'
import type { DigestClient, DigestSettings } from '@shelftotable/core/digest/digestClient'

const HOURS = Array.from({ length: 24 }, (_, hour) => hour)

const hourLabel = (hour: number) =>
  new Date(2000, 0, 1, hour).toLocaleTimeString(undefined, { hour: 'numeric' })

const localTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

const message = (err: unknown, fallback: string) =>
  err instanceof Error && err.message ? err.message : fallback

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
  const [subscribedHere, setSubscribedHere] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    client.settings().then(
      (saved) =>
        active && setSettings(saved ?? { enabled: false, sendHour: 8, timeZone: localTimeZone() }),
      (err: unknown) => active && setError(message(err, 'Could not load your digest settings')),
    )
    // If the browser can't say, offering "Also notify this device" is harmless:
    // signing up again reuses its subscription.
    if (support === 'ready')
      void isThisBrowserSubscribed()
        .catch(() => false)
        .then((on) => active && setSubscribedHere(on))
    return () => {
      active = false
    }
  }, [client, support, attempt])

  if (!settings) {
    return (
      <section className="digest">
        <h3>Daily expiry digest</h3>
        {error && (
          <>
            <p role="alert" className="error">
              {error}
            </p>
            <button type="button" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </button>
          </>
        )}
      </section>
    )
  }

  async function subscribeHere() {
    if (platform.nativePush) await client.saveDeviceToken(await platform.nativePush.register())
    else await client.savePushSubscription(await subscribeThisBrowser())
    setSubscribedHere(true)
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
      setError(message(err, 'Could not save your digest settings'))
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
        One notification a day listing food that expires in the next 3 days and anything already
        expired. Nothing is sent on days with nothing to report.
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
      {settings.enabled && canSubscribe && !subscribedHere && (
        <button type="button" disabled={busy} onClick={turnOn}>
          Also notify this device
        </button>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {status && <p role="status">{status}</p>}
    </section>
  )
}
