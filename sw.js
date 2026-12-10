/* Service worker de ToPo-CaSa: funciona sin internet y permite instalar la app.
   - Páginas: red primero (para recibir actualizaciones) y, si no hay red, la copia guardada.
   - Archivos estáticos y fuentes: copia guardada primero y se refresca en segundo plano.
   - /api/*: siempre por red (Yerleny necesita internet). */
const V = 'topocasa-v1';
const SHELL = ['./', 'index.html', 'yerleny.js', 'yerleny.css', 'config.js', 'manifest.webmanifest', 'logo.svg', 'favicon.svg', 'favicon-32.png', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => { })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin === location.origin && u.pathname.startsWith('/api/')) return;
  if (!/^https?:$/.test(u.protocol)) return;
  if (r.mode === 'navigate') {
    e.respondWith(fetch(r).then(res => { const c = res.clone(); caches.open(V).then(x => x.put('index.html', c)); return res }).catch(() => caches.match('index.html').then(m => m || caches.match('./'))));
    return;
  }
  e.respondWith(caches.match(r).then(hit => {
    const red = fetch(r).then(res => { if (res && (res.ok || res.type === 'opaque')) { const c = res.clone(); caches.open(V).then(x => x.put(r, c)) } return res }).catch(() => hit);
    return hit || red;
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    const c = cs[0]; if (c) { c.focus(); if (e.notification.data && e.notification.data.go && c.navigate) c.navigate(e.notification.data.go).catch(() => { }); return }
    return self.clients.openWindow('./');
  }));
});
