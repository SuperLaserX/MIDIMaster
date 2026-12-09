# Dave Smith Instruments Evolver

Monophonic analog / digital desktop synth (2002; the Mono Evolver Keyboard uses the same program format): two analog
oscillators and two digital ones playing Prophet VS waveshapes, stereo analog low-pass filters and VCAs, feedback,
three delay taps, distortion and "hack", four LFOs, three envelopes, a four-track 16-step sequencer. 4 banks of 128
programs, 32 user waveshapes. Editor: `js/devices/defs/dsi-evolver.js` (catalog id `sequential-evolver`), the
Waveshapes page `dsi-evolver-waves.js`, the Poly Evolver's combos and globals `dsi-evolver-poly.js` (see "Poly
Evolver" below). Tag: Firmware Needed (the Evolver's own Main OS). No unit.

## Sources

- The Evolver Operation Manual 3.2a (July 2010; Wayback copy of davesmithinstruments.com) and the Poly Evolver
  Keyboard manual 1.4 (Key Mode's 24 values), `re/sequential/evolver/docs/`.
- The OS package `z:\firmwares\Sequential\Evolver\Evolver_OS+ReadMes.zip`: the DSP OS 3.4 / 3.5 (`F0 01 20 01 77`)
  and two factory sets (512 programs each; the keyboard set with names). The Main (PIC) OS that handles MIDI is
  upgraded by changing the chip and is not published.

## MIDI (`F0 01 20 01` + command)

| Command | Meaning |
|---|---|
| `01 pp lo hi` / `08 ss lo hi` / `09 nn lo hi` | a program parameter (0-127) / sequencer step (0-63) / main parameter (0-14), the value as two nibbles |
| `05 bb pp` / `06` / `0E` / `10 bb pp` / `0B nn` | requests: a program, the edit buffer, the main parameters, a program's name, a waveshape |
| `02 bb pp <220>` / `03 <220>` | a program (stored) / the edit buffer: 192 bytes packed MS bit (128 parameters, 64 steps) |
| `11 bb pp <16>` | a program's name (ASCII) |
| `0A nn <293>` | a waveshape: 128 16-bit words, LS byte first, packed (97-128 can be written) |
| `0F <32 nibbles>` | the 16 main parameters (sent only) |
| `12` / `04` / `13` / `14` | Start / Stop, Reset, Shift on / off (panel buttons; not used by the editor) |

Program change with bank select CC 32; the CCs of the manual's table are not used (every parameter has its SysEx).

## The program (192 bytes)

Byte n is parameter n of the manual's table (0-127), then the steps of tracks 1-4 (128-191: 0-100, Reset, and Off =
a rest on track 1). Value texts from the manual's displays: note names with C3 as middle C, glide 1-100 / F02-F00 /
Off, LFO and delay sync times, destinations 0-68 (+ 69-75 for the sequencer), sources 0-24, triggers 0-13, Key Mode
0-23 (the six priorities, + 6 Mono, + 12 Unison 1, + 18 Unison 2: the factory programs use them). Waveshapes 1-95 are
the Prophet VS ROM waves 32-126 (named from the VS editor's list), 96 the Evolver's own, 97-128 the user waves.

The editor's program is 208 bytes: the 192 plus the slot's name, which travels in its own message (Edit reads both,
Store writes both; the edit buffer has no name).

## Editor

Program page in three tabs (Voice, Modulation, Sequencer; the steps as a step grid), the name box, each change sent as
its parameter or step message; 4 x 128 slots with names; Main parameters page (the current program as a program
list); Waveshapes page (draw, VS shapes and edits, WAV / AIFF import, copy from any of the 128, read and send one at a
time, .syx); the complete dump (programs, names, user waveshapes, main parameters); translator (family
`dsi-evolver`).

## Checked

`tests/dsi-evolver.test.js`: every byte owned once, the messages, names stored with the program, 16-bit waveshapes,
the translator, and every byte of the 1024 factory programs inside the editor's value lists and ranges.

## Open

- The Evolver's (desktop / Mono Evolver Keyboard) Main OS is not published: nothing of its MIDI parsing is traced.
  The Poly Evolver Keyboard's Main OS 2.2 handles the same programs and holds every program and step maximum the
  editor uses (below), but its value texts and receive rules are the Poly's, not proof of the desktop's.
- Main parameter 15 ("not available") is kept as read.
- A hardware check.

## Poly Evolver (queue row 40, 2026-12-09)

The Poly Evolver Rack (2004) and Keyboard (2005) are four Evolver voices as one instrument: the same 192-byte programs
(4 banks of 128 with names, the same messages), plus 384 combos and their own globals. They share the catalog entry and
the definition: the Combo page (with its MIDI channels page) and the Poly Global page are added; the Main page stays
the Evolver's 16 main parameters. Both models use the Evolver's SysEx ID (20); the identity reply tells them apart
(family 20 / 21), but the pages cannot hide by model yet, so each says which model it is for.

### Sources

- The Poly Evolver Keyboard Operation Manual 1.4 (October 2009): the combo parameters (pages 44-47), the MIDI chapter
  (pages 48-66: combo and global messages, the combo and global data tables), `re/sequential/evolver/docs/`.
- sequential.com downloads, unpacked in `re/sequential/evolver/poly-dl/` (never run):
  `Poly_Evolver_Key_OS_2.2_2.2_3.5.zip` (Main 2.2, Voice 2.2, DSP 3.5 as SysEx; the manual with its addendum; the
  addendum `PEK_PE_addendum_1009.pdf`: Pot Mode, program changes in Combo mode), `Poly_Evolver_Rack_OS_M2.1_V2.2_D3.5.zip`
  (the Rack's Main 2.1), `Poly_Evolver_Kbd_Programs+ReadMe.zip` (`PolyKey_Programs_Combos_1.01.syx`: 512 programs, 512
  names, 384 combos), `PolyEvolverRack_Programs+ReadMe.zip` (`Poly_all_v1.0.syx`: the same layout), `PEK_Program_Names.pdf`.
- **The Poly Evolver Keyboard's Main OS 2.2 is readable**: `Poly_Evolver_Key_Main_2.2.syx` is one `F0 01 20 01 68`
  message, 132 blocks of 1024 bytes each packed MS bit alone, a dsPIC30F image of 45 056 24-bit words
  (`tools/sequential/pek_unpack.mjs` -> `re/sequential/evolver/poly-os/pek_main.bin`, `pek_main4.bin` for Ghidra,
  `pek_main.psv`; banner "Main2.2 Voice2.0 DSP: 3.0" / "* Poly Evolver *"). Read in Ghidra 12.1.4 headless (dsPIC30F,
  rom base 0; `re/sequential/evolver/ghscripts/PekDecomp.java` decompiles all 225 functions to `poly-os/pek_decomp.c`,
  `PekDis.java` lists ranges). No emulator here runs dsPIC code, so the checks are static (tables and code read).
- The Rack's Main OS 2.1 (`Poly_Evolver_Rack_Main_2.1.syx`, command 67, 32 blocks) is a PIC18 image: its strings show the
  same combo pages (Mode Off / Poly 4 / Poly 3 / Poly 2 / Mono, MIDI mode, Lo / Hi Velocity, older trigger names) and no
  Pedal / curve / Local Control / Damper globals; its code is not traced.

### From the Keyboard OS 2.2

| Address | What |
|---|---|
| 0xCB4A | the SysEx header: `F0 01 20`, file version 1-4, then 0xD06E; the identity request (7F or the channel) |
| 0xD06E | the receiver: bytes each command waits for (01 / 08 / 09 / 2A: 3; 02: 222; 03: 220; 05 / 10 / 21: 2; 0A: 294; 0B: 1; 11: 18; 22: 94; 37: 92; 4E / 4F: 2; 50: 3; 51: 1); 0E answers at once (0F + 28 values in nibbles); 38 sends `F0 01 20 01 37` with no data (below); 0F is not received |
| 0xD234 | what each does: program parameter (max table 0x8120; 66 BPM raised to 30), step (0-15: 102, 16-63: 101), global (number < 28 -> setting 0x85B8, max 0x8564), combo 22 (bank < 3: into the combo buffer, then stored), 2A (Combo mode only, number < 80, max 0x85D6, into the buffer 0xD54), 37 (Combo mode only); the 21 and 05 replies go to MIDI Out when MIDI SysEx is On and to the Poly Chain out when chained, the 10 reply to MIDI Out |
| PSV 0x88F4 | the screen strings: 450 pointers (0-127 program labels, 176-191 the combo part labels, then every value list) |
| 0x7C7A | the combo part display: Mode (strings 425-429), Program / Bank (value + 1), MIDI mode (418-421), MIDI Ch (0 "All"), Sequencer (430-431), Tempo, Clock Div (231-243), Trigger (246-259), Transpose (-36..36), Fine (-50..50), Volume, Low / High Key (note 192-203 + octave 204-214, C3 = 60), velocities |
| 0x7DBE | the global display by setting (jump table 0x7DD2): Poly Chain Off / 5-20, Clock (411-417: 4-6 all "MidInNoS/S"), Off / On (219-220), Input Gain (402-410), Pedals (444-449), curves 1-4, Damper "+" / "-", PotMode (Relative / Passthru / Jump) |
| 0xDEBE / 0xDD02 | the combo pack / unpack: 11 x 7 bytes + 3 (80 bytes, 92 MIDI bytes, as `packMS`) |
| 0x6ECC / 0x7164 | a combo read from / written to the store (bit-packed by the voice-side storage): a 21 request loads the combo into the buffer at 0xD54 before sending it |
| 0x87A0 | global 16 / 17 (combo number / bank) load that combo |

Identity reply: `F0 7E <channel or 7F> 06 02 01 21 01 00 00 22 <voice> <DSP low nibble> <DSP high nibble> F7`: family
LS 21, family MS 01 (the manual: 00), main 0x22 = 2.2.

### The combo (80 bytes)

Part p (1-4) holds bytes 16 (p - 1) + n, n = 0 Mode (Off, Poly 4, Poly 3, Poly 2, Mono), 1 Program (0-127), 2 Bank
(0-3), 3 MIDI mode (Off, Notes, Cntrls, On All), 4 MIDI Ch (All, 1-16), 5 Sequencer (Disable, Enable), 6 Tempo
(30-250), 7 Clock Div (13 values), 8 Trigger (14), 9 Transpose (0-72 = -36..+36), 10 Fine Freq (0-100 = -50..+50
cents), 11 Volume (0-100), 12 Low Key, 13 High Key (0-127, C3 = 60), 14 Lo Velocity, 15 Hi Velocity (0-127); 64-79 the
name (ASCII; name edits stored at 32 or more). Every value text is the OS's screen text (expanded where the 6-character
field cuts it: "Disabl", the clock divisions as the Tetra's list). The 768 factory combos (keyboard and rack sets) are
all inside these ranges and are rebuilt byte for byte (`tools/sequential/check_pek.mjs`).

Messages (`F0 01 20 01` + command): `2A nn lo hi` a combo parameter (Combo mode only), `21 bb cc` a stored combo's
request (banks 0-2), `22 bb cc <92>` a combo (stored), `37 <92>` the combo edit buffer (Combo mode only), `30` / `31`
Program / Combo mode, `09 nn lo hi` a global (0-27), `0E` -> `0F <56 nibbles>` the globals.

Editor: Combo page (a tab per part: Voices, MIDI, Range, Sequencer; the program as a number + name list of the
program slots of the part's bank), the name box (each change sent as parameters 64-79), Send to the combo edit buffer
(Combo mode first), Combo mode / Program mode buttons, 3 x 128 combo slots (Edit reads with 21, Store writes 22, Play
sends Combo mode then globals 17 and 16), the MIDI channels page (mode, program, MIDI mode, channel, keys, volume per
part), .syx, the Branch Library (combos recognised and listed), the complete dump (the 384 combos as an optional group),
translator (performance with four parts: voices, program, channel, ranges, volume, transpose; family `dsi-evolver`).

### The globals (28 numbers, the dump's order)

0 Program, 1 Bank (0-3), 2 Master Volume (0-100), 3 Transpose (0-72), 4 Tempo (30-250), 5 Clock Div (0-12), 6 Prog
Tempo, 7 Clock (0-6), 9 Poly Chain (0 Off, 1-16 = 5-20 voices), 10 Input Gain (0-8: 0-24 dB), 11 Fine Tune (0-100),
14 MIDI Channel (0 All, 1-16), 16 Combo, 17 Combo Bank (0-2), 18-21 MIDI Program / Pressure / Control / SysEx, 22-23
Pedal 1 / 2 (6 destinations), 24-25 Velocity / Pressure Curve (1-4), 26 Local Control, 27 Damper Polarity (+ / -).
8, 12, 13 and 15 map to no setting in the OS (sent as 0, ignored on receive): no parameter. LCD Contrast (1-100) and
PotMode (the addendum's Relative / Passthru / Jump) are settings with no global number: set on the unit only.

### Found in the OS, not in the manual

- The combo edit buffer dump (37) is 92 packed bytes (the manual copies the program's "220 bytes"); the globals reply
  carries 28 values in 56 nibbles (the manual: "34 nibbles for 17"); a global number takes 5 bits (0-27, the manual
  draws `0000 vvvv`); the program bank of a part is 0-3 (the manual's text "1...3"); part Mode 4 shows "Mono" (the
  data table "Unison"); the data table's Clock Divide list skips 2 and its part 4 Low Velocity reads 64 (62).
- **OS 2.2 bugs**: the combo edit buffer request (38) answers `F0 01 20 01 37` and stops (no data, no F7: the send
  routine 0xDEBE is called with neither output flag), so the editor reads combos from their slots only; a received
  global 10 (Input Gain) passes the range check and is then raised to 30 (a clamp at 0xD446 meant for another number),
  so the editor shows Input Gain but does not send it. Reading a combo slot loads that combo into the combo edit buffer
  (the OS sends from there): the slot note says so.

### What comes from the manual only

The meaning of Mode's voice assignment, MIDI mode, the triggers, the clock divisions and the globals (the OS shows
the texts, not the behaviour); Master Volume's label (no screen of its own); the Rack (its OS is not traced: the combo
and the globals 0-21 are taken to be the same, 22-27 are the Keyboard's).

### Open (Poly Evolver)

- A hardware check (no unit): combo read / write / parameters, the globals, the identity reply; whether a Rack answers
  the same way.
- The Rack's Main OS 2.1 (PIC18) traced in code (Ghidra has PIC-18).
- Hiding the Poly pages for a mono Evolver needs a generic feature (the identity reply in the page context).
