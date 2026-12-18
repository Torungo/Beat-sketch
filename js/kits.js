// Every drum kit uses the same pad layout, so a pattern carries over when the kit changes.
import { ELECTRIC, noiseSource } from './drums.js';

// Recorded hits. Where they come from is in the CREDITS.md beside them.
const recorded = (folder, list) => list.map(([name, file, choke]) => ({ name, choke, url: new URL(`../sounds/${folder}/${file}.wav`, import.meta.url) }));
const ACOUSTIC = recorded('acoustic', [
  ['Conga', 'conga'], ['Tamb', 'tambourine'], ['Shaker', 'shaker'], ['Crash', 'crash'],
  ['Tom high', 'tom-high'], ['Tom mid', 'tom-mid'], ['Tom low', 'tom-low'], ['Side stick', 'side-stick'],
  ['Clap', 'clap'], ['Snare fat', 'snare-fat'], ['Hat closed', 'hat-closed', 'hat'], ['Hat open', 'hat-open', 'hat'],
  ['Kick', 'kick'], ['Kick dusty', 'kick-dusty'], ['Snare', 'snare'], ['Bass in A', 'bass-a'],
]);
const LATIN = recorded('latin', [
  ['Conga', 'conga'], ['Guiro', 'guiro'], ['Maraca', 'maraca'], ['Cowbell', 'cowbell'],
  ['Bongo high', 'bongo-high'], ['Bongo low', 'bongo-low'], ['Tumba', 'tumba'], ['Clave', 'clave'],
  ['Clap', 'clap'], ['Timbale', 'timbale'], ['Hat closed', 'hat-closed', 'hat'], ['Hat open', 'hat-open', 'hat'],
  ['Kick', 'kick'], ['Kick deep', 'kick-deep'], ['Snare', 'snare'], ['Bass in A', 'bass-a'],
]);

// Kits are shown by icon. The names are only read out by VoiceOver.
export const KITS = [
  { name: 'Electric', sounds: ELECTRIC, icon: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"><path d="M4 7.5h24v17H4z"/><path d="M8 12.5h8"/><circle cx="23" cy="12.5" r="1.9" fill="currentColor" stroke="none"/><path d="M8.5 19.5h.1M13.5 19.5h.1M18.5 19.5h.1M23.5 19.5h.1" stroke-width="3.6"/></svg>' },
  { name: 'Acoustic', sounds: ACOUSTIC, icon: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"><ellipse cx="16" cy="15" rx="11.5" ry="4.2"/><path d="M4.5 15v8.2c0 2.3 5.1 4.2 11.5 4.2s11.5-1.9 11.5-4.2V15M10 19.5v6.8M22 19.5v6.8M14 13.5L4.5 4.5M18 13.5l9.5-9"/></svg>' },
  { name: 'Latin', sounds: LATIN, icon: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"><ellipse cx="10" cy="7" rx="6" ry="2.4"/><path d="M4 7c-.6 7 .6 14 2.6 20h6.8C15.4 21 16.6 14 16 7"/><ellipse cx="23.5" cy="12" rx="5" ry="2.1"/><path d="M18.5 12c-.4 5.5.4 10.5 2.1 15h5.8c1.7-4.5 2.5-9.5 2.1-15M4.3 13.5c3 1.5 8.4 1.5 11.4 0"/></svg>' },
];

// One electric sound as samples
export function renderSound(i, sr) {
  const k = ELECTRIC[i], N = Math.round(k.len * sr), out = new Float32Array(N), f = k.make(sr, noiseSource(7919 * (i + 1)));
  let peak = 0;
  for (let j = 0; j < N; j++) { const v = f(j / sr); out[j] = v; peak = Math.max(peak, Math.abs(v)); }
  const g = k.peak / peak, fade = Math.round(N * 0.12);
  for (let j = 0; j < N; j++) out[j] *= g * (j > N - fade ? (N - j) / fade : 1);
  return out;
}
