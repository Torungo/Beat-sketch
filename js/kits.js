// Both drum kits use the same pad layout, so a pattern carries over when the kit changes.
import { ELECTRIC, noiseSource } from './drums.js';
import { ACOUSTIC, finish } from './acoustic.js';

export const KITS = [{ name: 'Electric', sounds: ELECTRIC }, { name: 'Acoustic', sounds: ACOUSTIC }];

export function renderSound(kit, i, sr) {
  const k = KITS[kit].sounds[i], N = Math.round(k.len * sr), n = noiseSource(7919 * (i + 1) + kit * 104729), f = k.make(sr, n);
  let out = new Float32Array(N), peak = 0;
  for (let j = 0; j < N; j++) out[j] = f(j / sr);
  if (kit) out = finish(out, sr, k, n);
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const g = k.peak / peak, fade = Math.round(N * 0.12);
  for (let j = 0; j < N; j++) out[j] *= g * (j > N - fade ? (N - j) / fade : 1);
  return out;
}
