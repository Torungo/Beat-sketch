// Renders the current loop or the whole song to a WAV, through the same voices and filters as live playback.
import { makeGraph, startVoice } from './engine.js';
import { place, mod } from './seq.js';
import { encodeWav } from './wav.js';

const SR = 44100;

// Every hit of one trip through a loop, in seconds from its start. With a bank, only its hits.
function hitsOf(app, { bars, kit, events }, bank) {
  const { state } = app, len = bars * 4, spb = 60 / state.bpm, hits = [];
  for (const e of events) {
    if (e.t >= len || bank !== undefined && e.b !== bank || state.pads[e.b][e.p].mute) continue;
    const spec = app.spec(e.b, e.p, kit);
    if (!spec) continue;
    const hold = state.pads[e.b][e.p].hold ? e.d * spb : undefined;
    const at = mod(place(e.t, state.quant[e.b], state.swing), len) * spb;
    hits.push({ at, hold, spec, end: at + Math.min(hold ?? Infinity, spec.len / spec.rate) });
  }
  return hits.sort((a, b) => a.at - b.at);
}

function stage(app, frames) {
  const ctx = new OfflineAudioContext(2, frames, SR), graph = makeGraph(ctx);
  graph.setFilter(app.state.track, false);
  return { ctx, play: (h, start) => startVoice(graph, { ...h.spec, hold: h.hold, when: start + h.at }) };
}
const wav = (out, from, to) => encodeWav([0, 1].map(c => out.getChannelData(c).subarray(from, to)), SR);

// Exactly one trip around the loop, with the tails of the previous trip already ringing, so the file repeats without a gap.
export async function renderLoop(app, bank) {
  const loop = app.state.loops[app.state.cur], hits = hitsOf(app, loop, bank);
  if (!hits.length) return null;
  const dur = loop.bars * 240 / app.state.bpm, frames = Math.round(dur * SR);
  const trips = Math.min(8, Math.max(2, Math.ceil(Math.max(...hits.map(h => h.end)) / dur)));
  const { ctx, play } = stage(app, frames * trips);
  for (let k = 0; k < trips; k++) for (const h of hits) play(h, k * frames / SR);
  return wav(await ctx.startRendering(), frames * (trips - 1));
}

export const songSeconds = ({ song, loops, bpm }) => song.reduce((n, i) => n + loops[i].bars, 0) * 240 / bpm;

// The song once from start to end, then whatever is still ringing (up to 8 seconds).
export async function renderSong(app, bank) {
  const { state } = app, cache = new Map(), list = [];
  let start = 0, end = 0;
  for (const i of state.song) {
    if (!cache.has(i)) cache.set(i, hitsOf(app, state.loops[i], bank));
    for (const h of cache.get(i)) { list.push([h, start]); end = Math.max(end, start + h.end); }
    start += state.loops[i].bars * 240 / state.bpm;
  }
  if (!list.length) return null;
  const frames = Math.round((start + Math.min(8, Math.max(0, end - start))) * SR), { ctx, play } = stage(app, frames);
  for (const [h, at] of list) play(h, at);
  return wav(await ctx.startRendering(), 0, frames);
}
