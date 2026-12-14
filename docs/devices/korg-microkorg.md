# Korg microKorg

Virtual analog synthesizer and vocoder (2002), 37 mini keys, a 3-digit LED display, two EDIT SELECT knobs, five
edit knobs, 128 programs in 8 genre banks (A / b sides). Inside it is an MS2000: the same H8S board, the same
SysEx (Korg 42h, the MS2000 series model byte 58h) and the same 254-byte program. Not the XL / XL+ or microKORG 2
(other instruments). The microKORG S has the same program under its own SysEx header: `docs/devices/korg-microkorg-s.md`.

Editor: `js/devices/defs/korg-microkorg.js` (reuses `korg-ms2000.js`: packing, messages, lists; the translator
`korg-ms2000-translate.js` with model options); tests `tests/korg-microkorg.test.js`. No microKorg is connected:
everything is validated in an emulator of its OS 1.03 (below), not on hardware: the editor's own messages run
through its receiver, and every value text is read from its display code.
Work state and stage plan: `docs/devices/korg-microkorg-handoff.md`.

## Sources

- Korg's microKORG MIDI Implementation rev 1.4 (2002-06-27), `re/microkorg/docs/microKORG_MIDIimp.TXT`, and the
  Owner's Manual (`microKORG_OM_E2.pdf`, text in `microKORG_OM_E2.txt`: parameter list, voice name list, SHIFT
  functions), both from Korg USA's download library.
- OS 1.03: `z:/firmwares/korg/microKorg/Korg_microKorg_v1.03.zip` -> `re/microkorg/fw/Korg_microKorg_v1.03_29LV800B.bin`
  (1 MB, the whole flash read as little-endian words); `re/microkorg/fw/flash.bin` is it with each word's bytes
  swapped (`node tools/korg/microkorg_machine.mjs swap IN OUT`); strings `re/microkorg/fw/strings.txt`.
- Korg USA's microKORG sound bank (`re/microkorg/bank/`: an all data dump with 128 named programs, .prg files).

## CPU, board and images

- The MS2000 board: Hitachi H8S (H8S/2357 family), vector table at 0 (reset 000810h, the same vectors as the MS2000
  OS 1.05: SCI1 MIDI 84-86, TPU2 / TPU4, DMAC, SCI0 for the DSP). 1847 of the 4096 64-byte blocks of the OS
  area are byte-equal to code of the MS2000 OS 1.05.
- Flash layout as the MS2000's: OS 000000-03FFFF, 040000 "KORG 01 00 58 01" (DSP data), **0A0000 "KORG 01 00 58 02"
  the user memory** (global 0A0010, programs 0A0400), **0B0000 the preload (factory) programs**, 0D0000-0E0000 the
  demo songs (program names such as "Grooven Dug").
- RAM: synth edit buffer 4027B8 (compare 4028B6), vocoder edit buffer 4029B4 (compare 402AB2; the OS keeps both
  kinds and the VOICE knob 1 turns between them), global 402BB0 (global MIDI channel 402BB9).
- Panel (found running the OS, pressing every contact and reading the edit state, display, LEDs and edit buffer):
  P1DR bits 0-2 pick a row. With PBDR bit 0 set the OS reads the panel on PORT5 and PORT4 (0 = pressed): PORT5
  row 4 / PORT4 row 4 bits 0-2 the EDIT SELECT 1 positions VOICE ... LFO 2 (edit pages 0-10), PORT5 row 3 / PORT4
  row 3 bits 0-2 EDIT SELECT 2 PATCH 1 ... MIDI (pages 11-21; FFF135 / FFF136, page FFF122, edit mode FFF134 = 1,
  ARPEG. B 2); row 5 the BANK SELECT dial 1-8; row 6 SHIFT, BANK SIDE, TIMBRE SELECT, WRITE, OCTAVE UP / DOWN,
  ARPEGGIATOR ON/OFF; row 7 the PROGRAM NUMBER keys 1-8. With PBDR bit 0 clear it reads the keyboard (P1DR rows
  0-4 the first contacts of 40 keys, rows 8-12 the second ones, the time between them the velocity). The dials
  always have one position closed: with none the OS keeps the last one; Performance Edit comes back with the lit
  PROGRAM NUMBER key (Owner's Manual p.8). A/D (8 channels, two scan groups): 0 / 1 the wheels, 2 the battery, 3-7
  knobs 1-5 (Performance Edit: knob 1 Cutoff, 2 Resonance, 3 EG Attack (both EGs), 4 EG Release (both), 5 Tempo).
  A low battery reading makes the OS show "bAt" (FFF134 = 4) and ignore SysEx.
- Display: 3 seven-segment digits (406808 + 4, 3, 2: first, second, third; segments a-g in bits 7-1, the point in
  bit 0). The OS draws a character through 6932 (ASCII) or 6834 (hex digits): the font index is read at 6860
  (font at 001815 + index: 0 "-", 1-10 the digits, 11-36 A-Z, 37-62 a-z, then _ / # (space) % $ &) and the digit
  written at 6876; the emulator records those characters (`text()`), so S and 5, t and K read apart. The program
  number shows as "A.11"; at power-on the display scrolls a start-up message first.
- Display texts: 3 characters with points, 4 bytes each at 2EC1F-2EF9B (the last byte: 04h a point after the first
  character, 02h after the second). Which text each value shows is read from the display (below).

## Panel pages and display texts (found running the OS 1.03)

`tools/korg/microkorg_panel.mjs` drives the emulated panel. `map` turns each knob of each page over its whole range
in a Single, a Layer (timbre 2, TIMBRE SELECT), a vocoder program and with the tempo syncs on / OSC 1 dig / Assign
Mono or Unison, and records the bytes it moves and the display at each step (`re/microkorg/work/panel_map*.json`).
`texts` reads every value of every parameter a knob moves: the knob is turned to its far end on another page, the
program (or global) with the value is put into the OS buffer, the dial turned to the page and the knob touched;
the OS then shows the stored value (blinking: the knobs catch the value, Owner's Manual p.12) without changing it.
Each value is read twice (rising and falling order) and again with longer waits until two reads agree; the global
switches set their value at once, so their texts come from the sweep (`re/microkorg/work/panel_texts.json`: 258
parameters, 19 493 values). `tests/korg-microkorg.test.js` compares every one with the editor's text.

| Page | Synth knobs 1-5 | Vocoder knobs 1-5 |
|---|---|---|
| VOICE | Synth/Vocoder (Syt / Vcd), Single/Layer (SGL / LAy), Assign, Trigger (Mono, Unison), Unison Detune (Unison) | the same without Single/Layer |
| PITCH | Transpose, Tune, Portamento, Bend Range, Vibrato Int | the same |
| OSC 1 | Wave, Control 1, Control 2 (DWGS 1-64 with Wave dig) | the same |
| OSC 2 / AUDIO IN 1 | Wave, OSC Mod, Semitone, Tune | Gate Sense, Threshold, HPF Level, HPF Gate (EnA / DiS) |
| MIXER | OSC 1 Level, OSC 2 Level, Noise Level | OSC 1 Level, Inst Level, Noise Level |
| FILTER | Type, Cutoff, Resonance, EG Int, Key Track | Formant Shift, Cutoff, Resonance, E.F.Sense (Hld at 127) |
| FILTER EG / FC MOD | Attack, Decay, Sustain, Release, EG Reset | Source, Intensity |
| AMP | Level, Panpot, Distortion, KBD Track | Level, Direct Level, Distortion, KBD Track |
| AMP EG | Attack, Decay, Sustain, Release, EG Reset | the same |
| LFO 1 / LFO 2 | Wave, Key Sync, Tempo Sync, Frequency (Sync Note with Tempo Sync on) | the same |
| PATCH 1-4 / CH LEVEL A, B, CH PAN A, B | Source, Dest, Intensity | bands 1-4 / 5-8 level, pan |
| MOD FX | Type, LFO Speed, Depth | |
| DELAY | Type, Tempo Sync, Delay Time (Sync Note with Tempo Sync on), Depth | |
| EQ | Low EQ Freq, Low EQ Gain, Hi EQ Freq, Hi EQ Gain | |
| ARPEG. A | Tempo, Resolution, Gate, Type, Range | |
| ARPEG. B | Latch, Swing, Key Sync, Last Step, Target (Layer only) | |
| GLOBAL | Master Tune, Transpose, Velocity Curve, Position, Audio In Thru (not in any dump) | |
| MIDI | MIDI Ch, Local, Clock | |

A knob with no parameter shows "---". The SHIFT functions with knobs: MIDI FILTER (SHIFT + 4) knobs 1-4 (P-E / P-D,
C-E / C-D, b-E / b-D, E-E / E-D: program change, control change, bend, SysEx enabled / disabled), CONTROL CHANGE
(SHIFT + 5: the dials and a knob pick the control, the knob sets its number "off", "C.00" ... "C.95"; the last point
lights when another control has the same number; on the MIDI page knobs 1 / 2 set TIMBRE SELECT / SYNC CTRL), WRITE
PROTECT (SHIFT + 8, knob 1 oFF / on).

How the display shows values, and so the editor: numbers right-aligned in 3 cells ("- 8", " 64", "300"); pan "cnt",
"R. 1" ... "R.63", "L.63" (the point after R / L); Master Tune 30.0 ... 50.0 (430.0 ... 450.0 Hz without the 4);
Velocity Curve "CrV" or 1-127; Swing -100 as "&00" (the OS glyph & is a minus and a 1 in one cell); note lengths
"1.32" ... "1. 1" (the blank stands for the slash). The editor shows the same characters without the blank cells
("-8", "R.1", "-100"), except in a note length ("1. 8"), and without the CONTROL CHANGE point (it belongs to the
page, not the value). These differ from stage 1: the VOICE page has two knobs where the MIDI implementation has
one Voice Mode (Syt / Vcd and SGL / LAy), numbers carry no "+", pan "cnt" / "R.n" / "L.n", the MIDI filter texts,
"CrV", "off", "C.nn", the EQ frequencies without units (in the help).

No display text (shown by LEDs or not shown): KBD Octave (the OCTAVE SHIFT LEDs, -3 ... 3, checked pressing the
keys), the arpeggiator on / off (its key LED) and the 8 arpeggio steps (the PROGRAM NUMBER key LEDs), the E.F. hold
levels (written by the vocoder), and the bytes the OS sets itself ("What the unit rewrites itself"). The CONTROL
CHANGE entries EG2/Gate Sw and SEQ Off/On Sw (global 36, 54: MS2000 controls) have no knob: the OS reads them when
it looks up a received control change (1D4A6) but a control change with their number changes nothing (checked
with free numbers put there); the editor shows them read only.

## INIT PROGRAM

SHIFT + 3, then the blinking 3, run in the emulated OS on a Single, a Layer and a vocoder program and read back
with 10 (`node tools/korg/microkorg_panel.mjs init`, `re/microkorg/work/init_program.json`): a synth program
becomes a Single INIT program (blank name, Saw, cutoff 127, the timbres keeping MS2000 motion sequence defaults in
the unused bytes +52-107), a vocoder program the INIT vocoder (byte 16 70h, the hold levels and bytes 180-253 zero). `initProgram()`
holds these bytes (the test compares them); the Init action does the same as the unit (a vocoder program gets the
INIT vocoder), and Synth/Vocoder swaps in the INIT vocoder the first time a program goes to Vcd.

## SysEx

`F0 42 3g 58 ff ... F7`, g = global channel. Identity: `F0 7E 0g 06 02 42 58 00 11 00 03 01 01 00 F7` (member 11h
micro KORG, OS 1.03), checked in the emulated OS. The MS2000 editor claimed this family code for any member; its
identity hooks now leave member 11h to the microKorg.

| Func | Message | In the emulated OS 1.03 |
|---|---|---|
| 10 | current program request | -> 40, 297 bytes |
| 1C | all programs request | -> 4C, 37163 bytes |
| 0E | global request | -> 51, 235 bytes |
| 0F | all data request | -> 50, 37392 bytes |
| 40 | current program dump | into the edit buffer, 23 (the OS rewrites some bytes: "What the unit rewrites itself") |
| 4C / 51 / 50 | dumps | into the user memory (flash), 23 |
| 11 00 pp | program write request | the edit buffer into program pp, 21 |
| 12 / 4E / 41 | the MS2000 mode request, mode change, parameter change | **no answer, nothing changed**: the microKorg has no receiver for them |

All dumps are 7-in-8 packed as on the MS2000. SysEx is taken on the global channel only.

**No parameter change message:** each change in the editor sends the whole program into the edit buffer (40, 297
bytes, about 0.1 s on DIN); every program parameter has the send key `program`, so a knob drag sends only the
latest program.

## Program (254 bytes)

Table 1-3 of the MIDI implementation. The MS2000 layout with:
- 14 b0-2 arpeggio Last Step (1-8), 15 the arpeggio step pattern (bit n = step n + 1, 0 plays: 72 of the 128
  factory programs hold 0), 37 the keyboard octave (-3..+3, signed: the OCTAVE SHIFT keys);
- 16 b4-5 Voice Mode 0 Single, 2 Layer, 3 Vocoder (no Split); b6-7 set by the OS in Layer (below; shown read only
  as Timbre Voices);
- timbre +52-107 dummy (the MS2000 motion sequence: zero, the old step bytes 64 in every microKorg program);
- the vocoder at 38-179: 8 bands, each kept as two equal channel bytes (CH LEVEL [0] = [1] = BAND 1 ...), the E.F.
  hold levels at +78-141 = 116-179 (16 x 4 bytes, big-endian, 0-7FFFFF00h); 180-253 unused. Table 1 of the MIDI
  implementation has the vocoder at 38-141 and 142-253 as dummy, but its Table 3 puts the hold levels at +78-141, and
  the OS 1.03 reads 116-179 for the DSP (18ED6, DSP registers 40h-4Fh) when it takes a vocoder program; the factory
  vocoder programs with E.F.Sense Hld keep their held levels at 142-179 (stage 1 had taken 142-253 as dummy and
  cleared them on a change to Vcd; fixed). Fc mod source 1-7 (A.EG ... Mod; "---" 0 in the MIDI implementation: the
  OS makes it 1).
- The dummy bytes (12-13, 18, timbre +11 and +52-107, vocoder +11, +13 and 180-253; global 6, 7, 12, 13, 59 and the
  "not use" bits) are never used: two runs of the OS differing only in them (sent with 40 / 51) leave the whole RAM
  equal through loading, notes, the arpeggiator, every knob, a program change and a write, apart from the bytes
  themselves and their copies (`tools/korg/microkorg_unused.mjs`, `re/microkorg/work/unused.json`, a test).
- Fixed bytes with no microKorg page (scale, key priority, filter / amp velocity sense, Amp Sw, the timbre MIDI
  channels, the vocoder EG 1): shown read only in a "Not on the panel" group; the OS sets most of them itself.

Names: 12 characters; the factory programs carry no names (the preload block holds 12 spaces); the Owner's Manual
voice name list gives them (A.11 "Trancey Arpeg." ... b.88 "Vocoder DWGS").

Programs: A.11-A.88 = 0-63, b.11-b.88 = 64-127. The editor's slot banks are the 8 genre banks of the PROGRAM
SELECT knob (1 TRANCE, 2 TECHNO/HOUSE, 3 ELECTRONICA, 4 D'n'B/BREAKS, 5 HIPHOP/VINTAGE, 6 RETRO, 7 S.E./HIT,
8 VOCODER), 16 slots each (A side then b side). Names come from one 4C dump, kept a minute for all 8 banks.

## What the unit rewrites itself (found running the OS 1.03)

`tools/korg/microkorg_rules.mjs` (every program byte at test values, loaded with 40, read back with 10;
`re/microkorg/work/load_rules*.json`) and `microkorg_global_rules.mjs` (every global byte in a 51, read back with 0E
and from the flash; `global_rules.json`):
- **A program that goes into the edit buffer** (a 40, or a program change from memory) is set to what the microKorg
  can play: byte 17 (scale type and key) 0, and in both timbres (Single too) the MIDI channel FFh (GLB), key
  priority Last (+1 b0-1), filter and amp velocity sense 64 (+23, +28), Amp Sw EG 2 (+27 b6); Voice Mode 1 (the
  MS2000 Split) becomes Single; in Layer, byte 16 b6-7 (the MS2000 Timbre Voice) follows the two Assign modes
  (timbre 1 Mono with timbre 2 Poly 1+3, Poly with Mono 3+1, else 2+2; all 36 combinations run). A vocoder program:
  MIDI channel FFh, +1 b0-1 and b4 cleared (priority Last, EG 1 reset off), Fc mod source 0 becomes 1 (the amp EG),
  velocity sense 64, EG 1 attack 0 / decay 0 / sustain 127 / release 0, and each odd channel level / pan made equal
  to the even one before it (CH [2n + 1] = [2n]: the 8 bands). Nothing else changes (242 bytes x 6 values in each
  voice mode; the E.F. hold levels, bytes 12-15, 18, 37 and the dummy bytes are kept). The editor applies the same
  (`unitLoad`) before it sends, so it holds what the edit buffer holds; these bytes are shown read only
  ("Not on the panel"), and `tests/korg-microkorg.test.js` replays every recorded case through `unitLoad`.
- **The user memory keeps what a 4C / 50 brings** byte for byte (the rewrite comes when such a program is played).
  An 11 writes the edit buffer as it is, except the unused motion step bytes of a synth program (each timbre +56-71,
  +74-89, +92-107): the write code (the MS2000 one) still clamps them to the range of their lane knob byte (+54, +72,
  +90: 1 Pitch -24..24, 2 Step Length -6..6, else -63..63, stored + 64; a byte read as signed after taking 64 off),
  so 0 becomes 1 (`unitWrite`; `tools/korg/microkorg_write_rules.mjs`: 60 random programs written, every flash
  program as modelled, `re/microkorg/work/write_rules.json`, a test). Stage 1 had seen only programs with 64 there.
  The simulator stores this way; the microKorg plays none of these bytes.
- **A global dump (51 / the global of a 50):** VELOCITY CURVE becomes curve 2 (CrV) unless it is 8 (constant, with
  byte 3 its velocity); Memory Protect, the MIDI channel and SysEx ENA stay as the unit has them (a dump cannot lock
  the editor out); MIDI1 = P.Bend (0), MIDI2 = CC#1 (3), Note Receive ALL, the program change map identity (A.11 =
  0 ... b.88 = 127). The editor's Send builds the global the same way (`unitGlobal`); Memory Protect, MIDI Ch, System
  Excl and the program change map are read only.
- **WRITE PROTECT on** (global byte 5 bit 0, set on the unit): 11 -> 22, 51 / 4C / 50 -> 24, a 40 is still taken (23).
- The RAM edit buffer (4027B8) holds the synth timbres only: a vocoder program's data is in the vocoder buffer
  (4029B4) and the 10 dump puts it together (the checks read the edit buffer with 10).

## Global (200 bytes)

Table 6: Master Tune, Transpose, Position, VELOCITY CURVE (CrV = curve 2, or a constant 1-127 = curve 8 with the
value: one parameter over bytes 3-4), Local, Memory Protect (WRITE PROTECT), Clock, MIDI Ch, the MIDI filter (Prog
Change, Ctrl Change, Pitch Bend, System Excl), Sync / Timbre Select control numbers, the knob & switch CC map (41 + a
dummy; EG2/Gate Sw and SEQ Off/On Sw have no control on the microKorg), the program change map. Each has its page
or SHIFT function and display text above. Fixed on the microKorg: MIDI1 / MIDI2 sources, Note Receive, the user
scale. Audio In Thru (GLOBAL knob 5) is in no dump: turning it moves no byte of the global (as on the MS2000).

## MIDI channels

No MIDI channels page: the microKorg sets the MIDI channel of both timbres and of the vocoder to GLB when it takes
a program (found running the OS 1.03, above), so a Layer program plays both timbres on the global channel; the
TIMBRE SELECT control change (global byte 11) picks which timbre the knob control changes go to. The channel bytes
are shown read only.

## Branch Library send-back

- A whole 4C / 50 goes as it is: the OS keeps it byte for byte in its user memory (23 after about 83 M cycles, 4 s)
  and then reloads the current program into the edit buffer, so the dump's own edit buffer (its 40) goes again after
  it (`rewriteOnSend`). Program writes through the edit buffer (the MS2000 editor's way) would store each program as
  the edit buffer makes it (`unitLoad`: 5 of the 128 factory programs differ in byte 16 / 72), so they are used only
  for single program items (40 + 11 00 pp).
- `awaitOnSend`: 11 waits for 21 / 22, dumps for 23 / 24 / 26; `skipOnSend` leaves out answers, requests, incomplete
  dumps and the MS2000 parameter / mode messages the microKorg ignores.
- The MS2000R of the user refused 37 KB messages through its MIDI interface (24, see korg-ms2000.md); if a microKorg
  does the same through another interface, its programs can be sent as items.

## Head Library: microKorg or MS2000?

The same messages carry both. `def.prefer` scores a dump by its programs: microKorg programs keep their arpeggio
steps / keyboard octave in bytes 14, 15, 37 (zero in every MS2000 program) and zeros where an MS2000 timbre keeps its
motion sequence (+52-55); Split (Voice Mode 1) is MS2000 only. Checked: the Korg USA microKorg bank and the factory
programs -> microKorg, the MS2000R backup -> MS2000. The microKorg reads only the messages it has receivers for.

## Translator

`korg-ms2000-translate.js` with options (`family: 'korg-microkorg'`, no Split: an MS2000 Split program becomes
Layer, 8 vocoder bands: an MS2000's 16 bands averaged in pairs, `vocEnd` 180). Exact copies within the family
(`extra.program`).

## Emulator check (full plan, 2026-12-01)

No microKorg is connected: the editor is validated in an emulator of its OS 1.03, not on hardware.
`node tools/korg/microkorg_check.mjs [OUT] [--quick] [--part=i/n]` runs the editor's own messages (the definition's
requests, sendParam, sendAll, slots, fullDump, libraryItems and the Branch Library page code) against the OS 1.03
(`merge` joins parallel parts). Full plan results `re/microkorg/work/check.json`, all OK; the quick plan is part of
`tests/korg-microkorg.test.js`:
- identity (member 11h, OS 1.03; the MS2000 editor no longer claims it), every request with its answer size, the 12 /
  4E / 41 of the MS2000 left unanswered;
- reads: current program, all programs (names), global, all data equal to the OS user memory;
- every value of every program parameter as a live edit (the whole program, 40): 16 453 edits (every option, every
  number of each range; the 4-byte hold levels at their ends and middle), each answered 23 and the edit buffer read
  back (10) equal to the editor's data after `unitLoad`;
- the VOICE knobs as the editor sends them (Layer, Vocoder, back to Layer, Single, Vocoder, Single); a program with
  Voice Mode 1 and odd bytes as modelled;
- Store into A.11, A.88, b.11, b.88 and a program with zero motion step bytes into A.45 (40 + 11: 23, 21), the flash
  program as `unitWrite` makes it, the other 127 unchanged;
- Play of six slots (program change): the edit buffer equal to the program, the display showing its number;
- the global: every parameter at its ends and middle sent whole (603 global dumps), read back and in flash as
  `unitGlobal` makes them; WRITE PROTECT on: 11 -> 22, 51 -> 24, 40 -> 23;
- the complete dump (10, 0F) as 130 Branch Library items; a rotated complete dump sent back through the Branch
  Library page: the 50 whole and the edit buffer, all data and flash equal, the edit buffer equal.

With it (tools above): every page and knob mapped and every value's display text read (`microkorg_panel.mjs`,
19 493 values, all equal to the editor's), INIT PROGRAM from the OS, the program write (`microkorg_write_rules.mjs`),
the unused bytes (`microkorg_unused.mjs`). The page in the app was opened in headless Chrome (Web MIDI off): the
Program page with its four sections, the VOICE knobs (Vcd hides Single/Layer and shows the Vocoder section), the
Global page. Left: a check on a real microKorg when one is connected.

## Emulator (`tools/korg/microkorg_machine.mjs`)

`MicrokorgMachine` is the MS2000 board model (`ms2000_machine.mjs`) with the microKorg panel (the panel matrix on
PORT5 / PORT4 and the keyboard matrix as above: `contact`, `press(key)`, `editPage(n)`; A/D with the battery full),
the LED display (`digits()`, `text()` the characters the OS converted, `led()`, `shows(text)` rendered through the
OS font routine) and the RAM addresses above. The OS boots to "A.11" in about 24 M cycles (0.4 s); a program change
or a 40 keeps it busy for about 8-10 M cycles (the panel waits). `MicrokorgOs` sends messages and runs to the
answers (flash writes included).

## Name box

Program name: 12 characters, printable ASCII; the program keeps them but the three-character LED display cannot show a name; sent with the whole program, as every change is. (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 60)

The Generator page is the generic one (`js/devices/generic/generator.js`, `views/generator.js`); the settings are `GENERATOR` in korg-microkorg.js.
- Parts: the Program page's cards: Voice, Effects & EQ, Arpeggio (with its steps); for each timbre T1 / T2: Voice & Pitch, Oscillators, Mixer, Filter (with Filter EG), Amp (with Amp EG), LFOs, Virtual Patch; the vocoder: Voice & Pitch, Carrier (OSC 1, Audio In 1, Mixer), Filter (with FC Mod), Amp, LFOs, Channels; the name.
- Left alone: KBD Octave (the OCTAVE SHIFT keys) and Latch (playing settings), the bytes the microKorg sets itself (read only; every result is as the microKorg holds it after the load, `unitLoad`), the E.F. hold levels (typed values).
- Synth/Vocoder is made first. Across it a result takes the other kind's bytes from INIT PROGRAM or the INIT vocoder, then its settings from the parent of that kind; the editor's memory of the other kind is neither used nor changed (`write`).
- Sending: every result as the whole program (40), as every change of the Program page is (`send: 'all'`).
- Checked in the emulator of its OS 1.03 (`node tools/korg/gen_check.mjs microkorg`, and `--seed=3`): 12 generated programs of both kinds, sent as the page sends them: the edit buffer equal after each.
- Speed (Node, this PC): a brood of 16 about 20 ms; on the MIDI cable each morph step is the whole program (about 0.1 s).
