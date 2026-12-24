// لوحة إدارة PrimeView — عامل الخدمة: لإشعارات الطلبات فقط (لا يحفظ أي ملف ولا أي بيانات)
const BASE = new URL('./', self.registration.scope);
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data.json(); } catch { /* رسالة غير مفهومة: تنبيه عام */ }
  e.waitUntil(self.registration.showNotification(m.title || 'إدارة PrimeView', {
    body: m.body || '', tag: m.tag || 'pv', renotify: true, lang: 'ar', dir: 'rtl',
    icon: new URL('icons/icon-192.png', BASE).href, badge: new URL('icons/badge.png', BASE).href, vibrate: [200, 100, 200], data: { path: m.path || '' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const path = e.notification.data?.path || '';
  e.waitUntil((async () => {
    const c = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find((x) => x.url.startsWith(BASE.href));
    // اللوحة مفتوحة: ننبّهها لتفتح الشاشة دون إعادة تحميل (قد تكون فيها تغييرات لم تُحفظ)
    if (c) { await c.focus().catch(() => {}); c.postMessage({ type: 'pv-open', path }); return; }
    await self.clients.openWindow(new URL(`#/${path}`, BASE).href);
  })());
});
