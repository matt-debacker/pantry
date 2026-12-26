// @vitest-environment node
import { readFileSync } from 'node:fs'
import { vi } from 'vitest'

type Listener = (event: Record<string, unknown>) => void

/** Runs public/push-sw.js against a stand-in service worker and returns its listeners. */
function loadWorker(windows: { url: string }[] = []) {
  const listeners: Record<string, Listener> = {}
  const self = {
    location: { origin: 'https://pantry.example' },
    addEventListener: (type: string, listener: Listener) => (listeners[type] = listener),
    registration: { showNotification: vi.fn(async () => {}) },
    clients: {
      matchAll: vi.fn(async () => windows),
      openWindow: vi.fn(async () => null),
    },
  }
  new Function('self', readFileSync('public/push-sw.js', 'utf8'))(self)
  return { listeners, self }
}

async function fire(listener: Listener, event: Record<string, unknown>) {
  let work: Promise<unknown> = Promise.resolve()
  listener({ ...event, waitUntil: (promise: Promise<unknown>) => (work = promise) })
  await work
}

describe('push service worker', () => {
  it('shows the digest, keeping its link inside Shelf To Table', async () => {
    const { listeners, self } = loadWorker()
    const data = {
      json: () => ({ title: 'Shelf To Table: 1 expired', body: 'Expired: Milk', url: '/' }),
    }
    await fire(listeners.push, { data })
    expect(self.registration.showNotification).toHaveBeenCalledWith('Shelf To Table: 1 expired', {
      body: 'Expired: Milk',
      icon: '/pwa-192.png',
      tag: 'expiry-digest',
      data: { url: 'https://pantry.example/' },
    })

    const evil = { json: () => ({ title: 'x', url: 'https://evil.example/' }) }
    await fire(listeners.push, { data: evil })
    expect(self.registration.showNotification).toHaveBeenLastCalledWith(
      'x',
      expect.objectContaining({ data: { url: 'https://pantry.example/' } }),
    )
  })

  it('still shows a notification for a message that is not JSON', async () => {
    const { listeners, self } = loadWorker()
    await fire(listeners.push, { data: { json: () => JSON.parse('not json') } })
    expect(self.registration.showNotification).toHaveBeenCalledWith(
      'Shelf To Table',
      expect.objectContaining({ body: 'Some food is expiring soon.' }),
    )
  })

  it('opens Shelf To Table when tapped, or focuses and moves an open window', async () => {
    const notification = { close: vi.fn(), data: { url: 'https://pantry.example/' } }
    const closed = loadWorker()
    await fire(closed.listeners.notificationclick, { notification })
    expect(closed.self.clients.openWindow).toHaveBeenCalledWith('https://pantry.example/')

    const open = {
      url: 'https://pantry.example/recipes',
      focus: vi.fn(async () => open),
      navigate: vi.fn(async () => open),
    }
    const running = loadWorker([open])
    await fire(running.listeners.notificationclick, { notification })
    expect(open.focus).toHaveBeenCalled()
    expect(open.navigate).toHaveBeenCalledWith('https://pantry.example/')
    expect(notification.close).toHaveBeenCalled()
  })

  it('opens a new window when the open tab can’t be moved', async () => {
    const notification = { close: vi.fn(), data: { url: 'https://pantry.example/' } }
    const open = {
      url: 'https://pantry.example/recipes',
      focus: vi.fn(async () => open),
      navigate: vi.fn(async () => Promise.reject(new TypeError('not controlled'))),
    }
    const running = loadWorker([open])
    await fire(running.listeners.notificationclick, { notification })
    expect(running.self.clients.openWindow).toHaveBeenCalledWith('https://pantry.example/')
  })
})
