# Sequential Circuits Prophet-T8

Eight-voice analog polysynth (1983): two oscillators per voice, the Prophet filter, filter and amplifier envelopes
with a second release, LFO-Mod, Poly-Mod and Pressure-Mod, a 76-key wooden keyboard with key-down and release velocity
and per-key pressure, Single / Double / Split / Unison, a sequencer, cassette storage; 128 programs (left L11-L88 =
0-63, right R11-R88 = 64-127), each linked to a program of the other side. Editor:
`js/devices/defs/sequential-prophet-t8.js` (catalog id `sequential-prophett8`). No unit: checked by running its own
OS in an emulator, not on hardware.

## Sources

- The 3.6 ROMs (`z:\firmwares\SCI Prophet T8 v3.6.zip`): MAIN (2764, the Z80 "Main" processor: keyboard, panel,
  MIDI, programs) and an MSB / LSB pair of 2732s (the Z8002 "Final" processor: the voices). In `re/sequential/
  prophet-t8/fw/`: `t8main36.bin`, `t8final36.bin` (the pair interleaved, MSB first). Headless Ghidra listing of the
  Z80 side `re/sequential/prophet-t8/t8.lst`; no Z8000 disassembler is available. (The firmware catalog guesses the
  CPU as 6800 / 6502: it is a Z80 and a Z8002.)
- Sequential's "Prophet-T8 MIDI Implementation" (document MIDI-9, January 1983, from the Wayback Machine copy of
  users.skynet.be/aemit/seq/t8.html): the program bit map. The Operation Manual (CM1008B) and Technical Manual
  (TM1008A) from archive.org: the controls, the processors, the software levels (3.5 adds MIDI clocking of the
  sequencer and channel select; 3.6 fixes Mono mode). The MIDIGUIDE (MG 1008) they cite was not found.

## MIDI (the Z80's parser 0x1324; SysEx 0x1525)

| Message | Meaning |
|---|---|
| `F0 01 00 pp F7` | request program pp (0-127) |
| `F0 01 03 pp <64 nibbles> F7` | a program dump (each byte as its low nibble, then its high nibble); sent on request or RECORD + 2, and stored into program pp when received (0x2000 + 32 pp, 0x4000 + 32 (pp - 64) for the right side) |
| `F0 01 07 nn <4 nibbles> F7` | a word of a table the Final processor reads (0xE5A0 + 2 nn; C5A0 on its side): the temperament (not edited: its size is in the Z8002 code) |
| `F0 01 7F F7` | clears two flags (0x6133 bits 6 / 7) |
| Note on / off | keys 0-75 = MIDI notes 33-108 (in: note - 33, 0x1483; out: key + 33, 0x0C3A) |
| Channel pressure, pitch bend | played; per voice in Mono mode |
| Program change | 0-63 left, 64-127 right; taken only after RECORD + 1 on the panel (off at power-up) |
| CC 1, 64, 122, 124-127 | mod wheel (when enabled), sustain, local control, omni off / on, mono, poly |
| F8, FA, FC | the sequencer's clock, start, stop (3.5 and later) |
| F6 | tune (0x1EA9) |

No parameter changes over MIDI: the editor stores a program and selects it (Send writes R88).

## The program (32 bytes)

MIDI-9's bit map, every bit owned once: bit 7 of each byte a switch, bits 0-4 / 0-5 / 0-6 a knob; bit 6 of some
bytes carries three spread values, most significant first: the split key (S7-S0 in bytes 01, 02, 03, 06, 08, 0B, 10,
12: the key number 0-75), the program volume (P3-P0 in 15-18) and the link program (L5-L0 in 19, 1B-1F). Unused bits
(MIDI-9's x): 04.6, 06.5, 10.5, 12.5, 13.5, 13.6, 19.5, 1B.5-1F.5.

On a program change the Z80 expands the program (0x1E56) into the table the Final processor plays (left 0xE000-0xE07F,
right 0xE080-0xE0FF): knob byte b becomes the 16-bit word at +2b (7-bit knobs << 7, 6-bit << 6, 5-bit << 2), the
switches packed bits at +0x40-0x44. Four knobs are bipolar there: Poly-Mod Filter Env (v - 64), Pressure amount
((v - 64) / 2), the velocity Filter and Amp Env Peak (2 v - 64): the editor shows them around those centres. The
filter's own envelope amount is not bipolar.

## Editor

- Program: every knob and switch in the panel's sections (Oscillator A / B, Mixer, Filter and its envelope, Amplifier
  envelope, Velocity, LFO-Mod, Poly-Mod, Pressure-Mod, Keyboard), the split key as a note, the link program as a
  program list, the program volume; no names (the T8 has none). Send writes R88 and selects it; 128 slots in two banks
  (L, R) with Edit, Store, Play; the Branch Library's complete dump (all 128).
- Translator (family `sequential-prophet-t8`): both oscillators, noise, sync, filter and envelopes, LFO, glide,
  unison, the program volume as the level; the whole program in `extra`.

## Checked in an emulator of its OS (no unit)

`tools/sequential/t8_board.mjs` runs the MAIN ROM on a Z80 with the 2651 USART at C000-C007 on NMI and a fixed RST
38h timer. The Final processor is not run; what the Z80 needs from it is modelled: at reset it waits for E054 bit 5,
then copies 268 bytes from E780 to 6680 and runs them (its setup: the MIDI rings, the 2651's mode), which the Final
processor puts there from its ROM (bytes 0x13E2-0x14ED of the interleaved pair); and the six handshake flags the Z80
sets and waits to see cleared (E054 bits 0, 1, 3, 5, E055 bits 1, 2, E061 bit 4: every such loop in the ROM) are
cleared shortly after. `node tools/sequential/check_t8.mjs MAIN FINAL`: ten programs stored by the editor land in
their slots byte for byte and are answered with the editor's own messages; program changes on both sides expand
their programs; each of the 67 controls set alone changes only its own place in that table (a knob its word, a
switch the switch bits, the spread values no knob word), the bipolar knobs giving 0 at their centres. Results:
`re/sequential/prophet-t8/check.json`; a short version in `tests/sequential-prophet-t8.test.js`.

## Open

- The temperament message (`F0 01 07`): its table's size and units.
- A hardware check when a Prophet-T8 is connected.
