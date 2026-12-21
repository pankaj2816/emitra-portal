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
// Alerts that come close together are handled one after the other. If an earlier wake-up already showed this one, the last alert
// is shown again in place (same tag, no second buzz where the phone allows it), never an alert that does not say what it is about.
let pushQ = Promise.resolve();
self.addEventListener('push', e => { pushQ = pushQ.then(onPush, onPush); e.waitUntil(pushQ); });
async function onPush() {
  const c = await caches.open('ss-push'), r = await c.match('cfg'); let cfg = null; try { cfg = r && await r.json(); } catch (x) {}
  let list = null;
  for (let i = 0; cfg && cfg.api && !list && i < 2; i++) try { const j = await (await fetch(cfg.api, { method: 'POST', body: JSON.stringify({ fn: 'pushPeek', a: [cfg.k, cfg.since || 0] }), credentials: 'omit', redirect: 'follow', signal: AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined })).json(); if (Array.isArray(j && j.v)) list = j.v; else if (j && j.e) break; } catch (x) {}
  const o = { icon: 'icon-192.png', badge: 'icon-192.png', data: { url: './owner/#owner' } };
  const show = (m, again) => self.registration.showNotification(m.t, Object.assign({ body: m.b, tag: m.tag || undefined, renotify: !again && !!m.tag }, o));
  if (list && list.length) {
    const last = list[list.length - 1];
    cfg.since = Math.max(...list.map(m => m.at)); cfg.last = { t: last.t, b: last.b, tag: last.tag || 'ss-new' };
    await c.put('cfg', new Response(JSON.stringify(cfg)));
    return Promise.all(list.slice(-4).map(m => show(m)));
  }
  if (list && cfg.last) return show(cfg.last, true);
  return self.registration.showNotification('New chat or form update', Object.assign({ body: 'Details could not load (slow internet). Open the owner app to see it.', tag: 'ss-new' }, o));
}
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
