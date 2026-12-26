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
  | { kind: 'code'; code: string }
  | { kind: 'join'; code: string }
  | { kind: 'error'; message: string }

/**
 * Reads an address that opened the iOS app:
 * - `shelftotable://auth?code=…`, where Supabase sends people back after an email link or
 *   Google sign-in. Only this code is accepted, never tokens in the address: the app asks for
 *   PKCE, so a code only works on the device that started the sign-in, and a crafted link
 *   can't sign someone into another person's account.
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

const FAILED_LINK = 'That sign-in link did not work. Send a new email and try again.'
const UNSUPPORTED_LINK = 'That sign-in link is not supported. Send a new email and try again.'

function parseAuth(url: URL): DeepLink | null {
  const fragment = new URLSearchParams(url.hash.replace(/^#/, ''))
  const get = (name: string) => fragment.get(name) ?? url.searchParams.get(name)
  // A fixed message: the link's own text could say anything.
  if (get('error_description') ?? get('error')) return { kind: 'error', message: FAILED_LINK }
  if (fragment.get('access_token')) return { kind: 'error', message: UNSUPPORTED_LINK }
  const code = url.searchParams.get('code')
  return code ? { kind: 'code', code } : null
}

/**
 * The invite code in something a person pasted: the code itself, or a link that holds it
 * (`https://…/join/<code>` or `shelftotable://join/<code>`). Null when it is neither.
 */
export function inviteCodeFromText(text: string): string | null {
  const trimmed = text.trim()
  const link = parseDeepLink(trimmed)
  if (link?.kind === 'join') return link.code
  // Plain http links too, such as the local development server's.
  try {
    const url = new URL(trimmed)
    if (url.protocol === 'http:') return inviteCodeFromPath(url.pathname)
  } catch {
    // Not a link: maybe a bare code.
  }
  return /^[A-Za-z0-9_-]{16,64}$/.test(trimmed) ? trimmed : null
}
