import { parseDeepLink } from './deepLink'

/** The Supabase call that finishes a sign-in from a link. */
export interface SessionAuth {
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
    case 'code': {
      if (!auth) return null
      const { error } = await auth.exchangeCodeForSession(link.code)
      return error ? 'That sign-in link did not work. Send a new email and try again.' : null
    }
  }
}
