// Transport row, Loop page, File page.
import { app, hit } from './app.js';
import { GRIDS, Transport, place } from './seq.js';
import { renderLoop, renderSong, songSeconds } from './export.js';
import { share } from './share.js';
import { settings } from './settings.js';
import { $, slider, toggle } from './ui.js';

const { state, engine } = app;
export const clock = s => { s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

const tr = app.transport = new Transport({
  state,
  now: () => engine.now(), latency: () => engine.latency(),
  hit(e, when, seconds, loop) {
    if (e.b === 2) { app.punchAt(e, when, seconds); return; }
    // The kits are those of the loop being scheduled, which may not be the one on the screen yet
    const spec = state.pads[e.b][e.p].mute ? null : app.spec(e.b, e.p, e.b ? 0 : app.kitOf(e.p, loop), e);
    if (!spec) return;
    engine.play({ ...spec, when, hold: state.pads[e.b][e.p].hold ? seconds : undefined });
    app.flashLater({ time: when, bank: e.b, pad: e.p, n: e.n });
  },
  click: (t, accent) => engine.click(t, accent),
  beforePass: () => app.remember('recording'), // once recording has stopped, Undo takes back one trip around the loop
  onLoop(i) {
    if (tr.recording && i !== state.cur) app.say(`Recording loop ${i + 1}`);
    state.cur = i; app.changed();
  },
  onChange() { app.changed(); stayAwake(); },
});
setInterval(() => tr.tick(), 25);

let lock = null, asking = false;
async function stayAwake() {
  if (asking) return; // the answer below looks at the transport again
  asking = true;
  try {
    if (tr.playing && !lock && !document.hidden) {
      lock = await navigator.wakeLock?.request('screen') ?? null;
      lock?.addEventListener('release', () => { lock = null; });
    }
    if (!tr.playing && lock) await lock.release();
  } catch { lock = null; } finally { asking = false; }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) stayAwake(); });

// ---------- Transport. These act on touch, not on release, so timing is yours.

const press = (id, fn) => {
  const el = $(id);
  el.addEventListener('pointerdown', e => { if (e.button > 0) return; el.pressed = true; fn(); });
  el.addEventListener('click', () => { if (!el.pressed) fn(); el.pressed = false; }); // keyboard and VoiceOver
};
app.waiting = false; // Record was pressed and the first pad will start it: see Settings
const unwait = () => { if (app.waiting) { app.waiting = false; app.messageUntil = 0; } };
app.startOnHit = time => { unwait(); tr.start(true, 0, { count: false, at: time }); };
app.stopAll = () => { unwait(); app.finishTap?.(); tr.stop(); engine.silence(); app.clearFlashes?.(); };
app.playStop = () => tr.playing ? app.stopAll() : play();
function play() {
  unwait(); app.finishTap?.();
  if (!tr.playing && app.loopsOn && app.page === 'song' && state.song.length) state.songOn = true; // looking at the song: play the song
  if (!tr.playing) tr.start(false, app.songCursor ?? 0); else if (tr.recording) tr.toggleRecord();
}
press('#play', play);
press('#stop', () => { const again = !tr.playing; app.stopAll(); if (again) engine.graph.fx.quiet(); }); // a second press also cuts echo and reverb tails
const record = app.record = () => {
  app.finishTap?.();
  if (!tr.playing) state.songOn = false; // a fresh recording goes into the loop on the screen
  if (!tr.playing && settings.count === 'hit') {
    if (app.waiting) unwait(); else { app.waiting = true; app.say('Play a pad to start', 1e7); }
    app.changed(false); return;
  }
  tr.toggleRecord(settings.count === 'bar');
  if (tr.recording) app.say(`Recording loop ${state.cur + 1}${state.overdub ? '' : ', one pass'}`);
};
press('#rec', record);
press('#metro', () => { state.metro = !state.metro; app.say(state.metro ? 'Click on while recording' : 'Click off'); app.changed(); });
// Tap to undo, hold to redo
{
  const el = $('#undo'); let timer = 0, held = false;
  el.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    held = false; clearTimeout(timer);
    timer = setTimeout(() => { held = true; app.finishTap?.(); app.redo(); }, 450);
  });
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(t, () => clearTimeout(timer));
  el.addEventListener('click', () => { if (held) { held = false; return; } app.finishTap?.(); app.undo(); });
}

const setBpm = v => app.edit('bpm', () => { state.bpm = v; tr.setBpm(v); }, 'tempo');
let taps = [];
const drawBpm = slider($('#bpm'), {
  label: 'Tempo', min: 40, max: 200, travel: 400, get: () => state.bpm, set: setBpm, text: String,
  tap(e) { // tapping in time also sets the tempo
    const t = e.timeStamp;
    if (taps.length && t - taps.at(-1) > 1800) taps = [];
    taps.push(t); taps = taps.slice(-6);
    if (taps.length < 3) { app.say('Keep tapping, or drag'); return; }
    const v = Math.max(40, Math.min(200, Math.round(60000 * (taps.length - 1) / (t - taps[0]))));
    if (v !== state.bpm) setBpm(v);
  },
});

// ---------- Loop page

for (const id of ['#bars', '#lbars']) $(id).addEventListener('click', () => app.edit(null, () => {
  const old = state.bars * 4;
  // A downbeat played a touch early is stored at the very end of the loop. It means beat 1, so put it there.
  for (const e of state.events) if (e.t < old && place(e.t, state.quant[e.b], state.swing) >= old - 1e-6) e.t = 0;
  state.bars = { 1: 2, 2: 4, 4: 1 }[state.bars];
  const len = state.bars * 4;
  // A longer loop repeats what is there, unless the new bars already hold something.
  if (len > old && !state.events.some(e => e.t >= old && e.t < len)) {
    const copy = state.events.filter(e => e.t < old).map(e => ({ ...hit(e), t: e.t + old }));
    state.events = [...state.events, ...copy];
  }
}, 'loop length'));
$('#quant').addEventListener('click', () => {
  app.edit('quant', () => { state.quant[state.bank] = (state.quant[state.bank] + 1) % GRIDS.length; }, 'quantize');
  app.say(`${state.bank ? 'Chop' : 'Drums'} quantize ${GRIDS[state.quant[state.bank]].name}`);
});
const drawSwing = slider($('#swing'), { label: 'Swing', min: 50, max: 75, travel: 180, reset: 50, get: () => state.swing, set: v => app.edit('swing', () => { state.swing = v; }, 'swing'), text: v => v === 50 ? 'Off' : v + '%' });
$('#overdub').addEventListener('click', () => app.edit(null, () => { state.overdub = !state.overdub; }, 'layer or replace'));

// ---------- File page

const clear = (name, keep) => {
  if (state.events.every(keep)) { app.say('Nothing to clear'); return; }
  app.edit(null, () => { state.events = state.events.filter(keep); }, name + ' cleared'); app.say(name + ' cleared');
};
app.clearHits = () => { const b = state.bank, p = state.sel[b]; clear(app.padName(b, p), e => e.b !== b || e.p !== p); };
$('#clearpad').addEventListener('click', () => app.loopsOn ? clear('Punch-ins', e => e.b !== 2) : app.clearHits());
$('#lclear').addEventListener('click', () => clear(`Loop ${state.cur + 1}`, () => false));
// In DRUMS only the drums, in CHOP only the chops, in LOOPS everything
$('#clearloop').addEventListener('click', () => {
  if (app.loopsOn) clear(`Loop ${state.cur + 1}`, () => false);
  else { const b = state.bank; clear(b ? 'Chops' : 'Drums', e => e.b !== b); }
});
let rendering = false;
const BANKS = ['drums', 'chops'];
async function exportWav(render, label, info, loops) {
  if (rendering) return;
  app.stopAll(); // writing a long file would make the beat stutter
  rendering = true; app.say('Rendering...', 60000);
  await new Promise(r => setTimeout(r, 50)); // let the message show before the work starts
  const name = (app.project?.name ?? 'Beat').replace(/[\\/:*?"<>|]/g, '').trim() || 'Beat';
  const make = async bank => {
    const blob = await render(app, bank), part = bank === undefined ? '' : ' ' + BANKS[bank];
    return blob && new File([blob], `${name} ${label}${part} ${state.bpm}bpm.wav`, { type: 'audio/wav' });
  };
  const size = files => (files.reduce((n, f) => n + f.size, 0) / 1e6).toFixed(1) + ' MB, 24-bit';
  try {
    const file = await make();
    if (!file) { app.say('Record something first'); return; }
    app.say('WAV ready');
    const both = !state.track.md && !state.track.mc && [0, 1].every(b => loops.some(l => l.events.some(e => e.b === b && !state.pads[b][e.p].mute)));
    share([file], `${size([file])}, ${info}`, both ? { label: 'Split drums and chops', async run() {
      const files = [await make(0), await make(1)];
      share(files, `${size(files)}. Line both up at the start.`);
    } } : null);
  } catch { app.say('Export failed. Try again.', 4000); } finally { rendering = false; }
}
$('#export').addEventListener('click', () => exportWav(renderLoop, `loop ${state.cur + 1}`, 'loops without a gap', [state.loops[state.cur]]));
$('#sexport').addEventListener('click', () => {
  const s = songSeconds(state);
  if (!state.song.length) app.say('Add loops to the song first');
  else if (s > 360) app.say('Songs over 6 min are too big', 4000);
  else exportWav(renderSong, 'song', clock(s), state.song.map(i => state.loops[i]));
});
app.listeners.push(() => {
  toggle($('#play'), tr.playing); toggle($('#rec'), tr.recording); $('#rec').classList.toggle('wait', app.waiting); toggle($('#metro'), state.metro);
  drawBpm(); drawSwing();
  for (const id of ['#bars', '#lbars']) $(id + ' .val').textContent = state.bars + (state.bars > 1 ? ' bars' : ' bar');
  $('#quant .val').textContent = GRIDS[state.quant[state.bank]].name;
  toggle($('#overdub'), state.overdub); $('#overdub .val').textContent = state.overdub ? 'Layer' : 'Replace';
  $('#clearpad .lab').textContent = app.loopsOn ? 'Punch-ins' : app.padName?.(state.bank, state.sel[state.bank]) ?? '';
  $('#clearloop .lab').textContent = app.loopsOn ? 'Whole loop' : state.bank ? 'Loop chops' : 'Loop drums';
});
