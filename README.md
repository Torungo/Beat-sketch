# Beat Sketch

A pocket drum machine and sample chopper for iPhone. Plain HTML, CSS and JavaScript, with no libraries. Once added to the Home Screen it works with no connection, and everything you load stays on the phone.

## Using it

- **DRUMS / CHOP / LOOPS** changes what the pads do. Playback keeps running.
- **Kit** (in DRUMS) switches between the electric and the acoustic hip-hop drums (real recordings, all CC0: see `sounds/acoustic/CREDITS.md`). Both use the same pad layout, so your patterns carry over. Each loop keeps its own kit, so a song can move between them.
- **LOOPS** turns the pads into 16 loops that share the same drums, chops and tempo. Tap one to switch; while playing, it changes at the end of the current loop. Record fills the loop shown at the bottom right of the screen (L1, L2 and so on).
- **Song** (in LOOPS) chains loops: tap pads in the order they should play. Tap a step on the screen to pick it, then add after it, remove it, or play from it. **Play runs** chooses between the song and a single loop.
- **Sample** loads an audio file and cuts it up: 16 equal slices, at the hits, or by tapping any pad while it plays (tap the waveform to jump ahead).
- **Pad** sets volume, pitch, reverse and one-shot or hold for the selected pad. Pitch also changes speed, like a classic sampler.
- **Waveform**: drag near the start or end of the selected slice to move it. Tap a slice to select it. Zoom is at the top right of the screen.
- A chop stops when another chop starts, unless they are pressed together. Drums never cut chops.
- **Filter** adds a low, high or mid pass to the selected pad, or to the whole track. Both can be on at once. Slide a finger on the screen to sweep: sideways is cutoff, up is resonance.
- **Loop** sets length, quantize, swing and overdub. Quantize is separate for drums and chops and never alters what you played, so it can be changed or turned off later. Swing moves quantized hits.
- **Overdub: Layer** keeps adding. **Replace** records one pass and replaces only the bank you play.
- **Record** counts in one bar. Press it while the loop plays to punch in straight away.
- **Undo** while recording takes back the latest trip around the loop.
- Drag the BPM to change it, or tap it in time.
- **File > Projects** lists every beat. Each project saves itself as you work; Duplicate one before trying something risky. **Back up all** makes one file with every project and sample, and **Restore** brings it back without overwriting anything.
- **File > Export** makes a 24-bit WAV of the current loop that repeats without a gap. **LOOPS > Song > Export** renders the whole song.

Deleting the app from the Home Screen deletes its projects. Back up first.

## Changing the code

Run `node tools/release.mjs` after any change, before committing. It gives the offline cache a new version, which is how phones pick up the update. An installed copy downloads it in the background and switches the next time it is opened.
