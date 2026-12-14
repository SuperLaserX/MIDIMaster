# Lexicon LXP-15: MIDI implementation from the v2.00 firmware

Source: `Lexicon LXP-15 v2.zip` (`Lxp15 v2.BIN`, one 64 KB EPROM, Z80 code; the power-up screen reads
"Lexicon LXP-15  Version 2.00 / Copyright 1994 Lexicon, Inc."). Work copies are in `re/fx/lexicon-lxp15/fw/`
(also v1.31 from `Lexicon LXP-15 v1.31.zip`, U45, "Copyright 1991", not covered: see Open). Listings
`re/fx/lexicon-lxp15/lxp15_v2_A.lst` and `_B.lst` come from `tools/lexicon/lxp15_dis.py` (one per bank; it
follows the cross-bank thunks and the stackless `LD IY,return / JP routine` calls of the start-up code):

    python -I tools/lexicon/lxp15_dis.py re/fx/lexicon-lxp15/fw/lxp15_v2.bin re/fx/lexicon-lxp15/ A:00e5 A:0f0e A:3687 B:1819 B:2155 B:2352

The tables (`js/devices/defs/lexicon-lxp15-fw.js`) come from `tools/lexicon/lxp15_fw.py`, which runs the
firmware in the Z80 emulator (`tools/art/z80.py`, board model `tools/lexicon/lxp15_board.py`, panel driver
`tools/lexicon/lxp15_emu.py`, page survey `tools/lexicon/lxp15_survey.py`) and works the front panel
(about two hours; `--cache DIR` keeps every stage):

    python -I tools/lexicon/lxp15_fw.py re/fx/lexicon-lxp15/fw/lxp15_v2.bin js/devices/defs/lexicon-lxp15-fw.js --cache re/fx/lexicon-lxp15/cache

The test vectors (`tests/lexicon-lxp15.vectors.json`: the firmware's replies to every request, and what its
receiver did with dumps) come from the same tool with the stage `vectors` and the vectors file as output.

**Not checked on hardware** (no LXP-15 is connected): validated in an emulator of its OS, not on hardware. The
v2.00 firmware runs from reset in a JS Z80 board (`tools/lexicon/emu`) against the editor's own messages: see
"Emulator check". The unit tests also use the definition's simulator and the vectors.

## Hardware as the firmware uses it

- CPU 0000-7FFF is one 32 KB bank of the EPROM: `OUT (80h)` bank A (image 0000-7FFF), `OUT (40h)` bank B
  (image 8000-FFFF). The first 1 KB is the same in both. The firmware keeps the bank in the I register;
  cross-bank calls go through thunks `LD BC,target / JP 018D` (bank B) and `JP 0195` (bank A).
- 8000-A17F: the 128 registers (67 bytes each); A180-A200: the active setup (129 parameters); BD00 / BE00 the
  event queues; stack below BC80; E000-E3FF RAM shared with the slave processor (the DSP host).
- Interrupt mode 1: RST 38h jumps through A372h; a timer interrupt about every 300 instructions; the panel is
  read every 32nd interrupt (68EF).
- LCD 2 x 40 (HD44780 type): port 03 command, 02 data, 01 status, 00 data read. Line 1 shows the setup, line 2
  the five soft-button names (or the long name and value of the parameter ADJUST works on, at column 8 / 20).
- MIDI: an 8251 UART, 28h data, 29h status / command (mode 4Eh). Receiver 3687 (bank A): a state machine
  (next-state addresses A667h for data bytes, A581h for channel messages).
- Panel: port 20h bits 4 / 5 select a key row read on 30h bits 0-2 (active low): soft buttons 1-5 and VIEW;
  port 38h holds two 4-bit gray-coded encoders (high nibble ADJUST, low nibble PAGE, table 69CA); 20h bits
  0-3 the meter LEDs; 18h-1Eh the ADC for the foot pedals.
- Holding VIEW at power-up starts the diagnostics (they need the slave processor, so the emulator starts the
  system at 00E5, after them). First power-up copies the 128 ROM presets into the registers.

## The active setup and the registers

The active setup is 129 parameters; parameter n is RAM A180h + n, and every parameter message, request and
dump uses the same numbers. Every value is 7 bits; 14-bit values take two parameters, low 7 bits first.

| Parameters | Meaning |
|---|---|
| 0 | algorithm: 1 Dly/Rvb, 2 Pch/Dly, 3 Gate, 4 Plate, 5 ChorDly (PAGE 6, Algthm) |
| 1-26 | the algorithm's parameters (each algorithm reads the same bytes its own way: see the tables below) |
| 27-54 | four patches of 7: Src, Thresh, Dest, Scale (14 bits), Offset (14 bits, signed) |
| 55-66 | the name, 12 characters 20h-7Eh (PAGE 14) |
| 67-124 | the unit's settings (PAGE 0, 11-13, 15) and working values: the active setup dump carries them |
| 125-128 | working values the dump leaves out |

Of 67-124: 71-72, 77-78, 89-90 are working values the settings set (see "What the unit does itself"), 98-124
the global patch Source of each Dest; 83, 92 and 93 are read by no code by address and shown on no page (the
SysEx Transmit page has no name for them): the editor shows them as stored.

A register (and a ROM preset) is parameters 0-66. The 128 ROM presets are at 42DCh in bank A (67 bytes each).
Changing the algorithm changes parameter 0 only.

Every change made on the panel is sent at once as a parameter message (2n pp vv, or 5n pp lo hi for 14-bit
values); the unit takes the same messages and stores them without checking the range (a value the panel
cannot reach is shown with whatever the display routine makes of it).

### How the tables were made

For every algorithm (set with a received parameter message) and every PAGE position 1-10 the generator
presses each soft button and turns ADJUST: the message the change sends names the parameter and its form;
turning to both ends gives the range (a 14-bit value that turns round through 0 is signed: the patch
Offsets); the 7-bit parameters are then stepped one detent at a time over their whole range, which shows the
values the panel reaches (the patch Src and Dest lists end with a jump to 127, an unused patch). The text for
each value comes from the parameter's own display routine (the firmware keeps it at A6ACh for the selected
parameter; bank B 17B5 / 17CE delays, 1A9E percent, 1BB7 pan, 1EDD decay, 1FC1 size, 2111 source, 2133
destination, 2155 scale, 2352 offset, ...), run with each value put in the active setup, and checked
against the panel's own screens for the values it stepped through. The 7-bit tables cover 0-127, so the
values the ROM presets keep outside a panel range have their text too.

The patch Scale and Offset are shown by the unit in the units of the patch's destination (2155 / 2352 call
the destination's display routine with a scaled value, parameter number 5Ch). The tables below hold the texts
the unit shows with no destination (percent of full scale); the editor shows the texts of the patch's Dest,
from `js/devices/defs/lexicon-lxp15-patch.js` (every Scale and Offset value for every Dest of every algorithm,
made by running 2155 / 2352 in the emulator: `tools/lexicon/emu/lxp15_patch_texts.mjs`).

## SysEx

`F0 06 06 <function, n> ... F7`: Lexicon (06), LXP-15 (06); n is the MIDI channel (MIDIchn; any with
Omni). The checksum (cs) is the sum of the data bytes AND 7Fh.

| Message | Meaning |
|---|---|
| `0n 7D <125> cs` | active setup, parameters 0-124 (sent on request or from PAGE 12) |
| `1n rr 43 <67> cs` | register rr (0-127) |
| `4n 43 00 <8576> cs` | all 128 registers |
| `7n 00 02 <256> cs` | program map |
| `2n pp vv` | parameter pp = vv |
| `5n pp lo hi` | parameter pp = lo + 128 hi (14 bits; pp and pp + 1) |
| `3n 60` / `61 rr` / `62 pp` / `65 pp` / `64` / `66` | requests: active setup, register rr, parameter pp as 2n or as 5n, all registers, program map |
| `6n 70 rr` | store the active setup into register rr |
| `6n 71 rr` | load register rr |

- The active setup dump cannot be sent back to a v2.00 unit: its receiver (376A) takes the 0n message only
  with a count of 81h (129 parameters), and 81h is a status byte, which ends the message. v1.31 sent and took
  0n 7D. The editor sets the active setup with parameter messages.
- Register dumps and Store are refused while Memory Protect is On ("Dump Failed: Memory Protected", "MIDI
  Store Failed: Memory Protected"); the all-registers dump is written straight into the registers as it
  arrives, even then.
- Program changes follow PgmChg on PAGE 13: OFF, PRE (presets), REG (registers) or the map.
- Real time: F8 clock (tempo), FA, FC, FF (reset).

## Program map

256 bytes, entry n at 2n: the number 0-127, then 20h for a register, 10h for a preset, 0 for OFF. PAGE 13
edits it: PgmChg on Map n, MapVal Reg 1-128, Pre 1-128, OFF.

## The editor

- Active setup (the register part): every parameter of the five algorithms with the unit's text for every
  value (the patch Scale and Offset in the units of the Dest), the four patches, the name; live parameter
  messages (the algorithm and Rename too; the patch Offset read back after Src, Thresh, Dest and Scale);
  parameter messages from the unit (panel changes) are taken; Get requests the active setup (3n 60); Send to
  the active setup as parameter messages; Store into register (6n 70); registers 1-128 (request 3n 61, store as
  Store + a register dump, play with 6n 71) and the ROM presets 1-128 (from the firmware; play sends Preset,
  2n 4C, another number first).
- Settings: PAGE 0, 11-13 and 15 items (MIDI channel, display contrast and brightness, Memory Protect, Disp
  Update, PgmChg, global patch Dest (its list follows the algorithm) / Source / Mode, setup numbers), live, with
  the unit's side effects; the global patch Source of each Dest (98-124); the other setup bytes read only,
  named by what sets them.
- Program map: the 128 entries, sent as a 7n dump.
- Complete dump: all registers, the map, the active setup with the settings (sent back as parameter messages).
- Simulator and translator (algorithm and the reverb / delay / modulation values as fractions; exact bytes
  within the family).

## What the unit does itself

Found by running the v2.00 firmware in the emulator; the editor models each one (or reads the value back):

- **Loads wait.** Preset (76), Registr (75) and Setup # (77) load a setup 1024 timer interrupts (297 ms) after
  the change (6BF0, the pending time at A6A7h), then set up the DSP (about 0.55 s); a parameter sent before the
  load is overwritten. They load only when the number changes: Play sends another preset number first (within
  the 297 ms only the last one loads). Setup # loads from the kind loaded last (78: 1 preset, 0 register), so a
  ROM preset is played with Preset, not Setup #. Register loads (6n 71) and program changes load at once.
- **Side effects of the settings** (modelled by the Settings page): Preset / Registr also set 77 and 78; Setup #
  sets Reg # (91); PreScan / RegScan set 71 (number) and 72 (1 presets, 0 registers); the SysEx Transmit Param /
  Registr set 89 (number) and 90 (0 parameter, 1 register, 2 All Registers / Midi Map Table); PgmChg on map
  entry n shows the entry in MapVal, and MapVal then writes the entry into the map; the global patch keeps one
  Source for each Dest at 98 + Dest (98-125; 125, for Setup -, is outside the dump): Dest shows that source in
  Source, and Source writes it.
- **The patch Offset is the patch output.** While a patch has a Src and a Dest, the unit writes
  (source value - Thresh) x (Scale - 256) / 4 into its Offset whenever that changes (3174: the source moves,
  or Src, Thresh, Scale or Dest is set); Src Off sets it to 0. With the LFO as source it changes all the time.
  The editor reads the Offset back after Src, Thresh, Dest and Scale edits (3n 65).
- **The global patch** (PAGE 13 Mode Delayed or Immed) sets each destination parameter from its source (a MIDI
  controller) when the controller moves; Immed also sets them again from the controllers received so far when
  a setup loads. The Setup page shows such changes after Get; the simulator does the same.
- **The Mix is muted** while the DSP is set up for an algorithm or a Room Size (0, then the value again): nothing
  is kept.
- **Register number bug.** The receiver keeps a register dump's number as a 16-bit word whose high byte is left
  from the last 14-bit parameter message (5n pp lo hi); after one with hi > 0 a register dump is copied to
  8000h + 67 x (n + 256 hi): across two other registers, into the work RAM or nowhere. Store (6n 70) and 5n with
  hi 0 clear it. The editor sends Store into the same register before each register dump (the dump replaces
  what Store wrote).
- **Pacing.** The receiver (the 8251 read once per timer interrupt, 290 us for 320 us bytes) loses no byte, and
  parameter messages wait in a 128-event queue, but register, map and setup dumps share one buffer the main loop
  empties (about 12 ms after the last byte), and the main loop stops for up to 0.7 s while the DSP is set up
  (algorithm 0.5 s, Room Size 0.4 s, register load 0.55 s, program change 0.67 s). def.gapAfter: 1 s after
  Preset / Registr / Setup #, 0.65 s after a register load, 0.6 s after an algorithm, 0.45 s after Room Size, a
  dump's wire time + 20 ms. The all-registers request is answered after about 1 s (the unit sums the 8576 bytes
  first), about 4 s in all.

## Emulator check

`tools/lexicon/emu/` runs the v2.00 image from reset in the JS Z80 core of `tools/art/emu/z80.mjs` (no unit is
connected; this stands in for the hardware check):

- `board.mjs`: the board as the firmware addresses it: the two EPROM banks (OUT 80h / 40h), RAM, the LCD with
  reads (the Display Test reads it back), an 8251 model (reset sequence, mode, commands, TxRDY / RxRDY, overrun)
  at 31250 baud, the timer interrupt latched until taken at 3449 Hz (from the firmware: the LFO Rate display
  shows the phase increment / 76 as hundredths of a hertz with 800 x 256 phase steps every 128th interrupt; the
  1024-interrupt load delay is then 297 ms), key rows and gray encoders, a 4 MHz CPU (assumed; the debounce loop
  24AF is then 10 ms; every check also passes at 3, 6 and 8 MHz). The power-up runs as it is (Display Test, bank
  check, ROM checksums, RAM test and the Interrupt Test pass); the slave processor's tests are answered as
  passed (the slave and the DSP are not emulated). The empty RAM makes the first power-up.
- `check_editor.mjs lxp15` (19 s; `--quick` in `tests/lexicon-emu.test.js`; `--mhz=n`): the editor's own
  functions (param writeParam + send / sendParam and after(), actions, slots, Get through request / match /
  decode, receive, def.requests / fullDump / libraryItems / fromSyx / rewriteOnSend, gapAfter) against the
  unit. 17 checks, all equal:
  - power-up and first power-up: the 128 registers equal the editor's ROM presets, the active setup equals its
    first power-up setup, the map is empty;
  - texts that follow other values: the global Dest list of each algorithm through the unit's destination
    routine; the patch Scale and Offset texts for every Dest of every algorithm (sampled values) through the
    unit's 2155 / 2352 equal the editor's;
  - every request (setup, registers, parameters in both forms, all registers, map) answered with the RAM; Get on
    every page;
  - Play: all 128 ROM presets (after a register load) and registers;
  - 517 live edits (every parameter of all five algorithms at both ends and the middle, each algorithm first)
    with 236 patch Offsets read back, Rename;
  - Send to the active setup and Store into register for each algorithm, register stores into 1, 2, 127, 128
    read back and played, all 128 names;
  - the register number bug reproduced and avoided; Memory Protect; every setting at both ends with its side
    effects; MIDI channel and Omni; the program map and program changes in every PgmChg mode; the setup dump
    refused; the global patch in Delayed and Immed;
  - the complete dump sent back after changes, a second dump equal (the Offset of an LFO-driven patch is not
    compared: it moves);
  - pacing: 128 register dumps at the librarian's pace, 300 live edits 20 ms apart, Play followed at once by an
    edit, a dump and Store: no overrun, no receive error, no timer interrupt lost.
- `lxp15_patch_texts.mjs` generates `js/devices/defs/lexicon-lxp15-patch.js` (about 3 minutes): the patch
  Scale and Offset texts in the units of each Dest of each algorithm (44 distinct tables), from the unit's
  display routines.

## Open

- A hardware check.
- v1.31 (1991): a different program (its texts ask to "Press LOAD"); same SysEx framework, no program map
  message, 0n 7D both ways. Not compared parameter by parameter.

## Tables

Generated from the tables (value: first .. last text, and how many values the panel reaches). MapVal shows --- while PgmChg is OFF, PRE or REG; with PgmChg on a map entry it shows the map values (Reg 1-128, Pre 1-128, OFF). Load and Send are actions on parameter 127, outside the setup dump. The global patch Dest list is shown with the Dly/Rvb names.

### 1 Dly/Rvb

| PAGE / button | Name | Long name | Setup | Values (panel) |
|---|---|---|---|---|
| 1 / 1 | Glidely | Glide Delay | 1-2 (14 bits) | 0..9983: 0us .. 638ms (9984) |
| 1 / 2 | Gldfbk | Glide Fdbk | 3 | 0..127: 0% .. 100% (128) |
| 1 / 3 | Delay 2 | Delay 2 | 4-5 (14 bits) | 0..8959: 0us .. 179ms (8960) |
| 2 / 4 | HiCut | High Cut Frq | 17 | 0..15: 320Hz .. Full (16) |
| 2 / 5 | LoCut | Low Cut Freq | 18 | 0..31: Full .. 1.35kHz (32) |
| 3 / 1 | Decay | Decay Time | 12 | 0..15: 0.6s .. Infinit (16) |
| 3 / 2 | Treble | Treble Decay | 13 | 0..15: 320Hz .. Full (16) |
| 3 / 3 | BassMpy | Bass Multply | 14 | 0..31: 0.35x .. 2.50x (32) |
| 3 / 4 | Size | Room Size | 15 | 0..63: 8Meter .. 71Meter (64) |
| 3 / 5 | Diffus | Diffusion | 16 | 0..100: 0% .. 100% (101) |
| 4 / 1 | InLevl | Input Level | 24 | 0..127: 0% .. 100% (128) |
| 4 / 2 | Mix | Output Mix | 22 | 0..127: 0% .. 100% (128) |
| 4 / 3 | Wet Pan | Wet Pan | 20 | 0..126: 100%L .. 100%R (127) |
| 4 / 4 | Dry Pan | Dry Pan | 21 | 0..126: 100%L .. 100%R (127) |
| 4 / 5 | OutLevl | Output Level | 23 | 0..127: 0% .. 100% (128) |
| 5 / 1 | LFO Rat | LFO Rate | 25 | 0..127: 0.03Hz .. 4.84Hz (128) |
| 5 / 2 | Rvb Mix | Reverb Mix | 19 | 0..127: 0% .. 100% (128) |
| 7 / 1 | Src 1 | Patch Src 1 | 27 | 0..127 (with jumps): 0 .. Off (79) |
| 7 / 2 | Thresh1 | Threshold 1 | 28 | 0..127: 0 .. 127 (128) |
| 7 / 3 | Dest 1 | Patch Dest 1 | 29 | 1..127 (with jumps): Glidely .. - (26) |
| 7 / 4 | Scale1 | Pch Scale 1 | 30-31 (14 bits) | 0..511: -200% .. 199% (512) |
| 7 / 5 | Offset1 | Offset Pch 1 | 32-33 (14 bits, signed) | -8192..8191: -202% .. 201% (16384) |
| 8 / 1 | Src 2 | Patch Src 2 | 34 | 0..127 (with jumps): 0 .. Off (79) |
| 8 / 2 | Thresh2 | Threshold 2 | 35 | 0..127: 0 .. 127 (128) |
| 8 / 3 | Dest 2 | Patch Dest 2 | 36 | 1..127 (with jumps): Glidely .. - (26) |
| 8 / 4 | Scale2 | Pch Scale 2 | 37-38 (14 bits) | 0..511: -200% .. 199% (512) |
| 8 / 5 | Offset2 | Offset Pch 2 | 39-40 (14 bits, signed) | -8192..8191: -202% .. 201% (16384) |
| 9 / 1 | Src 3 | Patch Src 3 | 41 | 0..127 (with jumps): 0 .. Off (79) |
| 9 / 2 | Thresh3 | Threshold 3 | 42 | 0..127: 0 .. 127 (128) |
| 9 / 3 | Dest 3 | Patch Dest 3 | 43 | 1..127 (with jumps): Glidely .. - (26) |
| 9 / 4 | Scale3 | Pch Scale 3 | 44-45 (14 bits) | 0..511: -200% .. 199% (512) |
| 9 / 5 | Offset3 | Offset Pch 3 | 46-47 (14 bits, signed) | -8192..8191: -202% .. 201% (16384) |
| 10 / 1 | Src 4 | Patch Src 4 | 48 | 0..127 (with jumps): 0 .. Off (79) |
| 10 / 2 | Thresh4 | Threshold 4 | 49 | 0..127: 0 .. 127 (128) |
| 10 / 3 | Dest 4 | Patch Dest 4 | 50 | 1..127 (with jumps): Glidely .. - (26) |
| 10 / 4 | Scale4 | Pch Scale 4 | 51-52 (14 bits) | 0..511: -200% .. 199% (512) |
| 10 / 5 | Offset4 | Offset Pch 4 | 53-54 (14 bits, signed) | -8192..8191: -202% .. 201% (16384) |

### 2 Pch/Dly

| PAGE / button | Name | Long name | Setup | Values (panel) |
|---|---|---|---|---|
| 1 / 1 | Predely | Pre Delay | 1-2 (14 bits) | 0..16383: 0us .. 1.04s (16384) |
| 1 / 2 | PdlyFbk | PreDly Fdbk | 3 | 0..127: 0% .. 100% (128) |
| 1 / 3 | Delay L | Left Delay | 4-5 (14 bits) | 0..16255: 0us .. 325ms (16256) |
| 1 / 4 | Feedbak | Feedback | 6 | 0..126: 0% .. 100% (127) |
| 1 / 5 | Delay R | Right Delay | 7-8 (14 bits) | 0..16255: 0us .. 325ms (16256) |
| 2 / 1 | Pitch | Pitch Enable | 9 | 0..1: Off .. On (2) |
| 2 / 2 | Intervl | Pitch Intrvl | 10 | 0..36: -2 Oct .. Octave (37) |
| 2 / 3 | PchFine | Pitch Fine | 11 | 0..127: -64 .. 63 (128) |
| 2 / 4 | HiCut | High Cut Frq | 17 | 0..15: 320Hz .. Full (16) |
| 2 / 5 | LoCut | Low Cut Freq | 18 | 0..31: Full .. 1.35kHz (32) |
| 3 / 1 | Decay | Decay Time | 12 | 0..14: 0.6s .. 6.1s (15) |
| 3 / 2 | Treble | Treble Decay | 13 | 0..15: 320Hz .. Full (16) |
| 3 / 3 | BassMpy | Bass Multply | 14 | 0..31: 0.35x .. 2.50x (32) |
| 3 / 4 | Size | Room Size | 15 | 0..25: 8Meter .. 33Meter (26) |
| 3 / 5 | Diffus | Diffusion | 16 | 0..100: 0% .. 100% (101) |
| 4 / 1 | InLevl | Input Level | 24 | 0..126: 0% .. 100% (127) |
| 4 / 2 | Mix | Output Mix | 22 | 0..127: 0% .. 100% (128) |
| 4 / 3 | Wet Pan | Wet Pan | 20 | 0..126: 100%L .. 100%R (127) |
| 4 / 4 | Dry Pan | Dry Pan | 21 | 0..126: 100%L .. 100%R (127) |
| 4 / 5 | OutLevl | Output Level | 23 | 0..127: 0% .. 100% (128) |
| 5 / 1 | LFO Rat | LFO Rate | 25 | 0..127: 0.03Hz .. 4.84Hz (128) |
| 5 / 2 | Rvb Mix | Reverb Mix | 19 | 0..127: 0% .. 100% (128) |
| 7 / 1 | Src 1 | Patch Src 1 | 27 | 0..127 (with jumps): 0 .. Off (79) |
| 7 / 2 | Thresh1 | Threshold 1 | 28 | 0..127: 0 .. 127 (128) |
| 7 / 3 | Dest 1 | Patch Dest 1 | 29 | 1..127 (with jumps): Predely .. - (26) |
| 7 / 4 | Scale1 | Pch Scale 1 | 30-31 (14 bits) | 0..511: -200% .. 199% (512) |
| 7 / 5 | Offset1 | Offset Pch 1 | 32-33 (14 bits, signed) | -8192..8191: -202% .. 201% (16384) |
| 8 / 1 | Src 2 | Patch Src 2 | 34 | 0..127 (with jumps): 0 .. Off (79) |
| 8 / 2 | Thresh2 | Threshold 2 | 35 | 0..127: 0 .. 127 (128) |
| 8 / 3 | Dest 2 | Patch Dest 2 | 36 | 1..127 (with jumps): Predely .. - (26) |
| 8 / 4 | Scale2 | Pch Scale 2 | 37-38 (14 bits) | 0..511: -200% .. 199% (512) |
| 8 / 5 | Offset2 | Offset Pch 2 | 39-40 (14 bits, signed) | -8192..8191: -202% .. 201% (16384) |
| 9 / 1 | Src 3 | Patch Src 3 | 41 | 0..127 (with jumps): 0 .. Off (79) |
| 9 / 2 | Thresh3 | Threshold 3 | 42 | 0..127: 0 .. 127 (128) |
| 9 / 3 | Dest 3 | Patch Dest 3 | 43 | 1..127 (with jumps): Predely .. - (26) |
| 9 / 4 | Scale3 | Pch Scale 3 | 44-45 (14 bits) | 0..511: -200% .. 199% (512) |
| 9 / 5 | Offset3 | Offset Pch 3 | 46-47 (14 bits, signed) | -8192..8191: -202% .. 201% (16384) |
| 10 / 1 | Src 4 | Patch Src 4 | 48 | 0..127 (with jumps): 0 .. Off (79) |
| 10 / 2 | Thresh4 | Threshold 4 | 49 | 0..127: 0 .. 127 (128) |
| 10 / 3 | Dest 4 | Patch Dest 4 | 50 | 1..127 (with jumps): Predely .. - (26) |
| 10 / 4 | Scale4 | Pch Scale 4 | 51-52 (14 bits) | 0..511: -200% .. 199% (512) |
| 10 / 5 | Offset4 | Offset Pch 4 | 53-54 (14 bits, signed) | -8192..8191: -202% .. 201% (16384) |

### 3 Gate

| PAGE / button | Name | Long name | Setup | Values (panel) |
|---|---|---|---|---|
| 1 / 1 | Predely | Pre Delay | 1-2 (14 bits) | 0..8191: 0us .. 262ms (8192) |
| 1 / 2 | PdlyFbk | PreDly Fdbk | 3 | 0..127: - 98% .. 98% (128) |
| 3 / 1 | Slope | Slope | 12 | 0..127: 0 .. 127 (128) |
| 3 / 2 | Treble | Treble Decay | 13 | 0..15: 320Hz .. Full (16) |
| 3 / 4 | Size | Room Size | 15 | 0..31: 8Meter .. 39Meter (32) |
| 3 / 5 | Diffus | Diffusion | 16 | 0..127: 0% .. 100% (128) |
| 4 / 1 | InLevl | Input Level | 24 | 0..127: 0% .. 100% (128) |
| 4 / 2 | Mix | Output Mix | 22 | 0..127: 0% .. 100% (128) |
| 4 / 3 | Wet Pan | Wet Pan | 20 | 0..126: 100%L .. 100%R (127) |
| 4 / 4 | Dry Pan | Dry Pan | 21 | 0..126: 100%L .. 100%R (127) |
| 4 / 5 | OutLevl | Output Level | 23 | 0..127: 0% .. 100% (128) |
| 5 / 1 | LFO Rat | LFO Rate | 25 | 0..127: 0.03Hz .. 4.84Hz (128) |
| 7 / 1 | Src 1 | Patch Src 1 | 27 | 0..127 (with jumps): 0 .. Off (79) |
| 7 / 2 | Thresh1 | Threshold 1 | 28 | 0..127: 0 .. 127 (128) |
| 7 / 3 | Dest 1 | Patch Dest 1 | 29 | 1..127 (with jumps): Predely .. - (26) |
| 7 / 4 | Scale1 | Pch Scale 1 | 30-31 (14 bits) | 0..511: -200% .. 199% (512) |
| 7 / 5 | Offset1 | Offset Pch 1 | 32-33 (14 bits, signed) | -8192..8191: -202% .. 201% (16384) |
| 8 / 1 | Src 2 | Patch Src 2 | 34 | 0..127 (with jumps): 0 .. Off (79) |
| 8 / 2 | Thresh2 | Threshold 2 | 35 | 0..127: 0 .. 127 (128) |
| 8 / 3 | Dest 2 | Patch Dest 2 | 36 | 1..127 (with jumps): Predely .. - (26) |
| 8 / 4 | Scale2 | Pch Scale 2 | 37-38 (14 bits) | 0..511: -200% .. 199% (512) |
| 8 / 5 | Offset2 | Offset Pch 2 | 39-40 (14 bits, signed) | -8192..8191: -202% .. 201% (16384) |
| 9 / 1 | Src 3 | Patch Src 3 | 41 | 0..127 (with jumps): 0 .. Off (79) |
| 9 / 2 | Thresh3 | Threshold 3 | 42 | 0..127: 0 .. 127 (128) |
| 9 / 3 | Dest 3 | Patch Dest 3 | 43 | 1..127 (with jumps): Predely .. - (26) |
| 9 / 4 | Scale3 | Pch Scale 3 | 44-45 (14 bits) | 0..511: -200% .. 199% (512) |
| 9 / 5 | Offset3 | Offset Pch 3 | 46-47 (14 bits, signed) | -8192..8191: -202% .. 201% (16384) |
| 10 / 1 | Src 4 | Patch Src 4 | 48 | 0..127 (with jumps): 0 .. Off (79) |
| 10 / 2 | Thresh4 | Threshold 4 | 49 | 0..127: 0 .. 127 (128) |
| 10 / 3 | Dest 4 | Patch Dest 4 | 50 | 1..127 (with jumps): Predely .. - (26) |
| 10 / 4 | Scale4 | Pch Scale 4 | 51-52 (14 bits) | 0..511: -200% .. 199% (512) |
| 10 / 5 | Offset4 | Offset Pch 4 | 53-54 (14 bits, signed) | -8192..8191: -202% .. 201% (16384) |

### 4 Plate

| PAGE / button | Name | Long name | Setup | Values (panel) |
|---|---|---|---|---|
| 1 / 1 | Predely | Pre Delay | 1-2 (14 bits) | 0..8191: 0us .. 262ms (8192) |
| 1 / 2 | PdlyFbk | PreDly Fdbk | 3 | 0..127: - 98% .. 98% (128) |
| 3 / 1 | Decay | Decay Time | 12 | 0..14: 0.6s .. 6.1s (15) |
| 3 / 2 | Treble | Treble Decay | 13 | 0..15: 320Hz .. Full (16) |
| 3 / 3 | BassMpy | Bass Multply | 14 | 0..31: 0.35x .. 2.50x (32) |
| 3 / 4 | Size | Room Size | 15 | 0..79: 8Meter .. 87Meter (80) |
| 3 / 5 | Diffus | Diffusion | 16 | 0..127: 0% .. 100% (128) |
| 4 / 1 | InLevl | Input Level | 24 | 0..127: 0% .. 100% (128) |
| 4 / 2 | Mix | Output Mix | 22 | 0..127: 0% .. 100% (128) |
| 4 / 3 | Wet Pan | Wet Pan | 20 | 0..126: 100%L .. 100%R (127) |
| 4 / 4 | Dry Pan | Dry Pan | 21 | 0..126: 100%L .. 100%R (127) |
| 4 / 5 | OutLevl | Output Level | 23 | 0..127: 0% .. 100% (128) |
| 5 / 1 | LFO Rat | LFO Rate | 25 | 0..127: 0.03Hz .. 4.84Hz (128) |
| 7 / 1 | Src 1 | Patch Src 1 | 27 | 0..127 (with jumps): 0 .. Off (79) |
| 7 / 2 | Thresh1 | Threshold 1 | 28 | 0..127: 0 .. 127 (128) |
| 7 / 3 | Dest 1 | Patch Dest 1 | 29 | 1..127 (with jumps): Predely .. - (26) |
| 7 / 4 | Scale1 | Pch Scale 1 | 30-31 (14 bits) | 0..511: -200% .. 199% (512) |
| 7 / 5 | Offset1 | Offset Pch 1 | 32-33 (14 bits, signed) | -8192..8191: -202% .. 201% (16384) |
| 8 / 1 | Src 2 | Patch Src 2 | 34 | 0..127 (with jumps): 0 .. Off (79) |
| 8 / 2 | Thresh2 | Threshold 2 | 35 | 0..127: 0 .. 127 (128) |
| 8 / 3 | Dest 2 | Patch Dest 2 | 36 | 1..127 (with jumps): Predely .. - (26) |
| 8 / 4 | Scale2 | Pch Scale 2 | 37-38 (14 bits) | 0..511: -200% .. 199% (512) |
| 8 / 5 | Offset2 | Offset Pch 2 | 39-40 (14 bits, signed) | -8192..8191: -202% .. 201% (16384) |
| 9 / 1 | Src 3 | Patch Src 3 | 41 | 0..127 (with jumps): 0 .. Off (79) |
| 9 / 2 | Thresh3 | Threshold 3 | 42 | 0..127: 0 .. 127 (128) |
| 9 / 3 | Dest 3 | Patch Dest 3 | 43 | 1..127 (with jumps): Predely .. - (26) |
| 9 / 4 | Scale3 | Pch Scale 3 | 44-45 (14 bits) | 0..511: -200% .. 199% (512) |
| 9 / 5 | Offset3 | Offset Pch 3 | 46-47 (14 bits, signed) | -8192..8191: -202% .. 201% (16384) |
| 10 / 1 | Src 4 | Patch Src 4 | 48 | 0..127 (with jumps): 0 .. Off (79) |
| 10 / 2 | Thresh4 | Threshold 4 | 49 | 0..127: 0 .. 127 (128) |
| 10 / 3 | Dest 4 | Patch Dest 4 | 50 | 1..127 (with jumps): Predely .. - (26) |
| 10 / 4 | Scale4 | Pch Scale 4 | 51-52 (14 bits) | 0..511: -200% .. 199% (512) |
| 10 / 5 | Offset4 | Offset Pch 4 | 53-54 (14 bits, signed) | -8192..8191: -202% .. 201% (16384) |

### 5 ChorDly

| PAGE / button | Name | Long name | Setup | Values (panel) |
|---|---|---|---|---|
| 1 / 1 | Delay 1 | Delay 1 | 1 | 0..97: 0us .. 794ms (98) |
| 1 / 3 | Delay 2 | Delay 2 | 4 | 0..127: 0us .. 1.04s (128) |
| 1 / 4 | Feedbk3 | Feedback 3 | 3 | 0..127: - 98% .. 98% (128) |
| 1 / 5 | Delay 3 | Delay 3 | 7 | 0..127: 0us .. 1.04s (128) |
| 2 / 4 | Treble | Treble Decay | 17 | 0..15: 320Hz .. Full (16) |
| 3 / 5 | Diffus | Diffusion | 16 | 0..127: 0% .. 100% (128) |
| 4 / 1 | InLevl | Input Level | 24 | 0..126: 0% .. 100% (127) |
| 4 / 2 | Mix | Output Mix | 22 | 0..127: 0% .. 100% (128) |
| 4 / 3 | Wet Pan | Wet Pan | 20 | 0..126: 100%L .. 100%R (127) |
| 4 / 4 | Dry Pan | Dry Pan | 21 | 0..126: 100%L .. 100%R (127) |
| 4 / 5 | OutLevl | Output Level | 23 | 0..127: 0% .. 100% (128) |
| 5 / 1 | LFO Rat | LFO Rate | 25 | 0..127: 0.03Hz .. 4.84Hz (128) |
| 5 / 2 | ChorRat | Chorus Rate | 11 | 0..15: 0 .. 15 (16) |
| 7 / 1 | Src 1 | Patch Src 1 | 27 | 0..127 (with jumps): 0 .. Off (79) |
| 7 / 2 | Thresh1 | Threshold 1 | 28 | 0..127: 0 .. 127 (128) |
| 7 / 3 | Dest 1 | Patch Dest 1 | 29 | 1..127 (with jumps): Delay 1 .. - (26) |
| 7 / 4 | Scale1 | Pch Scale 1 | 30-31 (14 bits) | 0..511: -200% .. 199% (512) |
| 7 / 5 | Offset1 | Offset Pch 1 | 32-33 (14 bits, signed) | -8192..8191: -202% .. 201% (16384) |
| 8 / 1 | Src 2 | Patch Src 2 | 34 | 0..127 (with jumps): 0 .. Off (79) |
| 8 / 2 | Thresh2 | Threshold 2 | 35 | 0..127: 0 .. 127 (128) |
| 8 / 3 | Dest 2 | Patch Dest 2 | 36 | 1..127 (with jumps): Delay 1 .. - (26) |
| 8 / 4 | Scale2 | Pch Scale 2 | 37-38 (14 bits) | 0..511: -200% .. 199% (512) |
| 8 / 5 | Offset2 | Offset Pch 2 | 39-40 (14 bits, signed) | -8192..8191: -202% .. 201% (16384) |
| 9 / 1 | Src 3 | Patch Src 3 | 41 | 0..127 (with jumps): 0 .. Off (79) |
| 9 / 2 | Thresh3 | Threshold 3 | 42 | 0..127: 0 .. 127 (128) |
| 9 / 3 | Dest 3 | Patch Dest 3 | 43 | 1..127 (with jumps): Delay 1 .. - (26) |
| 9 / 4 | Scale3 | Pch Scale 3 | 44-45 (14 bits) | 0..511: -200% .. 199% (512) |
| 9 / 5 | Offset3 | Offset Pch 3 | 46-47 (14 bits, signed) | -8192..8191: -202% .. 201% (16384) |
| 10 / 1 | Src 4 | Patch Src 4 | 48 | 0..127 (with jumps): 0 .. Off (79) |
| 10 / 2 | Thresh4 | Threshold 4 | 49 | 0..127: 0 .. 127 (128) |
| 10 / 3 | Dest 4 | Patch Dest 4 | 50 | 1..127 (with jumps): Delay 1 .. - (26) |
| 10 / 4 | Scale4 | Pch Scale 4 | 51-52 (14 bits) | 0..511: -200% .. 199% (512) |
| 10 / 5 | Offset4 | Offset Pch 4 | 53-54 (14 bits, signed) | -8192..8191: -202% .. 201% (16384) |

### Settings pages

| PAGE / button | Name | Setup | Values |
|---|---|---|---|
| 0 / 1 | Preset | 76 | 0..127: Preset 1 .. Preset 128 (128) |
| 0 / 2 | Registr | 75 | 0..127: Register 1 .. Register 128 (128) |
| 0 / 3 | PreScan | 74 | 0..127: Preset 1 .. Preset 128 (128) |
| 0 / 4 | RegScan | 73 | 0..127: Register 1 .. Register 128 (128) |
| 0 / 5 | Load | 127 | 0..127: Preset 1 .. Preset 1 (128) |
| 11 / 1 | MIDIchn (MIDI Channel) | 79 | 0..16: 1 .. Omni |
| 11 / 2 | Contrst (Disp Cntrast) | 69 | 0..15: 0 .. 15 |
| 11 / 3 | Bright (Disp Bright) | 70 | 0..15: 0 .. 15 |
| 11 / 4 | MemProt (Mem Protect) | 82 | 0..1: Off .. On |
| 11 / 5 | Update (Disp Update) | 81 | 0..1: Off .. On |
| 12 / 1 | Param | 86 | 0..127: Parameter Algthm .. Active Setup (128) |
| 12 / 2 | Registr | 87-88 | 0..129: Registr 1 .. Midi Map Table (130) |
| 12 / 5 | Send | 127 | 0..127: Parameter Algthm .. Parameter Algthm (128) |
| 13 / 1 | PgmChg | 96-97 | 0..130: OFF .. Map128 (131) |
| 13 / 2 | MapVal | 94-95 | 0..256: --- .. --- (257) |
| 13 / 3 | Dest | 84 | 0..27: Algthm .. Setup - (28) |
| 13 / 4 | Source | 85 | 0..127: 0 .. Off (79) |
| 13 / 5 | Mode | 80 | 0..2: Off .. Immed (3) |
| 14 / 1 | <<Char | 55 | 32..126:  |
| 14 / 2 | Char>> | 56 | 32..126:  |
| 15 / 1 | Reg # | 91 | 0..127: Register 1 .. Register 128 (128) |
| 15 / 5 | Store | (action) | |

## Name box

Name: 12 characters 20h-7Eh (Name Edit, PAGE 14) as the HD44780 LCD (A00) shows them: 5Ch the yen sign, 7Eh an arrow; each changed character sent as its parameter message (checked in the emulator). (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 62)

`fxGenerator` (`fx-generator.js`): the algorithm first and its own part, then the pages and patches; "Same algorithm only"
(on). Typed values are left alone. Each change goes as its panel message (the algorithm's first, with the pause the
unit needs). Checked on the simulator. Tests: `tests/generator-wave5.test.js`.
