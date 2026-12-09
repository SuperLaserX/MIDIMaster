# Sequential Prophet-6

Six-voice analog polysynth (2015; keyboard and desktop module): two VCOs and a sub-octave per voice, noise, a
low-pass and a high-pass filter, filter and amp envelopes, an LFO, poly mod, aftertouch, two digital effects (A: 10
types, B: 14 with the reverbs), stereo distortion, unison with chord memory, an arpeggiator and a 64-step sequencer of
up to six notes a step. 1000 programs: banks 0-4 user, 5-9 factory. Editor: `js/devices/defs/dsi-prophet6.js`
(catalog id `sequential-prophet-6`) with the generated `dsi-prophet6-data.js`. No unit.

## Sources

- The OS update `z:\firmwares\Sequential\Prophet-6\Prophet-6_OS-1.7.5ReadMe.zip`: `P6_Main_1.7.5.syx` (`F0 01 2D 7A`,
  1 199 111 bytes: 1024-byte blocks packed one by one, as the other DSI OSes). Unpacked, a readable PIC32MZ image at
  0x9D000000 with its 16-byte header (crt0 0x9D001018: gp 0x80007FF0, data init 0x9D09427C; the DSP instructions
  `lwx` / `lbux` need Status.MX). Ghidra listing `re/sequential/prophet6/p6_a.lst` (427 functions; other code, the
  sequencer's among it, is not disassembled).
- The Operation Manual 1.0 (June 2015: the NRPN table, the global and sequencer chapters), the addenda for OS 1.3.1
  (new effects, velocity curves) and 1.6.7 (MPE, Vintage, aftertouch curves), the OS release notes on the Sequential
  forum (1.5.2: Arp Beat Sync, Param Xmit CAS / NAS). All in `re/sequential/prophet6/docs`.
- The factory programs `P6_Programs_v1.01.syx` (sequential.com, in `re/sequential/prophet6/sounds`): 500 programs in
  formats 1-5, used to read the sequence encoding and as a check.

## MIDI

`F0 01 2D cmd ... F7`: 05 bank program (request), 06 (edit buffer request), 0E (globals request); 02 bank program
<1171> a program, 03 <1171> the edit buffer, 0F the globals. A program is the 1024 bytes of the edit buffer's words
(0x80000280; the packer 0x9D08F97C sends each word's low byte): parameters 0-895, then zero. Parameter changes by
NRPN: program 0-1023 (the table 0x9D08CA14, 104 = none; the sequence's parameter p is NRPN p + 128), globals
1024-1050 (0x9D08C9BC). The CC table is 0x9D08D218. Identity reply `F0 7E ch 06 02 01 2D 01 00 00 01 07 05 F7`
(0x9D08BA78: the version as three bytes). The globals reply of OS 1.7.5 is 25 bytes, one per global (0x9D071C8C),
not the manual's 50 nibbles; the editor reads both.

| Address | What |
|---|---|
| 0x9D084578 | {max, default} for the 896 parameters |
| 0x9D0844EC | {max, default} for the globals |
| 0x9D07FF08 | the Basic Program: every default into the edit buffer |
| 0x9D08B900 | the SysEx receiver (identity, requests, the 02 / 03 dumps) |
| 0x9D08FB28 | the dump unpacker; 0x9D080CB4 then clamps (over the maximum -> the default, BPM under 30 -> 120) |
| 0x9D076050 | the program load from flash with the format upgrades (parameter 105) |
| 0x9D06CDE0 | the main LED display (panel state): oscillator notes, glide and key modes, unison voices, the synced LFO |
| 0x9D06C5xx | the effect displays: types, sync times (BBD / DDL with Clock Sync), the ring mod's tracking On / Off |
| 0x9D0870DC | the global display (29 entries, table 0x9D087108) |
| 0x9D080F08 | what a parameter change does (Hold, Record, the arpeggiator, BPM, the voice board) |

## What the OS does to a received program

A program dump (02) is clamped, written to its slot and loaded, and the load upgrades older formats; an edit buffer
dump (03) is only clamped. The upgrades by format (parameter 105), cumulative:

- below 2: a synced LFO's frequency from 16 rates in steps of 16 to 18 in steps of 14; the effects' sync times
  0-1 kept, 2-3 + 1, 4 and up + 2 (two values added);
- 2 and below: effect B types from 5 up + 1;
- 3 and below: the high-pass envelope amount halved around 127;
- 4 and below: the high-pass resonance scaled by 82 % (low-pass resonance under 76) or by 100 - 18 (127 - LP
  resonance) / 51 %;
- 5 and below: effect B types from 6 up + 4 (PH3, RIN, FL1, FL2 inserted before the reverbs);
- always: Hold off, format 6.

The editor applies the clamp and the upgrades to every program it reads (so a file of old programs shows what the
Prophet-6 plays after loading them) and sends format 6. `tools/sequential/check_p6.mjs` runs the OS's load and clamp
in unicorn (`tools/sequential/p6_emu.py`) on 200 random programs of formats 0-7, 60 with values past their maxima
and the 500 factory programs: all equal to the editor's.

## Parameters

`node tools/sequential/p6_extract.mjs` rebuilds the data: ranges and defaults from the OS, NRPNs from its table (each
manual NRPN checked against it; BPM has two, 164 and the manual's 167), the LED texts from its lists (named from the
manual: "Fixed Rate (FR)"), the manual's names where the panel shows a value by LEDs (key amount, LFO shape, arp
mode and octaves, clock value), every global value text from the OS's global display run in unicorn.

Named beyond the manual 1.0's table: 56 / 57 the effects' sync times (NRPN 124 / 132, the effect display's list),
88 Hold (NRPN 165: 0x9D06E398; the load turns it off), 97-102 the chord memory (semitones above the chord's lowest,
127 = none: the factory programs with unison CHD hold their chords there), 105 the format.

Kept as read, named nowhere: 32-34, 47, 60 (NRPN 99, cleared after each change), 94 (the record switch, NRPN 172:
0x9D06E238; not edited), 103-104 (maximum 0), 106, 127 (default 100). Seq Mode and Seq Play Mode (NRPN 170 / 171,
0-2) are in the manual's table with no value names; the OS shows none. Global 18 (NRPN 1045) has no display.

The sequence (parameters 128-895): note lane k (0-5) at 128 + 128k + step, its velocities at 192 + 128k + step. A note
is 0-127, 188 a tie, 255 a rest; a velocity is 128 + v for a note, 0 for none, and lane 1's first 0 ends the
sequence. Read from the OS's default sequence (C E rest rest C G rest) and the factory programs (every tie is 188 /
128, chords fill lanes 2-6 with velocities); the sequencer code itself was not found in the disassembled part.

## Editor

Six tabs: Oscillators (with the mixer and glide), Filters & Envelopes (graphs), Modulation (LFO, poly mod,
aftertouch), Effects (the parameter names follow the type; the LFO shows the note value when synced), Unison, Arp &
Clock (chord memory), Sequencer (note and velocity step grids, the end shown). Name as a text box (NRPN 236-255).
1000 slots (writes to banks 0-4), the complete dump, the 25 globals by NRPN. Translator (family `dsi-prophet6`).

## Open

- The unnamed bytes above; the sequencer's own code (the step encoding is read from data, not from code).
- NRPN reception follows the table; the receive parser itself was not run.
- A hardware check.
