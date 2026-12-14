# Alesis Quadraverb Plus: MIDI implementation from the v2.03 firmware

Source: `Alesis_QuadraVerb+_Firmware_v2.03.zip` (`qv+v203.bin`, 64 KB, "QUADRAVERB Plus (C) 1989 ALESIS",
sticker 2-31-0009 QUADRAVERB V2.03 03/10/92); the same image is in `alesis_quadraverb_plus_gt.zip`, whose
notes say the v2 EPROM also runs in v1 Quadraverbs (the Plus is the Quadraverb with the v2 software) and
that its `_usemapped` files are the dumps in CPU order (the low address lines A0-A7 reversed, as
`tools/alesis/qv_unscramble.py` does). v2.00-2.02 are in the collection too. Editor:
`js/devices/defs/alesis-quadraverb-plus.js` on the family module `alesis-quadraverb-common.js`; tables
(`alesis-quadraverb-plus-fw.js`) from the same generator as the Quadraverb:

    python -I tools/alesis/quadraverb_fw.py "<v2.03 dump .bin>" > js/devices/defs/alesis-quadraverb-plus-fw.js

**Validated in an emulator of its OS, not on hardware** (no Quadraverb Plus is connected): the v2.03 and v2.02
firmware run from reset in an 8031 emulator against every message of the editor (see "Emulator check" below).
Everything in `alesis-quadraverb.md` holds (page engine, descriptors, SysEx, MIDI page); this file lists
what v2 changes. Addresses are in the v2.03 CPU image; the generator finds them from code patterns.

## What v2 changes

- Variables moved: current function 83C0, configuration 83C4, page variants 83B5 + function, page 83C2;
  page tree at 35E1 (walker 3578), page stubs `MOV 77h,#lo / MOV 76h,#hi / LJMP 3C51`, LCD output 4130.
- Eight configurations: the five of v1 plus RING→DL→REVERB, RESONATOR→DL→REV and SAMPLING. Same
  128-byte program and the same 90-program ROM bank address (D2FE, new contents).
- The bytes v1 left spare carry the new pages: SAMPLE START / LENGTH (18, 19, 0.00-1.55 seconds), SAMPLE
  PLAYBACK (1F), AUDIO TRIGGER SAMPLING (23), MIDI TRIGGER (24) with BASE / LOW LIMIT / HIGH LIMIT (26,
  30, 31), SPECTRUM SHIFT (42-43, 1-300 Hz), RESONATOR GATE MODE (25), RESONATOR 1-5 TUNE (4B-4F, -24 to
  +36 semitones), MASTER FEEDBACK (68), TAP NUMBER (69), RING MOD. OUTPUT MIX and DEL/REVERB INPUT MIX
  (78, 79), EQ PANNING / TREMOLO SPEED and DEPTH (7A, 7B), and more mix pages (DIRECT SIGNAL with
  tremolo and panning, RING MOD. / RESONATOR / SAMPLE PLAYBACK SIGNAL LEVEL). Byte 33 only holds a tap
  (below); 7C-7F are on no page (the editor keeps them as they are).
- Delay type 3 in 5BAND EQ→PCH→DLY is a multi-tap delay: the TAP x pages (descriptor byte 80h-84h, bit 7
  = indexed) edit 8380h + 5 × TAP NUMBER + k (6CA3): DELAY TIME (two bytes, 1-1500 ms), VOLUME, PANNING,
  FEEDBACK. The eight taps are kept in 40 program bytes listed at 147A (0D 18 19 1F 22 23 24 26 2A-43
  4A-4F); 13A5 swaps them with the work area when such a program is recalled and around an edit-buffer
  dump (C003 / C095), so dumps carry the taps in those bytes. The editor shows the taps as TAP n fields
  stored there; a change sends TAP NUMBER (opcode 01) and then the field.
- MOD TARGET groups 5 and up take the delay function's variant (16C2).
- SysEx: the same header (F0 00 00 0E 02) and opcodes 01-04 (receiver BC2F). New: F0 7E <ch> 01 (Sample
  Dump Standard header) resets a packet count; the first three 02 data packets (40, 40 and 12 words, each word
  from three MIDI bytes) are stored at 8700h (BC70). After the third, B86A writes the 92 words into the DSP
  registers at 0000h (header 01 01 00 01, then index, 00 and a 12-bit value for each, then a 12-byte trailer from
  ROM B8E8), the same register space opcode 04 writes. A factory loader like opcode 04, not a sample transfer and
  not user data (the unit never sends Sample Dump Standard messages); the editor does not send it (traced
  2026-12-01).
- A Quadraverb program is a Plus program (configurations 0-4 are the same pages); the definitions share
  the Head Library family `alesis-quadraverb`, and a dump in RING / RESONATOR / SAMPLING goes to the Plus
  when both are mapped (`prefer`).
- Alesis program 84 (FLASHBACK) holds LOW MID EQ FREQ 600, above its page's 500: the receiver stores
  dumps without checks, so the editor sends programs as they are.

## What the unit rewrites itself (v2)

Everything in `alesis-quadraverb.md` ("What the unit rewrites itself") holds (the MOD TARGET check is 16B0 here, with
groups up to 6: the down start is 5Fh; SAMPLING has no MOD targets and is not checked). Besides, found in the
emulator and the code, and made by the editor (`unit` in `alesis-quadraverb-plus.js`):

- The delay limits come from table 8269 (`DELAY_LIMITS`, compared with the image by the plan): RESONATOR→DL→REV
  720 / 320 / 320 ms, below its pages' 800 / 400 / 400. They apply to a whole program, the DELAY TYPE page and every
  other page edit (81B9 runs after each), not to the DELAY TIME pages themselves: a DELAY TIME of 800 is kept until
  the next edit of anything else.
- A delay type 3 outside 5BAND EQ→PCH→DLY becomes PING PONG (81C9).
- DELAY TYPE to MULTI TAP (1380): the work area gets the default taps (1452: each tap 125 ms, volume 50, panning 99,
  feedback 0), which a dump shows in the 40 tap bytes; from MULTI TAP to another type the 40 bytes get the values at
  142A (swapped in by 13A5: the earlier values of those bytes are not kept). The generator exports both tables
  (`TAP_DEFAULTS`, `TAP_RESET`).
- TAP x DELAY TIME: the unit keeps at most 1500 ms less the other seven taps (16-bit arithmetic: with the others
  above 1500 the stored value wraps, as the editor reproduces).
- While MULTI TAP is selected the edit buffer RAM holds the other values in the tap bytes (13A5 swaps them around a
  dump): only the dump shows the taps.

## Emulator check

`node tools/alesis/emu/check_editor.mjs quadraverbPlus quadraverbPlusv202` (about 30 s each; quick plan in
`tests/alesis-emu.test.js`): the CPU-order images `re/fx/alesis-quadraverb/cpu/qv+v203_cpu.bin` and `Qvpv202.bin` from
reset (RECALL ALL 70B1, SYSEX ENABLE ON through 7D37), the same plan as the Quadraverb (`alesis-quadraverb.md`):
requests, the 90 Alesis programs, 36 programs (every configuration with each type) sent whole, 3918 live edits at
both ends of every range (taps, resonators, ring modulator, sampling), 460 type switches, configurations, Rename,
Write, slot stores, names, Play with each program change mode and channel, 266 MIDI page settings and the page's
.syx, SYSEX ENABLE, the template, the complete dump sent back and equal, pacing, no receive overflow (the v2 ring is
4 KB, 8000-8FFF). 26 checks each, all equal. v2.02 equals v2.03 in everything checked (the same factory programs).

Found and fixed: the rewrites above (delay limits below the pages, every-page limit, MULTI TAP to and from, the tap
total), the configuration change sent before fitting, the MIDI page bytes and reset values (as the Quadraverb).

## Open

- A hardware check (validated in an emulator of its OS only).
- The sampler's own memory (the sampled audio in the DSP delay memory): no MIDI message carries it.
- The Quadraverb GT (model byte 07) is done on the same code: `alesis-quadraverb-gt.md`.

## Name box

Program name: 14 characters 20h-7Fh (EDIT NAME) as the HD44780 LCD (A00) shows them (5Ch the yen sign, 7Eh / 7Fh arrows); sent with the whole program. (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 62)

As the Quadraverb ([alesis-quadraverb.md](alesis-quadraverb.md)): configuration first and its own part, "Same
configuration only", TAP NUMBER left alone, results as the unit holds them. Tests: `tests/generator-wave5.test.js`.
