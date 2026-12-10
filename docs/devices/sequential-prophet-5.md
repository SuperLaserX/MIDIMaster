# Sequential Circuits Prophet-5 (Rev 1-3)

The original Prophet-5 (Model 1000, 1978-84): five voices of two oscillators (A: sawtooth / pulse, sync; B: sawtooth /
triangle / pulse, fine tune, Lo Freq, keyboard on/off), a mixer with noise, a 4-pole low-pass filter with its ADSR,
an amplifier ADSR, one LFO (sawtooth / triangle / square), Poly-Mod (filter envelope and oscillator B to oscillator
A's pitch and pulse width and the cutoff), Wheel-Mod (LFO / noise mix to five destinations), glide, unison, release
switch; a Z80 CPU. Rev 1-2 (SSM chips, 40 programs, no cassette but a retrofit), Rev 3.0-3.1 (Curtis chips, 40
programs, a cassette interface), Rev 3.2 (the digital interface for the Model 1005 Polysequencer / Model 1001 Remote
Keyboard), Rev 3.3 (120 programs: three files of 40). Sequential's MIDI kit (OS 10.x) fits Rev 3.2 / 3.3. Catalog id
`sequential-prophet5` (researched id `sequential-prophet-5`; the Rev4 of 2020 is `sequential-prophet-5-rev4`).

Editor: `js/devices/defs/sequential-prophet-5.js` (the 24-byte program, the MIDI kit's messages, the 120 slots, the
translator, Branch / Head Library hooks, demo unit), `sequential-prophet-5-tape.js` (the cassette format, both ways),
`sequential-prophet-5-tape-page.js` (the Tape page). Tests: `tests/sequential-prophet-5.test.js`. No unit was
connected: the Rev 3.0 OS V8.1 was run in an emulator (`tools/sequential/p5_board.mjs`, `check_p5.mjs`: 1029 checks,
"all as the OS"), not on hardware. The MIDI kit's own OS is not published, so its side is from Sequential's documents
and real dumps (below).

## Verdict

- **Programs travel**: every Rev 3 writes and reads its programs on **cassette** (TO TAPE / FROM TAPE), and Rev 3.2 /
  3.3 units with **Sequential's MIDI kit** (OS 10.1-10.5; Tauntek's 10.6) send and take them as **SysEx** program
  dumps. So an editor is possible and is built: programs edited here go to the unit by SysEx (MIDI kit) or as a WAV
  file played into CASSETTE IN (any Rev 3), and come back from a SysEx dump or a recording of CASSETTE OUT.
- **No parameter messages**: no OS takes a parameter change over MIDI (the MIDI kit's implementation lists none);
  a program is heard after it is stored and selected.
- **Rev 1 / 2**: no MIDI (Kenton's later kit gives notes, no SysEx); Rev 2's OS 7.0c in the collection has the
  cassette retrofit's code (out on port 18 bit 2, in on port 02 bit 7, 960 bytes at 1400-17BF) with the Rev 3 signal,
  but its program layout differs ("some values swapped", u-he's converter notes) and no Rev 2 schematic is at hand:
  Rev 1 / 2 programs are not offered.
- **Proposed levels.js**: `FIRMWARE_NEEDED['sequential-prophet5'] = ['Firmware Needed', 'Programs and tapes checked
  against the Rev 3.0 OS; the MIDI kit\'s OS 10.5 is not published.']`. Everything else in CRITERIA is met: every
  bit named (from the OS and the schematic's names), every object read and written (program slots, the complete dump,
  tapes), translator, hooks, tests. What would make it FULL: the MIDI kit's OS 10.5 (two 2732s, U312 / U313; sold
  as EPROMs by Wine Country Sequential) or Rev 3.3's OS 9.7, run against the editor's messages (the board model takes
  the 2 KB + 1 KB program memory and the 2661 UART with little work).

## Sources

| What | Where |
|---|---|
| Rev 3.0 OS V8.1: 3 x 2708 (U312-U314, 1 KB each; the 2716 dumps hold each twice), CRCs 6337d2ae / 1e334fd3 / ffafaa95 = MAME's `prophet5r30` | `z:\firmwares\Sequential Circuits Prophet-5 3.0 V8.1.zip` -> `re/sequential/prophet-5/work/p5_v81.bin` (0000-0BFF) |
| Rev 2 OS 7.0c (the cassette retrofit's OS) | `...Prophet 5 Rev 2.0 v7.0c.zip` -> `work/p5_v70c.bin` |
| Rev 3.3: only Bob Grieb's (Tauntek) diagnostics EPROM | `...Prophet 5 Rev 3.3.zip` (`p5diags.bin`, same as in the 3.0 zip) |
| The hardware map, pot / switch / latch / CV names from the Rev 3.0 technical manual | MAME `src/mame/sequential/prophet5.cpp` -> `re/sequential/prophet-5/dl/mame/` |
| MIDI kit: "1000 - Prophet 5 - MIDI Implementation" (formats, program bit map, front panel selections), "System Exclusive Description" (program A41 byte by byte), "How to perform MIDI dumps" (ROM 10.5: no F7), MIDI Installation Manual (MIDI-5 control summary: versions 10.1-10.5) | users.telenet.be/prophet-5 (archive.org) -> `re/sequential/prophet-5/dl/telenet/` |
| Factory banks 1 and 3 as SysEx (40 dumps each, programs 0-39 / 80-119, each closed by F0 instead of F7) and as 11 kHz tapes | the same site -> `dl/telenet/banks/` |
| Operation Manual Rev 3.3 (CM1000D, Feb 1982; scanned): panel, cassette procedure (4-6, 4-7) | the same site -> `dl/telenet/Prophet_5_Rev_3.x_Operation_Manual.pdf` |
| Tauntek's V10.6 instructions (the SCI 10.5 code plus F7, a dump of all 120, NV settings, Uni1) and diagnostics | tauntek.com/Prophet5.htm -> `dl/tauntek/` |
| u-he's Prophet 5 to Repro-5 converter (reads Rev 1/2 and Rev 3 SysEx and tapes; David Clarke's utilities) | `dl/u-he/` (read, not run) |

Names: the Prophet-5 has no text display (two LED digits for bank and program), so parameters carry the panel's
legends (Rev 3.3 manual, section 2) and the program bit map's names; each was matched through the OS to the
schematic's pot and switch names (check 1 below).

## The program (24 bytes)

As the OS keeps it in the program memory (0C00 + 24 x (8 x bank + program), 0x0814; Rev 3.3 three blocks of 40) and
as the MIDI kit dumps it. Byte n:

- **bits 0-6: knob n** (0-127), in the OS's scan order (0x02C9: pot mux addresses 18-1F, 28-2F, 30-37 = MAME's pot
  muxes 2, 1, 0): 0 Filter Attack, 1 Filter Decay, 2 Filter Sustain, 3 Filter Release, 4 Amp Attack, 5 Amp Decay,
  6 Amp Sustain, 7 Amp Release, 8 Cutoff, 9 Filter Envelope Amount, 10 Mixer Osc B, 11 Osc B Pulse Width, 12 Mixer
  Osc A, 13 Osc A Pulse Width, 14 Mixer Noise, 15 Resonance, 16 Glide, 17 LFO Frequency, 18 Wheel-Mod Source Mix,
  19 Poly-Mod Osc B, 20 Poly-Mod Filter Env, 21 Osc A Frequency, 22 Osc B Frequency, 23 Osc B Fine.
- **bit 7: switch n** for n = 0-21, the bits of the program latches U335 (bytes 0-7), U334 (8-15), U333 (16-21) at
  1080-1082 (gathered when a program loads, 0x07DD; put back when one is stored, 0x0800; panel toggles 0x06BD;
  written to ports 30-32 at 0x0563): 0 Osc A Pulse, 1 Osc A Sawtooth, 2 Sync, 3 Osc B Sawtooth, 4 Osc B Triangle,
  5 Osc B Pulse, 6 Osc B Keyboard, 7 Unison (the key assigner, 0x0366), 8 Poly-Mod Freq A, 9 Poly-Mod PW A,
  10 Poly-Mod Filter, 11 LFO Sawtooth, 12 LFO Triangle, 13 LFO Square, 14 Filter Keyboard, 15 Release (the envelope
  code, 0x0541), 16 Wheel-Mod Freq A, 17 Freq B, 18 PW A, 19 PW B, 20 Filter, 21 Osc B Lo Freq.
- **bytes 22-23 bit 7**: no panel switch (switch row 2 bits 6-7 are not fitted) and no latch output (U333 bits 6-7
  are not connected); OS V8.1 only copies them (gather and store). Kept as read, shown read-only. Tauntek's 10.6
  keeps its Uni1 mode in one of them.

What the OS does with the values (V8.1, run in check 2):

- Knobs 0-20 go to CV channels 0-20 (0x052B, refreshed by 0x0585): attack and decay inverted (7Ah - value), sustain,
  cutoff and the rest as they are; the releases inverted, or 64h (a short release) when the Release switch is off
  and the release footswitch is not held.
- **Osc A Frequency**: semitones = half the value, at most 48 (0x0384: four octaves in semitone steps; 97-127 play
  as 48). **Osc B Frequency** the same, or with Lo Freq on the whole value (0x0391; clamped to 108 with the key
  added, 0x03D2). **Osc B Fine**: twice the value added to oscillator B's pitch word (0x04D5-0x04E3; the manual: up
  to a semitone).
- Edit buffer 10E0 (24 bytes; its bit 7s are cleared by the gather), pot readings 10C8 (bit 7: a pot "locked" to the
  loaded program until it moves 2 steps, 0x02C9), bank 1090 (0-4), program 1091 (0-7), BANK SELECT steps the bank
  (0x07AE), RECORD then a program button stores (0x071D), PRESET toggles preset mode.

## Cassette (sequential-prophet-5-tape.js, the Tape page)

From OS V8.1 (0x0855-0x0995), checked both ways in the emulator:

- **Saving** (hold RECORD, press TO TAPE; 0x086C): the whole memory (0C00-0FBF, 960 bytes) or, with BANK SELECT also
  held, one bank (192 bytes; holding BANK SELECT steps the bank first, so the manual says "select the bank before the
  one you want"), then the sum of the bytes (mod 256). About 49 s for 40 programs (the manual: about 40 s).
- **Loading** (back-panel RECORD on Enable, hold RECORD, press FROM TAPE; 0x0855 -> 0x08DC): the same length into the
  memory; when the sum matches the OS restarts (JP 0: tuning, then program 1-1), else the FROM TAPE LED blinks
  (0x083C). Right after a save (I = FFh) FROM TAPE compares instead (verify), restarting when all match. A Rev 3.3
  loads into the file shown (40 programs).
- **Signal** (0x097E, CPU 2.5 MHz): each bit is a gap (2160-2279 T-states after the previous bit's last change) and
  then 13 level changes 586 T-states apart (a 1, about 2.13 kHz) or 4 changes 2344 apart (a 0, about 533 Hz); a
  leader of 5632 ones (22 x 256), one 0 (the start bit), the bytes from bit 7 down, the sum. The writer's gaps are
  modelled exactly (TAPE_T): the editor's edges fall within 2 us of the OS's over a whole save.
- **Reading** (0x08DF): waits for 0.35 ms without a change, takes the next change as a bit's start and counts the
  changes in the next 3.22 ms (158 samples of 51 T-states): over 7 is a 1; the leader needs ones, then a bit of 2-4
  changes is the start bit. The editor's reader does the same on the zero crossings of a recording (a running mean
  removed, hysteresis 25 % of the peak), at the nominal speed and 3 % / 6 % slower or faster if the sum fails.
- The Tape page reads a WAV recording (any rate, mono or stereo) into file A, B or C (a bank tape into a chosen bank),
  takes .syx files (with or without F7) and Branch Library entries, writes WAV files of a file (40) or one bank (8)
  for FROM TAPE, .syx files, and Branch Library entries; Edit / Put here exchange programs with the Program page.

## MIDI (Sequential's MIDI kit, OS 10.x: from documents, not run)

From the MIDI implementation sheet, the SysEx description, the MIDI-5 control summary, Tauntek's notes and the
factory dumps (no OS image: see the verdict):

- Sent: notes 36-96 on the channel; program change 0-39 when a program is selected on the panel (64-103 in Scale
  mode); `F0 01 01 pp` + the 24 bytes as 48 nibbles (low first) when RECORD + 2 is pressed (the current program) or on
  request. **OS 10.5 sends no F7** ("How to perform MIDI dumps"; Tauntek); Web MIDI drops such a message, so reading
  programs needs Tauntek's 10.6 (adds F7; RECORD + 7 sends all 120) or an interface that closes the message.
- Received: notes (velocity ignored, 64 assumed), CC 125-127 notes off, program change 0-39 / 64-103 when enabled
  (RECORD + 1; it selects within the file shown, as the panel does), pitch bend when enabled (RECORD + 3 / 4: wide,
  medium, narrow), `F0 01 00 pp` (a program request, pp 0-119), `F0 01 01 pp` + 48 nibbles (stores program pp; the
  NVRAM takes it only with the back-panel RECORD switch on Enable), F6 tune request. Omni / poly RECORD + 6, channel
  RECORD + 8 (steps 1-16), voice defeat RECORD + 1 + 8.
- The factory files' 40 dumps are the same bytes as the factory tapes read by OS V8.1's own loader (check 3): the MIDI
  kit dumps the program memory as the Rev 3.0 OS keeps it. SCI's A41 example = factory program 24 of file A.
- The editor: Edit reads a slot (`F0 01 00 pp F7`), Store writes it, Play sends program change slot - 40 x file,
  Send writes A58 (program 39) and selects it; complete dump: 120 requests (files B and C optional, for Rev 3.3), each
  waiting for its answer (0.1 s a program).

## Emulator check (tools/sequential/p5_board.mjs, check_p5.mjs)

`node tools/sequential/check_p5.mjs [rom] [--quick]` runs OS V8.1 on the JS Z80 (tools/art/emu/z80.mjs) with the
board of MAME's driver: ROM 0000-0BFF, program memory read at 0C00 / written at 8C00 only with RECORD ENABLE, RAM
1000-13FF, the switch matrix (rows 0-4), the pot muxes and the ADC comparator (pots as numbers the OS's tracking ADC
settles on), the program latches, the S&H muxes and DAC (CV channels as MAME numbers them), the cassette in / out by
T-state. The tune counter reads 1 (each tuning step runs to its time-out: a boot takes about 12 s of emulated time).

1. **Names**: each of the 24 knobs (by MAME's schematic name) moved on the emulated panel and the program
   stored with RECORD + a program button: only the editor's byte of that name changes, by the value set; each of the
   22 switches pressed and stored: only bit 7 of the editor's byte changes.
2. **Meaning** (40 programs): selected with BANK SELECT and the program buttons, the latches equal the editor's
   switches, CVs 0-20 the knob values as above, the semitones at 0x03A1 the editor's freqSemis(), the Osc B Fine
   addition twice the value.
3. **Tape**: save (all, a bank) decoded by the editor, its writer within 2 us of the OS's; the editor's WAV loaded
   (all, a bank, at 44.1 and 22.05 kHz) and verified; the factory tapes 1 and 3 loaded by the OS = the factory SysEx.
4. **SysEx**: SCI's A41 example and the editor's messages.

## Left open

- The MIDI kit's OS (10.5) or Rev 3.3's OS (9.7): not in the collection, not online (Wine Country Sequential sells
  10.5 EPROMs; Tauntek sells 10.6). Wanted to run the SysEx side (and Rev 3.3's three files and tape) against the
  editor.
- A hardware check (no unit).
- Rev 1 / 2 programs (OS 7.0c's cassette retrofit: same signal, another layout): needs the Rev 2 pot and switch
  wiring (technical manual) to name its bytes; then the Tape page could read and write Rev 2 tapes.
- Conveniences: playing a tape straight to the audio output and recording from the input (Web Audio) instead of WAV
  files; a direct converter to the Prophet-5 Rev4. Note for the Rev4: its OS 2.1.0 holds an importer of these
  24-byte programs (0x2003464C, SysEx command 04) but its SysEx dispatcher's first pass (0x20034C1C) returns 0 for
  command 04, so the import is never reached; its table (which Rev4 byte takes which original byte) would serve a
  converter.
