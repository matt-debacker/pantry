import type { BrowserPushSubscription } from './digestClient'

/**
 * Whether this browser can get the digest:
 * - `ready`: push works here.
 * - `install`: an iPhone or iPad that only allows push once Pantry is on the Home Screen.
 * - `unsupported`: no web push in this browser.
 * - `unconfigured`: the app was built without a VAPID public key.
 */
export type PushSupport = 'ready' | 'install' | 'unsupported' | 'unconfigured'

const vapidPublicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY ?? ''

function isAppleMobile(): boolean {
  // iPadOS reports itself as a Mac, but Macs have no touch screen.
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)
  )
}

function isInstalled(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches ?? false
}

export function pushSupport(publicKey = vapidPublicKey): PushSupport {
  if (!publicKey) return 'unconfigured'
  const hasPush = 'serviceWorker' in navigator && 'PushManager' in window
  if (isAppleMobile() && !isInstalled()) return 'install'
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
      "Notifications are blocked for Pantry. Allow them in your browser's site settings, then try again.",
    )
  }
}

/**
 * Asks to show notifications and subscribes this browser. Call it straight from
 * a tap, since browsers only show the permission prompt for one.
 */
export async function subscribeThisBrowser(
  publicKey = vapidPublicKey,
): Promise<BrowserPushSubscription> {
  if ((await Notification.requestPermission()) !== 'granted') throw new NotificationsBlockedError()
  const registration = await navigator.serviceWorker.ready
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: fromBase64Url(publicKey),
    }))
  const { endpoint, keys } = subscription.toJSON()
  if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error('The browser gave no push address')
  return { endpoint, p256dh: keys.p256dh, auth: keys.auth }
}

/** Whether this browser already shows Pantry's notifications. */
export async function isThisBrowserSubscribed(): Promise<boolean> {
  if (Notification.permission !== 'granted') return false
  const registration = await navigator.serviceWorker.getRegistration()
  return Boolean(await registration?.pushManager.getSubscription())
}
