# Alesis Quadraverb: MIDI implementation from the v1.07 firmware

Source: `Alesis_QuadraVerb_Firmware_v1.07.zip` (64 KB EPROM dump, 8031 code, "(C) 1989 ALESIS
CORPORATION", software by Fast Forward Designs). The v1.03 dump (`Alesis_QuadraVerb_Firmware_v1.03.zip`)
is wired the same way. Editor: `js/devices/defs/alesis-quadraverb.js`; tables
(`alesis-quadraverb-fw.js`) from `tools/alesis/quadraverb_fw.py`:

    python -I tools/alesis/quadraverb_fw.py "<EPROM dump .bin>" > js/devices/defs/alesis-quadraverb-fw.js
    python -I tools/alesis/quadraverb_fw.py "<EPROM dump .bin>" --report     (page lists and descriptors)

**Validated in an emulator of its OS, not on hardware** (no Quadraverb is connected): the v1.07 and v1.03 firmware
run from reset in an 8031 emulator against every message of the editor (see "Emulator check" below).

## Reading the dump

The board wires the EPROM's low address lines in reverse: CPU A0-A7 go to EPROM A7-A0 (A8-A15 and the
data lines are straight). `tools/alesis/qv_unscramble.py` puts a dump into CPU order; the permutation was
found by hill-climbing over address-bit permutations with an LCD-word score (the text then reads
"***  ALESIS  ***** QUADRAVERB **" at 1100h and the reset vector lands on code). The Quadraverb Plus
(v2.02) and Quadraverb GT (v1.03) dumps unscramble the same way. Work files: `re/fx/alesis-quadraverb/`
(dumps in `fw/`, CPU-order images in `cpu/`, Ghidra project in `gh/`, listing `qv107.lst`).
All addresses below are in the v1.07 CPU image.

## The page system (where every value comes from)

The front panel has eleven functions (the firmware's own numbering, used by SysEx): 0 program select,
1 reverb, 2 delay, 3 pitch (Lezlie in LEZLIE→DL→REVERB, REVERB CHORUS in 3 BAND EQ→REVERB), 4 EQ
(graphic EQ bands, HIGH ROTOR LEVEL), 5 MIDI, 6 store / recall, 7 configuration, 8 mix, 9 modulation,
10 name. The firmware has no names for the buttons; the editor's card names are these.

- Page tree at 3174 (walked by 308B): [configuration, 8392h] → [function, 838Eh] → [variant,
  8383h + function] → page list (count - 1, then page stubs; bit 7 set: NOT USED IN THIS
  CONFIGURATION). The variant of a function is a program byte the firmware copies to 8383h + f: reverb
  type (32h, 78A7) for reverb, delay type (27h, 6EDD) for delay, pitch mode / REVERB CHORUS (1Ah, 74AD)
  for pitch, direct signal select (45h, 6BA6) for mix. So the pages depend on configuration and type: a
  REVERSE reverb has no gate pages and calls byte 39h REVERB REVERSE TIME, a stereo delay has LEFT /
  RIGHT pages, and so on.
- Page stub: `MOV 73h,#lo / MOV 72h,#hi / LJMP 359C` → engine 5A96: a 16-byte descriptor at hi:lo,
  then the 32-character screen, then (for lists) 16 characters per value. Descriptor: +0 byte
  (edit buffer 8300h + n; function 5 uses the MIDI settings at 8500h), +1 LCD position of the value,
  +2 characters per step (16 = list), +3 flags, +4 offset added for the display, +6 minimum, +8 maximum
  (a value is two bytes, big-endian, when the maximum is above 255), +10 initial value, +12 display
  routine, +14 the routine that sends the value to the DSP.
- Every value text in the editor is what the page shows: the generator runs each page in the 8051
  emulator (`tools/alesis/i8051.py`) for every value and reads the screen buffer 83E0-83FF (LCD codes
  7Eh / 7Fh are the arrows → / ←). Long numeric ranges (MID / HI EQ FREQUENCY) are stored as a checked
  formula (zero-padded decimal + "Hz").
- MOD TARGET (display 14A7 → 14BC): value = group × 16 + item; groups are reverb, delay, pitch, EQ, mix
  (14C5), and the names come from the target lists at 1681 [configuration][group][variant] (names at
  184C). The editor lists the targets of the program's own configuration and types.
- The graphic EQ page (9DBC) draws all eleven bands as bars of custom characters, without a number: the
  editor shows a band as value - 14 (the descriptor's display offset), i.e. -14 to +14.

## Program (128 bytes)

| Bytes | Meaning (LCD label) |
|---|---|
| 00-0C | EQ: LOW EQ FREQUENCY (00-01, 20-999 Hz), LOW EQ AMPLITUDE (02-03, -14.00 to +14.00 dB in 0.05 dB), MID EQ FREQUENCY (04-05, 200-9999 Hz), MID EQ BANDWIDTH (06, 0.20-2.55 octaves), MID EQ AMPLITUDE (07-08), HI EQ FREQUENCY (09-0A, 2000-18000 Hz), HI EQ AMPLITUDE (0B-0C). GRAPHIC EQ→DELAY: 01-0B are the eleven bands 16 Hz-16 kHz (00 and 0C unused there) |
| 0D | HIGH ROTOR LEVEL (Lezlie, -20 to +06 dB) |
| 0E-17 | 5BAND EQ: LOW MID EQ FREQ (0E-0F), WIDTH (10), AMP (11-12), HIGH MID EQ FREQ (13-14), WDTH (15), AMP (16-17) |
| 1A-21, 25 | Pitch: PITCH MODE (mono / stereo chorus, mono / stereo flange, pitch detune, phase shifter) or REVERB CHORUS (3 BAND EQ→REVERB), PITCH INPUT, LFO WAVESHAPE, LFO / PHASER SPEED (1D), LFO / PHASER DEPTH (1E), PITCH FEEDBACK (20), DETUNE AMOUNT (21), TRIGGER FLANGE (25) |
| 22-24 | LEZLIE STEREO SEPARATION, MOTOR CONTROL, SPEED |
| 27-2F | Delay: DELAY TYPE (mono, stereo, ping pong), DELAY INPUT, DELAY INPUT MIX, DELAY TIME / LEFT DELAY TIME (2A-2B: 1-800 ms mono, 1-400 ms stereo and ping pong in the reverb configurations; 1500 / 750 / 750 in GRAPHIC EQ→DELAY and 5BAND EQ→PCH→DLY), FEEDBACK (2C), RIGHT DELAY TIME (2D-2E), RIGHT FEEDBACK (2F) |
| 32-41 | Reverb: REVERB TYPE (plate, room, chamber, hall, reverse), INPUT 1 / INPUT, INPUT 2, INPUT MIX, PREDELAY (1-140 ms), PREDELAY MIX, DECAY / REVERSE TIME, DIFFUSION, LOW / HIGH FREQUENCY DECAY, DENSITY, GATE, GATE HOLD TIME, GATE RELEASE TIME, GATED LEVEL |
| 44 | CONFIGURATION (EQ→PCH→DL→REVERB, LEZLIE→DL→REVERB, GRAPHIC EQ→DELAY, 5BAND EQ→PCH→DLY, 3 BAND EQ→REVERB) |
| 45-4A | Mix: DIRECT SIGNAL SELECT, DIRECT SIGNAL / EQ OUTPUT LEVEL, MASTER EFFECTS LEVEL, PITCH / LEZLIE OUTPUT LEVEL, DELAY OUTPUT LEVEL, REVERB OUTPUT LEVEL |
| 50-67 | MOD 1-8: SOURCE (pitch bend, aftertouch, note number, velocity, controller 000-121), TARGET, AMPLITUDE (-99 to +99) |
| 6A-77 | Name, 14 characters (EDIT NAME pages) |
| 18, 19, 1F, 26, 30, 31, 33, 42, 43, 4B-4F, 68, 69, 78-7F | On no page, read by no routine (no `MOV DPTR,#83xx` reaches them) and 0 in all 90 factory programs: the editor keeps them as they are (Spare bytes card) |

Memory: 100 programs at CE00h + 80h × n (XRAM, recalled by 1269), edit buffer 8300h. The 90 Alesis
programs are in the EPROM at D2FE + 80h × n (RECALL ALESIS PROG / RECALL ALL copy them with 5EE4); the
editor offers them as the Preset bank (Play sends one to the edit buffer).

## SysEx

`F0 00 00 0E 02 <op> ... F7`, receiver A44B; no channel byte. Nothing is received or sent while the MIDI
page's SYSEX ENABLE is OFF (bit 2C.1).

| Op | Message | Handling |
|---|---|---|
| 01 | `<function> <page> <b1> <b2> <b3>` | A611: the page of the current configuration and variant; value lo = b1<<1 \| b2>>6, hi = (b2 & 3Fh)<<2 \| b3>>5 (a single bit stream, low byte first). 16-bit pages (maximum above 255) take both bytes (5A39), the others the low byte (5990); the value is limited to the page's range, stored, sent to the DSP and the LCD shows the page. Function 0 page 0 recalls a program; function 5 writes the MIDI settings. The Quadraverb sends the same message when a value is edited on its panel (A73D) |
| 02 | `<n> <data>` | A54C: n 0-99 = memory program, 100 = edit buffer (reloaded at once, 8E3A), 101 = all 100 programs. Data: each 128-byte program as one MSB-first bit stream cut into 7-bit bytes (147 bytes; the all-data message packs every program on its own: 14,700 bytes) |
| 03 | `<n>` | A540 → A7C9: answered with 02 `<n>` (same numbering) |
| 04 | `<n> <pairs>` | A502: writes DSP registers 4n up to 181h (each byte from two MIDI bytes). A factory tool: the editor does not send it |

The editor sends each change as opcode 01 for the page the Quadraverb shows it on in the program's
configuration; the configuration, the name and the spare bytes send the whole program (opcode 02,
program 100). Reading uses opcode 03 (one program at a time, or 101 for the bank scan).

## What the unit rewrites itself

The receiver stores a program unchecked, but taking it whole (edit buffer load 8E3A, a recall 126C, the
configuration's set-up 698E) rewrites a few bytes, and some page edits run part of that set-up. Found by running
every configuration and type in the emulator (load, page edit, type switch) and read in the code; the editor makes
the same changes (`quadraverbUnit` and `fixTargets` in `alesis-quadraverb-common.js`, the `unit` option of the
model), so its copy stays what the unit holds:

| When | What | Where |
|---|---|---|
| a whole program | CONFIGURATION 5 or above becomes 0 | 8E3A |
| a whole program, DELAY TYPE page | both delay times (2A-2B, 2D-2E) limited to the DELAY TIME page's maximum for the type (800 / 400 / 400 ms; 1500 / 750 / 750 in GRAPHIC EQ→DELAY and 5BAND EQ→PCH→DLY) | 6E9F, table 6F2D |
| the same, and the DELAY TIME / FEEDBACK pages | PING PONG copies DELAY TIME and FEEDBACK into the right channel (2D-2F) | 7047, 72A8 |
| a whole program, PITCH MODE page | MONO / STEREO FLANGE clear LFO WAVESHAPE (1C) in EQ→PCH→DL→REVERB and 5BAND EQ→PCH→DLY | 74F7 |
| a whole program, REVERB TYPE page | 3 BAND EQ→REVERB: REVERSE clears REVERB GATE (3E) | 8305 |
| a whole program | 3 BAND EQ→REVERB: REVERB INPUT 1 (34) above 1 becomes 1 | 839A |
| a whole program | each MOD TARGET not in the configuration's lists moves to the first item of the next group; past MIX to MIX's last item (or, with no MIX list, down from 3Fh); after one moved down the following slots move down too (bit 20.2, the panel's down key) | 153E / 14BC |

A program written into memory (02 n) is stored as sent; the rewrites happen when it is recalled. A page edit of
REVERB TYPE does not check the MOD TARGETs (only a whole program does), and the editor does the same.

## MIDI page (function 5)

8500 MIDI CHANNEL (00-15 = 01-16, 16 = OMNI), 8501 MIDI PROGRAM CHANGE (OFF / ON / TABLE), 8502 /
8503 PROGRAM TABLE entry and value (the table is at 850A + n, 128 entries; 6A81 / 6AC2), 8504 MIDI
THRU, 8505 SYSEX ENABLE, 8506 / 8507 SEND MIDI PROG range (the dump is started from the panel),
8508 / 8509 FOOTSWITCH RANGE. No message reads them, so the editor's MIDI page is send-only (opcode 01,
function 5; a table entry is two messages: select the entry, then set its program). Every byte is a parameter:
the table page's entry shown (8502; choosing one shows its program in 8503) and its program (8503, written into
the table too), SEND MIDI PROG from / to (a first value 00-99 or EDIT sets the second to it, ALL DATA leaves it; a
second value while the first is ALL DATA sets both; setting it over SysEx sends nothing, the dump starts only on
the panel; each power-on sets both to the current program, 0119). The page shows the reset values (A115: channel
OMNI, program change ON, thru ON, footswitch range 00-99, the table n → n mod 100) until a value is sent, with
SYSEX ENABLE shown ON (the editor works only then).

## Code layout

The editor is built by `makeQuadraverb()` in `js/devices/defs/alesis-quadraverb-common.js` from a model's
generated tables; `alesis-quadraverb.js` (v1.07) and `alesis-quadraverb-plus.js` (v2.03, see
`alesis-quadraverb-plus.md`) are thin wrappers. The generator finds every table and variable from code
patterns, so it reads both versions.

## Emulator check

`tools/alesis/emu/check_quadraverb.mjs` (run by `node tools/alesis/emu/check_editor.mjs quadraverb quadraverbv103`,
about 20 s each; quick plan in `tests/alesis-emu.test.js`, skipped without the images) runs the CPU-order image
(`re/fx/alesis-quadraverb/cpu/qv_v107.bin`, `qv_v103.bin`) from reset in the 8031 emulator (`tools/alesis/emu`, board
`qv_units.mjs`: RAM 8000-FFFF, LCD 0200 / 0201, DSP registers written only, MIDI at 31250 baud; every address found by
a code pattern). After a cold start the setup runs the unit's own RECALL ALL (5E7F) and SYSEX ENABLE ON through the
MIDI page's routine (6A81), as a user would on the panel. Then the editor's own functions (requests, decode, param
send and after, sendAll, actions, slots, the MIDI page, templates, complete dump) talk to the unit's receiver:

- every request answered as the editor reads it (02 100 / 0 / 101: 155 and 14708 bytes);
- the editor's 90 Alesis programs equal the ROM table D2FE and memory 00-89 after RECALL ALL; Play on each sends it
  and reads it back;
- the edit buffer read equals RAM 8300; 25 programs (every configuration with each reverb / delay / pitch type and
  direct signal select) with every parameter changed and renamed, sent whole, read back and in RAM;
- 2626 live edits (every parameter each page shows, at both ends of its range) and 304 type switches (each type from
  every other type, its pages at either end), read back: this found the rewrites above;
- every configuration in turn; Rename; Write to program 00 / 99; slot stores 00, 01, 98, 99 read back (03 n) and in
  RAM CE00 + 80h n; the names read from the all-programs dump;
- Play: program change with MIDI PROGRAM CHANGE ON / TABLE (an entry set by the editor) / OFF, MIDI CHANNEL 03 (a
  program change on channel 1 ignored);
- the MIDI page: 266 settings at both ends of their lists as the editor sends them, the whole page in RAM 8500 as the
  editor's after() rules have it; the page's .syx (261 messages, 20 ms apart) puts the reset values back; SYSEX
  ENABLE OFF cuts the editor off until the panel sets it ON;
- the template "Recall program 00"; the complete dump (all programs + edit buffer) sent back after changes at MIDI
  speed, the edit buffer right after the 14708-byte message: a second dump equals the first byte for byte; a library
  item sent back on its own; 40 live edits 20 ms apart without waiting; no MIDI INPUT BUFFER OVERFLOW (the 256-byte
  ring at 8000) in the whole plan.

Found and fixed: a configuration change sent the program before bringing it into the new pages' ranges (the editor
then showed values the unit did not have); the unit's rewrites above were not modelled; the MIDI page lacked bytes 2,
3, 6, 7 and showed the descriptors' initial values instead of the reset's (channel 01 instead of OMNI).

v1.03: the same pages, texts and MOD target lists (the generator's tables equal v1.07's but for the addresses).
Differences: 35 of its 90 Alesis programs differ from v1.07's (LOW FREQUENCY DECAY, inputs; the editor shows
v1.07's), and it checks the MOD TARGETs of a program against the delay type of the program before it (LEZLIE→DL→
REVERB: a stereo-delay target such as R DELAY FEEDBACK, 14h, moves to the next group after a mono-delay program; sent
again it stays). Both shown by the plan (26 checks, all as expected).

## Open

- A hardware check (validated in an emulator of its OS only).
- Quadraverb GT (model byte 07): done on the same code, `alesis-quadraverb-gt.md` (it also loads
  Quadraverb programs sent with this header, converting them). The Quadraverb 2 is a different design.

## Name box

Program name: 14 characters 20h-7Fh (EDIT NAME) as the HD44780 LCD (A00) shows them: 5Ch the yen sign, 7Eh / 7Fh arrows; sent with the whole program (checked in the emulator: stored as sent). (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 62)

`fxGenerator` (`fx-generator.js`) in the shared Quadraverb code (also the Plus and the GT): the configuration first and
its own part, then the page's cards (the pitch, delay, reverb and mix modes before their pages); "Same configuration
only" (on). Left alone: TAP NUMBER / RESONATOR NUMB (which tap or resonator the page edits). A result is what the unit
holds once it takes the program (`unitLoad`: an EQ preset's bands on the GT, the PING PONG right channel, MOD targets
moved into the configuration's lists). Play sends the whole program to the edit buffer; the morpher the page changes,
or the whole program when quicker. Checked on the simulator (Quadraverb, Plus, GT). Tests:
`tests/generator-wave5.test.js`.
