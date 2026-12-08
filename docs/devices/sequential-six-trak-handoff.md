# Sequential Circuits Six-Trak: handoff (queue row 34, model 1 of intdocs/SEQUENTIAL_PLAN.md)

Started 2026-12-08. No unit (the user has no Sequential gear). Plan for the whole family: `intdocs/SEQUENTIAL_PLAN.md`.

## Sources (nothing run)

- ROMs unpacked into `re/sequential/six-trak/fw/` (from `z:\firmwares`): `Sequential Circuits Six-Trak v1.1.BIN`
  (16 385 bytes: one byte too many, check which end), `... Six-Trak Firmware v1.1 (omnioff).BIN` (16 384, a variant
  with omni off), `Sequential Circuits Six-Trak (9).bin` (16 385); also the Multi-Trak 2.2 and MAX 5 images (16 384
  each) for models 2 and 3. All three are **Z80** (the Six-Trak and MAX start `ED 56` IM 1, `3E 14 D3 0D` OUT;
  the Multi-Trak `C3 AD 00` JP). The Six-Trak ROM holds the string "OM TARE TUTTH TARE TURE SWAHA".
- David Barnhart, "Changing Six-Trak Parameters Over MIDI" (flitemedia.com six_trak_cc_chart.pdf, 2002):
  `re/sequential/six-trak/docs/six_trak_cc_chart.pdf`, text `cc_chart.txt`.
- sysexdb.com lists Six-Trak .syx files and a dump request `F0 01 00 00 F7` (the byte before F7 = the program).

## What the chart says (to check against the ROM)

- Parameter changes are off at power-up: hold CONTROL RECORD and 4 to enable them.
- By CC: parameter n (the synth's own numbering 0-35) is **CC n + 2**; CC 1 is the mod wheel. The value is
  left-justified in 7 bits (a 4-bit value v is sent as v * 8, a 6-bit as v * 2, 1-bit as 0 / 64).
- By SysEx: `F0 01 05 B0` (SCI 01, Six-Trak 05, "parameter change"), then the CC number and the value as above, F7.
- A program change reloads the program and drops the MIDI changes.
- Parameters (number, name, bits): 0 osc coarse freq 6, 1 osc fine 5, 2 glide rate 4, 3 osc LFO 1, 4 osc env amount
  4, 5 osc env invert 1, 6-9 osc env A D S R 4 each, 10 saw 1, 11 tri 1, 12 pulse 1, 13 pulse width 6, 14 pulse
  LFO mod 1, 15 LFO frequency 4, 16 LFO program amount 5, 17 LFO tri / square 1, 18 osc / noise mixer 5, 19 filter
  cutoff 7, 20 resonance 6, 21 filter env amount 4, 22 filter env invert 1, 23-26 filter env A D S R 4, 27 filter LFO
  mod 1, 28 filter keyboard amount 2, 29 filter osc tri mod amount 6, 30-33 amp A D S R 4, 34 voice volume 4,
  35 unison 1.

## Firmware findings (the v1.1 build, `fw/sixtrak_v11.bin` = the first 16 384 bytes of the 16 385-byte v1.1 file)

- Ghidra project `re/sequential/six-trak/ghidra` (z80:LE:16, base 0), decompile `sixtrak.c` (poor for Z80), listing
  `sixtrak.lst` (`re/typhon/ghscripts/TyListing.java`): search the listing, not the decompile.
- The three ROMs differ widely (v1.1, v1.1 omni-off: 11 566 bytes differ; "(9)"): separate builds.
- I/O: ports 0x00-0x0F (OUT (0xd), (0x2)...), memory-mapped 0x6000 / 0x6001 (written 0xB5 to start a MIDI send),
  RAM at 0x4000; the MIDI out buffer at 0x43xx (0x4380 holds its write index; CALL 0x1D27 advances it).
- RST 38h (IM 1) interrupt at 0x0038: EXX / EX AF, OUT (2), CALLs 0x00BF, 0x0A2F (panel), 0x0D2E, 0x0EB2.
- **SysEx receive at 0x1686**: status F0, then CALL 0x18B0 (next byte) must be 01 (SCI); next: 7F -> the unit answers
  `F0 01 7F F7` (sets 0x409F bit 0; CALL 0x3497); 05 or 08 -> next byte: 7F -> 0x170C; below 100 (0x64) -> a program
  number: CALL 0x274F (the program's address), then 0x16E1 ... (to trace: dump vs request, the data format).
- **SysEx commands (0x1686-0x17FF)**, all after `F0 01`:
  - `00 pp F7`: request; pp < 100 -> program dump (FUN 0x1812), pp = 7F -> the whole memory (FUN 0x1840).
  - `05 pp <32 nibbles> F7` (or `08 pp ...`): a program into memory slot pp (< 100): 16 bytes, each as two data
    bytes, **low nibble first**; then CALL 0x2711. `05 7F <nibbles> F7`: the whole memory (0x4AC0-0x4AFB, then
    0x4B00-0x57FF, low nibble first), then JP 0 (a restart).
  - `7F`: the unit answers `F0 01 7F F7`. `7E`: sets 0x40F3 / 0x40F4 bit 0, clears 0x40FA-0x40FC (to trace).
  - `7B ch`: 0x4387 = ch, 0x40F3 = 0x40F4 = 1, mode 0x40F7 = 4, CALL 0x201C (multi mode on a base channel?).
  - `7D n` / `7C n` (only in mode 4, n < 6): set / clear bit 6 of 0x40D2 + n (a voice / track flag).
  - `7A`, `79`: ignored. Any other status byte ends the message; the chart's `F0 01 05 B0 cc vv` is in fact a CC
    after an unfinished SysEx (B0 ends it): parameter changes are CCs.
- **The unit's dumps (0x187E)**: `F0 01 05 pp <16 bytes as 32 nibbles, low first> F7` (37 bytes) for a program;
  `F0 01 05 7F <memory> F7` for all. Bytes go out through a 64-byte ring at 0x4300 (index 0x4380 / 0x4381), kicked
  by writing 0xB5 to 0x6000 (a 6850 ACIA control register? 0x6001 = data?).
- MIDI in: ring at 0x4340-0x437F (indices 0x4382 / 0x4383, FUN 0x18B0 takes the next byte; F8 clock handled
  inside, other status bytes jump to 0x1352).
- Parameters: the edit buffer is unpacked: 0x4200 + parameter (0-35), the same for each of the six voices
  (+ 0x20 each). A program in memory is 16 bytes (126 bits of the 36 parameters, packed): CALL 0x274F gives slot
  pp's address; 0x2711 runs after a program is received (store / unpack?). The packing table is in the load /
  store code (to find: the 36 widths of the chart sum to 126 bits). 0x3782: a jump table (JP per parameter,
  0x0901...: the hardware update for each), entered by JP (IX) at 0x3780.
- **Program packing (found 2026-12-08)**: slot pp at **0x4480 + 16 * pp** (100 slots, 0x4480-0x4ABF; slot 100 = the
  ROM's default program at 0x37D3). FUN 0x2730 sets (0x40AA) = the slot, (0x40AE) = the **width table 0x38A2**,
  (0x40AC) = the edit buffer 0x4200 + voice * 0x20. Pack at 0x26E2-0x270F: for each edit-buffer byte in order, the
  table's width w, the value's bits shifted LSB first into a continuous bit stream (byte by byte, bit 0 first) until
  16 bytes are written; unpack at 0x26AB-0x26DF (values come out right-justified: RRCA by 8 - w). After a received
  program, 0x2711 / 0x2719 sum 0x4480-0x49FF into 0x4AFC (a memory checksum).
- The width table at 0x38A2: `27, 6,5,4,4,4,4,4,4,6,4,5,5,7,6,4,4,4,4,4,6,4,4,4,4,4,6,6, 4, FF ...`: the first byte
  looks like a count (27 multi-bit fields); it does not follow the chart's numbering (the chart has keyboard amount
  2 bits after the filter ADSR; the table has 6 there). The edit buffer has its own order: find the table that maps
  parameter numbers 0-35 to edit-buffer offsets (the panel code at 0x15F8 subtracts 0xA3 from a switch code and
  indexes 0x4200; the 1-bit switches may sit as bits in one byte, e.g. 0x421A with AND 0xCF at 0x164C). Check the
  loop bounds of the pack routine (where it stops: L & 0x0F wraps after 16 bytes) to see whether the count is used.
- **The program format, solved**: the parameter -> field table at **0x387E** (36 bytes, parameter number order): a
  byte < 0x80 is a field number (its width at 0x38A3 + field), 0x8x / 0xCx a flag (bit 6 picks field 26 or 25, the
  low bits the mask), 0xF0 the keyboard amount (field 26 bits 4-5). The 16 bytes are 27 fields, LSB-first bit stream:
  | field | width | parameter | field | width | parameter |
  |---|---|---|---|---|---|
  | 0 | 6 | 0 osc coarse | 14 | 4 | 21 filter env amount |
  | 1 | 5 | 1 osc fine | 15-18 | 4 | 23-26 filter A D S R |
  | 2 | 4 | 2 glide | 19 | 6 | 29 filter osc tri mod |
  | 3 | 4 | 4 osc env amount | 20 | 4 | 34 voice volume |
  | 4-7 | 4 | 6-9 osc A D S R | 21-24 | 4 | 30-33 amp A D S R |
  | 8 | 6 | 13 pulse width | 25 | 6 | flags: 01 saw (10), 02 tri (11), 04 pulse (12), 08 osc env invert (5), 10 filter env invert (22), 20 unison (35) |
  | 9 | 4 | 15 LFO frequency | 26 | 6 | flags: 01 LFO tri / square (17), 02 osc LFO (3), 04 pulse LFO (14), 08 filter LFO (27), bits 4-5 keyboard amount (28) |
  | 10 | 5 | 16 LFO amount | | | 126 bits; the last 2 bits of byte 15 unused |
  | 11 | 5 | 18 osc / noise mixer | | | |
  | 12 | 7 | 19 cutoff | | | |
  | 13 | 6 | 20 resonance | | | |
  The widths match the chart for every parameter. All three Six-Trak builds (v1.1, v1.1 omni-off, "(9)") hold
  both tables at the same addresses (0x387E, 0x38A2). The MAX 5 image has the map at 0x38BE but other widths; the
  Multi-Trak 2.2 has neither (its own format: check for models 2 and 3).
- Other compares: CP 0x7B (all notes off) at 0x156E / 0x1587 / 0x17B3, CP 0x64 (100 programs) at 0x146B, 0x1483,
  0x16D6, 0x176D, 0x2734; CP 0xF8 (clock) 0x18CA; CP 0xFA / 0xFC (start / stop) 0x0F0C, 0x139B, 0x135D.

## MIDI hardware (for the board model)

- A 6850 ACIA on **NMI** (handler 0x0066): status read at **0xE000**, received data at **0xE001**; control written at
  **0x6000** (0xB5 = receive + transmit interrupts, 8N1 /16; 0x95 = transmit interrupt off), transmit data at
  **0x6001**. Status bit 0 (RDRF): the byte goes into the input ring 0x4340-0x437F (index 0x4382, the reader's index
  0x4383), unless bits 4-6 (errors) are set; otherwise (TDRE) the next byte of the output ring 0x4300-0x433F
  (indices 0x4380 write / 0x4381 read) goes to 0x6001, or the transmit interrupt is switched off when it is empty.
- IM 1, RST 38h at 0x0038: a timer (OUT (2) 0 then 0x36: a counter / timer at port 2, re-armed each time).
- Ports 0x00-0x0F: panel, keyboard and voice hardware (IN (1), IN (9), OUT (0xD) ...).

## Done (2026-12-08)

- `js/devices/defs/sequential-six-trak.js` (catalog id `sequential-sixtrak`): the program (16 packed bytes, the ROM's
  tables), 36 parameters (osc frequency clamped at 48 as the OS does), 100 slots, complete dump (100 programs +
  the sequencer memory), live CCs (n + 2, left-justified) with `F0 01 7E F7` sent first (the enable: found in the
  emulator; CCs are ignored before it), translator, simulator. Device doc `docs/devices/sequential-six-trak.md`.
- `tools/sequential/sixtrak_board.mjs` (Z80 board: ACIA on NMI at E000 / E001 read, 6000 / 6001 write; the 8253
  counter 2 on ports 2-3 for RST 38h, modelled at half the CPU clock: with a 2 ms timer the voice update starved the
  main program) and `tools/sequential/check_sixtrak.mjs`: all stores, requests, the acknowledge and 72 / 72 CCs pass
  (`re/sequential/six-trak/check.json`). The board answers idle ports with 0xFF, which reads as every key pressed:
  the OS sends note-ons for all keys at boot (harmless; model the keyboard as released when it matters).
- `tests/sequential-six-trak.test.js`: 6 tests (one runs the OS when the ROM is in re/). README / STATUS
  regenerated (84 editors). levels.js MISSING lists what keeps it from FULL.

## Done (2026-12-08): FULL

The sequencer memory is named (`js/devices/defs/sequential-trak-sequences.js`, the device doc's table) and shown on the
Sequences page; `tools/sequential/check_sixtrak_seq.mjs` plays editor-built sequences in the emulated OS. The notes
below are the working notes that led there.

## Working notes (were: Next, to make it FULL)

1. The sequencer memory (`F0 01 05 7F`, RAM 0x4AC0-0x4AFB and 0x4B00-0x57FF): find the track / note layout in the
   sequencer code (record / play routines), name its bytes (a sequence object, or at least a documented byte table),
   check in the board model (record a sequence through the emulated MIDI in, dump it, compare). Known so far: the
   clear routine at 0x24A0 (after a 0x4081 bit 6 check) sets 0x4AC0 = 0x4B00 (sequence 1 start), writes the empty
   list `00 FF` there, 0x4AC2 = 0x4AEA = 0x4B02 (sequence 2 start), `00 FF` again, 0x4AEC = 0x4B04 (the free space),
   then calls 0x3231 for tracks 0-5 twice (with 0x442F = 1, then 0); 0x4AFD / 0x4AFE are set by the sequencer menu
   (0x24EE: 0x40B8 - 4 and + 4); 0x4AC4-0x4AE9 / 0x4AEE-0x4AFB hold per-track data (0x2F10 / 0x2F15 use 0x4AC4 /
   0x4AEE; 0x0A74 0x4AD8; 0x0AA0 0x4ACC / 0x4AF6; 0x235A 0x4AD2; 0x23CD 0x4ADE). The memory moves at 0x31D8-0x3220
   (pointer arithmetic on 0x4AC0 / 0x4AC2 / 0x4AEA / 0x4AEC) when a sequence grows. 0x314A-0x3230 validate the
   pointers (inside 0x4B00 + 0xD00, in order) and clear the memory (0x24A0) if they are not. Per sequence: start /
   end pointers and 6 + 6 track bytes (0x4AC6 + t set to FF and 0x4ACC + t to 0F by 0x3231; sequence 2 at
   0x4AF0 / 0x4AF6; IY+0x13 bit 0 picks the sequence). Events are 2 bytes, written by 0x2825 at (0x4429)
   (pointer wrap through 0x3464): a note (0x2941-0x295E: the time counter 0x4423 and the note / voice bits shifted
   together), `7F FC` (0x2C01: a time overflow), `<time> FF` (0x2FF6: an end or rest). Read back at 0x303D. Decision
   (2026-12-08): the Multi-Trak and MAX share this sequencer; name the sequence bytes for the three together after
   their program formats.
   Read further (2026-12-08, for the Sequences page the Prophet-600 has: `js/devices/defs/sequential-sequences-view.js`
   takes a codec { model, tickMs, capacity, count, lowNote, highNote, request, isReply, memoryOf, frameOf, parse,
   build, note }; the Prophet-600's in sequential-prophet-600.js is the example; tracks would need the page to show
   several per sequence):
   - Header blocks: sequence 1 at 0x4AC0-0x4AE9 (42 bytes: start 0x4AC0, end 0x4AC2, 0x4AC4 word, then six 6-byte
     per-track arrays 0x4AC6 / 0x4ACC / 0x4AD2 / 0x4AD8 / 0x4ADE / 0x4AE4), sequence 2 at 0x4AEA-0x4AFB (18 bytes:
     start 0x4AEA, end 0x4AEC, 0x4AEE word, arrays 0x4AF0 / 0x4AF6 only); 0x4AFD / 0x4AFE: values the sequencer menu
     sets (0x40B8 - 4, + 4); 0x4AFC to name. 0x323F picks the block by IY+0x13 bit 0. The clear (0x3231) sets each
     track's first array byte to FF and the second to 0F (both sequences).
   - Events: a ring 0x4B00-0x57FF (0xD00 bytes; pointers wrap at 0x5800 by 0x3464 / 0x347E, which also jump from
     (0x442B) to (0x442D): over the other sequence). The two sequences abut: 0x31F6 accepts seq 1 start == seq 2 end
     or seq 2 start == seq 1 end, and both lengths (0x33F9: end - start mod 0xD00) within 0xD00; else it clears.
   - An event is 2 bytes [b0, b1]: time = b0 & 0x7F, track = (b0 >> 7) | ((b1 & 3) << 1), note = b1 >> 2 (0x2911).
     `7F FC` = 127 ticks with no event (0x2C01 / 0x286C), `<time> FF` = the end (0x2FF6). The recorder 0x2938 (b0 =
     time | track bit 0 << 7, b1 = note << 2 | track bits 1-2) is called with the voice as the track (0x40CC + voice)
     and the note for a key down, **note 0 for a key up** (0x1D80); the time counter is 0x4423.
   - Per-track arrays: while recording (0x296D) each track whose voice is on (0x40D2 + t bit 6 clear) gets the current
     program (0x4085) in the first array (0x4AC6 + t / 0x4AF0 + t; FF = no program: the clear) and 15 in the second
     (0x4ACC + t / 0x4AF6 + t: a track volume or level, to confirm). The other four arrays of sequence 1's block look
     like playback state (to confirm).
   - Recording overdubs: the writer (0x2825 at (0x4429)) copies the old events read at (0x441C) (0x303D) and merges
     the new ones; the write pointer is kept 0x78 bytes clear of the read pointer.
   - Time: the 16-bit count (0x4422) gains (0x4424) per call of 0x2800 (its caller to find): 0x0100 when synced to
     MIDI clock (0x34F0: one tick a clock, 24 a quarter), else a speed table at 0x38C0 indexed by the speed setting
     (0x0AFE: 32 entries 64, 80, 96, 112, 128, 160 ... 992, 1024; 256 at index 8): so a tick is a MIDI clock at the
     sequence's tempo. 0x2800 is reached from the RST 38h handler (0x0041 CALL 0x00BF: JP 0x2800 while (0x40A1) & 3,
     i.e. a sequence plays or records), which reloads 8253 counter 2 with 0x3600 = 13824 counts (boot: 10000). At a
     2 MHz 8253 clock (as the Prophet-600's) that is 6.9 ms, speed index 8 one tick each: 145 ticks a second, /24 = 362 BPM, too fast to be right: check the Six-Trak's 8253 clock (schematic) before turning ticks into
     time; MIDI file export can use 24 ticks a quarter at a chosen tempo meanwhile. The word at +4 of each block
     (0x4AC4, 0x4AEE) may be the sequence's speed (the Prophet-600 keeps one per sequence): to check.
   - Playback (0x2FDB): a track whose program byte is FF does not play (its voice stays free for the keyboard: 0x2ED2
     / 0x2EB7); 0x2F84 makes the mask of used tracks (0x4426). The end event `<time> FF` (0x2FF6) carries the tail
     time before the loop, as on the Prophet-600. Note numbers 1-62 are keys (0 key up, 63 the marks); the MIDI note
     of a key is the key + 35 (0x1D0F / 0x1EDF: OR 0x90, ADD A,0x23), as on the Prophet-600: key 1 = MIDI 36.
   - The Six-Trak's NMI handler also re-arms through a port (OUT (0xD) with bit 5 off then on, 0x0090-0x0099), like
     the Prophet-600's port E: the board model's `nmiGate` could be set for it (its checks pass without).
   - Next: the tick (the RST 38h rate: 8253 counter 2, check the Six-Trak schematic or the count
     its handler loads), the per-track arrays' meaning (program, volume?, state), then a codec and a playback check
     in the board model like check_p600.mjs (the panel's sequencer buttons in its switch matrix).
2. The multi (stack) mode: `F0 01 7B ch` (0x4387 = base channel, 0x40F7 = 4), `7D n` / `7C n` (voice n on / off:
   0x40D2 + n bit 6): a MIDI channels page (obj.multi, see the memory note on multitimbral pages) if the mode gives
   each voice its own channel and program.
3. Then FULL in levels.js (move from MISSING), the plan's status table, then model 2 (Multi-Trak).
