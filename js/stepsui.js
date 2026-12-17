// Timing page: the screen shows the selected pad's hits on a 16-step grid.
// Touch it and the 16 pads become the 16 steps of one bar, to add or take out single hits.
import { app } from './app.js';
import { KITS } from './kits.js';
import { GRIDS, mod, place } from './seq.js';
import { $, slider } from './ui.js';

const { state, engine, transport: tr } = app, canvas = $('#lcd canvas');
let bar = 0;

app.padName = (b, i) => b ? 'Chop ' + (i + 1) : KITS[state.kit].sounds[i].name;
app.stepsOn = () => app.page === 'steps' && !app.loopsOn;

const sel = () => state.sel[state.bank];
const mine = e => e.b === state.bank && e.p === sel() && e.t < state.bars * 4;
const cell = e => Math.round(mod(e.t, state.bars * 4) * 4) % (state.bars * 16);
const filled = () => new Set(state.events.filter(mine).map(cell));
const preview = () => { if (tr.playing) return; const s = app.spec(state.bank, sel()); if (s) engine.play({ ...s, when: 0 }); };

app.stepPad = i => {
  const at = bar * 16 + i, t = at / 4, had = state.events.some(e => mine(e) && cell(e) === at), q = GRIDS[state.quant[state.bank]];
  if (!had && !app.spec(state.bank, sel())) { app.say(app.sample ? `${app.padName(state.bank, sel())} is empty` : 'Load a sample first'); return; }
  app.edit(null, () => {
    state.events = had ? state.events.filter(e => !(mine(e) && cell(e) === at)) : [...state.events, { b: state.bank, p: sel(), t, d: 0.25 }];
  }, had ? 'step removed' : 'step added');
  if (had) return;
  preview();
  if (q.g && Math.abs(place(t, state.quant[state.bank], 50) - t) > 1e-6) app.say(`Quantize ${q.name} will move this`, 3000);
};

const drawSound = slider($('#ssound'), {
  label: 'Sound to edit', min: 1, max: 16, travel: 200, get: () => sel() + 1,
  set: v => { state.sel[state.bank] = v - 1; app.changed(false); }, text: v => app.padName(state.bank, v - 1),
  tap() { state.sel[state.bank] = (sel() + 1) % 16; app.changed(false); preview(); },
});
$('#sbar').addEventListener('click', () => { bar = (bar + 1) % state.bars; app.changed(false); });
$('#sclearhits').addEventListener('click', () => app.clearHits());
$('#sdone').addEventListener('click', () => { app.page = 'loop'; app.changed(false); });

// Touching the grid opens the editor on that bar; inside it, it changes bar.
canvas.addEventListener('pointerup', e => {
  if (app.loopsOn || !['loop', 'steps'].includes(app.page)) return;
  const row = app.lcd.rowAt(e.clientY - canvas.getBoundingClientRect().top);
  if (row !== null) bar = row;
  if (app.page === 'loop') app.say('Pads are now steps', 2500);
  app.page = 'steps'; app.changed(false);
});

app.gridView = () => {
  if (app.loopsOn || !['loop', 'steps'].includes(app.page)) return null;
  const on = app.page === 'steps', n = filled();
  return {
    bars: state.bars, cells: n, bar: on ? bar : null,
    title: app.padName(state.bank, sel()),
    foot: on ? `Bar ${bar + 1} of ${state.bars}` : 'Tap here for steps',
  };
};
// Pad look while editing steps
app.stepLook = (i, n) => ({ name: i % 4 ? '' : 'Beat ' + (i / 4 + 1), on: n.has(bar * 16 + i) });
app.stepCells = filled;
app.stepNow = beat => beat === null || beat < 0 || Math.floor(beat / 4) !== bar ? -1 : Math.floor(mod(beat, 4) * 4);

app.listeners.push(() => {
  if (bar >= state.bars) bar = state.bars - 1;
  drawSound();
  $('#sbar .val').textContent = `${bar + 1} of ${state.bars}`;
});
