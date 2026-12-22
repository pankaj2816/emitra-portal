export default function timing({language, queue, initial}) {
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
  const slow = [0,0,0];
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
      const index = language * 12 + Number(cached) * 6 + bucket;
      bins[index] = Math.min(999, bins[index] + 1);
      out.paintBins = bins;
    }
    out.ttfbMax = Math.max(prior.ttfbMax || prior.ttfb || 0, sample.ttfb || 0);
    if (calls) {
      const n = prior.catalogueCount || ('catalogue' in prior ? 1 : 0);
      out.catalogueCount = Math.min(999, n + calls);
      out.catalogue = Math.round(((prior.catalogue || 0) * n + sum) / (n + calls));
      out.catalogueMax = Math.max(prior.catalogueMax || prior.catalogue || 0, max);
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
    if (!base) ({base,last} = initial());
    // Another page may already have queued this draft since the last save.
    if (queue.changed(last)) {
      base = {};
      if (committed) {
        painted = true;
        calls -= committed.calls; sum -= committed.sum; failures -= committed.failures;
        pairs -= committed.pairs; processing -= committed.processing; outside -= committed.outside;
        slow.forEach((n,i) => slow[i] = n - committed.slow[i]);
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
      slow.fill(0);
    } else if (typeof result === 'string') {
      last = result;
      committed = {calls,sum,failures,pairs,processing,outside,slow:slow.slice()};
      tailMax = 0;
    }
  }
  return {
    cacheHit() { cached = true; },
    hide() { active = false; persist(true); },
    checkpoint() { if (active) persist(false); },
    finish(ms,ok,serverMs) {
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
