// @vitest-environment node
import { generateKeyPairSync } from 'node:crypto'
import { vi } from 'vitest'
import { handleDeleteAccount, type Deps } from '../../supabase/functions/delete-account/handler'
import {
  appleConfigFromEnv,
  revokeApple,
} from '../../supabase/functions/delete-account/revokeApple'

const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString())

describe('handleDeleteAccount', () => {
  function setup(overrides: Partial<Deps> = {}) {
    const deps = {
      personFor: vi.fn(async () => ({ id: 'me', appleUserId: 'apple-me' as string | null })),
      deleteAccount: vi.fn(async () => {}),
      revokeApple: vi.fn(async () => true),
      ...overrides,
    }
    const send = async (
      body: unknown,
      headers: HeadersInit = { Authorization: 'Bearer token' },
    ) => {
      const request = new Request('https://x.test/delete-account', {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      })
      const response = await handleDeleteAccount(request, deps)
      return { status: response.status, body: (await response.json()) as unknown }
    }
    return { deps, send }
  }

  it('deletes the signed-in account, whoever the request names, then ends Apple access', async () => {
    const { deps, send } = setup()
    const answer = await send({ alsoRecipes: true, appleCode: 'code', member: 'someone else' })
    expect(answer).toEqual({ status: 200, body: { deleted: true, appleAccessLeft: false } })
    expect(deps.deleteAccount).toHaveBeenCalledExactlyOnceWith('me', true)
    expect(deps.revokeApple).toHaveBeenCalledWith('code', 'apple-me')
  })

  it('leaves Apple out of it for people who never used it', async () => {
    const { deps, send } = setup({ personFor: async () => ({ id: 'me', appleUserId: null }) })
    const answer = await send({ alsoRecipes: false, appleCode: 'code' })
    expect(answer.body).toEqual({ deleted: true, appleAccessLeft: false })
    expect(deps.revokeApple).not.toHaveBeenCalled()
  })

  it.each<[string, object, Deps['revokeApple']]>([
    ['there is no code', { alsoRecipes: false }, async () => true],
    ['Apple refuses', { alsoRecipes: false, appleCode: 'code' }, async () => false],
    ['Apple fails', { alsoRecipes: false, appleCode: 'code' }, () => Promise.reject(new Error())],
  ])('still deletes, and says Apple access is left, when %s', async (_when, body, revoke) => {
    const { send } = setup({ revokeApple: revoke })
    expect((await send(body)).body).toEqual({ deleted: true, appleAccessLeft: true })
  })

  it('keeps Apple access when the deletion fails, so the person can try again', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { deps, send } = setup({ deleteAccount: () => Promise.reject(new Error('down')) })
    const answer = await send({ alsoRecipes: false, appleCode: 'code' })
    expect(answer).toEqual({ status: 502, body: { error: 'unavailable' } })
    expect(deps.revokeApple).not.toHaveBeenCalled()
    log.mockRestore()
  })

  it('says so again when a retry finds the account already deleted', async () => {
    const { deps, send } = setup({ personFor: async () => 'deleted' })
    expect((await send({ alsoRecipes: false })).body).toEqual({
      deleted: true,
      appleAccessLeft: false,
    })
    expect((await send({ alsoRecipes: false, appleCode: 'code' })).body).toEqual({
      deleted: true,
      appleAccessLeft: true,
    })
    expect(deps.deleteAccount).not.toHaveBeenCalled()
  })

  it('refuses anyone who is not signed in', async () => {
    const { deps, send } = setup({ personFor: async () => null })
    expect((await send({ alsoRecipes: false })).status).toBe(401)
    expect((await send({ alsoRecipes: false }, {})).status).toBe(401)
    expect(deps.deleteAccount).not.toHaveBeenCalled()
  })

  it.each([null, {}, { alsoRecipes: 'yes' }, { alsoRecipes: true, appleCode: 5 }])(
    'refuses the request %j',
    async (body) => {
      const { deps, send } = setup()
      expect((await send(body)).status).toBe(400)
      expect(deps.deleteAccount).not.toHaveBeenCalled()
    },
  )
})

describe('revokeApple', () => {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const config = {
    keyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    keyId: 'KEY1234567',
    teamId: 'TEAM123456',
    clientId: 'com.example.app',
  }
  const idToken = (sub: string) =>
    `h.${Buffer.from(JSON.stringify({ sub })).toString('base64url')}.s`

  function apple(tokens: unknown, revokeStatus = 200) {
    const calls: { url: string; body: URLSearchParams }[] = []
    const fetchFn = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: init.body as URLSearchParams })
      return url.endsWith('/auth/token')
        ? Response.json(tokens)
        : new Response(null, { status: revokeStatus })
    }) as unknown as typeof fetch
    return { calls, fetchFn }
  }

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it('swaps the code for a token and revokes it', async () => {
    const { calls, fetchFn } = apple({ refresh_token: 'refresh', id_token: idToken('me') })
    expect(await revokeApple(config, 'code', 'me', fetchFn, () => 1_700_000_000_000)).toBe(true)
    expect(calls.map(({ url }) => url)).toEqual([
      'https://appleid.apple.com/auth/token',
      'https://appleid.apple.com/auth/revoke',
    ])
    expect(calls[0].body.get('code')).toBe('code')
    expect(calls[1].body.get('token')).toBe('refresh')
    const [header, claims] = calls[0].body.get('client_secret')!.split('.')
    expect(decode(header)).toEqual({ alg: 'ES256', kid: 'KEY1234567' })
    expect(decode(claims)).toEqual({
      iss: 'TEAM123456',
      iat: 1_700_000_000,
      exp: 1_700_000_300,
      aud: 'https://appleid.apple.com',
      sub: 'com.example.app',
    })
  })

  it("doesn't revoke someone else's access", async () => {
    const { calls, fetchFn } = apple({ refresh_token: 'refresh', id_token: idToken('other') })
    expect(await revokeApple(config, 'code', 'me', fetchFn)).toBe(false)
    expect(calls).toHaveLength(1)
  })

  it('is false when Apple refuses or can’t be reached', async () => {
    const refused = apple({ refresh_token: 'refresh', id_token: idToken('me') }, 400)
    expect(await revokeApple(config, 'code', 'me', refused.fetchFn)).toBe(false)
    const down = (() => Promise.reject(new Error('offline'))) as typeof fetch
    expect(await revokeApple(config, 'code', 'me', down)).toBe(false)
  })

  it('needs the key, key ID and team ID', () => {
    const all: Record<string, string> = {
      APPLE_SIGN_IN_KEY_P8: 'a\\nb',
      APPLE_SIGN_IN_KEY_ID: 'i',
      APPLE_TEAM_ID: 't',
    }
    expect(appleConfigFromEnv((name) => all[name] ?? '')).toEqual({
      keyPem: 'a\nb',
      keyId: 'i',
      teamId: 't',
      clientId: 'com.mattdebacker.shelftotable',
    })
    expect(appleConfigFromEnv(() => '')).toBeNull()
  })
})
