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

## Stacks and splits (F0 01 09 78: 120 bytes at 0x4C6C)

Ten records of 12 bytes (0-9 on the panel), read by the selector 0x1265 (a record whose first byte is 0x10 or more
is a split, 0x195B; else a stack, 0x18BE), the stack loader 0x1847 and the split setup 0x1974 / 0x19A5:

| Byte | Meaning |
|---|---|
| 2v (v = voice 0-5), low nibble | the voice's volume (0: the voice is not in the record) |
| 2v + 1 | the voice's program (0-99) |
| 0, high nibble | a split: the voices below the split key (voices 1 to n; the others play from the key up); 0: a stack |
| 2 and 4, high nibbles | the split key (its low and high nibble), as the note - 35 |

A stack's voices repeat over the six (two voices: three notes of the stack). Checked in the emulated OS with the
panel modelled (STACK row 50h bit 3, then a number key): a loaded stack put its programs and volumes on the voices,
a loaded split set the key (25 = C3) and the lower voices' mask. A cold start leaves all ten empty.

## The sequences (F0 01 09 7F: 6630 bytes, RAM 0x4E1A-0x67FF)

Four sequences in one block with a moving gap (the player 0x2382, its stepper 0x2946, the selector 0x29B8):

| Address | Meaning |
|---|---|
| 0x4E1A | the selected sequence (0-3) |
| 0x4E1E | where the selected sequence starts for the player (0 after a cold start) |
| 0x4E20 | the start of each sequence (4 words); 0x4E28 the end of the block (0x6800) |
| 0x4E2A / 0x4E2C / 0x4E2E | the gap: from the end of the selected sequence to the next one, and its size (the free bytes) |
| 0x4E57 | a speed setting per sequence (saved from 0x40C7 when it stops; 0x40 after a cold start) |
| 0x4E60 | the sequences one after another: the selected one and those before it below the gap, the rest above |

The other bytes of 0x4E1A-0x4E5F are the player's state. Selecting a sequence moves memory so the gap follows it.
A sequence:

- six voice pairs [program (bit 7: the voice is not used), volume 0-15];
- a time, then events, each followed by the time to the next: `[0xC0 | key, voice | level << 3 | long << 7,
  duration (low), duration high byte if long]`, key = MIDI note - 35 (0-63), level 1-15 (MIDI velocity through the
  table at 0x3880, played as the table at 0x3BF0);
- a time is one byte, or two (low first) when the next byte is below 0x80 (every event byte has bit 7 set);
- `8F` ends a sequence (it loops), `90` an empty one, `80` is a mark (the player's loop point; not met here).

Times are clock ticks, 24 a beat: the recorder counts the clock it runs on (MIDI clock here), and RECORD (row 90h
bit 4) with MIDI Start and Stop records the notes played into it, the starts on the auto-correct grid (6 clocks,
0x4E56). A chord sent over MIDI recorded one voice in these runs.

## Editor

- Program: the 40 parameters in the panel's groups (knobs, On / Off, keyboard Off / Half / Full); no names. Send
  (program 99), 100 slots (Edit, Store, Play), the Branch Library's complete dump (100 programs, the stacks, the
  sequences).
- Voices: MIDI mode, basic channel, a program per voice.
- Stacks: the ten records (each voice's volume and program, the split's lower voices and key); each change sends the
  block. Translator (family `sequential-multi-trak-stacks`): the first record in use as a performance (a stack as
  layered parts, a split's parts with key ranges, level = volume / 15), the ten records whole in `extra`.
- Sequences page (the Six-Trak's page with `MULTITRAK_SEQUENCES`): the four sequences as piano rolls and event
  lists, each voice's program and volume, MIDI files in (by beats: ticks are clocks) and out (with velocities), read,
  sent (sequence 1 selected), saved; the codec in `sequential-multi-trak-sequences.js`.
- Translator (family `sequential-multi-trak`): waves, noise, pulse width, filter and envelopes, amp, LFO, glide,
  unison; the whole program in `extra`.

## Checked in an emulator of its OS (no unit)

`tools/sequential/sixtrak_board.mjs` (`MultiTrak`: the MAX's ACIA at C000-C003; RST 38h reads its source on port 15,
acknowledged on 0E / 0F; MIDI switched on at 0x4CFC as the panel does) and `tools/sequential/check_multitrak.mjs`: ten
programs written by the editor (the basic patch and nine random) land in their slots byte for byte, are answered
with the editor's own messages, and after a program change sit in voice 1 as the editor's 30 fields; the Voices
object's messages put the unit in mode 4 with each voice's program (6 / 6); the three block dumps come back at the
editor's sizes. Results: `re/sequential/multi-trak/check.json`; a short version in `tests/sequential-multi-trak.test.js`.

`tools/sequential/check_multitrak_seq.mjs` (the panel modelled: seven rows selected by the address of OUT (C), D0 to
10, five switches each on port 11h): a cold start's memory is the codec's empty memory; a recording (velocities 30,
100, 127, a 300-clock note, a 270-clock wait) reads back as played; an editor-built memory (four sequences, several
voices, long notes and gaps) is kept and answered byte for byte; selecting sequence 2 moves the memory and the codec
reads the same four sequences; the player takes every note of sequences 1 and 2 (key, voice, level, duration) at the
editor's clock and loops at the length (720 / 720, 48 / 48). Results: `re/sequential/multi-trak/check_seq.json`.

## Open

- The `80` mark's use (the player sets its loop start from it) was not seen in a recording.
- The unit's own clock rate (the times shown at 120 BPM) and a hardware check when a Multi-Trak is connected.
