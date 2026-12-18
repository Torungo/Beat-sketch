// The sampler screen. Everything is drawn on a real grid of dots, 2 points wide on a phone and larger on bigger screens.
import { drawText, textWidth, clean } from './font.js';
import { place, mod } from './seq.js';

const HEAD = 12, STRIP = 13, FOOT = 10;

const BOX = { w: 22, h: 16 }; // one song step, gap included

const STEP = 512;
// Coarse outline of a long buffer, so a zoomed-out view never has to read every frame.
export function outline(buffer) {
  const n = Math.ceil(buffer.length / STEP), lo = new Float32Array(n), hi = new Float32Array(n);
  let peak = 1e-4;
  for (let c = 0; c < Math.min(2, buffer.numberOfChannels); c++) {
    const d = buffer.getChannelData(c);
    for (let i = 0; i < n; i++) {
      let a = lo[i], b = hi[i];
      for (let j = i * STEP, e = Math.min(d.length, j + STEP); j < e; j++) { const v = d[j]; if (v < a) a = v; else if (v > b) b = v; }
      lo[i] = a; hi[i] = b; peak = Math.max(peak, -a, b);
    }
  }
  return { lo, hi, peak };
}

function columns(buffer, line, from, to, n) {
  const out = new Float32Array(n * 2), sr = buffer.sampleRate, per = (to - from) * sr / n;
  const d = buffer.getChannelData(0), coarse = per > STEP * 2;
  for (let i = 0; i < n; i++) {
    let a = 0, b = 0;
    const s = from * sr + i * per, e = s + Math.max(1, per);
    if (coarse) for (let j = Math.max(0, Math.floor(s / STEP)); j < Math.min(line.lo.length, e / STEP); j++) { a = Math.min(a, line.lo[j]); b = Math.max(b, line.hi[j]); }
    else for (let j = Math.max(0, Math.floor(s)); j < Math.min(d.length, e); j++) { const v = d[j]; if (v < a) a = v; else if (v > b) b = v; }
    out[i * 2] = a / line.peak; out[i * 2 + 1] = b / line.peak;
  }
  return out;
}

export class Lcd {
  constructor(canvas) {
    this.canvas = canvas; this.g = canvas.getContext('2d'); this.key = null; this.dot = 2;
    this.setColors({ bg: '#1b2aa8', ink: '#eef3ff', mid: '#93a0f2', dim: '#4756d0' });
    this.fit();
  }
  // wave: the waveform of a drum, of the selected slice and of the other slices, when they aren't the usual colors
  setColors(c) { this.colors = { wave: [c.ink, c.bg, c.mid], ...c }; }
  fit() {
    const box = this.canvas.closest('#lcd'), DOT = Math.max(2, Math.round(box.clientWidth / 180)), w = Math.floor(box.clientWidth / DOT), h = Math.floor(box.clientHeight / DOT);
    if (w === this.w && h === this.h && DOT === this.dot || w < 40 || h < 40) return;
    this.dot = DOT; box.style.setProperty('--dot', DOT + 'px');
    this.w = this.canvas.width = w; this.h = this.canvas.height = h;
    this.canvas.style.width = w * DOT + 'px'; this.canvas.style.height = h * DOT + 'px';
    this.key = null;
  }
  // Waveform area in page points, for touch.
  get wave() { const DOT = this.dot; return { top: HEAD * DOT, height: (this.h - HEAD - STRIP - FOOT - 2) * DOT, width: this.w * DOT }; }

  // Bar under a touch on the step grid, or null
  rowAt(y) {
    if (!this.grid) return null;
    const { y0, rh, bars } = this.grid, b = Math.floor((y / this.dot - y0) / rh);
    return b >= 0 && b < bars ? b : null;
  }

  // Song step under a touch, or null
  stepAt(x, y) {
    if (!this.steps) return null;
    const c = Math.floor(x / this.dot / BOX.w), l = Math.floor((y / this.dot - HEAD) / BOX.h), { first, per, rows } = this.steps;
    return c < 0 || c >= per || l < 0 || l >= rows ? null : first + l * per + c;
  }

  // m: { bank, title, bpm, wave: { buffer, line, from, to, id } | null, empty: [lines], slices, sel, heads: [seconds], trim: [start, end] of a drum as parts of the whole,
  //      zoom, events, quant, swing, len, beat, status, foot, message }
  draw(m) {
    const { g, w, h } = this, { bg: BG, ink: INK, mid: MID, dim: DIM, wave } = this.colors, r = (c, x, y, a, b) => { g.fillStyle = c; g.fillRect(Math.round(x), y, a, b); };
    r(BG, 0, 0, w, h);

    // Top line: mode, name, tempo
    const mode = m.loops ? 'LOOPS' : m.bank ? 'CHOP' : 'DRUMS', mw = textWidth(mode) + 4;
    r(INK, 0, 0, mw, 9); g.fillStyle = BG; drawText(g, mode, 2, 1);
    const bpm = m.bpm + ' BPM', bx = w - textWidth(bpm);
    g.fillStyle = INK; drawText(g, bpm, bx, 1);
    const room = Math.floor((bx - mw - 10) / 6);
    let t = clean(m.title); if (t.length > room) t = t.slice(0, room - 1).trimEnd() + '.';
    drawText(g, t, mw + 5, 1);

    // Waveform
    const top = HEAD, H = h - HEAD - STRIP - FOOT - 2, half = (H - 1) / 2, midY = top + Math.floor(half);
    this.grid = null;
    if (m.grid) {
      // One row per bar, 16 steps across, a little gap between beats
      const { bars, cells, bar } = m.grid, cw = Math.floor((w - 6) / 16), rh = Math.min(22, Math.floor(H / bars)), y0 = top + Math.floor((H - rh * bars) / 2);
      const left = Math.floor((w - cw * 16 - 5) / 2), X = i => left + i * cw + (i >> 2) * 2;
      this.grid = { y0, rh, bars };
      for (let b = 0; b < bars; b++) for (let i = 0; i < 16; i++) {
        const x = X(i), y = y0 + b * rh, e = cells.get(b * 16 + i), on = !!e, c = bar === null || bar === b ? on ? INK : MID : on ? MID : DIM;
        r(c, x, y, cw - 1, rh - 1);
        if (!on) r(BG, x + 1, y + 1, cw - 3, rh - 3);
        else if ((e.v ?? 1) < 1) r(BG, x + 1, y + 1, cw - 3, Math.ceil((rh - 3) / 2)); // a ghost note is half full
      }
      if (m.beat !== null && m.beat >= 0 && m.beat < bars * 4) {
        const s = Math.floor(m.beat * 4), x = X(s % 16), y = y0 + (s >> 4) * rh;
        if (cells.has(s)) r(BG, x + 2, y + 2, cw - 5, rh - 5); else r(INK, x + 2, y + 2, cw - 5, rh - 5);
      }
    } else if (m.song && m.song.steps.length) {
      // The song, one numbered box per step, scrolled so the step that matters is in view
      const { steps, cursor, at, part } = m.song, per = Math.floor((w + 2) / BOX.w), rows = Math.max(1, Math.floor((H + 2) / BOX.h));
      const focus = Math.floor((at ?? cursor ?? steps.length - 1) / per), all = Math.ceil(steps.length / per);
      const first = Math.max(0, Math.min(all - rows, focus - rows + 1 + (focus < all - 1 && rows > 1 ? 1 : 0))) * per;
      this.steps = { first, per, rows };
      for (let i = first; i < Math.min(steps.length, first + per * rows); i++) {
        const X = (i - first) % per * BOX.w, Y = top + Math.floor((i - first) / per) * BOX.h, bw = BOX.w - 2, bh = BOX.h - 2, on = i === at;
        r(on || i === cursor ? INK : MID, X, Y, bw, bh);
        if (!on) r(BG, X + 1, Y + 1, bw - 2, bh - 2);
        if (i === cursor) { r(INK, X + 1, Y + 1, bw - 2, 1); r(INK, X + 1, Y + bh - 3, bw - 2, 2); }
        const s = String(steps[i] + 1);
        g.fillStyle = on ? BG : INK; drawText(g, s, X + Math.round((bw - textWidth(s)) / 2), Y + 3);
        if (on) r(BG, X + 2, Y + bh - 2, Math.round((bw - 4) * part), 1);
      }
    } else if (m.song) {
      this.steps = null;
      m.song.empty.forEach((s, i) => { g.fillStyle = i ? MID : INK; drawText(g, s, Math.round((w - textWidth(s)) / 2), Math.round(top + H / 2 - 9 + i * 11)); });
    } else if (m.mix) {
      const rh = Math.floor(H / 3), x0 = 34, n = Math.floor((w - x0) / 4);
      m.mix.rows.forEach(([name, v, peak, off], i) => {
        const y = top + i * rh + 1, bh = rh - 5, on = Math.round(v * n), p = Math.min(n - 1, Math.round(peak * n));
        g.fillStyle = off ? MID : INK; drawText(g, name, 0, y + Math.round((bh - 7) / 2));
        for (let k = 0; k < n; k++) r(k < on || peak > 0 && k === p ? INK : DIM, x0 + k * 4, y, 3, bh);
        if (off) { const s = 'Muted', X = x0 + Math.round((w - x0 - textWidth(s)) / 2); r(BG, X - 3, y, textWidth(s) + 6, bh); g.fillStyle = INK; drawText(g, s, X, y + Math.round((bh - 7) / 2)); }
      });
    } else if (m.roll) {
      const { notes } = m.roll, lo = Math.min(0, ...notes.map(q => q.n)), hi = Math.max(lo + 12, ...notes.map(q => q.n)), rows = hi - lo + 1, nh = Math.max(2, Math.floor(H / rows));
      const y = n => top + Math.round((hi - n) / rows * (H - nh));
      r(DIM, 0, y(0) + (nh >> 1), w, 1);
      for (let b = 4; b < m.len; b += 4) r(DIM, b / m.len * w, top, 1, H);
      for (const q of notes) { const X = Math.round(q.x * w), W = Math.max(3, Math.round(q.w * w) - 1); r(INK, X, y(q.n), Math.min(W, w - X), nh); }
      if (!notes.length) { const s = 'Record or play a line'; g.fillStyle = MID; drawText(g, s, Math.round((w - textWidth(s)) / 2), top + (H >> 1) - 12); }
      if (m.beat !== null && m.beat >= 0) r(INK, m.beat / m.len * w, top, 1, H);
    } else if (m.filter?.shape) {
      const { shape, on, line, hint } = m.filter;
      for (let i = 0; i < w; i++) {
        if (line) { const a = top + Math.round((1 - shape[i]) * (H - 3)), b = i ? top + Math.round((1 - shape[i - 1]) * (H - 3)) : a; r(on ? INK : MID, i, Math.min(a, b), 1, Math.abs(a - b) + 2); }
        else { const k = Math.round(shape[i] * (H - 2)); if (k > 0) r(on ? INK : MID, i, top + H - k, 1, k); }
      }
      if (!on) { const X = Math.round((w - textWidth(hint)) / 2); r(BG, X - 3, top + (H >> 1) - 6, textWidth(hint) + 6, 13); g.fillStyle = INK; drawText(g, hint, X, top + (H >> 1) - 3); }
    } else if (m.filter) {
      // Frequency response: left is low, right is high, 0 dB a third of the way down
      const { curve, marks, on } = m.filter, y = d => Math.round(top + Math.max(0, Math.min(H - 1, H * 0.34 - d * H / 52)));
      for (const [s, f] of marks) { const X = Math.round(f * (w - 1)); r(DIM, X, top, 1, H); g.fillStyle = MID; drawText(g, s, X + 3 + textWidth(s) > w ? X - 2 - textWidth(s) : X + 3, top); }
      for (let i = 0; i < w; i++) {
        const a = y(curve[i]), b = i ? y(curve[i - 1]) : a;
        if (on) { g.fillStyle = MID; for (let k = a + 2 + (i + a & 1); k < top + H; k += 2) g.fillRect(i, k, 1, 1); }
        r(INK, i, Math.min(a, b), 1, Math.abs(a - b) + 2);
      }
      if (!on) { g.fillStyle = INK; drawText(g, m.filter.hint, Math.round((w - textWidth(m.filter.hint)) / 2), top + Math.round(H * 0.6)); }
    } else if (m.wave) {
      const { buffer, line, from, to, id } = m.wave, key = id + '|' + from + '|' + to + '|' + w;
      if (key !== this.key) { this.key = key; this.cols = columns(buffer, line, from, to, w); }
      const x = s => (s - from) / (to - from) * w;
      const s = m.slices && m.slices[m.sel], a = s && s.s !== null ? x(s.s) : 0, b = s && s.s !== null ? Math.max(a + 1, x(s.e)) : m.slices ? 0 : w;
      if (m.slices && b > a) r(INK, a, top, Math.round(b) - Math.round(a), H);
      for (let i = 0; i < w; i++) {
        const inside = i >= Math.round(a) && i < Math.round(b), y0 = midY - Math.round(this.cols[i * 2 + 1] * half), y1 = midY - Math.round(this.cols[i * 2] * half);
        g.fillStyle = m.slices ? wave[inside ? 1 : 2] : m.trim && (i < m.trim[0] * w || i >= m.trim[1] * w) ? DIM : wave[0];
        g.fillRect(i, y0, 1, y1 - y0 + 1);
      }
      if (m.slices) {
        m.slices.forEach((q, i) => {
          if (q.s === null || i === m.sel) return;
          const X = Math.round(x(q.s));
          if (X < 0 || X >= w) return;
          g.fillStyle = X >= a && X < b ? BG : INK;
          for (let y = top; y < top + H; y += 2) g.fillRect(X, y, 1, 1);
          g.fillRect(X, top, 3, 2);
        });
        if (b > a) { // handles: start flag at the top, end flag at the bottom
          const A = Math.round(a), B = Math.round(b);
          r(INK, A, top - 2, 1, H + 2); r(INK, A - 5, top - 2, 6, 5);
          r(INK, B - 1, top, 1, H + 2); r(INK, B - 1, top + H - 3, 6, 5);
        }
      }
      if (m.trim) { // a drum's ends, with the flags turned inward so they never leave the screen
        const A = Math.round(m.trim[0] * w), B = Math.max(A + 2, Math.round(m.trim[1] * w));
        r(INK, A, top - 2, 1, H + 2); r(INK, A, top - 2, 6, 5);
        r(INK, B - 1, top, 1, H + 2); r(INK, B - 6, top + H - 3, 6, 5);
      }
      for (const p of m.heads) {
        const X = Math.round(x(p));
        if (X >= 0 && X < w) { r(BG, X - 1, top, 3, H); r(INK, X, top, 1, H); }
      }
      if (m.zoom) {
        const zw = textWidth(m.zoom) + 4;
        r(BG, w - zw - 1, top, zw + 1, 11); r(MID, w - zw, top, zw, 10);
        g.fillStyle = BG; drawText(g, m.zoom, w - zw + 2, top + 1);
      }
    } else (m.empty || []).forEach((s, i) => {
      g.fillStyle = i ? MID : INK;
      drawText(g, s, Math.round((w - textWidth(s)) / 2), Math.round(top + H / 2 - m.empty.length * 5.5 + i * 11) + 2);
    });

    // Loop strip: drum hits in the upper rows, chops in the lower rows
    const sy = h - FOOT - STRIP;
    for (let b = 0; b <= m.len; b++) {
      const X = Math.min(w - 1, Math.round(b / m.len * w));
      if (b % 4 === 0) r(DIM, X, sy, 1, STRIP); else r(DIM, X, sy + 5, 1, 3);
    }
    for (const e of m.events) {
      if (e.t >= m.len) continue;
      if (e.b === 2) { const X = Math.round(e.t / m.len * w); r(MID, X, sy + 12, Math.max(2, Math.min(w - X, Math.round(e.d / m.len * w))), 1); continue; } // punch-ins: a line along the bottom
      const X = Math.min(w - 3, Math.round(mod(place(e.t, m.quant[e.b], m.swing), m.len) / m.len * w));
      r(m.song || e.b === m.bank ? INK : MID, X, sy + (e.b ? 9 + (e.p >> 2) : e.p >> 1), 3, e.b ? 1 : 2);
    }
    if (m.beat !== null && m.beat >= 0) r(INK, Math.min(w - 1, m.beat / m.len * w), sy, 1, STRIP);

    // Bottom line: message, or pad info and transport
    const fy = h - 8;
    g.fillStyle = INK;
    if (m.message) { r(INK, 0, fy - 1, w, 9); g.fillStyle = BG; drawText(g, m.message.slice(0, Math.floor(w / 6)), 2, fy); return; }
    const sx = w - textWidth(m.status);
    drawText(g, m.foot.slice(0, Math.floor((sx - 16) / 6)), 0, fy);
    drawText(g, m.status, sx, fy);
    if (m.icon === 'play') for (let i = 0; i < 4; i++) g.fillRect(sx - 9 + i, fy + i, 1, 7 - i * 2);
    else if (m.icon === 'rec') { g.fillRect(sx - 10, fy + 1, 5, 5); g.fillRect(sx - 9, fy, 3, 7); }
    else g.fillRect(sx - 10, fy + 1, 5, 5);
  }
}
