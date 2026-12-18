// Small control helpers shared by the panels.
import { step as tick, surface } from './haptics.js';
export const $ = s => document.querySelector(s);

// A cell you drag sideways to change a value. Two quick taps put back `reset`, if given. Also works with arrow keys and VoiceOver.
export function slider(el, opts) {
  const { get, set, min, max, step = 1, travel = 200, label, text, tap, done } = opts;
  let drag = null, lastTap = -1e9;
  el.setAttribute('role', 'slider'); el.setAttribute('aria-label', label);
  el.setAttribute('aria-valuemin', min); el.setAttribute('aria-valuemax', max);
  const clamp = v => Math.max(min, Math.min(max, Math.round(v / step) * step));
  // A tick for every notch: the roundest amount that takes about 5 points of sliding, and both ends.
  const per = (max - min) / travel * 4.6, notch = [1, 2, 5, 10, 25].find(n => n * step >= per) * step;
  const put = v => {
    v = clamp(v);
    const was = get();
    if (v === was) return;
    set(v);
    if (drag?.moved && (Math.floor(v / notch) !== Math.floor(was / notch) || v === min || v === max)) tick();
  };
  surface(el, true);
  el.addEventListener('pointerdown', e => {
    el.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, v: get(), moved: false };
    el.classList.add('held');
  });
  el.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 5) return;
    if (!drag.moved) { drag.moved = true; drag.x += Math.sign(dx) * 5; el.classList.add('dragging'); }
    put(drag.v + (e.clientX - drag.x) / travel * (max - min));
  });
  const end = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const was = drag; drag = null; el.classList.remove('dragging', 'held');
    if (was.moved) done?.();
    if (was.moved || e.type !== 'pointerup') return;
    tap?.(e);
    const { reset } = opts; // read late: it may depend on what the cell is showing
    if (reset !== undefined && e.timeStamp - lastTap < 350) { lastTap = -1e9; put(reset); } else lastTap = e.timeStamp;
  };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  let turned = 0;
  el.addEventListener('wheel', e => { // mouse wheel or trackpad on a computer
    e.preventDefault();
    turned -= (e.deltaY || e.deltaX) * (e.deltaMode ? 30 : 1) / 12 * Math.max(1, notch / step / 2);
    const n = Math.trunc(turned);
    if (n) { turned -= n; put(get() + n * step); }
  }, { passive: false });
  el.addEventListener('keydown', e => {
    const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (d) { e.preventDefault(); e.stopPropagation(); put(get() + d * step); }
  });
  return () => {
    const v = get(), s = text(v);
    el.querySelector('.val').textContent = s;
    el.setAttribute('aria-valuenow', v); el.setAttribute('aria-valuetext', s);
    el.style.setProperty('--fill', (v - min) / (max - min));
  };
}

export function toggle(el, on) { el.classList.toggle('on', on); el.setAttribute('aria-pressed', on); }
