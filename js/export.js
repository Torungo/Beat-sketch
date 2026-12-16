// Renders exactly one trip around the loop, with the tails of the previous trip already ringing,
// so the file repeats without a gap.
import { makeGraph, startVoice } from './engine.js';
import { place, mod } from './seq.js';
import { encodeWav } from './wav.js';

export async function renderLoop(app, sampleRate = 44100) {
  const { state } = app, len = state.bars * 4, spb = 60 / state.bpm, hits = [];
  let longest = 0;
  for (const e of state.events) {
    if (e.t >= len) continue;
    const spec = app.spec(e.b, e.p);
    if (!spec) continue;
    const hold = state.pads[e.b][e.p].hold ? e.d * spb : undefined;
    const at = mod(place(e.t, state.quant[e.b], state.swing), len) * spb;
    hits.push({ at, hold, spec });
    longest = Math.max(longest, at + Math.min(hold ?? Infinity, spec.len / spec.rate));
  }
  if (!hits.length) return null;
  hits.sort((a, b) => a.at - b.at);
  const dur = len * spb, frames = Math.round(dur * sampleRate), trips = Math.min(8, Math.max(2, Math.ceil(longest / dur)));
  const ctx = new OfflineAudioContext(2, frames * trips, sampleRate), graph = makeGraph(ctx);
  graph.setFilter(state.track, false);
  for (let k = 0; k < trips; k++) for (const h of hits) startVoice(graph, { ...h.spec, hold: h.hold, when: k * frames / sampleRate + h.at });
  const out = await ctx.startRendering(), from = frames * (trips - 1);
  return encodeWav([0, 1].map(c => out.getChannelData(c).subarray(from, from + frames)), sampleRate);
}
