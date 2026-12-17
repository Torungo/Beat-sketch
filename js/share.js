// The "Save or share" sheet. iOS only opens its share menu straight from a tap, so the files are made first.
import { $ } from './ui.js';

const sheet = $('#sheet');
let files = [], sharing = false, done = null, other = null;

// alt: { label, run } adds a second choice. saved: called once the files have gone somewhere.
export function share(f, info, alt = null, saved = null) {
  files = f; done = saved; other = alt;
  $('#sheet .file').textContent = f.map(x => x.name).join('\n'); $('#sheet .info').textContent = info;
  $('#split').hidden = !alt; $('#split').disabled = false; $('#split').textContent = alt?.label ?? '';
  sheet.hidden = false; $('#app').inert = true; $('#save').focus({ preventScroll: true });
}
function close() { sheet.hidden = true; $('#app').inert = false; }

$('#save').addEventListener('click', async () => {
  if (sharing) return;
  if (navigator.canShare?.({ files })) {
    sharing = true;
    try { await navigator.share({ files }); done?.(); close(); return; }
    catch (e) { if (e.name === 'AbortError') return; }
    finally { sharing = false; }
  }
  for (const f of files) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f); a.download = f.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  done?.(); close();
});
$('#split').addEventListener('click', async () => {
  $('#split').disabled = true; $('#split').textContent = 'Rendering...';
  try { await other.run(); } catch { $('#split').textContent = "That didn't work"; }
});
$('#close').addEventListener('click', close);
sheet.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
