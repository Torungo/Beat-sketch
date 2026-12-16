// Makes a drum kit on a background thread, so playback never waits for it.
import { renderSound } from './kits.js';

onmessage = ({ data: { kit, sr } }) => {
  for (let i = 0; i < 16; i++) { const x = renderSound(kit, i, sr); postMessage({ i, x }, [x.buffer]); }
};
