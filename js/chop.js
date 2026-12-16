// Finding where to cut a sample.

function fftMagnitudes(re, im, n) {
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, a = -2 * Math.PI / size, cr = Math.cos(a), ci = Math.sin(a);
    for (let s = 0; s < n; s += size) {
      let wr = 1, wi = 0;
      for (let k = s; k < s + half; k++) {
        const l = k + half, xr = re[l] * wr - im[l] * wi, xi = re[l] * wi + im[l] * wr;
        re[l] = re[k] - xr; im[l] = im[k] - xi; re[k] += xr; im[k] += xi;
        const t = wr * cr - wi * ci; wi = wr * ci + wi * cr; wr = t;
      }
    }
  }
}

const breathe = () => new Promise(r => setTimeout(r));

// Returns up to `max` hit times in seconds, earliest first. Works in short bursts so playback keeps running.
export async function findHits(buffer, max = 16) {
  const sr = buffer.sampleRate, N = 1024, hop = buffer.duration > 90 ? 1024 : 512, frames = Math.floor(buffer.length / hop);
  const L = buffer.getChannelData(0), R = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : L;
  const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
  const re = new Float32Array(N), im = new Float32Array(N);
  // Bands a third of an octave wide, so a kick counts as much as a hi-hat and hiss averages out.
  const edges = [1];
  for (let hz = 90; hz < Math.min(16000, sr / 2); hz *= 1.26) { const k = Math.round(hz * N / sr); if (k > edges.at(-1)) edges.push(k); }
  const bands = edges.length - 1;
  let prev = new Float32Array(bands), cur = new Float32Array(bands), loud = 1e-4;
  for (let i = 0; i < L.length; i += 7) loud = Math.max(loud, Math.abs(L[i] + R[i]) / 2);
  const gain = 400 / (loud * N), flux = new Float32Array(frames);
  let t0 = performance.now();
  for (let f = 0; f < frames; f++) {
    const at = f * hop - N / 2;
    for (let i = 0; i < N; i++) { const j = at + i; re[i] = j >= 0 && j < L.length ? (L[j] + R[j]) * 0.5 * win[i] : 0; }
    im.fill(0);
    fftMagnitudes(re, im, N);
    let sum = 0;
    for (let b = 0; b < bands; b++) {
      let m = 0;
      for (let k = edges[b]; k < edges[b + 1]; k++) m += re[k] * re[k] + im[k] * im[k];
      cur[b] = Math.log1p(Math.sqrt(m) * gain);
      if (cur[b] > prev[b]) sum += cur[b] - prev[b];
    }
    flux[f] = sum; [prev, cur] = [cur, prev];
    if (performance.now() - t0 > 10) { await breathe(); t0 = performance.now(); }
  }

  // A hit is a local peak well above its surroundings.
  let top = 0;
  for (const v of flux) top = Math.max(top, v);
  if (top < 1) return [];
  const around = Math.round(0.12 * sr / hop), near = Math.max(1, Math.round(0.03 * sr / hop)), hits = [];
  for (let f = 0; f < frames; f++) {
    let peak = true, sum = 0, n = 0;
    for (let g = Math.max(0, f - around); g <= Math.min(frames - 1, f + around); g++) {
      sum += flux[g]; n++;
      if (Math.abs(g - f) <= near && (flux[g] > flux[f] || flux[g] === flux[f] && g < f)) { peak = false; break; }
    }
    if (peak && flux[f] > sum / n * 1.5 + top * 0.06) hits.push({ f, v: flux[f] });
  }

  // Keep the strongest, at least 60 ms apart, then find the exact start of each.
  hits.sort((a, b) => b.v - a.v);
  const kept = [];
  for (const h of hits) {
    if (kept.length === max) break;
    if (kept.every(k => Math.abs(k.f - h.f) * hop / sr >= 0.06)) kept.push(h);
  }
  return kept.map(h => exactStart(L, R, h.f * hop, hop, sr)).sort((a, b) => a - b);
}

function exactStart(L, R, center, hop, sr) {
  const B = 48, from = Math.max(0, center - hop * 2 - 240), to = Math.min(L.length, center + hop * 2), n = Math.floor((to - from) / B);
  const env = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let j = from + i * B; j < from + (i + 1) * B; j++) m = Math.max(m, Math.abs(L[j] + R[j]));
    env[i] = m;
  }
  // Steepest rise against the 5 ms before it
  let best = 0, rise = -1, floor = 0;
  for (let i = from === 0 ? 0 : 5; i < n; i++) {
    let before = 0;
    for (let k = Math.max(0, i - 5); k < i; k++) before = Math.max(before, env[k]);
    if (env[i] - before > rise) { rise = env[i] - before; best = i; floor = before; }
  }
  while (best > 0 && env[best - 1] > floor + rise * 0.2) best--;
  return Math.max(0, from + best * B - Math.round(0.001 * sr)) / sr;
}
