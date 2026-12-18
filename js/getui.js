// The "New sample" sheet: a file, the microphone, or a loop you already made.
import { app } from './app.js';
import { loadFile, loadUsed } from './chopui.js';
import { renderLoop } from './export.js';
import { audioOf, newFrom, usedSamples } from './save.js';
import { $ } from './ui.js';
import { encodeWav } from './wav.js';
import { clock } from './loopui.js';

const { engine, state } = app, sheet = $('#get'), note = $('#gnote'), MAX = 60;
let mic = null, busy = false;

function open() {
  note.textContent = 'Anything you load is cut into 16 chops, ready to play.';
  $('#gflip').disabled = !state.events.length;
  sheet.hidden = false; $('#app').inert = true; $('#gclose').focus({ preventScroll: true });
  showUsed();
}
// Audio from your other beats, ready to use again
async function showUsed() {
  const box = $('#glist');
  box.replaceChildren(); $('#gused').hidden = true;
  const list = await usedSamples().catch(() => []);
  $('#gused').hidden = !list.length;
  box.replaceChildren(...list.map(u => {
    const b = document.createElement('button'), name = document.createElement('span'), from = document.createElement('span');
    b.className = 'srow'; name.className = 'pname'; from.className = 'pinfo';
    name.textContent = u.name; from.textContent = `${u.from}, ${u.bpm} BPM`;
    b.append(name, from);
    b.addEventListener('click', () => { if (busy || mic) return; close(); loadUsed(() => audioOf(u.id), u.chops); });
    return b;
  }));
}
function close() { if (mic) stop(false); sheet.hidden = true; $('#app').inert = false; app.changed(false); }
$('#load').addEventListener('click', () => { if (!app.loading) open(); });
$('#gclose').addEventListener('click', close);
sheet.addEventListener('click', e => { if (e.target === sheet) close(); });
sheet.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
$('#gfile').addEventListener('click', () => $('#file').click());
$('#file').addEventListener('change', e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) { close(); loadFile(f); }
});

// ---------- Microphone. iOS gives an app either clean playback or the mic, so everything stops while it records,
// and the order below matters: the session goes back to playback only after every track is closed.

const session = type => { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch {} };
const label = on => { $('#gmic').classList.toggle('rec', on); $('#gmic').textContent = on ? 'Stop recording' : 'Record with the mic'; $('#gfile').disabled = on; $('#gflip').disabled = on || !state.events.length; };

async function start() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { note.textContent = "This phone doesn't let web apps record."; return; }
  busy = true;
  app.stopAll(); engine.capturing = true;
  const m = mic = { chunks: [], keep: true };
  try {
    await engine.ctx.suspend();
    session('play-and-record');
    // No voice processing: it ruins music
    m.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const type = ['audio/mp4', 'audio/webm'].find(t => MediaRecorder.isTypeSupported(t));
    m.rec = new MediaRecorder(m.stream, type ? { mimeType: type, audioBitsPerSecond: 256000 } : {});
    m.rec.ondataavailable = e => { if (e.data.size) m.chunks.push(e.data); };
    m.rec.onstop = () => finish(m);
    m.stream.getTracks()[0].onended = () => stop(true); // a call, or the mic was taken away
    m.rec.start();
    m.from = performance.now();
    label(true);
    m.timer = setInterval(() => {
      const s = (performance.now() - m.from) / 1000;
      note.textContent = `Recording ${clock(Math.floor(s))} of ${clock(MAX)}. The quiet start is trimmed for you.`;
      if (s >= MAX) stop(true);
    }, 200);
  } catch (e) {
    await release(m);
    note.textContent = e.name === 'NotAllowedError' ? 'The mic is blocked. Allow it in Settings, or when iOS asks.' : "The mic didn't start. Close other apps that use it and try again.";
  }
  busy = false;
}
function stop(keep) {
  if (!mic) return;
  mic.keep = keep; clearInterval(mic.timer);
  if (mic.rec?.state === 'recording') mic.rec.stop(); else release(mic);
}
async function release(m) {
  clearInterval(m.timer);
  for (const t of m.stream?.getTracks() ?? []) { t.onended = null; t.stop(); }
  session('playback');
  if (mic === m) mic = null;
  label(false);
  await new Promise(r => setTimeout(r, 300));
  engine.capturing = false;
  await engine.ctx.resume().catch(() => {});
}
async function finish(m) {
  await release(m);
  if (!m.keep || !m.chunks.length) return;
  note.textContent = 'Getting it ready...';
  try {
    const buffer = await engine.ctx.decodeAudioData(await new Blob(m.chunks, { type: m.rec.mimeType }).arrayBuffer());
    const file = trim(buffer);
    if (!file) { note.textContent = "That was silent. Check the mic isn't covered."; return; }
    close(); loadFile(file);
  } catch { note.textContent = "That recording didn't work. Try again."; }
}
// Cuts the quiet ends off and brings the loudest moment up to full level.
function trim(buffer) {
  const ch = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, c) => buffer.getChannelData(c)), sr = buffer.sampleRate, n = buffer.length;
  let peak = 0;
  for (const d of ch) for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(d[i]));
  if (peak < 0.003) return null;
  const loud = i => ch.some(d => Math.abs(d[i]) > peak * 0.06);
  let a = 0, b = n - 1;
  while (a < b && !loud(a)) a++;
  while (b > a && !loud(b)) b--;
  a = Math.max(0, a - Math.round(0.004 * sr)); b = Math.min(n, b + Math.round(0.25 * sr));
  const g = Math.min(12, 0.95 / peak), d = new Date();
  return new File([encodeWav(ch.map(x => x.slice(a, b).map(v => v * g)), sr)], `Mic ${d.getHours()}.${String(d.getMinutes()).padStart(2, '0')}.wav`, { type: 'audio/wav' });
}
$('#gmic').addEventListener('click', () => { if (busy) return; if (mic) stop(true); else start(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && mic) stop(true); });
addEventListener('pagehide', () => { if (mic) stop(false); });

// ---------- Flip: the current loop, effects and all, becomes the sample of a new project. This one stays as it is.

$('#gflip').addEventListener('click', async () => {
  if (busy) return;
  busy = true; note.textContent = 'Rendering...';
  try {
    app.stopAll();
    const blob = await renderLoop(app), name = app.project.name, loop = state.cur + 1;
    await newFrom({ name: name + ' flip', sample: `${name} loop ${loop}`, bytes: await blob.arrayBuffer(), bpm: state.bpm, bars: state.bars });
    close(); app.say('Flipped: 16 new chops', 3500);
  } catch (e) { note.textContent = e.message === 'unsaved' ? "This beat couldn't be saved, so it stays open." : "That didn't work. Try again."; }
  busy = false;
});
