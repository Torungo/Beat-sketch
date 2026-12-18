// Runs on the audio thread. Effects that need to grab and rearrange the sound itself: stutter, tape stop, reverse,
// half speed, crush and so on, plus the lo-fi colours. With nothing switched on it passes sound through untouched.
// Signals arrive at a fifth of full scale (see makeGraph), hence S.
const S = 5, SIZE = 1 << 19, MASK = SIZE - 1, TAU = Math.PI * 2;

class Svf { // two-pole filter that can be swept smoothly
  constructor() { this.a = this.b = 0; }
  run(x, g, k) { const h = 1 / (1 + g * (g + k)), v1 = h * (this.a + g * (x - this.b)), v2 = this.b + g * v1; this.a = 2 * v1 - this.a; this.b = 2 * v2 - this.b; this.low = v2; this.high = x - k * v1 - v2; return this; }
}
const pre = f => Math.tan(Math.PI * Math.min(0.45, f / sampleRate));

registerProcessor('beat-fx', class extends AudioWorkletProcessor {
  constructor({ processorOptions: o = {} }) {
    super();
    this.events = o.events ?? []; this.lofi = o.lofi ?? { type: 0, amount: 0, wobble: 0 };
    this.ring = [new Float32Array(SIZE), new Float32Array(SIZE)];
    this.late = [new Float32Array(8192), new Float32Array(8192)];
    this.time = null; this.tw = 0; // the running time effect and how far it is faded in
    this.w = { crush: 0, low: 0, high: 0, radio: 0, gate: 0, drop: 0 };
    this.f = { low: [new Svf(), new Svf()], high: [new Svf(), new Svf()], r1: [new Svf(), new Svf()], r2: [new Svf(), new Svf()], l1: [new Svf(), new Svf()], l2: [new Svf(), new Svf()] };
    this.held = [0, 0]; this.phase = 1; this.lheld = [0, 0]; this.lphase = 1; this.lw = 0; this.seed = 9; this.heard = 0; this.pop = 0;
    this.port.onmessage = ({ data: m }) => {
      if (m.on) this.events.push(m.on);
      if (m.off) { const e = this.events.find(e => e.id === m.off); if (e) e.t1 = Math.min(e.t1, m.t); }
      if (m.lofi) this.lofi = m.lofi;
      if (m.clear) this.events = [];
    };
  }
  rnd() { this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0; return this.seed / 4294967296; }
  at(c, p) { // the past, at a fractional frame
    const i = Math.floor(p), x = p - i, r = this.ring[c];
    return r[i & MASK] * (1 - x) + r[(i + 1) & MASK] * x;
  }
  // Where a time effect reads from at frame f, and how loud
  read(e, f) {
    const { n, a, t0 } = e, edge = (k, n) => Math.min(1, k / 64, (n - k) / 64);
    if (e.k === 'stutter') { const i = f - a, k = i % n; return [a + k, i < n ? 1 : edge(k, n)]; }
    if (e.k === 'stop') { const i = f - t0; return i < n ? [t0 + i - i * i / (2 * n), Math.min(1, 4 * (1 - i / n))] : [f, 0]; }
    if (e.k === 'reverse') { const k = (f - t0) % n; return [f - 2 * k - 1, edge(k, n)]; }
    if (e.k === 'half') { const k = (f - t0) % n; return [f - k / 2, f - t0 < n ? Math.min(1, (n - k) / 64) : edge(k, n)]; }
    return [f - 0.0045 * sampleRate * (1 - Math.cos(TAU * (f - t0) / n)) - 1, 1]; // wobble
  }
  process([input], [out]) {
    const N = out[0].length, t = currentFrame, inL = input[0], inR = input[1] ?? input[0], [rl, rr] = this.ring, w = this.w, { lofi } = this;
    for (let i = 0; i < N; i++) { const p = (t + i) & MASK; rl[p] = inL ? inL[i] : 0; rr[p] = inR ? inR[i] : 0; }
    if (this.events.length) this.events = this.events.filter(e => e.t1 > t);
    const evs = this.events.filter(e => e.t0 < t + N);
    if (!evs.length && !this.tw && !lofi.type && !this.lw && !w.crush && !w.low && !w.high && !w.radio && !w.gate && !w.drop) {
      for (let c = 0; c < out.length; c++) out[c].set((c ? inR : inL) ?? new Float32Array(N));
      return true;
    }
    const A = lofi.amount / 100, W = (lofi.wobble / 100) ** 1.5, on = {};
    let gl = 0, gh = 0;
    // Lo-fi settings for this block
    const L = this.lofiType = lofi.type || this.lofiType || 1;
    const lrate = L === 1 ? 26000 * (4500 / 26000) ** A : sampleRate, steps = L === 1 ? 2 ** (11 - 5.5 * A) : 0;
    const ltop = pre(L === 1 ? Math.min(16000, lrate * 0.48) : L === 2 ? 15000 * (4200 / 15000) ** A : 13000 * (3600 / 13000) ** A), lbot = pre(L === 3 ? 28 + 70 * A : 22);
    const drive = L === 2 ? 1 + 2.6 * A : L === 3 ? 1 + 0.6 * A : 1;
    for (let i = 0; i < N; i++) {
      const f = t + i, p = f & MASK;
      for (const k in w) on[k] = null;
      let tf = null;
      for (const e of evs) if (f >= e.t0 && f < e.t1) { if (e.k in w) on[e.k] = e; else tf = e; }
      let x = rl[p], y = rr[p];
      // Time effects: the last one pressed wins
      if (tf && tf !== this.time) { this.time = tf; }
      if (tf) this.tw = Math.min(1, this.tw + 1 / 64); else if (this.tw) this.tw = Math.max(0, this.tw - 1 / 64);
      if (this.tw) { const [q, g] = this.read(this.time, f), m = this.tw; x += (this.at(0, q) * g - x) * m; y += (this.at(1, q) * g - y) * m; }
      for (const k in w) if (on[k]) w[k] = Math.min(1, w[k] + 1 / 96); else if (w[k]) w[k] = Math.max(0, w[k] - 1 / 96);
      if (w.crush) {
        this.phase += 5200 / sampleRate;
        if (this.phase >= 1) { this.phase -= 1; this.held = [Math.round(x * S * 14) / 14 / S, Math.round(y * S * 14) / 14 / S]; }
        x += (this.held[0] - x) * w.crush; y += (this.held[1] - y) * w.crush;
      }
      if (w.low) {
        if (on.low) this.le = on.low;
        if (!(i & 15) || !gl) gl = pre(14000 * (260 / 14000) ** Math.min(1, (f - this.le.t0) / this.le.n));
        x += (this.f.low[0].run(x, gl, 0.55).low - x) * w.low; y += (this.f.low[1].run(y, gl, 0.55).low - y) * w.low;
      }
      if (w.high) {
        if (on.high) this.he = on.high;
        if (!(i & 15) || !gh) gh = pre(50 * (2600 / 50) ** Math.min(1, (f - this.he.t0) / this.he.n));
        x += (this.f.high[0].run(x, gh, 0.6).high - x) * w.high; y += (this.f.high[1].run(y, gh, 0.6).high - y) * w.high;
      }
      if (w.radio) {
        const a = pre(520), b = pre(2700), r = (v, c) => Math.tanh(this.f.r2[c].run(this.f.r1[c].run(v, a, 1.1).high, b, 0.9).low * S * 2.6) / S * 1.35;
        x += (r(x, 0) - x) * w.radio; y += (r(y, 1) - y) * w.radio;
      }
      if (w.gate) {
        if (on.gate) this.ge = on.gate;
        const k = ((f - this.ge.a) % this.ge.n) / this.ge.n, g = k < 0.5 ? Math.min(1, k * 40) : Math.max(0, 1 - (k - 0.5) * 40);
        x *= 1 - w.gate * (1 - g); y *= 1 - w.gate * (1 - g);
      }
      if (w.drop) { x *= 1 - w.drop; y *= 1 - w.drop; }

      // Lo-fi: sampler, tape or vinyl
      if (lofi.type) this.lw = Math.min(1, this.lw + 1 / 512); else if (this.lw) this.lw = Math.max(0, this.lw - 1 / 512);
      const lp = f & 8191; this.late[0][lp] = x; this.late[1][lp] = y;
      if (this.lw) {
        if (Math.abs(x) + Math.abs(y) > 0.0006) this.heard = 1; else this.heard *= 0.99997; // noise fades out when the music stops
        const s = f / sampleRate, d = W * sampleRate * (0.0042 * (1 - Math.cos(TAU * 0.55 * s)) + 0.00022 * (1 - Math.cos(TAU * 6.3 * s)));
        const q = f - d, qi = Math.floor(q), qx = q - qi;
        let u = this.late[0][qi & 8191], v = this.late[1][qi & 8191];
        if (d > 0.001) { u += (this.late[0][(qi + 1) & 8191] - u) * qx; v += (this.late[1][(qi + 1) & 8191] - v) * qx; }
        if (L === 1) {
          this.lphase += lrate / sampleRate;
          if (this.lphase >= 1) { this.lphase -= 1; this.lheld = [Math.round(u * S * steps) / steps / S, Math.round(v * S * steps) / steps / S]; }
          [u, v] = this.lheld;
        } else { u = Math.tanh(u * S * drive) / S / drive ** 0.45; v = Math.tanh(v * S * drive) / S / drive ** 0.45; }
        if (L > 1) {
          const h = (this.rnd() - 0.5) * 0.0016 * (0.3 + A) * this.heard; u += h; v += h * 0.6 + (this.rnd() - 0.5) * 0.0007 * A * this.heard;
        }
        if (L === 3) { // dust
          if (this.rnd() < (3 + 22 * A) / sampleRate) this.pop = (this.rnd() < 0.5 ? -1 : 1) * (0.012 + 0.075 * this.rnd() ** 4) * (0.4 + A);
          u += this.pop * this.heard; v += this.pop * 0.8 * this.heard; this.pop *= 0.72;
        }
        u = this.f.l2[0].run(this.f.l1[0].run(u, ltop, 1.3).low, lbot, 1.4).high; v = this.f.l2[1].run(this.f.l1[1].run(v, ltop, 1.3).low, lbot, 1.4).high;
        x += (u - x) * this.lw; y += (v - y) * this.lw;
      }
      out[0][i] = x; if (out[1]) out[1][i] = y;
    }
    return true;
  }
});
