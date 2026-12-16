// Offline install and updates.
import { app } from './app.js';

let touched = false, reloading = false;
addEventListener('pointerdown', () => { touched = true; }, { capture: true, once: true });

async function apply(reg) {
  await app.flush?.();
  reloading = true;
  reg.waiting.postMessage('update');
}
const idle = () => !app.transport?.playing;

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
    r.addEventListener('updatefound', () => {
      const w = r.installing;
      w.addEventListener('statechange', () => { if (w.state === 'installed') ready(); });
    });
  }).catch(() => {});
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = performance.now(); return; }
    if (!reg) return;
    if (reg.waiting && idle() && performance.now() - hiddenAt > 60000) apply(reg); // back after a minute away
    else reg.update().catch(() => {});
  });
}
