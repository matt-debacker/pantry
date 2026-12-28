import { App } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { PushNotifications } from '@capacitor/push-notifications'
import { askApple } from './appleSignIn'
import { APP_SCHEME } from './deepLink'
import { holdPage } from './pageHold'
import type { Platform } from './platform'
import { webPlatform } from './web'

/** The same address twice this fast is one tap, not two. */
const REPEAT_WINDOW_MS = 3000

/** The last address handed on, shared by every subscription so a re-subscribe doesn't repeat it. */
let last = { address: '', at: 0 }

const publicUrl = (import.meta.env.VITE_PUBLIC_URL ?? '').replace(/\/+$/, '')

const APPLE_WAIT_MS = 15_000

let registering: Promise<string> | null = null

/** Asks to show notifications if needed, then gets this phone's push token from Apple. */
async function registerForPush(): Promise<string> {
  const permission = await PushNotifications.requestPermissions()
  if (permission.receive !== 'granted') {
    throw new Error(
      'Notifications are blocked for Shelf To Table. Allow them in your iPhone’s Settings, under Notifications, then try again.',
    )
  }
  return new Promise<string>((resolve, reject) => {
    const listeners = [
      PushNotifications.addListener('registration', ({ value }) => done(() => resolve(value))),
      PushNotifications.addListener('registrationError', ({ error }) =>
        done(() => reject(new Error(error || 'Could not turn on notifications'))),
      ),
    ]
    // Without an answer, such as offline, later tries would otherwise wait on this one for good.
    const timer = setTimeout(
      () =>
        done(() => reject(new Error('Apple’s notification service did not answer. Try again.'))),
      APPLE_WAIT_MS,
    )
    const done = (finish: () => void) => {
      clearTimeout(timer)
      for (const listener of listeners) void listener.then((l) => l.remove())
      finish()
    }
    void PushNotifications.register()
  })
}

/**
 * The iOS app. The web view's own address is `capacitor://localhost`, so links that leave the
 * app are built differently: sign-in comes back through the app's address scheme, and invites
 * use the deployed website (which anyone can open) or, without one, the scheme.
 */
export const nativePlatform: Platform = {
  ...webPlatform,
  authFlow: 'pkce',
  authReturnUrl: () => `${APP_SCHEME}://auth`,
  inviteLink: (code) => (publicUrl ? `${publicUrl}/join/${code}` : `${APP_SCHEME}://join/${code}`),
  launchPath: () => '/',
  resetLaunchPath: () => {},
  // Google blocks sign-in inside an app's web view, so it opens in Safari's in-app browser.
  openAuthPage: (url) => Browser.open({ url }),
  askApple,
  holdPage,
  // Neither works reliably on iPhone yet (#157). Set to true to bring both back.
  offersEmailAndGoogle: false,
  onOpenUrl(handler) {
    // The launch address can arrive both from getLaunchUrl and as an appUrlOpen event.
    const deliver = (address: string) => {
      const now = Date.now()
      if (address === last.address && now - last.at < REPEAT_WINDOW_MS) return
      last = { address, at: now }
      handler(address)
    }
    const listener = App.addListener('appUrlOpen', ({ url }) => {
      void Browser.close().catch(() => {})
      deliver(url)
    })
    void App.getLaunchUrl().then((launch) => {
      if (launch?.url) deliver(launch.url)
    })
    return () => void listener.then((l) => l.remove())
  },
  nativePush: {
    register() {
      // Sign-in and the digest's settings can both ask at once; they share one answer.
      registering ??= registerForPush().finally(() => {
        registering = null
      })
      return registering
    },
    unregister: () => PushNotifications.unregister(),
    async permission() {
      const { receive } = await PushNotifications.checkPermissions()
      return receive === 'granted' || receive === 'denied' ? receive : 'prompt'
    },
    onTap(handler) {
      // The plugin keeps a tap that comes before anyone listens, such as one that starts the app.
      const listener = PushNotifications.addListener(
        'pushNotificationActionPerformed',
        ({ actionId, notification }) => {
          if (actionId !== 'tap') return
          // The plugin hands over the whole payload as `data`.
          handler((notification.data as { kind?: string } | undefined)?.kind)
        },
      )
      return () => void listener.then((l) => l.remove())
    },
  },
}
