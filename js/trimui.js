// Cutting a drum sound shorter: drag its ends on the screen in DRUMS, or use Length on the Kit page.
// Each kit keeps its own cuts, as parts of the whole sound: pad.cut[kit] = [start, end] from 0 to 1.
import { app } from './app.js';
import { notches } from './haptics.js';
import { $, slider } from './ui.js';

const { state, engine } = app, screen = $('#touch'), MIN = 0.015; // seconds
const kit = () => app.kitOf(state.sel[0]);
const pad = () => state.pads[0][state.sel[0]];
const full = () => engine.sound(kit(), state.sel[0]).buffer.duration;
const cut = () => pad().cut[kit()] ?? [0, 1];
const r4 = v => Math.round(v * 1e4) / 1e4;
function setCut(a, b) { a = r4(a); b = r4(b); if (a <= 0 && b >= 1) delete pad().cut[kit()]; else pad().cut[kit()] = [a, b]; }

// Hear it, unless the beat is playing it anyway. After moving the end, only the last moment.
function preview(end) {
  const spec = app.spec(0, state.sel[0]);
  if (app.transport?.playing) return;
  const skip = end && !spec.rev ? Math.max(0, spec.len - 0.6 * spec.rate) : 0;
  engine.play({ ...spec, offset: spec.offset + skip, at: spec.at + skip, len: spec.len - skip, fade: skip ? [0.002, spec.fade?.[1] ?? 0] : spec.fade, when: 0 });
}

const canTrim = () => state.bank === 0 && !app.loopsOn && !['filter', 'loop', 'steps', 'keys'].includes(app.page);
app.drumCut = () => canTrim() ? cut() : null;

let drag = null, tapped = -1e9;
screen.addEventListener('pointerdown', e => {
  if (!canTrim() || drag) return;
  const box = screen.getBoundingClientRect(), w = app.lcd.wave, y = e.clientY - box.top;
  if (y < w.top - 10 || y > w.top + w.height + 8) return;
  screen.setPointerCapture(e.pointerId);
  const [a, b] = cut(), at = (e.clientX - box.left) / w.width;
  // Most of a drum is at its start, so most of the screen moves the end.
  drag = { id: e.pointerId, x: e.clientX, w: w.width, a, b, i: at < a + (b - a) * 0.22 ? 0 : 1, moved: false, notch: notches() };
});
screen.addEventListener('pointermove', e => {
  if (drag?.id !== e.pointerId) return;
  const dx = e.clientX - drag.x;
  if (!drag.moved) {
    if (Math.abs(dx) < 5) return;
    drag.moved = app.dragging = true; drag.x += Math.sign(dx) * 5; app.remember('drum length');
  }
  const d = full(), min = Math.min(1, MIN / d), v = (drag.i ? drag.b : drag.a) + (e.clientX - drag.x) / drag.w;
  let { a, b } = drag;
  if (drag.i) b = Math.min(1, Math.max(a + min, v)); else a = Math.max(0, Math.min(b - min, v));
  setCut(a, b); drag.notch(e.clientX);
  app.say(`${drag.i ? 'End' : 'Start'} ${((drag.i ? b : a) * d).toFixed(3)} s`, 900);
  app.changed();
});
for (const type of ['pointerup', 'pointercancel']) screen.addEventListener(type, e => {
  if (drag?.id !== e.pointerId) return;
  const was = drag; drag = null; app.dragging = false; app.dirty = true;
  if (was.moved) { app.changed(); if (type === 'pointerup') preview(was.i === 1); return; }
  if (type === 'pointercancel') return;
  // A tap plays it, two quick taps bring back the whole sound.
  if (e.timeStamp - tapped < 350 && pad().cut[kit()]) { app.edit(null, () => setCut(0, 1), 'drum length'); app.say('Whole sound again'); tapped = -1e9; } else tapped = e.timeStamp;
  preview(false);
});

const draw = slider($('#klen'), {
  label: 'Length of the selected drum', min: 2, max: 100, travel: 200, reset: 100,
  get: () => Math.max(2, Math.round((cut()[1] - cut()[0]) * 100)), text: v => v >= 100 ? 'Full' : ((cut()[1] - cut()[0]) * full()).toFixed(2) + ' s',
  set: v => app.edit('cut' + kit() + '.' + state.sel[0], () => {
    const [a] = cut(), n = Math.max(v / 100, Math.min(1, MIN / full()));
    if (a + n > 1) setCut(1 - n, 1); else setCut(a, a + n);
  }, 'drum length'),
  done: () => preview(true),
});
app.listeners.push(() => { if (app.page === 'kit') draw(); });
