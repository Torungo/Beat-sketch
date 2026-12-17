// Transport row, Loop page, File page.
import { app } from './app.js';
import { GRIDS, Transport, place } from './seq.js';
import { renderLoop, renderSong, songSeconds } from './export.js';
import { share } from './share.js';
import { $, slider, toggle } from './ui.js';

const { state, engine } = app;
export const clock = s => { s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

const tr = app.transport = new Transport({
  state,
  now: () => engine.now(), latency: () => engine.latency(),
  hit(e, when, seconds, kit) { // the kit of the loop being scheduled, which may not be the one on the screen yet
    const spec = app.spec(e.b, e.p, kit);
    if (!spec) return;
    engine.play({ ...spec, when, hold: state.pads[e.b][e.p].hold ? seconds : undefined });
    app.flashLater({ time: when, bank: e.b, pad: e.p });
  },
  click: (t, accent) => engine.click(t, accent),
  beforePass: () => app.remember(), // so Undo takes back one trip around the loop
  onLoop(i) { state.cur = i; app.changed(); },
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
app.stopAll = () => { app.finishTap?.(); tr.stop(); engine.silence(); app.clearFlashes?.(); };
app.playStop = () => tr.playing ? app.stopAll() : play();
function play() {
  app.finishTap?.();
  if (!tr.playing) tr.start(false, app.songCursor ?? 0); else if (tr.recording) tr.toggleRecord();
}
press('#play', play);
press('#stop', app.stopAll);
press('#rec', () => {
  app.finishTap?.();
  if (!tr.playing) state.songOn = false; // a fresh recording goes into the loop on the screen
  tr.toggleRecord();
  if (tr.recording) app.say(`Recording loop ${state.cur + 1}${state.overdub ? '' : ', one pass'}`);
});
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

for (const id of ['#bars', '#lbars']) $(id).addEventListener('click', () => app.edit(null, () => {
  const old = state.bars * 4;
  // A downbeat played a touch early is stored at the very end of the loop. It means beat 1, so put it there.
  for (const e of state.events) if (e.t < old && place(e.t, state.quant[e.b], state.swing) >= old - 1e-6) e.t = 0;
  state.bars = { 1: 2, 2: 4, 4: 1 }[state.bars];
  const len = state.bars * 4;
  // A longer loop repeats what is there, unless the new bars already hold something.
  if (len > old && !state.events.some(e => e.t >= old && e.t < len)) {
    const copy = state.events.filter(e => e.t < old).map(e => ({ b: e.b, p: e.p, t: e.t + old, d: e.d }));
    state.events = [...state.events, ...copy];
  }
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
for (const id of ['#clearloop', '#lclear']) $(id).addEventListener('click', () => clear(`Loop ${state.cur + 1}`, () => false));
let rendering = false;
async function exportWav(render, label, info) {
  if (rendering) return;
  app.stopAll(); // writing a long file would make the beat stutter
  rendering = true; app.say('Rendering...', 60000);
  await new Promise(r => setTimeout(r, 50)); // let the message show before the work starts
  try {
    const blob = await render(app);
    if (!blob) { app.say('Record something first'); return; }
    const name = (app.project?.name ?? 'Beat').replace(/[\\/:*?"<>|]/g, '').trim() || 'Beat';
    app.say('WAV ready');
    share(new File([blob], `${name} ${label} ${state.bpm}bpm.wav`, { type: 'audio/wav' }), `${(blob.size / 1e6).toFixed(1)} MB, 24-bit, ${info}`);
  } catch { app.say('Export failed. Try again.', 4000); } finally { rendering = false; }
}
$('#export').addEventListener('click', () => exportWav(renderLoop, `loop ${state.cur + 1}`, 'loops without a gap'));
$('#sexport').addEventListener('click', () => {
  const s = songSeconds(state);
  if (!state.song.length) app.say('Add loops to the song first');
  else if (s > 360) app.say('Songs over 6 min are too big', 4000);
  else exportWav(renderSong, 'song', clock(s));
});
app.listeners.push(() => {
  toggle($('#play'), tr.playing); toggle($('#rec'), tr.recording); toggle($('#metro'), state.metro);
  drawBpm(); drawSwing();
  for (const id of ['#bars', '#lbars']) $(id + ' .val').textContent = state.bars + (state.bars > 1 ? ' bars' : ' bar');
  $('#quant .val').textContent = GRIDS[state.quant[state.bank]].name;
  toggle($('#overdub'), state.overdub); $('#overdub .val').textContent = state.overdub ? 'Layer' : 'Replace';
});
