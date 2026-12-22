// Lets the website be added to a phone home screen. Always tries the network first,
// so customers see the latest version; the saved copy is used when offline, or when the
// network is very slow (no answer in 4 seconds) so the page still opens quickly.
const C = 'emitra-v11';
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(['./', 'icon-192.png']).catch(() => {}))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => /^emitra-v\d+$/.test(x) && x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
// tapping an owner notification opens (or brings back) the owner page
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './owner/#owner', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => { const w = l.find(c => c.url.split('#')[0] === url.split('#')[0]); return w ? w.focus() : self.clients.openWindow(url); }));
});
// owner phone alerts: the shop's Google script sends an empty wake-up; ask it what is new (with this phone's secret key) and show it
self.addEventListener('push', e => e.waitUntil((async () => {
  const c = await caches.open('ss-push');
  const r = await c.match('/cfg') || await c.match('/owner/cfg');
  let cfg, list;
  try {
    cfg = r && await r.json();
    if (cfg && cfg.api) {
      const response = await fetch(cfg.api, {
        method: 'POST', body: JSON.stringify({ fn: 'pushPeek', a: [cfg.k, cfg.since || 0] }),
        credentials: 'omit', redirect: 'follow'
      });
      const j = await response.json();
      if (response.ok && Array.isArray(j.v)) list = j.v;
    }
  } catch (e) { /* A network failure must never replay a previous customer's message. */ }
  const o = { icon: 'icon-192.png', badge: 'icon-192.png', data: { url: './owner/#owner' } };
  if (!list || !list.length) {
    if (list && self.registration.getNotifications && (await self.registration.getNotifications()).length) return;
    return self.registration.showNotification((cfg && cfg.name) || 'New activity', Object.assign({
      body: 'Open the owner app to check for updates.', tag: 'ss-new', silent: true
    }, o));
  }
  await Promise.all(list.slice(-4).map(m => self.registration.showNotification(m.t, Object.assign({ body: m.b, tag: m.tag || undefined, renotify: !!m.tag }, o))));
  // Only advance the cursor after display. Don't resurrect a disabled subscription.
  const current = await c.match('/cfg') || await c.match('/owner/cfg');
  const active = current && await current.json();
  if (active && active.k === cfg.k) {
    active.since = Math.max(active.since || 0, ...list.map(m => m.at));
    delete active.last;
    await c.put('/cfg', new Response(JSON.stringify(active)));
    await c.delete('/owner/cfg');
  }
})()));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  // pages: always ask the server if there is a newer version (cheap when nothing changed), so updates show at once
  // redirect 'manual': a moved page (like /owner to /owner/) goes back to the browser as a redirect; Safari refuses
  // a redirected response served by a service worker
  const net = (r.mode === 'navigate' ? fetch(r.url, { cache: 'no-cache', credentials: 'same-origin', redirect: 'manual' }) : fetch(r)).then(res => { if (res.ok && !res.redirected) { const cp = res.clone(); caches.open(C).then(c => c.put(r, cp)); } return res; });
  // the owner app page (/owner/) never falls back to the customer page
  const own = /\/owner\/?$/.test(new URL(r.url).pathname);
  const clean = m => m && m.redirected ? m.blob().then(b => new Response(b, { status: m.status, statusText: m.statusText, headers: m.headers })) : m;
  const cached = key => caches.open(C).then(cache => cache.match(key, { ignoreSearch: true }));
  const saved = () => cached(r).then(m => m || (r.mode === 'navigate' && !own ? cached('./') : undefined)).then(clean);
  if (r.mode !== 'navigate') return e.respondWith(net.catch(() => saved().then(m => m || Response.error())));
  e.respondWith(new Promise(done => {
    let over = false; const finish = x => { if (!over) { over = true; done(x); } };
    // slow network: use the saved copy of this same page only (never another page)
    const t = setTimeout(() => cached(r).then(clean).then(m => { if (m) finish(m); }), 4000);
    net.then(res => { clearTimeout(t); finish(res); }, () => { clearTimeout(t); saved().then(m => finish(m || Response.error())); });
  }));
});
