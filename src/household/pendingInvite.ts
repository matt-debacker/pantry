const KEY = 'pantry.pendingInvite'

/** The invite code in a `/join/<code>` path, or null for any other path. */
export function inviteCodeFromPath(pathname: string): string | null {
  const match = /^\/join\/([^/]+)\/?$/.exec(pathname)
  if (!match) return null
  try {
    return decodeURIComponent(match[1])
  } catch {
    // A malformed escape such as %E0%A4%A: treat it as no invite rather than crash.
    return null
  }
}

// Storage can be unavailable (private browsing, blocked cookies); the invite is then just lost.
export function getPendingInvite(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

export function clearPendingInvite() {
  try {
    localStorage.removeItem(KEY)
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
  const code = inviteCodeFromPath(window.location.pathname)
  if (!code) return getPendingInvite()
  try {
    localStorage.setItem(KEY, code)
  } catch {
    // Still handled for this visit below.
  }
  window.history.replaceState(null, '', '/')
  return code
}
