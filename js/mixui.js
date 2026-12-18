// Mix page (LOOPS): the balance of drums and chops, ducking, loudness, and meters on the screen.
import { app } from './app.js';
import { $, slider } from './ui.js';

const { state, engine, transport: tr } = app;
const on = () => app.loopsOn && app.page === 'mix';
const set = (k, v, label) => app.edit('mix' + k, () => { state.track[k] = v; }, label);

const draws = [['#mdrums', 'vd', 'md', 'Drums'], ['#mchops', 'vc', 'mc', 'Chops']].map(([id, vol, mute, name]) => slider($(id), {
  label: name + ' level, tap to mute', min: 0, max: 150, reset: 100, get: () => state.track[vol], text: v => state.track[mute] ? 'Muted' : v + '%',
  set: v => set(vol, v, name.toLowerCase() + ' level'),
  tap() { set(mute, !state.track[mute], name.toLowerCase() + ' mute'); app.say(`${name} ${state.track[mute] ? 'muted' : 'back in'}`); },
}));
draws.push(
  slider($('#mduck'), { label: 'Duck: how far the kick pushes the chops down', min: 0, max: 100, reset: 0, get: () => state.track.duck, text: v => v ? v + '%' : 'Off', set: v => set('duck', v, 'duck') }),
  slider($('#mloud'), { label: 'Loudness', min: 0, max: 100, reset: 0, get: () => state.track.loud, text: v => v ? '+' + (v * 0.09).toFixed(1) + ' dB' : 'Off', set: v => set('loud', v, 'loudness') }),
);

const shown = [0, 0, 0], peaks = [0, 0, 0];
app.mixView = () => {
  if (!on()) return null;
  const now = engine.graph.levels();
  let busy = false;
  now.forEach((p, i) => {
    const v = Math.max(0, Math.min(1, 1 + 20 * Math.log10(p + 1e-6) / 42)); // the bottom of the meter is -42 dB
    shown[i] = Math.max(v, shown[i] - 0.03); peaks[i] = Math.max(shown[i], peaks[i] - 0.006);
    busy ||= peaks[i] > 0;
  });
  if (busy) app.dirty = true; // keep drawing until the meters have fallen
  const { md, mc, duck } = state.track;
  return { title: 'Mix', foot: duck ? `Kick ducks ${duck}%` : 'Tap a level to mute', rows: [['Drums', shown[0], peaks[0], md], ['Chops', shown[1], peaks[1], mc], ['Out', shown[2], peaks[2], false]] };
};
app.listeners.push(() => { if (app.page === 'mix') for (const d of draws) d(); });
