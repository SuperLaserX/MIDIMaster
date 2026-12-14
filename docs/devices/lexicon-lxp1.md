# Lexicon LXP-1: MIDI implementation from the v1.06 firmware

Source: `Lexicon LXP1 v1.06.zip` (`v1.06 00350d38.bin`, one 32 KB EPROM, Z80 code; it starts "LXP Version 1.06
Copyright 1988 Lexicon, Inc."). Work copy: `re/fx/lexicon-lxp1/fw/lxp1_v106.bin`; listing
`re/fx/lexicon-lxp1/lxp1.lst` from `tools/lexicon/lxp_dis.py` (it follows the stackless `LD IX/IY,return / JP`
calls, the MIDI state machine's next-state pointers and the C compiler's switch tables):

    python -I tools/lexicon/lxp_dis.py re/fx/lexicon-lxp1/fw/lxp1_v106.bin re/fx/lexicon-lxp1/lxp1.lst hv:dbed hv:dbeb hv:d89b hv:dc81 tab:2583:16 tab:233a:8 cs:7daf

**The LXP-1 has no display.** Its parameters are edited with the Lexicon MRC (MIDI Remote Controller), whose
firmware holds the LXP-1's algorithm names, page labels, the fader steps and the display routine of every
parameter. The names and value texts of the editor are the MRC's screens: `Lexicon MRC v4.00.zip` (U102 27C512,
U103 / U104 2764; work copies in `re/fx/lexicon-mrc/`, listing `mrcA.lst`). The bytes, messages and the
conversions are the LXP-1's own.

The tables (`js/devices/defs/lexicon-lxp1-fw.js`) and the test vectors (`tests/lexicon-lxp1.vectors.json`) come
from `tools/lexicon/lxp1_fw.py` (about one minute):

    python -I tools/lexicon/lxp1_fw.py re/fx/lexicon-lxp1/fw/lxp1_v106.bin re/fx/lexicon-mrc js/devices/defs/lexicon-lxp1-fw.js --vectors tests/lexicon-lxp1.vectors.json

It runs the MRC's display routines in the Z80 emulator (`tools/art/z80.py`, memory model
`tools/lexicon/mrc_board.py`) for every step of every parameter, the MRC's patch page (067Bh) for every Src,
Dest and Scale value, and the LXP-1 firmware itself (`tools/lexicon/lxp1_board.py`, started at 017Eh after the
power-up tests, which need the DSP) for the vectors: its answers to every request and what its receiver did
with dumps, parameter messages, store, load and a program change.

**Not checked on hardware** (no LXP-1 or MRC is connected): validated in an emulator of its OS, not on hardware. The v1.06 firmware
runs from reset in a JS Z80 board (`tools/lexicon/emu`) against the editor's own messages, and the MRC v4.00 firmware runs
beside it for the texts: see "Emulator check".

## Hardware as the firmware uses it

- 0000-7FFF the EPROM, C000-DFFF RAM (C000-D87F the 128 registers of 49 bytes, DAA2 the active setup, D883
  the MIDI channel, D884 the register number), E000-E3FF the DSP host window.
- MIDI: an 8251 UART, 00 data, 01 status / command (mode 4Eh; the DTR and RTS outputs of its command register drive
  LEDs). Interrupt mode 1 through D89Bh: a timer at 4231.7 Hz (from the MIDI clock tempo table at 2D49h, which holds
  480 x R / (64 + n) for tempo n = 64-191 BPM: every entry gives R = 4231.4-4231.9 Hz). The receiver (223F) and the
  transmitter (2E49) run in it, one byte each: 236 us for 320 us MIDI bytes. Receiver: a state machine (next state in
  DBEDh); status bytes go to 2254 (the unit's channel, D883h) or, while the button is held, to 2264 (any channel:
  event 10h makes it the unit's channel, 02B9). Events wait in a 125-entry queue (D8A1h) for the main loop.
- The power-up tests: ROM checksum (5CA7), RAM test D89B-DFFF and E001-E2FF (5CFD), Interrupt Test (5E7F: one
  interrupt within 40 delay units, none within 16, one within 23; it passes only with 885-1190 T-states between
  interrupts, so the CPU runs at 3.8-5.0 MHz: 4 MHz assumed, which also gives the 8251 its 500 kHz clock). A failure
  blinks the LEDs (5911) for ever.
- Panel: three 16-position switches (gray code table 580Eh / 6416h): C0h low nibble the preset selector (loads ROM
  preset n, 06A6), 80h high and low nibble the two adjust knobs (words 0 and 1 = 8000h + 400h x the position; each
  change is sent as 2n). The button (C0h bit 4, active low): held at power-up it starts the diagnostics; held later,
  the unit takes a message on any channel and keeps that channel, and a program change stores. C0h bit 6 a footswitch.

## The setup

A register, the setup dump and a register dump hold 49 bytes:

| Bytes | Meaning |
|---|---|
| 0 | algorithm: 1 REVERB, 2 PLATE, 3 CHORUS 1, 4 DELAY 2, 5 CHORUS 2, 6 INVERSE, 7 GATE, 8 DELAY 1 |
| 1-20 | ten 16-bit words, low byte first (parameters 0-9); each algorithm reads them its own way |
| 21-36 | the name, 16 bytes (parameters 20h-2Fh; the MRC writes 8 characters) |
| 37-40 | patch Src 1-4 (30h-33h): 00h-1Fh controllers 0-31, 20h-3Fh controllers 64-95, 40h NOTE, 41h VEL, 42h AFTCH, 43h PBEND, 44h TEMPO, 7Fh NONE |
| 41-44 | patch Dest 1-4 (34h-37h): the word moved (0-10), 7Fh NONE (what the MRC sends), FFh after a preset load; the MRC shows NONE from 10 up |
| 45-48 | patch Scale 1-4 (38h-3Bh): signed, 7Fh +200%, 80h -200% |

The active setup in RAM has an eleventh word (parameter 10, after word 9) and eight work bytes; dumps leave
them out. The 16 ROM presets (programs 128-143, 3380h, 59 bytes each in the active setup form) are reached
only from the panel; preset 2 is named "DUMB HALL", the others have no name.

### The MRC pages

Each algorithm has two MRC pages of four faders (the MRC's LXP-1 module: algorithms at 0060h, page records
with a 24-character label line and parameter records of 8 bytes: MRC slot, steps, send routine, LXP-1 word,
display routine, its argument). A fader step v (0 to steps - 1) is sent as a word:

- send routine 10A0h: 8000h + v x (4000h / steps); with 255 steps 8000h + v' x 40h
- send routine 1112h (bipolar: BASS, FDBK, RESON, TUNE...): 4000h + v x (8000h / steps); with 255 steps 4000h + v' x 80h
- v' = v + 1 above 79h (one step is left out).

The editor offers every step with the MRC's text for it (the display routine run for that step) and writes
the word the MRC would send. A word between steps (the ROM presets keep FXLVL at BFFEh / BFFFh and BASS at
8C00h) is shown with the text of the step below it and the word itself; the Words (exact) table shows all ten
words as numbers. Words the pages leave out are named from the MRC's patch Dest list where it names them
(CHORUS 1 word 0 "-FDBK", DELAY 2 word 0 "+FDBK"); the others have no name on any screen.

| Algorithm | Page 1 | Page 2 |
|---|---|---|
| REVERB, PLATE | RTIME (w0, 16), SIZE (w5, 64), HICUT (w4, 16), FXLVL (w2, 255) | BASS (w3, 16, bipolar), PDLY (w1, 255), FDBK (w6, 255, bipolar), DIFF (w7, 255) |
| CHORUS 1 | RATE (w8, 16), DEPTH (w1, 255), SHAPE (w5, 8), FXLVL (w2) | L-DLY (w7, 128), LFDBK (w6), R-DLY (w4, 128), RFDBK (w3) |
| CHORUS 2 | TUNE (w9, 128, bipolar), RESON (w6, 64, bipolar), LOCUT (w4, 255), FXLVL (w2) | SLOPE (w8, 32), PDLY (w3), RICH (w7, 16), SHIMR (w5, 16) |
| DELAY 1 | RATE (w8, 16), DELAY (w1, 255), HICUT (w3, 16), FXLVL (w2) | DLY-2 (w4, 128), DLY-3 (w5, 128), FDBK3 (w6), DIFF (w7) |
| DELAY 2 | GPDLY (w1, 255), FDBK (w3), HICUT (w7, 16), FXLVL (w2) | L-DLY (w4, 255), R-DLY (w5, 255), DIFF (w8) |
| INVERSE | SLOPE (w5, 32), SIZE (w0, 32), HICUT (w4, 16), FXLVL (w2) | FDBK (w6), PDLY (w8), DIFF (w7) |
| GATE | SLOPE (w5, 16), TIME (w0, 32), HICUT (w4, 16), FXLVL (w2) | FDBK (w6), PDLY (w8), DIFF (w7) |

The MRC writes its texts in six columns (for example "1.02m" is 1.02 ms cut to the column, HICUT is in kHz);
the editor keeps them as the MRC shows them.

## SysEx

`F0 06 02 <function, n> ... F7`: Lexicon (06), LXP-1 (02); n is the MIDI channel the unit listens on (set on
its panel; with Omni any). Dumps are sent in groups of eight bytes: one holding bit 7 of the next seven (bit 0
first), then the seven. The count byte is the number of bytes sent (38h = 56 = 49 data bytes); cs is the sum
of the sent bytes (high-bit bytes included) AND 7Fh. A dump with a wrong checksum is ignored.

| Message | Meaning |
|---|---|
| `0n 38 <56> cs` | active setup (sent on request; taken: the unit loads it) |
| `1n rr 38 <56> cs` | register rr (0-127) |
| `4n 38 00 <7168> cs` | all 128 registers (6272 bytes) |
| `5n pp a b c d` | parameter pp = abcd (four nibbles; what the MRC sends) |
| `2n pp hb lo hi` | parameter pp, 16 bits as one group (what the unit answers to 3n 62) |
| `3n 60` / `61 rr` / `62 pp` / `65 pp` / `64` | requests: active setup, register, parameter (2n or 5n answer), all registers |
| `6n 70 rr` | store the active setup into register rr |
| `6n 71 rr` | load register rr (a program change does the same) |

Parameters (setter 0C09, system part 0DDC): 0-9 the words (10 is the eleventh word, special-cased at 0328),
20h-2Fh the name, 30h-3Bh the patches, 41h the algorithm (the unit changes it and keeps every other byte),
40h the register number. **40h loads register 64 whatever value it carries**: the event handler (034C) passes
the parameter number as the value, so the editor never sends it and loads registers with 6n 71.

Channel messages: program change loads a register (while the panel is in its store mode, DD01h, it stores the active setup into that register instead: 0287); controllers 0-31 and 64-95, note number and velocity,
channel pressure and pitch bend are kept as patch sources (2583 table); FF resets the MIDI state.

## What the unit does itself

Found by running the v1.06 firmware in the emulator; the editor models each one (or reads the value back):

- **Words it sets from others.** Each word of an algorithm has a record in the algorithm's word table (descriptor
  + 6: routine A, routine B, range). In six algorithms a word's routine writes other words through the parameter
  setter (0C09), from the word with the patch outputs added (0F6B) and kept within 8000h-BFFFh (c):
  CHORUS 1 word 0 (-FDBK) sets RFDBK = 10000h - c and LFDBK = FC00h - c; DELAY 2 word 0 (+FDBK) sets FDBK = c;
  INVERSE and GATE word 1 set PDLY = c; DELAY 1 word 0 sets FDBK3 = c (routine B 6C6F / 6BFD); CHORUS 2 word 1 sets
  TUNE = 7800h + (c - 8000h) / 4 (7656, routines A and B). The Words table names these words ("sets FDBK3"), the
  editor applies the same and reads the targets back (3n 65: a patch on the word adds to it).
- **When they run.** Routine B runs when the word changes (a parameter message, a knob) and for every word when a
  setup dump loads over a setup of the same algorithm; routine A runs for every word when a setup dump loads over
  another algorithm, when 41h changes the algorithm, and on every register load (6n 71, a program change, the preset
  selector). So a setup dump over the same algorithm makes the targets follow their sources, and any load into
  CHORUS 2 sets TUNE from word 1 (a TUNE set with the MRC fader lasts until the next load). The editor sends a setup
  over another algorithm first (41h, then the setup dump: the unit keeps every word as sent) and reads it back.
- **Patches move the targets.** A controller patched to such a word makes the unit write the targets as the
  controller moves (the word itself stays); Get shows them, the simulator does the same.
- **Preset loads clear the patches.** The preset selector loads ROM preset n (04A9 from 3380h) and clears the
  patches (2FA4: Src 0, Dest FFh, Scale 0): the editor's ROM presets are the presets as the unit loads them. A
  register load sets the eleventh word to BFFFh (071A). The MRC shows NONE for any Dest from 10 up.
- **Pacing.** The receiver loses no byte (one byte per interrupt, 236 us), parameter messages wait in the event
  queue, but setup and register dumps share one buffer the main loop copies, and a load stops the main loop while
  the DSP is set up: a setup dump 0.35 s over another algorithm and 0.72 s over the same one, 41h 0.4 s, a register
  load or program change 0.2 s. def.gapAfter: 0.8 s after a setup dump, 0.45 s after 41h, 0.3 s after a register
  load, a dump's wire time + 20 ms.
- **The knobs send.** The adjust knobs send their words as 2n pp hb lo hi, the preset selector 2n 40 with 80h + n.
  The editor takes the word messages (with the words they set); after the preset selector, Get.

## The editor

- Active setup: the algorithm (MRC algorithm page order), the two MRC pages of the selected algorithm with
  every fader step and its MRC text, the four patches (Src, Dest with the algorithm's Dest names, Scale), the
  ten words as exact numbers (named by what they set), the name (Rename sends the characters: 16; the MRC shows
  8). Each change is sent as 5n pp + four nibbles. Get requests the active setup (3n 60); Send to the active setup
  sends 41h with another algorithm, the setup dump (0n) and reads it back; Store into register does the same and
  stores it (6n 70). Parameter messages from the unit (its knobs) are taken.
- Find the MIDI channel (a request on each channel) and Teach the MIDI channel (the user holds the button, the
  editor sends a request on the new channel: the unit takes it).
- Registers 1-128 (Edit: 3n 61; Store: 1n register dump; Play: 6n 71) and the 16 ROM presets as the unit loads
  them (Edit from the firmware; Play sends one over another algorithm as a setup dump).
- Complete dump: all registers (3n 64) and the active setup (3n 60); the setup goes back over another algorithm.
- Library: setup, register and all-register dumps (split into 128 registers).
- Translator (Head Library): REVERB / PLATE / INVERSE / GATE as a reverb, DELAY 1 / 2 as a delay, CHORUS 1 / 2
  as a chorus, each value as a fraction of the MRC steps; exact bytes in extra.

## Emulator check

`tools/lexicon/emu/` runs the v1.06 image from reset in the JS Z80 core of `tools/art/emu/z80.mjs` (no unit is
connected; this stands in for the hardware check), and the MRC v4.00 firmware beside it for the texts:

- `units.mjs`: the LXP-1 board as the firmware addresses it: the EPROM, RAM C000-DFFF and the DSP host window
  E000-E3FF (kept as RAM: the DSP is not emulated, and the power-up RAM test covers it), the 8251 of `board.mjs`
  (overrun, lost bytes) at 31250 baud, the timer interrupt latched until taken at 4231.7 Hz, the three gray-coded
  switches, the button and the footswitch, a 4 MHz CPU (every check also passes at 3.8 and 5 MHz, the ends of what
  the Interrupt Test allows). The power-up runs as it is (ROM checksum, RAM test, Interrupt Test); the empty RAM
  leaves the registers empty (the unit has no factory fill of its own).
- `mrc.mjs`: the MRC (a port of `tools/lexicon/mrc_board.py`): its own display routines and the patch page.
- `check_editor.mjs lxp1` (about 2 minutes; `--quick` in `tests/lexicon-emu.test.js`; `--mhz=n`): the editor's own
  functions (param writeParam + send / sendParam and after(), actions, slots, Get through request / match / decode,
  receive, def.requests / fullDump / libraryItems / fromSyx / rewriteOnSend, gapAfter) against the unit. 14 checks,
  all equal:
  - power-up from reset; the MRC's LXP-1 module, walked as the MRC walks it, has the editor's algorithms, page
    names, slots, words, steps and send forms (61 faders);
  - every request (all registers, setup, registers, parameters in both forms) answered as the RAM holds it; Get;
  - Play of the 16 ROM presets over a setup of another and of the same algorithm, register loads and program
    changes against the editor's simulator (the load rules above);
  - 659 live edits (every fader of all eight algorithms, the words, the patches at both ends and the middle, each
    algorithm first) with the linked words read back; Rename;
  - the linked words for 6150 source values (0000h-FFFFh every 40h): the editor's model and read-back equal the RAM;
    controllers on patches to those words, two patches at once, Scale +200 % to -200 %: the simulator equals the RAM;
  - Send to the active setup and Store into register for each algorithm over another and the same algorithm,
    register stores into 1, 2, 127, 128 read back and played, all 128 names;
  - the button: Teach the MIDI channel, a program change that stores, Find the MIDI channel, Teach without the
    button; the knobs and the preset selector (their 2n messages taken by the editor);
  - texts: 11 615 values set through the editor and read from the unit's RAM, shown by the MRC's own routines (every
    step of every fader of every algorithm, the patch page for the unit's Src, Dest and Scale): equal to the
    editor's texts;
  - the complete dump sent back after changes (the setup over another algorithm), a second dump equal;
  - pacing: 128 register dumps at the librarian's pace, 300 live edits 20 ms apart, Play followed at once by an
    edit, a register dump and Store: no overrun, no lost byte, no timer interrupt lost.

## Open

- A hardware check.
- The MIDI channel is kept by the unit only (no dump carries it): Find reads it, Teach sets it with the button
  held. The unit has no Omni mode (doc corrected: 2264 is the receiver for while the button is held).
- The MRC's own ten LXP-1 setups (Big Hall, SmalHall, ...; U102 0526h, 29 bytes: name, algorithm index, eight
  fader steps, the patches) are not offered: they are MRC memories, not the unit's.

## Name box

Name: 16 characters, printable ASCII (the unit keeps 16; the MRC writes and shows 8); each changed character sent as its parameter message 20h-2Fh, as the MRC sends them (checked in the emulator). (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 62)

`fxGenerator` (`fx-generator.js`): the algorithm first and its own part, then the MRC pages and patches; "Same algorithm
only" (on). The words as typed numbers are left alone (the pages set them). Play sends the whole setup; the morpher the
MRC changes, or the whole setup when quicker. Checked on the simulator. Tests: `tests/generator-wave5.test.js`.
