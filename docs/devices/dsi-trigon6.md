# Sequential Trigon-6

Six-voice analog polysynth (2023; keyboard, later a desktop module), built by Sequential on the Prophet-6 / OB-6
platform: three VCOs per voice, each with triangle, sawtooth and pulse waves that can sound together (Osc 3 also a
reverse sawtooth, a Lo octave for LFO rates and a keyboard switch), sync of Osc 2 to Osc 1, noise, a feedback / drive
knob, a 2- or 4-pole ladder low-pass filter, filter and amp envelopes, an LFO, Poly Mod from Osc 3 and the filter
envelope, aftertouch with eight destinations, two digital effects (A: 10 types, B: 14 with the reverbs), analog
distortion, vintage, unison with chord memory, an arpeggiator and a 64-step sequencer of up to six notes a step. 1000
programs: banks 0-4 user, 5-9 factory; 16 alternative tunings; MPE (OS 1.1.1). Editor: `js/devices/defs/dsi-trigon6.js`
(catalog id `sequential-trigon-6`) with the generated `dsi-trigon6-data.js`; the alternative tunings use the OB-6's
module `oberheim-ob6-tuning.js` (the same MIDI Tuning Standard receiver). No unit: everything below was checked by
running the Trigon-6's own OS in an emulator, not on hardware.

## Sources

- The OS update `z:\firmwares\Sequential\Trigon-6\Trigon6_OS_Main_1.1.2-1.zip` (sequential.com):
  `Trigon6_Main_1.1.2.syx` (`F0 01 39 7A`, 1 199 111 bytes: 1024-byte blocks packed one by one, as the other DSI OSes;
  `tools/sequential/check_dsi_tables.mjs` unpackOs) and its update notes. Unpacked into
  `re/sequential/trigon6/fw/Trigon6_Main_1.1.2.bin`: **a readable PIC32MZ image** at 0x9D000000 with its 16-byte header
  (the reset jump), crt0 0x9D001018 (gp 0x80007FF0, data init 0x9D0E492C, main 0x9D0E58BC; the DSP instructions
  `lwx` / `lbux` need Status.MX). Strings and LED texts are plain ASCII (`OFF`, `BBD`, `CHD`, `MPE`, the note names);
  the code has 5.3-6.1 bits of entropy a byte, as the OB-6's.
- What the image holds: an Efinix Trion T8 bitstream at 0x9D001480-0x9D0A17E4 (its text header, in byte-swapped
  words: "Project: C:\Efinity\2021.2\project\L6_FPGA, Family: Trion, Device: T8Q144", generated 2022; sent a byte at a
  time by 0x9D0E3A8C); the voice processor's program 0x9D0A17E4-0x9D0BACA4 (103 KB, sent over SPI1 a bit-reversed word
  at a time by 0x9D0E4260, 0xDEADBEEF words skipped), high entropy from 0x9D0A7000 (7.9 bits a byte: compressed or
  encrypted, not readable here); and the Main OS, MIPS32 code at 0x9D0BACA4-0x9D0E6000 with its tables. Only the voice
  processor's program is unreadable; nothing an editor sends or reads goes through it unseen (below).
- The OS is the OB-6's (docs/devices/oberheim-ob6.md, itself the Prophet-6's) at other addresses: aligning the two
  decompiled OSes (`re/sequential/trigon6/fmap.txt`: OB-6 address, Trigon-6 address, similarity of the decompiled C)
  pairs 388 of the Trigon-6's 523 functions with OB-6 functions at 0.7 or more, 215 of them at 0.9 or more; the clamp,
  the MIDI input, the SysEx receiver, the sequencer start and the event records among them. What differs: the parameter
  set (905 parameters, the sequence nine places further on), the pitches' two bytes, the program load (905 bytes, 114 =
  1), the IDs and the version.
- Ghidra: `re/sequential/trigon6/ghidra` (project `trigon6`), listing `re/sequential/trigon6/t6.lst`; the post-script
  `re/sequential/trigon6/ghscripts/DecompAll.java` (from the OB-6's) makes the 22 functions reached only through jump
  tables and pointers and decompiles everything into `re/sequential/trigon6/t6_decomp.c` (523 functions);
  `ghscripts/EditArgs.java` (from the Rev2's) lists every access to the edit buffer, its copies and the range table and
  every call of the getter, setter, step setter, limit, change action and MIDI send with the parameter numbers it takes
  (`re/sequential/trigon6/edit_args.txt`): `analyzeHeadless re/sequential/trigon6/ghidra trigon6 -process
  Trigon6_Main_1.1.2.bin -noanalysis -readOnly -scriptPath re/sequential/trigon6/ghscripts -postScript DecompAll.java -
  -postScript EditArgs.java <out.txt>`.
- The Trigon-6 User's Guide 1.1 (2022: the panel, the global and sequencer chapters, Appendix B's NRPN table), the OS
  1.1.1 addendum (MPE), the MIDI Implementation 1.1, the factory presets list (sequential.com), in
  `re/sequential/trigon6/docs` (read with `pdftotext -layout`). The "Trigon-6 Operation Manual 1.2" also on
  sequential.com has the Prophet-6's MIDI appendix (its NRPN table, IDs and dumps): not used.
- The factory programs `T6_Programs_v1.0.syx` (500 programs, banks 0-4; sequential.com "Trigon-6 Sounds"), in
  `re/sequential/trigon6/sounds`, used as checks. No alternative tunings file is published for the Trigon-6.

## MIDI

`F0 01 39 cmd ... F7` (the guide's "2D" is the Prophet-6's ID): 05 bank program (request), 06 (edit buffer request), 0E
(globals request); 02 bank program <1171> a program, 03 <1171> the edit buffer, 0F the globals (24 bytes, one per
global 0-23: 0x9D0BDA9C; the guide's nibbles are the Prophet-6 manual's text; the editor reads both). A program is the
1024 bytes of the edit buffer's words (0x8000030C; the packer 0x9D0E0238 sends each word's low byte): parameters 0-904,
then 119 words the OS stores and sends but never reads. Identity reply `F0 7E ch 06 02 01 39 01 00 00 01 01 02 F7`
(0x9D0DECC8: family 39 01, the version as three bytes); the request is answered whatever its device byte.

The pitches: Osc 2 and Osc 3 Pitch (parameters 3 and 4) are 0-1400 (700 = in tune, a cent a step: 7 semitones down or
up). The edit buffer holds them as whole words; the flash and the dumps hold the low byte at 3 / 4 and the high byte at
38 / 39 (the flash write 0x9D0CBC0C and the packer write 38 / 39 from the pitch; the flash load 0x9D0CB480 and the
unpacker 0x9D0E048C put the pitch together). NRPN 3 / 4 take the whole value. NRPN 38 / 39 exist (the NRPN table maps
them) but set only the word the OS overwrites at the next store or send.

Found in the receiver (all run in unicorn):

- The unpacker (0x9D0E048C) writes the 146 full groups of seven: dump bytes 1022-1023 keep what the edit buffer held
  (never read).
- A program dump (02) is clamped, written to its slot in the flash (0x9D0CBC0C: read the 4 KB sector, patch, erase,
  program; 1024 bytes) and loaded from there (0x9D0CB5EC: 905 bytes read back, 114 = 1, the clamp again); an edit
  buffer dump (03) is only clamped.
- `F0 01 39 4E bank program F7` (not in the guide) writes the edit buffer into that slot and selects it, with the name
  the panel's WRITE keeps (0x9D0BDA9C). The editor stores with the program dump (02).
- 5C (128 bytes) is collected and ignored, 5D posts an event nothing acts on; 7A is the OS update.
- `F0 7E xx 08 01 ...` (MIDI Tuning Standard bulk dump): see Alternative tunings; `08 00` (a tuning dump request) is
  read and ignored.

The MIDI input (0x9D0CAB74: running status, the channel filter by global 2 (17 = MPE listens on channels 1-8), the
SysEx collector when global 8 is MIDI) passes CCs to 0x9D0CA7B4: CC 99 / 98 set the NRPN number (up to 1090, else
none), CC 6 and CC 38 each post the value at once (CC 6 with the LSB last received, CC 38 with the MSB last received),
CC 96 / 97 step it, RPN 127 / 127 clears it; nothing is posted unless Param Rcv is NRPN. The panel state machine
0x9D0BDA9C takes the posted NRPN: below 1024 a program parameter by the table 0x9D0DF294 (136 = none, ignored), set by
0x9D0D1178 (over the maximum -> the maximum, BPM under 30 -> 30) and sent to the voice processor as (parameter << 16)
| value (the cutoff as (29 << 16) | (cutoff x 118 / 164 + 46): 0x9D0D03A8); 1024-1058 a global by 0x9D0DF23C (over the
maximum: ignored); 1088 Seq Play / Stop (with the Seq Jack on Normal: 0 stops, else starts); 1089 the sequence's
transposing key. The NRPN table has 905 entries: NRPN 906-1023 read on into the CC table (NRPN 906 + c is the parameter
of CC c: NRPN 973 sets Osc 1 Octave, run in unicorn); the editor sends none of them.

Because CC 6 posts at once, a global sent the usual way (CC 6, then CC 38) is first set to the LSB of the NRPN before:
for MIDI Channel the Trigon-6 then listens on that channel and misses the CC 38 with the right value (check_trigon6.mjs
runs it: the channel ends at 3, not 12), for Param Rcv it can turn NRPN reception off. The editor sends globals with CC
38 before CC 6, which posts the right value at once (globals are under 128; a value over the maximum, from an MSB of 1
left by a program parameter, is ignored and CC 6 then sets it). The OB-6 and Prophet-6 OSes behave the same.

| Address | What |
|---|---|
| 0x9D0D324C | {max, default} for the 905 parameters |
| 0x9D0D31C0 | {max, default} for the 35 globals |
| 0x9D0DF294 / 0x9D0DF9A8 / 0x9D0E5960 | NRPN, CC and pot -> parameter (136 = none); 0x9D0DF23C NRPN 1024+ -> global |
| 0x9D0D0050 | the Basic Program: every default into the edit buffer |
| 0x9D0D0130 | at boot: the defaults, parameters 0-135 to the voice processor, the CC / NRPN maps |
| 0x9D0CAB74 / 0x9D0CA7B4 | the MIDI input step and its CC / NRPN parser |
| 0x9D0DF068 / 0x9D0DEA80 / 0x9D0DECC8 | the SysEx collector (manufacturer 01 39, universal 7E / 7F), its command table and receiver |
| 0x9D0E048C | the dump unpacker; 0x9D0D0440 then clamps (over the maximum -> the default, BPM under 30 -> 120) |
| 0x9D0E0238 / 0x9D0E0750 | the packer (the edit buffer or a slot from the flash) / a program request's reply |
| 0x9D0CB480 / 0x9D0CB5EC | the program load from the flash: 905 bytes into the edit buffer, the pitches together, 114 = 1 / with 0x9D0E31D8 after it |
| 0x9D0CBC0C | the program store into the flash (1024 bytes, the pitches split) |
| 0x9D0E3150 | at each program load: parameters 0-103 to the voice processor |
| 0x9D0D0390 / 0x9D0D1178 / 0x9D0D134C | the parameter getter / setter / step setter (NRPN 96 / 97, the panel's inc / dec) |
| 0x9D0BBE8C / 0x9D0BB620 | the main LED display (glide and key modes, unison voices, synced LFO, wheel range) / the effect display (types, sync times, mixes, the ring mod's tracking On / Off) |
| 0x9D0BB0BC ... 0x9D0BB918 | the panel LEDs: oscillators, filter, envelopes, aftertouch, Poly Mod, LFO, arpeggiator and clock |
| 0x9D0CE05C | the global display |
| 0x9D0D0F38 | what a parameter change does (whl range, pgm volume, distortion, 65, LFO Sync, unison, BPM, arpeggiator, divide, Hold, Record) |
| 0x9D0D0548 | the global set (with what each global does) |
| 0x9D0DB880 ... 0x9D0DC328 | the step sequencer: start, step accessors, length, next step, the step player, clock and gate |
| 0x9D0BDA9C | the panel / event state machine (play mode) |

## What the OS does to a received program

The pitches are put together from their two bytes; over its maximum a value becomes its default, a BPM under 30 becomes
120 (0x9D0D0440, parameters 0-904; a pitch over 1400 becomes 700). A program dump is then stored and loaded, and the
load sets 114 to 1 (0x9D0CB480; 114 has the maximum 1, nothing reads it; the Trigon-6 has no format upgrades) and runs
the clamp again. Hold (104) is not changed by a load. An edit buffer dump keeps 114 as sent. The editor reads program
messages and edit buffer messages the same way.

## Parameters

`node tools/sequential/trigon6_extract.mjs` rebuilds the data: ranges and defaults from the OS, NRPNs from its table
(each NRPN of the guide's table checked against it: NRPN = parameter number for every program parameter), the LED texts
from its lists (named from the guide: "Fixed Rate (FR)", "Hall Reverb (HAL)", "Low Note (LO)"), every global value text
from the OS's global display run in unicorn. Where the panel shows a value by LEDs and the OS has no text, the names are
the guide's: the octaves (-2 ... +2; Osc 3 Lo, -2 ... +2: LEDs 0x5D / 0x63 / 0x68 + value, Lo at 0, as the factory
programs that use Osc 3 as a modulator hold it), the filter keyboard (Off / Half / Full), the LFO shape (Triangle ...
Random, one of five LEDs), the arpeggiator's mode and octaves, the divide. Labels are the panel's (Fdbk <> Drive, Pgm
Volume, P Whl Range, Sync Osc 2).

Named from the code, with no NRPN in the guide's table: 22 Noise (the pot between pan spread and program volume in the
pot table), 28 Fdbk <> Drive (pot 30; the guide's CC 106 "Lowpass Drive"), 61 / 62 the effects' sync times (the effect
display's list), 67 the LFO shape (its LEDs), 107 Osc 3's reverse sawtooth (the saw button steps off -> sawtooth (7 = 1,
107 = 0) -> reverse sawtooth (7 = 1, 107 = 1) -> off, 0x9D0BDA9C; the LEDs 0x6E / 0x6F: one control in the editor that
sends both NRPNs), 108-113 the chord memory (semitones above the chord's lowest, 127 = none: read through the getter by
the note assigner 0x9D0DFC38 when Voices is CHD; set by the panel; no NRPN in the guide, the OS maps 108-113), 114 the
format (always 1 after a load; shown read-only). 33 is the 2-POLE button's byte with 0 = 2-pole (the LED is lit at 0,
0x9D0BAD7C; the default 1 is the 4-pole ladder): a list, not a lit switch.

Against the guide 1.1's NRPN table: its ranges for the pulse widths, resonance and effect parameter 1 (0-127) are not
the OS's (0-255); "Osc 1 Keyboard" (21) is Osc 3's; "Osc 3 Saw Fall" (7) is the saw on / off (107 is the reverse); its
sequence numbers ("137-200 Seq Step 1-64 Vel 3" ...) are not the OS's (below); AT Response is 0-7, not 0-3. The OS's
are used.

The divide follows the OS's step lengths, as on the Prophet-6 and the OB-6: 0x9D0E5CD4 gives 48, 24, 18, 12, 12, 8, 6,
6, 4, 3 clock ticks a step, so value 2 is the dotted eighth and 3 the eighth (the guide's table lists them the other way
round; the factory programs use 3 and 6, the eighth and the sixteenth, most); 4 and 7 are the swing values.

Stored, but not acted on by OS 1.1.2 (shown read-only): 105 Seq On/Off (NRPN 105; the guide's "Sequencer On/Off"). No
display shows it, 0x9D0D0F38 has no action for it and nothing reads it; the sequencer runs on the play state 0x80014B66,
set by PLAY, NRPN 1088 and MIDI start / stop. The editor's Play sequence / Stop sequence send NRPN 1088.

### Bytes kept as read

Named in the data module (KEPT) with what the OS does with them; none is shown on the Trigon-6 or has a panel control
or CC (the extractor checks the tables):

| Parameter | Name | What OS 1.1.2 does with it |
|---|---|---|
| 37 | Unused | no NRPN; never read by the Main OS; forwarded by number to the voice processor at boot (0x9D0D0130, 0-135) and at every program load (0x9D0E3150, 0-103), whose program is not readable (above). Range 0-100, default 90; all 500 factory programs hold 90 |
| 52, 99 | Unused | NRPN 52 / 99 set them and send them on to the voice processor; nothing in the Main OS reads them; forwarded at boot and load. Range 0-1; the factory programs hold 0 |
| 65 | LFO Sync Restart | the poly chain LFO restart (the Prophet-6's parameter 60, NRPN 99 there): NRPN 65 runs its action (0x9D0D0F38: send the voice processor 0x041C0000, clear the byte, so a restart leaves 0); a Trigon-6 whose MIDI Out is Poly Chain sends NRPN 65 = 1 to the next one when LFO Sync changes (0x9D0D04E4), which restarts that unit's LFO (run: check_trigon6.mjs; on the OB-6 the same path sends NRPN 16383 and does nothing). Range 0-17, default 11; the factory programs hold 11 |
| 115 | Unused | NRPN 115 sets it; never read by the Main OS; the voice processor gets only its default at boot (0-135), not at a load (0-103): unused. Range 0-127; the factory programs hold 0-12 here (a tag of their own) |
| 136 | None | range 0-127, default 100 (the factory programs hold 100): the "no parameter" entry the NRPN (37 and 136), CC and pot tables point to; the panel ignores it, the boot sends 0-135 only |
| 905-1023 | (not parameters) | stored and sent with a program, never read (the range table, the clamp and the NRPN table stop at 904; the flash load reads 905 bytes); the receiver drops 1022-1023 (above). Kept as they come |

Global 18 (NRPN 1045) is "Poly Chain Slave", Off / On, shown read-only: not displayed, set by another Trigon-6 whose
MIDI Out turns to Poly Chain (1 on, 0 off; 0x9D0D0548 as the OB-6's: the receiving unit's Poly Chain MIDI Out turns to
Both).

## Globals

The reply's 24 (0-23) are edited, each by its NRPN (0x9D0DF23C: 1024 Master Tune, 1025 Transpose, 1026-1033 the MIDI
settings, 1035 Local, 1036 Arp Beat Sync, 1037 Pot Mode, 1039 Seq Jack, 1040 Sustain, 1041 / 1042 the response curves,
1043 Stereo/Mono, 1044 Alt Tuning, 1045 Poly Chain Slave, 1046-1049 the MPE settings). Texts from the global display
(0x9D0CE05C) run in unicorn; MIDI Channel's last value is MPE (OS 1.1.1: the six voices on channels 2-7); the MPE page's
bend ranges show 1-96 (value + 1). On the desktop module (the flag 0x8000008A) the response curves show "---". The
OS's other globals have no NRPN and are not in the reply: 24-27 (0-1, not displayed), 28 Pgm Dump (PRO, TEN, BAN, USR,
ALL: the dump command, the editor's complete dump does its job), 29-34 calibration values.

## The sequence

The Prophet-6's / OB-6's layout nine parameters further on: parameters 137-904, note lane k (0-5) at 137 + 128k +
step, its velocities at 201 + 128k + step (NRPN = parameter). The Trigon-6's sequencer reads it through its own
accessors (0x9D0DB98C note, 0x9D0DB9B4 tie, 0x9D0DB9DC velocity, 0x9D0DBA04 step in use) with the Prophet-6's rules:
lane 1's note bit 7 is a tie, lane 1's velocity bit 7 marks a step in use, a rest is lane 1's velocity 0 in a step in
use, 63 steps play as 64, Unison plays lane 1 only, notes move by the transposing key within 0-120. The editor has its
own copy of the Prophet-6's model at the new place (`readSequence`, `playback`, the step parameters) and
check_trigon6.mjs holds it to the Trigon-6's own sequencer.

## Alternative tunings

Global 14 (Alt Tuning) picks Normal or one of 16 tunings the Trigon-6 keeps in its flash (tunings 1-8 at 0xFD000, 9-16
at 0xFE000, 0x200 bytes each: the 16-character name, then each key's note and 14-bit fraction). They are loaded as MIDI
Tuning Standard bulk dumps, `F0 7E <device> 08 01 <tt> <name> 128 x [xx yy zz] <checksum> F7` (the collector
0x9D0DF068 and the receiver 0x9D0DECC8: the OB-6's code; the device byte and the checksum are not looked at): the name
goes to 0x80008004, the notes to 0x80007E84, the fractions to 0x80007F04; for tt 1-16 the tuning is written into its
slot (0x9D0CC21C) and selected as Alt Tuning (global 14 = tt), which loads it back (0x9D0CB904) and sends each key to
the voice processor (0x9D0E3F90: (0x512 + 2 key) << 16 | note, (0x513 + 2 key) << 16 | fraction). tt 0 fills the tables
without storing or sending them. Normal is equal temperament (0x9D0E4014, named "Equal Temperment"). The Trigon-6 has
no way to send a tuning back.

The editor's Alt Tunings page is the OB-6's (`oberheim-ob6-tuning.js`): the slot, the name, each key's pitch as a note
and cents, temperament presets, Send to the slot, .syx in and out; Head Library kind `tuning` with the family
`sequential-trigon6-tuning` (the OB-6's tunings convert exactly through the cents).

## Editor

Program page, six tabs: Oscillators (Osc 1-3 with their octaves, wave buttons as lit switches, Osc 3's saw as Off /
Sawtooth / Reverse Sawtooth, fine pitch in cents, pulse widths and volumes, sync, Osc 3's keyboard switch; noise, fdbk
<> drive; glide), Filter & Envelopes (graphs), Modulation (LFO, Poly Mod, aftertouch), Effects & Misc (both effects: the
parameter names follow the type, the LFO shows the note value when synced; distortion, pan spread, vintage, program
volume, wheel range), Unison, Arp & Clock (unison, chord memory, clock, arpeggiator with Hold; the Sequencer card with
Length, Record and Seq On/Off; the format), Sequencer (step grids: Tie and Note 1-6, Velocity 1-6 with Rest; steps after
the length dimmed). Play sequence / Stop sequence (NRPN 1088). Name as a text box (NRPN 116-135). 1000 slots (writes to
banks 0-4), the complete dump (1000 programs and the globals, one Branch Library entry a bank), the 24 globals by NRPN
(Poly Chain Slave read-only), the Alt Tunings page. Translators: program (family `sequential-trigon6`: the three
oscillators by position with their waves, octaves and fine pitch, noise, the ladder filter's slope, envelopes, glide,
unison, the LFO) and tuning.

## Generator (queue row 58)

The Generator page is the generic one (`js/devices/generic/generator.js`, `views/generator.js`), switched on by
`GENERATOR` in dsi-trigon6.js:
- Parts, as the Program page's cards: Oscillators (Osc 1-3), Mixer, Glide, Filter, Filter Envelope, Amp Envelope, LFO,
  Poly Mod, Aftertouch, Effects, Unison & Chord, Arpeggiator & Clock, Misc, Sequencer; the name is its own part.
  Genetics keeps ticked parts from the mother; the Patch Maker takes each from another program.
- Left alone: Hold (104: a latch; held notes would keep playing while children are tried), Record (106: it would start
  step recording), the format and Seq On/Off (read-only), the bytes kept as read.
- Generated as lists (a parent's value; the morpher changes them once, half way): the chord memory (an interval between
  two others means nothing).
- Steps: notes and velocities 0-127, ties, the length.
- Sending: Play sends the edit buffer (03); the morpher sends that once, then each change as its NRPN, or when it is
  shorter than the changes (a morph between two different sequences changes hundreds of steps).
- Not run in the emulator for the generator (the Prophet-6 and OB-6 runs cover the same sequencer and NRPN parser).
- Speed (Node, this PC): a child about 1 ms, a brood of 16 about 10 ms.

## Checks (no unit: the OS in unicorn)

`node tools/sequential/check_trigon6.mjs` runs the Trigon-6's own Main OS 1.1.2 in unicorn
(`tools/sequential/trigon6_emu.py`, with its SPI flash modelled: 25-series read / page program / sector erase / status)
against the editor:

- load: 140 random programs (all 1024 bytes, the pitches' two bytes, 40 of them past the maxima) put in the flash and
  loaded by 0x9D0CB5EC, and the 500 factory programs: as the editor's clampProgram + loadProgram (words 0-904; the rest
  of the edit buffer untouched);
- clamp: 60 programs with values past their maxima through the unpacker and 0x9D0D0440, and the factory programs: as
  clampProgram (words 0-1021; 1022-1023 untouched); the factory programs are all within the OS's ranges;
- sequencer: 160 random sequences (ties and rests anywhere, chords, set bits 7 the OS does not read, lengths 0-64 with
  63 / 64, steps in use after the end, Unison, every divide with swing, keys 0-127) and the 500 factory sequences run by
  the OS's clock tick for two passes: every note started and every release as the editor's playback() reads the steps
  (about 53 000 notes);
- MIDI in, through the OS's own input and panel state machine: all 940 program parameters the editor sends (each step's
  tie, notes and velocities, the length as 64 NRPNs, the pitches as whole values, Osc 3's saw as two NRPNs, Hold,
  Record, every named parameter) and the name change only what the editor changes, to its values, and reach the voice
  processor as (parameter << 16) | value (the cutoff scaled); the 23 globals the editor sends likewise (the MIDI channel
  followed); the MIDI channel after values with another LSB or an MSB of 1, in the editor's order (right) and the usual
  one (stuck on the in-between channel); NRPN 1088 starts and stops the sequencer, 106 starts and stops recording, 104
  sets Hold, 65 restarts the LFO (0x041C0000 to the voice processor, the byte cleared), 136 and 37 change nothing, 1045
  sets Poly Chain Slave (and turns a Poly Chain Out to Both); a poly-chaining Trigon-6 sends NRPN 65 = 1 and 0x041C0000
  to its voice processor when LFO Sync changes;
- SysEx: an edit buffer dump lands as sent (bytes 0-1021), one past the maxima only clamped; a program dump is stored in
  the flash (clamped, the pitches split) and loaded (114 = 1); the edit buffer, globals, program (from the flash: one
  placed there and the one just stored) and identity requests are answered in the editor's framing; 5D changes nothing;
- tunings: two tunings from the editor (slots 3 and 12) are stored in the flash as sent, selected as Alt Tuning and
  sent to the voice processor key by key (256 words each), the RAM tables hold them; a tuning request and 5C change
  nothing.

It ends "all as the OS". `node --test tests/dsi-trigon6.test.js` covers the data against the OS's tables (ranges,
defaults, NRPNs, globals, the Basic Program), the pitches, Osc 3's saw, the messages, the clamp and load, the sequence
model, the globals (LSB first), the tunings, the translators and the demo unit. The Program (every tab), Alt Tunings
and Global pages were checked in a scratch Chrome in demo mode.

## Open

- A hardware check.
- Parameters 37, 52 and 99: the voice processor gets them (above); its program is not readable, so what they do, if
  anything, is not known (the factory programs hold their defaults).
