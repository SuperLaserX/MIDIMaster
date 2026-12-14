# Dreadbox Typhon

Monophonic analog synthesizer (two VCOs, a 24 dB low-pass, filter and amp envelopes) with three modulators
(envelope / LFO / random / step sequencer), three Sinevibes effects, a 32-step note sequencer and 256 presets in four
banks of 64. A 128x64 screen with five sliders under it, eight knobs on the left. MIDI over DIN in and out, and USB.
Editor: `js/devices/defs/dreadbox-typhon.js` (with `-preset.js` and `-translate.js`). No unit was connected: checked
in an emulator of its firmware (below), not on hardware.

## Sources

- The 4.2.1 updater: `z:\firmwares\Dreadbox\Typhon\Typhon-Updater-4.2.1-windows.zip`, unpacked into `re/typhon/`
  (nothing run): the NSIS installer opened with 7-Zip, the Electron app's `app.asar` read with a small Python reader.
  It holds Dreadbox's preset manager source (`typhonMIDI.js`, `typhonUSB.js`, `common.js`, MIT), the official
  `preset.proto`, and the firmware: `typhon1.syx` / `typhon2.syx`, the 4.2.1 image for each hardware revision (the
  unit answers the connection request 00 with 01 = codec 1 or 0E = codec 2). `firmware.sys` / `firmware2.sys` are
  not used by the updater (an older build).
- Each firmware file is one SysEx message `F0 00 21 35 00 04 05 <nibbles, low first> F7`; the first decoded byte is a
  header, the rest an STM32H7 (Cortex-M7) image **linked at 0x08020200** (the reset vector points at `ldr sp` there;
  671 string pointers fit, 137 at 0x08020000). `re/typhon/typhon1_img.bin`, `typhon2_img.bin` (same layout);
  headless Ghidra projects `re/typhon/ghidra421` (`typhon421b.c`) and `re/typhon/ghidraq` (functions decompiled on
  demand: `ghscripts/TyMake.java`).
- The user's manual (firmware 3, December 2020): panel, pages, menus, MIDI (`re/typhon/manual/`). Its CC list is the
  firmware 3 one; 4.x renumbered the CCs (below).

## Preset messages (`dreadbox-typhon-preset.js`)

`F0 00 21 35 00 04 CC <payload as nibbles, low first> F7`, no checksum.

| CC | Meaning |
|---|---|
| 08 | preset request: `08 n0 n1 n2 n3` = the slot 0-255 as a 16-bit number in nibbles, low first |
| 09 | the request is refused |
| 0A | a preset from the unit (the answer to 08) |
| 0B | a preset to the unit: stored into the slot in its `id` field |
| 0C / 0D | the preset was stored / refused |

The payload is the nanopb encoding of message `Preset` (`preset.proto`). The firmware's own descriptors (nanopb 0.4.5,
`tools/dreadbox/typhon_desc.py`, `re/typhon/desc1.txt`) match it field for field: Preset at 0x080C6F3C (22 fields),
ModulatorPreset 23, Fx3 26, Sequencer 14, GenericDestinationLevels 40. The name buffer is 20 bytes (19 characters;
the unit's own SAVE page writes 7). The arrays hold 64 step levels and 64 notes; the unit stores exactly 32 of each.

nanopb writes the fields in tag order, only those present, repeated floats packed; the editor's encoder does the same
(the firmware's pb_encode gives the same bytes, below). A preset is kept as a fixed layout of 4134 bytes (each value
4 bytes plus a presence byte, a presence byte per message, a count per repeated field) so every value is addressable.

## What the unit takes (the import handler)

A 0B preset is decoded in `protobuf_decode_task` (FUN_08029148: pb_decode FUN_080BFF6C, then a callback that copies
the 6072-byte struct and queues FUN_0804F3EC). FUN_0804F3EC refuses a slot above 255, then checks the preset and
either converts and saves it (FUN_080BB3C4: the unit's 832-byte preset, then 0C) or answers 0D. It needs every field
the current firmware uses, or the older form it converts:

- the name; both envelopes (time, A, D, S, R);
- each modulator (FUN_0805DB6C): envelope A, D/R, S; LFO rate (or the old rate with the sync type), wave, fade;
  random rate (or old), lag, prob; the step sliders #, STEP, ->LVL; **exactly 32 step levels**; mode; sync type; all
  13 destination levels;
- velocity, aftertouch and CC2: their first 13 target levels (FUN_0806439C; targets 14-40 have defaults); the mod
  wheel only if present; key track: the 40-target list (first 13) **and no old list**, or the old list of 9; pitch
  wheel only if present;
- FX1: type and distortion type; gain and mix for a distortion, decimator rate and bit for the bit crusher (the other
  algorithm's values may be left out: the unit sets 0, mix 1; or the old parameter 1 / 2 stands in); FX2 tags 1-14;
  FX3: both delay times and the ping pong time (or the old ones with the sync type), delay feed, ping pong feed, the
  damp of delay, ping pong and large reverb (or the old damp), large reverb pre / size / feed, mix, type;
- the sequencer: divisions (or old), probability, swing, BPM, the OCV / NOTE / GATE / VEL sliders, **exactly 32
  notes** with all four values, the length (or the old length slider);
- settings: glide, key track, VCO levels, FFM (or FX1's old FFM); the VCOs (3); the VCF (2); legato. Glide mode may
  be left out (it then follows legato).

The editor mirrors this (`importIssues`), makes its new presets complete (`complete`: every current field, 32 steps
and notes, no old fields, as the unit's own presets), and Store sends a preset as it is when the unit takes it, else
completed. Older presets (an `.syx` from firmware 3) are completed with their old values carried over.

## CCs (live edits)

The 4.2.1 CC list (MENU 7, CC LIST strings), checked against the CC handler FUN_0805114C (tail-called from the MIDI
dispatcher at 0x0805B6E4, which takes 120 and 123 itself). Every slider CC sets value/127 (the constant 1/127 at
0x08051400). The editor shows each slider as 0-127, a CC step each: a value set in the editor is exactly what the
CC sets on the unit; values left alone keep their full precision.

| CC | Field | CC | Field |
|---|---|---|---|
| 1 / 2 | mod wheel / CC2 (performance) | 64 | sustain pedal |
| 4 | FFM (SET) | 67 | glide mode (above 63: AUTO) |
| 5 | glide (SET) | 68 | legato (above 63: on) |
| 6 | filter EG level | 70 / 71 | wave / resonance |
| 7 | VCA level (SET) | 72 / 73 / 80 / 79 | amp EG R / A / D / S |
| 8-11 | filter EG A, D, S, R | 74 / 75 / 76 / 77 | cutoff / filter tracking / VCO level / OSC2 offset |
| 12 | filter EG time | 78 | amp EG time |
| 13-15 | M1 parameters 1-3 (the mode's sliders) | 81 / 82 | FX1 HP cutoff / resonance |
| 16 | M1 mode: 0 LFO, 1 ENV, 2 RANDOM, 3 STEP | 83 / 84 / 85 | FX1 parameter 1 / 2 (by type) / mix |
| 17-29 | M1 levels: CV, CV1, CV2, WAVE, CUT, VCA, FX1, FFM, FX2, FX3, custom 1-3 | 86 | FX1 type 0-5: hard clip, foldback, S-curve, triangle clip, shred, bit crusher |
| 30, 31, 33 / 34 / 35-47 | M2 parameters / mode / levels | 87-90 / 91 / 92 | FX2 parameters (by type) / mix / type 0-4 |
| 48-50 / 51 / 52-63, 65 | M3 parameters / mode / levels | 93-96 / 97 / 98 | FX3 parameters (by type) / mix / type 0-4 |
| | | 99-102 | sequencer length, division, probability, swing (the sliders) |

Values out of range on a type or mode CC are ignored. CC 0 and 32 are not handled (no bank select); FX3 parameter 2
does nothing for ping pong (the manual's EMPTY slider). The editor sends a modulator's parameter CCs for the mode the
preset has, and the FX parameter CCs for the selected type (the unit routes them so). Values without a CC (custom
targets, sync types, step levels, the notes, mod source amounts, pitch wheel, the length) go with the whole preset:
Store. The unit takes CCs with CC IN enabled (global settings).

## Editor

- One object, Preset, on seven tabs laid out as the panel (the user, 2026-12-07): Panel (the seven stored knobs as
  knobs; both envelopes and the SET page as faders; legato, glide mode), M1-M3 (mode, sync, the mode's three sliders,
  the 13 destination levels, the three custom targets with the unit's names, the 32 step levels as a step grid), FX
  (FX1 as its six algorithms, FX2 / FX3 showing the selected type's sliders), Sequencer (LENG, DVS, PROB, SWI, BPM;
  the 32 notes as a step grid), Mod sources (mod wheel, velocity, aftertouch, key track and CC2 on all 40 targets in
  the unit's list order: FUN_080BB084 maps that order to the preset's; pitch wheel), Other (the slot, the page
  positions DEST / LVL and the sequencer's step sliders, the fields of older firmware: kept as read).
- Custom targets: the 32 values of ModulatorDestination with the unit's texts ("VCF LP RES - RES"); a modulator's
  "next" targets are the next modulator's (M1 -> M2, M2 -> M3, M3 -> M1: FUN_0802977C).
- Name: a text box of 7 characters, the SAVE page's set (capitals, 1-9, 0, / - + % * . ? _ and space).
- Presets: 4 banks of 64; Edit reads one (08 / 0A); Store writes the editor's preset to a slot (0B with the slot as
  id; the unit answers 0C). Read names reads a bank (64 requests). Factory names (A, B, D and C 1-31; C 32-64 are
  INITIAL) are in `FACTORY_NAMES` (the firmware's tables at 0x081000A0 / 0x081200A0).
- Branch Library: the complete dump asks for the 256 presets one by one (as Dreadbox's preset manager backs up), in
  four bank entries; each reply is recognised by its slot.
- Translator (family `dreadbox-typhon`): VCOs, filter and its envelope, amp envelope, glide, legato, the first LFO
  modulator with its pitch and cutoff depths, distortion, chorus / flanger / phaser, delay or reverb; the whole
  preset in `extra`.
- Demo mode: `simulate()` (256 presets named as the factory ones, requests, stores with the unit's import rules).

## Checked in an emulator of the firmware (no unit)

`tools/dreadbox/typhon_cases.mjs` writes the editor's presets; `tools/dreadbox/typhon_check.py` runs the 4.2.1 code in
Unicorn (Cortex-M): each payload through pb_decode (every value the editor set found at the offset the firmware's own
descriptors give, every has_ flag and repeated count right: 856 values in the full case), back through pb_encode (the
same bytes), and through the import handler FUN_0804F3EC (saved or refused). Six presets (every field, sparse, only
the id, the editor's new preset, a random complete one, an old key track list) and 561 presets with one field or
message left out of the new preset (and old forms instead of new): the unit's verdict equals the editor's
`importIssues` in every case. Results: `re/typhon/check_result.json`.

Tests: `tests/dreadbox-typhon.test.js`.

## Generator (queue row 61)

`GENERATOR` in the editor. Parts as the editor's cards: Analog, Envelopes, SET, M1-M3 (mode, sliders, destinations,
custom targets, step levels), FX1-FX3, Sequencer (LENG, DVS, PROB, SWI, the 32 steps), Mod wheel, Velocity,
Aftertouch, Key track, CC2, Pitch wheel, Name. Left alone: the Other tab (slot, page positions, older-firmware fields)
and BPM (typed). No message loads a preset without storing it, so results go out as the changes, each as its CC
(`send: 'params'`); values without a CC (step levels, the sequencer's notes and length, mod source amounts, custom
targets, sync, pitch wheel range) are in the result (Edit, Store, Save) and heard once it is stored and loaded: the
page says so (`note`). The unit routes a modulator's three parameter CCs by its mode, CC 83 / 84 by FX1's algorithm,
87-90 / 93-96 by FX2 / FX3 type (FUN_0805114C, FUN_080AB9A8), so on the Generator page (`changeFrom`) a slider the mode
or type does not show sends nothing, and a mode or type change sends its CC, waits 20 ms (`pause`: the unit sets it
through a callback whose timing is not known), then every slider of the new mode or type. A brood of 16 takes about
35 ms; a morph step between two unlike presets is up to about 95 CCs (0.1 s at the DIN rate, a few ms over USB) plus
20 ms for each mode or type that changes.

Checked: `node tools/dreadbox/gen_check.mjs typhon [--seed=N]` (seeds 1, 7): 20 steps as the page sends them on a model
of the unit's CC routing, every shown value equal to the editor's after each (as plain CCs, 60-68 shown values would
have been wrong); the 20 presets as Store sends them through the 4.2.1 firmware in the emulator: 12 120 values in place,
encoded back equal, all taken by the import handler. No Typhon answered (a read request on every MIDI port). Tests:
`tests/generator-wave4.test.js`.

## Open

- A hardware check when a Typhon is connected: a read, a store, the CCs, and whether a stored preset that is the
  current one is heard at once (the import saves it; loading it on the unit is the sure way).
- On the unit: whether a mode or type CC switches at once (the Generator page waits 20 ms after one), and generated
  presets from the Generator page.
- The screen's own units for the sliders (LVL +-100, semitones, BPM divisions, times): the editor shows the CC
  value 0-127; the help text gives the manual's ranges.
- Global settings (MIDI channels, ports, CC / PC in and out, clock, control handling, preset preview, master tune)
  are set on the unit: no SysEx reaches them.
