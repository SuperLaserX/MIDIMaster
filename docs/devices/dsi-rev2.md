# Sequential Prophet Rev2

8- or 16-voice analog polysynth (2017; keyboard and desktop module), the Prophet '08's successor: per voice two DCOs
(shape morphing, sync, glide), a sub-octave, noise, the Curtis low-pass filter (2 / 4 pole), filter, amp and aux
envelopes, four LFOs, eight mod slots and five fixed mods (Mod Wheel, Pressure, Breath, Velocity, MIDI Foot), one
digital effect (13 types), unison with chord memory, an arpeggiator, a 4-track gated sequencer and a 64-step poly
sequencer of up to six notes a step; two layers (A / B: Stack A+B or Split A|B); 8 banks of 128 programs (U1-U4 user,
F1-F4 factory) of 2048 bytes. Editor: `js/devices/defs/dsi-rev2.js` (catalog id `sequential-prophet-rev2`) with the
generated `dsi-rev2-data.js`. No unit: everything below was checked by running the Rev2's own OS in an emulator, not on
hardware.

## Sources

- The OS update `z:\firmwares\Sequential\Prophet Rev2\Rev2_OS_1.2.5.zip` (sequential.com, Oct 2025): `Rev2_Main_1.2.5.0.0.syx`
  (`F0 01 2F 7C`, 1 199 111 bytes: 1024-byte blocks each MS-bit packed on its own, as the Prophet-6 / OB-6;
  `tools/sequential/check_dsi_tables.mjs` unpackOs, 2 bytes before the F7 left over) and its ReadMe. Copied and unpacked
  into `re/sequential/rev2/fw/` (`Rev2_Main_1.2.5.bin`, 1 MB): a readable PIC32MZ image at 0x9D000000. Exception vector
  0x9D000000 (-> 0x9D0E6CE0), interrupt vectors 0x9D000200-0x9D000250 (11 handlers), crt0 0x9D001000 (sp 0x8007FFF0, gp
  0x80007FF0, .bss 0x80000054-0x80014278, data init 0x9D0E7298 from the records at 0x9D0DEA9C, main 0x9D0BDE74), data
  0x9D001200-0x9D08C000 (no code), the voice processor's program 0x9D08C000-0x9D09F600 (7.9 bits a byte from 0x9D094000:
  compressed or encrypted, not readable here, as on the Prophet-6 / OB-6), and the Main OS's MIPS32 code and tables
  0x9D09F700-0x9D0E8000. The code uses MIPS32r2 (`ext`, `ins`, `seb`) and the DSP's `lbux` / `lwx`: the emulator runs a
  74K core with Status.MX.
- Ghidra (`re/sequential/rev2/ghidra`, project `rev2`; listing `rev2.lst`): imported raw at 0x9D000000
  (MIPS:LE:32:default) with `ghscripts/TyPre.java` at crt0, main and the exception handler; the post-script
  `ghscripts/DecompAll.java` (from the OB-6's) makes the 24 functions reached only through pointers and decompiles all
  659 into `rev2_decomp.c`; `ghscripts/EditArgs.java` (from the Prophet 12's) lists every load and store in the edit
  buffer, its copies and the descriptor table and every getter / setter / limit / change / MIDI send / voice event /
  display call with the parameter numbers it can take (`edit_args.txt`; `node tools/sequential/rev2_refs.mjs --narrow
  [--params ...]` reads it). Headless on the read-only project: `analyzeHeadless re/sequential/rev2/ghidra rev2 -process
  Rev2_Main_1.2.5.bin -noanalysis -readOnly -scriptPath re/sequential/rev2/ghscripts -postScript DecompAll.java - -postScript
  EditArgs.java <out>`.
- The Prophet Rev2 User's Guide 1.2.4 (2019, sequential.com; `re/sequential/rev2/docs`, read with `pdftotext -layout`):
  the panel, Appendix E (MIDI). Where it differs from the OS (the global dump: 34 bytes, not "50 nibbles for 25
  globals"; the bank select CC 32 is 0-7, not 1-8; the dumps: 2048 bytes packed minus their last two data bytes; the
  control NRPN 1088 / 16383 copied from the Prophet-6's manual: here NRPN 164 starts and stops the poly sequencer), the OS
  is followed.
- The factory programs `Rev2_Programs_v1.0.syx` (512 program dumps) and the alternative tunings `Rev2_Tunings1-16.syx`
  (sequential.com; `re/sequential/rev2/sounds`), the factory presets list (`docs`): the programs are a check (below).

## From the OS

| Address | What |
|---|---|
| 0x8000236C | the edit buffer: layer A's 1024 parameter words, layer B's at 0x80002B6C; getter 0x9D0CACAC (layer, parameter) |
| 0x9D0D69A4 | the descriptor table: {max, default} per parameter (1024); the defaults are the Basic Program (0x9D0CA9C0; layer B's name ends in "B") |
| 0x9D0CE4B4 | the parameter names (0-254) the OLED shows; the program view's headings 0x9D0CEA54 and order 0x9D0CEA9C / 0x9D0CEAB0 |
| 0x9D0DF4C4 | NRPN 0-1043 -> parameter (255 = none); layer B is NRPN 2048 + n. The OS sends a parameter with the last NRPN that maps to it (the map 0x800137C8 built at start-up) |
| 0x9D0DFCF0 | CC 0-127 -> parameter (the manual's CC list) |
| 0x9D0CBD6C | the setter (flag, layer, parameter, value): its limit 0x9D0CAE74 (over the maximum -> the maximum, BPM under 30 -> 30), the voice event 0x9D0CACE8, the change handler 0x9D0CB840, the MIDI send 0x9D0CB554 |
| 0x9D0CAEB0 | the receive clamp: each parameter of both layers over its maximum -> its default, BPM under 30 -> 120 |
| 0x9D0C3B2C | the format upgrade (format, layer) by word 233 (below) |
| 0x9D0C47DC / 0x9D0C519C | program load / store, SPI flash on SPI2 (chip select RA15): slot (bank x 128 + program) x 0x800, layer B at + 0x400, all 1024 words of each layer's low bytes; the load continues in 0x9D0C4B00 (copies) and 0x9D0E3E20 (the clamp again) |
| 0x9D0C453C | the layer load (bank, program, source layer, destination layer): words 231-232 skipped |
| 0x9D0B6A14 / 0x9D0B6BD0 | the dump packer / unpacker (below); the unpacker also imports Prophet '08 (ID 23) and Mopho / Tetra (25 / 27 / 29) programs into both layers |
| 0x9D0BF24C | the display routine (parameter, value, buffer), run in unicorn for every value (`tools/sequential/rev2_emu.py display`) |
| 0x9D0E3D18 | at a program load and a layer change: parameters 0-209 of a layer to the voice processor as (parameter << 16) \| value on SPI1 (layer B's parameter + 512) |
| 0x80006CF8, 0x9D0D68FC | the globals (41 words) and their {max, default}; setter 0x9D0CAF80; NRPN 4096 + n -> global 0x9D0DF46C |
| 0x9D0E209C, 0x9D0E1E94, 0x9D0C0C28 | the global menu: names, menu item -> global, the value texts (run in unicorn) |

`node tools/sequential/rev2_extract.mjs` rebuilds the data module: each parameter's NRPN, maximum, default, name, group
and value texts (also those that depend on other values: LFO Freq with its LFO Sync on, a gated track's steps with an
oscillator pitch as its destination, FX Param 1 / 2's names by FX Type), the descriptor arrays, the globals with their
texts, and the kept parameters with what the OS does with them.

## MIDI in

The main loop's input step 0x9D0D19A0 reads the DIN ring 0x8000AD8C (8 KB; read / write index 0x800000FC / 0x800000FE):
status bytes, the channel filter (global 2: All or the channel; with Multi Mode, global 21, also channel global 2 % 15,
so layer B listens on the next channel; channel 16 makes that channel 2, an OS slip), the SysEx collector (with global 8
on MIDI) and the channel messages through 0x9D0D16C4. While a start-up / busy flag (gp - 0x7FD4) is set, the step drops
what it reads. NRPN: CC 99 / 98 the number (up to 4193, else none); CC 6 posts (MSB << 7) | the last LSB at once, CC 38
posts again with the new LSB; CC 96 / 97 step; RPN 101 / 100 clears. The events go to the panel state machine (a QP-style
hierarchical state machine at 0x80014340: constructor 0x9D0A1B34, init 0x9D0E6618, dispatcher 0x9D0E530C; the play state
0x9D0ABCC4), event 0xFD:

- NRPN 0-2047: layer A, 2048-4095 layer B (number - 2048), through the NRPN table; needs MIDI Param Rcv (global 6) on
  NRPN (MIDI Control, global 7, is not tested: a program NRPN is taken with it off); 255 ignored. The table holds NRPN
  0-1043: 1044-2047 read on into the CC table and beyond (an OS slip; the editor never sends them). NRPN 164 (parameter
  210) is taken first: with Seq Type on Poly Step, 0 stops and 1 starts the sequence; nothing is stored.
- NRPN 4096-4137: a global, ignored over its maximum, set by 0x9D0CAF80. 4188-4192 (not in the manual): play-state
  controls, not program data (4190 the edit layer: 0 A, 1 B, 2 both; the Rev2 sends it when the edit layer changes; 4191
  follows the identity reply).
- CC: through the CC table, the value scaled to the parameter's range over 127. Bank select CC 32: the bank 0-7 (U1-U4
  0-3, F1-F4 4-7); program change: that bank's program (0x9D0A7A20).
- SysEx (0x9D0DC8B8 / 0x9D0DC058 / 0x9D0DC320; F0 01 2F, and 23 / 25 / 27 / 29 for imports): 02 bank program <2339>
  (bank under 8, program under 128): unpacked into the edit buffer, clamped, stored to the flash, loaded back; 03 <2339>:
  unpacked, clamped, upgraded, step 1's tie cleared, clamped again; 05 bank program: answered 02 from the flash; 06:
  answered 03; 0E: answered 0F with globals 0-33, one byte each; 4E bank program: writes the edit buffer into that slot
  after copying the names from the panel's name buffers (in the emulator the first character of both names became 0: the
  editor stores with 02); 5C <128> is collected and dropped, 5D answered with nothing (both run in unicorn); 7C: the OS
  update; 7E 06 01: the identity reply F0 7E ch 06 02 01 2F 01
  00 00 01 02 05 F7 (ch 7F with the channel on All), followed by NRPN 4191 = 0 (8 voices) or 1 (16 voices); 7E 08: a MIDI
  Tuning Standard dump into a user scale.

### The dumps' framing

The packer sends all 2048 bytes packed (8 MIDI bytes for 7) but stops after the last group's header and its first two
data bytes: 2339 MIDI bytes, the last header's bits 2-3 holding bit 7 of words 2046-2047. The receiver restarts its buffer
after the command byte, counts 2337 bytes (03) or 2339 (02: bank, program first) and unpacks at once: the last group's two
data bytes (words 2044-2045) are read from the buffer before they arrive (positions 2337-2338 for 03, 2339-2340 for 02),
with only bit 7 from the header; words 2046-2047 keep what the edit buffer held. So an edit buffer dump sets words 0-2043;
the editor sends words 2044-2047 (layer B's lane-6 velocities of steps 61-64) by NRPN after it (3088-3091). To store a
program, the editor sends words 2046-2047 by NRPN, then a SysEx the Rev2 collects but ignores (F0 7D: the non-commercial ID)
whose bytes 2339-2340 are words 2044-2045's low bits, then the program dump: the flash then holds all 2048 bytes (checked
in the emulator). A program dump the Rev2 sends carries words 0-2045 and bit 7 of 2046-2047: the low bits of words
2046-2047 (layer B's lane-6 velocities of steps 63-64) cannot be read from the Rev2; the editor keeps what it has there.

## What the OS does with a program it takes

- 03 (edit buffer) and 02 (program, after its store): clamp; upgrade with layer A's format word; clear a tie on step 1
  (lane 1's note bit 7, both layers: 0x9D0D8EC8); clamp again (0x9D0E3E20). The store (02) writes the clamped edit buffer.
- A program change: load (all 2048 bytes from the flash), upgrade, step 1's tie cleared, clamp.

The upgrade (0x9D0C3B2C, formats 0-2 -> 3; run in unicorn on 250 random programs): it writes format 3 into both layers;
with format under 3 each synced LFO's frequency moves to the new sync steps: layer A by its Time Sig (0: one table, 2-4,
6-8, 10: others; 1, 5, 9, 11, 12: none) and the step the frequency falls in (frequency / 9); layer B by the step its Time
Sig falls in (an OS slip: Time Sig 0-8 by the raw frequency, steps 2-4 / 6-8 by the frequency's step, step 10 by layer A's
frequency; Time Sig 9-12 none); with format under 2 FX Type 2 and up + 1 (DDL Stereo came in at 2). Called with layer 1
alone it does nothing (the layer load into B does that: an OS slip, not reached by MIDI).

## The program (2048 bytes)

Layer A's 1024 parameters then layer B's (byte = parameter; layer B's NRPN = 2048 + layer A's). 209 named parameters a
layer from the OS's names and program view: Oscillator 1 / 2 (Freq, Freq Fine, Shape, Shape Mod, Key On/Off, Note Reset,
Sync 1>2), Mixer, Low-Pass Filter, Filter / Amp / Aux Envelope (VCA Level with the amp), Glide, LFO 1-4, Mod 1-8 (Source,
Amount, Dest), the fixed mods (0x9D0B4950: Mod Wheel, Pressure, Breath, Velocity, MIDI Foot; each Amount and Dest),
Effects (FX Param 1 / 2 named by FX Type as the OS's parameter screen does), Unison (Unison Note 1-4: the chord memory),
Misc Parameters, Arpeggiator, Sequencer, the gated sequencer (Seq 1-4 Step 1-16: 0-125, 126 Reset, track 1 127 Rest) and
the poly sequencer (below); the name at 235-254 (20 characters, NRPN 256-275, also 127-146). Program-level settings, layer
A's only (the OS reads only those): A/B Mode (231; the panel's Stack A+B / Split A|B), Split Point (232) and the edit layer
(230: 0x9D0A4AD4 stores it with the global Save Edit B on, the program load restores it; the main screen's "Layer A",
"Layer B", "LayerAB"). 233 Format Version: the upgrade's format (3 now); read-only.

Values the OS treats specially: Osc Freq Fine 0-101 (the panel's step stops at 100 = +50, 0x9D0CC714; NRPN takes 101,
shown 51); BPM 30-250 (the setter makes less 30, a program read with less 120); FX Param 2 with Ring Mod shows Off at 0,
On above; BPM shows "---" with the clock external.

### The poly sequencer

Note lane k (0-5) step s (0-63): parameter 256 + 128k + s, its velocity 320 + 128k + s (NRPN = parameter + 20, 276-1043).
As the step player reads them (0x9D0D9470): bits 0-6 the note and the velocity (0 = no note in the lane); lane 1's note bit
7 a tie (the step starts nothing; the screen shows "Tie" for a lane's note with bit 7, "---" for its velocity); lane 1's
velocity bit 7 marks a step in use: the sequence ends at the first step without it (0x9D0D8C1C, checked). The recorder
sets bit 7 on each tied lane's note and writes 128 + velocity (0x9D0D8EC8 / 0x9D0D9044); the bits 7 of lanes 2-6 are not
played. Unison plays lane 1 only. The editor's Tie sets all six lanes' bit 7 (read from lane 1); a lane 2-6 velocity is
written as 128 + velocity (0 for none).

### Parameters kept as read

Named in the data module (KEPT) with what the OS does with each. EditArgs.java follows every load and store in the edit
buffer, its copies (0x800117C8, 0x8000336C, 0x800127C8, 0x8000494C, 0x8000594C) and the descriptor table, and every call of
the getter, setter, step setter, limit, change handler, MIDI send, voice event and display routine back to the parameter
numbers: outside the bulk loops (the Basic Program, the clamps, the program load / store and the layer load, the layer
copy / swap loops 0x9D0CBF70 / 0x9D0CBFF8 / 0x9D0CC0BC / 0x9D0CC268 / 0x9D0D90E8, the dump packer / unpacker) none reaches
these but what the table says. During the emulator check (an edit buffer dump, every program NRPN of both layers, a
program dump, a program change, the requests) the OS's loads from the edit buffer, by instruction (the getter, setter and
voice event by their caller), reached none of them outside the bulk loops (154 places).

| Parameters (each layer) | What OS 1.2.5 does with them |
|---|---|
| 125, 204-207 | no name, NRPN, CC or panel control; never shown or read by the Main OS; sent with parameters 0-209 to the voice processor at every program load (checked), whose program is not readable |
| 210 | NRPN 164 (Seq Start/Stop): taken before the setter, never stored; nothing reads it |
| 211-229 | no name, NRPN, CC or panel control; never shown, read or sent to the voice processor |
| 234 | never shown or read; the Prophet '08 / Mopho / Tetra import writes the imported program's byte 117 there (the Tetra's editor byte) |
| 255 | the "no parameter" entry the NRPN and CC tables point to; the display routine shows nothing for it |
| layer B's 230-232 | the edit layer, A/B Mode, Split Point: the OS reads layer A's only (NRPN 2211 / 2219 write layer B's copies) |

## The globals

The 0E reply holds globals 0-33, one byte each (34): the 27 of the Global menu named with its texts (Master Coarse /
Fine, MIDI Channel ... Save Edit B), NRPN 4096-4126 (4096 is Master Fine, 4097 Master Coarse); global 10 ("Out" / "Thru"
in the display routine, in no menu, no NRPN) and 28-33 (30-33 set by NRPN 4127-4130) are never shown or read: read-only
in the editor. 34-40 (wheel calibration, internal) are not in the reply. Alt. Tunings shows "N. " and the scale's name
(1 = equal temperament, 2-17 the 16 alternative tunings). The globals go LSB (CC 38) before MSB (CC 6): the OS takes a
value at CC 6 with the last LSB it had, and a stale MIDI channel there would move it before the CC 38.

## Editor

Program page in twelve tabs (A and B: Oscillators & Filter, Modulation, Effects & Misc, Arp & Sequencer, Gated Seq as a
4 x 16 step grid, Poly Seq as note / tie and velocity step grids with the length), name boxes for both layers, each change
as its NRPN; programs read are clamped and upgraded as the Rev2 loads them; 8 x 128 slots (Store: NRPNs, the primer and
the program dump; Play: CC 32 + program change); MIDI channels page (Multi Mode: layer A on the channel, B on the next);
Global page (34 globals, the unused ones read-only); translator (family `dsi-rev2`, layer A); the complete dump (1024
programs and the globals).

## Generator (queue row 58)

The Generator page is the generic one (`js/devices/generic/generator.js`, `views/generator.js`), switched on by
`GENERATOR` in dsi-rev2.js:
- Parts, as the Program page's cards, for each layer: Oscillators & Glide, Mixer, Filter, Envelopes, LFOs, Mod Matrix,
  Effects, Unison & Misc, Arpeggiator, Sequencer (gated and poly), and A/B Mode & Split; the name is its own part.
  Genetics keeps ticked parts from the mother; the Patch Maker takes each from another program.
- Left alone: the edit layer (230: the panel's, not the sound), a tie on step 1 (the Rev2 clears it when it takes a
  program), the format (read-only), the parameters kept as read.
- Generated as lists (a parent's value; the morpher changes them once, half way): the unison notes (the chord memory: no
  NRPN).
- Steps: notes and velocities 0-127, ties, the length; the gated tracks' values with Reset / Rest.
- Sending: Play sends the edit buffer (03) and its last words by NRPN; the morpher sends that once, then each change as
  its NRPN, and the whole program when the unison notes change (no NRPN), or when it is shorter than the changes (a
  morph between two different sequences changes hundreds of steps).
- Checked against the OS in the emulator (its MIDI input, row 58): 15 generated programs sent the page's way are what
  its edit buffer holds (step 1's tie is why it is left alone).
- Speed (Node, this PC): a child about 4 ms, a brood of 16 about 55 ms (was 1.4 s before the generator kept each list's
  kind: a 128-note list read 2000 times a child).

## Checks (no unit: the OS in unicorn)

`node tools/sequential/check_rev2.mjs` runs the Rev2's own Main OS 1.2.5 in unicorn (`tools/sequential/rev2_emu.py`:
booted as far as its main loop, the program flash modelled) against the editor:

- the receive clamp on 60 programs, the format upgrade on 250 (formats 0-3, every Time Sig, Time Sig values past 12), the
  setter's limit on 200 cases: as the editor;
- MIDI in, through the OS's own input and state machine: all 1035 / 1033 program parameters the editor sends in layers A
  / B (the poly sequencer's notes, velocities and length among them) each change only their own byte, to the editor's
  value; the names in both layers; the 31 globals with an NRPN each only their own global (LSB first), then a program
  NRPN on the MIDI channel just set; Param Rcv Off / CC stops program NRPNs (MIDI Control Off does not); the other NRPNs
  the OS takes (27, 176, 127 / 2175); NRPN 164 stores nothing; the poly sequencer's tie (six lanes) and length, and the
  OS's own length function on both layers;
- an edit buffer dump lands clamped and upgraded (words 0-2043; 2044-2045 only bit 7) and the editor's NRPNs set words
  2044-2047; a program dump (with the editor's NRPNs and primer) is stored clamped in all 2048 bytes and loads upgraded;
  bank select + program change loads a slot (upgraded, step 1's tie cleared, clamped); the program request is answered
  from the flash, the edit buffer and globals requests and the identity request, all in the editor's framing;
- the 512 factory programs through the program dump: stored as the editor reads and clamps them;
- a program load sends parameters 0-209 of both layers (125 and 204-207 among them) to the voice processor, none of
  210-229; the OS's loads from the edit buffer reach no kept parameter outside the bulk loops.

`node --test tests/dsi-rev2.test.js` covers the bytes owned once and every byte placed, the texts that follow other values,
the clamp, upgrade and loads, the dump framing and the last words, the sequencers, names, globals, identity, demo mode,
translator and the data against the OS's tables.

## Open

- A hardware check.
- Words 2046-2047's low bits cannot be read over MIDI (the OS never sends them: see the dumps' framing).
- What the voice processor does with the words it gets (125 and 204-207 among them): its program is not readable.
- Not offered (conveniences): the layer load and copy / swap functions, the Prophet '08 / Mopho / Tetra import (the Rev2
  takes their program dumps into both layers), loading a MIDI Tuning Standard scale (7E 08), the 4E store command
  (it overwrites the names' first character), reading the voice count (NRPN 4191 after the identity reply).
