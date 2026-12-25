// Sınav Takvimi Planlayıcı — Bildirim (Web Notifications) Service Worker'ı (N3: Android Chrome + Masaüstü)
// Ağ isteklerini önbelleğe almaz; yalnızca showNotification ve bildirime tıklama odaklamasını yönetir.

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          return client.focus()
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow('/')
      }
      return undefined
    })
  )
})
