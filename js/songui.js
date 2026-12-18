// LOOPS mode: the pads hold 16 loops, and the screen shows the song made from them.
import { app } from './app.js';
import { PUNCH } from './fx.js';
import { KITS } from './kits.js';
import { songSeconds } from './export.js';
import { clock } from './loopui.js';
import { $, toggle } from './ui.js';

const { state, transport: tr } = app, canvas = $('#touch');
app.loopsOn = false;
app.songCursor = null; // a step picked on the screen. New steps go after it and Play starts from it.
let copying = false, pages = { pads: 'pad', loops: 'loops' };

app.showLoops = on => {
  if (on === app.loopsOn) return;
  pages[app.loopsOn ? 'loops' : 'pads'] = app.page;
  app.loopsOn = on; copying = false;
  app.page = pages[on ? 'loops' : 'pads'];
};

const used = i => state.loops[i].events.length > 0;
const songBars = () => state.song.reduce((n, i) => n + state.loops[i].bars, 0);

// A pad press in LOOPS mode
app.loopPad = i => {
  if (app.page === 'song') addStep(i);
  else if (copying) copyTo(i);
  else pick(i);
};

function pick(i) {
  state.songOn = false;
  // An unused loop takes the length and kit of the one you came from
  if (!used(i) && !state.song.includes(i)) Object.assign(state.loops[i], { bars: state.bars, kit: state.kit, mix: { ...state.mix } });
  if (tr.playing) {
    tr.pick(i);
    app.say(tr.queue === i ? `Loop ${i + 1} is next` : `Loop ${i + 1}`);
  } else {
    state.cur = i;
    app.say(used(i) ? `Loop ${i + 1}` : `Loop ${i + 1} is empty`);
  }
  app.changed();
}

function copyTo(i) {
  copying = false;
  const from = state.cur;
  if (i === from) { app.say('Copy cancelled'); app.changed(false); return; }
  const over = used(i);
  app.edit(null, () => { state.loops[i] = JSON.parse(JSON.stringify(app.plain().loops[from])); }, 'copy to loop ' + (i + 1));
  // Go to the copy: that is the one you are about to change.
  state.songOn = false;
  if (tr.playing) tr.pick(i); else state.cur = i;
  app.changed();
  app.say(over ? `Loop ${i + 1} replaced by a copy` : `Loop ${i + 1} is a copy of ${from + 1}`, 3000);
}
$('#lcopy').addEventListener('click', () => {
  if (!copying && !used(state.cur)) { app.say(`Loop ${state.cur + 1} is empty`); return; }
  copying = !copying;
  app.say(copying ? `Tap a pad to copy loop ${state.cur + 1}` : 'Copy cancelled', copying ? 5000 : 2200);
  app.changed(false);
});

function addStep(i) {
  if (state.song.length >= 99) { app.say('99 steps is the most'); return; }
  const at = app.songCursor === null ? state.song.length : app.songCursor + 1;
  app.edit(null, () => {
    state.song = [...state.song.slice(0, at), i, ...state.song.slice(at)];
    state.songOn = true;
  }, 'song step added');
  const seg = tr.segs.at(-1);
  if (tr.playing && seg?.pos !== null && at <= seg.pos) seg.pos++;
  if (app.songCursor !== null) app.songCursor = at;
  app.say(`Loop ${i + 1} added, step ${at + 1}`);
}
$('#ladd').addEventListener('click', () => addStep(state.cur));

$('#splay').addEventListener('click', () => {
  if (!state.song.length) { app.say('Tap pads to add loops first'); return; }
  state.songOn = !state.songOn;
  app.say(state.songOn ? 'Play runs the song' : 'Play repeats one loop'); app.changed();
});
$('#sdel').addEventListener('click', () => {
  if (!state.song.length) { app.say('The song is empty'); return; }
  const at = app.songCursor ?? state.song.length - 1;
  app.edit(null, () => {
    state.song = state.song.filter((_, k) => k !== at);
    if (!state.song.length) state.songOn = false;
  }, 'song step removed');
  const seg = tr.segs.at(-1);
  if (tr.playing && seg?.pos !== null && at <= seg.pos) seg.pos--;
  if (app.songCursor !== null) app.songCursor = state.song.length ? Math.max(0, at - 1) : null;
  app.say(`Step ${at + 1} removed`);
});
$('#sclear').addEventListener('click', () => {
  if (!state.song.length) { app.say('The song is empty'); return; }
  app.edit(null, () => { state.song = []; state.songOn = false; }, 'song cleared');
  app.songCursor = null;
  app.say('Song cleared. Loops are kept.', 3000); app.changed(false);
});

// Tap a step on the screen to pick it, again to let go. While the song plays it also jumps there next.
let finger = null;
canvas.addEventListener('pointerdown', e => { if (app.loopsOn && !app.punchOn() && !finger) finger = { id: e.pointerId, x: e.clientX, y: e.clientY }; });
canvas.addEventListener('pointercancel', () => { finger = null; });
canvas.addEventListener('pointerup', e => {
  const f = finger;
  if (f?.id !== e.pointerId) return;
  finger = null;
  const box = canvas.getBoundingClientRect();
  if (!app.loopsOn || app.page === 'mix' || Math.hypot(e.clientX - f.x, e.clientY - f.y) > 15) return;
  const i = app.lcd.stepAt(e.clientX - box.left, e.clientY - box.top);
  if (i === null || i >= state.song.length) { app.songCursor = null; app.changed(false); return; }
  app.songCursor = app.songCursor === i ? null : i;
  if (app.songCursor !== null && tr.playing && state.songOn) { tr.queuePos = i; app.say(`Step ${i + 1} is next`); }
  app.changed(false);
});

// What the screen shows in this mode
app.songView = () => {
  if (!app.loopsOn || app.punchOn() || app.page === 'mix') return null;
  const n = state.song.length, seg = tr.playing && tr.heard() >= 0 ? tr.heardSeg() : null, hits = state.events.length;
  return {
    steps: state.song, cursor: app.songCursor, at: seg && seg.pos < n ? seg.pos : null, part: seg ? tr.heard() / seg.len : 0,
    title: app.page === 'song' ? n ? `${songBars()} bars ${clock(songSeconds(state))}` : 'Song' : 'Loop ' + (state.cur + 1),
    foot: app.page === 'song' ? state.songOn ? 'Play runs song' : 'Play runs loop' : hits ? hits + (hits > 1 ? ' hits' : ' hit') : 'Empty loop',
    empty: app.page === 'song' ? ['Tap pads to build a song', 'in the order they play'] : ['Each pad holds a loop', 'Chain them in Song'],
  };
};

// Pad look in LOOPS mode
app.loopLook = i => app.punchOn() ? { name: PUNCH[i].name, empty: false, sel: false, next: false } : ({
  icon: used(i) ? state.loops[i].kit : null, name: used(i) ? `${state.loops[i].bars} bar${state.loops[i].bars > 1 ? 's' : ''}` : '',
  empty: !used(i), sel: state.cur === i, next: tr.playing && tr.queue === i,
});

app.listeners.push(() => {
  if (app.songCursor !== null && app.songCursor >= state.song.length) app.songCursor = null;
  $('#lcopy .lab').textContent = 'Loop ' + (state.cur + 1);
  toggle($('#lcopy'), copying); $('#lcopy .val').textContent = copying ? 'Cancel' : 'Copy';
  $('#lclear .lab').textContent = 'Loop ' + (state.cur + 1);
  $('#ladd .lab').textContent = 'Loop ' + (state.cur + 1);
  toggle($('#splay'), state.songOn); $('#splay .val').textContent = state.songOn ? 'Song' : 'One loop';
  $('#sdel .lab').textContent = app.songCursor === null ? 'Last step' : 'Step ' + (app.songCursor + 1);
});
