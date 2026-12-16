// Both drum kits use the same pad layout, so a pattern carries over when the kit changes.
import { ELECTRIC, noiseSource } from './drums.js';

// Recorded hits. Where they come from is in sounds/acoustic/CREDITS.md.
const ACOUSTIC = [
  ['Conga', 'conga'], ['Tamb', 'tambourine'], ['Shaker', 'shaker'], ['Crash', 'crash'],
  ['Tom high', 'tom-high'], ['Tom mid', 'tom-mid'], ['Tom low', 'tom-low'], ['Side stick', 'side-stick'],
  ['Clap', 'clap'], ['Snare fat', 'snare-fat'], ['Hat closed', 'hat-closed', 'hat'], ['Hat open', 'hat-open', 'hat'],
  ['Kick', 'kick'], ['Kick dusty', 'kick-dusty'], ['Snare', 'snare'], ['Bass in A', 'bass-a'],
].map(([name, file, choke]) => ({ name, choke, url: new URL(`../sounds/acoustic/${file}.wav`, import.meta.url) }));

export const KITS = [{ name: 'Electric', sounds: ELECTRIC }, { name: 'Acoustic', sounds: ACOUSTIC }];

// One electric sound as samples
export function renderSound(i, sr) {
  const k = ELECTRIC[i], N = Math.round(k.len * sr), out = new Float32Array(N), f = k.make(sr, noiseSource(7919 * (i + 1)));
  let peak = 0;
  for (let j = 0; j < N; j++) { const v = f(j / sr); out[j] = v; peak = Math.max(peak, Math.abs(v)); }
  const g = k.peak / peak, fade = Math.round(N * 0.12);
  for (let j = 0; j < N; j++) out[j] *= g * (j > N - fade ? (N - j) / fade : 1);
  return out;
}
