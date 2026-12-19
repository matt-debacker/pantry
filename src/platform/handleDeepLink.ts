import { parseDeepLink } from './deepLink'

/** The two Supabase calls that finish a sign-in from a link. */
export interface SessionAuth {
  setSession(tokens: { access_token: string; refresh_token: string }): Promise<{ error: unknown }>
  exchangeCodeForSession(code: string): Promise<{ error: unknown }>
}

/**
 * Acts on an address that opened the iOS app: finishes a sign-in, or hands an invite code on.
 * Returns an error message when a sign-in link failed, otherwise null.
 */
export async function handleDeepLink(
  address: string,
  auth: SessionAuth | null,
  onInvite: (code: string) => void,
): Promise<string | null> {
  const link = parseDeepLink(address)
  if (!link) return null
  switch (link.kind) {
    case 'join':
      onInvite(link.code)
      return null
    case 'error':
      return link.message
    case 'session': {
      if (!auth) return null
      const { error } = await auth.setSession({
        access_token: link.accessToken,
        refresh_token: link.refreshToken,
      })
      return error ? 'That sign-in link did not work. Send a new email and try again.' : null
    }
    case 'code': {
      if (!auth) return null
      const { error } = await auth.exchangeCodeForSession(link.code)
      return error ? 'That sign-in link did not work. Send a new email and try again.' : null
    }
  }
}
