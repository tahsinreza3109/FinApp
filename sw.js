/* The phone keeps the whole app and opens from that copy at once, with or without internet.
   Give NAME a new number in every upload: that is how the phone learns to fetch the new files. They show at the next page opened. */
const NAME = 'track-4', FILES = ['./', 'style.css', 'icons.js', 'logic.js', 'qr.js', 'sync.js', 'app.js', 'fit.html', 'fit.css', 'fit-logic.js', 'fit.js', 'icon.svg', 'icon-192.png', 'manifest.webmanifest'];
self.addEventListener('install', e => e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => /^(finapp|track)-/.test(k) && k !== NAME).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(caches.open(NAME).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
