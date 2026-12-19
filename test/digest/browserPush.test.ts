import { vi } from 'vitest'
import {
  isThisBrowserSubscribed,
  NotificationsBlockedError,
  pushSupport,
  subscribeThisBrowser,
} from '../../src/digest/browserPush'

const KEY = 'BAAB' // decodes to bytes [4, 0, 1]

function stubBrowser({
  userAgent = 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140',
  standalone = false,
  permission = 'granted' as NotificationPermission,
  existing = null as PushSubscription | null,
} = {}) {
  const subscription = {
    toJSON: () => ({ endpoint: 'https://push.example/1', keys: { p256dh: 'key', auth: 'secret' } }),
  } as unknown as PushSubscription
  const pushManager = {
    getSubscription: vi.fn(async () => existing),
    subscribe: vi.fn(async () => subscription),
  }
  const registration = { pushManager }
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent)
  vi.stubGlobal('PushManager', class {})
  vi.stubGlobal(
    'Notification',
    Object.assign(class {}, {
      permission,
      requestPermission: vi.fn(async () => permission),
    }),
  )
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: standalone && query.includes('standalone'),
  }))
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: Promise.resolve(registration), getRegistration: async () => registration },
  })
  return pushManager
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  Reflect.deleteProperty(navigator, 'serviceWorker')
})

describe('pushSupport', () => {
  it('is ready in a browser with web push', () => {
    stubBrowser()
    expect(pushSupport(KEY)).toBe('ready')
  })

  it('asks iPhone users to add Shelf To Table to the Home Screen first', () => {
    stubBrowser({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' })
    expect(pushSupport(KEY)).toBe('install')
    stubBrowser({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)', standalone: true })
    expect(pushSupport(KEY)).toBe('ready')
  })

  it('reports a browser without push, and an app built without a key', () => {
    stubBrowser()
    Reflect.deleteProperty(navigator, 'serviceWorker')
    expect(pushSupport(KEY)).toBe('unsupported')
    expect(pushSupport('')).toBe('unconfigured')
  })
})

describe('subscribeThisBrowser', () => {
  it('asks permission, then subscribes with the app’s key', async () => {
    const pushManager = stubBrowser()
    expect(await subscribeThisBrowser(KEY)).toEqual({
      endpoint: 'https://push.example/1',
      p256dh: 'key',
      auth: 'secret',
    })
    expect(pushManager.subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: Uint8Array.from([4, 0, 1]),
    })
  })

  const existingWith = (key: number[]) =>
    ({
      options: { applicationServerKey: Uint8Array.from(key).buffer },
      unsubscribe: vi.fn(async () => true),
      toJSON: () => ({ endpoint: 'https://push.example/old', keys: { p256dh: 'k', auth: 'a' } }),
    }) as unknown as PushSubscription

  it('reuses a subscription the browser already has with the same key', async () => {
    const pushManager = stubBrowser({ existing: existingWith([4, 0, 1]) })
    expect((await subscribeThisBrowser(KEY)).endpoint).toBe('https://push.example/old')
    expect(pushManager.subscribe).not.toHaveBeenCalled()
  })

  it('replaces a subscription made with an older key', async () => {
    const existing = existingWith([4, 9, 9])
    const pushManager = stubBrowser({ existing })
    expect((await subscribeThisBrowser(KEY)).endpoint).toBe('https://push.example/1')
    expect(existing.unsubscribe).toHaveBeenCalled()
    expect(pushManager.subscribe).toHaveBeenCalled()
  })

  it('gives up when no service worker is running', async () => {
    vi.useFakeTimers()
    stubBrowser()
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { ready: new Promise(() => {}) },
    })
    const result = expect(subscribeThisBrowser(KEY)).rejects.toThrow('Reload and try again')
    await vi.advanceTimersByTimeAsync(10_000)
    await result
    vi.useRealTimers()
  })

  it('rejects a malformed key before asking permission', async () => {
    stubBrowser()
    await expect(subscribeThisBrowser('not base64!')).rejects.toThrow()
    expect(Notification.requestPermission).not.toHaveBeenCalled()
  })

  it('explains when notifications are blocked', async () => {
    stubBrowser({ permission: 'denied' })
    await expect(subscribeThisBrowser(KEY)).rejects.toBeInstanceOf(NotificationsBlockedError)
  })
})

describe('isThisBrowserSubscribed', () => {
  it('needs both permission and a subscription', async () => {
    stubBrowser({ existing: {} as PushSubscription })
    expect(await isThisBrowserSubscribed()).toBe(true)
    stubBrowser()
    expect(await isThisBrowserSubscribed()).toBe(false)
    stubBrowser({ permission: 'default', existing: {} as PushSubscription })
    expect(await isThisBrowserSubscribed()).toBe(false)
    Reflect.deleteProperty(navigator, 'serviceWorker')
    vi.unstubAllGlobals()
    expect(await isThisBrowserSubscribed()).toBe(false)
  })
})
