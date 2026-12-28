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
    unregister: vi.fn(async () => {}),
    push: {
      permission: 'granted',
      answers: true,
      handlers: {} as Record<string, (event: never) => void>,
    },
  }
})

vi.mock('@capacitor/app', () => ({
  App: {
    addListener: mocks.addListener,
    getLaunchUrl: async () => (mocks.launchUrl.url ? { url: mocks.launchUrl.url } : undefined),
  },
}))
vi.mock('@capacitor/browser', () => ({ Browser: { close: mocks.close, open: mocks.open } }))

vi.mock('@capacitor/push-notifications', () => ({
  PushNotifications: {
    requestPermissions: async () => ({ receive: mocks.push.permission }),
    checkPermissions: async () => ({ receive: mocks.push.permission }),
    addListener: async (name: string, cb: (event: never) => void) => {
      mocks.push.handlers[name] = cb
      return { remove: async () => {} }
    },
    unregister: mocks.unregister,
    register: async () => {
      if (mocks.push.answers) mocks.push.handlers.registration?.({ value: 'device-token' } as never)
    },
  },
}))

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

  it('registers for push and returns the device token', async () => {
    mocks.push.permission = 'granted'
    expect(await nativePlatform.nativePush?.register()).toBe('device-token')
  })

  it('unregisters from push', async () => {
    await nativePlatform.nativePush?.unregister()
    expect(mocks.unregister).toHaveBeenCalled()
  })

  it('shares one registration between callers that ask at the same time', async () => {
    mocks.push.permission = 'granted'
    const first = nativePlatform.nativePush?.register()
    expect(nativePlatform.nativePush?.register()).toBe(first)
    expect(await first).toBe('device-token')
  })

  it('gives up when Apple does not answer, so a later try can work', async () => {
    mocks.push.permission = 'granted'
    mocks.push.answers = false
    vi.useFakeTimers()
    const attempt = expect(nativePlatform.nativePush?.register()).rejects.toThrow(/did not answer/)
    await vi.advanceTimersByTimeAsync(15_000)
    await attempt
    vi.useRealTimers()
    mocks.push.answers = true
    expect(await nativePlatform.nativePush?.register()).toBe('device-token')
  })

  it('says whether the phone allows notifications, or hasn’t asked', async () => {
    mocks.push.permission = 'denied'
    expect(await nativePlatform.nativePush?.permission()).toBe('denied')
    mocks.push.permission = 'prompt-with-rationale'
    expect(await nativePlatform.nativePush?.permission()).toBe('prompt')
    mocks.push.permission = 'granted'
    expect(await nativePlatform.nativePush?.permission()).toBe('granted')
  })

  it('hands on tapped notifications, but not dismissed ones', () => {
    const handler = vi.fn()
    nativePlatform.nativePush?.onTap(handler)
    const act = mocks.push.handlers.pushNotificationActionPerformed
    const notification = { data: { kind: 'expiry_digest' } }
    act({ actionId: 'dismiss', notification } as never)
    expect(handler).not.toHaveBeenCalled()
    act({ actionId: 'tap', notification } as never)
    expect(handler).toHaveBeenCalledWith('expiry_digest')
  })

  it('says so when notifications are not allowed', async () => {
    mocks.push.permission = 'denied'
    await expect(nativePlatform.nativePush?.register()).rejects.toThrow(/blocked/)
  })
})
