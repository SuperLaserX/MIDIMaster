# Dave Smith Instruments Prophet 12

12-voice hybrid polysynth (2013; keyboard and desktop module): per layer four oscillators with wave morphing (Wave
Left / Center / Right), sub-octave, FM and AM, a lowpass and a highpass filter, four envelopes, four LFOs, sixteen mod
slots, four delays with filters, character effects, unison and an arpeggiator with 32 locked notes; two layers (A / B,
Stack or Split); 8 banks of 99 programs of 1024 bytes; a playlist. Editor: `js/devices/defs/dsi-prophet12.js` (catalog
id `sequential-prophet-12`) with the generated `dsi-prophet12-data.js`. No unit: everything below was checked by
running the Prophet 12's own OS in an emulator, not on hardware.

## Sources

- The OS update `z:\firmwares\Sequential\Prophet 12\Prophet12_Keyboard_OS1.4.2.3-ReadMe.zip`
  (`P12_Keyboard_Main_1.4.2.3.syx`, `F0 01 2A 77`: 512 blocks of 1024 bytes packed one by one): a readable PIC32 image
  at 0x9D000000 (crt0 0x9D07D020: gp 0xA00086F0, .data 0xA0000000-0xA0000714 from 0x9D072D4C, .bss to 0xA0012660).
  MIPS32 code 0x9D000000-0x9D039620 (MIPS32r2: ext / ins / seb, so the emulator runs a 74K core) and 0x9D07F000-
  0x9D080000; tables and texts from 0x9D068000. The six voice processors' program: 0x9D03F000-0x9D068000, 7.9 bits a
  byte (compressed or encrypted, as on the Pro 2 and Prophet-6: not readable here).
- Ghidra (`re/sequential/prophet12/`): the first listing `p12.lst` (532 functions) missed the code reached only through
  pointers (the UART interrupt 0x9D000E04, the state handlers: the play state 0x9D013648 is 25 KB). The post-script
  `ghscripts/DecompAll.java` makes the 80 missing functions and decompiles all 612 (`p12_decomp.c`; `p12_full.lst`
  the listing after it); `ghscripts/EditArgs.java` lists every load and store in the whole OS that falls in the edit
  buffer, its compare copy or the descriptor table, and every call of the parameter getter, setters, setter limit,
  change handler, MIDI send and display routine, with the parameter numbers each can take (`edit_args.txt`;
  `node tools/sequential/p12_refs.mjs [--by-function | --bases | --open]` reads it). Both run headless on the
  read-only project: `analyzeHeadless re/sequential/prophet12/ghidra p12 -process p12_main.bin -noanalysis -readOnly
  -scriptPath re/sequential/prophet12/ghscripts -postScript DecompAll.java <out.c | -> [-postScript EditArgs.java <out>]`.
- The Operation Manual 1.0 (May 2013) names the parameters; the OS 1.4.1 addendum lists FM Mode, assignable unison
  voices, the new destinations and alternate tunings. Where the manual differs (the name's NRPNs 483-502, BPM at NRPN
  296, destinations 0-104), the OS is followed.

## From the OS

| Address | What |
|---|---|
| 0x9D071840 | NRPN 0-511 -> parameter (443 = none); layer B is NRPN 512 + n |
| 0x9D068AC0 | 444 parameter records {max, default, name, label}; the defaults are the Basic Program (0x9D005F7C) |
| 0xA0001FB4 | the edit buffer: layer A's 512 words, layer B's at 0xA00023B4; getter 0x9D005F4C (layer, parameter) |
| 0x9D0067C8 | the setter (layer 0 / 1 / 2 = both): its limit 0x9D0062B0, then the voice processors, then 0x9D006C80 (what a change does) |
| 0x9D00631C | the receive clamp: words 0-434 of each layer over the maximum -> the default, BPM under 30 -> 120 |
| 0x9D002FDC | the format upgrade by word 293 (below), run at every program load and received edit buffer |
| 0x9D0034D4 / 0x9D0041FC | program load / store, SPI flash (SPI1, chip select RD14): slot (bank x 99 + program) x 1024, layer B at +512; words 0-434 of each layer (the store writes zeros after them) |
| 0x9D030220 / 0x9D0304FC | the dump packer (1024 words' low bytes, 1171 packed; from the flash for a program) / unpacker |
| 0x9D02AE7C, 0x9D02AEEC | at a program load: words 0-292 of a layer to its voice processors as (parameter << 16) \| value |
| 0x9D01AFAC | the display routine (?, parameter, value, buffer), run in unicorn for every value (pro2_emu.py profile p12) |
| 0x9D0688F8, 0x9D0717FC, 0x9D01B6C0 | global descriptors, NRPN 1024-1057 -> global, the global display; setter 0x9D007588 |
| 0x9D06A468 | the panel knobs -> parameter (+ the selected oscillator / LFO / envelope / delay / mod slot) |
| 0xA0001674 | the playlist: 4 x 10 x 4 (bank, program); flash 0xC7000 (load 0x9D002E94, save 0x9D0044A0) |

`node tools/sequential/p12_extract.mjs` rebuilds the data module: each byte's NRPN, maximum, default and value texts,
the descriptor arrays for the clamp, the setter's limits, and the kept bytes with what the OS does with them.

## MIDI in

The UART interrupt 0x9D000E04 puts each byte in the ring 0xA000BB50 (8 KB; write index gp - 0x7F54). The main loop's
input step 0x9D02C474 reads it: running status, the channel filter 0x9D02C3F4 (global 2), the SysEx collector
0xA000E4A0 when global 9 is MIDI Port, the channel messages through 0x9D02B90C. Until the main loop has run once, the
input step drops what it reads (a start-up flag at gp - 0x7FEA). NRPN: CC 99 / 98 the number (up to 1071); CC 6 posts
(MSB << 7) | the last LSB at once, CC 38 posts again with the new LSB; CC 96 / 97 step; RPN 127 / 127 clears. The
events go straight into the panel's state machine (a QP-style hierarchical state machine at 0xA0000A20: dispatcher
0x9D01A4E4, constructor 0x9D008D34, init 0x9D01A880, whose initial state 0x9D011D3C loads the current program and
enters the play state 0x9D013648). There, event 0xFD:

- NRPN 1024-1070: a global (0x9D02C3C8), ignored over its maximum, set by 0x9D007588 (MIDI Control off does not stop
  these). The table holds globals for 1024-1049 only: 1058-1070 read into the program NRPN table (an OS slip; the
  editor never sends them).
- NRPN below 1024: needs MIDI Control Enable on and Param Receive NRPN. NRPN 500 / 501 (layer B 1012 / 1013) come
  first: 501 a bank, 500 program x 2 + source layer: that program's layer is loaded into layer A (B), words 0-421;
  each then also sets its own parameter (name character 19 / 18) to the value. Any other NRPN: layer = NRPN >= 512,
  the table 0x9D071840 (443 ignored); the setter clamps over the maximum to the maximum, BPM under 30 to 30, a locked
  velocity of 0 to 1; Split Point and A / B Mode go to both layers. With Lock Notes on for the panel's layer, an
  arpeggiator or locked-note change counts the lock length again (0x9D0334AC).
- CC: 0x9D071C48 (CC -> parameter). Program change: the program of the bank CC 32 chose.
- SysEx (0x9D0330A0 -> 0x9D032A6C / 0x9D032C94; F0 01 29-2B): 02 bank program <1171> (bank under 8, program under
  100): unpacked into the edit buffer, clamped, stored to the flash, loaded back; 03 <1171>: unpacked, upgraded (layer
  A, then B), clamped; 05 bank program: answered 02 from the flash; 06: answered 03; 0E: answered 0F (globals 0-20 and
  30-34, one byte each); 5D: answered 5C; 5C <320>: the playlist, saved at once; 4E bank program: writes the edit
  buffer into that program (not in the manual; the editor stores with 02); 75 / 77: the OS update; 7E 06 01: the
  identity reply F0 7E ch 06 02 01 2A 01 00 00 01 04 02 F7 (1.4.2 as three bytes); 7E 08: a MIDI Tuning Standard
  bulk dump into a user scale.

## What the OS does with a program it takes

- 03 (edit buffer): upgrade layer A, upgrade layer B, clamp (takeProgram). Words 435-511 of each layer stay as sent.
- 02 (program): clamp, store (words 0-434 of each layer, zeros after them), load (words 0-434: upgrade A, B), clamp
  (takeStored). A program change loads the same way; words 435-511 keep what the edit buffer had.

The upgrade (0x9D002FDC, by word 293 of the layer, cumulative; run in unicorn on 250 random programs):

- format 0: a destination 41 (Pan) has its amount turned around 255 (mod slots 222-237, LFOs 140-143; for envelopes 3
  and 4 the OS writes 174 / 175, its loop counter, 4, still in the index, not their amounts 170 / 171);
- formats 0-1: the delays' filters reset (lowpass 127, highpass 0, mode Lowpass, pans 64); destinations (mod
  238-253, LFOs 144-147, envelopes 3 / 4 196-197) + 1 above 24; the locked notes reset (step 1 C4 at velocity 100,
  the rest empty: 255 / 0; 370-401 0), Lock Notes off;
- formats 2 and up: one delay filter: Lowpass mode sets the highpass to 0, Highpass mode the lowpass to 127; a first
  locked note that is a rest becomes C4 at 100;
- formats 0-2: unison voices 1 -> 11; destinations + 1 above 13, + 4 above 25, + 1 above 52;
- always: the lock length (301) of both layers counted from the notes; format 3.

## The program (1024 bytes)

Layer A's 512 bytes then layer B's (byte = parameter; layer B's NRPN = 512 + layer A's). 324 named parameters a layer
(oscillators 0-64, character 76-80 and 254, filters and amp 84-95, delays 96-127 and 164-167, LFOs 128-163,
envelopes 168-201, mod slots 206-253, unison 257-260, arpeggiator 256 and 294-301, locked notes 306-369, the format
293, Split Point 424 and A / B Mode 425 (one setting for both layers: the setter writes both copies), Master Volume
440, the panel modulation 441-442), the name at 402-421 (20 characters, NRPN 483-502), and 168 bytes kept as read.

- 293 Format Version: the upgrade's format (3 now); read-only.
- 301 Locked Notes: how many locked notes the arpeggiator plays, up to the last step with a note (0x9D033348; the lock
  page 0x9D01F858 shows that many steps); counted by the OS at every load and, live, with Lock Notes on for the
  panel's layer; read-only, the editor counts it from the notes.
- 306-337: a locked note: bits 0-6 the note (0-127, C0-G10), bit 7 a rest ("*", Insert / Delete Rest); NRPN sends the
  byte. 338-369 the velocities: 1-127 (the setter makes 0 1).
- 440-442 (Master Volume, Panel Modulation Source / Destination): never stored with a program (a stored program has
  0 there), no NRPN: shown, not sent.
- Name characters 18-19: their NRPNs (500 / 501, 1012 / 1013) load a layer first, so a change there goes with the
  whole edit buffer.

### Bytes kept as read

Named in the data module (KEPT) with what the OS does with each. EditArgs.java (after DecompAll.java) follows every
load and store in the edit buffer, its copies and the descriptor table, and every getter, setter, limit, change, MIDI
send and display call, back to the parameter numbers they can take: constants; a group's first parameter plus a
selection (oscillator, envelope, LFO, delay 0-3, mod slot 0-15, locked step 0-31; the mappers 0x9D007930 / 0x9D007954 /
0x9D007A58 / 0x9D007AD8 / 0x9D007BF8 / 0x9D007C70); the panel knob table 0x9D06A468 plus the selection (none past 254
and 440, the master volume knob); the soft knobs' parameters (0xA0000A9C-0xA0000AA2, stored constants); the NRPN and
CC tables. None of these reaches a kept byte but 443 (the "no parameter" entry). Beyond them only the bulk loops do:
the Basic Program 0x9D005F7C, the receive clamp 0x9D00631C, the program load / store 0x9D0034D4 / 0x9D0041FC, the
layer copy / swap 0x9D006220 / 0x9D006264 (words 0-421), the revert loop 0x9D00C554 (words 0-420 through the setter),
the dump packer / unpacker, the compare copies 0x9D003654 and the voice processor sends (words 0-292). During the
emulator check the OS read 334 parameters outside these loops and none of the kept bytes.

| Bytes | What OS 1.4.2.3 does with them |
|---|---|
| 65-71, 81-83, 202-205, 261-292 | no name, NRPN, CC or knob; never shown or read by the Main OS; sent with words 0-292 to the voice processors at each program load, whose program is not readable |
| 255 | NRPN 102 (not in the manual): stored by the setter, sent to the voice processors; never shown or read by the Main OS |
| 302-305, 422-423, 426-434 | no name, NRPN, CC or knob; never shown, read or sent at a program load (Copy / Swap take words 0-421) |
| 370-401 | next to the locked notes and velocities: set to 0 by the format 0-1 upgrade; nothing else reads them |
| 435-439, 444-511 | never stored with a program (the store writes words 0-434 and zeros, the load reads 0-434); only an edit buffer dump puts a value there; nothing reads them |
| 443 | the "no parameter" entry the NRPN, CC and knob tables point to |

## The globals

The 0E reply holds globals 0-20 and 30-34, one byte each (26): all named with the OS's texts, NRPN 1024-1049. The
OS keeps 38: 21-29 are the calibration words (sliders, wheels: "Set Position" prompts), 35-37 internal ("Dump"); none
is in a message the editor can read. The MIDI channel is sent with the value's LSB before the MSB: the OS takes a
value at CC 6 with the last LSB it had, and a stale channel there would make it ignore the CC 38 after it.

## The playlist (5D / 5C)

4 playlists ("Hit bank select button to select Playlist"), each 10 sets ("Hit program select button 1-0 to assign to
playlist set 1-10"), each 4 programs: a bank (0-7) and a program (0-98); entry 40 playlist + 4 set + program, two
bytes each, in that order in 5C. The receiver takes a bank over 8 or a program over 98 as 0 and saves the playlist to
the flash at once. On an empty flash playlist n holds bank n, programs counting 1-41 (0x9D002E94).

## Editor

Program page in ten tabs (A and B: Oscillators, Filters & Envelopes, Modulation, Delays, Unison & Arp; the locked notes
as a step grid of note, rest and velocity lanes, the steps after the lock length dimmed), name boxes for both layers,
each change as its NRPN; programs read are upgraded and clamped as the Prophet 12 loads them; 8 x 99 slots; Global
page (26 globals with the OS's texts, and the playlist as four tabs of 10 sets with program pickers: device settings,
kept with the globals as the Pro 2 keeps its hotkeys; read by 0E then 5D, written by Send the playlist); translator
(family `dsi-prophet12`, layer A).

## Generator (queue row 58)

The Generator page is the generic one (`js/devices/generic/generator.js`, `views/generator.js`), switched on by
`GENERATOR` in dsi-prophet12.js:
- Parts, as the Program page's cards, for each layer: Oscillators, Character, Filters & Feedback, Amplifier, Envelopes,
  LFOs, Mod Matrix, Delays, Unison, Arpeggiator (with the locked notes), and A / B Mode & Split; the name is its own
  part. Genetics keeps ticked parts from the mother; the Patch Maker takes each from another program.
- Left alone: the format, Master Volume and Panel Modulation (never stored: read-only), the locked note count (worked
  out from the notes), the bytes kept as read.
- Generated as lists (a parent's value; the morpher changes them once, half way): Wave Center and the sub octave of
  oscillators 2-4 (no NRPN).
- Sending: Play sends the edit buffer (03); the morpher sends that once, then each change as its NRPN, and the whole
  program when Wave Center or a sub octave 2-4 changes (no NRPN), or when it is shorter than the changes (a morph
  between two different sequences changes hundreds of steps).
- Not run in the emulator for the generator (the Program page's NRPNs and edit buffer are checked there already).
- Speed (Node, this PC): a child about 1 ms, a brood of 16 about 10 ms.

## Checks (no unit: the OS in unicorn)

`node tools/sequential/check_p12.mjs` runs the Prophet 12's own Main OS 1.4.2.3 in unicorn
(`tools/sequential/p12_emu.py`: booted as far as its main loop, the program flash modelled) against the editor:

- clamp: 60 programs with values past their maxima through 0x9D00631C: as clampProgram;
- format upgrade: 250 programs, each layer of format 0-4, destinations around every threshold, through 0x9D002FDC (A,
  then B): as upgradeProgram; the setter's limit 0x9D0062B0 (24 cases) and the lock length 0x9D033348 (40): as the
  editor;
- MIDI in, through the OS's own input and state machine: all 686 program parameters the editor sends in both layers
  (each locked note's note and rest, the velocities, Split Point and A / B Mode) change only what the editor changes,
  to its values; the names (characters 1-17 and 20 by NRPN, 18-19 as the edit buffer); every global with an NRPN (the
  MIDI channel followed) only its own global; MIDI Control off stops program NRPNs only, Param Receive CC stops them;
  the limits (BPM, a locked velocity of 0, over a maximum, NRPN 102, Split Point by layer B's NRPN); NRPN 501 / 500
  load a layer and set name characters 19 / 18; the lock length counted with Lock Notes on; an edit buffer dump lands
  upgraded and clamped, a program dump goes to the flash clamped (zeros after word 434) and loads upgraded, bank select
  + program change loads a slot, the playlist lands and is answered; the edit buffer, program, globals, playlist and
  identity requests are answered in the editor's framing; the OS's loads from the edit buffer reach none of the kept
  bytes outside the bulk loops.

`node --test tests/dsi-prophet12.test.js` covers the bytes owned once and every byte placed, the limits, the locked
notes, the upgrade and clamp, the names, messages, globals, playlist, identity, translator and the data against the
OS's tables.

## Open

- A hardware check.
- What the voice processors do with the words they get (the kept bytes 0-292 among them): their program is not
  readable.
- Not offered (conveniences): the layer load by NRPN 500 / 501, loading a MIDI Tuning Standard scale (7E 08), the 4E
  store command.
