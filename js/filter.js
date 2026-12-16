// Low, high and mid pass filters. Two stages each (24 dB per octave for low and high).
// Settings are { ft: type 0-3, fc: cutoff 0-100, fr: resonance 0-100 }.

export const FILTERS = ['Off', 'Low pass', 'High pass', 'Mid pass'];
const TYPES = [null, 'lowpass', 'highpass', 'bandpass'];

export const hz = fc => 40 * 400 ** (fc / 100); // 40 Hz to 16 kHz
export const hzText = fc => { const f = hz(fc); return f < 1000 ? Math.round(f) + ' Hz' : (f / 1000).toFixed(1) + ' kHz'; };

// Web Audio takes Q in decibels for low and high pass, and as a plain ratio for band pass.
const stages = ({ ft, fr }) => ft === 3 ? [0.5 * 12 ** (fr / 100), 0.5 * 12 ** (fr / 100)] : [-5.3, 2.3 + fr * 0.15];

export function makeFilter(ctx, f) {
  const a = ctx.createBiquadFilter(), b = ctx.createBiquadFilter(), top = ctx.sampleRate * 0.45;
  a.connect(b);
  const set = (f, smooth = true) => {
    if (!f.ft) return;
    const q = stages(f), v = Math.min(top, hz(f.fc)), t = ctx.currentTime;
    [a, b].forEach((n, i) => {
      if (n.type !== TYPES[f.ft]) n.type = TYPES[f.ft];
      if (!smooth) { n.frequency.value = v; n.Q.value = q[i]; return; }
      for (const [p, x] of [[n.frequency, v], [n.Q, q[i]]]) { p.cancelScheduledValues(t); p.setTargetAtTime(x, t, 0.012); }
    });
  };
  set(f, false);
  return { input: a, output: b, set };
}

// Level in dB at frequency x, for drawing. Same maths as the browser's filter.
export function level(f, x, sr) {
  if (!f.ft) return 0;
  const w0 = 2 * Math.PI * Math.min(sr * 0.45, hz(f.fc)) / sr, c = Math.cos(w0), s = Math.sin(w0), w = 2 * Math.PI * x / sr;
  let dB = 0;
  for (const q of stages(f)) {
    const al = s / (2 * (f.ft === 3 ? q : 10 ** (q / 20)));
    const b = f.ft === 1 ? [(1 - c) / 2, 1 - c, (1 - c) / 2] : f.ft === 2 ? [(1 + c) / 2, -1 - c, (1 + c) / 2] : [al, 0, -al];
    const mag = k => (k[0] + k[1] * Math.cos(w) + k[2] * Math.cos(2 * w)) ** 2 + (k[1] * Math.sin(w) + k[2] * Math.sin(2 * w)) ** 2;
    dB += 10 * Math.log10(Math.max(1e-12, mag(b) / mag([1 + al, -2 * c, 1 - al])));
  }
  return dB;
}
