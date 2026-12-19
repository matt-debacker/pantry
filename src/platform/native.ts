import { App } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { APP_SCHEME } from './deepLink'
import type { Platform } from './platform'
import { webPlatform } from './web'

const publicUrl = (import.meta.env.VITE_PUBLIC_URL ?? '').replace(/\/+$/, '')

/**
 * The iOS app. The web view's own address is `capacitor://localhost`, so links that leave the
 * app are built differently: sign-in comes back through the app's address scheme, and invites
 * use the deployed website (which anyone can open) or, without one, the scheme.
 */
export const nativePlatform: Platform = {
  ...webPlatform,
  authReturnUrl: () => `${APP_SCHEME}://auth`,
  inviteLink: (code) => (publicUrl ? `${publicUrl}/join/${code}` : `${APP_SCHEME}://join/${code}`),
  launchPath: () => '/',
  resetLaunchPath: () => {},
  isInstalled: () => true,
  // Google blocks sign-in inside an app's web view, so it opens in Safari's in-app browser.
  openAuthPage: (url) => Browser.open({ url }),
  onOpenUrl(handler) {
    const listener = App.addListener('appUrlOpen', ({ url }) => {
      void Browser.close().catch(() => {})
      handler(url)
    })
    void App.getLaunchUrl().then((launch) => {
      if (launch?.url) handler(launch.url)
    })
    return () => void listener.then((l) => l.remove())
  },
}
