// Lets the website be added to a phone home screen. Always tries the network first,
// so customers see the latest version; the saved copy is used when offline, or when the
// network is very slow (no answer in 4 seconds) so the page still opens quickly.
const C = 'emitra-v10';
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(['./', 'icon-192.png']).catch(() => {}))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C && x !== 'ss-push').map(x => caches.delete(x)))).then(() => self.clients.claim())));
// tapping an owner notification opens (or brings back) the owner page
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './owner/#owner', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => { const w = l.find(c => c.url.split('#')[0] === url.split('#')[0]); return w ? w.focus() : self.clients.openWindow(url); }));
});
// owner phone alerts: the shop's Google script sends an empty wake-up; ask it what is new (with this phone's secret key) and show it
self.addEventListener('push', e => e.waitUntil((async () => {
  const c = await caches.open('ss-push'), r = await c.match('cfg'); let cfg = null; try { cfg = r && await r.json(); } catch (x) {}
  let list = [];
  if (cfg && cfg.api) try { const j = await (await fetch(cfg.api, { method: 'POST', body: JSON.stringify({ fn: 'pushPeek', a: [cfg.k, cfg.since || 0] }), credentials: 'omit', redirect: 'follow' })).json(); list = (j && j.v) || []; } catch (x) {}
  const o = { icon: 'icon-192.png', badge: 'icon-192.png', data: { url: './owner/#owner' } };
  // nothing new for this phone (an alert was already shown, e.g. from a second wake-up): show the last alerts again in
  // place (same tag, so no extra alert on screen) rather than an alert that says nothing
  if (!list.length && cfg && cfg.last && cfg.last.length) return Promise.all(cfg.last.map(m => self.registration.showNotification(m.t, Object.assign({ body: m.b, tag: m.tag || 'ss-new', renotify: false, silent: true }, o))));
  if (!list.length) return self.registration.showNotification((cfg && cfg.name) || 'New activity', Object.assign({ body: 'Something new on your website. Open the owner app to see it.', tag: 'ss-new' }, o));
  cfg.since = Math.max(...list.map(m => m.at)); cfg.last = list.slice(-4).map(m => ({ t: m.t, b: m.b, tag: m.tag })); await c.put('cfg', new Response(JSON.stringify(cfg)));
  await Promise.all(list.slice(-4).map(m => self.registration.showNotification(m.t, Object.assign({ body: m.b, tag: m.tag || undefined, renotify: !!m.tag }, o))));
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
  const saved = () => caches.match(r, { ignoreSearch: true }).then(m => m || (r.mode === 'navigate' && !own ? caches.match('./') : undefined)).then(clean);
  if (r.mode !== 'navigate') return e.respondWith(net.catch(() => saved().then(m => m || Response.error())));
  e.respondWith(new Promise(done => {
    let over = false; const finish = x => { if (!over) { over = true; done(x); } };
    // slow network: use the saved copy of this same page only (never another page)
    const t = setTimeout(() => caches.match(r, { ignoreSearch: true }).then(clean).then(m => { if (m) finish(m); }), 4000);
    net.then(res => { clearTimeout(t); finish(res); }, () => { clearTimeout(t); saved().then(m => finish(m || Response.error())); });
  }));
});
