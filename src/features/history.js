export default function historyList({ keys, qcall, isOld, istToday, daysLeft }) {
  return (async () => {
    const out = [], keep = [];
    let batchResult;
    try { batchResult = await qcall('visitHistory', keys); }
    catch (e) { if (!isOld(e)) throw e; }
    if (Array.isArray(batchResult) && batchResult.length === keys.length) {
      batchResult.forEach((visit, index) => {
        if (visit?.retry) { keep.push(keys[index]); return; }
        if (visit && visit.id === keys[index].id) {
          out.push({ ...visit, key: keys[index].key });
          keep.push(keys[index]);
        } else if (visit !== null) throw Error('NET');
      });
    } else {
      // Bound concurrency while preserving the newest-first display order.
      for (let i = 0; i < keys.length; i += 3) {
        const batch = keys.slice(i, i + 3);
        const results = await Promise.allSettled(batch.map(k => qcall('visitGet', k.id, k.key)));
        results.forEach((result, index) => {
          const k = batch[index];
          if (result.status === 'fulfilled') out.push({ ...result.value, key: k.key });
          else if (/\bVISIT\b/.test(String(result.reason))) return;
          keep.push(k);
        });
      }
    }
    const visits = out.filter(v => v.status === 'booked' ? v.date >= istToday() : daysLeft(v.date) >= -3);
    return { keep, visits };
  })();
}
