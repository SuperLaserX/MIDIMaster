# Prophet VS: handoff (2026-12-08, model 5 of intdocs/SEQUENTIAL_PLAN.md)

No unit. Sources:
- ROMs (from `z:\firmwares`, read only): v1.2 `Sequential Circuits (SCI) Prophet VS v1.2 [High and Low].zip` and v1.1
  `SCI Prophet VS EPROM Firmware v1.1.zip`, unpacked into `re/sequential/prophet-vs/fw/` and interleaved (MSB / LSB
  EPROMs) into `vs12.bin` / `vs11.bin` (64 KB, 68000, SSP 0xFFD000, reset 0x100).
- Headless Ghidra project `re/sequential/prophet-vs/ghidra` (68000:BE:32), scripts in `re/sequential/prophet-vs/
  ghscripts` (VsVectors: seed from the vector table; VsAggressive: seed at references to RAM words + the aggressive
  instruction finder; TyMake / TyListing copied from re/typhon/ghscripts), listing `vs.lst`, decompiles `cc.c`,
  `slider.c`, strings `strings.txt` (address + text).
- Vector Surgeon, a Java editor for the VS the user has (`d:\midi\vectorsurgeon-src`, source; read, not run): its
  `src/com/prophetvs/editor/Patch.java` (parameter numbers, bit offsets, sizes, ranges, wave names), `Machine.java`
  (messages), `Bank.java`, `WaveBank.java`, `Wave.java`; its `doc/ProphetVSv1.2 Code.txt` is an IDA listing of
  0x0000-0x7C8F (copied as UTF-8 to `re/sequential/prophet-vs/vectorsurgeon/vs12_ida.txt`). Everything taken from
  it is checked against the ROM below.

## Hardware (v1.2)

- MIDI: 6850 at 0xFFE001 (status / control) and 0xFFE003 (data); level-3 autovector 0x49E0: receive ring 0xFFCAB8
  (write index 0xCAB0/1, read index 0xCAB2), transmit ring 0xFFCBB8 (0xCAB4 / 0xCAB6). A second serial port at
  0xFFE201 (level-2 autovector 0x102E: the panel / keyboard link, ring 0xFFC7A2). 0xFFE400: a latch (MIDI rate?).
- Program memory 0xFF8000 (100 x 82 bytes), cartridge 0x10000 (82- or 162-byte strides by cartridge type 0xCE0E),
  user waves 0xFFA008 (32 x 192 bytes; cartridge 0x12008), the edit buffer 0xFFC000 (116 bytes, a byte per field).

## MIDI (the parser at 0x4A54; channel-message table 0x5986, system 0x5994)

- `F0 01 00 pp F7` request (0x4BC6): pp < 100 one program, pp >= 100 all 100, 0x7F the 32 user waves; sent from the
  selected memory (internal, or the cartridge when one is in and selected) by 0x57E2 / 0x5852.
- `F0 01 0A pp <nibbles> F7` dump (0x4BF6), each 16-bit word as 4 nibbles, high first: pp < 100 = one program (82
  bytes = 164 nibbles) **stored into internal slot pp** (not the edit buffer; select it to hear it); pp 100-126 = all
  100 (16400 nibbles); 0x7F = the 32 waves (12288 nibbles). The NV checksum (0xB808) is recomputed after.
- `F0 01 7E F7` sets the five MIDI receive options (wheels, programs, pressure, joystick, parameters: 0xB817 /
  0xB819 / 0xB81B / 0xB81D / 0xCCC3) to 3 = TRANSMIT+RECEIVE.
- `F0 01 7A nn F7` (0x4DC0): nn = 8 sets 0xC9F8 bit 4, written to the latch 0xFFE400, and resets the 6850 (a MIDI
  rate switch?): not used by the editor.
- `F0 7E ...` (0x4C80): MIDI Sample Dump Standard for single user waves 0-31: dump request (03), header (01, wave
  < 0x20 -> 0xFFA008 + 0xC0 * n), data packets (02); the sender 0x5878.
- Program change 0-99 selects; 126 / 127 select internal / cartridge memory (when a cartridge is in).
- Controllers (table 0x4FD2 -> 0x4FE6): 1 / 4, 2 / 3, 6 / 38 data entry, 7 volume, 10 / 42, 16 / 48, 17 / 49 (joystick?),
  31, 64 / 69, 98 / 99 NRPN, 122, 123.
- Parameters (only with MIDI PARAMETERS receive on, 0xCCC3 bit 1): CC 98 = number (0xCCC0); CC 99 = 0 selects
  parameter 0x00-0x65 through the handler table 0x3654; CC 99 non-zero selects a routing bit: row = number >> 4
  (0 LFO 1 ... 6 mod wheel), column = number & 15 (0x3638); CC 38 = data LSB (bit 6 used); CC 6 = data MSB: the
  8-bit value v = MSB << 1 | LSB bit 6 goes to the data slider routine 0x3A44: the field = floor(v * N / 256), minus
  N / 2 for bipolar fields (descriptor flags & 0x3F == 4); routing bits: v >= 128 sets, else clears. To send x: v =
  ceil(x * 256 / N) (Vector Surgeon does the same; bipolar fields offset by N / 2 first).

## The program (82 bytes: 116 fields MSB-first, 647 bits; the width table at 0x48F6, unpack 0x3E22, pack 0x3EA6)

Fields 0-101 are the parameters 0x00-0x65 in Vector Surgeon's order and widths (wave A-D 7, coarse A-D 5, fine A-D 7,
cutoff, resonance, env amount 7, LFO 1 / 2 shape 3, rate 7, amp env rates 1-4 + 4A and levels 0-3, loop 3, repeat
3, filter env rates and levels 0-4, loop, repeat, mix env rates, X levels 0-4, Y levels 0-4 (7-bit signed), loop,
repeat, keyboard mode 2, split point 7, link program 7, double detune 5, double delay 7, unison detune 3, glide 7,
chorus R/L 2, chorus rate / depth 7, volume 7, voice 1-8 pan 7 (signed), name 1-8 5 (A-Z, 1-5, space: the ROM's
table at 0x1A2F), arp rate 7, mode 2, scan 3, octaves 2, repeats 2, split 2, voicing / velocity / layer / rests 1,
mod amounts LFO 1 / LFO 2 7, pressure / velocity / keyboard / filter env 8 (signed)); fields 102-115 the routing rows
as byte pairs [2, 8] LFO 1, [2, 8] LFO 2, [7, 8] pressure, [0, 5] velocity, [0, 4] keyboard, [0, 2] filter env, [0, 3]
mod wheel: bit k of a row = its k-th destination in the ROM's lists (0x1AF3...: LFO 1: FREQ A..D, FILTER, MIX A-C,
MIX B-D, LFO2 RT, LFO2 AMT, PAN; LFO 2 the same with LFO1; PRESSURE: FREQ A..D, FILTER, MIX A-C, MIX B-D, LFO1 RT, LFO1
AMT, LFO2 RT, LFO2 AMT, AMP ENV, PAN, CHOR RT, CHOR DP; VELOCITY: FIL ENV, MIX A-C, MIX B-D, AMP ENV, PAN; KEYBOARD:
FILTER, MIX A-C, MIX B-D, PAN; FIL ENV: OSC FREQ, PAN; MODWHEEL: LFO1 AMT, LFO2 AMT, CHOR DP). The unpacker
sign-extends the mix levels (buffer 0x2F-0x38) and the pans (0x46-0x4D).

## Waves

128 waves: 0-31 user (RAM / cartridge), 32-127 ROM (names: Vector Surgeon's list; the unit shows the number). A user
wave is 128 12-bit samples: in a wave dump, per sample the high nibble (sign bit flipped: offset binary) and the middle
nibble, then the 128 low nibbles (Vector Surgeon's Wave.java).

## Emulator (2026-12-08)

`tools/sequential/vs_emu.py` runs the v1.2 OS on Unicorn (M68000): ROM, an empty cartridge, RAM, the LCD (HD44780 at
0xFFE101 / 0xFFE103: never busy, its two lines kept: `display()`), MIDI in by the receive ring + event flag 0xCE12 bit
2 (no interrupts are modelled), MIDI out from the transmit ring (drained between run chunks) and the dump sender's
direct UART writes (taken from D0 at 0x5840: Unicorn's write hook does not carry the byte). `boot(fresh=True)` makes
the NV checksum wrong so the OS sets its settings up as a new unit; `load(syx)` plays a .syx in. Checked so far: a
program stored with `F0 01 0A pp` lands in its slot byte for byte, `F0 01 00 pp` answers it identically, `F0 01 7E
F7` sets the MIDI options to 3, a program change shows `Int.#05 <name>`, the factory bank (`re/sequential/
prophet-vs/patches/vs_preset_patches.syx`, from Vector Surgeon's patches folder) loads (`ZENNY 1`, `CHOIR 1`...).
An exception (jump to 0, a callback left in A6) is not taken by Unicorn: blank memory caused one; load real programs.

`tools/sequential/vs_params.py ROM OUT.json [BANK.syx]` selects each parameter by NRPN and sweeps the data value
0-255, recording the edit-buffer byte and the LCD for each step (`re/sequential/prophet-vs/params.json`): the ranges
and every value's screen text. First results: waves 0-127, coarse 0-24 ("FREQUENCY: 24.00" with fine), fine 0-99,
cutoff / resonance / env amount 0-99, LFO shape 5 (TRIANGLE..RANDOM), envelope rates / levels 0-99, amp env point 4
level fixed 0, loop 7, repeat 8 (only with the loop on), mix levels shown as the a/b/c/d mix percentages, keyboard
mode 2?, link program, double detune 0-31, double delay 0-508 ms (x4), unison detune 8, glide 0-99, chorus rate /
depth 0-99, volume 0-99, pans -63..+63, name characters 32, arpeggiator lists, mod amounts 0-99 / -99..+99. Split
point (60) and arpeggiator rate (86, both handler 0x21A6) do not move by NRPN (set by a key / the clock).

## Done (2026-12-08)

The editor (`js/devices/defs/sequential-prophet-vs.js`, format in `sequential-prophet-vs-format.js`), registered,
levels.js MISSING (the Waves page; cartridge / globals; hardware); doc `docs/devices/sequential-prophet-vs.md`; tests
`tests/sequential-prophet-vs.test.js`; the emulator check `tools/sequential/vs_check.py` (with `vs_vectors.mjs`):
stores, requests, the edit buffer after a program change, the bank, 444 live changes, the name: all pass
(`re/sequential/prophet-vs/check.json`). Found: the link program's NRPN restarts the unit in Single mode.

## Next (was the plan above)

1. Tie each value list in the ROM texts (strings.txt: arpeggiator MODE / SCAN / SPLIT / VOICING, the intervals
   SEMITONE..FIFTH, OFF / RIGHT / LEFT / DUAL, keyboard mode...) to its parameter through the handlers in 0x3654 and
   their display code; the descriptors at (0xCA70) give each field's count N and flags (bipolar, bit).
2. Write `js/devices/defs/sequential-prophet-vs.js`: the program (116 fields), name text box (8 characters of the
   VS set), NRPN live edits (after `F0 01 7E F7`), Send = store to a slot + program change (the dump goes to a
   slot), 100 slots, bank and wave dumps, translator, families entry (the VS is vector synthesis: digital waves,
   analog filters), docs, tests; a Waves page (32 user waves, Sample Dump Standard) as a follow-up.
3. Check in an emulator of the 68000 OS (Unicorn M68K: the 6850 at 0xFFE001 / 0xFFE003 on level 3, a timer...),
   at least the SysEx receiver, the unpacker and the NRPN path.

## Vector Surgeon pass and second firmware pass (2026-12-08, FULL)

The user asked for all of Vector Surgeon's functionality, the TG33's vector controls where they fit, and another pass
through the firmware for MIDI functions and SysEx. Done:

- Firmware: the whole receive / transmit implementation is in `docs/devices/sequential-prophet-vs.md` (MIDI). New
  from this pass: Sample Dump for one wave (0x4C80 receive: header for waves 0-31, the bits give 2 / 3 / 4 bytes a
  sample, 128 samples read across the packets, checksum ignored, no handshake, `F0 7E cc 7D pp F7` after the last
  sample; 0x5878 send: header from the table at 0x59A4 (12 bits, length 255), a wait of 500 timer ticks (0xC792,
  counted down by an interrupt the emulator lacks: clear it by hand), three packets of 60 samples, checksum 0; waves
  32-127 come from program ROM at 0xA0C0 + 192 n, not real waves). Program change 126 = cartridge (when 0xCE0E is
  set), 127 = internal (0x5378: C9FB bit 5 set = internal); requests answer from the memory selected, dumps always go
  to internal memory (0x4BF6). The global settings have no message.
- Editor (`sequential-prophet-vs.js`): `makeReceiver()` (NRPN from the VS and its PROGRAM DUMP into the editor),
  `TOOLS` / `applyTool()` (Vector Surgeon's ADSR / AHDSR, centre mix, centre pans, detune, one wave for all),
  `varyBank()` (Vary: Random, Set, Copy from, Program number, Program number + 32; meta parameter Wave), envelope
  graphs, the Cartridge bank (read only: `memorySelect`, `fromMemory`).
- `sequential-prophet-vs-ui.js`: the mix envelope drawn as the TG33 page draws a vector (tg-pad classes, meters,
  path tools).
- `sequential-prophet-vs-pages.js`: Waves (draw, shapes, edits, WAV / AIFF / raw import as Vector Surgeon does it,
  WAV export, Listen, copy / paste / swap / drag, all 32 or one by Sample Dump, each change sent), Bank, Vary.
- Format additions: wave samples and tools (`cycleFrom`, `rawCycle`, `waveShape`, `waveEdit`), Sample Dump
  (`sdsRequest`, `sdsWave`, `sdsSamples`); `js/core/wav.js` gained `parseAiff`.
- Checked in the emulator (`tools/sequential/vs_waves_check.py` with `vs_waves.mjs`; `re/sequential/prophet-vs/waves-check.txt`): the waves dump stored and answered, each wave read by
  Sample Dump equal to RAM, a wave sent by the editor's Sample Dump stored in its slot only.

Left: hardware checks; the cartridge path cannot run in the emulator (its probe clears 0xCE0E).
