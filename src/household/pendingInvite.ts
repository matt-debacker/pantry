import { platform } from '../platform'
import { inviteCodeFromPath } from '../platform/deepLink'

const KEY = 'pantry.pendingInvite'

export { inviteCodeFromPath }

// Storage can be unavailable (private browsing, blocked cookies); the invite is then just lost.
export function getPendingInvite(): string | null {
  try {
    return platform.storage().getItem(KEY)
  } catch {
    return null
  }
}

export function clearPendingInvite() {
  try {
    platform.storage().removeItem(KEY)
  } catch {
    // Nothing saved to clear.
  }
}

/**
 * On `/join/<code>`, saves the code and changes the address to `/`, so the code
 * survives the sign-in redirect and a reload doesn't ask again. Returns the
 * pending code, if any.
 */
export function capturePendingInvite(): string | null {
  const code = inviteCodeFromPath(platform.launchPath())
  if (!code) return getPendingInvite()
  savePendingInvite(code)
  platform.resetLaunchPath()
  return code
}

/** Remembers an invite code so it survives a sign-in, as when a link opens the app. */
export function savePendingInvite(code: string) {
  try {
    platform.storage().setItem(KEY, code)
  } catch {
    // Still handled for this visit by the caller.
  }
}
