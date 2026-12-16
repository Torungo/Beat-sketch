// Offline install and updates.
import { app } from './app.js';

let touched = false, reloading = false;
addEventListener('pointerdown', () => { touched = true; }, { capture: true, once: true });

async function apply(reg) {
  await app.flush?.();
  reloading = true;
  reg.waiting.postMessage('update');
}
function ready(reg) {
  if (!reg.waiting || !navigator.serviceWorker.controller) return;
  // Opened but not used yet: switch straight away. Otherwise wait, so nothing stops mid-beat.
  if (!touched) apply(reg);
  else { app.updateReady = () => apply(reg); app.say('New version: see File', 4000); app.changed(false); }
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloading) location.reload(); });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    ready(reg);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w.addEventListener('statechange', () => { if (w.state === 'installed') ready(reg); });
    });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
}
