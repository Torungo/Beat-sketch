// Autosave, and bringing the last project back.
import { app, fresh } from './app.js';
import { makeSample } from './chopui.js';
import { read, write } from './store.js';

let loaded = false, timer = 0, dirty = false, storedId = null, queue = Promise.resolve(), warned = false;

export function flush() {
  clearTimeout(timer); timer = 0;
  if (!loaded || !dirty) return queue;
  dirty = false;
  const { sample } = app, id = sample?.id ?? null, project = { v: 1, ...app.plain(), sampleId: id };
  const data = id === storedId ? undefined : sample && { id, name: sample.name, bytes: sample.bytes };
  storedId = id;
  return queue = queue.then(() => write(project, data)).catch(() => {
    if (data !== undefined) storedId = undefined; // try the sample again next time
    if (!warned) { warned = true; app.say("Can't save: storage is full", 5000); }
  });
}
app.flush = flush;
app.listeners.push(save => {
  if (!save) return;
  dirty = true;
  timer ||= setTimeout(flush, 500);
});
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
addEventListener('pagehide', flush);

export async function restore() {
  try {
    const [project, sample] = await read();
    if (project) {
      const f = fresh();
      for (const k of Object.keys(f)) if (project[k] !== undefined) app.state[k] = project[k];
      app.state.pads = f.pads.map((bank, b) => bank.map((p, i) => ({ ...p, ...project.pads?.[b]?.[i] })));
    }
    if (project?.sampleId && sample?.id === project.sampleId) {
      app.emptyText = ['Opening your sample']; app.changed(false);
      app.sample = await makeSample(sample.id, sample.name, sample.bytes);
      storedId = sample.id;
    }
  } catch { app.say("Couldn't open the saved project", 4000); }
  app.emptyText = null;
  loaded = true;
  navigator.storage?.persist?.().catch(() => {});
}
