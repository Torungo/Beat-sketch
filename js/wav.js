// 24-bit PCM WAV.
export function encodeWav(channels, sampleRate) {
  const n = channels[0].length, c = channels.length, size = n * c * 3, pad = size & 1;
  const v = new DataView(new ArrayBuffer(44 + size + pad));
  const text = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); v.setUint32(4, 36 + size + pad, true); text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, c, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * c * 3, true);
  v.setUint16(32, c * 3, true); v.setUint16(34, 24, true);
  text(36, 'data'); v.setUint32(40, size, true);
  let o = 44;
  for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) {
    const x = Math.round(Math.max(-1, Math.min(1, channels[k][i])) * 8388607);
    v.setUint8(o, x); v.setUint8(o + 1, x >> 8); v.setUint8(o + 2, x >> 16); o += 3;
  }
  return new Blob([v.buffer], { type: 'audio/wav' });
}
