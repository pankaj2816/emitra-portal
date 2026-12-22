import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// Run the actual Apps Script transfer helpers with disposable cache doubles.
export function uploadFixture() {
  const code = readFileSync('apps-script/Code.gs', 'utf8');
  const entries = new Map(), limits = new Map();
  const CacheService = {
    getScriptCache: () => ({ get: k => limits.get(k), put: (k,v) => limits.set(k,v) }),
    getUserCache: () => ({
      putAll(values, ttl) {
        if (ttl !== 1800) throw Error('Invalid expiry');
        for (const [k,v] of Object.entries(values)) {
          if (Buffer.byteLength(v) > 90000) throw Error('Oversize');
          entries.set(k,v);
        }
      },
      removeAll: keys => keys.forEach(k => entries.delete(k)),
      getAll: keys => Object.fromEntries(keys.map(k => [k, entries.get(k)]))
    })
  };
  const source = code.slice(code.indexOf('function cnt_'), code.indexOf('function doGet')) +
    code.slice(code.indexOf('const PART_SIZE_'), code.indexOf('function doPost'));
  const f = vm.runInNewContext(source + '\n({uploadPart_,restoreParts_})', {
    CacheService, sha_: text => createHash('sha256').update(text).digest('hex')
  });
  return { ...f, entries };
}
