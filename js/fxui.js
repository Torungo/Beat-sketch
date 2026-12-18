// FX page. In DRUMS and CHOP it belongs to the selected pad; in LOOPS to the whole track, and the pads become punch-ins.
// The screen is a touch pad for the effect's two sliders.
import { app } from './app.js';
import { FILTERS, hz, hzText, level } from './filter.js';
import { ECHO, LOFI, PUNCH, SPACE, repeats } from './fx.js';
import { notches } from './haptics.js';
import { $, slider, toggle } from './ui.js';

const { state, engine, transport: tr } = app, canvas = $('#touch');
let which = 0;
const page = () => app.page === 'filter', track = () => app.loopsOn;
const target = () => track() ? state.track : state.pads[state.bank][state.sel[state.bank]];
const pct = v => v + '%';

// kind: the tap-through choice. a, b: the sliders, also left-right and up-down on the screen. shared settings live in state.fx.
const EFFECTS = [
  { name: 'Filter', on: t => t.ft > 0,
    kind: { lab: 'Type', text: t => FILTERS[t.ft], next: t => { t.ft = (t.ft + 1) % 4; } },
    a: { lab: 'Cutoff', k: 'fc', reset: 50, text: hzText }, b: { lab: 'Resonance', k: 'fr', reset: 15, text: pct }, wake: t => { t.ft ||= 1; } },
  { name: 'Echo', on: t => t.ea > 0,
    kind: { lab: 'Time', text: () => ECHO[state.fx.et][0], next: () => { state.fx.et = (state.fx.et + 1) % ECHO.length; } },
    a: { lab: 'Amount', k: 'ea', reset: 0, text: v => v ? pct(v) : 'Off' }, b: { lab: 'Repeats', k: 'ef', shared: true, reset: 45, text: pct } },
  { name: 'Reverb', on: t => t.ra > 0,
    kind: { lab: 'Space', text: () => SPACE[state.fx.rs][0], next: () => { state.fx.rs = (state.fx.rs + 1) % SPACE.length; } },
    a: { lab: 'Amount', k: 'ra', reset: 0, text: v => v ? pct(v) : 'Off' }, b: { lab: 'Darkness', k: 'rd', shared: true, reset: 35, text: pct } },
  { name: 'Lo-fi', only: 'track', on: t => t.lt > 0,
    kind: { lab: 'Type', text: t => LOFI[t.lt], next: t => { t.lt = (t.lt + 1) % 4; } },
    a: { lab: 'Amount', k: 'la', reset: 45, text: pct }, b: { lab: 'Wobble', k: 'lw', reset: 25, text: pct }, wake: t => { t.lt ||= 2; } },
];
const list = () => EFFECTS.filter(e => !e.only || track());
const fx = () => list()[which % list().length];
const of = s => s.shared ? state.fx : target();
const key = k => 'fx' + k + (track() ? 'track' : state.bank + '.' + state.sel[state.bank]);

$('#fxname').addEventListener('click', () => { which = (which + 1) % list().length; app.changed(false); });
$('#ftype').addEventListener('click', () => {
  const e = fx();
  app.edit(key(e.name), () => e.kind.next(target()), e.name.toLowerCase());
  if (!e.on(target()) && e.a.reset === 0) app.say(`Raise Amount to hear ${e.name.toLowerCase()}`, 3000);
});
const draws = [['#fcut', 'a'], ['#fres', 'b']].map(([id, ab]) => slider($(id), {
  label: 'Effect', min: 0, max: 100, travel: 220,
  get: () => of(fx()[ab])[fx()[ab].k],
  set: v => app.edit(key(fx()[ab].k), () => { of(fx()[ab])[fx()[ab].k] = v; }, fx()[ab].lab.toLowerCase()),
  text: v => fx()[ab].text(v), get reset() { return fx()[ab].reset; },
}));

// Slide on the screen: sideways is the first slider, up is the second.
let finger = null;
canvas.addEventListener('pointerdown', e => {
  if (!page() || finger) return;
  canvas.setPointerCapture(e.pointerId);
  finger = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, nx: notches(10), ny: notches(10) };
});
canvas.addEventListener('pointermove', e => {
  if (finger?.id !== e.pointerId) return;
  const box = canvas.getBoundingClientRect(), w = app.lcd.wave, f = fx();
  if (!finger.moved) {
    if (Math.hypot(e.clientX - finger.x, e.clientY - finger.y) < 5) return;
    finger.moved = true; app.remember(f.name.toLowerCase() + ' sweep');
    f.wake?.(target());
  }
  const clamp = v => Math.round(Math.max(0, Math.min(1, v)) * 100);
  of(f.a)[f.a.k] = clamp((e.clientX - box.left) / w.width);
  of(f.b)[f.b.k] = clamp(1 - (e.clientY - box.top - w.top) / w.height);
  finger.nx(e.clientX); finger.ny(e.clientY);
  app.changed();
});
for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, e => { if (finger?.id === e.pointerId) finger = null; });

// ---------- Punch-ins: hold a pad in LOOPS > FX. Recorded like any other hit.

app.punchOn = () => app.loopsOn && page();
app.punchDown = (i, time) => {
  if (!tr.playing) app.say('Press play, then hold a pad', 3000);
  const now = engine.ctx.currentTime, beat = tr.playing ? tr.beatAt(now) : 0, g = Math.min(PUNCH[i].beats, 1 / 4);
  const anchor = tr.playing ? Math.max(0, tr.timeAt(Math.floor(beat / g + 1e-6) * g)) : now;
  const h = { off: engine.graph.fx.punch(i, now, null, state.bpm, anchor), event: tr.record(2, i, time) };
  engine.armFx().then(ok => { if (!ok && !['echo', 'reverb'].includes(PUNCH[i].k)) app.say("This phone can't run that one", 3000); });
  return h;
};
app.punchUp = (h, time) => { h.off(engine.ctx.currentTime); tr.release(h.event, time); if (h.event) app.changed(); };
app.punchAt = (e, when, seconds) => {
  engine.graph.fx.punch(e.p, when, when + Math.max(0.03, seconds), state.bpm);
  app.flashLater({ time: when, bank: 2, pad: e.p, ms: seconds * 1000 });
};

// ---------- Screen

const curve = (n, f) => Array.from({ length: n }, (_, i) => f(i / (n - 1), i));
const noise = i => ((i * 7919 + 13) * 104729 % 997) / 997;
function shape(e, t, n) {
  if (e.name === 'Echo') { // each repeat, at its distance
    const step = ECHO[state.fx.et][1] / 4, r = repeats(state.fx.ef), a = (t.ea / 100) ** 0.7;
    return curve(n, x => { const k = Math.round(x / step), near = Math.abs(x - k * step) * n; return near > 1.5 ? 0 : k ? a * r ** (k - 1) : 1; });
  }
  if (e.name === 'Reverb') return curve(n, (x, i) => x < 0.02 ? 1 : (t.ra / 100) ** 0.7 * Math.exp(-x * 5 / SPACE[state.fx.rs][1]) * (0.55 + 0.45 * noise(i)));
  const a = t.lt ? t.la / 100 : 0, w = t.lt ? t.lw / 100 : 0; // lo-fi: a wave losing its smoothness
  return curve(n, (x, i) => {
    const q = 1 + a * 11, X = t.lt === 1 ? Math.floor(x * n / q) * q / n : x, y = Math.sin(X * 19 + w * 1.6 * Math.sin(X * 7)) * (t.lt === 2 ? 1 + a : 1);
    return 0.5 + 0.42 * Math.max(-1, Math.min(1, y)) + (t.lt === 3 && noise(i) < 0.12 * a ? 0.3 * (noise(i + 5) - 0.5) : 0);
  });
}
app.filterView = () => {
  if (!page()) return null;
  const t = target(), e = fx(), n = app.lcd.w, sr = engine.ctx.sampleRate;
  const v = {
    title: `${track() ? 'Track' : app.padName(state.bank, state.sel[state.bank])} ${e.name}`, on: e.on(t),
    foot: e.on(t) ? `${e.kind.text(t)} ${e.a.text(of(e.a)[e.a.k])}` : e.name + ' off', hint: `Slide here for ${e.name}`,
  };
  if (e.name !== 'Filter') return { ...v, shape: shape(e, t, n), line: e.name === 'Lo-fi' };
  return { ...v, curve: curve(n, x => level(t, hz(x * 100), sr)), marks: [100, 1000, 10000].map(f => [f < 1000 ? String(f) : f / 1000 + 'K', Math.log(f / 40) / Math.log(400)]) };
};

app.listeners.push(() => {
  const t = target(), e = fx();
  $('#fxname .lab').textContent = track() ? 'Track effect' : 'Pad effect';
  $('#fxname .val').textContent = e.name; toggle($('#fxname'), e.on(t));
  $('#ftype .lab').textContent = e.kind.lab; $('#ftype .val').textContent = e.kind.text(t);
  for (const [id, s] of [['#fcut', e.a], ['#fres', e.b]]) { $(id + ' .lab').textContent = s.lab; $(id).setAttribute('aria-label', `${e.name} ${s.lab}`); }
  for (const d of draws) d();
  engine.setTrack(state, state.track.lt > 0 || app.punchOn() || state.loops.some(l => l.events.some(h => h.b === 2 && ![8, 9].includes(h.p))));
  for (const v of engine.graph.voices) if (v.filt && v.pad >= 0) v.filt.set(state.pads[v.bank][v.pad]);
});
