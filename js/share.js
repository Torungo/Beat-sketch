// The "Save or share" sheet. iOS only opens its share menu straight from a tap, so the file is made first.
import { $ } from './ui.js';

let file = null, sharing = false;
export function share(f, info) {
  file = f;
  $('#sheet .file').textContent = f.name; $('#sheet .info').textContent = info;
  $('#sheet').hidden = false; $('#save').focus({ preventScroll: true });
}
$('#save').addEventListener('click', async () => {
  if (sharing) return;
  if (navigator.canShare?.({ files: [file] })) {
    sharing = true;
    try { await navigator.share({ files: [file] }); $('#sheet').hidden = true; return; }
    catch (e) { if (e.name === 'AbortError') return; }
    finally { sharing = false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  $('#sheet').hidden = true;
});
$('#close').addEventListener('click', () => { $('#sheet').hidden = true; });
