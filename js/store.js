// Autosave in IndexedDB. The sample is stored as the original file, which is far smaller than decoded audio.
let db = null;

const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('beat-sketch', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => { db = r.result; db.onclose = db.onversionchange = () => { db?.close(); db = null; }; ok(db); };
  r.onerror = () => no(r.error);
});

async function run(mode, fn) {
  // iOS can drop the database connection in the background, so one retry on a new connection.
  for (let attempt = 0; ; attempt++) {
    try {
      const t = (db || await open()).transaction('kv', mode), out = fn(t.objectStore('kv'));
      return await new Promise((ok, no) => {
        t.oncomplete = () => ok(Array.isArray(out) ? out.map(r => r.result) : undefined);
        t.onabort = t.onerror = () => no(t.error);
      });
    } catch (e) {
      db = null;
      if (attempt || e?.name === 'QuotaExceededError') throw e;
    }
  }
}

export const read = () => run('readonly', s => [s.get('project'), s.get('sample')]);
// Pass sample as undefined to leave the stored one alone, null to remove it.
export const write = (project, sample) => run('readwrite', s => {
  s.put(project, 'project');
  if (sample === null) s.delete('sample'); else if (sample) s.put(sample, 'sample');
});
