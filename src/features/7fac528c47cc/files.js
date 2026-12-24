export default function files({ file, payload, $, L, API, call, isOld }) {
  const rawRead = f => new Promise((res, rej) => { if (!f.size) return rej(new Error('EMPTY')); if (f.size > 5242880) return rej(new Error('BIG')); const r = new FileReader(); r.onload = () => res({ name: f.name, type: f.type || 'application/octet-stream', data: r.result }); r.onerror = () => rej(new Error('read')); r.readAsDataURL(f); });
  const readFile = f => new Promise((res, rej) => {
    if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) return rawRead(f).then(d => /;base64,JVBER/.test(d.data) ? res({ ...d, type: 'application/pdf', data: d.data.replace(/^data:[^;]*;/, 'data:application/pdf;') }) : rej(new Error('FILE')), rej);
    if (!/^image\//.test(f.type)) return rej(new Error('FILE'));
    const u = URL.createObjectURL(f), img = new Image();
    img.onload = () => { const m = 1400, s = Math.min(1, m / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u); res({ name: f.name.replace(/\.\w+$/, '') + '.jpg', type: 'image/jpeg', data: c.toDataURL('image/jpeg', .72) }); };
    img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('FILE')); }; img.src = u;
  });
  // Google rejects the CORS preflight required by XMLHttpRequest.upload.
  // Count only bytes acknowledged by the server, never estimated progress.
  async function sendApplication(payload) {
    const panel = $('#transfer'), label = $('#transferLabel'), meter = $('#transferMeter');
    const show = (message, sent, total) => {
      panel.hidden = false;
      label.textContent = message;
      if (total) { meter.max = total; meter.value = sent; }
      else meter.removeAttribute('value');
    };
    const saving = () => show(L('Saving request…', 'आवेदन सहेज रहे हैं…'));
    const direct = () => {
      show(L('Sending documents and saving your request…', 'दस्तावेज़ भेजकर आवेदन सहेज रहे हैं…'));
      return call('createRequest', payload);
    };
    try {
      const size = payload.docs.reduce((sum, d) => sum + d.data.length, 0);
      if (size > 30000000) throw new Error('BIG');
      const step = 1800000;
      // A medium upload fits in one request on fast links. Keep the smaller
      // retryable blocks on slow, metered or unclassified connections.
      const network = globalThis.navigator?.connection;
      const fast = network?.effectiveType === '4g' && !network.saveData;
      if (!API || size <= step || (fast && size <= step*2)) return await direct();
      const data = payload.docs.map(d => d.data.slice(d.data.indexOf(',') + 1)).join('');
      const docs = payload.docs.map(d => {
        const start = d.data.indexOf(',') + 1;
        return { label: d.label, name: d.name, data: d.data.slice(0, start), length: d.data.length - start };
      });
      // Two workers handle full pairs. Include a lone final block in the
      // commit on fast links instead of waiting for another Google redirect.
      const blocks = Math.ceil(data.length / step);
      const stagedSize = fast && blocks >= 3 && blocks % 2 ? (blocks-1)*step : data.length;
      const lastBlock = stagedSize < data.length ? data.slice(stagedSize) : undefined;
      let sent = 0;
      const update = () => show(L('Uploaded ', 'अपलोड हुआ ') + Math.floor(sent * 100 / data.length) + '%', sent, data.length);
      update();
      try {
        let next = 0, failure;
        async function worker() {
          while (!failure && next < stagedSize) {
            const offset = next; next += step;
            const chunk = data.slice(offset, offset + step);
            try {
              const send = () => call('uploadPart', payload.submission, payload.mobile, offset / step, chunk);
              let n;
              try { n = await send(); } catch (e) {
                if (failure || !['NET', 'TIMEOUT'].includes(e.message)) throw e;
                n = await send();
              }
              if (n !== chunk.length) throw new Error('PARTS');
              sent += n; update();
            } catch (e) { failure = failure || e; }
          }
        }
        await Promise.all([worker(), worker()]);
        if (failure) throw failure;
        if (lastBlock) show(L('Sending final documents and saving…','अंतिम दस्तावेज़ भेजकर सहेज रहे हैं…'));
        else saving();
        return await call('createRequest', { ...payload, docs, staged: true, lastBlock });
      } catch (e) {
        // Only retry directly if the server confirmed no write or lacks this feature.
        if (e.message === 'PARTS' || isOld(e)) return await direct();
        if (sent < stagedSize && ['NET', 'TIMEOUT'].includes(e.message)) throw new Error('INTERRUPTED');
        throw e;
      }
    } finally { panel.hidden = true; }
  }
  return payload ? sendApplication(payload) : readFile(file);
}
