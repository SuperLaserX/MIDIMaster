# Dave Smith Instruments Pro 2

Mono / paraphonic synth (2014): four oscillators (with Wave Left / Center / Right and super shapes), two filters,
five envelopes, four LFOs, sixteen mod slots, four delays, character effects (Air, Girth, Hack, Decimate, Drive), a
16-track sequencer; 8 banks of 99 programs of 1024 bytes. Editor: `js/devices/defs/dsi-pro2.js` (catalog id
`sequential-pro-2`) with the generated `dsi-pro2-data.js`. No unit: everything below was checked by running the Pro
2's own OS in an emulator, not on hardware.

## Sources

- The OS update `z:\firmwares\Sequential\Pro 2\Pro2_OS1.4ReadMe.zip` (`Pro2_Main_1.4.0.1.syx`, `F0 01 2C 79`: 512
  blocks of 1024 bytes, each packed on its own). Unpacked it is a readable PIC32MX image at 0x9D000000 (crt0
  0x9D07FE20: gp 0xA0008CE0, .data 0xA0000000-0xA0000D08 from 0x9D07C0B4, .bss to 0xA00154A0).
- What the image holds: MIPS32 code 0x9D000000-0x9D03B580, a MIPS16e C library 0x9D03B580-0x9D03CF00, tables and
  texts to 0x9D048CE4; the voice processor's boot image at 0x9D049230 (a SHARC: the debug menu has "Sharc debug
  mode"): 48 814 words sent bit-reversed over SPI4 by 0x9D030764, 7.9 bits a byte from 0x9D050000 (compressed or
  encrypted: not readable here, as the Prophet-6's voice processor).
- Ghidra (`re/sequential/pro2/`): the first listing `pro2.lst` (572 functions) missed the code reached only through
  pointers (the interrupt handlers, the UART receive among them, and the state handlers: the panel's play state
  0x9D00EDD4 is 35 KB). The post-script `ghscripts/DecompAll.java` makes the 88 missing functions and decompiles all
  660 (`pro2_decomp.c`); `ghscripts/ParamArgs.java` follows every call of the parameter getter, setters and display
  routine back to the parameter numbers it can take (`param_args.txt`). Both run headless on the read-only project:
  `analyzeHeadless re/sequential/pro2/ghidra pro2 -process pro2_main14.bin -noanalysis -readOnly -scriptPath
  re/sequential/pro2/ghscripts -postScript DecompAll.java <out.c | -> [-postScript ParamArgs.java <out.txt>]`.
- The Operation Manual 1.2 (April 2017): its NRPN table names the parameters (`re/sequential/pro2/docs/program_nrpns.json`).
  It omits OS 1.4's additions (Wave Center, FM Mode, the delay Mode, Delay FB Mode, Direction, Paraphonic,
  destinations 143-184, Seq Note, the hotkeys, track mute, CV scales, Arp Beat Sync) and gives some lists in another
  order and Track Reset in an older form.

## From the OS

| Address | What |
|---|---|
| 0x9D044A94 | NRPN 0-1023 -> program parameter (511 = none) |
| 0x9D045C54 | the 1024 program parameters: 12-byte records {max, default, name, label}; the defaults are the Basic Program (0x9D02D768) |
| 0xA0006B68 | the edit buffer: 1024 words, parameter p at word p; getter 0x9D02D750, setter 0x9D02DA6C (clamp 0x9D02D954), step setter 0x9D02DCCC |
| 0x9D02DD4C | what a parameter change does (the display; the arpeggiator 283 and the sequencer 417 turn each other off) |
| 0x9D02D214 | the dump packer: the 1024 words' low bytes, 146 x 7 + 2 = 1171 packed bytes (from the flash for a program) |
| 0x9D02D458 | the dump unpacker: 146 x 7 bytes into words 0-1021; the last 2 are read and dropped |
| 0x9D02D9DC | the receive clamp: over the maximum -> the default, BPM under 30 -> 120 |
| 0x9D025FD4 | the format upgrade by byte 280 (below) |
| 0x9D0264D4 / 0x9D026FEC | program load from / store to the SPI flash (SPI1, chip select RD14): slot (bank x 99 + program) x 1024 |
| 0x9D001E4C | the display routine (parameter, value -> text), run in unicorn for every value of every parameter |
| 0x9D045294 | CC -> program parameter (scaled to its maximum) |
| 0x9D04493C, 0x9D045438 | NRPN 1024-1194 -> global, the global descriptors {max, default}; 0x9D002544 shows a global's value |
| 0x9D042F24, 0x9D042F50 | the global menu: entry -> global, and the menu's names (entries 0-8 are the debug menu) |
| 0x9D03100C | at each program load: every one of the 1024 words to the voice processor as (parameter << 16) \| value |
| 0x9D038A68 / 0x9D038990 / 0x9D038948 / 0x9D038860 | the sequencer's step addresses: value, slew / velocity / tie, track 1's slews, rest bit |
| 0x9D0393BC, 0x9D00EDD4 (play) | the sequencer's step playback (voice processor tracks; MIDI-out and CV tracks) |

`node tools/sequential/pro2_extract.mjs` rebuilds `dsi-pro2-data.js` from these (with `pro2_emu.py`): every byte's NRPN,
maximum, default and value texts, what the OS does with the bytes it keeps without a name, the limits, and the globals
of its global menu with their texts.

## MIDI in

The UART interrupt 0x9D02888C puts each byte in the ring 0xA000BA44 (8 KB; real-time F8 / FA / FB / FC also go at once
to 0x9D02B848). The main loop's input step 0x9D02A48C reads it: running status, the channel filter (global 2), the SysEx
collector 0xA000FCAC when global 9 is MIDI Port, the channel messages through 0x9D02A118 (CC 99 / 98 the NRPN number,
up to 1196; CC 6 posts (MSB << 7) | the last LSB at once, CC 38 posts again; CC 96 / 97 step; RPN 127 / 127 clears;
other CCs only with MIDI Control on and Param Receive CC). The very first pass after power-on drops what is in the ring
(a start-up flag in .data). The events are dispatched straight into the panel's state machine (a QP-style hierarchical
state machine at 0xA0001104: dispatcher 0x9D036E10, constructor 0x9D0032A8, init 0x9D0371AC; not an RTOS queue). In
its play state 0x9D00EDD4, event 0xB:

- NRPN below 1024: needs MIDI Control Enable on and Param Receive NRPN; the table 0x9D044A94 (511 ignored); the setter
  clamps over the maximum to the maximum, BPM under 30 to 30, and Track 1's destination to Off or Seq Note (any other
  value becomes 185); every change but the rest bits goes on to the voice processor as (parameter << 16) | value.
- NRPN 1024-1196: a global (0x9D04493C), ignored over its maximum, set by 0x9D02E4E0 (MIDI Control off does not stop
  these).
- CC: 0x9D045294, the value scaled to the parameter's maximum. Program change: the program of the bank CC 32 chose.
- SysEx (0x9D02C014 -> 0x9D02BA18 / 0x9D02BC38): 02 bank program <1171> (bank under 8, program under 100): unpacked,
  clamped, written to the flash (sector read, erase, 16 page programs), then loaded (0x9D02665C) with the format
  upgrade; 03 <1171>: unpacked, clamped, then (the receiving state 0x9D007EE0) upgraded and sent to the voice processor;
  05 bank program: answered 02 from the flash; 06: answered 03; 0E: answered 0F; 5D: answered 5C (the hotkeys); 5C
  <128>: the hotkeys (a program over 98 or a bank over 8 becomes 0); 4E bank program: writes the edit buffer into that
  program (not in the manual; the editor stores with 02); 79: the OS update; 7E 08: a MIDI Tuning Standard bulk dump
  into a user scale (0x9D02BC38 case 0x67; global 42 then selects it).

What the OS does with a received program (both 02 and 03): over the maximum -> the default, BPM under 30 -> 120, then
the format upgrade by byte 280 (0x9D025FD4), cumulative:

- formats 0-1: destinations (mod 258-273, tracks 398-413, LFO 159-162, envelopes 4 / 5 214-215) + 1 above 13, + 4
  above 25, + 1 above 56;
- formats 0-2: + 4 above 115; an amount whose destination is 45 or 62-65 halved around 127 (and every step value of a
  track sent there, over the steps of the length: its reach goes past the value bytes for tracks 9-16 in 32x8);
- always: the amount of an Ext CV Trig destination (117-120) 0; Track 1's destination Seq Note unless Off; format 3.

The receiver drops the dump's last two bytes (1022-1023: track 16's steps 15-16 slew / tie): the edit buffer keeps
them. The editor sends both by NRPN before every edit buffer dump and every stored program, so they arrive.

## The program (1024 bytes)

Byte = parameter index. 310 named parameters (oscillators 0-64, filters and amp 83-102, delays 103-142, LFOs 143-178,
envelopes 179-220, mod slots 226-273, keyboard / arp 274-286, the format 280, the panel mod pair 373-374, track
destinations 398-413, sequencer settings 414-422, track resets 462-477), the name at 378-397 (20 characters, NRPN
480-499), the track mutes (428-429), the steps, and 116 bytes kept as read.

The steps, as the OS addresses them (0x9D038A68, 0x9D038990, 0x9D038948, 0x9D038860, run for every track and step in
both lengths), seen as 16 tracks x 16 steps (16x16; in 32x8, Length, tracks 9-16 are steps 17-32 of tracks 1-8):

- value: 512 + 16 (track - 1) + step - 1 (track 1: the note, bits 0-6; its bit 7 is kept by the OS's note setter
  0x9D038B10 and ignored when it plays; the defaults hold 188 = C5 with bit 7);
- slew / velocity / tie: 768 + the same; bits 0-6 the velocity on a note track (track 1, a Seq Out note destination
  121-152, tracks 2-4 when Paraphonic: "Trk Vel", 0x9D03AF24 / 0x9D03AA08), the slew on the others ("Trk Slew");
  bit 7 a tie (the step after starts no note);
- track 1's slews: 430 + step - 1, steps 1-32 (NRPN 372-403);
- rest: bit (step - 1) mod 8 of 478 + (track - 1) + 16 (step over 8) (NRPN 404-435); 1 = a rest (the step's LED off,
  no note sent, 0x9D0066E4, 0x9D00EDD4); recording a note clears it;
- mute: bit (track - 1) mod 8 of 428 (tracks 1-8) / 429 (9-16): "Mute: On / Off" on the track page (no NRPN; the
  sequencer skips a muted track).

Track Reset (462-477, the manual's NRPN 356-371 "1-33"): in OS 1.4 the number of steps the track plays (the step
counter runs modulo it, 0x9D0384C8, 0x9D037F70): Reset with a step held sets that step's number; the default 16. A 0
makes the sequencer's reset divide by zero (the compiler's trap, teq 7, run in the emulator), so the editor offers 1-32.
The manual's 1-33 (default 17 / 33) is the older form.

### Bytes kept as read

Named in the data module (KEPT) with what the OS does with them. Every call of the getter (682), setter (162), step
setter (34) and display routine (14) in the whole OS followed back (`ParamArgs.java`): the numbers that reach these
bytes are only 280 (the format), 426-429 and 511; the rest are a group's first parameter plus a selection (oscillator
0-3, delay 0-3, LFO 0-3, envelope 4-5, mod slot 0-15, panel mod, track 0-15, step 0-31) or come from the NRPN table
(only 275, NRPN 110), the CC table 0x9D045294 or the track destination table 0x9D048FB8 (none). No fixed or gp-relative
address reaches them, and the 22 places that take the buffer's base are the bulk loops (defaults, clamp, pack, unpack,
flash load and store, the compare copy, the voice processor send). During the emulator check the OS's getter read 195
parameters and none of these.

| Bytes | What OS 1.4.0.1 does with them |
|---|---|
| 65-71, 81-82, 87-89, 140-141, 221-225, 287-372, 375-377, 423-425, 510 | no name, NRPN, CC or knob; never shown or read by the Main OS; they go with the program and, as every word, to the voice processor by number (0x9D03100C), whose program is not readable |
| 275 | NRPN 110 (not in the manual): stored and passed to the voice processor; never shown or read by the Main OS |
| 426, 427 | one bit per track: toggled by the track select page's soft key 3 (0x9D00BED8, key 0x3D), which has no label there (0x9D01A0B8 draws soft keys 1, 2 and 4); nothing else in the Main OS reads them |
| 511 | maximum 0: the "no parameter" entry the OS's tables point to for none |

## The globals (172 words, 0xA0007368)

The editor names all 172: the 35 of the global menu with its names and texts (0-21, 31-42, 171: CV 1-4 In / Out Scale,
Arp Beat Sync, Scale (Alt Tuning)), the calibration points (22-30: Slider 1 / 2 Low / High Point, Pitch Wheel Low / Mid
/ High Point, Mod Wheel Low / High Point, named from the Calibrate Sliders / Wheels prompts; shown, not edited), and the
hotkeys (43-170: 4 sets of 16, programs at 43 + 16 set + key, banks at 107 + 16 set + key, NRPN 1046-1173: "Set",
"Hotkey", "Bank", "Program" on the hotkey page 0x9D0237D0). The global NRPNs follow the OS's table: from 11 on they are
not 1024 + global (11 MIDI Port 2 Thru/Out is 1045, 12-21 are 1035-1044); 31-38, 42 and 171 have none.

The globals reply (0E -> 0F, 0x9D013BF4 in the play state) sends each word's low byte as it is: the calibration points
are over 127 (defaults 240, 240, 1023, 255), which breaks the SysEx on the wire. The editor reads globals 0-21 from a
reply cut there and the rest only from a whole one, and reads the hotkeys from their own message (5D -> 5C, all
7-bit); Send the hotkeys writes them (5C).

## Editor

Program page in six tabs (Oscillators, Filters & Envelopes, Modulation, Delays, Keys / Arp / Sequencer with the track
mutes and the format, Steps: grids for notes / values, rests, ties, slew or velocity (labelled per track as the OS
decides) and track 1's slews), the 20-character name box, each change as its NRPN (a step's rest bit, tie, slew or note
sends its whole byte); the arpeggiator and the sequencer turn each other off as on the Pro 2; programs read are clamped
and upgraded as the Pro 2 loads them; 8 x 99 slots; Global page (the global menu, calibration, the hotkeys as bank +
program lists with names); translator (family `dsi-pro2`).

## Generator (queue row 58)

The Generator page is the generic one (`js/devices/generic/generator.js`, `views/generator.js`), switched on by
`GENERATOR` in dsi-pro2.js:
- Parts, as the Program page's cards: Oscillators, External Input, Character, Filters, Amplifier & Feedback, Filter
  Envelopes, Amp Envelope, Envelopes 4 & 5, LFOs, Mod Matrix, Delays, Keyboard & Clock, Arpeggiator, Sequencer (tracks,
  steps, rests, ties, slews); the name is its own part. Genetics keeps ticked parts from the mother; the Patch Maker
  takes each from another program.
- Left alone: the format (read-only), the bytes kept as read.
- Generated as lists (a parent's value; the morpher changes them once, half way): Wave Center (no NRPN).
- Steps: each track's values in their own ranges, rests, ties, slews / velocities 0-127.
- Sending: Play sends the last two words (1022, 1023) by NRPN and the edit buffer (03), as Send does; the morpher sends
  that once, then each change as its NRPN, and the whole program when a change has no NRPN (Wave Center, the delay
  modes, Panel Modulation, Paraphonic, the track mutes), or when it is shorter than the changes (a morph between two
  different sequences changes hundreds of steps).
- Not run in the emulator for the generator (the Program page's NRPNs and edit buffer are checked there already).
- Speed (Node, this PC): a child about 1 ms, a brood of 16 about 13 ms.

## Checks (no unit: the OS in unicorn)

`node tools/sequential/check_pro2.mjs` runs the Pro 2's own Main OS 1.4.0.1 in unicorn (`tools/sequential/pro2_emu.py`:
booted as far as its main loop, the program flash modelled) against the editor:

- clamp: 60 programs with values past their maxima through 0x9D02D9DC: as clampProgram;
- format upgrade: 250 programs of formats 0-4 (destinations around every threshold) through 0x9D025FD4: as
  upgradeProgram;
- step addressing: the OS's own step functions for all 512 track / step pairs of 16x16 and 32x8 (value, slew /
  velocity / tie, track 1's slews, the rest and tie setters) and its note-track test on 60 programs: as the editor;
- MIDI in, through the OS's own input and state machine: all 1354 program parameters the editor sends (every step's
  note or value, slew / velocity, tie and rest, track 1's slews, every named parameter, the name) change only what the
  editor changes, to its values (the arpeggiator / sequencer exclusion included), and reach the voice processor (all
  but the rest bits); every global with an NRPN (151, the hotkeys included, the MIDI channel followed) likewise; MIDI
  Control off stops program NRPNs only, Param Receive CC stops them; the limits (BPM, Track 1's destination, Track
  Reset 40 -> 32, NRPN 110); a Track Reset of 0 traps the sequencer's reset, 1 does not; an edit buffer dump lands
  clamped and upgraded, a program dump goes to the flash clamped and loads upgraded (bytes 1022-1023 by NRPN first),
  bank select + program change loads a slot, the hotkeys dump lands; the edit buffer, program, globals and hotkeys
  requests are answered in the editor's framing; the OS's getter reads none of the kept bytes.

`node --test tests/dsi-pro2.test.js` covers the data against the OS's tables, the bytes and globals owned once, the step
model, the limits, clamp and upgrade, the messages, the globals reply, the hotkeys and the translator.

## Open

- A hardware check.
- What the voice processor does with the words it gets (the bytes kept as read among them): its program is not
  readable.
- The globals reply is broken on the wire by the calibration points (an OS limitation): globals after 21 are read only
  from a whole reply, the hotkeys by their own message.
- Not offered (conveniences): loading a MIDI Tuning Standard scale into a user scale (7E 08), the 4E store command.
