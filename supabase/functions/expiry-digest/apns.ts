import type { PushResult } from './handler.ts'
import type { DigestMessage } from './message.ts'

/** What Apple's push service needs from the Apple Developer account. */
export interface ApnsConfig {
  /** The contents of the `.p8` key file. */
  keyPem: string
  keyId: string
  teamId: string
  /** The app's bundle ID. */
  topic: string
}

const DEFAULT_TOPIC = 'com.mattdebacker.shelftotable'
const PRODUCTION = 'https://api.push.apple.com'
const SANDBOX = 'https://api.sandbox.push.apple.com'
/** Apple wants a fresh token between every 20 and 60 minutes. */
const JWT_LIFETIME_SECONDS = 50 * 60
const ONE_DAY_SECONDS = 24 * 60 * 60

/** The settings from the function's secrets, or null when APNs isn't set up (web push still works). */
export function apnsConfigFromEnv(get: (name: string) => string): ApnsConfig | null {
  const keyPem = get('APNS_KEY_P8').replace(/\\n/g, '\n').trim()
  const keyId = get('APNS_KEY_ID').trim()
  const teamId = get('APNS_TEAM_ID').trim()
  if (!keyPem || !keyId || !teamId) return null
  return { keyPem, keyId, teamId, topic: get('APNS_BUNDLE_ID').trim() || DEFAULT_TOPIC }
}

const encoder = new TextEncoder()

function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

const jsonPart = (value: unknown) => toBase64Url(encoder.encode(JSON.stringify(value)))

async function importKey(keyPem: string): Promise<CryptoKey> {
  const base64 = keyPem.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '')
  const der = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
  return crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, [
    'sign',
  ])
}

/** The signed token Apple asks for with every request (ES256). */
export async function apnsJwt(config: ApnsConfig, nowSeconds: number): Promise<string> {
  const unsigned = `${jsonPart({ alg: 'ES256', kid: config.keyId })}.${jsonPart({
    iss: config.teamId,
    iat: nowSeconds,
  })}`
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    await importKey(config.keyPem),
    encoder.encode(unsigned),
  )
  return `${unsigned}.${toBase64Url(new Uint8Array(signature))}`
}

/** The notification as the iPhone shows it. */
export function apnsPayload(message: DigestMessage): string {
  return JSON.stringify({
    aps: { alert: { title: message.title, body: message.body }, sound: 'default' },
    url: message.url,
  })
}

/** Sorts Apple's error response into a PushResult, like pushResultForStatus does for web push. */
export function apnsResultForResponse(
  status: number,
  reason: string | undefined,
): Exclude<PushResult, 'sent'> {
  // The phone no longer wants this app's notifications. (BadDeviceToken is not here: a wrong
  // key or bundle ID can cause it too, and that must not wipe good tokens.)
  if (status === 410 || reason === 'Unregistered') return 'gone'
  // An expired provider token is replaced on the next run; Apple is also the one that rate limits.
  if (status === 429 || status >= 500 || reason === 'ExpiredProviderToken') return 'failed'
  return 'rejected'
}

/**
 * Sends digests to iPhones. Apple has separate hosts for development and
 * production builds, and a token only works on one. We can't tell from the token
 * which build it came from, so production goes first and a "BadDeviceToken"
 * answer is tried again on the sandbox (Xcode builds).
 */
export function createApnsSender(
  config: ApnsConfig,
  fetchFn: typeof fetch = fetch,
  now: () => number = Date.now,
): (token: string, message: DigestMessage) => Promise<PushResult> {
  // Holds the promise, so a burst of sends shares one signing instead of each making a token.
  let cached: { jwt: Promise<string>; at: number } | null = null

  function jwt(): Promise<string> {
    const seconds = Math.floor(now() / 1000)
    if (!cached || seconds - cached.at > JWT_LIFETIME_SECONDS) {
      const current = { jwt: apnsJwt(config, seconds), at: seconds }
      current.jwt.catch(() => {
        if (cached === current) cached = null
      })
      cached = current
    }
    return cached.jwt
  }

  async function post(host: string, token: string, message: DigestMessage) {
    const response = await fetchFn(`${host}/3/device/${token}`, {
      method: 'POST',
      headers: {
        authorization: `bearer ${await jwt()}`,
        'apns-topic': config.topic,
        'apns-push-type': 'alert',
        'apns-priority': '5',
        'apns-expiration': String(Math.floor(now() / 1000) + ONE_DAY_SECONDS),
        // A newer digest replaces an undelivered older one.
        'apns-collapse-id': 'expiry-digest',
        'content-type': 'application/json',
      },
      body: apnsPayload(message),
    })
    if (response.ok) return { status: response.status, reason: undefined }
    const body = (await response.json().catch(() => ({}))) as { reason?: string }
    return { status: response.status, reason: body.reason }
  }

  return async (token, message) => {
    let answer = await post(PRODUCTION, token, message)
    if (answer.reason === 'BadDeviceToken') answer = await post(SANDBOX, token, message)
    if (answer.status === 200) return 'sent'
    if (answer.reason === 'ExpiredProviderToken') cached = null
    if (answer.status === 403) console.error('apns refused the key', answer.reason)
    else if (answer.status !== 410) console.error('apns refused', answer.status, answer.reason)
    return apnsResultForResponse(answer.status, answer.reason)
  }
}
