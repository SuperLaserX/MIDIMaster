# Dreadbox Nymphes

Six-voice analog synthesizer (one oscillator with sub and noise, 24 dB low-pass and 6 dB high-pass, two envelopes,
LFO 1 per voice, LFO 2, a digital reverb), 49 user and 49 factory presets, no display. MIDI over USB both ways; the
3.5 mm socket is MIDI IN only. Editor: `js/devices/defs/dreadbox-nymphes.js` (with `-preset.js` and `-translate.js`).
No unit was connected: checked in an emulator of its firmware (below), not on hardware.

## Sources

- Firmware 2.1: `z:\firmwares\Dreadbox\Nymphes\Nymphes-Firmware-Update-V2.1.zip` (unpacked into `re/nymphes/fw/`,
  nothing run). `nymphes_v2.1.syx` is one SysEx message `F0 00 21 35 00 06 05 0B 08 <nibbles> F7`: data as nibbles,
  low first, after three header nibbles; it decodes to a 628 292-byte STM32 image whose base is **0x08014000**
  (48 of 50 string pointers fit there, none at another base; vector table SP 0x20020000, reset 0x0808F171).
  `re/nymphes/nymphes_v2.1.bin`; headless Ghidra project `re/nymphes/ghidra`, every function in `re/nymphes/app.c`
  (scripts `re/nymphes/ghscripts`).
- Dreadbox: Owner's manual v2.0 (CC list, preset list, global settings, menu map; `re/nymphes/docs/`), "Nymphes V2
  Firmware Updates" and "V2.1 Firmware Update FIXES" (in the update zip).
- The preset schema `preset.proto` of jtpack/nymphes-osc (MIT) and the frame notes of KaiHiggs/nymphes-controller
  (`re/nymphes/docs/ref/`), both checked against the firmware below.

## Preset frame (`dreadbox-nymphes-preset.js`)

`F0 00 21 35 00 06 FF AA BB PP | CRC lo, CRC hi | payload nibbles, low first | F7`

| Byte | Meaning |
|---|---|
| FF | 00 load (decode, make it the current sound, nothing saved); 01 write to memory (the unit sends 01) |
| AA | 00 user, 01 factory |
| BB / PP | bank 1-7 (A-G), preset 1-7 |
| CRC | CRC-8, polynomial 0x31, init 0, over the payload bytes (table at 0x080A7B88) |
| payload | nanopb encoding of message `preset` (up to 0x7FD bytes) |

- Receiver (FUN_0802F6BC, a state machine after `F0 00 21 35`): `00`, `06`, then flag 0/1 or **02 = dump request**,
  page < 2, bank 1-7, preset 1-7, the CRC nibbles, the payload as nibble pairs with a running CRC.
  So the request is **`F0 00 21 35 00 06 02 F7`** (the V2.1 note's `F0 00 21 35 06 02 F7` lacks the 00). At F7
  (FUN_0802F8BC) the CRC must match.
- Completion (FUN_08033024): flag 00 decodes the payload (pb_decode FUN_0808459C, descriptor 0x0809EFB4) into a work
  area and applies it (FUN_0801D160); flag 01 writes the payload to flash slot bank*7+preset (user 0-48, factory
  49-97; 2 KB a slot: marker, length, payload, valid marker 0xAA) **without decoding or loading it**.
- Sender (FUN_0802E01C): `F0 00 21 35 00 06 01 page bank preset`, pb_encode FUN_080854C4 of the stored preset
  (0x3DC-byte structs), CRC, nibbles. The unit sends the preset it loads, and every preset (user, then factory) on
  the dump request.
- The payload's size varies: 1048 bytes (frame 2109) with the 16 optional fields absent, as Dreadbox's presets are;
  a negative chord note takes ten bytes, each optional reverb depth five.

The protobuf message (`preset.proto`) matches the firmware's nanopb descriptors at 0x0809EDEC-0x0809F078 (`basic_inputs` 28 fields, `chord_info` 6, `extra_lfo_2_parameters` 12 with 8 required,
`extra_modulation_parameters` 8 with 4 required, `preset` 22 all required): six blocks of 28 floats (main, LFO 2,
mod wheel, velocity, aftertouch... and reverb 4), LFO settings (4 enums), legato, voice mode, eight chords (root and
five notes, int32), the extra LFO 2 / modulation blocks, amp level. A 10-field message there is not a preset (the
global settings kept in flash; no MIDI reaches them).

## Values

- Every float is 0.0-1.0: the loader clamps it (FUN_0801D160), a CC sets value/127, and the unit sends
  round(value * 127) (FUN_080333C4: x 127.0, rounding half away from zero, 127 at most). The editor shows them as
  0-127 faders, a CC step each: a value set in the editor is exactly what that CC sets on the unit; values left alone
  keep their full precision (they are only rewritten when moved).
- Voice mode: the preset stores 0 POLY, 1 UNI A, 2 UNI B, **3 DUO, 4 TRI**, 5 MONO (protobuf `uni_3` / `uni_2`); the
  loader maps it to the panel order (3 -> 4, 4 -> 3) and CC 17 sends the panel order (0-5: POLY, UNI A, UNI B, TRI,
  DUO, MONO). The editor keeps the preset value and sends CC 17 in the panel order.
- LFO rate modes: 0 BPM, 1 LOW, 2 HIGH, 3 TRACK (anything else loads as BPM); key sync 1 = on.
- The 28 slider fields are the panel's two rows: fields 1-14 the lower labels (WAVE ... LFO WAVE), 15-28 the SHIFT
  labels (PW ... FADE); the loader gives slider s the objects s*100 (lower) and s*100+40 (upper).

## CCs (live edits)

Checked against the firmware's own tables: the CCs it sends on preset load (FUN_080345FC, CC -> parameter object)
joined to the protobuf fields through the loader; they match the manual's CC list.

| CC | Field | CC | Field |
|---|---|---|---|
| 3 | filter EG depth (cut_eg) | 70 | wave |
| 4 | tracking | 71 | resonance |
| 5 | glide | 72 / 73 / 84 / 85 | amp R / A / D / S |
| 7 | amp level | 74 | cutoff |
| 8 | filter LFO | 75-78 | reverb size, decay, filter, mix |
| 9-11 | level, sub, noise | 79 / 80 / 82 / 83 | filter EG A / D / S / R |
| 12-16 | PW, pitch LFO, pitch EG, detune, chord | 81 | HPF |
| 17 | play mode (panel order) | 68 | legato: 0 / 127, as the unit sends it on a preset load |
| 18-21 | LFO 1 rate, wave, delay, fade | 22 / 23, 28 / 29 | LFO 1 / LFO 2 rate mode, key sync |
| 24-27 | LFO 2 rate, wave, delay, fade (`lfo_2` slots 13, 14, 27, 28) | 30 | modulation source 0-3 |

Modulation depths (FUN_08034BA4), for the source CC 30 selects (0 LFO 2, 1 mod wheel, 2 velocity, 3 aftertouch):
31-37 and 39-55 the depth on each slider (no 38), 56-59 on LFO 1 (for LFO 2 from `extra_lfo_2.lfo_1_*`), 60-63 on
LFO 2 (`extra_*.lfo_2_*`), 86-89 on the reverb (`extra_*.reverb_*`, the optional fields). The editor sends CC 30 then
the depth CC. The unit takes CCs with CC In on (Global settings 5); chords have no CC, so a chord change sends the
whole preset as a load frame. The CC receive path itself (a queued closure) was not run in the emulator.

## Editor

- One object, Preset, with six tabs: Panel (the 28 sliders, reverb, play and LFO modes, level), LFO 2, Mod wheel,
  Velocity, Aftertouch (the depths, laid out as the panel), Chords. Faders as the panel's slide potentiometers (the
  user, 2026-12-07): `control: 'fader'` (core/ui/controls.js `fader`), cards in the panel's sections with the SHIFT
  row above (VCA above VCF in Envelope).
- Presets: one dump request reads all 98 (USB); Edit loads one into the editor and the unit (a load frame); Store
  writes a user slot (a write frame; it does not load). Factory presets are read and loaded, not written from here
  (the unit lets a SysEx import replace them). Factory names from the manual's preset list; user presets have no
  names (no display, no name in the preset).
- A preset the unit sends (LOAD on the panel) is taken into the editor (`receive`).
- Branch Library: the complete dump is the one request (98 frames); each frame is an item (User A1 ... Factory G7).
- Translator (family `dreadbox-nymphes`): the oscillator (wave morph, PW, sub, noise), filter, envelopes, pitch
  modulation, LFOs, voice mode, glide, reverb; the whole preset in `extra`.
- Connection: USB both ways; over the 3.5 mm MIDI IN the editor sends but reads nothing (`link`).
- Demo mode: `simulate()` (98 demo presets, dump, load and write frames, CCs).

## Checked in an emulator of the firmware (no unit)

`tools/dreadbox/nymphes_cases.mjs` writes the editor's frames and payloads (every field with a value of its own,
with and without the optional fields, the init preset, a dumped preset); `tools/dreadbox/nymphes_check.py` runs the
2.1 code in Unicorn (Cortex-M): every frame through the receiver and its F7 check (accepted, the payload handed on
unchanged), each payload through pb_decode (every float field found in its own place; the integers where the loader
reads them: LFO settings 0x240-0x243, legato 0x244, voice mode 0x245, chords from 0x248) and back through pb_encode
(the same bytes as the editor's, 1048 / 1228 / 1308 bytes). Results: `re/nymphes/check/result.json`.

Tests: `tests/dreadbox-nymphes.test.js`.

## Generator (queue row 61)

`GENERATOR` in the editor. Parts as the panel's cards and tabs: Oscillator, Filter, Envelopes, LFO 1, LFO 2 (each LFO
with its rate range and key sync), Reverb, Play (play mode, legato, level), LFO 2 depths, Mod wheel, Velocity,
Aftertouch. Left alone: the chords (their notes are typed values: a child keeps the mother's). Sent as the editor sends:
the whole preset once (a load frame: heard at once, nothing saved), then each change as its CC (CC 30 before a depth)
when that is quicker, else the whole preset (`shorter: 'time'`). A brood of 16 takes about 12 ms; a morph step between
two unlike presets is 150-190 CCs (about 1 KB: 0.3 s at the DIN rate, a few ms over USB) against 2.1-2.3 KB whole.

Checked: `node tools/dreadbox/gen_check.mjs nymphes [--seed=N]` (seeds 1, 7): 20 generated presets (random, mix,
mutation, patch maker, morph steps there and back, a pad move, a four-corner morph, the init preset) sent as the page
sends them to the demo unit (2 whole, 18 as CCs), which then holds each byte for byte; each state through the 2.1
firmware in the emulator (receiver, pb_decode, pb_encode): accepted, encoded back equal. Found on the way: CC 68 went
as 0 / 1; it now goes as 0 / 127, as the unit sends it (the demo unit takes the LFO mode, key sync and legato CCs
too). No Nymphes was connected. Tests: `tests/generator-wave4.test.js`.

## Open

- A hardware check when a Nymphes is connected by USB: the dump, a load and a store, the CC receive path (legato's
  CC 68 value among them), and generated presets from the Generator page.
- Global settings (pitch wheel range, fine tune, slider mode, load preview, CC and program change in/out, channel,
  MPE) are set on the panel only: no MIDI message reaches them.
