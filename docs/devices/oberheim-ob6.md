# Oberheim OB-6

Six-voice analog polysynth (2016; keyboard and desktop module), designed with Tom Oberheim and built by Sequential on
the Prophet-6 platform: two VCOs and a sub-octave per voice, noise, the SEM-style 2-pole state-variable filter (a mode
knob from low-pass through notch to high-pass, a band-pass switch, keyboard tracking), filter and loudness envelopes,
an LFO, X-Mod, aftertouch, two digital effects (A: 10 types, B: 14 with the reverbs), analog distortion, unison with
chord memory, an arpeggiator and a 64-step sequencer of up to six notes a step. 1000 programs: banks 0-4 user, 5-9
factory; 16 alternative tunings. Editor: `js/devices/defs/oberheim-ob6.js` (catalog id `oberheim-ob-6`) with the
generated `oberheim-ob6-data.js` and the tunings in `oberheim-ob6-tuning.js`. No unit: everything below was checked
by running the OB-6's own OS in an emulator, not on hardware.

## Sources

- The OS update `z:\firmwares\Oberheim\OB-6\OB-6_OS-1.8.0.zip` (oberheim.com): `OB6_Main_1.8.0.syx` (`F0 01 2E 7B`,
  1 199 111 bytes: 1024-byte blocks packed one by one, as the other DSI OSes; `tools/sequential/check_dsi_tables.mjs`
  unpackOs). Unpacked into `re/sequential/ob6/fw/OB6_Main_1.8.0.bin`: a readable PIC32MZ image at 0x9D000000 with its
  16-byte header; crt0 0x9D001018 (gp 0x80007FF0, data init 0x9D0C4010; the DSP instructions `lwx` / `lbux` need
  Status.MX).
- What the image holds: two FPGA images for two hardware revisions, an Efinix Trion T8 bitstream at 0x9D001480-
  0x9D065FE4 (its text header, in byte-swapped words: "Project: ...\P6_FPGA2, Family: Trion, Device: T8Q144",
  generated 2022; sent a byte at a time through a parallel port by 0x9D0C0D18) and a Xilinx Spartan-6 bitstream at
  0x9D065FE4-0x9D082474 (sync word AA 99 55 66; zero runs packed; clocked out bit by bit by 0x9D0C0ED8); the voice
  processor's program 0x9D082474-0x9D09BB30 (sent over SPI1 a bit-reversed word at a time by 0x9D0C3A58, 0xDEADBEEF
  words skipped), high entropy from 0x9D088000 (7.9 bits a byte: compressed or encrypted, not readable here); and the
  Main OS, MIPS32 code at 0x9D09BB30-0x9D0C54F0 with its tables.
- The OS is the Prophet-6's (docs/devices/dsi-prophet6.md) at other addresses: aligning the two decompiled OSes pairs
  393 of the Prophet-6 1.7.5's 474 functions with the OB-6's, 360 of them nearly or exactly alike
  (`re/sequential/ob6/fmap.txt`: Prophet-6 address, OB-6 address, similarity of the decompiled C), the sequencer, the
  clamp, the MIDI input and the SysEx receiver among them. What differs: the parameter set (below), the program load
  (no format upgrades), the IDs and the version.
- Ghidra: `re/sequential/ob6/ghidra` (project `ob6`), listing `re/sequential/ob6/ob6.lst`; the post-script
  `re/sequential/ob6/ghscripts/DecompAll.java` (from the Pro 2's) makes the 46 functions reached only through jump
  tables and pointers (the panel / event handler 0x9D09E81C among them) and decompiles everything into
  `re/sequential/ob6/ob6_decomp.c` (475 functions), with the listing after it `ob6_a.lst`: `analyzeHeadless
  re/sequential/ob6/ghidra ob6 -process OB6_Main_1.8.0.bin -noanalysis -readOnly -scriptPath re/sequential/ob6/ghscripts
  -postScript DecompAll.java <out.c> -postScript TyListing.java <out.lst>`.
- The OB-6 Operation Manual 1.2 (2021: the panel, the global and sequencer chapters, Appendix C's NRPN table), the OS
  1.6.6 addendum (MPE, Vintage, aftertouch curves), the factory presets list: oberheim.com, in
  `re/sequential/ob6/docs` (read with `pdftotext -layout`).
- The factory programs `OB6_Programs_v1.01.syx` (500 programs, banks 0-4) and the alternative tunings
  `OB-6Tunings1-16.syx` (16 MIDI Tuning Standard bulk dumps): oberheim.com, in `re/sequential/ob6/sounds`, used as
  checks.

## MIDI

`F0 01 2E cmd ... F7`: 05 bank program (request), 06 (edit buffer request), 0E (globals request); 02 bank program
<1171> a program, 03 <1171> the edit buffer, 0F the globals (25 bytes, one per global; the manual's "50 nibbles" is
the Prophet-6 manual's text; the editor reads both). A program is the 1024 bytes of the edit buffer's words
(0x80000280; the packer 0x9D0BF65C sends each word's low byte): parameters 0-895, then 128 words the OS loads, stores
and sends but never reads (the factory programs hold leftovers there). Identity reply `F0 7E ch 06 02 01 2E 01 00 00
01 08 00 F7` (0x9D0BB3EC: family 2E 01, the version as three bytes; the manual's "2D" is the Prophet-6's); the
request is answered whatever its device byte.

Found in the receiver (all run in unicorn):

- The unpacker (0x9D0BF808) writes the 146 full groups of seven: dump bytes 1022-1023 keep what the edit buffer held
  (never read).
- A program dump (02) is clamped, written to its slot in the flash (0x9D0AA7E8: read the 4 KB sector, patch, erase,
  program) and loaded from there (0x9D0A9FC4); an edit buffer dump (03) is only clamped.
- `F0 01 2E 4E bank program F7` (not in the manual) writes the edit buffer into that slot and selects it, with the
  name the panel's WRITE keeps (0x9D09E81C: without a WRITE pressed on the unit the stored name is empty). The editor
  stores with the program dump (02).
- 5C (128 bytes) and 5D are collected and ignored; 7B is the OS update.
- `F0 7E xx 08 01 ...` (MIDI Tuning Standard bulk dump): see Alternative tunings; `08 00` (a tuning dump request) is
  read and ignored.

The MIDI input (0x9D0A6DF0: running status, the channel filter by global 2, the SysEx collector when global 8 is
MIDI) passes CCs to 0x9D0A6944: CC 99 / 98 set the NRPN number (up to 1090, else none), CC 6 and CC 38 each post the
value at once (CC 6 with the LSB last received, CC 38 with the MSB last received), CC 96 / 97 step it, RPN 127 / 127
clears it; nothing is posted unless Param Rcv is NRPN. The panel state machine 0x9D09E81C takes the posted NRPN:
below 1024 a program parameter by the table 0x9D0BCFD4 (104 = none, ignored), set by 0x9D0B06F0 (over the maximum ->
the maximum, BPM under 30 -> 30) and sent to the voice processor as (parameter << 16) | value; 1024-1057 a global by
0x9D0BCF7C (over the maximum: ignored); 1088 Seq Play / Stop (with the Seq Jack on Normal: 0 stops, else starts); 1089
the sequence's transposing key.

Because CC 6 posts at once, a global sent the usual way (CC 6, then CC 38) is first set to the LSB of the NRPN before:
for MIDI Channel the OB-6 then listens on that channel and misses the CC 38 with the right value (check_ob6.mjs runs
it: the channel ends at 3, not 12), for Param Rcv it can turn NRPN reception off. The editor sends globals with CC 38
before CC 6, which posts the right value at once (globals are under 128; a value over the maximum, from an MSB of 1
left by a program parameter, is ignored and CC 6 then sets it). The Prophet-6 OS behaves the same.

| Address | What |
|---|---|
| 0x9D0B5070 | {max, default} for the 896 parameters |
| 0x9D0B4FE4 | {max, default} for the globals |
| 0x9D0BCFD4 / 0x9D0BD7D8 / 0x9D0C5024 | NRPN, CC and knob -> parameter (104 = none); 0x9D0BCF7C NRPN 1024+ -> global |
| 0x9D0AF500 | the Basic Program: every default into the edit buffer |
| 0x9D0AF5F4 | at boot: the defaults, parameters 0-103 to the voice processor, the CC / NRPN maps |
| 0x9D0BB90C / 0x9D0BB3EC | the SysEx collector (manufacturer 01 2E, universal 7E / 7F) and receiver |
| 0x9D0BF808 | the dump unpacker; 0x9D0B0274 then clamps (over the maximum -> the default, BPM under 30 -> 120) |
| 0x9D0A9EA8 | the program load from the flash: 1024 bytes into the edit buffer, Hold (94) off, 105 = 0 |
| 0x9D0C2A90 | at each program load: parameters 0-92 to the voice processor |
| 0x9D0AF88C | the parameter getter most of the OS reads through (the sequencer's steps among it) |
| 0x9D09C5A4 | the main LED display: oscillator notes, portamento and key modes, unison voices, the synced LFO |
| 0x9D09BC7C | the effect display: types, sync times, the ring mod's tracking On / Off |
| 0x9D09D204 ... 0x9D09D624 | the panel LEDs: filter, envelopes, aftertouch, oscillators, X-Mod, LFO |
| 0x9D0B1E48 | the global display |
| 0x9D0B04C8 | what a parameter change does (whl range, volume, distortion, 60, LFO Sync, unison, BPM, arpeggiator, clock value, Hold, Record) |
| 0x9D0AF924 | the global set (with what each global does) |
| 0x9D0B7E74 ... 0x9D0B8B48 | the step sequencer: start, length, step, next step, clock and gate, the recorder's setters |

## What the OS does to a received program

Over its maximum a value becomes its default, a BPM under 30 becomes 120 (0x9D0B0274, parameters 0-895). A program
dump is then stored and loaded, and the load turns Hold off and sets 105 to 0 (0x9D0A9EA8: the OB-6 has no format
upgrades; 105 has the maximum 0). An edit buffer dump keeps Hold. The editor reads program messages and edit buffer
messages the same way, and sends 105 as 0.

## Parameters

`node tools/sequential/ob6_extract.mjs` rebuilds the data: ranges and defaults from the OS, NRPNs from its table (each
manual NRPN checked against it; BPM has two, 164 and the manual's 167), the LED texts from its lists (named from the
manual: "Fixed Rate (FR)", "Hall Reverb (HAL)"), every global value text from the OS's global display run in unicorn.
Where the panel shows a value by LEDs and the OS has no text, the names are the manual's: Track (Off / Half / Full:
0x9D09D204 lights one of two LEDs), the LFO shape (Sine ... Random, one of five LEDs), the LFO pulse width (Off / PW 1
/ PW 2 / PW 1 + 2: 0x9D09D624 lights one, the other or both), the arpeggiator's mode and octaves, the clock value.
Labels are the panel's (VCO 1, Filtr Freq, Norm - BP, Whl Range, Prgm Vol).

Against the manual 1.2's NRPN table: its ranges for the effect types (FX 1 0-5, FX 2 0-9), filter mode (0-127), filter
frequency (0-164), LFO frequency (0-254) and the step notes (12-108) are not the OS's (0-9, 0-13, 0-255, 0-255, 0-255
and 0-255 with bit 7 used: below); the OS's are used. Named beyond the manual's table: 56 / 57 the effects' sync times
(NRPN 124 / 132, the effect display's list), 94 Hold (NRPN 165: the HOLD button, 0x9D09E544; the load turns it off),
95 Record (NRPN 172: the RECORD button; the action 0x9D0B04C8 starts / stops step recording with it through
0x9D09DA04, while the button itself sends NRPN 172 without writing the byte), 97-102 the chord memory (semitones above
the chord's lowest, 127 = none: the 44 factory programs with unison CHD hold their chords there; read through the
getter by the note assigner 0x9D0BE348; no NRPN), 105 the format (always 0). The manual's "16383 Seq Rec On/Off" is not a
parameter: see 60 below.

The clock value follows the OS's step lengths, as on the Prophet-6: 0x9D0C53F8 gives 48, 24, 18, 12, 12, 8, 6, 6, 4,
3 clock ticks a step, so value 2 is the dotted eighth and 3 the eighth (the manual's table lists them the other way
round); 4 and 7 are the swing values.

Stored, but not acted on by OS 1.8.0 (shown read-only): 93 Seq On/Off (NRPN 168; the name is the Prophet-6 manual's,
the OB-6 manual does not list 168). No display shows it, 0x9D0B04C8 has no action for it and nothing reads it; the
sequencer runs on the play state 0x80017FE2, set by PLAY, NRPN 1088 and MIDI start / stop. The editor's Play sequence
/ Stop sequence send NRPN 1088.

### Bytes kept as read

Named in the data module (KEPT) with what the OS does with them; none is shown on the OB-6 or has a panel control,
NRPN or CC (the extractor checks the tables):

| Parameter | Name | What OS 1.8.0 does with it |
|---|---|---|
| 24, 25, 30, 32, 33, 34, 47 | Unused | never read by the Main OS; forwarded by number to the voice processor at boot (0x9D0AF5F4, 0-103) and at every program load (0x9D0C2A90, 0-92), whose program is not readable (above). 24 / 25 / 30 are the Prophet-6's high-pass Keyboard, Velocity and Env Amount, here with the maximum 1; 68 factory programs hold 1 in 25 |
| 60 | LFO Sync Restart | the Prophet-6's poly chain LFO restart (its NRPN 99, parameter 60 there too): the OB-6 maps no NRPN, CC or knob to it, so its action (0x9D0B04C8: send the voice processor 0x041C0000, clear the byte) never runs. A poly-chaining OB-6 still passes its restart on when LFO Sync changes (0x9D0AF8A4), but as the NRPN of parameter 60 in its reverse map, which is the "none" entry 16383: it sends NRPN 16383 = 1, which an OB-6 ignores (NRPNs over 1090), so the chained unit's LFO is not restarted (run: check_ob6.mjs). This is the manual's "16383 Seq Rec On/Off". Forwarded to the voice processor at boot and load; range 0-17, default 11 |
| 96, 103 | Unused | never read; the voice processor gets only their defaults at boot (0-103), not at a load (0-92): unused. 96 is the Prophet-6's Seq Play Mode (NRPN 171 there, none here) |
| 104 | None | maximum 0: the "no parameter" entry the NRPN, CC and knob tables point to |
| 106, 127 | Unused | never read, never forwarded: unused. The factory programs hold old values (106: 0-23, 127: 26-100) |
| 896-1023 | (not parameters) | loaded, stored and sent with a program, never read (the range table, the clamp and every NRPN stop at 895); the receiver drops 1022-1023 (above). Kept as they come |

Global 18 (NRPN 1045) is "Poly Chain Slave", Off / On, shown read-only: not displayed, set by another OB-6 whose MIDI
Out turns to Poly Chain (1 on, 0 off; 0x9D0AF924 as the Prophet-6's: the receiving unit's Poly Chain MIDI Out turns
to Both).

## The sequence

The Prophet-6's (docs/devices/dsi-prophet6.md "The sequence"): parameters 128-895, note lane k (0-5) at 128 + 128k +
step, its velocities at 192 + 128k + step (NRPN = parameter + 128); the OB-6's sequencer is the same code (the start,
length, step and next-step functions, the transposer and the recorder's setters are the Prophet-6's instruction for
instruction; the clock tick differs only in addressing). Lane 1's note bit 7 is a tie, lane 1's velocity bit 7 marks a step in use, a rest is lane 1's
velocity 0 in a step in use, 63 steps play as 64, Unison plays lane 1 only, notes move by the transposing key within
0-120. The editor imports the Prophet-6's model (`readSequence`, `playback`, the step parameters as copies) and
check_ob6.mjs holds it to the OB-6's own sequencer.

## Alternative tunings

Global 14 (Alt Tuning) picks Normal or one of 16 tunings the OB-6 keeps in its flash (tunings 1-8 at 0xFD000, 9-16 at
0xFE000, 0x200 bytes each: the 16-character name, then each key's note and 14-bit fraction). They are loaded as MIDI
Tuning Standard bulk dumps, `F0 7E <device> 08 01 <tt> <name> 128 x [xx yy zz] <checksum> F7` (the universal collector
0x9D0BB90C and the receiver 0x9D0BB3EC; the device byte and the checksum are not looked at): the name goes to
0x8000ACA8, the notes to 0x8000AB28, the fractions to 0x8000ABA8; for tt 1-16 the tuning is written into its slot
(0x9D0AACB0) and selected as Alt Tuning (global 14 = tt), which loads it back (0x9D0AA290) and sends each key to the
voice processor (0x9D0C37B4: (0x512 + 2 key) << 16 | note, (0x513 + 2 key) << 16 | fraction). tt 0 fills the tables
without storing or sending them (no effect). Normal is equal temperament (0x9D0C383C, named "Equal Temperment"). The
OB-6 has no way to send a tuning back. The factory tunings file holds `7F 7F 7F` for some keys (the MTS "no change"):
the Main OS stores and forwards it as note 127 + 16383, what the voice processor makes of it is in its program.

The editor's Alt Tunings page: the slot (1-16), the name, each key's pitch as a note and cents ("C4 +13.69": 1/16384
of a semitone), presets (equal, just, Pythagorean, meantone, Werckmeister III as cents per pitch class), Send to the
slot, .syx in and out; Head Library kind `tuning` (each key's pitch in cents, as the Prophet-T8's temperament and the
Yamaha micro tunings).

## Editor

Program page, six tabs: Oscillators (VCO 1 / 2, mixer, portamento), Filter & Envelopes (graphs), Modulation (LFO,
X-Mod, aftertouch), Effects & Output (both effects: the parameter names follow the type, the LFO shows the note value
when synced; distortion, pan spread, program volume), Unison, Arp & Clock (detune, chord memory, whl range, clock,
arpeggiator with Hold; the Sequencer card with Length, Record and Seq On/Off), Sequencer (step grids: Tie and Note
1-6, Velocity 1-6 with Rest; steps after the length dimmed). The panel's lit buttons are switches. Play sequence /
Stop sequence (NRPN 1088). Name as a text box (NRPN 236-255). 1000 slots (writes to banks 0-4), the complete dump, the
25 globals by NRPN (Poly Chain Slave read-only), the Alt Tunings page. Translators: program (family `oberheim-ob6`:
the shapes, the filter's mode as low-pass / notch / high-pass / band-pass) and tuning.

## Generator (queue row 58)

The Generator page is the generic one (`js/devices/generic/generator.js`, `views/generator.js`), switched on by
`GENERATOR` in oberheim-ob6.js:
- Parts, as the Program page's cards: Oscillators (VCO 1, VCO 2), Mixer, Portamento, Filter, Filter Envelope, Loudness
  Envelope, LFO, X-Mod, Aftertouch, Effects, Unison & Chord, Arpeggiator & Clock, Output & Wheels, Sequencer; the name
  is its own part. Genetics keeps ticked parts from the mother; the Patch Maker takes each from another program.
- Left alone: Hold (94: the OB-6 turns it off when it loads a program), Record (95: it would start step recording), the
  format and Seq On/Off (read-only), the bytes kept as read.
- Generated as lists (a parent's value; the morpher changes them once, half way): the chord memory (no NRPN).
- Steps: notes and velocities 0-127, ties, the length.
- Sending: Play sends the edit buffer (03); the morpher sends that once, then each change as its NRPN, and the whole
  program when the chord memory changes (no NRPN), or when it is shorter than the changes (a morph between two different
  sequences changes hundreds of steps).
- Checked against the OS in the emulator (its MIDI input, row 58): 15 generated programs sent the page's way are what
  its edit buffer holds.
- Speed (Node, this PC): a child about 1 ms, a brood of 16 about 10 ms.

## Checks (no unit: the OS in unicorn)

`node tools/sequential/check_ob6.mjs` runs the OB-6's own Main OS 1.8.0 in unicorn (`tools/sequential/ob6_emu.py`,
with its SPI flash modelled: 25-series read / page program / sector erase / status) against the editor:

- load: 100 random programs (all 1024 bytes) put in the flash and loaded by 0x9D0A9EA8, and the 500 factory
  programs: as the editor's loadProgram;
- clamp: 60 programs with values past their maxima through 0x9D0B0274, and the factory programs: as clampProgram;
- sequencer: 160 random sequences (ties and rests anywhere, chords, set bits 7 the OS does not read, lengths 0-64 with
  63 / 64, steps in use after the end, Unison, every clock value with swing, keys 0-127) and the 500 factory sequences
  run by the OS's clock tick for two passes: every note started and every release as the editor's playback() reads
  the steps (about 49 000 notes);
- MIDI in, through the OS's own input and panel state machine: all 921 program parameters the editor sends (each step's
  tie, notes and velocities, the length as 64 NRPNs, Hold, Record, every named parameter) and the name change only
  what the editor changes, to its values, and reach the voice processor as (parameter << 16) | value; the 24 globals
  the editor sends likewise (the MIDI channel followed); the MIDI channel after values with another LSB or an MSB of
  1, in the editor's order (right) and the usual one (stuck on the in-between channel); NRPN 1088 starts and stops the
  sequencer, 172 starts and stops recording, 165 sets Hold, 16383 changes nothing, 1045 sets Poly Chain Slave (and
  turns a Poly Chain Out to Both); a poly-chaining OB-6 sends NRPN 16383 = 1 and 0x041C0000 to its voice processor
  when LFO Sync changes;
- SysEx: an edit buffer dump lands as sent (bytes 0-1021), one past the maxima only clamped; a program dump is stored in
  the flash (clamped) and loaded (Hold off); the edit buffer, globals, program (from the flash: one placed there and
  the one just stored) and identity requests are answered in the editor's framing; 5D changes nothing;
- tunings: two tunings from the editor (slots 3 and 12) are stored in the flash as sent, selected as Alt Tuning and
  sent to the voice processor key by key (256 words each), the RAM tables hold them; a tuning request and 5C change
  nothing.

It ends "all as the OS". `node --test tests/oberheim-ob6.test.js` covers the data against the OS's tables, the
messages, the clamp and load, the sequence model, the globals (LSB first), the tunings, the translators and the demo
unit. The Program (every tab), Alt Tunings (a preset applied) and Global pages were checked in a scratch Chrome in demo
mode.

## Open

- A hardware check.
- Parameters 24, 25, 30, 32-34, 47 and 60: the voice processor gets them (above); its program is not readable, so what
  they do, if anything, is not known.
