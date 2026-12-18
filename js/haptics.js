// Vibration. Android has an API for it. iPhones don't, but Safari's own switch control (<input type="checkbox" switch>)
// gives a tick when a finger flips it, so an invisible one lies over everything you can press.
//
// What iOS does (WebKit's CheckboxSwitch.cpp), and what is built on it here:
// - A switch under the finger ticks as the finger lifts, also with several fingers down: pads, sliders and the screen.
// - A tap on a <label> flips its switch and ticks, and is still an ordinary tap on the button around it: every button.
// - 200 ms into a touch, the switch follows the finger and ticks each time it crosses the middle: while something is
//   dragged, the switch is moved under the finger so that the next movement crosses. (Idea: github.com/ilyassesalama/vibration)
const buzz = typeof navigator.vibrate === 'function' && navigator.maxTouchPoints > 0;
const ios = !navigator.vibrate && navigator.maxTouchPoints > 0 && 'switch' in HTMLInputElement.prototype;
export const canVibrate = buzz || ios;

let on = false, last = 0, drag = null;
const WIDE = 4000, HOLD = 250, covered = new Set();

function makeSwitch(cls) {
  const t = document.createElement('input');
  t.type = 'checkbox'; t.setAttribute('switch', ''); t.setAttribute('aria-hidden', 'true'); t.tabIndex = -1; t.className = cls;
  t.addEventListener('click', () => setTimeout(() => { t.checked = false; t.blur(); })); // following a finger needs it to start off
  return t;
}
const has = el => [...el.children].some(c => c.classList.contains('tick'));

// Buttons: a label for one shared switch
function coverButton(el) {
  if (!on || !ios || has(el) || el.classList.contains('pad')) return;
  const l = document.createElement('label');
  l.htmlFor = 'tick'; l.className = 'tick'; l.setAttribute('aria-hidden', 'true');
  el.append(l); covered.add(el);
}
// Pads, sliders and the screen: a switch each
const surfaces = new Set();
export function surface(el, drags = false) { surfaces.add([el, drags]); if (on && ios) coverSurface(el, drags); }
function coverSurface(el, drags) {
  if (has(el)) return;
  const t = makeSwitch('tick');
  el.append(t); covered.add(el);
  if (!drags) return;
  const opts = { passive: true };
  t.addEventListener('touchstart', e => {
    if (drag || e.targetTouches.length !== 1) return;
    const q = e.changedTouches[0];
    drag = { t, el, id: q.identifier, at: performance.now(), side: 0, want: false, moved: false };
    put(q.clientX);
  }, opts);
  t.addEventListener('touchmove', e => {
    if (drag?.t !== t || !drag.want || performance.now() - drag.at < HOLD) return;
    const q = [...e.changedTouches].find(q => q.identifier === drag.id);
    if (!q) return;
    drag.want = false; drag.side ^= 1; put(q.clientX); // iOS looks at the position after this, and ticks
  }, opts);
  const end = e => {
    if (drag?.t !== t || [...e.touches].some(q => q.identifier === drag.id)) return;
    const { at, moved } = drag;
    drag = null;
    if (!moved) { t.style.cssText = ''; return; } // a tap: let it tick
    t.style.display = 'none'; void t.offsetWidth; // no extra tick for letting go
    setTimeout(() => { if (drag?.t !== t) t.style.cssText = ''; }, Math.max(0, at + HOLD + 50 - performance.now()));
  };
  t.addEventListener('touchend', end, opts); t.addEventListener('touchcancel', end, opts);
}
// A very wide switch with the finger a quarter or three quarters of the way in
function put(x) {
  const { t, el, side } = drag;
  Object.assign(t.style, { width: WIDE + 'px', height: '8px', left: x - el.getBoundingClientRect().left - WIDE * (side ? 0.75 : 0.25) + 'px' });
  void t.offsetWidth;
}

// One notch of something being dragged
export function step() {
  if (!on) return;
  if (drag) { drag.want = drag.moved = true; return; }
  const now = performance.now();
  if (buzz && now - last > 28) { last = now; navigator.vibrate(6); }
}
// Notches every `size` along a drag: call the result with each new position.
export function notches(size = 7) { let was = null; return x => { const k = Math.floor(x / size); if (was !== null && k !== was) step(); was = k; }; }

let watcher = null;
export function setHaptics(want) {
  if (want === on) return;
  on = want;
  if (!ios) return;
  if (on) {
    if (!document.getElementById('tick')) { const s = makeSwitch('tickswitch'); s.id = 'tick'; document.body.append(s); }
    document.querySelectorAll('button').forEach(coverButton);
    for (const [el, drags] of surfaces) coverSurface(el, drags);
    // Lists are redrawn, and setting a button's text takes its label out
    watcher = new MutationObserver(list => {
      for (const r of list) {
        if (r.target.localName === 'button') coverButton(r.target);
        for (const n of r.addedNodes) if (n.nodeType === 1) { if (n.localName === 'button') coverButton(n); else if (n.firstElementChild) n.querySelectorAll('button').forEach(coverButton); }
      }
    });
    watcher.observe(document.body, { childList: true, subtree: true });
  } else {
    watcher?.disconnect(); drag = null;
    for (const el of covered) for (const c of [...el.children]) if (c.classList.contains('tick')) c.remove();
    covered.clear();
  }
}
if (buzz) addEventListener('pointerdown', e => {
  if (on && e.pointerType === 'touch' && e.target.closest?.('button:not(:disabled), .fader')) { last = performance.now(); navigator.vibrate(10); }
}, { capture: true, passive: true });
