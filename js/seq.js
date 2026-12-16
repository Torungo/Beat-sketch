// Loop timing. Positions are in beats (4 beats to a bar) and are stored exactly as played;
// quantize and swing are applied on the way out, so both can be changed or turned off later.

export const GRIDS = [
  { name: 'Off', g: 0 },
  { name: '1/8', g: 1 / 2, swing: 1 },
  { name: '1/8T', g: 1 / 3 },
  { name: '1/16', g: 1 / 4, swing: 1 / 2 },
  { name: '1/16T', g: 1 / 6 },
  { name: '1/32', g: 1 / 8, swing: 1 / 2 },
];

function swung(q, unit, s) {
  const base = Math.floor(q / unit + 1e-6) * unit, u = (q - base) / unit;
  return base + unit * (u < 0.5 - 1e-6 ? u * 2 * s : s + (u - 0.5) * 2 * (1 - s));
}

// Where a hit played at beat t sounds. May return the loop length itself: that is beat 0 of the next pass.
export function place(t, gridIndex, swing) {
  const { g, swing: unit } = GRIDS[gridIndex];
  if (!g) return t;
  const k = Math.round(t / g);
  let best = 0, dist = Infinity;
  for (let i = Math.max(0, k - 1); i <= k + 1; i++) {
    const p = unit ? swung(i * g, unit, swing / 100) : i * g;
    if (Math.abs(p - t) < dist - 1e-9) { dist = Math.abs(p - t); best = p; }
  }
  return best;
}

export const mod = (a, n) => ((a % n) + n) % n;

const LOOKAHEAD = 0.12; // seconds scheduled ahead of the playhead

export class Transport {
  // io: { now(), latency(), state, hit(event, time, seconds), click(time, accent), beforePass(), onChange() }
  constructor(io) {
    this.io = io;
    this.playing = false; this.recording = false;
    this.bpm = 90; this.anchorT = 0; this.anchorB = 0; this.sched = 0; this.origin = 0;
    this.recFrom = 0; this.pass = -1; this.cleared = new Set();
  }
  get len() { return this.io.state.bars * 4; }
  beatAt(t) { return this.anchorB + (t - this.anchorT) * this.bpm / 60; }
  timeAt(b) { return this.anchorT + (b - this.anchorB) * 60 / this.bpm; }
  // Position in the loop as it is being heard, or negative during the count-in.
  heard() {
    const b = this.beatAt(this.io.now() - this.io.latency());
    return b < 0 ? b : mod(b - this.origin, this.len);
  }

  start(record) {
    if (this.playing) return;
    this.bpm = this.io.state.bpm;
    const from = record ? -4 : 0;
    this.anchorT = this.io.now() + 0.05; this.anchorB = from;
    this.sched = from; this.origin = 0; this.playing = true;
    for (const e of this.io.state.events) { e.skip = -1; e.live = false; }
    if (record) this.arm(0);
    this.tick(); this.io.onChange();
  }
  arm(fromBeat) { this.recording = true; this.recFrom = fromBeat; this.pass = -1; this.cleared.clear(); }
  toggleRecord() {
    if (!this.playing) this.start(true);
    else if (this.recording) { this.recording = false; this.io.onChange(); }
    else { this.arm(this.beatAt(this.io.now() - this.io.latency())); this.io.onChange(); }
  }
  stop() { this.playing = this.recording = false; this.io.onChange(); }

  setBpm(bpm) {
    if (this.playing) { const t = this.io.now(); this.anchorB = this.beatAt(t); this.anchorT = t; }
    this.bpm = bpm;
  }
  // Call after changing state.bars: keeps the playhead at the same place in the bar.
  barsChanged(oldLen) {
    if (!this.playing) return;
    const b = this.sched;
    if (b > this.origin) this.origin = b - mod(mod(b - this.origin, oldLen), this.len);
  }

  tick() {
    if (!this.playing) return;
    const now = this.io.now(), st = this.io.state;
    if (this.recording && !st.overdub && this.beatAt(now - this.io.latency()) >= this.recFrom + this.len) {
      this.recording = false; this.io.onChange();
    }
    const from = this.sched, to = this.beatAt(now + LOOKAHEAD);
    if (to <= from) return;
    this.sched = to;
    const due = [];
    for (const e of st.events) {
      if (e.live || e.t >= this.len) continue;
      const pos = mod(place(e.t, st.quant[e.b], st.swing), this.len);
      for (let k = Math.max(0, Math.ceil((from - this.origin - pos) / this.len - 1e-9)); ; k++) {
        const b = this.origin + pos + k * this.len;
        if (b >= to - 1e-9) break;
        if (b > (e.skip ?? -1) + 1e-4) due.push([b, e]);
      }
    }
    due.sort((a, b) => a[0] - b[0]);
    for (const [b, e] of due) {
      const t = this.timeAt(b);
      if (t > now - 0.05) this.io.hit(e, t, e.d * 60 / this.bpm);
    }
    for (let b = Math.ceil(from - 1e-9); b < to - 1e-9; b++) {
      if (b < 0 || st.metro) {
        const t = this.timeAt(b);
        if (t > now - 0.05) this.io.click(t, mod(b - this.origin, 4) < 1e-6);
      }
    }
  }

  // Returns the new event while recording, or null.
  record(bank, pad, time) {
    if (!this.playing || !this.recording) return null;
    const st = this.io.state;
    let abs = this.beatAt(time - this.io.latency());
    if (abs < this.recFrom - 0.25) return null; // still counting in
    abs = Math.max(abs, this.recFrom);
    const pass = Math.floor((abs - this.recFrom) / this.len);
    if (pass !== this.pass) { this.pass = pass; this.io.beforePass(); }
    if (!st.overdub && !this.cleared.has(bank)) {
      this.cleared.add(bank);
      st.events = st.events.filter(e => e.b !== bank);
    }
    const t = mod(abs - this.origin, this.len), at = place(t, st.quant[bank], st.swing);
    const same = e => e.b === bank && e.p === pad &&
      Math.abs(mod(place(e.t, st.quant[bank], st.swing), this.len) - mod(at, this.len)) < 1e-3;
    st.events = st.events.filter(e => !same(e));
    const e = { b: bank, p: pad, t, d: 0.25, live: true, skip: abs - t + at, abs };
    st.events.push(e);
    return e;
  }
  release(e, time) {
    if (!e || !e.live) return;
    e.live = false;
    e.d = Math.min(this.len, Math.max(0.05, this.beatAt(time - this.io.latency()) - e.abs));
  }
}
