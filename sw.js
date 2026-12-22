// Only normal returns to the exact public homepage can skip revalidation.
// A worker restart, manual reload, query, owner page or new build still checks the network.
const C = 'emitra-v21';
const HOME_TTL = 120000;
let homeFreshUntil = 0;
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(C).then(async cache => {
    await cache.addAll([new Request(new URL('./', self.registration.scope), { cache: 'no-cache' })]);
    homeFreshUntil = Date.now() + HOME_TTL;
  }));
});
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => /^emitra-v\d+$/.test(x) && x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
// tapping an owner notification opens (or brings back) the owner page
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './owner/#owner', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => { const w = l.find(c => c.url.split('#')[0] === url.split('#')[0]); return w ? w.focus() : self.clients.openWindow(url); }));
});
// The server sends a wake-up. A slow lookup must never prevent a visible alert.
const alertOptions = { icon: 'owner-icon-192.png', badge: 'brand/badge.png', data: { url: './owner/#owner' } };
async function readAlerts(signal) {
  const cache = await caches.open('ss-push');
  const record = await cache.match('/cfg') || await cache.match('/owner/cfg');
  const cfg = record && await record.json();
  if (!cfg || !cfg.api) return null;
  const response = await fetch(cfg.api, {
    method: 'POST', body: JSON.stringify({ fn: 'pushPeek', a: [cfg.k, cfg.since || 0] }),
    credentials: 'omit', redirect: 'follow', signal
  });
  const result = await response.json();
  if (!response.ok || !Array.isArray(result.v)) return null;
  return { cache, cfg, list: result.v };
}
async function showPush() {
  const registration = self.registration;
  const generic = (duplicate = false) => registration.showNotification('New activity', {
    ...alertOptions, tag: 'ss-new', renotify: !duplicate,
    body: 'Open the owner app to check for updates.'
  });
  const controller = new AbortController();
  let timer, result;
  try {
    result = await Promise.race([
      readAlerts(controller.signal),
      new Promise(resolve => { timer = setTimeout(() => { controller.abort(); resolve(null); }, 3500); })
    ]);
  } catch (e) { result = null; }
  finally { clearTimeout(timer); }
  // A failure gets normal notification settings. A duplicate still has to be visible.
  if (!result) return generic();
  const { cache, cfg, list } = result;
  if (!list.length) return generic(true);
  try {
    await Promise.all(list.slice(-4).map(m => registration.showNotification(m.t, {
      ...alertOptions, body: m.b, tag: m.tag || undefined, renotify: !!m.tag
    })));
  } catch (e) { return generic(); }
  // A cache error after display must not reject the push event.
  try {
    const current = await cache.match('/cfg') || await cache.match('/owner/cfg');
    const active = current && await current.json();
    if (active && active.k === cfg.k) {
      active.since = Math.max(active.since || 0, ...list.map(m => m.at));
      delete active.last;
      await cache.put('/cfg', new Response(JSON.stringify(active)));
      await cache.delete('/owner/cfg');
    }
  } catch (e) { /* The next wake-up can retry the cursor update. */ }
}
self.addEventListener('push', event => event.waitUntil(showPush()));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  // Content-addressed, same-origin modules are immutable. A retry with
  // a different query still takes the normal network route.
  const url = new URL(r.url);
  const module = /^\/src\/features\/([a-f0-9]{12})\/[a-z]+\.js$/.exec(url.pathname);
  if (module && url.search === '?v=' + module[1] && r.cache === 'default' && r.mode !== 'navigate') {
    e.respondWith((async () => {
      const cache = await caches.open(C).catch(() => null);
      const saved = cache && await cache.match(r).catch(() => null);
      if (saved) return saved;
      const response = await fetch(r);
      if (cache && response.ok && !response.redirected && /javascript/i.test(response.headers.get('content-type') || ''))
        await cache.put(r, response.clone()).catch(() => {});
      return response;
    })());
    return;
  }
  const home = r.mode === 'navigate' && r.url === location.origin + '/';
  if (home && r.cache === 'default' && Date.now() < homeFreshUntil) {
    e.respondWith(caches.open(C).then(cache => cache.match(r)).catch(() => null)
      .then(saved => saved || fetch(r)));
    return;
  }
  // redirect 'manual': a moved page (like /owner to /owner/) goes back to the browser as a redirect; Safari refuses
  // a redirected response served by a service worker
  const net = r.mode === 'navigate'
    ? fetch(r.url, { cache: 'no-cache', credentials: 'same-origin', redirect: 'manual' })
    : fetch(r);
  // Even if the cached page wins, keep the network update alive for the next visit.
  e.waitUntil(net.then(res => {
    if (!res.ok || res.redirected) return;
    const copy = res.clone();
    return caches.open(C).then(cache => cache.put(r, copy)).then(() => {
      if (home) homeFreshUntil = Date.now() + HOME_TTL;
    });
  }).catch(() => {}));
  // the owner app page (/owner/) never falls back to the customer page
  const own = /\/owner\/?$/.test(new URL(r.url).pathname);
  const clean = m => m && m.redirected ? m.blob().then(b => new Response(b, { status: m.status, statusText: m.statusText, headers: m.headers })) : m;
  const cached = key => caches.open(C).then(cache => cache.match(key, { ignoreSearch: true }));
  const saved = () => cached(r).then(m => m || (r.mode === 'navigate' && !own ? cached('./') : undefined)).then(clean).catch(() => null);
  if (r.mode !== 'navigate') {
    // Never serve a different feature version to a page after an update.
    const asset = () => caches.open(C).then(cache => cache.match(r)).catch(() => null);
    return e.respondWith(net.catch(() => asset().then(m => m || Response.error())));
  }
  e.respondWith(new Promise(done => {
    let over = false; const finish = x => { if (!over) { over = true; done(x); } };
    // slow network: use the saved copy of this same page only (never another page)
    const t = setTimeout(() => cached(r).then(clean).then(m => { if (m) finish(m); }).catch(() => {}), 1200);
    net.then(res => { clearTimeout(t); finish(res); }, () => { clearTimeout(t); saved().then(m => finish(m || Response.error())); });
  }));
});
