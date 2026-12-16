// 16 drum sounds, calculated sample by sample. No audio files.
// Pad order is reading order: pad 1 is top left, pad 16 is bottom right.

const TAU = Math.PI * 2;

// Seeded noise, so the kit is identical on every launch.
function noiseSource(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0;
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 2147483648 - 1;
  };
}

function biquad(type, freq, q, sr) {
  const w = TAU * Math.min(freq, sr * 0.45) / sr, c = Math.cos(w), a = Math.sin(w) / (2 * q), n = 1 + a;
  let b0, b1, b2;
  if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; }
  else if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; }
  else { b0 = a; b1 = 0; b2 = -a; }
  b0 /= n; b1 /= n; b2 /= n;
  const a1 = -2 * c / n, a2 = (1 - a) / n;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return x => {
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

const decay = (t, d) => Math.exp(-t / d);

// Sine whose pitch falls from hi to lo.
function sweep(sr, lo, hi, fall) {
  let ph = 0;
  return t => { ph += TAU * (lo + (hi - lo) * decay(t, fall)) / sr; return Math.sin(ph); };
}

// Six detuned squares: the classic analog cymbal source.
function metal(sr, mul) {
  const f = [205.3, 304.4, 369.6, 522.7, 540, 800].map(x => x * mul / sr), p = f.map((_, i) => i * 0.13);
  return () => {
    let s = 0;
    for (let i = 0; i < 6; i++) { p[i] = (p[i] + f[i]) % 1; s += p[i] < 0.5 ? 1 : -1; }
    return s / 6;
  };
}

function tom(lo) {
  return (sr, n) => {
    const o = sweep(sr, lo, lo * 1.9, 0.045), lp = biquad('lp', 2200, 0.7, sr);
    return t => Math.tanh(1.5 * o(t) * decay(t, 0.2 + 12 / lo)) + lp(n()) * 0.25 * decay(t, 0.02);
  };
}

function hat(d, body) {
  return (sr, n) => {
    const m = metal(sr, 2.1), h1 = biquad('hp', 7200, 0.8, sr), h2 = biquad('hp', 6500, 0.7, sr);
    return t => h2(h1(m() * 1.1 + n() * 0.45)) * (decay(t, d) + body * decay(t, d * 0.25));
  };
}

export const KIT = [
  { name: 'Conga', len: 0.5, peak: 0.75, make: (sr, n) => {
    const o = sweep(sr, 268, 330, 0.02), o2 = sweep(sr, 431, 500, 0.02), bp = biquad('bp', 1900, 1.2, sr);
    return t => o(t) * decay(t, 0.13) + 0.25 * o2(t) * decay(t, 0.05) + bp(n()) * 0.8 * decay(t, 0.008);
  } },
  { name: 'Cowbell', len: 0.55, peak: 0.5, make: sr => {
    let a = 0, b = 0.3; const bp = biquad('bp', 1150, 0.8, sr);
    return t => {
      a = (a + 540 / sr) % 1; b = (b + 800 / sr) % 1;
      return bp((a < 0.5 ? 1 : -1) + (b < 0.5 ? 1 : -1)) * (0.6 * decay(t, 0.02) + 0.4 * decay(t, 0.16));
    };
  } },
  { name: 'Shaker', len: 0.22, peak: 0.42, make: (sr, n) => {
    const h = biquad('hp', 5200, 0.8, sr), b = biquad('bp', 7800, 0.9, sr);
    return t => { const x = h(n()); return (x + b(x)) * Math.min(1, t / 0.018) * decay(Math.max(0, t - 0.018), 0.04); };
  } },
  { name: 'Crash', len: 2.2, peak: 0.5, make: (sr, n) => {
    const m = metal(sr, 2.7), h = biquad('hp', 3600, 0.7, sr), b = biquad('bp', 5200, 0.6, sr);
    return t => { const x = m() * 0.7 + n() * 0.8; return h(x) * decay(t, 0.5) + b(x) * 0.7 * decay(t, 0.12); };
  } },
  { name: 'Tom high', len: 0.6, peak: 0.8, make: tom(172) },
  { name: 'Tom mid', len: 0.7, peak: 0.82, make: tom(124) },
  { name: 'Tom low', len: 0.9, peak: 0.85, make: tom(84) },
  { name: 'Rim', len: 0.12, peak: 0.7, make: (sr, n) => {
    const a = sweep(sr, 1680, 1900, 0.004), b = sweep(sr, 480, 560, 0.004), h = biquad('hp', 320, 0.7, sr);
    return t => h(Math.tanh(2.2 * (a(t) * decay(t, 0.008) + b(t) * decay(t, 0.014))) + n() * 0.2 * decay(t, 0.002));
  } },
  { name: 'Clap', len: 0.5, peak: 0.72, make: (sr, n) => {
    const b = biquad('bp', 1250, 1.1, sr), h = biquad('hp', 600, 0.7, sr);
    return t => {
      let e = 0;
      for (const s of [0, 0.0105, 0.0215]) if (t >= s) e = Math.max(e, decay(t - s, 0.0045));
      if (t >= 0.031) e = Math.max(e, 0.85 * decay(t - 0.031, 0.1));
      return h(b(n())) * e;
    };
  } },
  { name: 'Snare dust', len: 0.35, peak: 0.8, make: (sr, n) => {
    // Held at about 24 kHz and 8 bits, for grit.
    const o = sweep(sr, 232, 420, 0.012), b = biquad('bp', 2700, 0.6, sr);
    let held = 0, phase = 1;
    return t => {
      const x = 0.75 * o(t) * decay(t, 0.055) + b(n()) * 1.5 * decay(t, 0.075);
      phase += 24000 / sr;
      if (phase >= 1) { phase -= 1; held = Math.round(Math.tanh(x * 1.5) * 127) / 127; }
      return held;
    };
  } },
  { name: 'Hat closed', len: 0.16, peak: 0.42, choke: 'hat', make: hat(0.028, 0.6) },
  { name: 'Hat open', len: 0.9, peak: 0.42, choke: 'hat', make: hat(0.24, 0.5) },
  { name: 'Kick deep', len: 0.8, peak: 0.95, make: (sr, n) => {
    const o = sweep(sr, 47, 175, 0.032), lp = biquad('lp', 3800, 0.7, sr);
    return t => Math.tanh(1.9 * o(t) * decay(t, 0.25)) + lp(n()) * 0.3 * decay(t, 0.003);
  } },
  { name: 'Kick punch', len: 0.4, peak: 0.95, make: (sr, n) => {
    const o = sweep(sr, 58, 330, 0.016), lp = biquad('lp', 6000, 0.7, sr);
    return t => Math.tanh(2.8 * o(t) * decay(t, 0.12)) + lp(n()) * 0.45 * decay(t, 0.004);
  } },
  { name: 'Snare', len: 0.5, peak: 0.85, make: (sr, n) => {
    const a = sweep(sr, 184, 300, 0.012), b = sweep(sr, 331, 430, 0.01), h = biquad('hp', 1500, 0.7, sr);
    return t => Math.tanh(1.1 * a(t) * decay(t, 0.09) + 0.5 * b(t) * decay(t, 0.05) + h(n()) * 0.85 * decay(t, 0.12));
  } },
  // Tuned to A (55 Hz). The drive adds overtones that a phone speaker can play.
  { name: '808 in A', len: 2.2, peak: 0.92, make: sr => {
    const o = sweep(sr, 55, 190, 0.014);
    return t => Math.tanh(2.6 * o(t) * decay(t, 0.62)) * Math.min(1, t / 0.0008);
  } },
];

export function renderSound(i, sr) {
  const k = KIT[i], N = Math.round(k.len * sr), out = new Float32Array(N), f = k.make(sr, noiseSource(7919 * (i + 1)));
  let peak = 0;
  for (let j = 0; j < N; j++) { const v = f(j / sr); out[j] = v; peak = Math.max(peak, Math.abs(v)); }
  const g = k.peak / peak, fade = Math.round(N * 0.12);
  for (let j = 0; j < N; j++) out[j] *= g * (j > N - fade ? (N - j) / fade : 1);
  return out;
}

export function renderClick(sr, accent) {
  const N = Math.round(0.04 * sr), out = new Float32Array(N), f = accent ? 1760 : 1174;
  for (let j = 0; j < N; j++) out[j] = Math.sin(TAU * f * j / sr) * decay(j / sr, 0.007) * (accent ? 0.55 : 0.38);
  return out;
}
