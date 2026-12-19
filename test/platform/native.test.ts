import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  let urlListener: (event: { url: string }) => void = () => {}
  const remove = vi.fn(async () => {})
  return {
    remove,
    launchUrl: { url: undefined as string | undefined },
    addListener: vi.fn(async (_name: string, cb: (event: { url: string }) => void) => {
      urlListener = cb
      return { remove }
    }),
    fire: (url: string) => urlListener({ url }),
    close: vi.fn(async () => {}),
    open: vi.fn(async (_options: { url: string }) => {}),
  }
})

vi.mock('@capacitor/app', () => ({
  App: {
    addListener: mocks.addListener,
    getLaunchUrl: async () => (mocks.launchUrl.url ? { url: mocks.launchUrl.url } : undefined),
  },
}))
vi.mock('@capacitor/browser', () => ({ Browser: { close: mocks.close, open: mocks.open } }))

import { nativePlatform } from '../../src/platform/native'

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('nativePlatform', () => {
  beforeEach(() => {
    mocks.launchUrl.url = undefined
    vi.clearAllMocks()
  })
  afterEach(() => vi.useRealTimers())

  it('signs in with a code and returns through the app', () => {
    expect(nativePlatform.authFlow).toBe('pkce')
    expect(nativePlatform.authReturnUrl()).toBe('shelftotable://auth')
    expect(nativePlatform.inviteLink('abc')).toBe('shelftotable://join/abc')
  })

  it('opens the sign-in page in the in-app browser', async () => {
    await nativePlatform.openAuthPage?.('https://accounts.google.com/x')
    expect(mocks.open).toHaveBeenCalledWith({ url: 'https://accounts.google.com/x' })
  })

  it('hands on opened addresses and closes the in-app browser', async () => {
    const handler = vi.fn()
    nativePlatform.onOpenUrl(handler)
    await settle()
    mocks.fire('shelftotable://join/abc')
    expect(handler).toHaveBeenCalledWith('shelftotable://join/abc')
    expect(mocks.close).toHaveBeenCalled()
  })

  it('delivers the launch address once even when the app also reports it as opened', async () => {
    mocks.launchUrl.url = 'shelftotable://auth?code=abc'
    const handler = vi.fn()
    nativePlatform.onOpenUrl(handler)
    mocks.fire('shelftotable://auth?code=abc')
    await settle()
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('stops listening when told to', async () => {
    const stop = nativePlatform.onOpenUrl(vi.fn())
    await settle()
    stop()
    await settle()
    expect(mocks.remove).toHaveBeenCalled()
  })
})
