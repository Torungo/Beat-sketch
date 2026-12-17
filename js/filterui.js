// Filter page: one filter per pad and one for the whole track. The screen becomes a touch pad for sweeps.
import { app } from './app.js';
import { FILTERS, hz, hzText, level } from './filter.js';
import { $, slider, toggle } from './ui.js';

const { state, engine } = app, canvas = $('#lcd canvas');
let track = false; // false: the selected pad, true: the whole track

const target = () => track ? state.track : state.pads[state.bank][state.sel[state.bank]];
const key = k => k + (track ? 'track' : state.bank + '.' + state.sel[state.bank]);

$('#scope').addEventListener('click', () => { track = !track; app.changed(false); });
$('#ftype').addEventListener('click', () => app.edit(key('ft'), () => { const t = target(); t.ft = (t.ft + 1) % 4; }, 'filter type'));
const drawCut = slider($('#fcut'), { label: 'Cutoff', min: 0, max: 100, travel: 220, reset: 50, get: () => target().fc, set: v => app.edit(key('fc'), () => { target().fc = v; }, 'cutoff'), text: hzText });
const drawRes = slider($('#fres'), { label: 'Resonance', min: 0, max: 100, travel: 220, reset: 15, get: () => target().fr, set: v => app.edit(key('fr'), () => { target().fr = v; }, 'resonance'), text: v => v + '%' });

// Slide on the screen: sideways is cutoff, up is resonance.
let finger = null;
const sweep = e => {
  const box = canvas.getBoundingClientRect(), w = app.lcd.wave, t = target();
  if (!finger.moved) {
    if (Math.hypot(e.clientX - finger.x, e.clientY - finger.y) < 5) return;
    finger.moved = true; app.remember('filter sweep');
    if (!t.ft) t.ft = 1;
  }
  const clamp = v => Math.round(Math.max(0, Math.min(1, v)) * 100);
  t.fc = clamp((e.clientX - box.left) / w.width);
  t.fr = clamp(1 - (e.clientY - box.top - w.top) / w.height);
  app.changed();
};
canvas.addEventListener('pointerdown', e => {
  if (app.page !== 'filter' || finger) return;
  canvas.setPointerCapture(e.pointerId);
  finger = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
});
canvas.addEventListener('pointermove', e => { if (finger?.id === e.pointerId) sweep(e); });
for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, e => { if (finger?.id === e.pointerId) finger = null; });

// What the screen shows on this page
app.filterView = () => {
  if (app.page !== 'filter') return null;
  const t = target(), n = app.lcd.w, sr = engine.ctx.sampleRate;
  return {
    title: track ? 'Whole track' : 'Pad ' + (state.sel[state.bank] + 1),
    foot: t.ft ? `${FILTERS[t.ft]} ${hzText(t.fc)}` : 'Filter off', on: t.ft > 0,
    curve: Array.from({ length: n }, (_, i) => level(t, hz(i / (n - 1) * 100), sr)),
    marks: [100, 1000, 10000].map(f => [f < 1000 ? String(f) : f / 1000 + 'K', Math.log(f / 40) / Math.log(400)]),
  };
};

app.listeners.push(() => {
  const t = target();
  $('#scope .val').textContent = track ? 'Track' : 'Pad ' + (state.sel[state.bank] + 1);
  $('#ftype .val').textContent = FILTERS[t.ft]; toggle($('#ftype'), t.ft > 0);
  drawCut(); drawRes();
  engine.setTrackFilter(state.track);
  for (const v of engine.graph.voices) if (v.filt && v.pad >= 0) v.filt.set(state.pads[v.bank][v.pad]);
});
