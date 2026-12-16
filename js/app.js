// Shared project state, undo, and turning a pad into something playable.
import { KIT } from './drums.js';

const filter = () => ({ ft: 0, fc: 50, fr: 15 }); // see filter.js
const pad = () => ({ vol: 100, pitch: 0, rev: false, hold: false, ...filter() });
export const fresh = () => ({
  bpm: 90, bars: 2, quant: [3, 3], swing: 50, overdub: true, metro: true,
  bank: 0, sel: [12, 0], zoom: false,
  pads: [Array.from({ length: 16 }, pad), Array.from({ length: 16 }, () => ({ ...pad(), s: null, e: null }))],
  events: [],
  track: filter(),
});

// What undo restores. Where you are looking (bank, selected pad, zoom) is left alone.
const UNDOABLE = ['bpm', 'bars', 'quant', 'swing', 'overdub', 'pads', 'events', 'track'];

export const app = {
  state: fresh(),
  sample: null, // { id, name, bytes, buffer, line }
  engine: null, transport: null,
  history: [], lastKey: null, lastAt: 0,
  message: null, messageUntil: 0, dirty: true,
  listeners: [],

  plain() { // the state without per-pass playback marks
    return { ...this.state, events: this.state.events.map(({ b, p, t, d }) => ({ b, p, t, d })) };
  },
  remember() {
    const s = this.plain();
    this.history.push({ json: JSON.stringify(Object.fromEntries(UNDOABLE.map(k => [k, s[k]]))), sample: this.sample });
    if (this.history.length > 100) this.history.shift();
    this.lastKey = null;
  },
  // Edits with the same key in quick succession undo as one step.
  edit(key, fn) {
    const now = performance.now();
    if (key === null || key !== this.lastKey || now - this.lastAt > 1200) this.remember();
    this.lastKey = key; this.lastAt = now;
    fn(this.state);
    this.changed();
  },
  undo() {
    const h = this.history.pop();
    if (!h) { this.say('Nothing to undo'); return; }
    const len = this.state.bars * 4;
    Object.assign(this.state, JSON.parse(h.json));
    this.sample = h.sample; this.lastKey = null;
    this.transport?.setBpm(this.state.bpm);
    if (this.state.bars * 4 !== len) this.transport?.barsChanged(len);
    if (this.transport) this.transport.pass = -1;
    this.say('Undone');
    this.changed();
  },
  changed(save = true) { this.dirty = true; for (const f of this.listeners) f(save); },
  say(text, ms = 2200) {
    this.message = text; this.messageUntil = performance.now() + ms; this.dirty = true;
    document.getElementById('live').textContent = text;
  },

  // Everything the engine needs to sound a pad, or null when the pad is empty.
  spec(bank, i, reversed = this.reversed) {
    const p = this.state.pads[bank][i], rate = 2 ** (p.pitch / 12), gain = (p.vol / 100) ** 1.6;
    const base = { bank, pad: i, rate, gain, hold: undefined, rev: p.rev, filter: p.ft ? { ft: p.ft, fc: p.fc, fr: p.fr } : null };
    if (bank === 0) {
      const buffer = this.engine.kit[i], len = buffer.duration;
      return { ...base, buffer: p.rev ? reversed.get(this, 'd' + i, buffer, 0, len) : buffer, offset: 0, len, at: 0, group: KIT[i].choke ?? 'd' + i, fade: p.rev };
    }
    if (!this.sample || p.s === null) return null;
    const { buffer } = this.sample, len = p.e - p.s;
    return { ...base, buffer: p.rev ? reversed.get(this, 'c' + i, buffer, p.s, p.e) : buffer, offset: p.rev ? 0 : p.s, len, at: p.s, group: 'c' + i, mute: 'chop', fade: true };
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
      for (const b of [0, 1]) app.state.pads[b].forEach((p, i) => {
        if (p.rev) app.spec(b, i); else this.map.delete('dc'[b] + i);
      });
    },
  },
};
