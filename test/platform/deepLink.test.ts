import { parseDeepLink } from '../../src/platform/deepLink'
import { handleDeepLink } from '../../src/platform/handleDeepLink'
import { vi } from 'vitest'

describe('parseDeepLink', () => {
  it('reads the tokens Supabase puts after the # on an email link', () => {
    expect(
      parseDeepLink('shelftotable://auth#access_token=a1&refresh_token=r1&type=magiclink'),
    ).toEqual({
      kind: 'session',
      accessToken: 'a1',
      refreshToken: 'r1',
    })
  })

  it('reads a sign-in code from the query', () => {
    expect(parseDeepLink('shelftotable://auth?code=abc')).toEqual({ kind: 'code', code: 'abc' })
  })

  it('reports a sign-in error, preferring its description', () => {
    expect(
      parseDeepLink('shelftotable://auth#error=access_denied&error_description=Link+expired'),
    ).toEqual({ kind: 'error', message: 'Link expired' })
  })

  it('reads invite codes from the app scheme and from website links', () => {
    expect(parseDeepLink('shelftotable://join/ab%20c')).toEqual({ kind: 'join', code: 'ab c' })
    expect(parseDeepLink('https://example.com/join/xyz')).toEqual({ kind: 'join', code: 'xyz' })
  })

  it('ignores anything else', () => {
    expect(parseDeepLink('shelftotable://auth')).toBeNull()
    expect(parseDeepLink('shelftotable://other/x')).toBeNull()
    expect(parseDeepLink('https://example.com/inventory')).toBeNull()
    expect(parseDeepLink('not a url')).toBeNull()
  })
})

describe('handleDeepLink', () => {
  const ok: { error: unknown } = { error: null }
  const fakeAuth = () => ({
    setSession: vi.fn(async () => ok),
    exchangeCodeForSession: vi.fn(async () => ok),
  })

  it('finishes a sign-in with the link tokens', async () => {
    const auth = fakeAuth()
    const result = await handleDeepLink(
      'shelftotable://auth#access_token=a&refresh_token=r',
      auth,
      vi.fn(),
    )
    expect(auth.setSession).toHaveBeenCalledWith({ access_token: 'a', refresh_token: 'r' })
    expect(result).toBeNull()
  })

  it('exchanges a sign-in code', async () => {
    const auth = fakeAuth()
    await handleDeepLink('shelftotable://auth?code=abc', auth, vi.fn())
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith('abc')
  })

  it('says so when Supabase rejects the link', async () => {
    const auth = fakeAuth()
    auth.setSession.mockResolvedValue({ error: new Error('bad') })
    const result = await handleDeepLink(
      'shelftotable://auth#access_token=a&refresh_token=r',
      auth,
      vi.fn(),
    )
    expect(result).toMatch(/did not work/)
  })

  it('passes an invite code on', async () => {
    const onInvite = vi.fn()
    await handleDeepLink('shelftotable://join/abc', fakeAuth(), onInvite)
    expect(onInvite).toHaveBeenCalledWith('abc')
  })

  it('returns a sign-in error from the link, and ignores unknown links', async () => {
    expect(
      await handleDeepLink('shelftotable://auth#error_description=Expired', null, vi.fn()),
    ).toBe('Expired')
    expect(await handleDeepLink('https://example.com/', null, vi.fn())).toBeNull()
  })
})
