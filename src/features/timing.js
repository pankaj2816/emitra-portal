export default function timing({language, API}) {
  const key = 'ss-timing-v1', prefix = 'ss-pending-speed-';
  function read(k = key) {
    let previous;
    try { previous = JSON.parse(localStorage.getItem(k)); } catch (e) {}
    // Do not forward arbitrary stored fields, even if the storage entry was modified.
    const report = {};
    for (const k of ['dns','connect','wait','ttfb','fcp','lcp','catalogue','worker','catalogueCount','catalogueFailures','catalogueMax','navigationCount','ttfbMax','processing','outside','pairCount']) {
      const n = previous?.[k];
      if (Number.isInteger(n) && n >= 0 && n <= 60000) report[k] = n;
    }
    if (Array.isArray(previous?.paintBins) && previous.paintBins.length === 24 &&
        previous.paintBins.every(n => Number.isInteger(n) && n >= 0 && n <= 999)) report.paintBins = previous.paintBins;
    if (Array.isArray(previous?.slow) && previous.slow.length === 3 &&
        previous.slow.every(n => Number.isInteger(n) && n >= 0 && n <= 999)) report.slow = previous.slow;
    const groups = previous?.groups;
    if (Array.isArray(groups) && groups.length === 6 &&
        groups.every((n,i)=>Number.isInteger(n) && n>=0 && n<=(i%2 ? 60000*groups[i-1] : Math.min(999,report.catalogueCount || 0)))) report.groups = groups;
    return report;
  }
  // One random number per batch, never a visitor or account identifier.
  const pending = () => Object.keys(localStorage).filter(k => k.startsWith(prefix) && /^\d{1,16}$/.test(k.slice(prefix.length)));
  const ack = id => { try { localStorage.removeItem(prefix + id); } catch (e) {} };
  function seal(data) {
    const id = Math.floor(Math.random() * Number.MAX_SAFE_INTEGER);
    const keys = pending();
    if (keys.length >= 12 || localStorage.getItem(prefix + id)) return;
    localStorage.setItem(prefix + id, JSON.stringify(data));
    return id;
  }
  let prior, begun;
  const deliver = (batch,data,retry=false) => {
    try {
      if (retry) {
        const key = prefix+batch, old = JSON.parse(localStorage.getItem(key));
        if (!old || old.retryAt > Date.now()) return;
        // Reserve retries before sending, even if the tab closes during fetch.
        const attempts = Math.min(6,(Number(old.attempts)||0)+1);
        localStorage.setItem(key,JSON.stringify({...data,attempts,retryAt:Date.now()+15000*2**attempts}));
      }
      fetch(API,{method:'POST',credentials:'omit',keepalive:true,
        body:JSON.stringify({fn:'reportSpeed',batch,timing:data,retry})})
        .then(r=>r.json()).then(r=>{ if (r.recorded) ack(batch); }).catch(()=>{});
    } catch (e) {} // A sealed batch stays available for the next visit.
  };
  const queue = {
    changed(last) {
      try { return (localStorage.getItem(key) || null) !== (last || null); } catch (e) { return false; }
    },
    save(data,last) {
      try {
        const value = JSON.stringify(data);
        if (last !== undefined && (localStorage.getItem(key) || null) === (last || null)) {
          localStorage.setItem(key,value);
          return value;
        }
        // Another tab owns the shared draft. Keep its data intact.
        if (last !== undefined && seal(data) != null) return true;
        return undefined;
      } catch (e) {}
      return last;
    },
    send(data,last) {
      try {
        if (typeof fetch !== 'function') return false;
        const batch = seal(data);
        if (batch == null) return false;
        if (last && localStorage.getItem(key) === last) localStorage.removeItem(key);
        deliver(batch,data);
        return true;
      } catch (e) { return false; }
    }
  };
  let draft;
  try { draft = localStorage.getItem(key); } catch (e) {}

  const initial = () => ({base:queue.changed(draft) ? {} : read(),last:draft});
  // Select at most one prior batch per refresh. Sending waits for the response.
  function begin() {
    if (begun) return;
    begun = true;
    try {
      const rank = d => d.catalogueFailures ? 3 : d.catalogueMax >= 2000 ? 2 : d.catalogueCount ? 1 : 0;
      const valid = d => 'ttfb' in d && (d.catalogueCount || d.paintBins);
      for (const k of pending().slice(0,12)) {
        const id = Number(k.slice(prefix.length)), data = read(k);
        if (!valid(data)) { ack(id); continue; }
        if (JSON.parse(localStorage.getItem(k))?.retryAt > Date.now()) continue;
        if (!prior || rank(data)>rank(prior[1])) prior = [id,data];
      }
      if (base || !draft || queue.changed(draft)) return;
      const data = read();
      if (!valid(data) || (prior && rank(data)<=rank(prior[1]))) return;
      const id = seal(data);
      if (id == null) return;
      prior = [id,data];
      if (!queue.changed(draft)) localStorage.removeItem(key);
      draft = null;
    } catch (e) {}
  }
  const sample = {};
  let cached = false, active = true;
  // The mutable draft is never sent. The queue seals each submitted batch.
  let base, last;
  const record = (k, ms) => {
    if (Number.isFinite(ms)) sample[k] = Math.min(60000, Math.max(0, Math.round(ms)));
  };
  // Six FCP bins per language and local catalogue hit/miss combination.
  // Only bounded counts cross the network. Repeated saves replace this visit.

  let painted = false;
  let calls = 0, sum = 0, max = 0, failures = 0;
  const slow = [0,0,0], groups = Array(6).fill(0);
  // Count and sum for a latency-independent draw, slow calls, and failures.
  const add = (i,ms) => { if (groups[i]<999) { groups[i]++; groups[i+1]+=ms; } };
  let pairs = 0, processing = 0, outside = 0;
  const save = () => {
    const prior = base;
    if (painted && !calls) return;
    const out = { ...prior, ...sample };
    const count = Math.min(998, prior.navigationCount || ('ttfb' in prior ? 1 : 0));
    out.navigationCount = count + Number(!painted);
    if (!painted && 'fcp' in sample) {
      const bins = prior.paintBins ? prior.paintBins.slice() : Array(24).fill(0);
      const bucket = [150,300,1000,3000,6000].filter(n => sample.fcp >= n).length;
      const index = language(sample.fcp) * 12 + Number(cached) * 6 + bucket;
      bins[index] = Math.min(999, bins[index] + 1);
      out.paintBins = bins;
    }
    out.ttfbMax = Math.max(prior.ttfbMax || prior.ttfb || 0, sample.ttfb || 0);
    if (calls) {
      const n = prior.catalogueCount || ('catalogue' in prior ? 1 : 0);
      out.catalogueCount = Math.min(999, n + calls);
      out.catalogue = Math.round(((prior.catalogue || 0) * n + sum) / (n + calls));
      out.catalogueMax = Math.max(prior.catalogueMax || prior.catalogue || 0, max);
      out.groups = groups.map((n,i)=>n+(prior.groups?.[i]||0));
      for (let i=0;i<6;i+=2) if (out.groups[i]>999) {
        out.groups[i+1]=Math.round(999*out.groups[i+1]/out.groups[i]); out.groups[i]=999;
      }
      out.slow = slow.map((n,i) => Math.min(999,n + (prior.slow?.[i] || 0)));
      out.catalogueFailures = Math.min(999, (prior.catalogueFailures || 0) + failures);
    }
    if (pairs) {
      const n = prior.pairCount || ('processing' in prior && 'outside' in prior ? 1 : 0);
      out.pairCount = Math.min(999,n + pairs);
      out.processing = Math.round(((prior.processing || 0) * n + processing) / (n + pairs));
      out.outside = Math.round(((prior.outside || 0) * n + outside) / (n + pairs));
    }

    return out;
  };
  const nav = performance.getEntriesByType('navigation')[0];
  if (!nav) return null;
  record('dns', nav.domainLookupEnd - nav.domainLookupStart);
  record('connect', nav.connectEnd - nav.connectStart);
  record('wait', nav.responseStart - nav.requestStart);
  record('ttfb', nav.responseStart);
  record('worker', nav.workerStart ? 1 : 0);
  record('fcp', performance.getEntriesByName?.('first-contentful-paint')[0]?.startTime);
  for (const type of ['paint','largest-contentful-paint']) try {
    new PerformanceObserver(list => {
      if (!active) return;
      for (const e of list.getEntries()) {
        if (e.name === 'first-contentful-paint') record('fcp', e.startTime);
        if (e.entryType === 'largest-contentful-paint') record('lcp', e.startTime);
      }
    }).observe({ type, buffered: true });
  } catch (e) {}
  let committed, tailMax = 0;
  function persist(exiting) {
    if (!painted) record('fcp', performance.getEntriesByName?.('first-contentful-paint')[0]?.startTime);
    if (!base) ({base,last} = initial());
    // Another page may already have queued this draft since the last save.
    if (queue.changed(last)) {
      base = {};
      if (committed) {
        painted = true;
        calls -= committed.calls; sum -= committed.sum; failures -= committed.failures;
        pairs -= committed.pairs; processing -= committed.processing; outside -= committed.outside;
        slow.forEach((n,i) => slow[i] = n - committed.slow[i]);
        groups.forEach((n,i)=>groups[i]=n-committed.groups[i]);
        max = tailMax;
      }
      committed = null;
    }
    const data = save();
    if (!data) return;
    const send = calls && (max >= 4000 || failures || (exiting && Math.random() < 0.1));
    const result = (send && queue.send(data,last)) || queue.save(data,last);
    if (result === true) {
      painted = true;
      base = {}; last = null; committed = null; tailMax = 0;
      calls = sum = max = failures = pairs = processing = outside = 0;
      slow.fill(0); groups.fill(0);
    } else if (typeof result === 'string') {
      last = result;
      committed = {calls,sum,failures,pairs,processing,outside,slow:slow.slice(),groups:groups.slice()};
      tailMax = 0;
    }
  }
  return {
    begin,
    cacheHit() { cached = true; },
    hide() { active = false; persist(true); },
    checkpoint() { if (active) persist(false); },
    finish(ms,ok,serverMs) {
      if (prior) { deliver(...prior,true); prior = null; }
      begun = false;
      if (Math.random()<0.1) add(0,ms);
      if (ms>=2000) add(2,ms);
      if (!ok) add(4,ms);
      tailMax = Math.max(tailMax,ms);
      calls++; sum += ms; max = Math.max(max, ms);
      [2000,4000,6000].forEach((limit,i) => { if (ms >= limit) slow[i]++; });
      if (!ok) failures++;
      if (ok && Number.isInteger(serverMs) && serverMs >= 0 && serverMs <= ms) {
        pairs++; processing += serverMs; outside += ms - serverMs;
      }
      persist(!active);
    }
  };
}
