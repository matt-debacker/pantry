/**
 * The few things the app needs from the device it runs on. The web build uses
 * `webPlatform`; a native shell (see issue #16) supplies its own version, so
 * screens and logic never touch `window`, `localStorage` or `navigator` for these.
 */
export interface Platform {
  /** Where people land after an email link or Google sign-in. */
  authReturnUrl(): string
  /** The address a household member opens to join with an invite code. */
  inviteLink(code: string): string
  /** The path the app was opened on, such as `/join/<code>`. */
  launchPath(): string
  /** Forgets the launch path, so a reload doesn't act on it again. */
  resetLaunchPath(): void
  /** Small key-value storage for filters, pending invites and the offline stores. */
  storage(): Storage
  /** True on an iPhone or iPad, where web push has extra conditions. */
  isAppleMobile(): boolean
  /** True when running from the Home Screen (or a native shell) instead of a browser tab. */
  isInstalled(): boolean
}
