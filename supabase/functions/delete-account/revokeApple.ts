import { keyPemFromSecret, signAppleJwt, type AppleKey } from '../_shared/appleJwt.ts'

/** What revoking needs from the Apple Developer account. */
export interface AppleSignInConfig extends AppleKey {
  teamId: string
  /** The app's bundle ID, which is its client ID. */
  clientId: string
}

const APPLE = 'https://appleid.apple.com'
const DEFAULT_CLIENT_ID = 'com.mattdebacker.shelftotable'
const SECRET_LIFETIME_SECONDS = 5 * 60
const TIMEOUT_MS = 10_000

/** The settings from the function's secrets, or null when they aren't all there. */
export function appleConfigFromEnv(get: (name: string) => string): AppleSignInConfig | null {
  const keyPem = keyPemFromSecret(get('APPLE_SIGN_IN_KEY_P8'))
  const keyId = get('APPLE_SIGN_IN_KEY_ID').trim()
  const teamId = get('APPLE_TEAM_ID').trim()
  if (!keyPem || !keyId || !teamId) return null
  return { keyPem, keyId, teamId, clientId: get('APPLE_CLIENT_ID').trim() || DEFAULT_CLIENT_ID }
}

/** The Apple user a token is about. It came straight from Apple, so it needs no signature check. */
function subjectOf(idToken: string): string | null {
  try {
    const payload = idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    return (JSON.parse(atob(payload)) as { sub?: string }).sub ?? null
  } catch {
    return null
  }
}

/**
 * Ends the app's access to a person's Apple Account, with the code from a sign-in sheet they just
 * finished. `appleUserId` is the Apple user the account belongs to: a code from anyone else's
 * sheet is refused, so their access stays. Never rejects; false means it wasn't revoked.
 */
export async function revokeApple(
  config: AppleSignInConfig,
  code: string,
  appleUserId: string,
  fetchFn: typeof fetch = fetch,
  now: () => number = Date.now,
): Promise<boolean> {
  try {
    const issuedAt = Math.floor(now() / 1000)
    const client = {
      client_id: config.clientId,
      client_secret: await signAppleJwt(config, {
        iss: config.teamId,
        iat: issuedAt,
        exp: issuedAt + SECRET_LIFETIME_SECONDS,
        aud: APPLE,
        sub: config.clientId,
      }),
    }
    const post = (path: string, fields: Record<string, string>) =>
      fetchFn(`${APPLE}${path}`, {
        method: 'POST',
        body: new URLSearchParams({ ...client, ...fields }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })

    const exchanged = await post('/auth/token', { code, grant_type: 'authorization_code' })
    if (!exchanged.ok) {
      console.error('apple refused the code', exchanged.status, await exchanged.text())
      return false
    }
    const tokens = (await exchanged.json()) as { refresh_token?: string; id_token?: string }
    if (!tokens.refresh_token || subjectOf(tokens.id_token ?? '') !== appleUserId) {
      console.error('apple code was for someone else, or had no token')
      return false
    }

    const revoked = await post('/auth/revoke', {
      token: tokens.refresh_token,
      token_type_hint: 'refresh_token',
    })
    if (!revoked.ok) console.error('apple did not revoke', revoked.status, await revoked.text())
    return revoked.ok
  } catch (error) {
    console.error('could not reach apple', String(error))
    return false
  }
}
