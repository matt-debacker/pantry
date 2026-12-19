import { platform } from '../platform'
import type { BrowserPushSubscription } from '@shelftotable/core/digest/digestClient'

/**
 * Whether this browser can get the digest:
 * - `ready`: push works here.
 * - `install`: an iPhone or iPad that only allows push once Shelf To Table is on the Home Screen.
 * - `unsupported`: no web push in this browser.
 * - `unconfigured`: the app was built without a VAPID public key.
 */
export type PushSupport = 'ready' | 'install' | 'unsupported' | 'unconfigured'

const vapidPublicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY ?? ''

export function pushSupport(publicKey = vapidPublicKey): PushSupport {
  // The iOS app uses the phone's own push service, which needs no key or Home Screen install.
  if (platform.nativePush) return 'ready'
  if (!publicKey) return 'unconfigured'
  const hasPush = 'serviceWorker' in navigator && 'PushManager' in window
  if (platform.isAppleMobile() && !platform.isInstalled()) return 'install'
  return hasPush && 'Notification' in window ? 'ready' : 'unsupported'
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
}

/** Thrown when the person (or their browser settings) said no to notifications. */
export class NotificationsBlockedError extends Error {
  constructor() {
    super(
      "Notifications are blocked for Shelf To Table. Allow them in your browser's site settings, then try again.",
    )
  }
}

const SERVICE_WORKER_WAIT_MS = 10_000

/** The service worker, or an error when there is none (the dev server runs without one). */
function readyServiceWorker(): Promise<ServiceWorkerRegistration> {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) =>
      setTimeout(
        () =>
          reject(new Error('Notifications need the app to finish loading. Reload and try again.')),
        SERVICE_WORKER_WAIT_MS,
      ),
    ),
  ])
}

function sameKey(key: ArrayBuffer | null | undefined, expected: Uint8Array): boolean {
  if (!key) return false
  const bytes = new Uint8Array(key)
  return bytes.length === expected.length && bytes.every((byte, i) => byte === expected[i])
}

/**
 * Asks to show notifications and subscribes this browser. Call it straight from
 * a tap, since browsers only show the permission prompt for one.
 */
export async function subscribeThisBrowser(
  publicKey = vapidPublicKey,
): Promise<BrowserPushSubscription> {
  // Decode first, so a bad key fails before the one-time permission prompt.
  const applicationServerKey = fromBase64Url(publicKey)
  if ((await Notification.requestPermission()) !== 'granted') throw new NotificationsBlockedError()
  const registration = await readyServiceWorker()
  let subscription = await registration.pushManager.getSubscription()
  // A subscription made with an older key can't receive the digest any more.
  if (subscription && !sameKey(subscription.options?.applicationServerKey, applicationServerKey)) {
    await subscription.unsubscribe()
    subscription = null
  }
  subscription ??= await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey,
  })
  const { endpoint, keys } = subscription.toJSON()
  if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error('The browser gave no push address')
  return { endpoint, p256dh: keys.p256dh, auth: keys.auth }
}

/** Whether this browser already shows Shelf To Table's notifications. */
export async function isThisBrowserSubscribed(): Promise<boolean> {
  if (platform.nativePush) return platform.nativePush.isEnabled()
  if (!('Notification' in window) || !('serviceWorker' in navigator)) return false
  if (Notification.permission !== 'granted') return false
  const registration = await navigator.serviceWorker.getRegistration()
  return Boolean(await registration?.pushManager.getSubscription())
}
