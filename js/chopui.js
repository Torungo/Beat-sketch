// Sample page: load, chop, and edit slices on the waveform.
import { app } from './app.js';
import { findHits } from './chop.js';
import { cutVoice } from './engine.js';
import { notches } from './haptics.js';
import { outline } from './lcd.js';
import { $, toggle } from './ui.js';

const { state, engine } = app, canvas = $('#touch');
const slices = () => state.pads[1];
let busy = false;

app.needSample = () => { app.page = 'sample'; };

// ---------- Loading

export async function makeSample(id, name, bytes) {
  const buffer = await engine.ctx.decodeAudioData(bytes.slice(0)); // decoding empties the copy it is given
  return { id, name, bytes, buffer, line: outline(buffer) };
}

// Length in seconds without decoding, or 0 if the phone won't say.
const lengthOf = file => new Promise(ok => {
  const a = new Audio(), url = URL.createObjectURL(file), end = s => { URL.revokeObjectURL(url); a.removeAttribute('src'); ok(s); };
  const late = setTimeout(end, 3000, 0);
  a.preload = 'metadata';
  a.onloadedmetadata = () => { clearTimeout(late); end(Number.isFinite(a.duration) ? a.duration : 0); };
  a.onerror = () => { clearTimeout(late); end(0); };
  a.src = url;
});

export async function loadFile(file) {
  if (busy) return;
  if (file.size > 150e6) { app.say('File is over 150 MB'); return; }
  finishTap(); busy = true; app.say('Loading...', 60000);
  const into = app.project.id;
  try {
    // Decoded audio takes about 23 MB a minute. Much more than this and iOS closes the app.
    if (await lengthOf(file) > 720) { app.say('Too long: 12 min is the most', 4000); busy = false; return; }
    const sample = await makeSample(Date.now().toString(36), file.name.replace(/\.[^.]+$/, ''), await file.arrayBuffer());
    if (sample.buffer.duration < 0.05) throw new Error('empty');
    if (app.project.id !== into) { app.say('Load it again here'); busy = false; return; } // another project was opened meanwhile
    put(sample);
  } catch { app.say("Can't read that audio file", 4000); }
  busy = false;
}
// The same for audio that another project already uses. Its chops come along.
export async function loadUsed(get, chops) {
  if (busy) return;
  finishTap(); busy = true; app.say('Loading...', 60000);
  const into = app.project.id;
  try {
    const { id, name, bytes } = await get(), sample = await makeSample(id, name, bytes);
    if (app.project.id === into) put(sample, chops);
  } catch { app.say("Couldn't open that sample", 4000); }
  busy = false;
}
function put(sample, chops) {
  app.remember('new sample');
  // Undo can bring back the sample before this one, but not older ones: full songs take a lot of memory.
  const last = app.history.findLastIndex(h => h.sample && h.sample !== app.sample);
  app.history.splice(0, last + 1);
  app.sample = sample;
  slices().forEach(p => Object.assign(p, { vol: 100, pitch: 0, rev: false, hold: false, rep: false, mute: false, ft: 0, fc: 50, fr: 15, ea: 0, ra: 0 }));
  if (chops) cut(chops.map(([s, e]) => s === null ? undefined : [s, e])); else equal();
  state.sel[1] = 0; state.zoom = false;
  app.say(chops ? 'Loaded with its chops' : '16 equal slices');
  app.changed();
}

// ---------- Automatic chops

function cut(list) { slices().forEach((p, i) => { p.s = list[i]?.[0] ?? null; p.e = list[i]?.[1] ?? null; }); }
function equal() { const d = app.sample.buffer.duration / 16; cut(Array.from({ length: 16 }, (_, i) => [i * d, (i + 1) * d])); }

$('#equal').addEventListener('click', () => {
  if (!app.sample || busy) return;
  finishTap(); app.edit(null, equal, 'equal chops'); app.say('16 equal slices');
});
$('#hits').addEventListener('click', async () => {
  if (!app.sample || busy) return;
  finishTap(); busy = true; app.say('Finding hits...', 60000);
  const { sample } = app, hits = await findHits(sample.buffer);
  busy = false;
  if (app.sample !== sample) return;
  if (hits.length < 2) { app.say('No clear hits. Try Equal.', 3500); return; }
  app.edit(null, () => cut(hits.map((h, i) => [h, hits[i + 1] ?? sample.buffer.duration])), 'auto chops');
  state.sel[1] = 0; app.say(`Cut at ${hits.length} hits`); app.changed(false);
});

// ---------- Tap along

let tapping = null; // { voice, count, open: index of the slice still running }

function audition(from) {
  const { buffer } = app.sample;
  const voice = engine.play({ buffer, offset: from, len: buffer.duration - from, rate: 1, gain: 1, at: from, group: 'audition', fade: [0.002, 0.004], bank: 1, pad: -1 });
  voice.src.addEventListener('ended', () => { if (tapping?.voice === voice) finishTap(); });
  return voice;
}
const position = time => Math.max(0, Math.min(app.sample.buffer.duration, tapping.voice.at + time - engine.latency() - tapping.voice.when));

$('#tap').addEventListener('click', () => {
  if (!app.sample || busy) return;
  if (tapping) { finishTap(); return; }
  app.stopAll?.();
  const entry = app.remember('tapped chops');
  state.zoom = false;
  tapping = { voice: audition(0), count: 0, open: -1, entry };
  app.say('Tap any pad at each cut', 3000); app.changed(false);
});

// A pad press while tapping sets a cut instead of playing. Returns false when not tapping.
app.chopTap = time => {
  if (!tapping) return false;
  const t = position(time), list = slices();
  if (tapping.open >= 0) {
    if (t - list[tapping.open].s < 0.03) return true;
    list[tapping.open].e = t; tapping.open = -1;
    if (tapping.count === 16) { finishTap(); return true; } // a 17th tap ends the last slice
  }
  if (t > app.sample.buffer.duration - 0.03) return true;
  if (!tapping.count) cut([]);
  const i = tapping.count++;
  list[i].s = t; list[i].e = app.sample.buffer.duration;
  tapping.open = i; state.sel[1] = i;
  app.changed();
  return true;
};

function finishTap() {
  if (!tapping) return;
  const { voice, count, open, entry } = tapping, t = position(engine.now());
  if (open >= 0 && t - slices()[open].s > 0.05) slices()[open].e = t;
  tapping = null;
  cutVoice(voice, engine.ctx.currentTime);
  if (!count && app.history.includes(entry)) app.history.splice(app.history.indexOf(entry), 1);
  app.say(count ? `${count} slice${count > 1 ? 's' : ''} set` : 'No cuts made');
  app.changed();
}
app.finishTap = finishTap;

function seek(t) {
  if (tapping.open >= 0) { slices()[tapping.open].e = Math.max(slices()[tapping.open].s + 0.03, position(engine.now())); tapping.open = -1; }
  tapping.voice = audition(Math.min(t, app.sample.buffer.duration - 0.1));
  app.changed(false);
}

// ---------- Waveform

let drag = null;
app.view = () => {
  if (drag?.view) return drag.view;
  const d = app.sample.buffer.duration, p = slices()[state.sel[1]];
  if (!state.zoom || tapping || p.s === null) return [0, d];
  const pad = Math.max(0.01, (p.e - p.s) * 0.3);
  return [Math.max(0, p.s - pad), Math.min(d, p.e + pad)];
};
$('#zoom').addEventListener('click', () => { state.zoom = !state.zoom; app.changed(); });

canvas.addEventListener('pointerdown', e => {
  if (state.bank !== 1 || !app.sample || drag || ['filter', 'loop', 'steps', 'keys'].includes(app.page) || app.loopsOn) return;
  const box = canvas.getBoundingClientRect(), w = app.lcd.wave, y = e.clientY - box.top;
  if (y < w.top - 10 || y > w.top + w.height + 8) return;
  canvas.setPointerCapture(e.pointerId);
  const view = app.view(), p = slices()[state.sel[1]], perPx = (view[1] - view[0]) / w.width, t = view[0] + (e.clientX - box.left) * perPx;
  const edge = p.s === null ? null : Math.abs(t - p.s) <= Math.abs(t - p.e) ? 's' : 'e';
  drag = { id: e.pointerId, view, perPx, t, edge, x: e.clientX, from: p[edge], pad: state.sel[1], moved: false, notch: notches() };
});
canvas.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id || tapping) return;
  const dx = e.clientX - drag.x;
  if (!drag.moved) {
    if (Math.abs(dx) < 5) return;
    drag.moved = app.dragging = true; drag.x += Math.sign(dx) * 5; app.remember(drag.edge ? 'chop edge' : 'new chop');
    if (!drag.edge) { // an empty pad: the stroke itself becomes its chop
      const p = slices()[drag.pad];
      p.s = Math.max(0, Math.min(app.sample.buffer.duration - 0.02, drag.t)); p.e = p.s + 0.01;
      if (dx > 0) { drag.edge = 'e'; drag.from = p.e; } else { p.e = p.s + 0.01; drag.edge = 's'; drag.from = p.s; }
    }
  }
  const p = slices()[drag.pad], v = drag.from + (e.clientX - drag.x) * drag.perPx, d = app.sample.buffer.duration;
  if (drag.edge === 's') p.s = Math.max(0, Math.min(p.e - 0.01, v)); else p.e = Math.min(d, Math.max(p.s + 0.01, v));
  drag.notch(e.clientX);
  app.say(`${drag.edge === 's' ? 'Start' : 'End'} ${p[drag.edge].toFixed(3)} s`, 900);
  app.changed();
});
for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, e => {
  if (!drag || e.pointerId !== drag.id) return;
  const was = drag; drag = null; app.dragging = false; app.dirty = true;
  if (was.moved) {
    app.changed();
    // Hear the edge you moved: from the new start, or just the last moment before the new end.
    const spec = app.spec(1, was.pad);
    if (spec && type === 'pointerup' && !app.transport?.playing) {
      const skip = was.edge === 'e' && !spec.rev ? Math.max(0, spec.len - 0.5 * spec.rate) : 0;
      engine.play({ ...spec, offset: spec.offset + skip, at: spec.at + skip, len: spec.len - skip, when: 0 });
    }
    return;
  }
  if (type === 'pointercancel') return;
  if (tapping) { seek(was.t); return; }
  // A tap picks the slice under the finger, and plays it when the loop is stopped.
  let pick = -1;
  slices().forEach((p, i) => { if (p.s !== null && p.s <= was.t && was.t < p.e && (pick < 0 || p.s > slices()[pick].s)) pick = i; });
  if (pick < 0) return;
  state.sel[1] = pick; app.changed(false);
  if (!app.transport?.playing) engine.play({ ...app.spec(1, pick), when: 0 });
});

app.listeners.push(() => {
  for (const id of ['equal', 'hits', 'tap']) $('#' + id).disabled = !app.sample;
  toggle($('#tap'), !!tapping);
  $('#tap .val').textContent = tapping ? 'Done' : 'Tap';
  $('#zoom').hidden = !(state.bank === 1 && app.sample) || ['filter', 'loop', 'steps', 'keys'].includes(app.page) || !!app.loopsOn;
  $('#zoom').setAttribute('aria-label', state.zoom ? 'Show the whole sample' : 'Zoom to the selected slice');
  app.foot = state.bank === 1 && tapping ? () => `Tap pads ${tapping.count}/16` : null;
});
