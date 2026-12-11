# Sequential Prophet-6

Six-voice analog polysynth (2015; keyboard and desktop module): two VCOs and a sub-octave per voice, noise, a
low-pass and a high-pass filter, filter and amp envelopes, an LFO, poly mod, aftertouch, two digital effects (A: 10
types, B: 14 with the reverbs), stereo distortion, unison with chord memory, an arpeggiator and a 64-step sequencer of
up to six notes a step. 1000 programs: banks 0-4 user, 5-9 factory. Editor: `js/devices/defs/dsi-prophet6.js`
(catalog id `sequential-prophet-6`) with the generated `dsi-prophet6-data.js`. No unit: everything below was checked
by running the Prophet-6's own OS in an emulator, not on hardware.

## Sources

- The OS update `z:\firmwares\Sequential\Prophet-6\Prophet-6_OS-1.7.5ReadMe.zip`: `P6_Main_1.7.5.syx` (`F0 01 2D 7A`,
  1 199 111 bytes: 1024-byte blocks packed one by one, as the other DSI OSes). Unpacked, a readable PIC32MZ image at
  0x9D000000 with its 16-byte header (crt0 0x9D001018: gp 0x80007FF0, data init 0x9D09427C; the DSP instructions
  `lwx` / `lbux` need Status.MX).
- What the image holds: the Main OS, MIPS32 code at 0x9D06C400-0x9D0958CC with its tables to 0x9D096000; a Xilinx
  Spartan-6 bitstream at 0x9D001480 (0x5327C bytes, sync word at +0x10, loaded through a parallel port by
  0x9D093380); the voice processor's program at 0x9D0546FC (0x17CD8 bytes, sent over SPI1 a bit-reversed word at a
  time by 0x9D093E40), high entropy from 0x9D05A6FC (7.9 bits a byte: compressed or encrypted, not readable here). No
  microMIPS: the "uncovered" regions of the first listing are these two images.
- Ghidra: `re/sequential/prophet6/p6_a.lst` (427 functions). Code reached only through jump tables (the panel / event
  handler 0x9D06EFF0, 17 KB, among 46 such functions) was disassembled but not made functions; the post-script
  `re/sequential/prophet6/ghscripts/DecompMore.java` makes them and decompiles everything (run headless on the
  read-only project: `analyzeHeadless re/sequential/prophet6/ghidra p6 -process P6_Main_1.7.5.bin -noanalysis
  -readOnly -scriptPath re/sequential/prophet6/ghscripts -postScript DecompMore.java <out.c>`).
- The Operation Manual 1.0 (June 2015: the NRPN table, the global and sequencer chapters), the addenda for OS 1.3.1
  (new effects, velocity curves, poly chain, stepping back in the sequencer) and 1.6.7 (MPE, Vintage, aftertouch
  curves), the OS release notes on the Sequential forum (1.5.2: Arp Beat Sync, Param Xmit CAS / NAS). All in
  `re/sequential/prophet6/docs`.
- The factory programs `P6_Programs_v1.01.syx` (sequential.com, in `re/sequential/prophet6/sounds`): 500 programs in
  formats 1-5, used as a check.

## MIDI

`F0 01 2D cmd ... F7`: 05 bank program (request), 06 (edit buffer request), 0E (globals request); 02 bank program
<1171> a program, 03 <1171> the edit buffer, 0F the globals. A program is the 1024 bytes of the edit buffer's words
(0x80000280; the packer 0x9D08F97C sends each word's low byte): parameters 0-895, then zero. Identity reply
`F0 7E ch 06 02 01 2D 01 00 00 01 07 05 F7` (0x9D08BA78: the version as three bytes). The globals reply of OS 1.7.5 is
25 bytes, one per global (0x9D071C8C), not the manual's 50 nibbles; the editor reads both.

The MIDI input (0x9D0799F4: running status, the channel filter by global 2, the SysEx collector when global 8 is MIDI)
passes CCs to 0x9D079540: CC 99 / 98 set the NRPN number (up to 1090, else none), CC 6 and CC 38 each post the value at
once (CC 6 with the LSB last received, so a value whose LSB changes passes through an in-between value before CC 38
sets it), CC 96 / 97 step it, RPN 127 / 127 clears it; nothing is posted unless Param Rcv is NRPN. The panel state
machine 0x9D06EFF0 takes the posted NRPN: below 1024 a program parameter by the table 0x9D08CA14 (104 = none,
ignored), set by 0x9D081178 (over the maximum -> the maximum, BPM under 30 -> 30); 1024-1058 a global by 0x9D08C9BC
(over the maximum: ignored); 1088 Seq Play / Stop (with the Seq Jack on Normal: 0 stops, else starts); 1089 the
sequence's transposing key. Every program parameter set from MIDI goes to the voice processor as the word
(parameter << 16) | value (0x9D0811F8); 0x04xx words are its performance controls (0x0400 transpose, 0x0401 master
tune, 0x0403 mod wheel, 0x0404 bend, 0x0406 pressure, 0x0408 sustain ...).

| Address | What |
|---|---|
| 0x9D084578 | {max, default} for the 896 parameters |
| 0x9D0844EC | {max, default} for the globals |
| 0x9D07FF08 | the Basic Program: every default into the edit buffer |
| 0x9D07FFFC | at boot: the defaults, parameters 0-103 to the voice processor, the CC / NRPN maps |
| 0x9D08B900 | the SysEx receiver (identity, requests, the 02 / 03 dumps) |
| 0x9D08FB28 | the dump unpacker; 0x9D080CB4 then clamps (over the maximum -> the default, BPM under 30 -> 120) |
| 0x9D076050 | the program load from flash with the format upgrades (parameter 105) |
| 0x9D0922E0 | at each program load: parameters 0-92 to the voice processor |
| 0x9D0802E8 | the parameter getter most of the OS reads through (the sequencer's steps among it) |
| 0x9D06CDE0 | the main LED display (panel state): oscillator notes, glide and key modes, unison voices, the synced LFO |
| 0x9D06C5xx | the effect displays: types, sync times (BBD / DDL with Clock Sync), the ring mod's tracking On / Off |
| 0x9D0870DC | the global display (29 entries, table 0x9D087108) |
| 0x9D080F08 | what a parameter change does (pitch bend range, volume, distortion, 60, LFO Sync, unison, BPM, Hold, arpeggiator, clock value, Record) |
| 0x9D080380 | the global set (with what each global does) |
| 0x9D0883C8 ... 0x9D08901C | the step sequencer: length, start, step, next step, gate, the recorder's setters |

## What the OS does to a received program

A program dump (02) is clamped, written to its slot and loaded, and the load upgrades older formats; an edit buffer
dump (03) is only clamped (run through the receiver: an older edit buffer keeps its old values). The upgrades by
format (parameter 105), cumulative:

- below 2: a synced LFO's frequency from 16 rates in steps of 16 to 18 in steps of 14; the effects' sync times
  0-1 kept, 2-3 + 1, 4 and up + 2 (two values added);
- 2 and below: effect B types from 5 up + 1;
- 3 and below: the high-pass envelope amount halved around 127;
- 4 and below: the high-pass resonance scaled by 82 % (low-pass resonance under 76) or by 100 - 18 (127 - LP
  resonance) / 51 %;
- 5 and below: effect B types from 6 up + 4 (PH3, RIN, FL1, FL2 inserted before the reverbs);
- always: Hold off, format 6.

The editor applies the clamp and the upgrades to every program it reads, an edit buffer message included (so a file of
old programs shows what the Prophet-6 plays after loading them as programs, where its own edit buffer would keep the
old values), and sends format 6.

## Parameters

`node tools/sequential/p6_extract.mjs` rebuilds the data: ranges and defaults from the OS, NRPNs from its table (each
manual NRPN checked against it; BPM has two, 164 and the manual's 167), the LED texts from its lists (named from the
manual: "Fixed Rate (FR)"), the manual's names where the panel shows a value by LEDs (key amount, LFO shape, arp
mode and octaves, clock value), every global value text from the OS's global display run in unicorn.

Named beyond the manual 1.0's table: 56 / 57 the effects' sync times (NRPN 124 / 132, the effect display's list),
88 Hold (NRPN 165: 0x9D06E398; the load turns it off), 94 Record (NRPN 172: the RECORD button; the action 0x9D080F08
starts / stops step recording with it through 0x9D06E238, while the button itself sends NRPN 172 without writing the
byte), 97-102 the chord memory (semitones above the chord's lowest, 127 = none: the factory programs with unison CHD
hold their chords there; read by 0x9D08D4EC; no NRPN), 105 the format.

The clock value follows the OS's step lengths, not the manual's table order: 0x9D095798 gives 48, 24, 18, 12, 12, 8, 6,
6, 4, 3 clock ticks a step (24 a quarter note, the tap LED blinks every 24), so value 2 is the dotted eighth (the only
one whose tick counter wraps at 396 instead of 384) and 3 the eighth; 4 and 7 are the swing values (0x9D0889D4).

Stored, but not acted on by OS 1.7.5 (shown read-only with the manual's names): 93 Seq On/Off (NRPN 168), 95 Seq Mode
(170), 96 Seq Play Mode (171). No display shows them, 0x9D080F08 has no action for them and nothing reads them (no
getter call, no fixed address); the sequencer runs on the play state 0x800132FA, set by PLAY, NRPN 1088 and MIDI
start / stop. The editor's Play sequence / Stop sequence send NRPN 1088.

### Bytes kept as read

Named in the data module (KEPT) with what the OS does with them; none is shown on the Prophet-6 or has a panel
control:

| Parameter | Name | What OS 1.7.5 does with it |
|---|---|---|
| 32, 33, 34, 47 | Unnamed | no NRPN, CC or knob (tables 0x9D08CA14, 0x9D08D218, 0x9D09528C), never read by the Main OS; forwarded by number to the voice processor at boot (0x9D07FFFC) and at every program load (0x9D0922E0, parameters 0-92). What the voice processor does with them is in its unreadable program (above). Defaults 127, 127, 0, 0; maxima 127, 127, 127, 1 |
| 60 | LFO Sync Restart | NRPN 99, not a setting: a Prophet-6 whose MIDI Out is Poly Chain sends NRPN 99 = 1 to the next one when its LFO Sync changes, its arpeggiator is switched on (0x9D0821DC), it starts chaining or it sends its edit buffer (all through 0x9D080300); any value received makes the OS send the voice processor 0x041C0000 (what it sends itself when LFO Sync changes) and clear the byte at once (0x9D081118). Range 0-17, default 11: old programs hold 11 |
| 103 | Unused 103 | maximum 0: the clamp and the parameter set make every value 0; nothing reads it (the boot only forwards its default, 0) |
| 104 | None | maximum 0: the OS's "no parameter" entry, where its NRPN, CC and knob tables point for none |
| 106, 127 | Unused | no NRPN, CC or knob, never read by the Main OS, never forwarded to the voice processor (the boot sends 0-103, a load 0-92, and a live change needs an NRPN, CC or knob): unused by OS 1.7.5. The factory programs hold old values in 127 (26-100) |

Global 18 (NRPN 1045) is "Poly Chain Slave", Off / On, shown read-only: not displayed (0x9D0870DC draws nothing for
it), not kept over power-off (the globals load 0x9D077308 skips it). A Prophet-6 whose MIDI Out turns to Poly Chain
sends NRPN 1045 = 1 to the next one (0x9D080380 case 9; again with each program change, 0x9D079284, and each edit
buffer it passes on), 0 when it leaves Poly Chain. The unit receiving it takes notes, controllers, bend, pressure and
program changes even with MIDI Control off (0x9D078588-0x9D0793F8), its arpeggiator does not step (0x9D082248), its
LFO restart waits for the master's NRPN 99 (0x9D080300), and a Poly Chain MIDI Out of its own turns to Both
(0x9D080380 case 18).

## The sequence

Parameters 128-895: note lane k (0-5) at 128 + 128k + step, its velocities at 192 + 128k + step (NRPN = parameter +
128). As the OS's own sequencer reads them (0x9D0883C8 length, 0x9D08837C start, 0x9D088750 step, 0x9D0889D4 clock and
gate, 0x9D088570 next step):

- a note byte's bits 0-6 are the note, a velocity byte's bits 0-6 the velocity; 0 = no note in that lane, lane 1's 0
  a rest;
- lane 1's note bit 7 is a tie: from step 2 on, a tied step starts nothing, and at the gate time of the step before
  the notes are not released (the next step's bit is looked at, and never at the wrap to step 1);
- lane 1's velocity bit 7 marks a step in use: the sequence ends at the first step without it; a length of 63 is
  stepped as 64 (0x9D088570 counts 1-62 modulo the length, 63 and 64 modulo 64), the 64th step playing nothing;
- the bits 7 of lanes 2-6 are not read; Unison plays lane 1 only; a note plays moved by the key held with RECORD
  (60 = none, 0x9D089050, also NRPN 1089), kept within 0-120 (0x9D0955D8);
- the gate is about half a step (0x9D0957AC: 24 of 48 ticks down to 1 of 3); the swing values play every second step later.

The recorder (in 0x9D06EFF0, with the setters 0x9D088CA0 / 0x9D088E34 / 0x9D088DB8 / 0x9D088F20) writes the same: the
first note of a recording clears the sequence (0x9D088D00: every note 60, every velocity 0, step 1 = 60 with velocity
100 + 128); each note of a step goes to the next lane with 128 + its velocity and clears lane 1's tie; the tens /
increment button with no key held adds a rest (lane 1's velocity 128), with keys held a tie (the next step's lane 1
note and velocity bits 7); decrement steps back, clearing both bits.

So the OS's default sequence (the range table's defaults: lane 1 notes 60 64 255 255 60 67 255, velocities 255) is C,
E held over three steps, C, G held over two; 255 is a tie, not a rest, and the factory programs' 188 is a tie over the
cleared note 60.

## Editor

Six tabs: Oscillators (with the mixer and glide), Filters & Envelopes (graphs), Modulation (LFO, poly mod,
aftertouch), Effects (the parameter names follow the type; the LFO shows the note value when synced), Unison, Arp &
Clock (chord memory; the Sequencer card with Length, Record and the three stored-only bytes), Sequencer (step grids:
Tie and Note 1-6, Velocity 1-6 with Rest; steps after the length dimmed). Play sequence / Stop sequence (NRPN 1088).
Name as a text box (NRPN 236-255). 1000 slots (writes to banks 0-4), the complete dump, the 25 globals by NRPN
(Poly Chain Slave read-only). Translator (family `dsi-prophet6`).

## Generator (queue row 58)

The Generator page is the generic one (`js/devices/generic/generator.js`, `views/generator.js`), switched on by
`GENERATOR` in dsi-prophet6.js:
- Parts, as the Program page's cards: Oscillators, Mixer, Glide, Filters, Filter Envelope, Amp Envelope, LFO, Poly Mod,
  Aftertouch, Effects, Unison & Chord, Arpeggiator & Clock, Misc, Sequencer; the name is its own part. Genetics keeps
  ticked parts from the mother; the Patch Maker takes each from another program.
- Left alone: Hold (88: the Prophet-6 turns it off when it loads a program), Record (94: it would start step recording),
  the format and the bytes the OS does not act on (read-only), the bytes kept as read.
- Generated as lists (a parent's value; the morpher changes them once, half way): the chord memory (no NRPN).
- Steps: notes and velocities 0-127, ties, the length.
- Sending: Play sends the edit buffer (03); the morpher sends that once, then each change as its NRPN, and the whole
  program when the chord memory changes (no NRPN), or when it is shorter than the changes (a morph between two different
  sequences changes hundreds of steps).
- Checked against the OS in the emulator (its MIDI input, row 58): 15 generated programs (random, mix, mutate, patch
  maker, two morphs), sent the page's way, are what its edit buffer holds.
- Speed (Node, this PC): a child about 1 ms, a brood of 16 about 10 ms.

## Checks (no unit: the OS in unicorn)

`node tools/sequential/check_p6.mjs` runs the Prophet-6's own Main OS 1.7.5 in unicorn (`tools/sequential/p6_emu.py`)
against the editor:

- load: 200 random programs of formats 0-7 through the program load 0x9D076050, and the 500 factory programs: all as
  the editor's upgradeProgram;
- clamp: 60 programs with values past their maxima through 0x9D080CB4, and the factory programs: as clampProgram;
- sequencer: 160 random sequences (ties and rests anywhere, chords, set bits 7 the OS does not read, lengths 0-64 with
  63 / 64, steps in use after the end, Unison, every clock value with swing, keys 0-127) and the 500 factory sequences
  run by the OS's clock tick for two passes: every note started (note, velocity) and every release as the editor's
  playback() reads the steps (about 58 000 notes);
- MIDI in, through the OS's own input and panel state machine: all 922 program parameters the editor sends (each step's
  tie, notes and velocities, the length as 64 NRPNs, Record, every named parameter) and the name change only what the
  editor changes, to its values, and reach the voice processor as (parameter << 16) | value; every global the editor
  sends (the MIDI channel followed) likewise; NRPN 1088 starts and stops the sequencer, 172 starts and stops
  recording, 99 is cleared and passed on as 0x041C0000, 1045 sets Poly Chain Slave (and turns a Poly Chain Out to
  Both); an edit buffer dump lands as sent, an older one only clamped; the edit buffer, globals and program requests
  are answered in the editor's framing (the program's contents come from the flash, not modelled).

`node --test tests/dsi-prophet6.test.js` covers the data against the OS's tables, the messages, the clamp and
upgrades, the sequence model, the globals, the translator and the demo unit.

## Open

- A hardware check.
- Parameters 32-34 and 47: the voice processor gets them (above); its program is not readable, so what they do, if
  anything, is not known.
- A program dump (02) is checked in parts (the receiver's clamp, the load with its upgrades); the flash write between
  them is not modelled.
