# Beat Sketch

A pocket drum machine and sample chopper for iPhone. Plain HTML, CSS and JavaScript, with no libraries. Once added to the Home Screen it works with no connection, and everything you load stays on the phone.

## Using it

- **DRUMS / CHOP / LOOPS** changes what the pads do. Playback keeps running.
- **Kit** (in DRUMS) has three kits: a drum machine, an acoustic hip-hop set and, under the Torungo logo, Latin percussion (recordings are all CC0: see the `CREDITS.md` files in `sounds/`). They share one pad layout, so your patterns carry over. Each loop keeps its own kit, so a song can move between them. Hold a kit to take only the selected pad's sound from it, so a loop can mix kits.
- **LOOPS** turns the pads into 16 loops that share the same drums, chops and tempo. Tap one to switch; while playing, it changes at the end of the current loop. Record fills the loop shown at the bottom right of the screen (L1, L2 and so on).
- **Song** (in LOOPS) chains loops: tap pads in the order they should play. Tap a step on the screen to pick it, then add after it, remove it, or play from it. **Play runs** chooses between the song and a single loop.
- **Mix** (in LOOPS) balances drums against chops (tap one to mute it), makes the chops duck under the kick, and raises the loudness of the whole track into the limiter. All of it ends up in exports.
- **Sample** loads an audio file and cuts it up: 16 equal slices, at the hits, or by tapping any pad while it plays (tap the waveform to jump ahead).
- **Pad** sets volume, pitch, reverse and one-shot or hold for the selected pad. Pitch also changes speed, like a classic sampler.
- **Shorter drums**: in DRUMS, drag the ends of the waveform, or use Length on the Kit page. Tap the waveform to hear it, double-tap to get the whole sound back. Each kit keeps its own cuts.
- **The Torungo skin** is the first choice in Settings. The drawing and the logos in `skins/` are Torungo's own artwork and not free to reuse.
- **Settings** (the sliders icon above the screen) changes the color of the device and of the screen, the tempo and kit that new projects start with, and vibration.
- **Waveform**: in CHOP, drag near the start or end of the selected slice to move it. Tap a slice to select it. Zoom is at the top right of the screen.
- A chop stops when another chop starts, unless they are pressed together. Drums never cut chops.
- **Timing** sets length, quantize, swing and overdub. Quantize is separate for drums and chops and never alters what you played, so it can be changed or turned off later. Swing moves quantized hits.
- **Recording: Layer** keeps adding. **Replace** records one pass and replaces only the bank you play.
- **Record** counts in one bar. In Settings you can make it start right away, or on the first pad you hit. Press it while the loop plays to punch in straight away.
- Drag the BPM to change it, or tap it in time.
- **File > Projects** lists every beat. Each project saves itself as you work; Duplicate one before trying something risky. **Back up all** makes one file with every project and sample, and **Restore** brings it back without overwriting anything.
- **File > Export** makes a 24-bit WAV of the current loop that repeats without a gap. **LOOPS > Song > Export** renders the whole song.

Deleting the app from the Home Screen deletes its projects. Back up first.

## Sound and performance

- **FX** (DRUMS and CHOP) gives the selected pad its own filter, echo and reverb. Tap the first cell for the next effect, and slide on the screen to sweep.
- **FX** (LOOPS) does the same for the whole track, adds lo-fi (sampler, tape, vinyl), and turns the pads into 16 punch-ins: stutter, sweeps, radio, gate, tape stop, reverse, half speed and more. Hold one while the beat plays. With record on, they are recorded into the loop and end up in exports.
- **Keys**: tap Pitch. The pads play that sound as notes of a scale, lowest at the bottom left.
- **Ghost notes**: in Steps, set New steps to Ghost.
- **New sample: Insert** (CHOP > Sample) loads an audio file, records the mic, flips the current loop into the sample of a new project, already cut in time, or reuses a sample from another beat with its chops.
- Press Stop twice to cut echo and reverb tails.

## Handy to know

- **Steps**: open Timing and tap the screen. The 16 pads become the 16 steps of one bar for the selected sound. Tap to add or take out single hits. Tap the screen to change bar.
- **Undo** takes back one hit at a time while recording, and one trip or change at a time otherwise. Hold it to redo.
- **Repeat** (Pad > Playback): hold the pad and it plays on every quantize step, and records that way.
- Tap **Volume** to mute a pad in the loop and in exports. It still sounds under your finger.
- Double-tap Volume, Pitch, Swing, Cutoff or Resonance to reset it.
- On an empty chop pad, slide on the waveform to cut a chop.
- On a computer the device fills the window. The pads are the keys 1234, QWER, ASDF and ZXCV, the space bar starts and stops, Enter records, and Ctrl or Cmd with Z undoes. Scroll over a slider to change it, and drop an audio file on the window to load it.
- **Vibration** on iPhone uses Safari's switch control, the only way a web app can make a tick. It comes as your finger lifts off a button, and at every notch while you slide a value (from a quarter of a second into the slide). It needs System Haptics to be on in the iPhone's Settings. How it works is in `js/haptics.js`.
- The click only plays while recording, or over an empty loop.
- Export can also split drums and chops into two files that line up.

## Changing the code

Run `node tools/release.mjs` after any change, before committing. It gives the offline cache a new version, which is how phones pick up the update. An installed copy downloads it in the background and switches the next time it is opened.
