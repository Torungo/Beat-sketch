// The acoustic kit: a dry, close-miked hip-hop drum set with a bit of room, tape and old-sampler grit.
// Drum heads and shells are built from the overtones real ones ring at, so they sound struck rather than swept.
import { TAU, biquad, decay } from './drums.js';

// Overtones [frequency, level, decay in seconds]. The head starts a little sharp and settles, like a struck skin.
function ring(sr, list, sharp = 0, settle = 0.02) {
  const p = list.map(() => 0);
  return t => {
    const bend = (1 + sharp * decay(t, settle)) / sr;
    let s = 0;
    for (let i = 0; i < list.length; i++) { const [f, a, d] = list[i]; p[i] += f * bend; s += a * Math.sin(TAU * p[i]) * decay(t, d); }
    return s;
  };
}
// A round membrane's overtone ratios
const HEAD = [1, 1.594, 2.136, 2.296, 2.653, 2.918, 3.156];
const head = (f, d, bright = 0.5) => HEAD.map((r, i) => [f * r, i ? bright * 0.75 ** (i - 1) : 1, d / r ** 1.1]);

// Bronze: many unrelated overtones, the higher ones dying first.
function bronze(sr, n, count, lo, hi, d) {
  const parts = Array.from({ length: count }, (_, i) => {
    const f = lo * (hi / lo) ** ((i + 0.5 + n() * 0.45) / count);
    // Each overtone is a point going round a shrinking circle, which is far cheaper than a sine per sample
    const p = n() * 3, a = 0.6 + 0.4 * n(), k = Math.exp(-1 / (sr * d * (lo / f) ** 0.45)), w = TAU * f / sr;
    return { x: a * Math.sin(p), y: a * Math.cos(p), c: k * Math.cos(w), s: k * Math.sin(w) };
  }), norm = 1 / Math.sqrt(count);
  return () => { let s = 0; for (const q of parts) { const x = q.x * q.c + q.y * q.s; q.y = q.y * q.c - q.x * q.s; q.x = x; s += x; } return s * norm; };
}

function kick(f, d, knock, air) {
  return (sr, n) => {
    const h = ring(sr, [[f, 1, d], [f * 1.6, 0.35, d * 0.45], [f * 2.3, 0.2, d * 0.3]], 0.75, 0.014);
    const beater = ring(sr, [[knock, 1, 0.011], [knock * 1.9, 0.6, 0.006]]), felt = biquad('lp', 4200, 0.7, sr), shell = biquad('bp', 420, 1, sr);
    return t => { const x = n(); return Math.tanh(1.7 * h(t)) + 0.28 * beater(t) + felt(x) * 0.55 * decay(t, 0.004) + shell(x) * air * decay(t, 0.05); };
  };
}

function snare(f, d, ringing, wires, long) {
  return (sr, n) => {
    const h = ring(sr, [...head(f, d, 0.55), [f * 2.42, ringing, d * 1.9]], 0.12, 0.012);
    const low = biquad('hp', 1300, 0.7, sr), mid = biquad('bp', 4200, 0.5, sr), top = biquad('lp', 11000, 0.7, sr), tip = biquad('bp', 5200, 0.8, sr);
    return t => {
      const x = n(), w = low(x) * 0.7 + mid(x);
      // The wires start a moment after the stick, then rattle on as the head rings.
      return Math.tanh(1.2 * (h(t) * 0.5 + top(w) * wires * Math.min(1, t / 0.0015) * (1.1 * decay(t, long * 0.35) + 0.6 * decay(t, long)))) + tip(x) * 0.9 * decay(t, 0.0015);
    };
  };
}

function tom(f) {
  return (sr, n) => {
    const h = ring(sr, head(f, 0.1 + 11 / f, 0.4), 0.22, 0.03), stick = biquad('bp', 1500, 0.7, sr);
    return t => Math.tanh(1.3 * h(t)) + stick(n()) * 0.8 * decay(t, 0.006);
  };
}

function hat(d, tail) {
  return (sr, n) => {
    const b = bronze(sr, n, 28, 3600, 14500, d), b2 = bronze(sr, n, 18, 5000, 14000, d * 0.35), h = biquad('hp', 6800, 0.6, sr), l = biquad('lp', 14000, 0.6, sr), tick = biquad('bp', 3800, 1, sr);
    return t => { const x = n(); return l(b(t) * 0.75 + b2(t) * 0.6 + h(x) * (0.9 * decay(t, d * 0.5) + (tail * 1.6) * decay(t, d * 1.3))) + tick(x) * 0.5 * decay(t, 0.002); };
  };
}

export const ACOUSTIC = [
  { name: 'Conga', len: 0.7, peak: 0.75, room: 0.3, make: (sr, n) => {
    const h = ring(sr, [[204, 1, 0.125], [325, 0.3, 0.07], [432, 0.28, 0.06], [596, 0.16, 0.035], [1010, 0.1, 0.015]], 0.06, 0.015), palm = biquad('bp', 1500, 0.8, sr);
    return t => h(t) + palm(n()) * 0.9 * decay(t, 0.006);
  } },
  { name: 'Tamb', len: 0.5, peak: 0.42, room: 0.25, make: (sr, n) => {
    const j = [0, 0.011, 0.027].map((at, i) => ({ at, a: [0.6, 1, 0.45][i], b: bronze(sr, n, 14, 4600, 12500, 0.085) })), h = biquad('hp', 6000, 0.7, sr);
    return t => { const x = h(n()); let s = 0; for (const q of j) if (t >= q.at) s += q.a * (q.b(t - q.at) + x * 0.6 * decay(t - q.at, 0.03)); return s; };
  } },
  { name: 'Shaker', len: 0.24, peak: 0.38, room: 0.15, make: (sr, n) => {
    // Grains: short random bursts instead of smooth hiss
    const b = biquad('bp', 6200, 0.9, sr), h = biquad('hp', 3800, 0.7, sr); let grain = 0;
    return t => {
      if (n() > 0.955) grain = 1; else grain *= 0.992;
      const x = n(), swell = t < 0.02 ? 0.15 + 0.85 * (t / 0.02) : decay(t - 0.02, 0.035);
      return h(b(x) * 1.5 + x * 0.3) * (0.3 + grain) * swell;
    };
  } },
  { name: 'Crash', len: 2.4, peak: 0.5, room: 0.2, make: (sr, n) => {
    const a = bronze(sr, n, 44, 620, 13000, 1.0), h = biquad('hp', 3200, 0.6, sr), l = biquad('lp', 11000, 0.6, sr);
    return t => { const x = n(); return l(a(t) * 0.8 * Math.min(1, 0.4 + t / 0.02) + h(x) * (0.9 * decay(t, 0.09) + 0.5 * decay(t, 0.5))); };
  } },
  { name: 'Tom high', len: 0.7, peak: 0.8, room: 0.35, make: tom(158) },
  { name: 'Tom mid', len: 0.8, peak: 0.82, room: 0.35, make: tom(118) },
  { name: 'Tom low', len: 1, peak: 0.85, room: 0.35, make: tom(80) },
  { name: 'Side stick', len: 0.3, peak: 0.65, room: 0.4, make: (sr, n) => {
    const w = ring(sr, [[395, 0.5, 0.022], [835, 0.8, 0.017], [1720, 1, 0.012], [2580, 0.6, 0.008], [3900, 0.35, 0.005]]), s = biquad('hp', 2500, 0.7, sr);
    return t => Math.tanh(1.6 * w(t)) + s(n()) * 0.25 * (decay(t, 0.002) + 0.25 * decay(t, 0.03));
  } },
  { name: 'Hand clap', len: 0.55, peak: 0.7, room: 0.6, make: (sr, n) => {
    // A few people, each a little late and with hands of a different size
    const hands = [[0, 1150, 0.9], [0.006, 1650, 0.7], [0.013, 900, 1], [0.019, 2100, 0.6], [0.026, 1350, 0.85]].map(([at, f, a]) => ({ at, a, b: biquad('bp', f, 1.5, sr) })), h = biquad('hp', 450, 0.7, sr);
    return t => { const x = n(); let s = 0; for (const q of hands) { const y = q.b(x); if (t >= q.at) s += q.a * y * (decay(t - q.at, 0.005) + 0.16 * decay(t - q.at, 0.035)); } return h(s); };
  } },
  { name: 'Snare tight', len: 0.4, peak: 0.8, room: 0.22, grit: 0.6, make: snare(246, 0.06, 0.3, 0.75, 0.085) },
  { name: 'Hat closed', len: 0.2, peak: 0.36, room: 0.15, choke: 'hat', make: hat(0.032, 0) },
  { name: 'Hat open', len: 0.9, peak: 0.38, room: 0.15, choke: 'hat', make: hat(0.24, 0.18) },
  { name: 'Kick boom', len: 0.7, peak: 0.95, room: 0.3, grit: 0.35, make: kick(54, 0.17, 1150, 0.25) },
  { name: 'Kick dusty', len: 0.4, peak: 0.95, room: 0.18, grit: 0.7, make: kick(69, 0.085, 1700, 0.4) },
  { name: 'Snare crack', len: 0.6, peak: 0.85, room: 0.42, grit: 0.45, make: snare(188, 0.085, 0.16, 0.85, 0.15) },
  // A plucked string at 55 Hz, the same note as the 808, so a bass line stays in key when the kit changes.
  { name: 'Bass in A', len: 2.2, peak: 0.9, room: 0.06, make: (sr, n) => {
    const P = sr / 55 - 0.5, L = Math.floor(P), frac = P - L, d = new Float32Array(L + 2), lp = biquad('lp', 1500, 0.7, sr), wood = biquad('lp', 75, 1.1, sr), thump = biquad('lp', 900, 0.7, sr);
    for (let i = 0; i < d.length; i++) d[i] = lp(n());
    const at = Math.round(L * 0.2), dry = d.slice(); // plucked a fifth of the way along the string
    let mean = 0;
    for (let i = 0; i < d.length; i++) { d[i] = dry[i] - 0.9 * dry[(i + at) % d.length]; mean += d[i] / d.length; }
    for (let i = 0; i < d.length; i++) d[i] -= mean;
    const M = d.length; let w = 0, last = 0;
    return t => {
      const a = d[(w + M - L) % M], b = d[(w + M - L - 1) % M], x = a + (b - a) * frac, y = 0.966 * 0.5 * (x + last);
      last = x; d[w] = y; w = (w + 1) % M;
      return Math.tanh(1.7 * (x * 0.8 + 2.4 * wood(x))) * Math.min(1, t / 0.003) + thump(n()) * 0.35 * decay(t, 0.012);
    };
  } },
];

// The room, tape and sampler every sound goes through. The direct sound is never delayed.
export function finish(x, sr, { room = 0, grit = 0 }, n) {
  const N = x.length, out = new Float32Array(N);
  let top = 1e-6;
  for (const v of x) top = Math.max(top, Math.abs(v));
  // Early reflections off nearby walls, then a short diffuse tail
  const early = [[0.0043, 0.5], [0.0079, -0.38], [0.0117, 0.33], [0.0171, -0.25], [0.0233, 0.2]].map(([s, g]) => [Math.round(s * sr), g]);
  const lines = [0.0297, 0.0371, 0.0411, 0.0437].map(s => new Float32Array(Math.round(s * sr))), damp = [0, 0, 0, 0];
  const dull = biquad('lp', 5200, 0.7, sr), thin = biquad('hp', 160, 0.7, sr), tape = biquad('lp', 15000, 0.6, sr);
  let held = 0, phase = 1;
  for (let i = 0; i < N; i++) {
    let wet = 0;
    for (const [d, g] of early) if (i >= d) wet += g * x[i - d];
    const y = lines.map((l, k) => damp[k] += 0.45 * (l[i % l.length] - damp[k])), half = (y[0] + y[1] + y[2] + y[3]) / 2;
    lines.forEach((l, k) => { l[i % l.length] = wet * 0.5 + 0.62 * (half - y[k]); });
    let s = (x[i] + room * thin(dull(wet * 0.8 + y[0] - y[1] + y[2] - y[3]))) / top;
    s = Math.tanh(s * 1.25);
    // An old 12-bit sampler at 26 kHz, mixed in
    phase += 26040 / sr;
    if (phase >= 1) { phase -= 1; held = Math.round(s * 2047) / 2047; }
    out[i] = tape(s + grit * 0.6 * (held - s));
  }
  return out;
}
