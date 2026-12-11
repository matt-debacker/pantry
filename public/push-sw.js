// Web push handling for the daily expiry digest (issue #10). Workbox's generated
// service worker loads this file with importScripts (see vite.config.ts).

self.addEventListener('push', (event) => {
  const message = event.data ? event.data.json() : {}
  event.waitUntil(
    self.registration.showNotification(message.title || 'Pantry', {
      body: message.body || '',
      icon: '/favicon.svg',
      // A newer digest replaces an older one still on screen.
      tag: 'expiry-digest',
      data: { url: message.url || '/' },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => client.url.startsWith(self.location.origin))
      return open ? open.focus() : self.clients.openWindow(url)
    }),
  )
})
