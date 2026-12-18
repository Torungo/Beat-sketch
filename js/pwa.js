// Offline install and updates.
import { app } from './app.js';
import { $ } from './ui.js';

let touched = false, reloading = false;
addEventListener('pointerdown', () => { touched = true; }, { capture: true, once: true });

async function apply(reg) {
  if (await app.flush?.() === false) return; // never reload over work that isn't stored
  reloading = true;
  reg.waiting.postMessage('update');
  // The browser may hold the switch back. Then let it go: a reload later on could come in the middle of playing.
  setTimeout(() => { reloading = false; if (reg.waiting) app.say('New version: reopen to update', 4000); }, 4000);
}
// Nothing playing, nothing waiting in a sheet, and nothing to undo: a reload would lose none of it.
const idle = () => !app.transport?.playing && !app.history.length && ['#sheet', '#projects', '#get', '#settings'].every(s => $(s).hidden);

if ('serviceWorker' in navigator) {
  let reg = null, hiddenAt = 0;
  const ready = () => {
    if (!reg?.waiting || !navigator.serviceWorker.controller) return;
    // Switch at once only if the app has just been opened. Otherwise the next opening picks it up.
    if (!touched && idle()) apply(reg); else app.say('New version: reopen to update', 4000);
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloading) location.reload(); });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => {
    reg = r; ready();
    const watch = () => r.installing?.addEventListener('statechange', e => { if (e.target.state === 'installed') ready(); });
    watch(); // the download may have begun before this line ran
    r.addEventListener('updatefound', watch);
  }).catch(() => {});
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = performance.now(); return; }
    if (!reg) return;
    if (reg.waiting && idle() && performance.now() - hiddenAt > 60000) apply(reg); // back after a minute away
    else reg.update().catch(() => {});
  });
}
