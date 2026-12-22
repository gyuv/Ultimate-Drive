// Minimal service worker: makes the web app installable and keeps the app shell available
// offline. API calls, events and files are never cached (always live from the server).
const CACHE = 'ud-shell-v2';
const SHELL = ['/', '/style.css', '/app.js', '/web-api.js', '/files.js', '/ui.js', '/theme.js', '/fs-client.js', '/login', '/login.js', '/assets/icon.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== CACHE).map((x) => caches.delete(x))))); self.clients.claim(); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || /^\/(api|events|fs|auth|logout)/.test(u.pathname)) return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); } return r; }).catch(() => caches.match(e.request)));
});
