// @vitest-environment node
import { generateKeyPairSync, webcrypto } from 'node:crypto'
import { vi } from 'vitest'
import {
  apnsConfigFromEnv,
  apnsJwt,
  apnsPayload,
  apnsResultForResponse,
  createApnsSender,
  type ApnsConfig,
} from '../../supabase/functions/_shared/apns'

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const config: ApnsConfig = {
  keyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  keyId: 'KEY1234567',
  teamId: 'TEAM123456',
  topic: 'com.example.app',
}
const message = {
  title: 'Shelf To Table: 1 expired',
  body: 'Expired: Milk',
  url: '/',
  topic: 'expiry-digest',
}
const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString())

describe('apnsConfigFromEnv', () => {
  const env = (values: Record<string, string>) => (name: string) => values[name] ?? ''

  it('is null until the key, key ID and team ID are all set', () => {
    expect(apnsConfigFromEnv(env({}))).toBeNull()
    expect(apnsConfigFromEnv(env({ APNS_KEY_P8: 'k', APNS_KEY_ID: 'i' }))).toBeNull()
  })

  it('uses the app’s bundle ID by default and accepts a key pasted with \\n escapes', () => {
    const result = apnsConfigFromEnv(
      env({ APNS_KEY_P8: 'line1\\nline2', APNS_KEY_ID: 'i', APNS_TEAM_ID: 't' }),
    )
    expect(result).toEqual({
      keyPem: 'line1\nline2',
      keyId: 'i',
      teamId: 't',
      topic: 'com.mattdebacker.shelftotable',
    })
    expect(
      apnsConfigFromEnv(
        env({ APNS_KEY_P8: 'k', APNS_KEY_ID: 'i', APNS_TEAM_ID: 't', APNS_BUNDLE_ID: 'com.x.y' }),
      )?.topic,
    ).toBe('com.x.y')
  })
})

describe('apnsJwt', () => {
  it('signs the key ID and team ID with ES256 so Apple can verify it', async () => {
    const token = await apnsJwt(config, 1_700_000_000)
    const [header, claims, signature] = token.split('.')
    expect(decode(header)).toEqual({ alg: 'ES256', kid: 'KEY1234567' })
    expect(decode(claims)).toEqual({ iss: 'TEAM123456', iat: 1_700_000_000 })
    const key = await webcrypto.subtle.importKey(
      'spki',
      publicKey.export({ type: 'spki', format: 'der' }),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    )
    const valid = await webcrypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      Buffer.from(signature, 'base64url'),
      new TextEncoder().encode(`${header}.${claims}`),
    )
    expect(valid).toBe(true)
  })
})

describe('apnsPayload', () => {
  it('shows the digest as an alert and keeps its link', () => {
    expect(JSON.parse(apnsPayload(message))).toEqual({
      aps: { alert: { title: message.title, body: message.body }, sound: 'default' },
      url: '/',
    })
  })
})

describe('apnsResultForResponse', () => {
  it('sorts Apple’s answers', () => {
    expect(apnsResultForResponse(410, 'Unregistered')).toBe('gone')
    expect(apnsResultForResponse(400, 'BadDeviceToken')).toBe('rejected')
    expect(apnsResultForResponse(429, 'TooManyRequests')).toBe('failed')
    expect(apnsResultForResponse(503, undefined)).toBe('failed')
    expect(apnsResultForResponse(403, 'ExpiredProviderToken')).toBe('failed')
    expect(apnsResultForResponse(400, 'DeviceTokenNotForTopic')).toBe('rejected')
    expect(apnsResultForResponse(403, 'InvalidProviderToken')).toBe('rejected')
  })
})

describe('createApnsSender', () => {
  const answer = (status: number, reason?: string) =>
    new Response(reason ? JSON.stringify({ reason }) : '', { status })
  beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}))
  afterEach(() => vi.restoreAllMocks())

  it('sends to production with the right headers', async () => {
    const fetchFn = vi.fn(async (..._args: Parameters<typeof fetch>) => answer(200))
    const send = createApnsSender(config, fetchFn, () => 1_700_000_000_000)
    expect(await send('abcd', message)).toBe('sent')
    const [url, init] = fetchFn.mock.calls[0]
    expect(url).toBe('https://api.push.apple.com/3/device/abcd')
    const headers = init?.headers as Record<string, string>
    expect(headers['apns-topic']).toBe('com.example.app')
    expect(headers['apns-push-type']).toBe('alert')
    expect(headers['apns-collapse-id']).toBe('expiry-digest')
    expect(headers.authorization).toMatch(/^bearer ey/)
  })

  it('tries the sandbox when production says the token is for a development build', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(answer(400, 'BadDeviceToken'))
      .mockResolvedValueOnce(answer(200))
    expect(await createApnsSender(config, fetchFn)('abcd', message)).toBe('sent')
    expect(fetchFn.mock.calls[1][0]).toBe('https://api.sandbox.push.apple.com/3/device/abcd')
  })

  it('keeps a token neither host accepts, since a wrong key or bundle ID looks the same', async () => {
    const fetchFn = vi.fn(async (..._args: Parameters<typeof fetch>) =>
      answer(400, 'BadDeviceToken'),
    )
    expect(await createApnsSender(config, fetchFn)('abcd', message)).toBe('rejected')
    expect(fetchFn).toHaveBeenCalledTimes(2)
  })

  it('signs once for a burst of sends', async () => {
    const fetchFn = vi.fn(async (..._args: Parameters<typeof fetch>) => answer(200))
    const send = createApnsSender(config, fetchFn)
    await Promise.all([send('a1', message), send('b2', message), send('c3', message)])
    const tokens = fetchFn.mock.calls.map(
      (call) => ((call[1]?.headers ?? {}) as Record<string, string>).authorization,
    )
    expect(new Set(tokens).size).toBe(1)
  })

  it('reports gone, failed and rejected answers', async () => {
    for (const [status, reason, expected] of [
      [410, 'Unregistered', 'gone'],
      [503, undefined, 'failed'],
      [403, 'InvalidProviderToken', 'rejected'],
    ] as const) {
      const fetchFn = vi.fn(async (..._args: Parameters<typeof fetch>) => answer(status, reason))
      expect(await createApnsSender(config, fetchFn)('abcd', message)).toBe(expected)
    }
  })

  it('reuses its signed token for 50 minutes, then makes a new one', async () => {
    let time = 1_700_000_000_000
    const fetchFn = vi.fn(async (..._args: Parameters<typeof fetch>) => answer(200))
    const send = createApnsSender(config, fetchFn, () => time)
    const auth = (call: number) =>
      ((fetchFn.mock.calls[call][1]?.headers ?? {}) as Record<string, string>).authorization
    await send('abcd', message)
    await send('abcd', message)
    expect(auth(1)).toBe(auth(0))
    time += 51 * 60 * 1000
    await send('abcd', message)
    expect(auth(2)).not.toBe(auth(0))
  })
})
