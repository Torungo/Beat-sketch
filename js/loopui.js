// Transport row, Loop page, File page.
import { app, fresh } from './app.js';
import { GRIDS, Transport } from './seq.js';
import { renderLoop } from './export.js';
import { $, slider, toggle } from './ui.js';

const { state, engine } = app;

const tr = app.transport = new Transport({
  state,
  now: () => engine.now(), latency: () => engine.latency(),
  hit(e, when, seconds) {
    const spec = app.spec(e.b, e.p);
    if (!spec) return;
    engine.play({ ...spec, when, hold: state.pads[e.b][e.p].hold ? seconds : undefined });
    app.flashLater({ time: when, bank: e.b, pad: e.p });
  },
  click: (t, accent) => engine.click(t, accent),
  beforePass: () => app.remember(), // so Undo takes back one trip around the loop
  onChange() { app.changed(); stayAwake(); },
});
setInterval(() => tr.tick(), 25);

let lock = null;
async function stayAwake() {
  try {
    if (tr.playing && !lock && !document.hidden) { lock = await navigator.wakeLock?.request('screen'); lock?.addEventListener('release', () => { lock = null; }); }
    else if (!tr.playing && lock) await lock.release();
  } catch { lock = null; }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) stayAwake(); });

// ---------- Transport. These act on touch, not on release, so timing is yours.

const press = (id, fn) => {
  const el = $(id);
  el.addEventListener('pointerdown', e => { if (e.button > 0) return; el.pressed = true; fn(); });
  el.addEventListener('click', () => { if (!el.pressed) fn(); el.pressed = false; }); // keyboard and VoiceOver
};
app.stopAll = () => { app.finishTap?.(); tr.stop(); engine.silence(); app.clearFlashes?.(); };
app.playStop = () => tr.playing ? app.stopAll() : play();
function play() {
  app.finishTap?.();
  if (!tr.playing) tr.start(false); else if (tr.recording) tr.toggleRecord();
}
press('#play', play);
press('#stop', app.stopAll);
press('#rec', () => { app.finishTap?.(); tr.toggleRecord(); if (tr.recording) app.say(state.overdub ? 'Recording, layering' : 'Recording one pass'); });
press('#metro', () => { state.metro = !state.metro; app.say(state.metro ? 'Metronome on' : 'Metronome off'); app.changed(); });
press('#undo', () => { app.finishTap?.(); app.undo(); });

const setBpm = v => app.edit('bpm', () => { state.bpm = v; tr.setBpm(v); });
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

$('#bars').addEventListener('click', () => app.edit(null, () => {
  const old = state.bars * 4;
  state.bars = { 1: 2, 2: 4, 4: 1 }[state.bars];
  const len = state.bars * 4;
  // A longer loop repeats what is there, unless the new bars already hold something.
  if (len > old && !state.events.some(e => e.t >= old && e.t < len)) {
    const copy = state.events.filter(e => e.t < old).map(e => ({ b: e.b, p: e.p, t: e.t + old, d: e.d }));
    state.events = [...state.events, ...copy];
  }
  tr.barsChanged(old);
}));
$('#quant').addEventListener('click', () => {
  app.edit('quant', () => { state.quant[state.bank] = (state.quant[state.bank] + 1) % GRIDS.length; });
  app.say(`${state.bank ? 'Chop' : 'Drums'} quantize ${GRIDS[state.quant[state.bank]].name}`);
});
const drawSwing = slider($('#swing'), { label: 'Swing', min: 50, max: 75, travel: 180, get: () => state.swing, set: v => app.edit('swing', () => { state.swing = v; }), text: v => v === 50 ? 'Off' : v + '%' });
$('#overdub').addEventListener('click', () => app.edit(null, () => { state.overdub = !state.overdub; }));

// ---------- File page

const clear = (name, keep) => {
  if (state.events.every(keep)) { app.say('Nothing to clear'); return; }
  app.edit(null, () => { state.events = state.events.filter(keep); }); app.say(name + ' cleared');
};
$('#clearpad').addEventListener('click', () => { const b = state.bank, p = state.sel[b]; clear(`Pad ${p + 1}`, e => e.b !== b || e.p !== p); });
$('#clearloop').addEventListener('click', () => clear('Loop', () => false));
$('#new').addEventListener('click', () => {
  app.stopAll();
  app.edit(null, () => { const f = fresh(); for (const k of ['bpm', 'bars', 'quant', 'swing', 'overdub', 'pads', 'events']) state[k] = f[k]; app.sample = null; state.zoom = false; });
  tr.setBpm(state.bpm);
  app.say('New project. Undo goes back.', 3500);
});

let file = null, rendering = false;
$('#export').addEventListener('click', async () => {
  if (rendering) return;
  rendering = true; app.say('Rendering...', 30000);
  try {
    const blob = await renderLoop(app);
    if (!blob) { app.say('Record something first'); return; }
    file = new File([blob], `beat-sketch-${state.bpm}bpm-${state.bars}bar${state.bars > 1 ? 's' : ''}.wav`, { type: 'audio/wav' });
    app.say('WAV ready');
    $('#sheet .file').textContent = file.name;
    $('#sheet .info').textContent = `${(blob.size / 1e6).toFixed(1)} MB, 24-bit, loops without a gap`;
    $('#sheet').hidden = false; $('#save').focus({ preventScroll: true });
  } catch { app.say('Export failed. Try again.', 4000); } finally { rendering = false; }
});
$('#save').addEventListener('click', async () => {
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); $('#sheet').hidden = true; return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  $('#sheet').hidden = true;
});
$('#close').addEventListener('click', () => { $('#sheet').hidden = true; });

app.listeners.push(() => {
  toggle($('#play'), tr.playing); toggle($('#rec'), tr.recording); toggle($('#metro'), state.metro);
  drawBpm(); drawSwing();
  $('#bars .val').textContent = state.bars + (state.bars > 1 ? ' bars' : ' bar');
  $('#quant .val').textContent = GRIDS[state.quant[state.bank]].name;
  toggle($('#overdub'), state.overdub); $('#overdub .val').textContent = state.overdub ? 'Layer' : 'Replace';
});
