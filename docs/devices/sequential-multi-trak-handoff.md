# Sequential Circuits Multi-Trak: handoff (queue row 34, model 2 of intdocs/SEQUENTIAL_PLAN.md)

Started 2026-12-08. No unit. ROM `re/sequential/multi-trak/multitrak22.bin` (Multi-Trak 2.2, Z80, 16 KB), headless
Ghidra project `re/sequential/multi-trak/ghidra`, listing `mt.lst` (TyListing; TyMake to disassemble gaps).
Documents: Trevor Blake's Multi-Trak FAQ 2.2 (vintagesynth.com MultiTrak.txt): the 40 parameters, MIDI modes, the
dump commands on the panel, the Six-Trak <-> Multi-Trak conversion table.

## MIDI receiver (table driven)

- 0x2EBA: status < F0 -> handler at word 0x3828 + (status >> 4 - 8) * 2 (8x 0x2F33, 9x 0x2F0B, Ax ignored,
  Bx 0x3092, Cx 0x3033, Dx 0x313B, Ex 0x3068); F0-F7 at 0x3808 + low nibble * 2 (F0 0x314F SysEx, F3 0x3222 song
  select); F8-FF at 0x3818 (F8 clock 0x2F9A, FA 0x2FA4, FB 0x2FD5, FC 0x2FF3). Next byte FUN 0x2E9A; the MIDI mode
  byte 0x4CFC (as the Six-Trak's 0x40F7).
- CCs (0x3092): 1 mod wheel, 7 and 36 voice volume (field 23; per voice in mode 4), 122 local, 123 all notes off,
  124-127 modes. **No parameter CCs**: edits travel as program dumps.
- ACIA as the MAX's: control / transmit written at C000 / C001, status / receive read at C002 / C003 (0x3386 waits on
  C002 bit 1).

## SysEx (0x314F; the sender 0x3331 / 0x334E)

After `F0 01`:
- `09 pp <data> F7`: data into memory until the F7 (each byte from two data bytes: **low nibble, then the high nibble
  shifted right by one**: receive `b1 | (b2 << 1)`, FUN 0x31F7; send `x & 0x0F`, `(x & 0xF0) >> 1`, 0x334E):
  pp < 100 -> program pp at **0x4500 + 19 * pp** (FUN 0x0C94: 19 bytes); pp = 0x64 (100) -> 0x4500 (all programs and
  the stacks: the sender sends 0x7E4 = 2020 bytes); 0x78 -> 0x4C6C (120 bytes: the 10 split / stack settings?);
  0x7E -> a sequence (with a 2-byte length first, FUN 0x2B78 / 0x4E2A-0x4E2E); 0x7F -> 0x4E1A (the sender sends
  0x19E6 = 6630 bytes: all sequences).
- `00 pp F7`: requests the same (pp < 100: 19 bytes; 0x64; 0x78; 0x7E; 0x7F). Header sent `F0 01 09 pp`.
- `7B ch`: 0x4CFB = ch, mode 4 (as the Six-Trak). `7E`: clears 0x4CFD bits 0-6 (the enable?).

## The program (19 bytes)

Unpacked at 0x0C2C: an **MSB-first** bit stream, widths at **0x3B4D** (ending at a byte >= 0x80): 30 fields,
`6 5 4 4 5 5 4 5 6 4 4 5 5 7 6 4 4 5 5 4 5 6 4 4 5 5 4 5 7 6` = 148 bits (the last 4 bits of byte 18 unused). The
default program is at 0x37C0. The parameter map at **0x3BC6** (40 bytes, parameters A0-D9 = 0-39):
`00 01 42 81 82 84 08 44 02 0C | 0A 0B 41 41 03 88 04 05 06 07 | 0D 0E 48 15 10 90 11 12 13 14 | 70 16 0F 09 A0 17 18 19 1A 1B`
- a byte < 0x40: the field; 0x8x: a bit (mask x) of **field 28**; 0x4x: a bit of **field 29**; 0x70: field 29 bits
  4-5 (keyboard tracking 0-2). (Field 28: the code tests bit 5 for unison and the low bits for the waves; field 29
  goes to a switch latch.)
- A0 coarse (field 0, 6 bits), A1 fine (1, 5), A2 osc LFO (29 & 2), A3 saw (28 & 1), A4 tri (28 & 2), A5 square
  (28 & 4), A6 pulse width (8, 6), A7 PW mod (29 & 4), A8 glide (2, 4), A9 noise mix (12, 5); B0 LFO freq (10, 4),
  B1 LFO amount (11, 5), B2 LFO triangle / B3 LFO square (one bit: 29 & 1), B4 osc env amount (3, 4), B5 invert
  (28 & 8), B6-B9 osc ADSR (4-7: 5, 5, 4, 5 bits); C0 cutoff (13, 7), C1 resonance (14, 6), C2 filter LFO (29 & 8),
  C3 osc mod (21, 6), C4 filter env amount (16, 4), C5 invert (28 & 0x10), C6-C9 filter ADSR (17-20: 5, 5, 4, 5);
  D0 keyboard (29 bits 4-5), D1 velocity amp (22, 4), D2 velocity filter (15, 4), D3 velocity LFO (9, 4), D4 unison
  (28 & 0x20), D5 voice volume (23, 4), D6-D9 amp ADSR (24-27: 5, 5, 4, 5).
- The FAQ: A, D and R are double the Six-Trak's (5 bits); A0 moves in steps of 12 (0-48)? (check the clamp).

## Next

1. The board model: `Max`-like (ACIA at C000-C003); find its timer and tuning ports (it is the MAX's sibling).
2. The definition `js/devices/defs/sequential-multi-trak.js` (catalog id: check `sequential-multitrak`): the program
   (19 bytes, MSB first), 40 parameters, 100 programs, requests / stores (09), the all-programs / stacks / sequences
   dumps for the complete dump, a Voices page (modes as the Six-Trak's), no live CCs: a change is sent as the program
   into a slot? (test in the emulator whether a program received into the current slot is heard), translator (same
   common mapping as the Six-Trak with the velocity parameters), tests, docs, levels.
3. Check in the board model: stores, requests, the program format (unpack 0x0C2C into the edit buffer after a program
   change), the modes and voices.

## The sequences and stacks (started 2026-12-08, for the Sequences page)

Not the Six-Trak's design (whose codec is `js/devices/defs/sequential-trak-sequences.js`; the page
`sequential-sequences-view.js` takes a codec, see its header):
- 0x4E1A is the selected sequence (1-4?); 0x4E22 + 2 * n a pointer per sequence; 0x4E2A / 0x4E2C / 0x4E2E pointers
  of a moving gap: selecting another sequence (0x29B8) moves memory with LDIR / LDDR so the selected one sits at the
  working position. 0x4E30 - 0x4E3A: the play / record state (0x4E32, 0x4E34 pointers; 0x4E36-0x4E39 flags / counts).
  The clear (0x2AE4-0x2B40) zeroes 0x4E00-0x4E17 and sets 0x4E18 / 0x4E19 to FF. Events look variable-length (0x2B16:
  a byte with bit 7 set ends a length field early) and probably carry velocity.
- 0x4C6C: 120 bytes, ten sets of 12 (as the Six-Trak's stacks: a program and a volume per voice?) to confirm.
- The panel: switches read on port 0x11 (5 bits, and bit 7), the row selected by the I/O address of an `OUT (C)`
  (C = 0xD0, 0xB0, ... 0x10, 0x1087); the velocity keyboard on ports 0x0A-0x0C (0x0E60). The board model answers port
  0x11 with 0xFF: model the matrix (as check_sixtrak_seq.mjs does for the Six-Trak) before recording in the emulator.
- Way forward: record notes in the emulated OS (panel record button + keys, or MIDI notes if it records MIDI in),
  dump 0x7F, read the bytes against the writer; then a codec, a playback check, and FULL.

## Done (2026-12-08, FULL)

- Stacks / splits named (doc table; `js/devices/defs/sequential-multi-trak-stacks.js`, the Stacks page) and checked in
  the OS: STACK (row 50h bit 3) + a number key loads a record's programs and volumes; a split's key and voice mask.
- Sequences named (doc table; codec `js/devices/defs/sequential-multi-trak-sequences.js`, `MULTITRAK_SEQUENCES` in the
  definition, the shared Sequences page) and checked by `tools/sequential/check_multitrak_seq.mjs`: cold start,
  recording, load, request, sequence select (the moved gap), playback note for note.
- The panel in the board model: rows by the address of OUT (C) (D0, B0, 90, 70, 50, 30, 10), five switches on port 11h
  (and bit 7 after the scan). Found: row 90h bit 1 = next sequence (0x29B8), bit 2 / 3 / 4 = sequencer modes 4 / 6 / 8
  (8 = RECORD: MIDI Start then records, mode 19h), row 50h bit 1 / 3 = modes 1 / 2 (stack: 2), rows 30h / 10h = the
  number keys (10h bits 0-4 = 0-4, 30h bits 0-4 = 5-9), row D0h bit 3 = mode 20h.
- MIDI Start (FA) acts by mode (0x2FA4: 0 / 10h -> 0x2A31 play, 8 -> 0x2AEF record, 9 -> 0x2A95); MIDI clocks drive
  the sequencer while 0x4CFD bit 7 is set; Stop (FC) 0x2FF3.

Left: what the 80 mark does in a recording (the player takes it as its loop start); the unit's own clock rate;
modes 4 / 6 (overdub?) not run; a hardware check.
