/** What Apple's sign-in sheet hands back. */
export interface AppleCredential {
  /** Signed by Apple; Supabase checks it and signs the person in. */
  identityToken: string
  /** Proves the token was made for this sign-in. */
  nonce: string
  /** Works once, for a few minutes; the server uses it to end the app's Apple access. */
  authorizationCode?: string
  /** Only there the first time someone uses the app. */
  fullName?: string
}

/**
 * The few things the app needs from the device it runs on. The web build uses
 * `webPlatform`; a native shell (see issue #16) supplies its own version, so
 * screens and logic never touch `window`, `localStorage` or `navigator` for these.
 */
export interface Platform {
  /** How Supabase hands a sign-in back: `pkce` (a one-time code, needed where links open from outside) or `implicit`. */
  authFlow: 'implicit' | 'pkce'
  /** Where people land after an email link or Google sign-in. */
  authReturnUrl(): string
  /** The address a household member opens to join with an invite code. */
  inviteLink(code: string): string
  /** The path the app was opened on, such as `/join/<code>`. */
  launchPath(): string
  /** Forgets the launch path, so a reload doesn't act on it again. */
  resetLaunchPath(): void
  /** Starts the app again from scratch, as if it had just been opened. */
  restart(): void
  /** Small key-value storage for filters, pending invites and the offline stores. */
  storage(): Storage
  /**
   * Opens a sign-in page (Google) somewhere that can come back to the app, when the page
   * can't simply replace this one. Absent on the web, where the page is just navigated to.
   */
  openAuthPage?(url: string): Promise<void>
  /** Opens Apple's own sign-in sheet; null when the person closes it. Absent on the web. */
  askApple?(): Promise<AppleCredential | null>
  /** Whether the sign-in screen offers email and Google. Off means Apple is the only way in. */
  offersEmailAndGoogle: boolean
  /**
   * Calls back with each address that opens the app: the one it was launched with, then any
   * opened while it runs. The web never has any. Returns a function that stops listening.
   */
  onOpenUrl(handler: (address: string) => void): () => void
  /**
   * Stops the phone from scrolling the page to a field when the keyboard opens, for a sheet that
   * makes room for the keyboard itself. Returns a function that lets it scroll again. Absent in a
   * browser.
   */
  holdPage?(): () => void
  /** Notifications through the phone's own push service. Absent in a browser. */
  nativePush?: {
    /** Asks to show notifications, if the phone hasn't asked yet, and returns its push token. */
    register(): Promise<string>
    /** Whether this phone may show notifications; `prompt` when iOS hasn't asked yet. */
    permission(): Promise<'granted' | 'denied' | 'prompt'>
    /** Stops notifications on this phone until it registers again. Works offline. */
    unregister(): Promise<void>
    /**
     * Calls back when a notification is tapped, including the tap that started the app, with the
     * `kind` the server put on it, if any. Returns a function that stops listening.
     */
    onTap(handler: (kind?: string) => void): () => void
  }
}
