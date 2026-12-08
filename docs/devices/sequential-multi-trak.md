# Sequential Circuits Multi-Trak

Six-voice analog synthesizer (1984): the Six-Trak's voice with a velocity-sensitive keyboard, a chorus, ten split /
stack settings and a four-sequence recorder; 100 programs (00-99), 40 parameters A0-D9. Editor:
`js/devices/defs/sequential-multi-trak.js` (catalog id `sequential-multitrak`). No unit: checked by running its own OS
in an emulator (below), not on hardware.

## Sources

- The 2.2 ROM (`z:\firmwares\Sequential Circuits Multi-Trak (2.2).zip`, 16 KB, Z80): `re/sequential/multi-trak/
  multitrak22.bin`, headless Ghidra listing `mt.lst`. Working notes: `docs/devices/sequential-multi-trak-handoff.md`.
- Trevor Blake, "The Sequential Circuits 615 Multi-Trak FAQ", edition 2.2 (vintagesynth.com MultiTrak.txt): the 40
  parameters A0-D9, the MIDI modes and panel MIDI functions, the Six-Trak conversion table.

## SysEx (receiver 0x314F, sender 0x3331 / 0x334E)

After `F0 01`: `00 pp F7` asks, the unit answers `09 pp <data> F7`; the same sent to it stores. Each data byte travels
as two: **the low nibble, then the high nibble shifted right by one** (received as `b1 | (b2 << 1)`).

| pp | Data |
|---|---|
| 00-99 | program pp: 19 bytes at 0x4500 + 19 * pp |
| 0x64 | all programs and the stacks: 2020 bytes from 0x4500 |
| 0x78 | the stacks (split / stack settings): 120 bytes at 0x4C6C |
| 0x7F | all sequences: 6630 bytes at 0x4E1A |
| 0x7E | one sequence (a length first) |

`7B ch` sets Multi mode (4) on basic channel ch. MIDI must be on: the panel's MIDI mode 1, 3 or 4 (mode 0 is MIDI
off, and no MIDI message changes it then).

## The program (19 bytes)

30 fields in an **MSB-first** bit stream (the widths at 0x3B4D: `6 5 4 4 5 5 4 5 6 4 4 5 5 7 6 4 4 5 5 4 5 6 4 4 5 5 4
5 7 6`, 148 bits). The map at 0x3BC6 places the 40 parameters: a field number, a switch bit of field 28 (0x8x: saw
01, triangle 02, square 04, osc env invert 08, filter env invert 10, unison 20) or field 29 (0x4x: LFO square 01,
osc LFO 02, PW mod 04, filter LFO 08; keyboard tracking in bits 4-5). Attack, decay and release take 5 bits (double
the Six-Trak's). The coarse frequency stops at 48 (the value setter at 0x1BE9). B2 (LFO triangle) and B3 (LFO square)
are one switch.

## Live edits

None: the CC handler (0x3092) takes the mod wheel (1), voice volume (7, 36), local (122), all notes off (123) and the
mode messages (124-127) only. A program sent into the current slot is heard after a program change: the editor's
Send writes program 99 and selects it; Store and Play do the same for any slot.

## MIDI modes and voices

CC 125 omni on -> mode 1, CC 127 poly -> 3, CC 126 mono -> 4 (the mode byte 0x4CFC); `F0 01 7B ch F7` -> mode 4 on
basic channel ch. In mode 4 voice n plays on channel ch + n - 1 and a program change there loads that program into
voice n. The Voices object (shared with the Six-Trak and MAX) is the MIDI channels page.

## Editor

- Program: the 40 parameters in the panel's groups (knobs, On / Off, keyboard Off / Half / Full); no names. Send
  (program 99), 100 slots (Edit, Store, Play), the Branch Library's complete dump (100 programs, the stacks, the
  sequences).
- Voices: MIDI mode, basic channel, a program per voice.
- Translator (family `sequential-multi-trak`): waves, noise, pulse width, filter and envelopes, amp, LFO, glide,
  unison; the whole program in `extra`.

## Checked in an emulator of its OS (no unit)

`tools/sequential/sixtrak_board.mjs` (`MultiTrak`: the MAX's ACIA at C000-C003; RST 38h reads its source on port 15,
acknowledged on 0E / 0F; MIDI switched on at 0x4CFC as the panel does) and `tools/sequential/check_multitrak.mjs`: ten
programs written by the editor (the basic patch and nine random) land in their slots byte for byte, are answered
with the editor's own messages, and after a program change sit in voice 1 as the editor's 30 fields; the Voices
object's messages put the unit in mode 4 with each voice's program (6 / 6); the three block dumps come back at the
editor's sizes. Results: `re/sequential/multi-trak/check.json`; a short version in `tests/sequential-multi-trak.test.js`.

## Open

- The stacks (120 bytes) and the sequences (6630 bytes) are read, kept and sent back whole; their bytes are not
  named yet.
- A hardware check when a Multi-Trak is connected.
