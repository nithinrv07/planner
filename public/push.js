// Loaded by the service worker. Shows alerts while the planner is closed.
self.addEventListener('push', (e) => {
  const m = e.data?.json() || {}
  e.waitUntil(
    self.registration.showNotification(m.title || 'Planner', {
      body: m.body,
      tag: m.tag,
      icon: '/icon-192.png',
      data: { url: m.url || '/' },
    }),
  )
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = new URL(e.notification.data.url, self.location.origin).href
  e.waitUntil(
    (async () => {
      const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      if (!open) return self.clients.openWindow(url)
      await open.focus()
      open.postMessage({ hash: new URL(url).hash })
    })(),
  )
})
