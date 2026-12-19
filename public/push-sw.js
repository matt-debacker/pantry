// Web push handling for the daily expiry digest (issue #10). Workbox's generated
// service worker loads this file with importScripts (see vite.config.ts).

function readMessage(data) {
  try {
    return (data && data.json()) || {}
  } catch {
    // Browsers may revoke a subscription whose pushes show nothing, so a
    // malformed message still shows a notification.
    return {}
  }
}

// Only ever opens a page of Shelf To Table itself.
function samePageUrl(url) {
  try {
    const target = new URL(url || '/', self.location.origin)
    return target.origin === self.location.origin ? target.href : self.location.origin + '/'
  } catch {
    return self.location.origin + '/'
  }
}

self.addEventListener('push', (event) => {
  const message = readMessage(event.data)
  event.waitUntil(
    self.registration.showNotification(message.title || 'Shelf To Table', {
      body: message.body || 'Some food is expiring soon.',
      icon: '/favicon.svg',
      // A newer digest replaces an older one still on screen.
      tag: 'expiry-digest',
      data: { url: samePageUrl(message.url) },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = samePageUrl(event.notification.data && event.notification.data.url)
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
      const open = windows.find((client) => client.url.startsWith(self.location.origin))
      if (!open) return self.clients.openWindow(url)
      const focused = (await open.focus()) || open
      if (focused.url === url) return focused
      // navigate() fails for a tab this worker doesn't control yet; open a new one then.
      return focused.navigate(url).catch(() => self.clients.openWindow(url))
    }),
  )
})
