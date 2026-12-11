// Guarda la app para que abra rápido y funcione con mala señal. Los datos siempre vienen de Firebase.
const C = 'comida-rapida-v9';
const PRE = ['./', './index.html', './app.js', './shared/lib.js', './shared/config.js', './shared/styles.css', './manifest.webmanifest', './icon-192.png', './icon-512.png', './media/arma.jpg'];
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(C).then((c) => Promise.all(PRE.map((u) => c.add(u).catch(() => {}))))); });
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== C).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  const ok = u.origin === location.origin || /^(www\.gstatic\.com|unpkg\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)$/.test(u.hostname);
  if (!ok) return; // Firestore y los mapas van directo a internet
  if (u.pathname.endsWith('.mp4') || e.request.headers.has('range')) return; // videos directo
  // Primero la red (versión más nueva); si no hay señal, la copia guardada
  e.respondWith(fetch(e.request).then((res) => { if (res && (res.ok || res.type === 'opaque')) { const cp = res.clone(); caches.open(C).then((c) => c.put(e.request, cp)); } return res; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || (e.request.mode === 'navigate' ? caches.match('./index.html') : new Response('Sin conexión', { status: 503 })))));
});
