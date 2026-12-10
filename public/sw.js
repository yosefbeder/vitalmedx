// VitalMedX: lets the phone install the platform as an app + shows notifications (v2.31). No offline caching (data must always be live).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'إشعار جديد', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'إشعار جديد', { body: d.body || '', tag: d.tag, icon: d.icon || '/icons/navy-192.png', badge: d.icon || '/icons/navy-192.png', dir: 'rtl', lang: 'ar', data: { url: d.url || '/' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close(); const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => { for (const c of cs) if ('focus' in c) { c.navigate && c.url !== new URL(url, self.location.origin).href && url !== '/' ? c.navigate(url) : null; return c.focus(); } return self.clients.openWindow(url); }));
});
