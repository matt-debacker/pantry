/** The address scheme the iOS app owns, as in `shelftotable://join/<code>`. */
export const APP_SCHEME = 'shelftotable'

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

/** What an address that opened the app asks for. */
export type DeepLink =
  | { kind: 'session'; accessToken: string; refreshToken: string }
  | { kind: 'code'; code: string }
  | { kind: 'join'; code: string }
  | { kind: 'error'; message: string }

/**
 * Reads an address that opened the iOS app:
 * - `shelftotable://auth#access_token=…&refresh_token=…` or `shelftotable://auth?code=…`,
 *   where Supabase sends people back after an email link or Google sign-in.
 * - `shelftotable://join/<code>` or `https://…/join/<code>`, an invite.
 * Returns null for anything else.
 */
export function parseDeepLink(address: string): DeepLink | null {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return null
  }
  if (url.protocol === 'shelftotable:') {
    if (url.hostname === 'join') {
      const code = inviteCodeFromPath(`/join${url.pathname}`)
      return code ? { kind: 'join', code } : null
    }
    if (url.hostname === 'auth') return parseAuth(url)
    return null
  }
  if (url.protocol === 'https:') {
    const code = inviteCodeFromPath(url.pathname)
    return code ? { kind: 'join', code } : null
  }
  return null
}

function parseAuth(url: URL): DeepLink | null {
  const fragment = new URLSearchParams(url.hash.replace(/^#/, ''))
  const get = (name: string) => fragment.get(name) ?? url.searchParams.get(name)
  const error = get('error_description') ?? get('error')
  if (error) return { kind: 'error', message: error }
  const accessToken = fragment.get('access_token')
  const refreshToken = fragment.get('refresh_token')
  if (accessToken && refreshToken) return { kind: 'session', accessToken, refreshToken }
  const code = url.searchParams.get('code')
  return code ? { kind: 'code', code } : null
}
