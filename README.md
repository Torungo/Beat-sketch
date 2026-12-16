# Beat Sketch

A pocket drum machine and sample chopper for iPhone. Plain HTML, CSS and JavaScript, with no libraries. Once added to the Home Screen it works with no connection, and everything you load stays on the phone.

## Using it

- **DRUMS / CHOP** changes what the pads play. The loop keeps running.
- **Sample** loads an audio file and cuts it up: 16 equal slices, at the hits, or by tapping any pad while it plays (tap the waveform to jump ahead).
- **Pad** sets volume, pitch, reverse and one-shot or hold for the selected pad. Pitch also changes speed, like a classic sampler.
- **Waveform**: drag near the start or end of the selected slice to move it. Tap a slice to select it. Zoom is at the top right of the screen.
- **Loop** sets length, quantize, swing and overdub. Quantize is separate for drums and chops and never alters what you played, so it can be changed or turned off later. Swing moves quantized hits.
- **Overdub: Layer** keeps adding. **Replace** records one pass and replaces only the bank you play.
- **Record** counts in one bar. Press it while the loop plays to punch in straight away.
- **Undo** while recording takes back the latest trip around the loop.
- Drag the BPM to change it, or tap it in time.
- **File** exports the loop as a 24-bit WAV that repeats without a gap.

## Changing the code

Run `node tools/release.mjs` after any change, before committing. It gives the offline cache a new version, which is how phones pick up the update. An installed copy downloads it in the background and switches the next time it is opened.
