// IndexedDB. One store, with these keys:
//   current        id of the open project
//   p:<id>         { id, name, updated, project }
//   s:<sample id>  { id, name, bytes }: the original audio file, far smaller than decoded audio.
//                  Copies of a project share it.
//   project, sample: what version 1 saved. Read once to make the first project, then left alone as a safety copy.
let db = null;

const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('beat-sketch', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => { db = r.result; db.onclose = db.onversionchange = () => { db?.close(); db = null; }; ok(db); };
  r.onerror = () => no(r.error);
});

// fn gets the store and returns an array of requests. Everything in one call succeeds or fails together.
export async function run(mode, fn) {
  // iOS can drop the database connection in the background, so one retry on a new connection.
  for (let attempt = 0; ; attempt++) {
    try {
      const t = (db || await open()).transaction('kv', mode), out = fn(t.objectStore('kv')) || [];
      return await new Promise((ok, no) => {
        t.oncomplete = () => ok(out.map(r => r.result));
        t.onabort = t.onerror = () => no(t.error);
      });
    } catch (e) {
      db = null;
      if (attempt || e?.name === 'QuotaExceededError') throw e;
    }
  }
}
export const get = async (...keys) => run('readonly', s => keys.map(k => s.get(k)));
export const all = async () => (await run('readonly', s => [s.getAll(IDBKeyRange.bound('p:', 'p;'))]))[0];

// Removes audio that no project uses any more. `keep` is a set of sample ids still needed.
export async function tidy(keep = new Set()) {
  const used = new Set([...keep, ...(await all()).map(p => p.project.sampleId)]);
  const [keys] = await run('readonly', s => [s.getAllKeys(IDBKeyRange.bound('s:', 's;'))]);
  const gone = keys.filter(k => !used.has(k.slice(2)));
  if (gone.length) await run('readwrite', s => { for (const k of gone) s.delete(k); });
}
