// Renders the current loop or the whole song to a WAV, through the same voices and filters as live playback.
import { KICKS, makeGraph, startVoice } from './engine.js';
import { place, mod } from './seq.js';
import { PUNCH, tail } from './fx.js';
import { encodeWav } from './wav.js';

const SR = 44100;

// Every hit of one trip through a loop, in seconds from its start. With a bank, only its hits.
function hitsOf(app, loop, bank) {
  const { bars, events } = loop;
  const { state } = app, len = bars * 4, spb = 60 / state.bpm, hits = [];
  for (const e of events) {
    if (e.b === 2 || e.t >= len || bank !== undefined && e.b !== bank || state.pads[e.b][e.p].mute) continue;
    const spec = app.spec(e.b, e.p, e.b ? 0 : app.kitOf(e.p, loop), e);
    if (!spec) continue;
    const hold = state.pads[e.b][e.p].hold ? e.d * spb : undefined;
    const at = mod(place(e.t, state.quant[e.b], state.swing), len) * spb;
    hits.push({ at, hold, spec, v: e.v ?? 1, end: at + Math.min(hold ?? Infinity, spec.len / spec.rate) });
  }
  return hits.sort((a, b) => a.at - b.at);
}

// Punch-ins of one trip: [pad, start, end]
const punchesOf = ({ state }, { bars, events }) => events.filter(e => e.b === 2 && e.t < bars * 4).map(e => {
  const spb = 60 / state.bpm, at = mod(place(e.t, state.quant[2], state.swing), bars * 4) * spb;
  return [e.p, at, at + Math.max(0.03, e.d * spb)];
});

// punches: the same, in seconds from the start of the file
async function stage(app, frames, punches) {
  const { state } = app, ctx = new OfflineAudioContext(2, frames, SR), graph = makeGraph(ctx), { fx } = graph;
  graph.setFilter(state.track, false); graph.setMix(state, false);
  fx.set(state, false);
  const native = p => ['echo', 'reverb'].includes(PUNCH[p].k), inside = punches.filter(([p]) => !native(p));
  if ((inside.length || state.track.lt) && await fx.load()) fx.arm(state.track, inside.map(([p, a, b]) => fx.event(p, a, b, state.bpm)));
  for (const [p, a, b] of punches) if (native(p)) fx.punch(p, a, b, state.bpm);
  return { ctx, play: (h, start) => startVoice(graph, { ...h.spec, hold: h.hold, when: start + h.at }), duck: (h, start) => graph.kick(start + h.at, h.v) };
}
// Chops on their own still make room for the kicks in the other file.
const kicksOf = (app, loop, bank) => bank === 1 && app.state.track.duck && !app.state.track.md ? hitsOf(app, loop, 0).filter(h => KICKS.includes(h.spec.pad)) : [];
const wav = (out, from, to) => encodeWav([0, 1].map(c => out.getChannelData(c).subarray(from, to)), SR);

// Exactly one trip around the loop, with the tails of the previous trip already ringing, so the file repeats without a gap.
export async function renderLoop(app, bank) {
  const loop = app.state.loops[app.state.cur], hits = hitsOf(app, loop, bank);
  if (!hits.length) return null;
  const dur = loop.bars * 240 / app.state.bpm, frames = Math.round(dur * SR);
  const ring = tail(app.state, [loop]), trips = Math.min(8, Math.max(2, Math.ceil((Math.max(...hits.map(h => h.end)) + ring) / dur + (ring ? 1 : 0))));
  const punches = punchesOf(app, loop), all = [];
  for (let k = 0; k < trips; k++) for (const [p, a, b] of punches) all.push([p, a + k * frames / SR, b + k * frames / SR]);
  const { ctx, play, duck } = await stage(app, frames * trips, all), kicks = kicksOf(app, loop, bank);
  for (let k = 0; k < trips; k++) { for (const h of hits) play(h, k * frames / SR); for (const h of kicks) duck(h, k * frames / SR); }
  return wav(await ctx.startRendering(), frames * (trips - 1));
}

export const songSeconds = ({ song, loops, bpm }) => song.reduce((n, i) => n + loops[i].bars, 0) * 240 / bpm;

// The song once from start to end, then whatever is still ringing (up to 8 seconds).
export async function renderSong(app, bank) {
  const { state } = app, cache = new Map(), list = [], kicks = [], punches = [];
  let start = 0, end = 0;
  for (const i of state.song) {
    if (!cache.has(i)) cache.set(i, hitsOf(app, state.loops[i], bank));
    for (const h of cache.get(i)) { list.push([h, start]); end = Math.max(end, start + h.end); }
    for (const h of kicksOf(app, state.loops[i], bank)) kicks.push([h, start]);
    for (const [p, a, b] of punchesOf(app, state.loops[i])) punches.push([p, start + a, start + b]);
    start += state.loops[i].bars * 240 / state.bpm;
  }
  if (!list.length) return null;
  const frames = Math.round((start + Math.min(8, Math.max(0, end - start) + tail(state, state.song.map(i => state.loops[i])))) * SR), { ctx, play, duck } = await stage(app, frames, punches);
  for (const [h, at] of list) play(h, at);
  for (const [h, at] of kicks) duck(h, at);
  return wav(await ctx.startRendering(), 0, frames);
}
