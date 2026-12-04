// VitalMedX: lets the phone install the platform as an app. No offline caching (data must always be live).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
