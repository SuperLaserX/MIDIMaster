# Sequential Circuits Prophet-T8

Eight-voice analog polysynth (1983): two oscillators per voice, the Prophet filter, filter and amplifier envelopes
with a second release, LFO-Mod, Poly-Mod and Pressure-Mod, a 76-key wooden keyboard with key-down and release velocity
and per-key pressure, Single / Double / Split / Unison, a sequencer, cassette storage; 128 programs (left L11-L88 =
0-63, right R11-R88 = 64-127), each linked to a program of the other side. Editor:
`js/devices/defs/sequential-prophet-t8.js` (catalog id `sequential-prophett8`). No unit: checked by running its own
code (the Main processor's OS and the Final processor's program) in emulators, not on hardware.

## Sources

- The 3.6 ROMs (`z:\firmwares\SCI Prophet T8 v3.6.zip`): MAIN (2764, the Z80 "Main" processor: keyboard, panel,
  MIDI, programs) and an MSB / LSB pair of 2732s (the Z8002 "Final" processor: the voices). In `re/sequential/
  prophet-t8/fw/`: `t8main36.bin`, `t8final36.bin` (the pair interleaved, MSB first). Headless Ghidra listing of the
  Z80 side `re/sequential/prophet-t8/t8.lst`; the Final processor's listing `re/sequential/prophet-t8/final.lst`,
  made with the Z8000 disassembler written for it (below). (The firmware catalog guesses the CPU as 6800 / 6502: it
  is a Z80 and a Z8002.)
- Sequential's "Prophet-T8 MIDI Implementation" (document MIDI-9, January 1983, from the Wayback Machine copy of
  users.skynet.be/aemit/seq/t8.html): the program bit map. The Operation Manual (CM1008B) and Technical Manual
  (TM1008A) from archive.org: the controls, the processors, the DAC (14 bits, 10.666 V), the 0.98 kHz interrupt
  clock, the software levels (3.5 adds MIDI clocking of the sequencer and channel select; 3.6 fixes Mono mode). The
  Operation Manual's contents list a MIDI section with "TEMPERMENT", but its pages are not in the scan; the MIDIGUIDE
  (MG 1008) the manuals cite was not found. So the temperament below is read from the code alone.
- Zilog's "Z8000 CPU Technical Manual" (January 1983, bitsavers; `re/sequential/prophet-t8/docs/z8000/`): the
  instruction encodings, operations and flags, interrupts and the program status area, for the tools below.

## Tools

- `tools/sequential/z8000_dis.mjs`: a disassembler for the non-segmented Z8000 (Z8002), from the manual's instruction
  formats and op code map (appendix C). `decode` / `format` / `follow` (recursive descent); as a CLI:
  `node tools/sequential/z8000_dis.mjs re/sequential/prophet-t8/fw/t8final36.bin --psa 1e00 --follow 6` lists every
  instruction reached from the reset, trap and interrupt entries (PSAP 0x1E00: reset 0x0006, NMI 0x1622 (the
  diagnostics), NVI 0x0ADC (the 0.98 kHz interrupt)); 1189 instructions, all decoded, with sensible flow. The
  envelope routines are called through pointers in each voice (0x0B5C `CALL @R10`): add 0F76, 1168, 0E6A, 0E26, 0EA6,
  0E6C, 0FBC, 0F78, 0FF8, 0FBE to `--follow` (as `final.lst` does).
- `tools/sequential/z8000_emu.mjs`: a Z8002 core executing what the disassembler decodes (system mode; no TR*, CPS*,
  block I/O or EPU instructions, which the T8 never uses).
- `tools/sequential/t8_board.mjs`: both processors in lockstep at 6 MHz (below).

## MIDI (the Z80's parser 0x1324; SysEx 0x1525)

| Message | Meaning |
|---|---|
| `F0 01 00 pp F7` | request program pp (0-127) |
| `F0 01 03 pp <64 nibbles> F7` | a program dump (each byte as its low nibble, then its high nibble); sent on request or RECORD + 2, and stored into program pp when received (0x2000 + 32 pp, 0x4000 + 32 (pp - 64) for the right side) |
| `F0 01 07 nn <4 nibbles> F7` | temperament entry nn (0-11 = C-B): a signed 16-bit value, least significant nibble first (below) |
| `F0 01 7F F7` | clears two flags (0x6133 bits 6 / 7) |
| Note on / off | keys 0-75 = MIDI notes 33-108 (in: note - 33, 0x1483; out: key + 33, 0x0C3A) |
| Channel pressure, pitch bend | played; per voice in Mono mode |
| Program change | 0-63 left, 64-127 right; taken only after RECORD + 1 on the panel (off at power-up) |
| CC 1, 64, 122, 124-127 | mod wheel (when enabled), sustain, local control, omni off / on, mono, poly |
| F8, FA, FC | the sequencer's clock, start, stop (3.5 and later) |
| F6 | tune (0x1EA9) |

No parameter changes over MIDI: the editor stores a program and selects it (Send writes R88). No request or dump of the
temperament: the SysEx parser takes only 00, 03, 07 and 7F, and the T8 sends only program dumps.

## The program (32 bytes)

MIDI-9's bit map, every bit owned once: bit 7 of each byte a switch, bits 0-4 / 0-5 / 0-6 a knob; bit 6 of some
bytes carries three spread values, most significant first: the split key (S7-S0 in bytes 01, 02, 03, 06, 08, 0B, 10,
12: the key number 0-75), the program volume (P3-P0 in 15-18) and the link program (L5-L0 in 19, 1B-1F). Unused bits
(MIDI-9's x): 04.6, 06.5, 10.5, 12.5, 13.5, 13.6, 19.5, 1B.5-1F.5.

On a program change the Z80 expands the program (0x1E56) into the table the Final processor plays (left 0xE000-0xE047,
right 0xE080-0xE0C7; the rest of each 128 bytes is the Final processor's own): knob byte b becomes the 16-bit word at
+2b (7-bit knobs << 7, the frequency knobs << 7 (a semitone each), others scaled to their width), the switches packed
bits at +0x40-0x44. Four knobs are bipolar there: Poly-Mod Filter Env (v - 64), Pressure amount ((v - 64) / 2), the
velocity Filter and Amp Env Peak (2 v - 64): the editor shows them around those centres. The filter's own envelope
amount is not bipolar.

## The temperament (F0 01 07)

Twelve signed 16-bit values, one per pitch class, C = entry 0 to B = entry 11, in 1/128 of a semitone (0.78 cents),
the same in every octave. From the code (addresses of the 3.6 ROMs; the Final processor's in its own space):

- Main (Z80), 0x153B-0x1596: nn is doubled and added to the low byte of 0xE5A0 only (`ADD A,L`), then the four
  nibbles go in as two bytes, low nibble first (`RRD`), at 0xE5A0 + 2 nn and + 2 nn + 1: the value's low byte first.
- Common RAM: the Z80's E000-EFFF is the Final processor's C000-CFFF byte for byte; the Z8002 is big-endian, so it
  reads the Z80's low byte as its high byte (as with the voice blocks: the Z80 writes a key at E236, the Z8002 takes
  bits 8-14 of the word at C236).
- Final (Z8002), when a key starts a voice (the background loop 0x0106-0x0438, for a voice whose word +0x38 has bit 15
  set by the Z80): R6 = key << 7 (0x0134-0x0140: the key number 0-75, A = 0); 0x0182-0x01A4: R2 = R6 + 0x480 (9
  semitones), its octave from the table at 0x14EE (multiples of 0x600 = 12 semitones), so R3 = 2 ((key + 9) mod 12),
  `LD R2,0xC5A0(R3)`, `EXB RH2,RL2` (the Z80's byte order): the entry of the key's pitch class, kept at C076; 0x01AA
  adds it to oscillator A's tuning bias (0x043C: the tune routine's per-octave correction, interpolated per note) into
  C124; 0x01D4-0x01EA adds it to oscillator B's when Osc B's Keyboard switch is on (bit 3 of the program word +0x42),
  into C126; 0x041C-0x042E copies these into the voice's words +4 / +6.
- The 0.98 kHz interrupt (NVI 0x0ADC, every third tick) makes each voice's CVs (0x0BF0): oscillator A = the key
  pitch (glided, +0) + word +4 + the frequency knob word, ... (0x0C3A-0x0C74), held to 0-0x3FFF (0x0DFE-0x0E18:
  the 14-bit DAC), and sends the block of 59 CVs to the DAC's FIFO at 0x4000 (0x0AF6). The pitch side is 128 CV steps
  a semitone (keys << 7, frequency knobs << 7), so one step of the temperament is 1/128 semitone; the tune routine
  corrects each oscillator to that scale by its bias tables, so the cents of a step are nominal. Beyond +-16383 every
  note's CV sits at 0x3FFF or at its floor.
- The filter's keyboard tracking takes the key pitch without the temperament. A change applies from the next note a
  voice starts; sounding voices keep theirs.
- At power-on the Final processor clears C000-C7FF (0x0010-0x0048): equal temperament. Nothing else writes C5A0-C5B7
  (no other reference in either ROM), so a temperament stays until power-off; a TUNE keeps it.
- Entries 12-127 (the editor never sends them): 12-47 land at 0xE5B8-0xE5FF, which neither processor reads; 48-127
  wrap to 0xE500-0xE59F, the oscillator tuning tables of voices 6-8 (C4F0-C583 hold the 16 oscillators' tables, 0x18
  bytes each), detuning those voices until the next TUNE.

## Editor

- Program: every knob and switch in the panel's sections (Oscillator A / B, Mixer, Filter and its envelope, Amplifier
  envelope, Velocity, LFO-Mod, Poly-Mod, Pressure-Mod, Keyboard), the split key as a note, the link program as a
  program list, the program volume; no names (the T8 has none). Send writes R88 and selects it; 128 slots in two banks
  (L, R) with Edit, Store, Play; the Branch Library's complete dump (all 128).
- Temperament: the 12 entries C-B as typed values in 1/128 semitone with their cents shown; each change is sent at once
  (one F0 01 07 message), Send all 12; presets (editor conveniences, not in the T8): Equal, Just (C), Pythagorean
  (C), Meantone (C), Werckmeister III. It cannot be read back (no request or dump) and is not part of the complete
  dump; .syx export / import as the 12 messages.
- Translators: the program (family `sequential-prophet-t8`): both oscillators, noise, sync, filter and envelopes,
  LFO, glide, unison, the program volume as the level; the whole program in `extra`. The temperament: kind `tuning`
  (as the Yamaha micro tunings), each key's pitch in cents; another model's tuning comes in from its octave C3-B3,
  and DX7II / TX81Z micro tunings load into it (`patchKinds`); the whole temperament in `extra`.

## Checked in emulators of its own code (no unit)

`tools/sequential/t8_board.mjs` runs the MAIN ROM on a Z80 (the 2651 USART at C000-C007 on NMI, a fixed RST 38h timer)
and the Final processor's ROM on the Z8002 core, in lockstep at 6 MHz, sharing the common RAM; the Final processor
has its ROM, its RAM, the DAC's FIFO (4000-7FFF, the CV blocks kept), the tune latch (8000), the 8253 ports and the
0.98 kHz NVI. Its tune routine (0x07F6: it measures every oscillator and filter through the 8253 and the MI pin) needs
the analog voices, so the board skips it after half a second; its bias tables stay 0 (the theoretical CVs).
Everything else is the ROMs' own code: the Final processor's start (clearing its RAM, handing the Z80 its start-up
code 0x1362-0x14ED at C700, raising E054 bit 5), every handshake flag the Z80 sets and waits on (cleared by the Final
processor's code), the voices. (Without the Final ROM the board models those flags as before.)

`node tools/sequential/check_t8.mjs MAIN FINAL [OUT]`:
- ten programs stored by the editor land in their slots byte for byte and are answered with the editor's own
  messages; program changes on both sides expand their programs; each of the 67 controls set alone changes only its
  own place in that table (a knob its word, a switch the switch bits, the spread values no knob word), the bipolar
  knobs giving 0 at their centres;
- temperament (13 checks): a fresh start is equal temperament; each entry's message from the editor lands at 0xE5A0 +
  2 nn as the editor's own bytes; every key, MIDI 33-108, starts a voice whose oscillator A and B CVs (in the block
  the Final processor sends to the DAC) are the equal-temperament ones plus its pitch class's entry (C = entry 0,
  values -1000 to 999, negatives included), a semitone being 128 CV steps; with Osc B's Keyboard switch off only
  oscillator A moves; +16383 holds the CVs at 0x3FFF, -16383 at the lowest CV; each preset sent with Send all 12
  is in RAM as the editor's bytes and G plays its cents; power-on clears it; entries 12 and 48 land at 0xE5B8 and
  0xE500.
Results: `re/sequential/prophet-t8/check.json`; a short version in `tests/sequential-prophet-t8.test.js` (with the
disassembler on the Final processor's own instructions and the Z8002 core).

## Open

- A hardware check when a Prophet-T8 is connected (the oscillators' real scale: the cents of one temperament step).
