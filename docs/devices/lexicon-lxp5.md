# Lexicon LXP-5: MIDI implementation from the v1.12 firmware

Source: `lexicon_lxp-5.zip` (`lexicon_lxp5_v1-12.bin`, one 27C256, Z80 code; it starts "LXP5 Version 1.12
Copyright 1989 Lexicon, Inc."). Work copy: `re/fx/lexicon-lxp5/fw/lxp5_v112.bin`; listing `re/fx/lexicon-lxp5/lxp5.lst`:

    python -I tools/lexicon/lxp_dis.py re/fx/lexicon-lxp5/fw/lxp5_v112.bin re/fx/lexicon-lxp5/lxp5.lst hv:a6d5 hv:a5f4 hv:a05f tab:2b05:8 tab:2c80:8 cs:7e45

**The LXP-5 shows only a program number.** Its parameters are edited with the Lexicon MRC (MIDI Remote
Controller), whose firmware (`Lexicon MRC v4.00.zip`, copies in `re/fx/lexicon-mrc/`) holds the LXP-5 module:
the algorithm names, page labels, parameter records and display routines. The names and value texts of the
editor are the MRC's screens; the bytes and messages are the LXP-5's own. See `docs/devices/lexicon-lxp1.md`
for the MRC (memory model `tools/lexicon/mrc_board.py`).

The tables (`js/devices/defs/lexicon-lxp5-fw.js`) and the test vectors (`tests/lexicon-lxp5.vectors.json`) come
from `tools/lexicon/lxp5_fw.py` (about ten minutes; `--cache DIR` keeps the pair tables):

    python -I tools/lexicon/lxp5_fw.py re/fx/lexicon-lxp5/fw/lxp5_v112.bin re/fx/lexicon-mrc js/devices/defs/lexicon-lxp5-fw.js --cache re/fx/lexicon-lxp5/cache --vectors tests/lexicon-lxp5.vectors.json

The MRC's display routines read the values from its setup record (CC20h, values at +9 + slot), so the generator
stores each value there before running the routine. The delay routines read a coarse value and its FINE
together, so each coarse / FINE pair gets a text for every pair of values (run-length coded in the table). The
patch page texts come from the module's page routine (2143h) run for every Src, Thrsh, Dest and Scale value.
The vectors come from the LXP-5 firmware in the Z80 emulator (`tools/lexicon/lxp1_board.py` with its 8251 at
80h, started at 0239h after the power-up tests).


**Not checked on hardware** (no LXP-5 or MRC is connected): validated in an emulator of its OS, not on hardware. The v1.12
firmware runs from reset in a JS Z80 board (`tools/lexicon/emu`) against the editor's own messages, and the MRC v4.00 firmware
runs beside it for the texts: see "Emulator check". What the unit does itself (below) was found that way.

## Hardware as the firmware uses it

- 0000-7FFF the EPROM, A000-DFFF RAM: A971h the active setup (94 bytes), AA51h the 128 registers of 57 bytes, AA10h the setup
  kept for program C1h (65 bytes), A6xx the MIDI receiver state, A8E6h the MIDI source values; stack below A263h. E000-E3FF the
  DSP host window.
- MIDI: an 8251 UART at 80h data / 81h status. Interrupt mode 1 through A05Fh (a timer, 3455 Hz: see "Emulator check"). The
  receiver (2A29) runs in the interrupt, a state machine (next state in A6D5h); status bytes and the SysEx function byte are
  taken on the unit's channel (A8E4h, 2A3B) or, while the button is held, on any channel, which becomes the unit's channel
  (2A46). Events wait in a 125-entry queue (A263h) for the main loop (dispatcher 005A).
- The 65 ROM presets are programs 128-192 (3AA5h, register form); program C1h restores the setup kept at AA10h (03AE).
- Panel (table 49B4h): three 16-position gray-coded switches (decoder table 4A5Dh) and two switch inputs. 20h low nibble the row
  selector: position 0 loads the BYPASS preset (41h = 64), 1-3 the three edit rows (41h = 65: program C1h), 4-15 the program
  banks B0h, A0h, 90h, 80h (ROM presets) and 00h-70h (registers); 00h high nibble the column (the program in the bank, or the
  parameter of the edit row: tables 4924h, 4954h, 4984h); 00h low nibble the value knob (in a program bank it is the KNOB source,
  position x 17 / 2, and sets KNOB DEST; in an edit row it sets the parameter selected). Every switch change selects the row and
  column again first. 20h bit 4 the button (held: the unit learns the MIDI channel, a program change stores), 20h bit 6 the
  footswitch input (43h). OUT 60h the two-digit program display. Panel changes are sent as 2n messages (0B5C).

## The active setup and the registers

| Setup bytes | Parameters | Meaning |
|---|---|---|
| 0 | (42h) | algorithm: 1 DLY/RVB, 2 PTCH/DLY, 3 BYPASS (the last ROM preset; not on the MRC) |
| 1-23 | 0-22 | the algorithm's parameters (MRC slots 0-7 = parameters 0-7, slots 8-21 = parameters 9-22) |
| 24-31 | 17h-1Eh | the delays in the 16 x 16 steps of the unit's own panel (the edit row of table 4924h): 17h / 18h DELAY (MDELAY), 1Ah / 1Bh PREDLY (DELAY2), 1Dh / 1Eh DELAY3; 19h and 1Ch unused (no-op handlers 0332, cleared on every load). Worked out by the unit (below) |
| 32-43 | 1Fh-2Ah | name: 11 characters, 0 |
| 44 | 2Bh | KNOB DEST: the parameter the value knob sets directly while a program plays (2683; 7Fh none). Many ROM presets have 2Ah, the end of the name: the knob then writes that byte |
| 45-64 | 2Ch-3Fh | four patches of five bytes: Src, Thrsh, Dest, Scale, the patch output the unit works out (7-bit signed, -64 to 63) |
| 65 | 40h | the program loaded: registers 0-127, ROM presets 128-192, C1h the setup kept for the panel's edit rows (writing it loads that program) |
| 66 | 41h | the ROM preset loaded (0-64), 65 the edit program C1h, 7Fh after a register load (05D8); writing it loads that preset (0E53: 40h = 80h + n) |
| 67 | 42h | the algorithm (writing it sets the algorithm up, 069D; a load copies byte 0 here) |
| 68 | 43h | the footswitch: 0 INPUT to 0, 1 OUTPUT to 0, 2 BYPASS (0E7B), 3 each press loads the next program (5972) |
| 69 | 44h | memory protect: 1 refuses a store (04D1) and a register dump (00CE) |
| 70 | 45h | the MIDI sources below: 0 off, 1 on (2F61, when a source moves), 2 on and set at every set-up pass (2FE2) |
| 71-93 | 46h-5Ch | for each of parameters 0-22, a MIDI source that sets it directly (7Fh none; 49h and up become 7Fh, 3033) |

Parameter p is setup byte p + 1; every value is 7 bits in the dumps (the RAM holds 8: the program byte for a ROM preset,
negative patch outputs). A register (and a ROM preset) is 57 bytes: byte 0, bytes 1-23, the name block with 2Bh, the patches.
The number of values of each parameter is in its record (algorithm tables 30CEh / 35CDh, system table 7DB4h: handler A,
handler B, count): the patch outputs are scaled to it. In the DLY/RVB table parameters 5-10 have no-op handlers (0332, A and B):
nothing in that algorithm uses them (the editor shows them as typed bytes marked unused).

### The MRC pages

| Algorithm | Pages |
|---|---|
| DLY/RVB | DELAY / FINE (0-1, a pair), FDBK (2); HICUT (16), LOCUT (17), LFO-RATE (22); RLVL (18), RTIME (11), SIZE (14), DIFF (15); PREDLY / FINE (3-4, a pair), TDECAY (12), BASS (13); PAN (19), INPUT (21), OUTPUT (20). Pages "PITCH N/A THIS ALGO" and "STEREO DLY N/A THIS ALGO" are empty |
| PTCH/DLY | MDELAY / FINE (0-1), MFDBK (2); PITCH (8-9), FINE (10), DLY2 (3, read with 4), LFDBK (5); HICUT, LOCUT, LFO-RATE; DELAY2 / FINE (3-4), DELAY3 / FINE (6-7); RLVL, RTIME, SIZE, DIFF; TDECAY, BASS; PAN, INPUT, OUTPUT |

- PITCH (send routine 43D5h): the MRC sends step 0 as parameter 8 = 0 (OFF), any other step v as parameter
  8 = 1 then parameter 9 = v - 1 (the interval: -2oct ... unison ... +1oct).
- The other pages send the fader step as the byte (43ABh: 2n pp v).
- Patch pages: Src 0-71 (controllers 0-31 and 64-95, NOTE, VEL, AFTCH, PBEND, TEMPO, KNOB, LFO; 71 shows "CTRL:3", the top of the fader; 7Fh NONE),
  Thrsh 0-127, Dest 0-27 (the algorithm's parameter names; the MRC sends its Dest 23-26 as 2Fh, 34h, 39h, 3Eh,
  the Scale parameters of patches 1-4: BBBDh), Scale 0-127 (7-bit signed).
- The name pages write 8 characters (the unit keeps 11).
- No MRC page shows 17h-1Eh, 2Bh or 41h-45h: they are named from what the code does with them (the table above) and from the
  unit's own panel tables (4924h, 4954h: 17h-1Eh, 2Bh, 42h-45h are its edit row parameters).

## SysEx

`F0 06 05 <function, n> ... F7`: Lexicon (06), LXP-5 (05); n is the MIDI channel (no Omni). Data bytes are 7-bit; cs is
their sum AND 7Fh.

| Message | Meaning |
|---|---|
| `0n 5E <94> cs` | active setup (sent on request; taken: 0630) |
| `1n rr 39 <57> cs` | register rr (refused with memory protect) |
| `4n 39 00 <7296> cs` | all 128 registers |
| `2n pp vv` | parameter pp = vv (a value equal to the one held is ignored) |
| `3n 60` / `61 rr` / `62 pp` / `64` | requests: active setup, register, parameter (answered as the unit uses it, with the patch outputs added, at most 7Fh: 0B9C), all registers |
| `6n 70 rr` / `6n 71 rr` | store the active setup into register rr (refused with memory protect) / load register rr |

A program change loads a register (stores into it while the button is held). The value knob and the panel send their changes
as 2n messages.

## What the unit does itself

Found by running the v1.12 firmware in the emulator; the editor models each one in its simulator (`simulate()`, checked equal
to the RAM) and reads back what it cannot know:

- **A value equal to the one held is ignored** (0A80): so a load (6n 71, a program change, 40h, 41h) of the program already
  loaded does nothing. The editor's Play loads a ROM preset of the other algorithm first.
- **Two set-up passes per load.** A load (05D8) copies the register, clears the panel steps, works out the patch outputs'
  last values (22E5) and sets the algorithm up twice (0EF3 -> 08D6 -> 0736, then 060F -> 08D6 -> 0736): the first pass from
  scratch (every parameter's handler A) when the algorithm table changes, else every parameter's handler B; the second always
  with handler B. A setup dump (0630) does the same without the copy. The algorithm byte becomes the table's (an empty
  register's 0 becomes 1) and 42h follows. The BYPASS algorithm (3) sets nothing up (08B5 -> 0E7B).
- **The panel steps follow the delays.** In a set-up pass the work parameters' handlers (742C, 7441) set 17h = coarse / 8
  (bits 3-6) and 18h = (coarse AND 7) x 2 + FINE / 64 from the delays with the patch outputs added (0B75), the same for
  1Ah / 1Bh and 1Dh / 1Eh.
- **The delays rebuilt from the panel steps.** Outside a set-up pass the same handlers do the reverse (73DE, 73CC, 7413):
  coarse = high x 8 + low / 2, FINE = (low AND 1) x 64. That happens when 17h-1Eh are written (the panel's delay row) and, a
  firmware slip, inside a load over a setup of the same algorithm whose SIZE differs from the last one: SIZE's handler B (7127)
  sets the algorithm up again (05CE), that inner pass clears the "setting up" flag (A461h), and the outer pass then runs the
  work parameters' handlers B as live edits. So after such a load each delay coarse holds the value it had with the patch
  outputs added (a KNOB patch on DELAY moves it for good) and each FINE keeps only 0 or 64. This is what "patches write their
  Dest" was: the ROM presets' KNOB patches on the delays. The editor's Play and Send-back go over the other algorithm first, so
  the unit keeps the delays as stored; a program change from elsewhere does what the unit does (simulator).
- **Patch outputs.** Each patch output (byte 5) is ((source - 2 x Thrsh) x Scale) / 64 (236B; Scale 7-bit signed plus the
  outputs of patches on it), within -64 to 63, written only when it differs from the last one (24E5, A5EAh); a load sets the
  last values without writing (22E5), so a patch keeps its stored output until its source moves (or the value worked out is outside
  -64 to 63). An output is added to its Dest scaled to the Dest's count (2709: sum x 127 / 63 x count / 128; PITCH unscaled). TEMPO
  patches on a delay work out a tempo delay (2128); LFO patches, patches that move their own Src, Thrsh or Scale (directly
  or through another patch: they change on every main loop pass), and the patches whose Src, Thrsh or Scale those move, move all
  the time: the editor reads them back.
- **The value knob** sets KNOB DEST (2683) when it moves: half its value x 127 / 63 x the count / 128 (PITCH: value / 8), and
  sends it (2n). Not when a TEMPO patch drives that delay (27D6).
- **MIDI sources** (45h on): a source moving sets its parameters to its value (2F61); 45h = 2 also at every set-up pass (2FE2).
- **BYPASS** (the algorithm, the BYPASS preset, the footswitch set to BYPASS) mutes RLVL in the DSP and writes back the value
  the unit uses (0E7B, 0BDC: with the patch outputs, within its range). The footswitch set to INPUT or OUTPUT off does the same
  with INPUT / OUTPUT (5900: 8 bits, unclamped).
- **Next program** (43h = 3): the press counter (A066h) is never set up, so the first time after power-up the unit steps 128
  programs at once (621E) and ends 128 programs on (one load); after that each press loads the next program (C1h wraps to 0).
- **Program C1h**: leaving it saves the setup (058A); loading it restores that copy.
- **Pacing.** The receiver runs in the interrupt and never loses a byte, parameter messages wait in the event queue, but dumps
  share one buffer (A000h) and a load stops the main loop while the unit mutes, sets up twice and ramps the levels back: a load
  up to 0.82 s (another SIZE), a setup dump 0.67 s, 42h 0.4 s, SIZE 0.32 s; after a patch byte the Dest is set up again before
  the outputs are worked out, and a setup dump is sent from the RAM as it goes out. def.gapAfter: 0.9 s after a load, a program
  change, 40h / 41h and a setup dump, 0.45 s after 42h, 0.4 s after SIZE, 0.35 s after a patch byte, a dump's wire time + 20 ms.

## The editor

- Active setup (register form): the algorithm, the MRC pages of the selected algorithm with the text of every value (pairs with
  the text for the value of the other half), PITCH as the MRC shows it (OFF or the interval), the four patches with their
  outputs (read only), KNOB DEST, parameters 0-22 as exact numbers, the name (Rename sends the characters). Each change is sent
  as 2n pp vv; a patch byte is followed by a setup request, from which the editor takes the patch outputs. Send to the active
  setup sends every parameter (algorithm first) and reads the outputs back; Store into register does the same and 6n 70.
- Settings: the panel delay steps (read only), the program, ROM preset and algorithm loaded (read only), the footswitch
  (read back: Next program), memory protect, the MIDI sources and the source of each parameter.
- Find the MIDI channel (a request on each channel) and Teach the MIDI channel (the button held).
- Registers 1-128 (Edit 3n 61, Store as 1n, Play: Edit, then 41h / 42h to a preset of the other algorithm, 6n 71, and the whole
  setup read back) and the 65 ROM presets (Edit from the firmware; Play: 41h over a preset of the other algorithm, read back).
- Complete dump: all registers (3n 64) and the active setup (3n 60); the setup goes back over the other algorithm (42h, then
  the setup dump: rewriteOnSend).
- Library: setup (setup and settings), register and all-register dumps (split into 128 registers).
- Simulator: the load rules, the delays rebuilt, patch outputs from controllers and the value knob, MIDI sources, the
  footswitch, memory protect and the button.
- Translator (Head Library): delay, reverb and pitch as fractions of the MRC steps; exact bytes in extra.

## Emulator check

`tools/lexicon/emu/` runs the v1.12 image from reset in the JS Z80 core of `tools/art/emu/z80.mjs` (no unit is connected; this
stands in for the hardware check), and the MRC v4.00 firmware beside it for the texts:

- `units.mjs` (LXP5): RAM A000-DFFF and the DSP window E000-E3FF as RAM (the DSP and the slave processor are not emulated), the
  8251 of `board.mjs` at 80h / 81h (overrun, lost bytes), the panel (the three switches with the LXP-5's own gray code, table
  4A5Dh; the button; the footswitch), OUT 60h the program display. The power-up (4FA4) runs as it is: ROM checksum (531A), the
  RAM test of A000-A8D1 and C6D1-DFFF (5559, table 5225h), the subtests of 52CEh (the slave processor / DSP tests 4DCB, 4EF3,
  4E61, 4B98, 4BB4 are answered as passed: a failure there loops for ever), the Interrupt Test (53CE: the same 885-1190
  T-state window as the LXP-1), then 0239. The timer: 3455 Hz from the tempo delay (2160: (ticks of a quarter note / 27) x k x
  f / 128 delay units, f from the note value table 2250h, 80h a quarter note; k 7Ah for the 64 us delays, 187h for the 20 us
  ones: 27 / (122 x 64 us) = 3458 Hz, 27 / (391 x 20 us) = 3453 Hz); 4 MHz assumed (the Interrupt Test passes from 3.1 to 4.02 MHz; every check also passes at 3.1 and 4.02 MHz).
  busyLxp also waits for the main loop's own work (A466h the parameters waiting for their handler, A5E5h / A5E7h the patch
  sources and outputs).
- `mrc.mjs`: the MRC (a port of `tools/lexicon/mrc_board.py`): CC24h = 2, CC20h / FAD6h the record at E000h; display routines
  and the patch page 2143h.
- `check_lxp5.mjs` (`node tools/lexicon/emu/check_editor.mjs lxp5`, about 6.5 minutes; `--quick` in `tests/lexicon-emu.test.js`,
  1 minute): the editor's own functions (param writeParam + send / sendParam, actions, slots fetch / store / play / scanBank,
  Get through request / match / decode, receive, def.requests / fullDump / libraryItems / rewriteOnSend, gapAfter) against the
  unit, and the editor's simulator against the RAM. 12 checks, all equal:
  - power-up from reset (the empty RAM: registers zero, the setup equal to the simulator's first power-up);
  - the MRC's LXP-5 module, walked as the MRC walks it (header 1B09h), has the editor's algorithms, page labels, slots,
    parameters, steps, send forms and display routines (40 faders);
  - every request answered as the RAM holds it (the parameter request as the unit uses the value, at most 7Fh); Get on both pages;
  - Play of the 65 ROM presets and of 13 registers with FINE values and another SIZE: the setup equals the preset or register
    as stored, the read-back equals the RAM, the simulator equals the RAM; register loads and program changes of those
    registers over each other (507 loads, 68 of them rebuilt the delays): the simulator equals the RAM after each;
  - 408 live edits (every parameter of DLY/RVB, PTCH/DLY and BYPASS at both ends and the middle, each algorithm first) with the
    patch outputs read back, Rename, 77 settings changes;
  - against the simulator (167 steps): 60 loads and 60 setup dumps over the same algorithm with another SIZE (delays, FINE
    values and KNOB patch outputs on the delays), controllers moving patch outputs (thresholds, scales, a Scale patched by
    another patch), the MIDI sources on and on at loads, the value knob setting KNOB DEST (the 2n messages it sent equal to the
    simulator's and taken by the editor; Get after it equals the RAM);
  - Send and Store into register for each algorithm over another and the same algorithm, memory protect, slots store / fetch /
    play into registers 1, 2, 127, 128, all 128 names;
  - Teach and Find the MIDI channel with the button, a program change with the button held stores; the footswitch in its four
    modes against the simulator;
  - texts: 5292 values set through the editor and read from the unit's RAM, shown by the MRC's own routines (every fader step;
    the delay pairs for every third coarse step with FINE 0, 1, 37, 64, 127; the patch page for every Src and 128 Thrsh / Dest / Scale values): equal to the
    editor's texts;
  - the complete dump sent back after changes (registers, setup, settings), a second dump equal;
  - pacing: 128 register dumps at the librarian's pace, 300 live edits 20 ms apart, Play followed at once by an edit, a
    register dump and Store: no overrun, no lost byte, no timer interrupt lost.

## Open

- A hardware check.
- The MRC's own LXP-5 setups (its module's ROM memories) are not offered: they are MRC memories, not the unit's.
- Patch outputs driven by the LFO (directly or through another patch), patches that move their own Scale (they change on every
  pass), and TEMPO patches on a delay, are not modelled in the simulator (they keep moving with the
  LFO and the MIDI clock): the editor reads them back.

## Name box

Name: 11 characters, printable ASCII (the unit keeps 11; the MRC writes 8); each changed character sent as its parameter message, as the MRC sends them (checked in the emulator). (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 62)

`fxGenerator` (`fx-generator.js`): the algorithm first and its own part, then the MRC pages, the value knob and the
patches; "Same algorithm only" (on). The bytes as typed numbers are left alone; the patch outputs are the unit's. Play
sends the whole setup value by value (then reads the patch outputs back); the morpher the changes, or the whole setup
when quicker. Checked on the simulator. Tests: `tests/generator-wave5.test.js`.
