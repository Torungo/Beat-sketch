import './pwa.js';
import { app } from './app.js';
import { KITS } from './kits.js';
import { Engine, cutVoice } from './engine.js';
import { Lcd } from './lcd.js';
import { setHaptics, surface } from './haptics.js';
import { applyLook, settings, settingsSheet } from './settings.js';
import { $, slider, toggle } from './ui.js';
import { GRIDS, mod, place } from './seq.js';

const { state } = app;
app.engine = new Engine(s => {
  if (s === 'reopened') app.transport?.stop(); // a new audio clock starts from zero
  if (s === 'interrupted') { // a call, Siri or an alarm: stop cleanly instead of carrying on out of time afterwards
    app.stopAll?.();
    if (!document.hidden) app.say('Tap to bring back sound', 5000);
  }
  app.dirty = true;
});
const engine = app.engine, lcd = new Lcd($('#lcd canvas'));
applyLook(lcd);
const drum = i => KITS[app.kitOf(i)].sounds[i];

// ---------- Pads

const KEYS = '1234qwerasdfzxcv'; // for playing on a computer
const padEls = Array.from({ length: 16 }, (_, i) => {
  const b = document.createElement('button');
  b.className = 'pad'; b.dataset.pad = i;
  b.innerHTML = `<span class="num">${i + 1}</span><span class="ico"></span><span class="name"></span>`;
  b.dataset.key = KEYS[i].toUpperCase();
  b.style.setProperty('--c', i % 4); b.style.setProperty('--r', i >> 2); // where it is, for skins with a drawing across the pads
  $('#pads').append(b);
  surface(b);
  return b;
});
const steps = () => app.stepsOn?.(), keys = () => app.keysOn?.();
const held = new Map(); // pointer id or key -> what it is holding down
const lit = padEls.map(() => 0);

function flash(i, until) { lit[i] = Math.max(lit[i], until); padEls[i].classList.add('lit'); app.dirty = true; }

function padDown(id, i, time) {
  if (app.punchOn?.()) { held.set(id, { punch: app.punchDown(i, time), i }); flash(i, performance.now() + 60); return; }
  if (app.loopsOn) { flash(i, performance.now() + 110); app.loopPad(i); return; }
  if (steps()) { app.stepPad(i); return; }
  const bank = state.bank, key = keys() ? i : null, n = key === null ? 0 : app.keyNote(i);
  if (key !== null) i = state.sel[bank]; // in Keys every pad plays the selected sound
  if (bank === 1 && app.chopTap?.(time)) { flash(i, performance.now() + 120); return; }
  const spec = app.spec(bank, i, undefined, { n });
  if (!spec) { state.sel[bank] = i; app.changed(false); app.say(app.sample ? 'Empty: slide on the screen' : 'Load a sample first', 3000); return; }
  const voice = engine.play({ ...spec, when: 0 }); // sound first, screen after
  if (app.waiting) { app.startOnHit(time); time += engine.latency(); } // this hit is beat 1
  const group = {}, event = app.transport?.record(bank, i, time, group, n) ?? null;
  held.set(id, { bank, i, key, voice, event, roll: state.pads[bank][i].rep ? roll(bank, i, time, voice, group, n, key) : null });
  flash(key ?? i, performance.now() + 110);
  if (state.sel[bank] !== i) { state.sel[bank] = i; app.changed(false); }
}
function padUp(id, time) {
  const h = held.get(id);
  if (!h) return;
  held.delete(id);
  if (h.punch) { app.punchUp(h.punch, time); app.dirty = true; return; }
  app.transport?.release(h.event, time);
  if (h.roll) { stopRoll(h.roll); app.changed(); }
  if (h.event) app.changed();
  if (state.pads[h.bank][h.i].hold) cutVoice(h.voice, engine.ctx.currentTime, 0.008);
  app.dirty = true;
}

// ---------- Repeat: holding the pad plays it on every step of the quantize grid, and records those hits

const rolls = new Set();
function roll(bank, pad, time, voice, group, n, key) {
  const tr = app.transport, g = GRIDS[state.quant[bank]].g || 1 / 4, live = tr.playing;
  const r = { bank, pad, n, key, group, live, g, voice, next: live ? Math.floor(tr.beatAt(time - engine.latency()) / g + 0.5) + 1 : 1, from: time };
  rolls.add(r);
  return r;
}
function stepRolls() {
  const tr = app.transport, now = engine.now();
  for (const r of rolls) {
    if (r.live !== tr.playing) { rolls.delete(r); continue; }
    for (;;) {
      const raw = r.next * r.g; let t;
      if (r.live) { const base = Math.floor(raw / 4 + 1e-9) * 4; t = tr.timeAt(base + place(raw - base, GRIDS[state.quant[r.bank]].g ? state.quant[r.bank] : 3, state.swing)); }
      else t = r.from + raw * 60 / state.bpm;
      if (t > now + 0.05) break;
      r.next++;
      if (t < now - 0.03) continue;
      const spec = app.spec(r.bank, r.pad, undefined, { n: r.n });
      if (!spec) break;
      r.voice = engine.play({ ...spec, when: t });
      if (r.live) { const e = tr.record(r.bank, r.pad, tr.timeAt(raw) + engine.latency(), r.group, r.n); if (e) { e.live = false; e.d = r.g * 0.9; } }
      app.flashLater({ time: t, bank: r.bank, pad: r.key ?? r.pad, key: r.key });
    }
  }
}
setInterval(stepRolls, 15);
function stopRoll(r) {
  rolls.delete(r);
  if (r.bank === 1 || r.voice.when > engine.ctx.currentTime) cutVoice(r.voice, engine.ctx.currentTime, 0.008);
}

const pads = $('#pads');
let fingerAt = -1e9; // when a finger or the mouse was last on a pad
pads.addEventListener('pointerdown', e => {
  const el = e.target.closest('.pad');
  if (!el || e.button > 0) return;
  if (e.pointerType === 'mouse') e.preventDefault();
  fingerAt = performance.now();
  padDown(e.pointerId, +el.dataset.pad, engine.timeOf(e));
});
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, e => { if (held.has(e.pointerId) || e.target.closest?.('#pads')) fingerAt = performance.now(); padUp(e.pointerId, engine.timeOf(e)); });
// Only VoiceOver and keyboards click without a pointer.
pads.addEventListener('click', e => {
  const el = e.target.closest('.pad');
  if (el && performance.now() - fingerAt > 700) { padDown('click', +el.dataset.pad, engine.now()); setTimeout(() => padUp('click', engine.now()), 150); }
});

// Keys for trying it on a computer
const modal = () => ['#sheet', '#projects', '#get', '#settings'].some(s => !$(s).hidden);
addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && !e.altKey && !modal() && 'zy'.includes(e.key.toLowerCase()) && e.key.length === 1) { // undo, redo
    e.preventDefault(); app.finishTap?.();
    if (e.shiftKey || e.key.toLowerCase() === 'y') app.redo(); else app.undo();
    return;
  }
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.target.matches?.('input:not(.tick, .tickswitch)') || modal()) return;
  const i = KEYS.indexOf(e.key.toLowerCase());
  if (i >= 0 && e.key.length === 1) padDown('k' + i, i, engine.timeOf(e));
  else if (e.key === ' ' && !e.target.closest?.('button')) { e.preventDefault(); app.playStop?.(); }
  else if (e.key === 'Enter' && !e.target.closest?.('button')) { e.preventDefault(); app.record?.(); }
});
// After a mouse click, the space bar goes back to play and stop instead of pressing that button again.
$('#app').addEventListener('click', e => { if (e.detail > 0) e.target.closest('button')?.blur(); });
addEventListener('keyup', e => { const i = KEYS.indexOf(e.key.toLowerCase()); if (i >= 0) padUp('k' + i, engine.timeOf(e)); });

// ---------- Keep iOS gestures off the instrument

const tickable = e => e.target.classList?.contains('tick'); // iOS must see these touches to its end: see haptics.js
document.addEventListener('touchstart', e => { if (e.target.closest?.('#pads, #touch, .fader') && !tickable(e)) e.preventDefault(); }, { passive: false });
for (const t of ['touchmove', 'gesturestart', 'gesturechange', 'dblclick', 'contextmenu', 'selectstart', 'dragstart'])
  document.addEventListener(t, e => { if (!(t === 'touchmove' ? tickable(e) || e.target.closest?.('.scroll') : e.target.closest?.('input:not(.tick)'))) e.preventDefault(); }, { passive: false });

// ---------- Mode switch and pages

// 0 drums, 1 chop, 2 loops. Drums and chop are pad banks; loops is a view over the same project.
const shown = () => app.loopsOn ? 2 : state.bank;
export function showBank(b) {
  const again = b === 0 && shown() === 0;
  app.showLoops(b === 2);
  if (b === 2) { app.changed(false); return; }
  state.bank = b;
  // Pressing DRUMS offers the kits, unless you are in the middle of filtering or on the loop and file pages.
  if (b === 0 && (again || ['sample', 'pad'].includes(app.page))) app.page = 'kit';
  if (b === 1 && app.page === 'kit') app.page = 'pad';
  if (b === 1 && !app.sample) app.needSample?.();
  app.changed();
}
app.page = 'pad';
// pointerdown, so the switch happens on touch rather than on release
$('#bank').addEventListener('pointerdown', e => { const b = e.target.closest('button'); if (b) showBank(+b.dataset.bank); });
$('#bank').addEventListener('click', e => { const b = e.target.closest('button'); if (b && +b.dataset.bank !== shown()) showBank(+b.dataset.bank); });
app.tabOf = p => ({ steps: 'loop', keys: 'pad' })[p] ?? p;
$('#tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { app.page = b.dataset.page; app.changed(false); } });

// ---------- Kit page

for (const el of document.querySelectorAll('[data-kit]')) {
  el.innerHTML = KITS[el.dataset.kit].icon; el.setAttribute('aria-label', KITS[el.dataset.kit].name + ' kit');
}
// Tap a kit for all 16 pads. Hold it to give only the selected pad its sound from there.
let kitTimer = 0, kitHeld = false;
for (const el of document.querySelectorAll('[data-kit]')) {
  el.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    kitHeld = false; clearTimeout(kitTimer);
    kitTimer = setTimeout(() => { kitHeld = true; pickKit(+el.dataset.kit, state.sel[0]); }, 420);
  });
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(t, () => clearTimeout(kitTimer));
  el.addEventListener('click', () => { if (kitHeld) kitHeld = false; else pickKit(+el.dataset.kit, null); });
}
async function pickKit(k, pad) {
  if (!await engine.ready[k]) { // try again: the first opening may have lost its connection
    if (!await (engine.ready[k] = engine.load(k))) { app.say("Couldn't load that kit", 4000); return; }
  }
  if (pad !== null) {
    if (app.kitOf(pad) !== k) app.edit(null, () => { state.mix = { ...state.mix, [pad]: k }; if (k === state.kit) delete state.mix[pad]; }, 'sound swap');
    app.say(`Only pad ${pad + 1} from this kit`, 3000);
    if (!app.transport.playing) engine.play({ ...app.spec(0, pad), when: 0 });
    return;
  }
  const mixed = Object.keys(state.mix).length > 0;
  if (k === state.kit && !mixed) { app.changed(false); return; }
  app.edit(null, () => { state.kit = k; state.mix = {}; }, 'kit change');
  app.say(mixed ? 'All 16 pads from this kit' : `New kit for loop ${state.cur + 1}`);
}
app.listeners.push(() => { for (const el of document.querySelectorAll('[data-kit]')) { const k = +el.dataset.kit; toggle(el, k === state.kit); el.classList.toggle('one', k !== state.kit && app.kitOf(state.sel[0]) === k); } });

// ---------- Pad page

const cur = () => state.pads[state.bank][state.sel[state.bank]];
const padKey = k => k + state.bank + state.sel[state.bank];
const signed = v => (v > 0 ? '+' : '') + v;
const drawVol = slider($('#vol'), {
  label: 'Volume, tap to mute', min: 0, max: 150, reset: 100, get: () => cur().vol, text: v => cur().mute ? 'Muted' : v + '%',
  set: v => app.edit(padKey('vol'), () => { cur().vol = v; }, 'volume'),
  tap() { // mutes the pad in loops and exports; under your finger it still sounds
    app.edit(padKey('vol'), () => { cur().mute = !cur().mute; }, 'mute');
    app.say(`${app.padName(state.bank, state.sel[state.bank])} ${cur().mute ? 'muted in the loop' : 'back in the loop'}`);
  },
});
const drawPitch = slider($('#pitch'), { tap: () => app.openKeys(), label: 'Pitch in semitones, tap to play as notes', min: -24, max: 24, travel: 260, reset: 0, get: () => cur().pitch, set: v => app.edit(padKey('pitch'), () => { cur().pitch = v; }, 'pitch'), text: v => signed(v) + ' st' });
$('#rev').addEventListener('click', () => app.edit(null, () => { cur().rev = !cur().rev; }, 'reverse'));
$('#hold').addEventListener('click', () => {
  const p = cur(), next = p.rep ? [false, false] : p.hold ? [false, true] : [true, false];
  app.edit(null, () => { [p.hold, p.rep] = next; }, 'playback');
  app.say(p.rep ? `Hold the pad: repeats ${GRIDS[state.quant[state.bank]].g ? GRIDS[state.quant[state.bank]].name : '1/16'}` : p.hold ? 'Plays while you hold' : 'Plays to the end', 3000);
});

const kitOn = padEls.map(() => null); // the kit icon on each pad in LOOPS
app.listeners.push(() => {
  app.reversed.prepare(app);
  const b = state.bank;
  $('#app').dataset.bank = shown();
  for (const x of document.querySelectorAll('#bank button')) x.setAttribute('aria-checked', +x.dataset.bank === shown());
  for (const x of document.querySelectorAll('#tabs button')) {
    x.setAttribute('aria-selected', x.dataset.page === app.tabOf(app.page));
    x.hidden = app.loopsOn ? !['loops', 'song', 'mix', 'filter', 'file'].includes(x.dataset.page) : ['loops', 'song', 'mix'].includes(x.dataset.page) || x.dataset.page === (b ? 'kit' : 'sample');
  }
  for (const x of document.querySelectorAll('#panel .page')) x.hidden = x.dataset.page !== app.page;
  const cells = steps() ? app.stepCells() : null;
  padEls.forEach((el, i) => {
    const look = app.loopsOn ? app.loopLook(i) : null, kit = look?.icon ?? null;
    if (kit !== kitOn[i]) { kitOn[i] = kit; el.querySelector('.ico').innerHTML = kit === null ? '' : KITS[kit].icon; }
    el.classList.toggle('next', !!look?.next);
    const st = !look && cells ? app.stepLook(i, cells) : null;
    el.classList.toggle('step', !!st?.on);
    el.classList.toggle('soft', !!st?.soft);
    el.classList.toggle('muted', !look && !st && !keys() && state.pads[b][i].mute);
    el.classList.toggle('root', !look && !!keys() && app.keyLook(i).root);
    if (!look && keys()) {
      const { name } = app.keyLook(i);
      el.querySelector('.name').textContent = name;
      el.classList.remove('empty', 'sel'); el.setAttribute('aria-label', 'Note ' + name);
      return;
    }
    if (!st) el.classList.remove('now');
    if (st) {
      el.querySelector('.name').textContent = st.name;
      el.classList.remove('empty', 'sel');
      el.setAttribute('aria-label', `Step ${i + 1}, ${st.on ? 'on' : 'off'}`);
      return;
    }
    if (look) {
      el.querySelector('.name').textContent = look.name;
      el.classList.toggle('empty', look.empty); el.classList.toggle('sel', look.sel);
      el.setAttribute('aria-label', `Loop ${i + 1}, ${look.name || 'empty'}`);
      return;
    }
    const p = state.pads[b][i], empty = b === 1 && (!app.sample || p.s === null);
    const name = b === 0 ? drum(i).name : empty ? '' : ((p.e - p.s) / 2 ** (p.pitch / 12)).toFixed(2) + ' s';
    el.querySelector('.name').textContent = name;
    el.classList.toggle('empty', empty); el.classList.toggle('sel', state.sel[b] === i);
    el.setAttribute('aria-label', `Pad ${i + 1}${name ? ', ' + (b ? 'slice, ' : '') + name : ', empty'}`);
  });
  drawVol(); drawPitch();
  toggle($('#rev'), cur().rev); $('#rev .val').textContent = cur().rev ? 'On' : 'Off';
  toggle($('#hold'), cur().hold || cur().rep); $('#hold .val').textContent = cur().rep ? 'Repeat' : cur().hold ? 'Hold' : 'One-shot';
});

// ---------- Screen

const flashes = []; // { time, bank, pad } for hits played by the loop
app.flashLater = f => flashes.push(f);
app.clearFlashes = () => { flashes.length = 0; };

function waveView() {
  const { bank } = state, i = state.sel[bank];
  if (bank === 0) { const k = app.kitOf(i), { buffer, line } = engine.sound(k, i); return { buffer, line, from: 0, to: buffer.duration, id: 'kit' + k + '.' + i }; }
  if (!app.sample) return null;
  const { buffer, line, id } = app.sample, [from, to] = app.view ? app.view() : [0, buffer.duration];
  return { buffer, line, from, to, id };
}

function heads(now) {
  const out = [], t = now - engine.latency();
  for (const v of engine.graph.voices) {
    if (v.bank !== state.bank || state.bank === 0 && v.pad !== state.sel[0] || t < v.when || t > v.end) continue;
    const pos = (t - v.when) * v.rate;
    out.push(v.rev ? v.at + v.len - pos : v.at + pos);
  }
  return out;
}

function frame() {
  requestAnimationFrame(frame);
  const now = engine.now(), ms = performance.now(), tr = app.transport;
  for (let i = flashes.length - 1; i >= 0; i--) if (flashes[i].time <= now - engine.latency()) {
    const [f] = flashes.splice(i, 1);
    if (f.bank === 2) { if (app.punchOn()) flash(f.pad, ms + f.ms); }
    else if (f.bank === state.bank && !app.loopsOn && !steps()) {
      if (!keys()) flash(f.pad, ms + 90);
      else if (f.key !== undefined) flash(f.key, ms + 90);
      else if (f.pad === state.sel[f.bank]) for (let k = 0; k < 16; k++) if (app.keyNote(k) === (f.n ?? 0)) { flash(k, ms + 90); break; }
    }
  }
  const down = new Set([...held.values()].filter(h => h.punch ? app.punchOn() : h.bank === state.bank && !app.loopsOn).map(h => h.key ?? h.i));
  lit.forEach((u, i) => { if (u && ms > u && !down.has(i)) { lit[i] = 0; padEls[i].classList.remove('lit'); } });
  if (app.message && ms > app.messageUntil) { app.message = null; app.dirty = true; }
  if (!app.dirty && !engine.graph.voices.length && !tr?.playing) return;
  app.dirty = false;

  const b = state.bank, i = state.sel[b], p = state.pads[b][i], len = state.bars * 4;
  const beat = tr?.playing ? tr.heard() : null;
  if (steps()) { const n = app.stepNow(beat); padEls.forEach((el, k) => el.classList.toggle('now', k === n)); }
  const fv = app.filterView?.(), sv = app.songView?.(), gv = app.gridView?.(), kv = app.rollView?.(), mv = app.mixView?.(), info = sv ?? fv ?? gv ?? kv ?? mv;
  lcd.draw({
    loops: app.loopsOn, filter: fv, song: sv, grid: gv, roll: kv, mix: mv,
    bank: b, sel: i, bpm: state.bpm,
    title: info ? info.title : b === 0 ? drum(i).name : app.sample ? app.sample.name : 'No sample',
    wave: waveView(), empty: app.emptyText ?? ['No sample loaded', 'Press Insert to add one'],
    slices: b ? state.pads[1] : null, trim: app.drumCut(), heads: heads(now),
    zoom: b && app.sample ? state.zoom ? 'All' : 'Zoom' : null,
    events: state.events, quant: state.quant, swing: state.swing, len, beat,
    icon: tr?.recording || app.waiting ? 'rec' : tr?.playing ? 'play' : 'stop',
    status: beat < 0 ? 'In ' + (Math.floor(beat) + 5) : `L${state.cur + 1} ` + `${Math.floor(beat / 4) + 1}.${Math.floor(mod(beat, 4)) + 1}`,
    foot: info ? info.foot : app.foot?.() ?? (app.page === 'kit' ? 'Hold a kit: one pad' : null) ?? [`Pad ${i + 1}`, !b && p.cut[app.kitOf(i)] && 'Cut', p.mute && 'Mute', p.vol !== 100 && p.vol + '%', p.pitch && signed(p.pitch) + 'st', p.rev && 'Rev', p.hold && 'Hold', p.rep && 'Rep', p.ft && 'LHM'[p.ft - 1] + 'P', p.ea && 'Echo', p.ra && 'Verb'].filter(Boolean).join(' '),
    message: app.message,
  });
}

app.lcd = lcd;
await import('./loopui.js');
const { loadFile } = await import('./chopui.js');
await import('./trimui.js');
await import('./stepsui.js');
await import('./fxui.js');
await import('./keysui.js');
await import('./songui.js');
await import('./mixui.js');
const { restore } = await import('./save.js');
await import('./projectsui.js');
await import('./getui.js');

settingsSheet(app);
surface($('#touch'), true);
setHaptics(settings.haptics);

// Drop an audio file anywhere on the window
addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
addEventListener('drop', e => {
  const f = e.dataTransfer?.files[0];
  if (!f) return;
  e.preventDefault();
  if (modal() || !app.ready) return;
  showBank(1); app.page = 'sample'; loadFile(f);
});

addEventListener('resize', () => { lcd.fit(); app.dirty = true; });
app.changed(false);
lcd.fit();
requestAnimationFrame(frame);
$('#app').inert = true; // nothing can be changed until the last project is in place
try { await restore(); } finally { $('#app').inert = false; }
app.changed(false);
app.ready = true;
window.beatSketch = { app, engine, lcd }; // for the tests
