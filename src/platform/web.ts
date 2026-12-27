import type { Platform } from './platform'

/** The browser and home-screen web app. Every call reads the browser fresh, so tests can change it. */
export const webPlatform: Platform = {
  authFlow: 'implicit',
  offersEmailAndGoogle: true,
  authReturnUrl: () => window.location.origin + window.location.pathname,
  inviteLink: (code) => `${window.location.origin}/join/${code}`,
  launchPath: () => window.location.pathname,
  resetLaunchPath: () => window.history.replaceState(null, '', '/'),
  restart: () => window.location.reload(),
  storage: () => window.localStorage,
  isAppleMobile: () =>
    // iPadOS reports itself as a Mac, but Macs have no touch screen.
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1),
  onOpenUrl: () => () => {},
  isInstalled: () => window.matchMedia?.('(display-mode: standalone)').matches ?? false,
}
