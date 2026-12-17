import './pwa.js';
import { app } from './app.js';
import { KITS } from './kits.js';
import { Engine, cutVoice } from './engine.js';
import { Lcd } from './lcd.js';
import { $, slider, toggle } from './ui.js';
import { mod } from './seq.js';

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
const drum = i => KITS[state.kit].sounds[i];

// ---------- Pads

const padEls = Array.from({ length: 16 }, (_, i) => {
  const b = document.createElement('button');
  b.className = 'pad'; b.dataset.pad = i;
  b.innerHTML = `<span class="num">${i + 1}</span><span class="name"></span>`;
  $('#pads').append(b);
  return b;
});
const held = new Map(); // pointer id or key -> what it is holding down
const lit = padEls.map(() => 0);

function flash(i, until) { lit[i] = Math.max(lit[i], until); padEls[i].classList.add('lit'); app.dirty = true; }

function padDown(id, i, time) {
  if (app.loopsOn) { flash(i, performance.now() + 110); app.loopPad(i); return; }
  const bank = state.bank;
  if (bank === 1 && app.chopTap?.(time)) { flash(i, performance.now() + 120); return; }
  const spec = app.spec(bank, i);
  if (!spec) { state.sel[bank] = i; app.changed(false); app.say(app.sample ? `Pad ${i + 1} is empty` : 'Load a sample first'); return; }
  const voice = engine.play({ ...spec, when: 0 }); // sound first, screen after
  const event = app.transport?.record(bank, i, time) ?? null;
  held.set(id, { bank, i, voice, event });
  flash(i, performance.now() + 110);
  if (state.sel[bank] !== i) { state.sel[bank] = i; app.changed(false); }
}
function padUp(id, time) {
  const h = held.get(id);
  if (!h) return;
  held.delete(id);
  app.transport?.release(h.event, time);
  if (h.event) app.changed();
  if (state.pads[h.bank][h.i].hold) cutVoice(h.voice, engine.ctx.currentTime, 0.008);
  app.dirty = true;
}

const pads = $('#pads');
pads.addEventListener('pointerdown', e => {
  const el = e.target.closest('.pad');
  if (!el || e.button > 0) return;
  e.preventDefault();
  padDown(e.pointerId, +el.dataset.pad, engine.timeOf(e));
});
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, e => padUp(e.pointerId, engine.timeOf(e)));
// Only VoiceOver and keyboards click without a pointer.
pads.addEventListener('click', e => {
  const el = e.target.closest('.pad');
  if (el && e.detail === 0 && e.pointerType !== 'touch' && e.pointerType !== 'mouse') { padDown('click', +el.dataset.pad, engine.now()); setTimeout(() => padUp('click', engine.now()), 150); }
});

// Keys for trying it on a computer
const KEYS = '1234qwerasdfzxcv', modal = () => !$('#sheet').hidden || !$('#projects').hidden;
addEventListener('keydown', e => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.target.matches?.('input') || modal()) return;
  const i = KEYS.indexOf(e.key.toLowerCase());
  if (i >= 0 && e.key.length === 1) padDown('k' + i, i, engine.timeOf(e));
  else if (e.key === ' ' && !e.target.closest?.('button')) { e.preventDefault(); app.playStop?.(); }
});
addEventListener('keyup', e => { const i = KEYS.indexOf(e.key.toLowerCase()); if (i >= 0) padUp('k' + i, engine.timeOf(e)); });

// ---------- Keep iOS gestures off the instrument

document.addEventListener('touchstart', e => { if (e.target.closest?.('#pads, #lcd canvas, .fader')) e.preventDefault(); }, { passive: false });
for (const t of ['touchmove', 'gesturestart', 'gesturechange', 'dblclick', 'contextmenu', 'selectstart', 'dragstart'])
  document.addEventListener(t, e => { if (!e.target.closest?.(t === 'touchmove' ? '#plist' : 'input')) e.preventDefault(); }, { passive: false });

// ---------- Mode switch and pages

// 0 drums, 1 chop, 2 loops. Drums and chop are pad banks; loops is a view over the same project.
const shown = () => app.loopsOn ? 2 : state.bank;
export function showBank(b) {
  const again = b === 0 && shown() === 0;
  app.showLoops(b === 2);
  if (b === 2) { app.changed(false); return; }
  state.bank = b;
  // Pressing DRUMS offers the two kits, unless you are in the middle of filtering or on the loop and file pages.
  if (b === 0 && (again || ['sample', 'pad'].includes(app.page))) app.page = 'kit';
  if (b === 1 && app.page === 'kit') app.page = 'pad';
  if (b === 1 && !app.sample) app.needSample?.();
  app.changed();
}
app.page = 'pad';
// pointerdown, so the switch happens on touch rather than on release
$('#bank').addEventListener('pointerdown', e => { const b = e.target.closest('button'); if (b) showBank(+b.dataset.bank); });
$('#bank').addEventListener('click', e => { const b = e.target.closest('button'); if (b && +b.dataset.bank !== shown()) showBank(+b.dataset.bank); });
$('#tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { app.page = b.dataset.page; app.changed(false); } });

// ---------- Kit page

for (const el of document.querySelectorAll('[data-kit]')) el.addEventListener('click', async () => {
  const k = +el.dataset.kit;
  if (k === state.kit && await engine.ready[k]) return;
  if (!await engine.ready[k]) { // try again: the first opening may have lost its connection
    if (!await (engine.ready[k] = engine.load(k))) { app.say("Couldn't load that kit", 4000); return; }
  }
  if (k === state.kit) { app.changed(false); return; }
  app.edit(null, () => { state.kit = k; });
  app.say(`Loop ${state.cur + 1}: ${KITS[k].name} kit`);
});
app.listeners.push(() => { for (const el of document.querySelectorAll('[data-kit]')) toggle(el, +el.dataset.kit === state.kit); });

// ---------- Pad page

const cur = () => state.pads[state.bank][state.sel[state.bank]];
const padKey = k => k + state.bank + state.sel[state.bank];
const signed = v => (v > 0 ? '+' : '') + v;
const drawVol = slider($('#vol'), { label: 'Volume', min: 0, max: 150, get: () => cur().vol, set: v => app.edit(padKey('vol'), () => { cur().vol = v; }), text: v => v + '%' });
const drawPitch = slider($('#pitch'), { label: 'Pitch in semitones', min: -24, max: 24, travel: 260, get: () => cur().pitch, set: v => app.edit(padKey('pitch'), () => { cur().pitch = v; }), text: v => signed(v) + ' st' });
$('#rev').addEventListener('click', () => app.edit(null, () => { cur().rev = !cur().rev; }));
$('#hold').addEventListener('click', () => app.edit(null, () => { cur().hold = !cur().hold; }));

app.listeners.push(() => {
  app.reversed.prepare(app);
  const b = state.bank;
  $('#app').dataset.bank = shown();
  for (const x of document.querySelectorAll('#bank button')) x.setAttribute('aria-checked', +x.dataset.bank === shown());
  for (const x of document.querySelectorAll('#tabs button')) {
    x.setAttribute('aria-selected', x.dataset.page === app.page);
    x.hidden = app.loopsOn ? !['loops', 'song', 'file'].includes(x.dataset.page) : ['loops', 'song'].includes(x.dataset.page) || x.dataset.page === (b ? 'kit' : 'sample');
  }
  for (const x of document.querySelectorAll('.page')) x.hidden = x.dataset.page !== app.page;
  padEls.forEach((el, i) => {
    const look = app.loopsOn ? app.loopLook(i) : null;
    el.classList.toggle('next', !!look?.next);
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
  toggle($('#hold'), cur().hold); $('#hold .val').textContent = cur().hold ? 'Hold' : 'One-shot';
});

// ---------- Screen

const flashes = []; // { time, bank, pad } for hits played by the loop
app.flashLater = f => flashes.push(f);
app.clearFlashes = () => { flashes.length = 0; };

function waveView() {
  const { bank } = state, i = state.sel[bank];
  if (bank === 0) { const { buffer, line } = engine.sound(state.kit, i); return { buffer, line, from: 0, to: buffer.duration, id: 'kit' + state.kit + '.' + i }; }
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
    if (f.bank === state.bank && !app.loopsOn) flash(f.pad, ms + 90);
  }
  const down = new Set([...held.values()].filter(h => h.bank === state.bank).map(h => h.i));
  lit.forEach((u, i) => { if (u && ms > u && !down.has(i)) { lit[i] = 0; padEls[i].classList.remove('lit'); } });
  if (app.message && ms > app.messageUntil) { app.message = null; app.dirty = true; }
  if (!app.dirty && !engine.graph.voices.length && !tr?.playing) return;
  app.dirty = false;

  const b = state.bank, i = state.sel[b], p = state.pads[b][i], len = state.bars * 4;
  const beat = tr?.playing ? tr.heard() : null;
  const fv = app.filterView?.(), sv = app.songView?.(), info = sv ?? fv;
  lcd.draw({
    filter: fv, song: sv,
    bank: b, sel: i, bpm: state.bpm,
    title: info ? info.title : b === 0 ? drum(i).name : app.sample ? app.sample.name : 'No sample',
    wave: waveView(), empty: app.emptyText ?? ['No sample loaded', 'Press Load to pick a file'],
    slices: b ? state.pads[1] : null, heads: heads(now),
    zoom: b && app.sample ? state.zoom ? 'All' : 'Zoom' : null,
    events: state.events, quant: state.quant, swing: state.swing, len, beat,
    icon: tr?.recording ? 'rec' : tr?.playing ? 'play' : 'stop',
    status: beat < 0 ? 'In ' + (Math.floor(beat) + 5) : `L${state.cur + 1} ` + `${Math.floor(beat / 4) + 1}.${Math.floor(mod(beat, 4)) + 1}`,
    foot: info ? info.foot : app.foot?.() ?? (app.page === 'kit' ? `Kit for loop ${state.cur + 1}` : null) ?? `Pad ${i + 1} V${p.vol} P${signed(p.pitch)}${p.rev ? ' Rev' : ''}${p.hold ? ' Hold' : ''}${p.ft ? ' ' + 'LHM'[p.ft - 1] + 'P' : ''}`,
    message: app.message,
  });
}

app.lcd = lcd;
await import('./loopui.js');
await import('./chopui.js');
await import('./filterui.js');
await import('./songui.js');
const { restore } = await import('./save.js');
await import('./projectsui.js');

addEventListener('resize', () => { lcd.fit(); app.dirty = true; });
app.changed(false);
lcd.fit();
requestAnimationFrame(frame);
$('#app').inert = true; // nothing can be changed until the last project is in place
try { await restore(); } finally { $('#app').inert = false; }
app.changed(false);
app.ready = true;
window.beatSketch = { app, engine, lcd }; // for the tests
