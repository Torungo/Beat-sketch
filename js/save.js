// Projects: every project saves itself as you work. Also backup files.
import { app, fresh, upgrade } from './app.js';
import { makeSample } from './chopui.js';
import { settings } from './settings.js';
import { run, get, all, tidy } from './store.js';

let loaded = false, timer = 0, dirty = false, queue = Promise.resolve(true);
let known = null, onDisk = null; // the project already in the list, and the sample last seen on disk
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// Writes the open project. Resolves to false if anything could not be stored; the work stays open and is tried again.
export function flush() {
  clearTimeout(timer); timer = 0;
  if (!loaded || !dirty) return queue;
  dirty = false;
  const { sample, project: { id, name } } = app, sid = sample?.id ?? null;
  const record = { id, name, updated: Date.now(), sampleName: sample?.name ?? null, project: { v: 5, ...app.plain(), sampleId: sid } };
  const save = audio => run('readwrite', s => {
    s.put(record, 'p:' + id); s.put(id, 'current');
    if (audio) s.put(audio, 's:' + sid);
  });
  return queue = queue.then(async () => {
    let audio = null;
    try {
      // Ask the disk rather than remember: another window may have tidied the audio away.
      if (sid && sid !== onDisk && !(await run('readonly', s => [s.getKey('s:' + sid)]))[0]) audio = { id: sid, name: sample.name, bytes: sample.bytes };
      await save(audio);
      known = id; onDisk = sid;
      return true;
    } catch (e) {
      // A sample that doesn't fit must not stop the beat itself from being saved.
      const beat = audio && await save(null).then(() => { known = id; return true; }, () => false);
      dirty = true; timer ||= setTimeout(flush, 15000);
      const full = e?.name === 'QuotaExceededError';
      app.say(beat ? 'Sample not saved: no space' : full ? "Can't save: storage is full" : "Couldn't save. Trying again.", 5000);
      return false;
    }
  });
}
// Leaving a project is only safe once it is stored.
async function settle() { if (!await flush()) throw new Error('unsaved'); }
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
  await Promise.all(state.loops.flatMap(l => [l.kit, ...Object.values(l.mix ?? {})]).map(k => app.engine.ready[k])); // so the first hit isn't late
  app.showLoops(false); app.songCursor = null;
  Object.assign(app.state, state);
  app.sample = sample; app.history.length = 0; app.lastKey = null;
  app.project = { id: record.id, name: record.name };
  known = record.id; onDisk = sample?.id ?? null;
  app.transport?.setBpm(app.state.bpm);
  if (app.state.bank === 1 && app.page === 'kit') app.page = 'pad';
  if (app.state.bank === 1 && !sample) app.needSample(); else if (app.page === 'sample' && app.state.bank === 0) app.page = 'pad';
}

export async function nextName() {
  const names = new Set((await all()).map(p => p.name));
  let n = 1;
  while (names.has('Beat ' + n)) n++;
  return 'Beat ' + n;
}

// Counts openings that never finished. A sample too big for the phone's memory closes the app before any error
// can be caught, and without this it would do so on every launch.
const tries = n => { try { if (n === undefined) return +localStorage.getItem('beat-sketch-opening') || 0; localStorage.setItem('beat-sketch-opening', n); } catch {} return 0; };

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
    if (tries() >= 2) { tries(0); throw new Error('keeps failing'); }
    if (record) {
      tries(tries() + 1);
      const audio = record.project.sampleId && (await get('s:' + record.project.sampleId))[0];
      if (audio) { app.emptyText = ['Opening your sample']; app.changed(false); }
      await apply(record, audio);
    }
    tries(0);
    tidy().catch(() => {});
  } catch {
    // Start an empty project under a new id, so the one that failed to open is never written over.
    ok = false; tries(0); known = null;
    app.project = { id: newId(), name: await nextName().catch(() => 'Beat 1') };
  }
  app.emptyText = null;
  loaded = true;
  if (!ok) app.say("Last beat didn't open: see File", 5000);
  navigator.storage?.persist?.().catch(() => {});
}

// ---------- Used by the Projects sheet

export async function list() {
  if (known !== app.project.id) dirty = true; // a brand new project belongs in the list too
  await flush();
  return (await all()).sort((a, b) => b.updated - a.updated);
}
export async function openProject(id, check = true) {
  if (id === app.project.id) return;
  app.stopAll(); if (check) await settle(); else await flush();
  const [record] = await get('p:' + id), [audio] = record.project.sampleId ? await get('s:' + record.project.sampleId) : [];
  await apply(record, audio);
  await run('readwrite', s => { s.put(id, 'current'); });
  app.changed(false);
}
export async function newProject(check = true) {
  app.stopAll(); if (check) await settle(); else await flush();
  const project = { ...fresh(), bpm: settings.bpm };
  for (const l of project.loops) l.kit = settings.kit;
  const p = { id: newId(), name: await nextName(), project };
  await apply(p, null);
  dirty = true; await flush();
  app.changed(false);
}
// A new project around a piece of audio that is exactly `bars` long, cut into 16 even chops.
export async function newFrom({ name, sample, bytes, bpm, bars }) {
  app.stopAll(); await settle();
  const names = new Set((await all()).map(p => p.name)), project = { ...fresh(), bpm, bank: 1 }, id = newId();
  let title = name;
  for (let n = 2; names.has(title); n++) title = `${name} ${n}`;
  for (const l of project.loops) l.bars = bars;
  const step = bars * 240 / bpm / 16;
  project.pads[1].forEach((p, i) => { p.s = i * step; p.e = (i + 1) * step; });
  project.sampleId = id;
  await apply({ id: newId(), name: title, project }, { id, name: sample, bytes });
  known = onDisk = null; // neither is stored yet
  dirty = true; await flush();
  app.page = 'pad'; app.changed(false);
}
// Audio used in other projects, newest first, with the chops made there
export async function usedSamples() {
  const out = new Map();
  for (const p of (await all()).sort((a, b) => b.updated - a.updated)) {
    const id = p.project.sampleId;
    if (!id || out.has(id) || id === app.sample?.id) continue;
    const name = p.sampleName ?? (await get('s:' + id))[0]?.name; // projects last saved by older versions don't say
    if (name) out.set(id, { id, name, from: p.name, bpm: p.project.bpm, chops: p.project.pads[1].map(({ s, e }) => [s, e]) });
  }
  return [...out.values()];
}
export const audioOf = async id => (await get('s:' + id))[0];
export async function rename(id, name) {
  name = name.trim().slice(0, 40);
  if (!name) return;
  if (id === app.project.id) { app.project.name = name; dirty = true; await flush(); app.changed(false); return; }
  const [r] = await get('p:' + id);
  await run('readwrite', s => { s.put({ ...r, name }, 'p:' + id); });
}
export async function duplicate(id) {
  if (id === app.project.id) await settle();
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
    if (next) await openProject(next.id, false); else await newProject(false);
  }
  await run('readwrite', s => { s.delete('p:' + id); });
  const keep = new Set([app.sample, ...app.history.map(h => h.sample)].filter(Boolean).map(s => s.id));
  await tidy(keep); onDisk = null;
}

// ---------- Backup file: "BEATSKETCH1", header length, header as JSON, then the audio files back to back

const MAGIC = 'BEATSKETCH1';
export async function backup() {
  const projects = await list(), ids = [...new Set(projects.map(p => p.project.sampleId).filter(Boolean))];
  const samples = [];
  for (const i of ids) { // one at a time, each handed to the phone's storage as a Blob, so a big library fits in memory
    const [s] = await get('s:' + i);
    if (s) samples.push({ id: s.id, name: s.name, size: s.bytes.byteLength, blob: new Blob([s.bytes]) });
  }
  const head = new TextEncoder().encode(JSON.stringify({ projects, samples: samples.map(({ id, name, size }) => ({ id, name, size })) }));
  const d = new Date(), date = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  return { count: projects.length, file: new File([MAGIC, new Uint32Array([head.length]), head, ...samples.map(s => s.blob)], `Beat Sketch backup ${date}.beatsketch`, { type: 'application/octet-stream' }) };
}
export async function restoreBackup(file) {
  const start = MAGIC.length + 4, top = await file.slice(0, start).arrayBuffer();
  if (new TextDecoder().decode(top.slice(0, MAGIC.length)) !== MAGIC) throw new Error('not a backup');
  const size = new DataView(top).getUint32(MAGIC.length, true);
  const { projects, samples } = JSON.parse(await file.slice(start, start + size).text());
  let at = start + size;
  for (const s of samples) { s.at = at; at += s.size; }
  if (at !== file.size) throw new Error('cut short');
  await flush();
  // The same music, whichever version saved it and whatever was on the screen
  const music = q => { const { bank, sel, zoom, cur, scale, octave, ...rest } = upgrade(q); return JSON.stringify([rest, q.sampleId]); };
  // Projects that are still here unchanged are skipped. Changed ones come back beside them, never on top.
  const here = new Map((await all()).map(p => [p.id, p])), add = [];
  for (const p of projects) {
    const mine = here.get(p.id);
    if (mine && music(mine.project) === music(p.project)) continue;
    add.push(mine ? { ...p, id: newId(), name: p.name + ' (backup)' } : p);
  }
  const need = new Set(add.map(p => p.project.sampleId));
  for (const { id, name, size, at } of samples) if (need.has(id)) {
    const bytes = await file.slice(at, at + size).arrayBuffer();
    await run('readwrite', s => { s.put({ id, name, bytes }, 's:' + id); });
  }
  await run('readwrite', s => { for (const p of add) s.put(p, 'p:' + p.id); });
  return add.length;
}
