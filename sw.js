// Keeps the whole app on the phone. VERSION and FILES are written by tools/release.mjs: run it after every change.
const VERSION = 'd729ce778f';
const FILES = ["./","style.css","manifest.webmanifest","js/app.js","js/chop.js","js/chopui.js","js/drums.js","js/engine.js","js/export.js","js/filter.js","js/font.js","js/fx.js","js/fxui.js","js/fxworklet.js","js/getui.js","js/haptics.js","js/keysui.js","js/kits.js","js/lcd.js","js/loopui.js","js/main.js","js/mixui.js","js/projectsui.js","js/pwa.js","js/save.js","js/seq.js","js/settings.js","js/share.js","js/songui.js","js/stepsui.js","js/store.js","js/trimui.js","js/ui.js","js/wav.js","icons/icon-180.png","icons/icon-192.png","icons/icon-512-maskable.png","icons/icon-512.png","skins/torungo-art.png","skins/torungo-brush.png","skins/torungo-star.png","sounds/acoustic/bass-a.wav","sounds/acoustic/clap.wav","sounds/acoustic/conga.wav","sounds/acoustic/crash.wav","sounds/acoustic/hat-closed.wav","sounds/acoustic/hat-open.wav","sounds/acoustic/kick-dusty.wav","sounds/acoustic/kick.wav","sounds/acoustic/shaker.wav","sounds/acoustic/side-stick.wav","sounds/acoustic/snare-fat.wav","sounds/acoustic/snare.wav","sounds/acoustic/tambourine.wav","sounds/acoustic/tom-high.wav","sounds/acoustic/tom-low.wav","sounds/acoustic/tom-mid.wav","sounds/latin/bass-a.wav","sounds/latin/bongo-high.wav","sounds/latin/bongo-low.wav","sounds/latin/clap.wav","sounds/latin/clave.wav","sounds/latin/conga.wav","sounds/latin/cowbell.wav","sounds/latin/guiro.wav","sounds/latin/hat-closed.wav","sounds/latin/hat-open.wav","sounds/latin/kick-deep.wav","sounds/latin/kick.wav","sounds/latin/maraca.wav","sounds/latin/snare.wav","sounds/latin/timbale.wav","sounds/latin/tumba.wav"];
const PREFIX = 'beat-sketch-', CACHE = PREFIX + VERSION;

self.addEventListener('install', e => e.waitUntil(
  // 'reload' skips the browser's own cache, so a new version never mixes old and new files.
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', e => { if (e.data === 'update') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true });
    return hit || fetch(e.request);
  })());
});
