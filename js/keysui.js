// Keys: the 16 pads play one sound as notes of a scale, lowest at the bottom left. Opened by tapping Pitch.
import { app } from './app.js';
import { mod, place } from './seq.js';
import { $, slider } from './ui.js';

const { state, transport: tr } = app;
const SCALES = [
  ['Minor', [0, 2, 3, 5, 7, 8, 10]], ['Major', [0, 2, 4, 5, 7, 9, 11]], ['Penta', [0, 3, 5, 7, 10]],
  ['Blues', [0, 3, 5, 6, 7, 10]], ['Dorian', [0, 2, 3, 5, 7, 9, 10]], ['All 12', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]],
];
const NOTES = ['A', 'A#', 'B', 'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#'];
const sel = () => state.sel[state.bank], pad = () => state.pads[state.bank][sel()];
// The 808 and the bass are tuned to A, so their notes have names. Anything else counts from its own pitch.
const tuned = () => state.bank === 0 && sel() === 15;
const noteName = n => tuned() ? NOTES[mod(n + pad().pitch, 12)] : n ? (n > 0 ? '+' : '') + n : 'Root';

app.keysOn = () => app.page === 'keys' && !app.loopsOn;
app.keyNote = i => {
  const k = (3 - (i >> 2)) * 4 + (i & 3), s = SCALES[state.scale % SCALES.length][1];
  return state.octave * 12 + Math.floor(k / s.length) * 12 + s[k % s.length];
};
app.openKeys = () => {
  app.page = 'keys';
  app.say(app.spec(state.bank, sel()) ? 'Pads now play notes' : 'This pad is empty', 2600); app.changed(false);
};
app.keyLook = i => { const n = app.keyNote(i); return { name: noteName(n), root: mod(n, 12) === 0 }; };

const drawSound = slider($('#ksound'), {
  label: 'Sound to play', min: 1, max: 16, travel: 200, get: () => sel() + 1,
  set: v => { state.sel[state.bank] = v - 1; app.changed(false); }, text: v => app.padName(state.bank, v - 1),
  tap() { state.sel[state.bank] = (sel() + 1) % 16; app.changed(false); },
});
$('#kscale').addEventListener('click', () => { state.scale = (state.scale + 1) % SCALES.length; app.changed(); });
$('#koct').addEventListener('click', () => { state.octave = { 0: 1, 1: -1, '-1': 0 }[state.octave]; app.changed(); });
$('#kdone').addEventListener('click', () => { app.page = 'pad'; app.changed(false); });

// The screen shows this sound's notes in the loop, higher notes higher up.
app.rollView = () => {
  if (!app.keysOn()) return null;
  const len = state.bars * 4, mine = state.events.filter(e => e.b === state.bank && e.p === sel() && e.t < len);
  return {
    title: app.padName(state.bank, sel()) + ' keys', foot: `${SCALES[state.scale % SCALES.length][0]}${tuned() ? ' in ' + NOTES[mod(pad().pitch, 12)] : ''}`,
    notes: mine.map(e => ({ x: mod(place(e.t, state.quant[e.b], state.swing), len) / len, w: Math.max(e.d, 0.12) / len, n: e.n ?? 0 })),
  };
};
app.listeners.push(() => {
  drawSound();
  $('#kscale .val').textContent = SCALES[state.scale % SCALES.length][0];
  $('#koct .val').textContent = { 0: 'Middle', 1: 'High', '-1': 'Low' }[state.octave];
});
