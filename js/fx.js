// Echo, reverb and punch-in effects for a graph, live or offline.

// The 16 punch-ins, in pad order. beats: length of the piece being worked on, or of the sweep.
export const PUNCH = [
  { name: 'Stutter\n1/4', k: 'stutter', beats: 1 }, { name: 'Stutter\n1/8', k: 'stutter', beats: 1 / 2 },
  { name: 'Stutter\n1/16', k: 'stutter', beats: 1 / 4 }, { name: 'Stutter\n1/32', k: 'stutter', beats: 1 / 8 },
  { name: 'Low\nsweep', k: 'low', beats: 2 }, { name: 'High\nsweep', k: 'high', beats: 2 },
  { name: 'Radio', k: 'radio', beats: 1 }, { name: 'Gate', k: 'gate', beats: 1 / 4 },
  { name: 'Echo', k: 'echo', beats: 1 }, { name: 'Reverb', k: 'reverb', beats: 1 },
  { name: 'Crush', k: 'crush', beats: 1 }, { name: 'Wobble', k: 'wobble', beats: 1 },
  { name: 'Tape\nstop', k: 'stop', beats: 2 }, { name: 'Reverse', k: 'reverse', beats: 1 },
  { name: 'Half\nspeed', k: 'half', beats: 2 }, { name: 'Drop', k: 'drop', beats: 1 },
];
export const ECHO = [['1/16', 1 / 4], ['1/8', 1 / 2], ['1/8 dot', 3 / 4], ['1/4', 1], ['1/4 dot', 3 / 2], ['1/2', 2]];
export const SPACE = [['Room', 0.6], ['Hall', 1.7], ['Huge', 3.8]];
export const LOFI = ['Off', 'Sampler', 'Tape', 'Vinyl'];

const amount = v => (v / 100) ** 1.5;
export const repeats = ef => ef / 100 * 0.88;
// How long echo and reverb may ring on after the last sound, in seconds
export function tail({ bpm, fx, pads, track, loops }, used = loops) {
  const any = k => track[k] || pads.flat().some(p => p[k]), punch = i => used.some(l => l.events.some(e => e.b === 2 && e.p === i));
  let s = 0;
  if (any('ea') || punch(8)) { const r = repeats(fx.ef); s = Math.max(s, ECHO[fx.et][1] * 60 / bpm * (1 + (r > 0.02 ? Math.log(0.003) / Math.log(r) : 0))); }
  if (any('ra') || punch(9)) s = Math.max(s, SPACE[fx.rs][1] * 1.1);
  return Math.min(8, s);
}

function impulse(ctx, seconds) {
  const sr = ctx.sampleRate, n = Math.round(seconds * sr), b = ctx.createBuffer(2, n, sr);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c); let s = 77 + c * 1931, lp = 0;
    for (let i = 0; i < n; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      const x = i / n, k = 0.9 - 0.75 * x; // the tail gets darker as it fades
      lp += k * ((s / 2147483648 - 1) - lp);
      d[i] = lp * 10 ** (-3 * x) * Math.min(1, i / (0.004 * sr)) * (1 - x);
    }
  }
  return b;
}

export function makeFx(ctx, bus, pre, post, clip) {
  const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
  const set = (p, v, smooth, tc = 0.015) => { if (!smooth) { p.value = v; return; } p.cancelScheduledValues(ctx.currentTime); p.setTargetAtTime(v, ctx.currentTime, tc); };

  // Built the first time something is sent to them, and again when their tails are silenced
  let echo = null, verb = null, now = null;
  const sendE = gain(1), sendR = gain(1), bankE = [gain(1, sendE), gain(1, sendE)], bankR = [gain(1, sendR), gain(1, sendR)], // drums, chops
    trackE = gain(0, sendE), trackR = gain(0, sendR);
  bus.connect(trackE); bus.connect(trackR);
  const needE = () => {
    if (echo) return;
    const d = ctx.createDelay(3.2), lp = ctx.createBiquadFilter(), hp = ctx.createBiquadFilter(), fb = gain(0), out = gain(0.85, pre);
    lp.type = 'lowpass'; lp.frequency.value = 3600; lp.Q.value = -3; hp.type = 'highpass'; hp.frequency.value = 170; hp.Q.value = -3;
    sendE.connect(d); d.connect(lp); lp.connect(hp); hp.connect(out); hp.connect(fb); fb.connect(d);
    echo = { d, fb, out }; tune(false);
  };
  const needR = () => {
    if (verb) return;
    const c = ctx.createConvolver(), hp = ctx.createBiquadFilter(), lp = ctx.createBiquadFilter(), out = gain(1.5, pre);
    hp.type = 'highpass'; hp.frequency.value = 190; hp.Q.value = -3; lp.type = 'lowpass'; lp.Q.value = -3;
    sendR.connect(hp); hp.connect(c); c.connect(lp); lp.connect(out);
    verb = { c, lp, out, size: -1 }; tune(false);
  };
  function tune(smooth) {
    if (!now) return;
    const { bpm, fx, track } = now;
    if (echo) { set(echo.d.delayTime, ECHO[fx.et][1] * 60 / bpm, smooth, 0.05); set(echo.fb.gain, repeats(fx.ef), smooth); }
    if (verb) {
      if (verb.size !== fx.rs) { verb.size = fx.rs; verb.c.buffer = impulse(ctx, SPACE[fx.rs][1]); }
      set(verb.lp.frequency, 11000 * (1100 / 11000) ** (fx.rd / 100), smooth);
    }
    set(trackE.gain, amount(track.ea), smooth); set(trackR.gain, amount(track.ra), smooth);
  }
  const hush = r => { if (r) { set(r.out.gain, 0, true, 0.01); setTimeout(() => r.out.disconnect(), 120); } };

  // The worklet, only in the path once something needs it
  const direct = gain(1, clip);
  post.connect(direct);
  let node = null, ids = 0;
  const frames = s => Math.round(s * ctx.sampleRate);

  return {
    // state: { bpm, fx, track, pads }
    set(state, smooth = true) {
      const { bpm, fx, track } = state, key = [bpm, ...Object.values(fx), track.ea, track.ra].join();
      if (now?.key !== key) {
        now = { key, bpm, fx: { ...fx }, track: { ea: track.ea, ra: track.ra } };
        if (track.ea) needE(); if (track.ra) needR();
        tune(smooth);
      }
      const lofi = { type: track.lt, amount: track.la, wobble: track.lw }, lk = Object.values(lofi).join();
      if (node && lk !== node.lofi) { node.lofi = lk; node.port.postMessage({ lofi }); }
    },
    send(from, p) { // a voice's own echo and reverb
      const out = [];
      if (p.ea) { needE(); const g = gain(amount(p.ea), bankE[p.bank ? 1 : 0]); from.connect(g); out.push(g); }
      if (p.ra) { needR(); const g = gain(amount(p.ra), bankR[p.bank ? 1 : 0]); from.connect(g); out.push(g); }
      return out;
    },
    bankLevels(v, smooth) { v.forEach((x, i) => { set(bankE[i].gain, x, smooth); set(bankR[i].gain, x, smooth); }); },
    load: () => ctx.audioWorklet ? ctx.audioWorklet.addModule(new URL('fxworklet.js', import.meta.url)).then(() => true, () => false) : Promise.resolve(false),
    get armed() { return !!node; },
    arm(track, events = []) { // after load() has said yes
      if (node) return;
      const lofi = { type: track.lt, amount: track.la, wobble: track.lw };
      node = new AudioWorkletNode(ctx, 'beat-fx', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { events, lofi } });
      node.lofi = Object.values(lofi).join();
      const offline = ctx instanceof OfflineAudioContext, g = gain(offline ? 1 : 0, clip), t = ctx.currentTime + 0.03;
      post.connect(node); node.connect(g);
      if (offline) { direct.gain.value = 0; return; }
      // Both paths carry the same sound at this point, so the swap is silent
      direct.gain.setValueAtTime(1, t); direct.gain.linearRampToValueAtTime(0, t + 0.01);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.01);
    },
    // What the worklet needs to know about a punch-in. Times in seconds; anchor is the grid line stutter and gate count from.
    event(i, when, until, bpm, anchor = when) {
      const p = PUNCH[i];
      return { id: ++ids, k: p.k, t0: frames(when), t1: until === null ? Infinity : frames(until), a: frames(anchor), n: Math.max(64, frames(p.beats * 60 / bpm)) };
    },
    // Starts a punch-in; returns off(t) to end it.
    punch(i, when, until, bpm, anchor) {
      const { k } = PUNCH[i];
      if (k === 'echo' || k === 'reverb') {
        if (k === 'echo') needE(); else needR();
        const g = gain(0, k === 'echo' ? sendE : sendR);
        bus.connect(g);
        g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(0.75, when + 0.01);
        const off = t => {
          t = Math.max(t, when + 0.011);
          g.gain.setValueAtTime(0.75, t); g.gain.linearRampToValueAtTime(0, t + 0.02);
          if (!(ctx instanceof OfflineAudioContext)) setTimeout(() => g.disconnect(), (t - ctx.currentTime) * 1000 + 200);
        };
        if (until !== null) { off(until); return () => {}; }
        return off;
      }
      if (!node) return () => {};
      const e = this.event(i, when, until, bpm, anchor);
      node.port.postMessage({ on: e });
      return t => node?.port.postMessage({ off: e.id, t: frames(t) });
    },
    clear() { node?.port.postMessage({ clear: true }); },
    quiet() { hush(echo); hush(verb); if (echo) sendE.disconnect(); if (verb) sendR.disconnect(); echo = verb = null; if (now?.track.ea) needE(); if (now?.track.ra) needR(); },
  };
}
