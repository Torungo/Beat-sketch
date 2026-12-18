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
  // io: { now(), latency(), state, hit(event, time, seconds, loop), click(time, accent), beforePass() -> undo entry, onLoop(index), onChange() }
  // Playback is a row of segments, each one trip through a loop: { at: first beat, len, loop, pos: step in the song or null }.
  constructor(io) {
    this.io = io;
    this.playing = false; this.recording = false;
    this.bpm = 90; this.anchorT = 0; this.anchorB = 0; this.sched = 0;
    this.segs = []; this.queue = null; this.queuePos = null;
    this.recFrom = 0; this.recLen = 0; this.pass = null; this.cleared = new Set();
    this.take = []; this.entry = null; // hits of this recording, for undoing them one by one
  }
  beatAt(t) { return this.anchorB + (t - this.anchorT) * this.bpm / 60; }
  timeAt(b) { return this.anchorT + (b - this.anchorB) * 60 / this.bpm; }
  heardBeat() { return this.beatAt(this.io.now() - this.io.latency()); }
  segAt(b) { return this.segs.findLast(s => s.at <= b + 1e-9) ?? this.segs[0]; }
  // Position in the loop as it is being heard, or negative during the count-in.
  heard() {
    const b = this.heardBeat(), s = this.segAt(b);
    return b < 0 ? b : mod(b - s.at, s.len);
  }
  heardSeg() { return this.segAt(Math.max(0, this.heardBeat())); }

  seg(at, loop, pos = null) { return { at, loop, pos, len: this.io.state.loops[loop].bars * 4 }; }
  // What plays after segment s: a loop picked by hand, the next step of the song, or the same loop again.
  after(s) {
    const st = this.io.state, end = s.at + s.len;
    if (this.queue !== null) return this.seg(end, this.queue);
    if (st.songOn && st.song.length) {
      const pos = (this.queuePos ?? (s.pos === null ? 0 : s.pos + 1)) % st.song.length;
      return this.seg(end, st.song[pos], pos);
    }
    return this.seg(end, s.loop);
  }

  // count: one bar of clicks before recording. at: when beat 1 is, if it has just been played.
  start(record, step = 0, { count = true, at } = {}) {
    if (this.playing) return;
    const st = this.io.state, from = record && count ? -4 : 0;
    this.bpm = st.bpm;
    this.anchorT = at ?? this.io.now() + 0.05; this.anchorB = from; this.sched = from;
    this.queue = this.queuePos = null;
    this.segs = [st.songOn && st.song.length ? this.seg(0, st.song[step % st.song.length], step % st.song.length) : this.seg(0, st.cur)];
    this.playing = true;
    for (const l of st.loops) for (const e of l.events) { e.skip = -1; e.live = false; }
    if (record) this.arm(0);
    this.tick(); this.io.onChange();
  }
  arm(fromBeat) {
    this.recording = true; this.recFrom = fromBeat; this.recLen = this.segAt(fromBeat).len;
    this.pass = null; this.cleared.clear(); this.take = [];
  }
  toggleRecord(count = true) {
    if (!this.playing) this.start(true, 0, { count });
    else if (this.recording) { this.recording = false; this.io.onChange(); }
    else { this.arm(this.heardBeat()); this.io.onChange(); }
  }
  stop() { this.playing = this.recording = false; this.queue = this.queuePos = null; this.io.onChange(); }
  // Changes loop at the end of the one playing. During the count-in it changes at once.
  pick(loop) {
    if (this.sched <= 0) { this.segs = [this.seg(0, loop)]; this.recLen = this.segs[0].len; }
    else this.queue = loop === this.segs.at(-1).loop ? null : loop;
  }

  setBpm(bpm) {
    if (this.playing) { const t = this.io.now(); this.anchorB = this.beatAt(t); this.anchorT = t; }
    this.bpm = bpm;
  }

  tick() {
    if (!this.playing) return;
    const now = this.io.now(), st = this.io.state, heard = this.heardBeat();
    if (this.recording && !st.overdub && heard >= this.recFrom + this.recLen) { this.recording = false; this.io.onChange(); }
    let seg = this.segs.at(-1);
    const len = st.loops[seg.loop].bars * 4;
    if (len !== seg.len) { // the length was changed: keep the same place in the bar
      if (this.sched > seg.at) seg.at = this.sched - mod(this.sched - seg.at, len);
      seg.len = len;
      if (this.recording) this.recLen = len;
    }
    const hs = this.heardSeg();
    if (hs.loop !== st.cur || hs !== this.lastHeard) { this.lastHeard = hs; this.io.onLoop(hs.loop); }

    let from = this.sched;
    const to = this.beatAt(now + LOOKAHEAD);
    if (to <= from) return;
    this.sched = to;
    const due = [];
    for (;;) {
      const end = seg.at + seg.len, upto = Math.min(to, end);
      for (const e of st.loops[seg.loop].events) {
        if (e.live || e.t >= seg.len) continue;
        const b = seg.at + mod(place(e.t, st.quant[e.b], st.swing), seg.len);
        if (b >= from - 1e-9 && b < upto - 1e-9 && b > (e.skip ?? -1) + 1e-4) due.push([b, e, st.loops[seg.loop]]);
      }
      for (let b = Math.ceil(from - 1e-9); b < upto - 1e-9; b++) if (b < 0 || st.metro && (this.recording || !st.loops[seg.loop].events.length)) {
        const t = this.timeAt(b);
        if (t > now - 0.05) this.io.click(t, mod(b - seg.at + 1e-6, 4) < 1e-3);
      }
      if (to < end - 1e-9) break;
      seg = this.after(seg);
      if (this.queue !== null) this.queue = null; else if (seg.pos !== null) this.queuePos = null;
      this.segs.push(seg); if (this.segs.length > 4) this.segs.shift();
      from = end;
    }
    due.sort((a, b) => a[0] - b[0]);
    for (const [b, e, loop] of due) {
      const t = this.timeAt(b);
      if (t > now - 0.05) this.io.hit(e, t, e.d * 60 / this.bpm, loop);
    }
  }

  // Adds a hit to whichever loop is being heard. Returns the new event while recording, or null.
  // Hits with the same group undo together.
  record(bank, pad, time, group = {}, n = 0) {
    if (!this.playing || !this.recording) return null;
    const st = this.io.state;
    let abs = this.beatAt(time - this.io.latency());
    if (abs < this.recFrom - 0.25) return null; // still counting in
    abs = Math.max(abs, this.recFrom);
    let seg = this.segAt(abs), index = seg.loop, t = mod(abs - seg.at, seg.len), at = place(t, st.quant[bank], st.swing);
    const pass = st.overdub ? seg : 'take'; // Undo takes back one trip, or the whole take when replacing
    if (pass !== this.pass) { this.entry = this.io.beforePass(); this.pass = pass; }
    const skip = abs - t + at;
    // Just early for the next loop's downbeat: it belongs to that loop, not to the start of this one.
    if (at >= seg.len - 1e-6) {
      const next = this.segs[this.segs.indexOf(seg) + 1] ?? this.after(seg);
      if (next.loop !== seg.loop) { index = next.loop; seg = next; t = at = 0; }
    }
    const loop = st.loops[index], key = index + '.' + bank;
    if (!st.overdub && !this.cleared.has(key)) {
      this.cleared.add(key);
      loop.events = loop.events.filter(e => e.b !== bank);
    }
    const same = e => e.b === bank && e.p === pad &&
      Math.abs(mod(place(e.t, st.quant[bank], st.swing), seg.len) - mod(at, seg.len)) < 1e-3;
    const gone = loop.events.filter(same);
    loop.events = loop.events.filter(e => !same(e));
    const e = { b: bank, p: pad, t, d: 0.25, n, live: true, skip, abs, max: seg.len };
    loop.events.push(e);
    this.take.push({ loop: index, b: bank, p: pad, t, gone, group, entry: this.entry });
    return e;
  }
  // Takes out the last hit of the running recording. Returns it, or null when an ordinary undo should run instead:
  // nothing recorded since the last change, or it is the first hit of a trip, which the whole-trip undo handles.
  undoHit(latest) {
    const last = this.take.at(-1);
    if (!this.recording || !last || last.entry !== latest) return null;
    const { group } = last, whole = this.take.every(h => h.entry !== latest || h.group === group);
    const out = this.take.filter(h => h.group === group && h.entry === latest);
    this.take = this.take.filter(h => !out.includes(h));
    if (whole) return null;
    for (const h of out) {
      const loop = this.io.state.loops[h.loop];
      loop.events = [...loop.events.filter(e => !(e.b === h.b && e.p === h.p && Math.abs(e.t - h.t) < 1e-9)), ...h.gone];
    }
    return last;
  }
  release(e, time) {
    if (!e || !e.live) return;
    e.live = false;
    e.d = Math.min(e.max, Math.max(0.05, this.beatAt(time - this.io.latency()) - e.abs));
  }
}
