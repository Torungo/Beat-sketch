// Settings that belong to this phone or computer, not to a project: colors, vibration, and how new projects start.
import { KITS } from './kits.js';
import { canVibrate, setHaptics } from './haptics.js';
import { $, slider, toggle } from './ui.js';

const KEY = 'beat-sketch-settings', LOOK = 'beat-sketch-look', SKIN = 'beat-sketch-skin';
export const settings = { bpm: 90, kit: 0, body: 'Gray', screen: 'Blue', haptics: true, count: 'bar' }; // count: what Record does first: 'bar', 'off' or 'hit'
try { Object.assign(settings, JSON.parse(localStorage.getItem(KEY) ?? '{}')); } catch {}

// name: body, its lighter top, and whether text on it is light. The default is what style.css has.
const BODIES = {
  Gray: ['#bcc4c6', '#cdd4d5'], Black: ['#2b2f31', '#3a3f42', true], White: ['#d6dcdb', '#e9eceb'], Red: ['#ab2f2a', '#c23e36', true],
  Orange: ['#e8813f', '#f3965a'], Green: ['#2f6b55', '#3b7f66', true], Blue: ['#2f5690', '#3d69a8', true], Pink: ['#e3a0b6', '#eeb6c8'],
};
// name: background, ink, and the same color for slider bars on light and on dark keys
const SCREENS = {
  Blue: ['#1b2aa8', '#eef3ff', '#1b2aa8', '#97a6ff', '#93a0f2', '#4756d0'], Green: ['#a3b545', '#1a260c', '#5d7016', '#b8cc5a'], Amber: ['#1d1306', '#ffb638', '#b96f00', '#ffb638'], Red: ['#210707', '#ff5d52', '#c22a20', '#ff7a70'],
  Mint: ['#06241f', '#74f0c9', '#0b7d61', '#74f0c9'], Purple: ['#3d1c7d', '#f2eaff', '#5b2fb0', '#bda3ff'], Paper: ['#d3d9d2', '#1d2422', '#23292c', '#f1f4f4'], Black: ['#0c0e0f', '#f3f6f6', '#23292c', '#f1f4f4'],
};
// Victor's skin. Its other colors, the drawing and the logo are in style.css under [data-skin]. The pale waveform is his
// color for everything on this screen, but text in it can't be read on the pink, so text is dark.
const TORUNGO = { bg: '#e599b3', ink: '#12313f', mid: '#6d4c60', dim: '#c9718f', wave: ['#fee8f0', '#fee8f0', '#fee8f0'] };
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, k) => '#' + rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * k).toString(16).padStart(2, '0')).join('');

let lcd = null;
export function applyLook(screen = lcd) {
  lcd = screen;
  const skin = settings.body === 'Torungo', pink = settings.screen === 'Torungo';
  const [shell, hi, light] = BODIES[settings.body] ?? BODIES.Gray, [bg, ink, bar, bright, mid, dim] = pink ? [TORUNGO.bg] : SCREENS[settings.screen] ?? SCREENS.Blue, black = settings.body === 'Black';
  const vars = { '--lcd': bg, '--lcd-edge': mix(bg, '#000000', 0.5), '--lcd-gap': `rgba(${rgb(bg)}, ${pink ? .22 : .3})` };
  if (!skin) Object.assign(vars, { '--shell': shell, '--shell-hi': hi, '--bar': black ? bright : bar });
  if (light) Object.assign(vars, { '--tab': '#dfe5e6', '--tab-on': '#ffffff' });
  if (settings.body === 'White') Object.assign(vars, { '--key': '#ffffff', '--key-edge': '#a3adb0', '--paper': '#eef0ef' });
  if (black) Object.assign(vars, { '--paper': '#3a3f42', '--key': '#50575a', '--key-edge': '#1b1e1f', '--key-down': '#454b4e', '--ink': '#f1f4f4', '--ink-2': '#c5cdd0', '--on': '#f1f4f4', '--on-ink': '#17191a', '--on-2': '#4b5559', '--on-edge': '#a3acae', '--danger': '#ffa39b', '--line': '#5b6366' });
  const css = Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';');
  const root = document.documentElement;
  root.style.cssText = css; root.dataset.skin = skin ? 'torungo' : '';
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root).getPropertyValue('--bezel').trim();
  try { localStorage.setItem(LOOK, css); localStorage.setItem(SKIN, root.dataset.skin); } catch {} // index.html puts this back before the first frame
  lcd?.fit(); // the logo takes some of the screen's height
  lcd?.setColors(pink ? TORUNGO : { bg, ink, mid: mid ?? mix(bg, ink, 0.6), dim: dim ?? mix(bg, ink, 0.26) });
}

// ---------- The sheet

if (!['bar', 'off', 'hit'].includes(settings.count)) settings.count = 'bar';
export function settingsSheet(app) {
  const sheet = $('#settings');
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch {} draw(); };
  const row = (id, list, color, key) => {
    for (const name of Object.keys(list)) {
      const b = document.createElement('button');
      b.className = 'swatch'; b.setAttribute('role', 'radio'); b.setAttribute('aria-label', name); b.dataset.v = name;
      for (const [k, v] of Object.entries(color(list[name]))) b.style.setProperty(k, v);
      b.addEventListener('click', () => { settings[key] = name; if (key === 'body' && settings.screen === 'Torungo') settings.screen = 'Blue'; applyLook(); app.dirty = true; save(); });
      $(id).append(b);
    }
  };
  row('#sbody', BODIES, ([a, b]) => ({ '--a': b, '--b': a }), 'body');
  row('#sscreen', SCREENS, ([a, b]) => ({ '--a': a, '--b': a, '--dot': b }), 'screen');
  $('#sskin').addEventListener('click', () => { settings.body = settings.screen = 'Torungo'; applyLook(); app.dirty = true; save(); });
  const drawBpm = slider($('#sbpm'), { label: 'Tempo of new projects', min: 40, max: 200, travel: 400, reset: 90, get: () => settings.bpm, set: v => { settings.bpm = v; save(); }, text: v => v + ' BPM' });
  const kits = [...sheet.querySelectorAll('[data-newkit]')];
  for (const b of kits) { b.innerHTML = KITS[+b.dataset.newkit].icon; b.addEventListener('click', () => { settings.kit = +b.dataset.newkit; save(); }); }
  const vib = $('#svib');
  vib.hidden = !canVibrate;
  vib.addEventListener('click', () => { settings.haptics = !settings.haptics; setHaptics(settings.haptics); save(); });
  const COUNT = { bar: ['After 1 bar', 'off'], off: ['Right away', 'hit'], hit: ['On first hit', 'bar'] };
  $('#scount').addEventListener('click', () => { settings.count = COUNT[settings.count][1]; save(); });
  const tips = open => { $('#smain').hidden = open; $('#stips').hidden = !open; $('#stitle').textContent = open ? 'Tips' : 'Settings'; $('#sdone2').textContent = open ? 'Back' : 'Done'; };
  $('#shelp').addEventListener('click', () => tips(true));
  function draw() {
    drawBpm(); $('#scount .val').textContent = (COUNT[settings.count] ?? COUNT.bar)[0];
    for (const [id, key] of [['#sbody', 'body'], ['#sscreen', 'screen']]) for (const b of $(id).children) b.setAttribute('aria-checked', b.dataset.v === settings[key]);
    toggle($('#sskin'), settings.body === 'Torungo');
    for (const b of kits) toggle(b, +b.dataset.newkit === settings.kit);
    toggle(vib, settings.haptics); vib.querySelector('.val').textContent = settings.haptics ? 'On' : 'Off';
  }
  const close = () => { sheet.hidden = true; $('#app').inert = false; document.activeElement?.blur(); };
  $('#gear').addEventListener('click', () => { draw(); tips(false); sheet.hidden = false; $('#app').inert = true; $('#sdone2').focus({ preventScroll: true }); });
  $('#sdone2').addEventListener('click', () => { if ($('#stips').hidden) close(); else tips(false); });
  sheet.addEventListener('click', e => { if (e.target === sheet) close(); });
  sheet.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
}
