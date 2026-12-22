export default function historyList({ keys, qcall, istToday, daysLeft }) {
  return (async () => {
    const out = [], keep = [];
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
    const visits = out.filter(v => v.status === 'booked' ? v.date >= istToday() : daysLeft(v.date) >= -3);
    return { keep, visits };
  })();
}
