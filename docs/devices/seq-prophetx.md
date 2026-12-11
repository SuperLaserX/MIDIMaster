# Sequential Prophet X / Prophet XL

Hybrid polysynth (2018; 61 keys, the XL 76): 8 voices (16 in 16-voice mode, 32 voices setting), per voice two digital
oscillators and two sampled instruments from the 150 GB 8Dio library on the instrument's own drive, the stereo analog
low-pass filter, four envelopes, four LFOs, sixteen mod slots and five fixed mods, two effects (13 types), unison with
chord memory, an arpeggiator and a 64-step polyphonic sequencer of up to six notes a step; two layers (A / B: Stack or
Split); 12 banks of 128 programs (U1-U4 user, F1-F4 factory, A1-A4 add-on) of 4096 bytes; 10 sets of play lists; 64
alternative tunings. Editor: `js/devices/defs/seq-prophetx.js` (catalog id `sequential-prophet-x`) with the generated
`seq-prophetx-data.js` and the tunings in `seq-prophetx-tuning.js` (on the shared MIDI Tuning Standard helpers
`oberheim-ob6-tuning.js`, unchanged). The X and the XL run the same OS and answer the identity request alike (one editor).
No unit: everything below was checked by running the Prophet X's own OS in an emulator, not on hardware.

## Sources

- The OS update `z:\firmwares\Sequential\Prophet X\Prophet_X_OS_2.2.2.0.0README.zip` (sequential.com, Feb 2022):
  `PxUpdate_V2.2.2.0.0.bin` (3 099 064 bytes, installed from a USB drive) and its ReadMe. Copied and unpacked into
  `re/sequential/prophetx/fw/`, split by `tools/sequential/px_split.py` into `re/sequential/prophetx/img/`. Not encrypted.
  The container: `F0`, then per record a type byte, `7B` and five version bytes, `7A` and a 32-bit big-endian length, the
  data and two check bytes (not a plain CRC-16 or sum; not needed), then `F7`:

  | Record | Version | Length | What |
  |---|---|---|---|
  | 1 | 2.2.2.0.0 | 986 520 | an x86-64 ELF for QNX (`/usr/lib/ldqnx-64.so.2`, unstripped C++ symbols): the audio processor, which plays the oscillators and samples, computes envelopes, LFOs, the mod matrix and effects, and holds the sample library |
  | 2 | 0.0.0.1.0 | 1 581 716 | a Xilinx FPGA bitstream (sync word `AA 99 55 66`) |
  | 3 | 2.2.2.0.0 | 530 784 | a PIC32MZ image at 0x9D000000 (MIPS32, the Prophet Rev2's platform): the main processor, which owns the panel, MIDI, the programs and the globals |

- Ghidra, the EditArgs pass: `ghscripts/EditArgs.java` (made from the Rev2's) lists every load and store in the edit
  buffer, its copies (0x80001F48, 0x80003A24, 0x80005500, 0x80033318), the store / load flash page (0x80010DAC) and the
  descriptor table, and every getter / setter / limit / change / audio send / MIDI send / knob / display call with the
  parameter numbers it can take (`edit_args.txt`, read by `node tools/sequential/px_refs.mjs [--by-function] [--open]`):
  `analyzeHeadless re/sequential/prophetx/ghidra px -process rec2_2.2.2.0.0.pic32 -noanalysis -readOnly -scriptPath
  re/sequential/prophetx/ghscripts -postScript DecompAll.java - -postScript EditArgs.java <out>`.
- Ghidra: the PIC32 image (`re/sequential/prophetx/ghidra`, project `px`; imported raw at 0x9D000000, MIPS:LE:32:default,
  with `ghscripts/TyPre.java` at crt0 0x9D001000, main 0x9D052940, the exception handler and the interrupt vectors; the
  post-script `ghscripts/DecompAll.java` (from the Rev2's) makes the functions reached only through pointers and
  decompiles all 790 into `px_decomp.c`; `TyListing.java` writes `px.lst`). The ELF (project `pxelf`, auto-analysed;
  `ghscripts/ElfDecomp.java` decompiles all 1175 functions into `elf_decomp.c`).
- The Prophet X User's Guide 1.3 (2019) and the OS 2.0 / 2.2 addenda (sequential.com; `re/sequential/prophetx/docs`, read
  with `pdftotext -layout` and `-raw` for the NRPN table): Appendix E (MIDI). Where it differs from the OS the OS is
  followed: bank select CC 32 is 0-11 (U1-U4 0-3, F1-F4 4-7, A1-A4 8-11), not 1-12; the global dump is 35 bytes, one a
  global, not "50 nibbles for 25 globals"; the program parameter 34 (the instrument's bank) is missing from its table; the
  Sample Name Dump has 65 (41h) banks of 17 types, not 41.
- The factory programs `PX_Programs_v2.0.syx` (512 program dumps, banks 0-3) and the alternative tunings
  (sequential.com; `re/sequential/prophetx/sounds`): a check set. `Alternate_Tunings_1-64.syx` (from
  `Prophet-X-Alternative-Tunings.zip`, with Robert Rich's notes `Prophet X Alternative Tunings.pdf`) holds 64 MTS dumps
  in the Prophet X's own framing (device 01, checksum 0: a dump of its Send All Scales): the 64 tunings it ships with
  (OS 2.0 on). The OS update holds none of them (only "Equal Temperment", 0x9D081904, built in): they live in its flash.
- The factory instruments: a Sample Name Data Dump (69) of a Prophet X with OS 2.1 published on the Sequential forum
  (`re/sequential/prophetx/docs/forum/Prophet-X-XL-Factory-Sample-Names.txt`, 858 names in 17 types): the instrument
  lists of the Factory bank. The OS holds no instrument names (they live on the drive).

## From the OS (PIC32 record)

| Address | What |
|---|---|
| 0x8000046C | the edit buffer: layer A's 1719 parameter words, layer B's at + 0x6B7 words; getter 0x9D04D300 (layer, parameter) |
| 0x9D047498 | the descriptor table: {u16 max, u16 default, long name, short name} per parameter (1719); the defaults are the Basic Program (0x9D04CD14; the name "Basic Program A", layer B's ending in "B") |
| 0x9D047234 | the globals' descriptors (50); the global menu 0x9D06463C (42 items), menu item -> global 0x9D064358 (28) |
| 0x9D0727C0 | NRPN -> parameter (0-1718: NRPN = parameter; 438 is the "no parameter" entry); layer B is NRPN 2048 + n |
| 0x9D073530 | CC -> parameter (the guide's CC list) |
| 0x9D072768 | NRPN 4096 + i -> global (the OS takes 4096-4129 and 4139-4145; by the reverse map 0x800332B0 it sends globals 0-5 as 4140-4145) |
| 0x9D04DACC | the setter (flag, layer, parameter, value): its follow-up edits (below), the sends to MIDI and to the audio processor |
| 0x9D04D6D4 | the receive clamp: each parameter of both layers over its maximum -> its default, BPM under 30 -> 120 |
| 0x9D0742D0 / 0x9D0744CC | the dump packer / unpacker (below) |
| 0x9D046704 / 0x9D046970 | the 16-bit sample points split into a high and a low byte for a dump or the flash, and joined again |
| 0x9D046B5C / 0x9D041E10 | the program store (4 KB a program in the SPI flash: banks 0-3 at 0, 4-7 at 0x800000, 8-11 at 0xA00000) / load |
| 0x9D05F7F4 | the display routine (parameter, value, buffer), run in unicorn for every value |
| 0x9D0610FC | the global value texts |
| 0x9D075B18 | a word to the audio processor: (parameter << 16) \| value (layer B: parameter + 0x800) and commands, on an 8-bit port |
| 0x9D03F6D0 | the format upgrade (format: layer A's 410), at every load (below) |
| 0x9D040418 / 0x9D046E4C | the flash load (program change, the load after a store) / the edit buffer load (03) |
| 0x9D022EB4 / 0x9D0234CC | the panel's program load (records reloaded, the edit layer) / program select (a load now unless a 500-tick countdown runs) |
| 0x9D0419BC / 0x9D041374 | the instrument check of a layer (name, relocation by name, empty slot) / its follow-ups |
| 0x9D041048 / 0x80037D3C | an instrument record into the OS's four records (64 bytes: two display lines, loop, velocity layers) |
| 0x9D040ED8 / 0x9D042A8C / 0x9D042B80 | the OS's copy of the library in its program flash: tables from the counts (0x5FD000), the refresh writing counts and records (0xC00000) |
| 0x9D04E970 | what a change does (sends; an instrument change: Loop On/Off from the instrument, Sample / Stretch Vel limits) |
| 0x9D04D4FC | the setter's limit: over the maximum -> the maximum, BPM under 30 -> 30, Loop Size 0 -> 1, an instrument number at most the type's last |
| 0x9D074954 | the 69 reply (the instrument names, from the OS's copy of the library) |
| 0x9D077EA4 / 0x9D07814C | the SysEx receiver: the count of data bytes to wait for per command (5C: 0x80), then the commands |
| 0x9D07477C / 0x9D0746E4 | the play lists: the 5C receiver, the 5C sender (5D, Send Playlist, Dump All Banks) |
| 0x80011DAC / 0x9D042520 / 0x9D040304 / 0x9D07F694 | the play lists in RAM (320 bytes), their store to the flash 0x5F5000, the start-up load from it, the start-up lists |
| 0x9D0235EC / 0x9D07F6F8 | the play list screen (knobs, soft keys) / its place labels ("U 4 P37") |
| 0x80037640 + 0x192 k | the tuning buffers (k 0 the global tuning, 1 / 2 layer A's / B's): 128 notes, 128 fractions (u16), the name at + 0x180 |
| 0x9D07D8C0 / 0x9D07D920 / 0x9D07D860 | a tuning's name (strncpy 0x9D081208) / a key into a buffer / a key out of it |
| 0x9D042860 / 0x9D040D14 | a tuning buffer into the flash (tunings 1-64: 0x5F2000 ... 0x5FC000) / a tuning from the flash into a buffer |
| 0x9D07D624 / 0x9D07D554 | a buffer's keys to the audio processor / equal temperament into a buffer |
| 0x9D074AF0 | the MTS sender (Send One Scale, Send All Scales) |

`node tools/sequential/prophetx_extract.mjs` rebuilds the data module: each parameter's maximum, default, the OS's names
(the guide's where the OS has none), group and value texts, the globals with their texts and NRPNs, the instrument banks
and types, the factory instruments, and the kept parameters.

## MIDI in

The main loop's input step 0x9D05DECC reads the DIN ring 0x8001AA10 (32 KB; read / write index 0x80000154 /
0x80000156): status bytes, the channel filter (global 2: All or the channel; with Multi Mode, global 16, also the next
channel), the SysEx collector (with global 9 on MIDI) and the channel messages through 0x9D05DABC. While a start-up flag
(0x8000001C) is set the step drops what it reads. NRPN: CC 99 / 98 the number (up to 4193), CC 6 posts (MSB << 7) | the
last LSB, CC 38 posts again with the new LSB; CC 96 / 97 step; RPN 101 / 100 = 16383 clears. NRPNs reach the panel state
machine (a QP-style hierarchical state machine at 0x80052E18: constructor 0x9D01D250, init 0x9D0800FC, dispatcher
0x9D07E838; the play state 0x9D029118) whatever MIDI Param Receive is; other CCs need MIDI Control on and Param Receive
not Off.

- NRPN 0-2047 layer A, 2048-4095 layer B, through the NRPN table (438 ignored); 4096-4145 a global (ignored over its
  maximum); 4188 Seq Play / Stop, 4190 the edit layer (0 A, 1 B, 2 both), 4191 follows the identity reply (the Voices
  setting).
- Program change and bank select CC 32 (0-11, with MIDI Program Enable): the panel's program select 0x9D0234CC loads at
  once when no countdown runs and starts a 500-tick countdown (0x8000036C); a selection while it runs only notes the
  bank / program, which the main loop loads when it runs out (0x9D022EB4). So CC 32 + program change loads the new bank's
  slot of the old program number first, then the selected one.
- SysEx (`F0 01 30`; 0x9D078694 / 0x9D077EA4 / 0x9D07814C): 02 bank program <4683> (bank under 12, program under 128):
  unpacked into the edit buffer, clamped, stored to the flash, loaded back; 03 <4683>: unpacked, clamped; 05 bank program:
  answered 02 from the flash; 06: answered 03; 0E: answered 0F with globals 0-34, one byte each; 4E bank program: store the
  edit buffer; 5C <320>: the play lists (taken whole only from a second 5C: "Play lists" below); 5D: answered 5C; 68:
  answered 69 (the instrument names); 7D / 7E: the OS update; `7E 06 01`: the identity reply `F0 7E ch 06 02 01 30 01 00
  00 02 02 02 F7` (ch 7F with the channel on All), then NRPN 4191 = parameter 408 (sent only with Param Send on NRPN);
  `7E 08 01`: a MIDI Tuning Standard dump into tuning tt ("Alternative tunings" below); `7E 08 00` (a tuning dump request)
  is read and not answered.

### The dumps' framing

The packer sends the 4096 bytes and a 0 packed (8 MIDI bytes for 7): 4683 bytes. From the flash (banks 0-11) it sends the
flash page as it is (bytes 1719-2047 and 3767-4095 erased, 255); from the edit buffer layer A's words at 0-1718, layer B's
at 2048-3766, 0 elsewhere, except byte 2048 (layer B's first parameter), which falls on the layer A side of its test and is
sent as 0, and byte 4095, read past layer B's words.

The receiver restarts its buffer after the command byte and acts once 4098 bytes (02: bank, program, packed data) or 4096
(03) have arrived: it unpacks all 585 groups at once, so the last 73 groups (data bytes 3584-4094) come from its buffer
before they arrive, and the bytes after are dropped. No message the Prophet X collects fills that part of the buffer (a
SysEx with another ID is not collected, unlike on the Rev2), so it holds what it held at start-up: 0. Layer B's
parameters 1536-1718 (bytes 3584-3766, inside the tail 1207-1718 that no screen shows) therefore cannot be set by a dump.
The unpacker also skips byte 2048: layer B's first parameter (Instrument 1 Frequency) keeps what the edit buffer held. The
editor sends it by NRPN 2048 after an edit buffer dump, and before a program dump (the store writes the edit buffer).

## What the OS does with a program it takes

Modelled in the editor (`takeEdit`, `storeProgram`, `loadProgram`, `readProgram`) and run against the OS in unicorn:

- **03 (edit buffer)**: the unpacker (layer B's first parameter kept, 1536-1718 of layer B from the receiver's buffer, a
  tie on sequence step 1 cleared in both layers), the receive clamp; then the panel's load 0x9D046E4C: the keyboard
  check, the format upgrade, the instrument checks (both layers), Voices into both layers through the setter (over 2 ->
  2), the clamp, the edit layer (below), the records reloaded; then what an instrument change does (0x9D04E970) for both
  instruments of both layers: with Edit Sample off, Loop On/Off from the instrument (turned on: Loop Center moved to
  Sample End or Start when outside them, through the setter, which turns Edit Sample on); Sample Vel and Stretch Vel at
  most the velocity layers of the instrument in the layer the panel edits (layer B's when it edits B, else A's).
- **02 (program)**: the unpacker and the clamp; the store 0x9D046B5C (the instrument checks, the keyboard (378) set to the
  unit's, the flash written); then a flash load by the receiver and another by the panel (0x9D0234CC), both from the
  flash.
- **A program change** (and the load after a store): the flash load 0x9D040418 (a tie on step 1 cleared, step 1 marked in
  use (lane 1's velocity bit 7), the keyboard check, the format upgrade), the instrument checks, Voices, the clamp, the edit
  layer, the records reloaded. A bank select loads the new bank's slot of the program last selected at once (0x9D0234CC:
  no countdown running) and starts the countdown; the program change's load follows when it runs out (main loop), so
  bank select + program change loads twice (the first slot's instruments become the records the second load sees).
- **The keyboard check**: the store writes the unit's keyboard into 378 (global 39: 0 Prophet X, 1 Prophet XL, set from the
  key scan; the start-up screen shows "Prophet X" / "Prophet XL"); a load where 378 differs resets layer A's Velocity
  Curve (375) and layer B's Pressure Curve (376) (the OS sets those two, not both of each layer).
- **The format upgrade** 0x9D03F6D0 with layer A's format (410; 7 in OS 2.2.2; 487 of the 512 factory programs are format
  2, 21 format 7), each step from the program's format on, both layers unless said: 0: Stretch Tune 0 -> 24, the effect
  types renumbered (1->2, 2->3, 3->9, 4->1, 5->4, 8->5, 9->10, 10->13), Clock Divide over 10 -> 10, the instrument numbers
  of types 2, 5, 9 and 15 through the OS's tables (RENUMBER, copied onto the stack by 0x9D03F428: a number past a table's
  end reads the OS's stack, which no format 0 program can hold; the editor keeps it); 1: layer A only, type 14's
  instruments 14 and 15 swapped; 2: Stretch Tune + 36 (120 at most); 3: Unison Mode 16 -> 32 (Chord); 4: the 27 mod
  destinations (Envelope 3 / 4, LFO 1-4, Mod 1-16, the fixed mods: the audio processor's gModSlotToDestParamTranslation)
  over 10 + 2, then over 36 + 2 (Hack / Decimate and Inst1 / Inst2 Delay came in), the effect types over 7 + 1; 5: Sample
  Vel 1 (the old On) -> 0 (On), any other (the old Off) -> the velocity layers of the OS's record of layer A's instrument 1
  (for both layers' Instrument 1) and of layer B's instrument 2 (for both layers' Instrument 2) - OS slips, and the records
  are still those of the program loaded before, as the instrument checks come after; 6: the instruments' names cleared;
  then format 7 in both layers. The editor shows a program read from the Prophet X's memory or a file upgraded as the
  Prophet X loads it (`readProgram`), with the velocity layers of the program's own instruments for step 5 (it cannot know
  the instruments loaded before).
- **The instrument check** 0x9D0419BC (both instruments of a layer): no instrument -> no name; else the program's name is
  compared with the library's name of that bank / type / number (the audio processor's instrument dictionary, 16
  characters): an empty name takes it; a different one is looked up by name: found -> bank, type and number become where
  it is (0x9D041374), not found -> the library's name is written; then an empty slot (no record) -> no instrument, no name
  (0x9D041374). 0x9D041374: the number at most the type's last, the record reloaded, with Edit Sample off Loop On/Off from
  the instrument (turned on: Loop Center moved inside Sample Start-End, Edit Sample on), Sample Vel and Stretch Vel at most
  the velocity layers of the record before the reload (an OS slip). The editor models it with a library to ask
  (`instrumentCheck(w, k, lib)`), which the check gives the directory the emulator answers from; live, the editor has no
  16-character dictionary names (the 69 reply carries only the display lines), so it clears a changed instrument's name
  and sends the whole edit buffer, and the Prophet X fills it in.
- **The edit layer** (374, with the global Save Edit Layer State on, its default): after a load the panel edits the
  program's layer (A, B; A+B only with A/B Mode on, else it stays where it was) and the program keeps the panel's layer.
- **The OS's instrument records** (0x80037D3C: layer A's instrument 1 and 2, layer B's 1 and 2) are reloaded at the end of
  every load (0x9D022EB4) and after an instrument change; the setter's Sample Vel / Stretch Vel limits, the format
  upgrade and the follow-ups read them.

### The setter's follow-up edits (live changes)

Modelled in the editor (`settle`) and checked in the emulator:

- Sample Start stays at most Sample End, and with Loop on at most Loop Center; Sample End at least Start (and Loop Center
  with Loop on); Loop Center between Start and End with Loop on. A changed point, Loop Size, Pitched Loop Size or Sync
  Loop Size switches Edit Sample on.
- Sample Vel and Stretch Vel stop at the velocity layers of the instrument loaded in the layer the panel edits (an OS
  slip: a layer B change uses layer A's instrument when the panel shows layer A); with no instrument the "1. -----"
  record's 5.
- Unison Mode: up to the voices less one (8 / 16 / 32 by Voices, half with A/B Mode or Multi Mode on); past that toward
  Chord it jumps to Chord, back from Chord to the most.
- Instrument bank, type or number: the setter reloads the instrument and resets the number from the panel's browsing
  memory and Loop On/Off from the instrument; the editor sends these as the whole edit buffer instead, with the name
  cleared so the Prophet X fills it in.
- The setter's limit (0x9D04D4FC): Loop Size (both instruments) at least 1.
- Its other own cases, each checked value by value in the emulator (5998 NRPNs, every word compared): LFO 1-4 Frequency
  and Sync Freq, Clock Divide and Arp On/Off store and send nothing for the value they already hold; Voices turns all notes
  off first (no other edit); Split Point does with A/B Mode on Split; A/B Mode, Unison Mode under every Voices and A/B
  Mode as above. None changes another parameter.

## The program (4096 bytes)

Layer A's 1719 parameters at bytes 0-1718, layer B's at 2048-3766 (NRPN = parameter, layer B + 2048). 281 named
parameters a layer from the OS's names and texts (eight named from what the code does with them, below): Instrument 1 / 2 (0-64 / 65-129: Frequency, Fine Tune, Level, Pitch
Shift, Key Follow, Loop On/Off, Loop Mode, the 16-bit Sample Start / End / Loop Size / Pitched Loop Size / Loop Center
(high byte, then low byte), Edit Sample, Sample Stretch, Stretch Vel / Key / Tune, Fixed Vel, Round Robin, Glide Rate,
Reverse, Tone, Decimate, Sample Vel, Sync Loop Size, XFade, XFade Rate, Pan, LPF Bypass, Boost; the selection: bank 34
(Factory, User 1-8, Add-On 1-32, User 9-32), number 35 (0 = none) and type 36 (17 categories), then the instrument's
16-character name 37-52, which the Prophet X writes), Oscillator 1 / 2, Osc Slop, Sync, Bit Hack, Decimate, Glide, the
Low-Pass Filter, Pan Spread, Program Volume, Effect 1 / 2 (On/Off, Type, Mix, Param 1-3, Sync, Sync Rate), the four
envelopes, LFO 1-4, Mod 1-16, the fixed mods, Unison (chord notes 363-370), Keyboard, Clock, Arpeggiator, A/B Mode 407,
Voices 408 and Split Point 409 (layer A's), the name 418-437 (20 characters), the poly sequencer 439-1206 (note lane k step
s 439 + 128k + s, velocity + 64; as the Rev2's).

Named from what the code does with them (the Prophet X shows no name or text for them; the editor says so in their help):
Instrument 1 / 2 Delay (60 / 125, 0-1: the audio processor's base of the Inst1 / Inst2 Delay mod destinations,
PreLPFProcessLoop; the OS 2.0 addendum names the destinations), Inst Pan Offset (130) and Osc Pan Offset (163) (0-127,
centre 64: its message handler pans Instrument 1 / Oscillator 1 by Pan + (v - 64) and Instrument 2 / Oscillator 2 by Pan -
(v - 64)), Edit Layer (374: A, B, A+B), Stored On (378: Prophet X / Prophet XL, read-only: the store writes it), Program
Format (410, read-only), Switch 398 (the OS's texts Off / On; below). 374, 378 and 410 are layer A's (the OS reads layer
A's; a load sets layer B's 410 to 7 too, and nothing reads layer B's 374 / 378).

### The bytes without a name

`KEPT` in the data module lists the rest with what the firmware does with each (608 a layer): 53-56, 59, 61-64, 118-121,
124, 126-129, 131-134, 144-147, 157-160, 164-166, 171, 178-179, 190-191, 200-201, 210-213, 222-225, 234-237, 246-249,
261-263, 273-275, 285-287, 297-299, 362, 380-385, 392, 394-397, 399-406, 411-417, 438 (the "no parameter" entry) and the
tail 1207-1718. How each was followed:

- **The Main OS** (the EditArgs pass, `px_refs.mjs`): outside the bulk places (the Basic Program, the clamps, the program
  load / store and their flash page, the edit buffer copies, the dump packer / unpacker, the send of every parameter under
  438 to the audio processor at a load 0x9D07C368, the descriptor defaults 0x9D06D648) no getter, setter, change, send or
  display call and no load or store reaches them. The places the pass lists for some of them were read in the decompile
  and are not parameter numbers: value arguments (the setter's value 0x3C = 60 in the sequence init 0x9D07040C, masks 0x7F /
  0x80 in the sequencer helpers 0x9D0701E8...), struct offsets (0xB2, 0x106 in the page code), the end pointers of the name
  loops in the format upgrade (53, 118), and negative offsets of page entries taken modulo the layer (1655 = -64, 1718 =
  -1...). No page lists them (0x9D01D4E8 maps a parameter to its page, 0x9D03CE4C fills a page's knobs); 392 has a second
  "Clock Divide" in the descriptor table (max 1), 416 the display texts Off / Inst 1, 417 the mod destinations' texts, but
  no page shows them. The tail (1207-1718) is never sent to the audio processor (0x9D04F510 / 0x9D04D324 send parameters
  under 438 only), never displayed, and layer B's 1536-1718 cannot be set by a dump.
- **The audio processor** (the x86-64 ELF, `elf_decomp.c`): its message handler `CMessageAudioLoop::HandleMessage` stores
  every parameter under 438 in its `CParams` (438 parameters a layer, base 0) and acts on some; its sound code reads
  them with `CParams::GetActualVal` / `GetDesiredVal` / `GetFloatVal` / `GetCurrentVals`. The constant reads take 60 and
  125 (PreLPFProcessLoop: the delay base) and no other kept byte; the handler compares the incoming parameter with 60, 125
  (stored whole), 130 and 163 (the pan offsets) and with others only as range bounds (stored and slewed, never read). The
  computed reads come from the OS's tables (sgOscToGlideRateParam 24, 89, 140, 153; gModSlotToDestParamTranslation, the
  27 mod destinations; the LFO tables 0x599B4: Sync, Phase and Wave Reset of LFO 1-4; the fixed mods' destinations
  0x2A09C0-0x2A09D8; the envelope tables on the stack: Delay / Attack / Decay / Sustain / Release / Repeat of the four
  envelopes; the glide and oscillator note tables: Key Follow, Glide Rate, Frequency, Fine Tune, Stretch Tune) or from a
  base and a selector (Pan 0x20 / 0x61 / 0x8F / 0x9C with 0x82 / 0xA3; 0x13 / 0x54, 0x14 / 0x55, 0x23 / 100, 0x3A / 0x7B,
  0x9A - 13, 0x62 - 65, the chord notes 363 + 0-7): none of them is a kept byte. So the audio processor stores them and
  never uses them.
- **Switch 398** is the one the OS shows: the parameter -> page map sends a change of it to a page of its own (0x25) whose
  one knob is 398, with no name (an empty descriptor name) and the texts Off / On; no panel control changes it (an NRPN
  does), and neither processor reads it.

## The globals

The 0E reply holds globals 0-34, one byte each (35): the 28 of the Global menu with their texts (Master Coarse / Fine,
MIDI Channel ... Save Edit Layer State), NRPN 4096-4129 (the OS sends globals 0-5 as 4140-4145, as the guide lists them);
globals 8, 12, 13, 14, 21, 26 and 33 are in no menu (read-only in the editor). 35-49 (calibration) are not in the reply.
Globals go LSB (CC 38) before MSB (CC 6), so a stale MIDI channel cannot move the channel first. Alt. Tunings (25, NRPN
4116, 0-64) and the program's Scale (377: Use Global, 1-65) show the number and the name of the tuning loaded ("1. Equal
Temperment", "2. HrmA1-60"): the extractor runs both displays with each tuning's name in the buffer they read, the names
of the 64 the Prophet X ships with (a tuning sent to a slot shows its own name there on the unit).

## Play lists (queue row 47b)

320 bytes: for List 1-4, Set 1-10, place 1-4 a bank (0-11: U1-U4, F1-F4, A1-A4) and a program (0-127) at 2 (place + 4
(set + 10 list)) (RAM 0x80011DAC, flash 0x5F5000). The play list screen 0x9D0235EC: soft knob 3 the list (0-3), 4 the set
(0-9), soft keys 1-4 a place (and play it), knobs 1 / 2 its bank (0-11) and program (0-127), Write saves them (0x9D042520,
"Save playlist?"); it labels each place "U 4 P37" (0x9D07F6F8: the bank letter, a space, the bank's number, " P" and the
program number), which the editor's bank list follows. At start-up the OS makes list L bank L, programs 1-40
(0x9D07F694), then reads the flash (0x9D040304: a bank over 11 becomes the list's number, a program over 127 a counter).

- **Sent**: 5D, Global > Send Playlist and Dump All Banks (after the user banks) answer `F0 01 30 5C <320> F7` from RAM
  (0x9D0746E4).
- **Taken**: a 5C's receiver (0x9D07477C) makes a bank over 11 U1 (0) and a program with bit 7 0, and stores the lists
  at once (0x9D042520). But the SysEx input waits for only 128 data bytes after the 5C (0x9D077EA4: count 0x80) and then
  reads 320 from its receive buffer 0x80022B34 (the Pro 3's fault too): one 5C sets bytes 0-127 (List 1 and Sets 1-6 of
  List 2) and takes 128-319 from what the buffer held there (0 after start-up; after a program or edit buffer dump its
  packed bytes 128-319). The collector writes every data byte up to the F7 into the buffer (DIN 0x9D05DECC, USB
  0x9D06C254, both through 0x9D077DB8), also after the receiver has run, and the next F0 only resets the indices
  (0x9D077E40): so the first 5C leaves its own bytes 128-319 there, and a second 5C takes all 320 as sent. A short SysEx
  in between (an identity request) does not reach byte 128 and changes nothing. **The editor sends the 5C twice**
  (`playlistsMessages`; the first stores a mixed set, the second the whole one), its .syx export holds both, the
  complete dump asks for them twice (two 5D, two replies) so that sending a dump back sets them whole, and a Head Library
  item of the play lists sends the 5C twice.
- **The editor**: Play Lists page (10 sets: per list and place the bank as the screen shows it and the program as a
  number + name list from the program names read), Get (5D), Send (the 5C twice), the Prophet X's own Send Playlist
  taken as it arrives, .syx in and out, the complete dump, the Head Library (kind `playlist`, family
  `seq-prophetx-playlists`: the same family keeps every byte).

## Alternative tunings (queue row 47b)

64 tunings in the flash (tunings 1-8 at 0x5F2000 + 0x200 (tt - 1), 9-16 0x5F3000, 17-24 0x5F7000, 25-32 0x5F8000, 33-40
0x5F9000, 41-48 0x5FA000, 49-56 0x5FB000, 57-64 0x5FC000: the 16-character name, then the 128 keys as MTS bytes), shown as
2-65 after the built-in "1. Equal Temperment" by Alt. Tunings and the program's Scale. Three buffers hold the tunings in
use (0x80037640 + 0x192 k: k 0 the global one, 1 / 2 layer A's / B's when their Scale is a tuning); each key goes to the
audio processor as two words, (0x2700 + 0x800 layer + 2 key) << 16 | note and (0x2701 + ...) << 16 | the 14-bit fraction
(0x9D07D624), for the layers whose Scale is Use Global from the global buffer, else from their own.

- **Taken** (MIDI Tuning Standard bulk dump `F0 7E <dev> 08 01 tt <name 16> <128 x xx yy zz> <checksum> F7`;
  0x9D078694, then state 0x67 of 0x9D07814C): 7E or 7F, the device byte not read; after the 01 the input waits for 402
  bytes (0x192: tt, the name, the 384 key bytes and the checksum, which is not read), so all 401 data bytes are taken
  (unlike the Prophet-5 Rev4, which loses key 127's last byte). tt 0 is ignored. Else the name goes into the global
  buffer up to its first NUL (0x9D07D8C0: the strncpy 0x9D081208 makes the bytes after it 0), each key as note & 0x7F and
  the 14-bit fraction (0x9D07D920); tt 1-64 is written to the flash (0x9D042860) and selected: global 25 = tt through the
  global setter 0x9D04C860, whose change reloads the buffers from the flash (0x9D040D14) and sends the keys to the audio
  processor. Over 64 nothing is stored and the setter puts Alt. Tunings to its default, 1. Equal Temperment (sent so).
  `08 00` (a dump request) is read and ignored: no request makes the Prophet X send a tuning.
- **Sent** (0x9D074AF0, from the Global menu only): `F0 7E 01 08 01 tt <name> <keys> 00 F7` (device 01, checksum 0), from
  the global buffer. Send One Scale: with layer A's Scale on Use Global the tuning Alt. Tunings selects (nothing for equal
  temperament); with Scale 2-65 the global buffer under number Scale - 1 (an OS slip: the global tuning sent as the
  program's); with Scale 1 nothing. Send All Scales: each of tunings 1-64 loaded from the flash into the global buffer
  and sent, then Alt. Tunings reloaded. The published factory file is such a dump; 5 of its 64 names (tunings 4-8) carry
  bytes after their NUL, which the Prophet X keeps as 0 (the editor's `storedTuning`).
- **The editor** (`seq-prophetx-tuning.js` on `oberheim-ob6-tuning.js`): Alt Tunings page (the slot as the Prophet X
  lists it, "2. HrmA1-60" ... "65. Young-T WellTmp", with the factory names; the 16-character name; 128 keys as a note
  and cents; temperament presets), Send to the slot (the MTS dump: stored and selected), Get (waits for a tuning the
  Prophet X sends: Global > Send One Scale), every tuning the Prophet X sends taken as it arrives (Send All Scales leaves
  the last on the page; a recording keeps all), .syx in and out, the Head Library (kind `tuning`, family
  `seq-prophetx-tuning`: same family whole, keeping the page's slot; other tunings by each key's cents), and the complete
  dump's optional last step "Alternative tunings", which sends the standard tuning dump request (ignored) and waits up to
  90 s for the 64 dumps of Send All Scales pressed on the Prophet X (no tunings: not reported as missing). Sending a dump
  back stores each tuning and leaves Alt. Tunings on the last one sent.

## Editor

Program page in twelve tabs (A and B: Instruments, Oscillators & Filter, Modulation, Effects & Misc, Arp & Clock, Poly Seq
as note / tie and velocity step grids with the length), name boxes for both layers, each change as its NRPN (the setter's
follow-ups modelled; instrument selections as the whole edit buffer); programs read from the Prophet X's memory or a file
shown as the Prophet X loads them (`readProgram`: clamped, upgraded from older formats); the Instrument lists name the
factory instruments by type, and "Get instrument names" reads the instruments of every bank from the Prophet X (68 / 69)
into them (the Factory bank's in place of the editor's OS 2.1 list); 12 x 128 slots (Store: the NRPN for byte 2048, then
the program dump; Play: CC 32 + program change); MIDI channels page (Multi Mode: layer A on the channel, B on the next);
Play Lists page and Alt Tunings page (above); Global page (35 globals); requests for the edit buffer, globals,
instrument names and play lists; translators (programs: family `seq-prophetx`, layer A; play lists; tunings); the
complete dump (1536 programs, the globals, the play lists twice, and, optional, the tunings the user sends).

"Get instrument names" needs the Prophet X's Global > MIDI Sysex Cable on USB and a USB connection: its 69 sender
(0x9D074954) puts a bank's records (64 bytes an instrument) into its 32 KB MIDI output ring without waiting for room
(0x9D05D714), so a bank of more than about 500 instruments (the factory bank has 858) overruns it on the MIDI port; on USB
each 64-byte packet waits for the last. The action checks the reply is whole (`namesComplete`: the counts against the
records) and says so if not. The reply is large (about 57 KB for the factory library alone): the action waits up to two
minutes. Demo mode answers 68 with the factory lists (`namesFrame`, laid out as the OS's sender does).

The Prophet X takes no samples or waves over MIDI: its library is loaded from a USB drive by the audio processor itself
(`LibraryCopy_*`, `/fs/usb0`), and the programs only point at instruments by bank, type and number (and keep the name).

## Generator (queue row 58)

The Generator page is the generic one (`js/devices/generic/generator.js`, `views/generator.js`), switched on by
`GENERATOR` in seq-prophetx.js:
- Parts, as the Program page's cards, for each layer: Instruments, Oscillators & Glide, Filter & Amp, Envelopes, LFOs,
  Mod Matrix, Effects, Unison & Keyboard, Arpeggiator & Clock, Sequencer, and A/B Mode & Split (with Voices); the name
  is its own part. Genetics keeps ticked parts from the mother; the Patch Maker takes each from another program.
- Left alone: the edit layer (374: the panel's, not the sound), a tie on step 1 (the Prophet X clears it when it takes a
  program), Stored On and the format (read-only), the bytes kept as read.
- Generated as lists (a parent's value; the morpher changes them once, half way): the chord notes (an interval between
  two others means nothing).
- Steps: notes and velocities 0-127, ties, the length.
- Sending: Play sends the edit buffer and layer B's first parameter by NRPN, as Send does; the morpher sends that once,
  then each change as its NRPN, and the whole program when an instrument changes (bank, type, number: the whole program,
  as on the Program page), or when it is shorter than the changes (a morph between two different sequences changes
  hundreds of steps).
- Not run in the emulator for the generator (its emulator needs the audio processor's instrument list; the Rev2 run
  covers the same sequencer).
- Speed (Node, this PC): a child about 3 ms, a brood of 16 about 50 ms (was 1.3 s before the generator kept each list's
  kind).

## Checks (no unit: the OS in unicorn)

`node tools/sequential/check_prophetx.mjs [--quick]` runs the Prophet X's own Main OS 2.2.2 in unicorn
(`tools/sequential/px_emu.py`: booted as far as its main loop, the program flash modelled, the main loop's program change
step run after each step's messages (as the countdown runs out), the audio processor's instrument answers modelled by a
directory, which is also written into the OS's own copy of the library in its flash (counts 0x5FD000, records 0xC00000)
and read into its tables by its own start-up code 0x9D040ED8):

- the receive clamp on 40 random programs: as the editor;
- MIDI in through the OS's own input and state machine: all 1105 / 1101 program parameters the editor sends by NRPN in
  layers A / B (the instrument selections aside) each change only their own word to the editor's value, with the
  setter's follow-ups as the editor models them; the names in both layers; 28 globals by NRPN each only their own (LSB
  first), then a program NRPN on the MIDI channel just set;
- the setter's own cases value by value (42 runs, 5998 NRPNs): LFO Frequency / Sync Freq, Clock Divide, Arp On/Off, Loop
  Size (0 -> 1), Voices under each Unison Mode, Split Point under each A/B Mode, A/B Mode, Unison Mode under each Voices
  and A/B Mode, every word compared;
- the format upgrade 0x9D03F6D0 called on its own on 320 random programs of formats 0-7 with random instrument records:
  every word of both layers as the editor's `upgradeLayers`;
- edit buffer dumps, program dumps (store and load) and bank select + program change on 16 random programs each, formats
  0-7, stored on either keyboard and loaded on a Prophet X or XL, slots stored or as received: every word of the edit
  buffer (and every byte of a stored slot) as the editor's `takeEdit` / `storeProgram` / `loadProgram`;
- with the library (the factory bank and user banks, one holding a factory instrument's name): 10 edit buffer dumps, 10
  program dumps and 10 program changes after a program with instruments, each instrument of each layer in one of seven
  states (none with a stale name; no name; its own name; another instrument's name -> moved; a name nobody has; an empty
  slot, with no name or another instrument's name), with random Loop, Edit Sample, Sample Vel and Stretch Vel, formats 3
  and 7: every word and the instruments' names as the editor models them with the same directory (the records of the
  program loaded before, the follow-ups, the edit buffer load's instrument pass, the bank select's own load);
- the 69 reply from the OS's own sender (MIDI Sysex Cable on USB): decoded by `decodeNames` as the directory (853
  instruments in 20 types, 58 087 bytes), `namesComplete`; on the MIDI port the reply comes out cut short (25 319 bytes)
  and `namesComplete` says so;
- the program request answered from the flash, the edit buffer request (byte 2048 sent as 0), the globals request and
  the identity request: in the editor's framing;
- the 512 factory programs through the program dump: stored as the editor reads, clamps and stores them (the instrument
  names, which the store fills in from the library, aside; 1723 filled from the modelled factory directory);
- play lists (queue row 47b; px_emu.py runs OS functions as steps, seeds and reads the flash): the start-up lists
  0x9D07F694 = `playlistsInit`, two 5D requests in a row answered twice; one 5C after start-up and one after an edit buffer
  dump keep their first 128 bytes and take the rest from the receive buffer as `takePlaylists` says; the editor's two
  5C messages on 8 random sets (one with banks over 11, made U1; one with an identity request after) set all 320 bytes
  in RAM and in the flash 0x5F5000 and come back by 5D; two 5C with an identity request between them too;
- tunings: the editor's MTS dumps into 1, 2, 63 and 64 (key 127's last byte random) stored whole in the flash, selected
  in Alt. Tunings, each key sent to the audio processor for both layers as the editor computes it; Send One Scale
  (0x9D074AF0) decoded as `storedTuning` and framed as `sentFrame`; tuning 65 not stored and Alt. Tunings back to equal
  temperament (its keys sent), tuning 0 and the dump request ignored; with layer A's Scale on tuning 4 only layer B
  follows a dump, and Send One Scale then sends the global tuning numbered 4 (the OS slip); the 64 factory dumps through
  the receiver, each stored and selected, and Send All Scales (0x9D040D14 + 0x9D074AF0 for each, as the menu command)
  sends them back as `storedTuning` (59 byte for byte as the file, the other 5 with the bytes after a name's NUL made 0).

`node --test tests/seq-prophetx.test.js` covers the bytes owned once and every byte placed, the OS texts, the 16-bit points
and the setter's follow-ups (Loop Size at least 1), the framing, clamp, store and the bytes a dump cannot carry, the load
(format upgrade, keyboard, step 1, Voices, edit layer), the instrument checks with a library, the 69 reply and
`namesComplete`, the bytes named from the code, the sequencer, globals, identity, requests, demo mode, the instrument
lists, the translator, the play lists (layout, the screen's bank text, one and two 5C, demo mode, files, the library
item, the translator, the complete dump's step), the tunings (the slot and Scale / Alt. Tunings texts, `storedTuning`,
the Prophet X's framing, demo mode, the translator, the complete dump's optional step, the factory file's names) and the
data against the OS's tables.

## Open

- A hardware check (no Prophet X was connected): everything above ran in an emulator of its own OS, not on a unit.
- Not offered (a convenience): the 4E store command (the editor stores with 02).
- A convenience: the Scale / Alt. Tunings lists and the Alt Tunings slot list name the tunings the Prophet X ships with,
  not the ones a unit holds now (it sends them only from its Global menu; the Alt Tunings page shows each one it gets).
