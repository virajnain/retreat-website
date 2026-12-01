// Offline copy for the house. Pages, code and styles come from the network when there is one (so a fix shows up on
// the next load) and from the cache when there isn't; art, fonts and faces come from the cache first. The schedule
// itself is kept in localStorage by app.js, and API calls always go to the network.
const V = 'ws-v2';
const SHELL = ['/', '/app.js', '/app.css', '/manifest.webmanifest', '/img/icon.svg', '/img/lodge.webp', '/img/ground.webp', '/img/paint.webp'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin') || url.pathname === '/signin' || url.pathname === '/signout' || url.pathname === '/bus') return;
  const cacheFirst = /^\/(photo|img|fonts)\//.test(url.pathname);
  const key = req.mode === 'navigate' && url.pathname === '/' ? '/' : req;   // the app shell is one entry, whatever the #hash
  e.respondWith(caches.open(V).then(async c => {
    if (cacheFirst) {
      const hit = await c.match(req);
      return hit || fetch(req).then(r => { if (r.ok) c.put(req, r.clone()); return r; });
    }
    try {
      const r = await fetch(req);
      // never cache a sign-in redirect as the app
      if (r.ok && !r.redirected) c.put(key, r.clone());
      return r;
    } catch {
      return (await c.match(key)) || Response.error();
    }
  }));
});
