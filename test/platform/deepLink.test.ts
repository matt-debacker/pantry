import { inviteCodeFromText, parseDeepLink } from '../../src/platform/deepLink'
import { handleDeepLink } from '../../src/platform/handleDeepLink'
import { vi } from 'vitest'

describe('parseDeepLink', () => {
  it('refuses tokens in the address, which a crafted link could use to sign someone in as another person', () => {
    expect(
      parseDeepLink('shelftotable://auth#access_token=a1&refresh_token=r1&type=magiclink'),
    ).toEqual({ kind: 'error', message: expect.stringMatching(/not supported/) })
  })

  it('reads a sign-in code from the query', () => {
    expect(parseDeepLink('shelftotable://auth?code=abc')).toEqual({ kind: 'code', code: 'abc' })
  })

  it("reports a sign-in error with a fixed message, not the link's own text", () => {
    expect(
      parseDeepLink('shelftotable://auth#error=access_denied&error_description=Link+expired'),
    ).toEqual({ kind: 'error', message: expect.stringMatching(/did not work/) })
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
    exchangeCodeForSession: vi.fn(async () => ok),
  })

  it('exchanges a sign-in code', async () => {
    const auth = fakeAuth()
    await handleDeepLink('shelftotable://auth?code=abc', auth, vi.fn())
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith('abc')
  })

  it('says so when Supabase rejects the code', async () => {
    const auth = fakeAuth()
    auth.exchangeCodeForSession.mockResolvedValue({ error: new Error('bad') })
    const result = await handleDeepLink('shelftotable://auth?code=abc', auth, vi.fn())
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
    ).toMatch(/did not work/)
    expect(await handleDeepLink('https://example.com/', null, vi.fn())).toBeNull()
  })
})

describe('inviteCodeFromText', () => {
  const code = 'a'.repeat(32)

  it('takes a bare code, with stray spaces', () => {
    expect(inviteCodeFromText(`  ${code}\n`)).toBe(code)
  })

  it('takes the code out of a pasted link', () => {
    expect(inviteCodeFromText(`https://example.com/join/${code}`)).toBe(code)
    expect(inviteCodeFromText(`shelftotable://join/${code}`)).toBe(code)
  })

  it('refuses anything else', () => {
    expect(inviteCodeFromText('')).toBeNull()
    expect(inviteCodeFromText('hello there')).toBeNull()
    expect(inviteCodeFromText('abc')).toBeNull()
    expect(inviteCodeFromText('https://example.com/inventory')).toBeNull()
  })
})
