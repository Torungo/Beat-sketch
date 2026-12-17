// Projects: every project saves itself as you work. Also backup files.
import { app, fresh, upgrade } from './app.js';
import { makeSample } from './chopui.js';
import { run, get, all, tidy } from './store.js';

let loaded = false, timer = 0, dirty = false, queue = Promise.resolve(), warned = false;
const stored = new Set(); // sample ids known to be on disk
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export function flush() {
  clearTimeout(timer); timer = 0;
  if (!loaded || !dirty) return queue;
  dirty = false;
  const { sample, project: { id, name } } = app, sid = sample?.id ?? null;
  const record = { id, name, updated: Date.now(), project: { v: 3, ...app.plain(), sampleId: sid } };
  const audio = sample && !stored.has(sid) ? { id: sid, name: sample.name, bytes: sample.bytes } : null;
  return queue = queue.then(() => run('readwrite', s => {
    s.put(record, 'p:' + id); s.put(id, 'current');
    if (audio) s.put(audio, 's:' + sid);
  })).then(() => { if (audio) stored.add(sid); warned = false; }, () => {
    dirty = true; // try again with the next change
    if (!warned) { warned = true; app.say("Can't save: storage is full", 5000); }
  });
}
app.flush = flush;
app.listeners.push(save => {
  if (!save || !loaded) return;
  dirty = true;
  timer ||= setTimeout(flush, 500);
});
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
addEventListener('pagehide', flush);

// Puts a stored project on the pads. Nothing changes if its audio can't be opened.
async function apply(record, audio) {
  const { project } = record;
  const sample = project.sampleId && audio ? await makeSample(audio.id, audio.name, audio.bytes) : null;
  const state = upgrade(project);
  await Promise.all(state.loops.map(l => app.engine.ready[l.kit])); // so the first hit isn't late
  app.showLoops(false); app.songCursor = null;
  Object.assign(app.state, state);
  app.sample = sample; app.history.length = 0; app.lastKey = null;
  app.project = { id: record.id, name: record.name };
  if (sample) stored.add(sample.id);
  app.transport?.setBpm(app.state.bpm);
  if (app.state.bank === 1 && !sample) app.needSample(); else if (app.page === 'sample' && app.state.bank === 0) app.page = 'pad';
}

export async function nextName() {
  const names = new Set((await all()).map(p => p.name));
  let n = 1;
  while (names.has('Beat ' + n)) n++;
  return 'Beat ' + n;
}

export async function restore() {
  app.project = { id: newId(), name: 'Beat 1' };
  let ok = true;
  try {
    const [current, project, sample] = await get('current', 'project', 'sample');
    if (!current && project) { // first start after version 1: the autosaved beat becomes a project
      const p = { id: app.project.id, name: 'Beat 1', updated: Date.now(), project };
      await run('readwrite', s => {
        s.put(p, 'p:' + p.id); s.put(p.id, 'current');
        if (sample) s.put(sample, 's:' + sample.id);
      });
    }
    const record = (await get('p:' + (current ?? app.project.id)))[0] ?? (await all()).sort((a, b) => b.updated - a.updated)[0];
    if (record) {
      const audio = record.project.sampleId && (await get('s:' + record.project.sampleId))[0];
      if (audio) { app.emptyText = ['Opening your sample']; app.changed(false); }
      await apply(record, audio);
    }
    tidy().catch(() => {});
  } catch {
    // Start an empty project under a new id, so the one that failed to open is never written over.
    ok = false;
    app.project = { id: newId(), name: await nextName().catch(() => 'Beat 1') };
  }
  app.emptyText = null;
  loaded = true;
  if (!ok) app.say("Couldn't open the last project", 5000);
  navigator.storage?.persist?.().catch(() => {});
}

// ---------- Used by the Projects sheet

export async function list() {
  dirty = true; await flush(); // also puts a brand new project in the list
  return (await all()).sort((a, b) => b.updated - a.updated);
}
export async function openProject(id) {
  if (id === app.project.id) return;
  app.stopAll(); await flush();
  const [record] = await get('p:' + id), [audio] = record.project.sampleId ? await get('s:' + record.project.sampleId) : [];
  await apply(record, audio);
  await run('readwrite', s => { s.put(id, 'current'); });
  app.changed(false);
}
export async function newProject() {
  app.stopAll(); await flush();
  const p = { id: newId(), name: await nextName(), project: fresh() };
  await apply(p, null);
  dirty = true; await flush();
  app.changed(false);
}
export async function rename(id, name) {
  name = name.trim().slice(0, 40);
  if (!name) return;
  if (id === app.project.id) { app.project.name = name; dirty = true; await flush(); app.changed(false); return; }
  const [r] = await get('p:' + id);
  await run('readwrite', s => { s.put({ ...r, name }, 'p:' + id); });
}
export async function duplicate(id) {
  await flush();
  const [r] = await get('p:' + id), names = new Set((await all()).map(p => p.name));
  let name = r.name + ' copy';
  for (let n = 2; names.has(name); n++) name = `${r.name} copy ${n}`;
  const p = { ...r, id: newId(), name, updated: r.updated - 1 }; // listed just under the original
  await run('readwrite', s => { s.put(p, 'p:' + p.id); });
}
export async function remove(id) {
  await flush();
  if (id === app.project.id) {
    const next = (await all()).filter(p => p.id !== id).sort((a, b) => b.updated - a.updated)[0];
    if (next) await openProject(next.id); else await newProject();
  }
  await run('readwrite', s => { s.delete('p:' + id); });
  const keep = new Set([app.sample, ...app.history.map(h => h.sample)].filter(Boolean).map(s => s.id));
  await tidy(keep); for (const s of stored) if (!keep.has(s)) stored.delete(s);
}

// ---------- Backup file: "BEATSKETCH1", header length, header as JSON, then the audio files back to back

const MAGIC = 'BEATSKETCH1';
export async function backup() {
  const projects = await list(), ids = [...new Set(projects.map(p => p.project.sampleId).filter(Boolean))];
  const samples = (await get(...ids.map(i => 's:' + i))).filter(Boolean);
  const head = new TextEncoder().encode(JSON.stringify({ projects, samples: samples.map(s => ({ id: s.id, name: s.name, size: s.bytes.byteLength })) }));
  const d = new Date(), date = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  return { count: projects.length, file: new File([MAGIC, new Uint32Array([head.length]), head, ...samples.map(s => s.bytes)], `Beat Sketch backup ${date}.beatsketch`, { type: 'application/octet-stream' }) };
}
export async function restoreBackup(file) {
  const start = MAGIC.length + 4, top = await file.slice(0, start).arrayBuffer();
  if (new TextDecoder().decode(top.slice(0, MAGIC.length)) !== MAGIC) throw new Error('not a backup');
  const size = new DataView(top).getUint32(MAGIC.length, true);
  const { projects, samples } = JSON.parse(await file.slice(start, start + size).text());
  let at = start + size;
  const audio = [];
  for (const s of samples) { audio.push({ id: s.id, name: s.name, bytes: await file.slice(at, at + s.size).arrayBuffer() }); at += s.size; }
  if (at !== file.size) throw new Error('cut short');
  await flush();
  // The same music, whichever version saved it and whatever was on the screen
  const music = q => { const { bank, sel, zoom, cur, ...rest } = upgrade(q); return JSON.stringify([rest, q.sampleId]); };
  // Projects that are still here unchanged are skipped. Changed ones come back beside them, never on top.
  const here = new Map((await all()).map(p => [p.id, p])), add = [];
  for (const p of projects) {
    const mine = here.get(p.id);
    if (mine && music(mine.project) === music(p.project)) continue;
    add.push(mine ? { ...p, id: newId(), name: p.name + ' (backup)' } : p);
  }
  const need = new Set(add.map(p => p.project.sampleId));
  await run('readwrite', s => {
    for (const p of add) s.put(p, 'p:' + p.id);
    for (const a of audio) if (need.has(a.id)) s.put(a, 's:' + a.id);
  });
  return add.length;
}
