# Dreadbox Typhon: handoff (queue row 33)

**Done 2026-12-08: FULL.** The device doc is `docs/devices/dreadbox-typhon.md`; this file keeps the working notes.

Started 2026-12-08. No unit connected. Everything comes from the 4.2.1 updater package and the user's manual;
nothing was run.

## Sources (nothing run)

- `z:\firmwares\Dreadbox\Typhon\Typhon-Updater-4.2.1-windows.zip` -> `re/typhon/pkg/` (the NSIS installer and the
  release notes PDF); the installer opened with 7-Zip -> `re/typhon/nsis/app-64.7z` -> `re/typhon/app/` (Electron);
  `resources/app.asar` read with a small Python reader -> `re/typhon/asar/` (the updater's source, MIT, Dreadbox).
- `re/typhon/app/resources/static/`: `preset.proto` (the official preset schema), `typhon1.syx` / `typhon2.syx` (the
  4.2.1 firmware for the two hardware revisions: the unit answers the connection request with 01 = codec 1 or
  0E = codec 2, typhonUSB.js), `firmware.sys` / `firmware2.sys` (not used by the updater: an older build).
- The user's manual (firmware 3, Dec 2020): `re/typhon/manual/typhon-manual-shopify.pdf`, text in `shopify.txt`
  (pdftotext -layout).

## Preset protocol (asar/src/typhonMIDI.js, typhonUSB.js, common.js, preset_helper.js)

- Prefix `F0 00 21 35 00 04` (product 04), command byte at 6: 00 connection request (01 / 0E acked), 02-07 firmware
  update, **08 preset export request** (`F0 00 21 35 00 04 08 n0 n1 n2 n3 F7`, the preset number 0-255 as a 16-bit
  value in nibbles, low first), 09 nacked, **0A preset export** (the reply), **0B preset import** (write),
  0C import succeeded, 0D failed.
- A preset message: `F0 00 21 35 00 04 0A|0B <protobuf as nibbles, low first> F7` (no CRC). The updater's backup asks
  for 0..255 in turn (10 s timeout each), saves each reply with byte 6 changed to 0B, and restores by sending those
  (waiting for a reply, 0.5 s apart). Preset files are 1600-15000 bytes.
- Transport: the updater talks to the unit over DIN MIDI (a port whose name contains "Typhon") or over the USB
  serial port (VID 0483, 115200 baud, the same SysEx bytes). Firmware 4.x also has USB MIDI ("PORT CONFIG": inputs /
  outputs USB, MIDI, USB + MIDI).

## Firmware images

Each file is one SysEx message `F0 00 21 35 00 04 05 <nibbles, low first> F7`; the first byte decoded is a header
(a checksum?), the rest is the image. **The images are linked at 0x08020200** (the reset vector 0x080xxxxx points at
`ldr sp` at that base; 465 / 671 string pointers fit there against 137 at 0x08020000). Decoded:
- `re/typhon/typhon1_img.bin` (4.2.1, codec 1, 1 572 352 bytes), `typhon2_img.bin` (codec 2, same layout),
  `typhon_old_img.bin` (firmware.sys, older).
- The first Ghidra project (`re/typhon/ghidra`, `main.c`) used base 0x08020000 and the old image: wrong, ignore it.
  `re/typhon/ghidra421` is the 4.2.1 image at 0x08020200 (TySetup.java / TyDump.java; decompile `typhon421.c`).

nanopb 0.4.5 descriptors (`tools/dreadbox/typhon_desc.py`, output `re/typhon/desc1.txt`): 20 messages, exactly
preset.proto: Preset 0x080C6F3C (22 fields), ModulatorPreset 23 fields (incl. the old rate fields 4 / 7), Fx3 26,
Sequencer 14, GenericDestinationLevels 40. Repeated: step_sequencer_levels and note_settings up to **64**; name
buffer **20** bytes (19 characters). The old image lacks tags 22-26 (it predates the proto).

Factory presets: two tables of 128 C structs (832 bytes, name at +2, 8 bytes) at 0x081000A0 and 0x081200A0:
banks A-D, `re/typhon/factory_names.json` (A, B and D are all named; C 1-31 are named, C 32-64 are INITIAL).

## The panel (manual)

- Left side, 8 knobs: WAVE (VCO wave morph, `vcos.input_waveform`, CC 5), TUNE 2 (`vcos.input_offset`, CC 6),
  CUT OFF (`vcf.input_cutoff`, CC 4), RESON (`vcos.input_resonance`, CC 3), EG LEVEL (`vcf.input_envelope_level`,
  CC 33), FILTER TIME (`vcf_eg.input_time`, CC 31), AMP TIME (`vca_eg.input_time`, CC 38), VOLUME (global, not stored).
  The FILTER EG / AMP EG button: the 5 sliders edit that ADSR (SHIFT picks filter or amp).
- 128x64 OLED, encoder (pages M1, M2, M3, FX1, FX2, FX3, SET), 5 sliders, SHIFT (next to the sliders), LOAD, SAVE,
  BACK (= sequencer play), SQNCR.
- Modulator pages: sliders 1-3 = the mode's three controls (LFO: RATE, WAVE, FADE; ENV: A, D/R, S; RANDOM: RATE, LAG,
  PROB; STEP: #, STEP, ->LVL), 4 DEST (CV, CV1, CV2, WAVE, CUT, VCA, FX1, FFM, FX2, FX3, custom 1-3), 5 LVL (+-100;
  semitones 0-0.9 then 1-24 for CV destinations). MODE = SHIFT.
- FX1: HP CUT, HP RES, GAIN, LVL, MIX (types: hard clip, foldback, S-curve, triangle clip, shred, bit crusher).
  FX2: DEPTH, SPD, WIDTH, FEED, MIX (chorus, ensemble, flanger; phaser SPD WIDTH FEED; pitch shifter SEMI L, SEMI R,
  DAMP, FEED). FX3: L, R, FEED, DAMP, MIX (delay; ping pong TIME, -, FEED; reverbs PRE, SIZE, FEED; cloud TUNE, SIZE,
  FEED, GRAIN).
- SET: VCO GLIDE, VCO LVL, VCF TRACK, VCF FFM, VCA LVL; LEGATO button.
- SQNCR: STEP, OCV, NOTE, GATE (0 REST, 100 TIE), VEL; with SHIFT LENG, DVS, PROB, SWI; encoder = BPM. 32 steps.
- MENU: custom targets, sync options (M1-M3 free / key / bpm / bpm key, FX3 free / bpm), mod wheel, velocity,
  aftertouch, key track, CC2 (40 targets, 0-100 each), pitch wheel (1-12), MIDI CC (enable, CC2 target,
  overriding / additive, list), global settings.
- CC list (firmware 4.2.1 screen text, "LIST OF CC'S"): 1 mod wheel, 2 CC2, 3 resonance, 4 cutoff, 5 waveshape,
  6 OSC2 offset, 7 glide, 8 VCO level, 9 filter tracking, 11 filter FM, 12 FX1 HP cutoff, 13 FX1 HP resonance,
  14-15 FX1 parameter 1-2, 16 FX1 mix, 17-19 FX2 parameter 1-3, 20 FX2 feed, 21 FX2 mix, 22-23 FX3 parameter 1-2,
  24 FX3 feed, 25 FX3 parameter 4, 26 FX3 mix, 27-30 filter EG ADSR, 31 filter EG time, 33 filter EG level,
  34-37 VCA EG ADSR, 38 VCA EG time, 39 preset volume, 40-55 M1 (parameter 1-3, CV, CV1, CV2, wave, cutoff, VCA,
  FX1, FFM, FX2, FX3 levels, custom 1-3 levels), 56-63 and 65-72 M2 (64 is the sustain pedal), 73-88 M3, 89 seq
  length, 90 seq division, 91 seq probability, 92 seq swing, 93-95 M1-M3 mode, 96-98 FX1-FX3 type.

## Editor code so far (2026-12-08)

- `js/devices/defs/dreadbox-typhon-preset.js`: schema, fixed layout (4134 bytes), protobuf encode / decode (tag
  order, packed repeated floats, defaults for absent fields), frames (08 request, 0A / 0B, frameSlot), FACTORY_NAMES,
  slotName.
- `js/devices/defs/dreadbox-typhon.js`: Panel (7 knobs, both envelopes as faders, SET + legato + glide mode), M1-M3
  (mode, sync, the mode's 3 sliders shown by mode, 13 destination levels, 3 custom targets with the unit's names,
  32 step levels as a step grid), FX (FX1 6 algorithms over type + distortion_type, FX2 / FX3 per type), Sequencer
  (LENG, DVS, PROB, SWI, BPM, 32 steps as a step grid), Mod sources (5 x 40 targets in the unit's list order, pitch
  wheel). CCs from the 4.2.1 CC list. Slots: 4 banks x 64, fetch by 08, store by 0B (id = slot). fullDump: 256 steps
  by label/bytes with bank entries. Simulator. Registered (registry.js, catalog-extra.js). NOT yet: levels.js, docs
  page, README/STATUS regeneration, CRLF.
- `js/devices/defs/dreadbox-typhon-translate.js`: translator.
- `tests/dreadbox-typhon.test.js`: 10 tests, all pass.
- `tools/dreadbox/typhon_cases.mjs` + `typhon_check.py`: the firmware's pb_decode (0x080BFF6C) and pb_encode
  (0x080BF008) in Unicorn: all 856 values at the descriptor offsets, has_ flags and counts right, encode byte-equal
  (3 cases). Run: `node tools/dreadbox/typhon_cases.mjs re/typhon/check_cases.json` then
  `python -I tools/dreadbox/typhon_check.py re/typhon/typhon1_img.bin re/typhon/desc1.json re/typhon/check_cases.json re/typhon/check_result.json`.

Firmware facts found: the target list order (FUN_080bb084 maps the unit's 40-target index to GenericDestinationLevels;
FUN_0802977c gives the custom targets' short names; a modulator's "next" customs are M1->M2, M2->M3, M3->M1); reply
constants F0 00 21 35 00 04 0D F7 (0x080EB0E8), 09 F7 (0x080EB0F0), 0C F7 (0x080F5F8C); the export builder
FUN_080bb8b8 converts the internal preset to the nanopb struct and calls pb_encode (0x080BBEFC); the decode task loop
FUN_08029148 calls pb_decode then a callback object (*(r10+0x798)).

## Finished (2026-12-08)

- Ghidra (`re/typhon/ghidraq`, `ghscripts/TyMake.java`): CC handler FUN_0805114C (value/127; mode, FX type, legato,
  glide mode values; FX parameter CCs by type), MIDI dispatcher 0x0805B6E4 (120 / 123; no bank select), import handler
  FUN_0804F3EC (the rules in the doc), save FUN_080BB3C4.
- Import rules mirrored (`importIssues`, `complete`); the emulator runs the import handler: 6 presets and 561
  one-field-out presets, all verdicts equal.
- Editor layout checked in Chrome (demo mode): knobs, envelope / SET / FX rows, destination row, step grids.
- levels.js FULL, docs, README / STATUS regenerated, queue row 33 done.

## Open (conveniences)

- A hardware check when a Typhon is connected; the screen's own units for the sliders (the display code is C++ that
  Ghidra splits badly: the formatters near 0x0803D000-0x0803F800 use "%d", "%.1f", "/%d", "*%d").
