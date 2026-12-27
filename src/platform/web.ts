import type { Platform } from './platform'

/** A browser, for local testing. Every call reads the browser fresh, so tests can change it. */
export const webPlatform: Platform = {
  authFlow: 'implicit',
  offersEmailAndGoogle: true,
  authReturnUrl: () => window.location.origin + window.location.pathname,
  inviteLink: (code) => `${window.location.origin}/join/${code}`,
  launchPath: () => window.location.pathname,
  resetLaunchPath: () => window.history.replaceState(null, '', '/'),
  restart: () => window.location.reload(),
  storage: () => window.localStorage,
  onOpenUrl: () => () => {},
}
