// Shared project state, undo, and turning a pad into something playable.
import { KITS } from './kits.js';

const filter = () => ({ ft: 0, fc: 50, fr: 15 }); // see filter.js
const sends = () => ({ ea: 0, ra: 0 }); // echo and reverb amounts
const FADE = [0.002, 0.004];
const pad = () => ({ vol: 100, pitch: 0, rev: false, hold: false, rep: false, mute: false, ...filter(), ...sends() });
export const LOOPS = 16;
// Every loop has its own length, hits and drum kit. Pad settings, samples, tempo, quantize and swing are shared.
export const fresh = () => ({
  bpm: 90, quant: [3, 3, 3], swing: 50, overdub: true, metro: true,
  bank: 0, sel: [12, 0], zoom: false,
  pads: [Array.from({ length: 16 }, () => ({ ...pad(), cut: {} })), // cut: see trimui.js
     Array.from({ length: 16 }, () => ({ ...pad(), s: null, e: null }))],
  loops: Array.from({ length: LOOPS }, () => ({ bars: 2, kit: 0, mix: {}, events: [] })), // mix: pads that take their sound from another kit, { pad: kit }
  cur: 0, // the loop being heard and edited
  song: [], songOn: false, // loop numbers in playing order, and whether Play runs them
  track: { ...filter(), ...sends(), lt: 0, la: 45, lw: 25, // lo-fi: type, amount, wobble
    vd: 100, vc: 100, md: false, mc: false, duck: 0, loud: 0 }, // Mix page: drums and chops, level and mute
  fx: { et: 2, ef: 45, rs: 1, rd: 35 }, // shared: echo time and repeats, reverb space and darkness
  scale: 0, octave: 0, // for playing sounds as notes
});

// Reads a project saved by any version. Early ones had a single loop and no song, then one kit for all loops.
export function upgrade(project) {
  const f = fresh(), out = {};
  for (const k of Object.keys(f)) out[k] = project[k] ?? f[k];
  if (!project.loops && project.events) out.loops[0] = { ...f.loops[0], bars: project.bars ?? 2, events: project.events };
  out.loops = f.loops.map((l, i) => ({ ...l, kit: project.kit ?? 0, ...out.loops[i] }));
  out.pads = f.pads.map((bank, b) => bank.map((p, i) => ({ ...p, ...project.pads?.[b]?.[i] })));
  out.quant = f.quant.map((q, i) => out.quant[i] ?? q);
  for (const k of ['track', 'fx']) out[k] = { ...f[k], ...project[k] };
  return out;
}

// state.bars, kit, mix and events always mean the current loop. Not enumerable, so they are never saved twice.
const current = s => Object.defineProperties(s, Object.fromEntries(['bars', 'kit', 'mix', 'events'].map(k => [k, {
  get() { return this.loops[this.cur][k]; }, set(v) { this.loops[this.cur][k] = v; },
}])));

// What undo restores. Where you are looking (loop, bank, selected pad, zoom) is left alone.
const UNDOABLE = ['bpm', 'quant', 'swing', 'overdub', 'pads', 'loops', 'song', 'track', 'fx'];

// A hit as it is saved: bank (0 drums, 1 chop, 2 punch-in), pad, beat, length; semitones and loudness only when they matter.
export const hit = ({ b, p, t, d, n, v }) => ({ b, p, t, d, ...(n && { n }), ...(v && v !== 1 && { v }) });

export const app = {
  state: current(fresh()),
  sample: null, // { id, name, bytes, buffer, line }
  engine: null, transport: null,
  history: [], future: [], lastKey: null, lastAt: 0,
  message: null, messageUntil: 0, dirty: true,
  listeners: [],

  plain() { // the state without per-pass playback marks
    return { ...this.state, loops: this.state.loops.map(l => ({ bars: l.bars, kit: l.kit, mix: { ...l.mix }, events: l.events.map(hit) })) };
  },
  snapshot(label) {
    const s = this.plain();
    return { json: JSON.stringify(Object.fromEntries(UNDOABLE.map(k => [k, s[k]]))), sample: this.sample, label };
  },
  // Call before a change. The label is what Undo will say it took back.
  remember(label = 'last change') {
    this.history.push(this.snapshot(label));
    this.future.length = 0;
    if (this.history.length > 100) this.history.shift();
    this.lastKey = null;
    if (this.transport) this.transport.pass = null; // hits played after this are a new undo step
    return this.history.at(-1);
  },
  // Edits with the same key in quick succession undo as one step.
  edit(key, fn, label) {
    const now = performance.now();
    if (key === null || key !== this.lastKey || now - this.lastAt > 1200) this.remember(label);
    this.lastKey = key; this.lastAt = now;
    fn(this.state);
    this.changed();
  },
  undo() {
    // While recording, Undo takes back one hit at a time.
    const hit = this.transport?.undoHit(this.history.at(-1));
    if (hit) { this.say(`Took out ${this.padName(hit.b, hit.p)}`); this.changed(); return; }
    const h = this.history.pop();
    if (!h) { this.say('Nothing to undo'); return; }
    this.future.push(this.snapshot(h.label));
    this.put(h);
    this.say(this.taught ? `Undid: ${h.label}` : 'Undone. Hold to redo.', 2600);
    this.taught = true;
  },
  redo() {
    const h = this.future.pop();
    if (!h) { this.say('Nothing to redo'); return; }
    this.history.push(this.snapshot(h.label));
    this.put(h);
    this.say(`Redid: ${h.label}`);
  },
  put(h) {
    const hadSong = this.state.song.length > 0;
    Object.assign(this.state, JSON.parse(h.json));
    this.sample = h.sample; this.lastKey = null;
    this.transport?.setBpm(this.state.bpm);
    if (!this.state.song.length) this.state.songOn = false; else if (!hadSong) this.state.songOn = true;
    if (this.transport) { this.transport.pass = null; this.transport.cleared.clear(); }
    this.changed();
  },
  changed(save = true) { this.dirty = true; for (const f of this.listeners) f(save); },
  say(text, ms = 2200) {
    this.message = text; this.messageUntil = performance.now() + ms; this.dirty = true;
    document.getElementById('live').textContent = text;
  },

  // Which kit a drum pad plays from in a loop
  kitOf(i, loop = this.state) { return loop.mix?.[i] ?? loop.kit; },

  // Everything the engine needs to sound a pad, or null when the pad is empty.
  spec(bank, i, kit = this.kitOf(i), { n = 0, v = 1 } = {}) {
    const { reversed } = this;
    const p = this.state.pads[bank][i], rate = 2 ** ((p.pitch + n) / 12), gain = (p.vol / 100) ** 1.6 * v;
    const base = { bank, pad: i, v, rate, gain, hold: undefined, rev: p.rev, ea: p.ea, ra: p.ra, filter: p.ft ? { ft: p.ft, fc: p.fc, fr: p.fr } : null };
    if (bank === 0) {
      const { buffer } = this.engine.sound(kit, i), d = buffer.duration, [a, b] = p.cut?.[kit] ?? [0, 1], at = a * d, len = (b - a) * d;
      const fade = p.rev ? FADE : a > 0 || b < 1 ? [a > 0 ? 0.002 : 0, b < 1 ? 0.012 : 0] : null; // an uncut start keeps its attack
      return { ...base, buffer: p.rev ? reversed.get(this, 'd' + kit + '.' + i, buffer, at, at + len) : buffer, offset: p.rev ? 0 : at, len, at, group: KITS[kit].sounds[i].choke ?? 'd' + i, fade };
    }
    if (!this.sample || p.s === null) return null;
    const { buffer } = this.sample, len = p.e - p.s;
    return { ...base, buffer: p.rev ? reversed.get(this, 'c' + i, buffer, p.s, p.e) : buffer, offset: p.rev ? 0 : p.s, len, at: p.s, group: 'c' + i, mute: 'chop', fade: FADE };
  },

  // Backwards copies are made when a pad changes, not when it is hit.
  reversed: {
    map: new Map(),
    get(app, id, src, s, e) {
      const old = this.map.get(id);
      if (old && old.src === src && old.s === s && old.e === e) return old.out;
      const sr = src.sampleRate, a = Math.round(s * sr), n = Math.max(1, Math.min(src.length, Math.round(e * sr)) - a);
      const out = app.engine.ctx.createBuffer(src.numberOfChannels, n, sr);
      for (let c = 0; c < src.numberOfChannels; c++) out.copyToChannel(src.getChannelData(c).slice(a, a + n).reverse(), c);
      this.map.set(id, { src, s, e, out });
      return out;
    },
    prepare(app) {
      if (app.dragging) return; // once, when the finger lifts
      for (const b of [0, 1]) app.state.pads[b].forEach((p, i) => {
        for (const k of b ? [0] : KITS.keys()) {
          if (!p.rev) this.map.delete(b ? 'c' + i : 'd' + k + '.' + i);
          else if (b || app.state.loops.some(l => app.kitOf(i, l) === k)) app.spec(b, i, k);
        }
      });
    },
  },
};
