// Web Audio: context life cycle, clock, voices.
import { renderClick } from './drums.js';
import { KITS, renderSound } from './kits.js';
import { outline } from './lcd.js';
import { encodeWav } from './wav.js';
import { makeFilter } from './filter.js';
import { makeFx } from './fx.js';

// A voice graph lives on a live or an offline context; both play through the same code.
export function makeGraph(ctx) {
  const bus = ctx.createGain(), pre = ctx.createGain(), post = ctx.createGain(), clip = ctx.createWaveShaper(), n = 4097, curve = new Float32Array(n);
  // Soft limiter without look-ahead, so it adds no delay. Straight up to 0.75, then rounds off below 1.
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1) * 2 - 1) * 4, a = Math.abs(x);
    curve[i] = Math.sign(x) * (a < 0.75 ? a : 0.75 + 0.24 * Math.tanh((a - 0.75) / 0.24));
  }
  clip.curve = curve;
  pre.gain.value = 0.8 / 4;
  // Whole-track filter, before the limiter. Both routes stay connected and it fades between them, so switching never clicks.
  const dry = ctx.createGain(), wet = ctx.createGain(), filt = makeFilter(ctx, { ft: 1, fc: 100, fr: 0 });
  wet.gain.value = 0;
  bus.connect(pre);
  pre.connect(dry).connect(post);
  pre.connect(filt.input); filt.output.connect(wet).connect(post);
  // Drums and chops each have a level, and the kick can push the chops down for a moment. Loudness drives the limiter.
  const gain = to => { const g = ctx.createGain(); g.connect(to); return g; };
  const drive = gain(clip), duck = gain(bus), out = [gain(bus), gain(duck)];
  const fx = makeFx(ctx, bus, pre, post, drive); // echo and reverb return to pre; punch-ins sit between post and the limiter
  clip.connect(ctx.destination);
  let last = '';
  const setFilter = (f, smooth = true) => {
    const key = [f.ft, f.fc, f.fr].join();
    if (key === last) return;
    last = key;
    filt.set(f, smooth);
    const on = f.ft ? 1 : 0, t = ctx.currentTime;
    if (!smooth) { dry.gain.value = 1 - on; wet.gain.value = on; return; }
    for (const [g, v] of [[dry.gain, 1 - on], [wet.gain, on]]) { g.cancelScheduledValues(t); g.setTargetAtTime(v, t, 0.008); }
  };
  let mix = null, taps = null;
  const setMix = ({ bpm, track: t }, smooth = true) => {
    const key = [bpm, t.vd, t.vc, t.md, t.mc, t.duck, t.loud].join();
    if (mix?.key === key) return;
    const was = mix; mix = { key, depth: (t.duck / 100) ** 0.8 * 0.94, back: 60 / bpm * 0.17 };
    if (was?.depth && !mix.depth) { duck.gain.cancelScheduledValues(ctx.currentTime); duck.gain.setTargetAtTime(1, ctx.currentTime, 0.01); }
    const levels = [t.md ? 0 : (t.vd / 100) ** 1.6, t.mc ? 0 : (t.vc / 100) ** 1.6];
    for (const [p, v] of [...out.map((g, i) => [g.gain, levels[i]]), [drive.gain, 10 ** (t.loud * 0.09 / 20)]]) {
      if (smooth) { p.cancelScheduledValues(ctx.currentTime); p.setTargetAtTime(v, ctx.currentTime, 0.01); } else p.value = v;
    }
    fx.bankLevels(levels, smooth);
  };
  const kick = (when, v = 1) => {
    if (!mix?.depth) return;
    duck.gain.setTargetAtTime(1 - mix.depth * Math.min(1, v), when, 0.004);
    duck.gain.setTargetAtTime(1, when + 0.03, mix.back);
  };
  // Peak of drums, chops and the output over the last moment, for the meters
  const levels = () => {
    taps ??= [out[0], duck, clip].map(n => { const a = ctx.createAnalyser(); a.fftSize = 1024; n.connect(a); return a; });
    const d = new Float32Array(1024);
    return taps.map((a, k) => { a.getFloatTimeDomainData(d); let p = 0; for (const x of d) p = Math.max(p, Math.abs(x)); return p * (k === 2 ? 1 : 0.8); });
  };
  return { ctx, out, voices: [], setFilter, setMix, kick, levels, fx };
}
export const KICKS = [12, 13]; // the two kicks of every kit

// Silences a voice at time t with a few milliseconds of fade.
export function cutVoice(v, t, fade = 0.004) {
  if (t >= v.end) return;
  t = Math.max(t, v.graph.ctx.currentTime);
  v.end = Math.max(t, v.when);
  if (t <= v.when) { v.cut.gain.cancelScheduledValues(0); v.cut.gain.setValueAtTime(0, 0); v.src.stop(v.when); return; }
  v.cut.gain.cancelScheduledValues(0);
  v.cut.gain.setValueAtTime(1, t);
  v.cut.gain.linearRampToValueAtTime(0, t + fade);
  v.src.stop(t + fade + 0.001);
}

const TOGETHER = 0.05; // seconds: pads pressed closer than this count as one chord

// spec: { buffer, offset, len (seconds of buffer), rate, gain, when, hold (seconds or undefined), group, mute, fade: [in, out] in seconds or nothing, ...info }
export function startVoice(graph, spec) {
  const { ctx } = graph, when = Math.max(spec.when ?? 0, ctx.currentTime);
  const src = ctx.createBufferSource(), amp = ctx.createGain(), cut = ctx.createGain();
  src.buffer = spec.buffer;
  src.playbackRate.value = spec.rate;
  const dur = spec.len / spec.rate, end = when + dur;
  if (spec.fade) {
    const f = Math.min(spec.fade[0], dur / 4), o = Math.min(spec.fade[1], dur / 4);
    amp.gain.setValueAtTime(f ? 0 : spec.gain, when);
    if (f) amp.gain.linearRampToValueAtTime(spec.gain, when + f);
    if (o) { amp.gain.setValueAtTime(spec.gain, end - o); amp.gain.linearRampToValueAtTime(0, end); }
  } else amp.gain.value = spec.gain;
  const filt = spec.filter ? makeFilter(ctx, spec.filter) : null;
  if (filt) { src.connect(filt.input); filt.output.connect(amp); } else src.connect(amp);
  amp.connect(cut).connect(graph.out[spec.bank ? 1 : 0]);
  if (!spec.bank && KICKS.includes(spec.pad)) graph.kick(when, spec.v);
  const sends = graph.fx.send(cut, spec);
  const v = { ...spec, graph, src, cut, filt, when, end };
  src.start(when, spec.offset, spec.len);
  // A pad never overlaps itself, and open and closed hats share one voice.
  for (const u of graph.voices) {
    if (u.end <= u.when) continue; // already cancelled before it started
    const same = u.group === v.group;
    // Chops cut each other off, except when they land together.
    if (!same && !(u.mute && u.mute === v.mute && Math.abs(u.when - when) > TOGETHER)) continue;
    if (u.when <= when) cutVoice(u, when); else cutVoice(v, u.when);
  }
  if (spec.hold !== undefined) cutVoice(v, when + spec.hold, 0.006);
  graph.voices.push(v);
  src.onended = () => {
    const i = graph.voices.indexOf(v);
    if (i >= 0) graph.voices.splice(i, 1);
    cut.disconnect();
    for (const s of sends) s.disconnect();
  };
  return v;
}

export class Engine {
  constructor(onState) {
    this.onState = onState;
    this.offset = null; this.checked = 0;
    // 'playback' is what lets sound through when the iPhone's silent switch is on (iOS 16.4 and later).
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
    this.open();
    const sr = this.ctx.sampleRate;
    this.kits = KITS.map((kit, k) => k ? [] : kit.sounds.map((_, i) => this.asSound(this.toBuffer([renderSound(i, sr)], sr))));
    // Recorded kits are read from the phone's copy of the app. Each entry: a promise for whether that kit is ready.
    this.ready = KITS.map((_, k) => k ? this.load(k) : Promise.resolve(true));
    this.clicks = [false, true].map(a => this.toBuffer([renderClick(sr, a)], sr));
    const wake = e => this.wake(e?.type);
    for (const e of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) addEventListener(e, wake, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.wake(); });
    addEventListener('pageshow', wake);
  }

  open() {
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC({ latencyHint: 'interactive' });
    this.graph = makeGraph(this.ctx);
    if (this.track) this.graph.setFilter(this.track, false);
    if (this.state) { this.graph.setMix(this.state, false); this.graph.fx.set(this.state, false); }
    this.fxReady = null;
    this.clickOut = this.ctx.createGain();
    this.clickOut.connect(this.ctx.destination);
    this.offset = null;
    this.ctx.onstatechange = () => { this.offset = null; this.onState(this.ctx.state); };
  }

  get running() { return this.ctx.state === 'running'; }

  // Called on every touch and when the app returns to the front. iOS reports 'interrupted' after calls and Siri.
  wake(from) {
    if (this.capturing) return; // the microphone has the audio session
    const p = performance.now();
    if (!this.running) {
      this.ctx.resume().catch(() => {}); this.silentSwitch();
      // iOS only starts audio from a finished tap. If even that doesn't bring it back, the context is dead: make a new one.
      if ((from === 'click' || from === 'touchend') && this.everRan && p - (this.revived ?? -1e9) > 4000) {
        this.revived = p;
        const { ctx } = this;
        setTimeout(() => { if (this.ctx === ctx && !this.running && !document.hidden) this.reopen(); }, 900);
      }
      return;
    }
    this.everRan = true;
    if (p - this.checked < 2000) return;
    this.checked = p;
    // After some interruptions iOS says 'running' while the clock stands still.
    const { ctx } = this, t = ctx.currentTime, stuck = () => this.ctx === ctx && this.running && !document.hidden && ctx.currentTime === t;
    setTimeout(() => {
      if (!stuck()) return;
      ctx.suspend().then(() => ctx.resume()).catch(() => {});
      setTimeout(() => { if (stuck()) this.reopen(); }, 700);
    }, 350);
  }

  reopen() {
    this.onState('reopened');
    this.ctx.onstatechange = null;
    this.ctx.close().catch(() => {});
    this.open();
    this.ctx.resume().catch(() => {});
  }

  // Older iOS has no audioSession: a looping silent <audio> element moves the page to the media channel.
  silentSwitch() {
    if (navigator.audioSession || this.tag || !/iP(hone|ad|od)/.test(navigator.userAgent)) return;
    const a = document.createElement('audio');
    a.src = URL.createObjectURL(encodeWav([new Float32Array(4410)], 44100)); a.loop = true; a.setAttribute('playsinline', '');
    a.play().then(() => { this.tag = a; }, () => {});
  }

  asSound(buffer) { return { buffer, line: outline(buffer) }; }
  // One drum sound: { buffer, line }. The electric one stands in if a recording is missing.
  sound(kit, i) { return this.kits[kit][i] ?? this.kits[0][i]; }
  async load(kit) {
    try {
      const got = await Promise.all(KITS[kit].sounds.map(async k => {
        const r = await fetch(k.url);
        if (!r.ok) throw new Error(k.name);
        return this.asSound(await this.ctx.decodeAudioData(await r.arrayBuffer()));
      }));
      this.kits[kit] = got;
      this.onState('kit');
      return true;
    } catch { return false; }
  }

  toBuffer(channels, sr) {
    const b = this.ctx.createBuffer(channels.length, channels[0].length, sr);
    channels.forEach((c, i) => b.copyToChannel(c, i));
    return b;
  }

  // currentTime moves in steps; performance.now() fills in between them so taps are timed exactly.
  now() {
    const t = this.ctx.currentTime;
    if (!this.running) return t;
    const p = performance.now() / 1000, o = t - p;
    if (this.offset === null || o < this.offset - 0.08) this.offset = o;
    else this.offset = Math.max(o, this.offset - (p - this.offsetAt) * 0.0005);
    this.offsetAt = p;
    return p + this.offset;
  }
  timeOf(event) {
    const ago = (performance.now() - event.timeStamp) / 1000;
    return this.now() - (ago > 0 && ago < 0.15 ? ago : 0);
  }
  // Delay between scheduling a sound and hearing it (large on Bluetooth).
  latency() {
    const l = this.ctx.outputLatency;
    return l > 0 && l < 0.6 ? l : this.ctx.baseLatency || 0;
  }

  play(spec) { return startVoice(this.graph, spec); }
  // Filter, echo, reverb and lo-fi settings. want: the punch-in worklet should be standing by.
  setTrack(state, want) {
    this.track = state.track; this.state = state;
    this.graph.setFilter(state.track); this.graph.setMix(state); this.graph.fx.set(state);
    if (want) this.armFx();
  }
  // Resolves to false where the phone can't run the punch-ins.
  armFx() {
    const { graph } = this;
    return this.fxReady ??= graph.fx.load().then(ok => { if (ok && this.graph === graph) graph.fx.arm(this.track); return ok; });
  }
  click(when, accent) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.clicks[+accent];
    s.connect(this.clickOut);
    s.start(Math.max(when, this.ctx.currentTime));
    (this.pendingClicks ??= new Set()).add(s);
    s.onended = () => this.pendingClicks.delete(s);
  }
  silence() {
    const t = this.ctx.currentTime;
    for (const v of [...this.graph.voices]) cutVoice(v, t);
    for (const s of this.pendingClicks ?? []) s.stop();
    this.graph.fx.clear();
  }
}
