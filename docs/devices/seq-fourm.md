# Sequential Fourm

Compact four-voice analog poly (2025, 37 keys): a Tactive keybed with polyphonic aftertouch, two VCOs (A: saw and pulse
with sync; B: triangle, saw and pulse, with two LFO-range settings), feedback and noise (white / pink / violet) in the
mixer, a resonant low-pass filter, two ADSR envelopes, one LFO with combinable shapes, the Pro-One style modulation
section, an aftertouch section, unison with a chord memory, an arpeggiator that doubles as a 64-step note / mod sequencer
of chords; banks U1, U2, F1, F2 of 128 programs; 64 alternative tunings. Editor: `js/devices/defs/seq-fourm.js` (catalog
id `sequential-fourm`, queue row 48), with its program files and tools in `seq-fourm-files.js` / `seq-fourm-pages.js` and
the generic Generator page (rows 55 and 57, section "Files and tools" below). Tag: **Firmware Needed**. No unit was
connected: nothing here is checked on hardware.

## Sources

- `z:\firmwares\Sequential\Fourm\Fourm-Key-OS-1.0.0.2.zip` (unpacked read-only copy in `re/sequential/fourm/fw`): the
  installation text and `Fourm_Key_v1.0.0.2.syx` (27 773 bytes). The text says the current OS is **Main 1.0.0.1** and the
  **Key OS 1.0.0.2**; this zip is the Key OS only.
- sequential.com (downloaded into `re/sequential/fourm/dl`, never run; text by `pdftotext -layout`):
  - Fourm Operating System page: only the Key OS zip. No Main OS update is published (also not on the Documentation or
    Sounds pages; Sweetwater's note of 2026-02-03 lists Main 1.0.0.1 as current).
  - `Fourm-MIDI-Implementation-Document_V1.1.pdf` (Dec 2025): received / sent messages, the CC map, the program NRPN
    table 1-726, the global NRPN table 4096-4122, the SysEx messages and the packing.
  - `Fourm-User-Guide_1.2.pdf` (Dec 2025): the panel, the Param menu (30 entries) and the Global menu (36 entries) with
    their value texts; six OLED screenshots (128 x 64) inside it ("9:UNISON VOX / 4 Voices", "Seq Step 1 / Note"...).
  - `Fourm-Factory-Presets_v2.pdf`: the names of banks U1/F1 and F2.
  - `Fourm-Factory-Programs_U1.zip` (128 programs into U1), `Fourm-Factory-Programs_F2.zip` (128 into F2: bank 3),
    `Punch-and-Presence-Pro-One-Sound-Bank-U2.zip` (40 into U2), `Alternate_Tunings_1-64.syx_.zip` (64 MTS dumps).
- The sibling OSes read in this repository (Take 5, Pro 3, Prophet-5 Rev4: docs/devices/seq-take5.md, seq-pro3.md,
  seq-prophet5rev4.md) where the Fourm's documents are silent or contradict themselves; each such use is named below.
- Fourm program files (.fourm_prog, .fourm, .fourm_lib, templates) and a factory .dat file: section "Files and tools".

## The Key OS (what the one published update is)

`python -I tools/sequential/fourm_key.py <syx> re/sequential/fourm/key.bin`: one message `F0 01 3B 7C <groups> F7`; after
the `7C`, plain 7-bit packing (8-byte groups, high bits first, bit 0 for the first byte), no blocks: 24 297 bytes, a
7-byte update header (`FA 88 00 80 8D 8D 85`), then a **24 290-byte flash image for an STM32G0 (Cortex-M0+)**: vector
table at 0x08000000 (SP 0x20002000: 8 KB RAM; reset 0x080023AD), GPIO on the IOPORT bus (0x50000400 / 0800 / 0C00), RCC
0x40021000, FLASH 0x40022000 with the unlock key 0x45670123 (it rewrites its own flash), ADC + DMA1/DMAMUX, TIM1/3/14/16/17,
USART1. Entropy 6.4-6.8, STM32 HAL code, one text ("Readings buffer for keys switch matrix was not initialized correctly",
`../Core/Src/keys.c`): **readable, not encrypted**. Ghidra headless (`re/sequential/fourm/ghidra`, ARM:LE:32:Cortex at
0x08000000, `ghscripts/FKDecomp.java`: functions at the vectors and every push-lr start, 212 decompiled into
`key_decomp.c`) shows what it does:
- scans 37 keys (a calibration record of 14 bytes per key, 0x25 keys), velocity from the key switch matrix, pressure per
  key through the ADC / DMA, the pitch and mod wheels (sent as pitch bend `E2` and CC 1 `B2 01` on an internal channel 3);
- talks to the main board over USART1 in MIDI-shaped messages: key events and calibration as short `F0 01 ... F7`
  messages (0x08001780, 0x0800172C), commands from the main board as `Bx 51..57 vv` (0x08001804): 0x51 with 0x53-0x57
  picks one of **five pressure sensitivities** (0x08001F7A: two settings one way, a neutral one, two the other way: the
  guide's five aftertouch curves, not the MIDI Implementation's 0-7), 0x52 / 0x53 flags, 0x55 a status reply, 0x56 / 0x57
  calibration;
- holds 256-entry lookup tables (0x08004F1E-0x08005A1E) for its key readings.

No program, NRPN, SysEx parser for the outside MIDI ports or screen text passes through it: **it is the keybed
controller, not the main OS.** The main OS (the processor behind the display, the panel, the MIDI / USB ports and the
program memory) is not published, so no receiver could be run in an emulator for this editor.

## MIDI (the MIDI Implementation V1.1, with the siblings where it is silent)

`F0 01 3B` + 05 bank program request (bank 0-3 = U1, U2, F1, F2; program 0-127), 06 edit buffer request, 0E globals
request; 02 bank program `<4688 packed>` (a program into that slot), 03 `<4688>` the edit buffer, 0F the globals (sent on
request only; "not recognized when received"). Identity: `F0 7E <ch> 06 02 01 3B 01 00 00 <main OS high, middle, low>`.
The packed dumps hold 4102 bytes (586 groups of 7; the document's "4096 bytes in 4690" counts as the Take 5's guide does):
the program's 727 bytes, then zeros (all 296 factory dumps; a program dump is 4695 bytes, an edit buffer 4693).
Parameters: NRPN 99 / 98 / 6 / 38 (the editor sends CC 6 before CC 38; a received NRPN completes at CC 38, as on the
siblings' OSes: to confirm on a unit), program 0-726, globals 4096-4124 (below), control 4188 Seq Play/Stop. MTS bulk
dumps `F0 7E <id> 08 01 <tt> ...` write alternative tuning tt = 1-64 (Sequential's file uses device byte 01 and checksum
00). Program change with bank select CC 32: the editor sends 0-3 (the document says "1-2 user, 3-4 factory",
the one-high wording the Pro 3's guide also has while its OS takes 0-7).

Factory banks: Sequential's own F2 file writes bank 3, so the factory banks take SysEx stores; the editor allows them and
says so.

## The program (727 bytes; byte n = NRPN n)

| Bytes | What | Notes |
|---|---|---|
| 0 | Program Format (kept as read) | not in the document; 1 in all 296 factory programs |
| 1, 2 | Osc 1 / Osc 2 Octave | A: -2..+2; B: Lo 2, Lo 1, -2..+2 (value 0 = Lo 2, the lowest, then Lo 1, then -2; the guide's wording agrees: Lo 1, the one that still tracks the keyboard, next to -2; to confirm on a unit) |
| 3 + 4, 5 + 6 | Osc 1 / 2 Freq, low + high byte | 0-1400, 700 = in tune (cents; ±a fifth); sent whole on NRPN 3 / 5 |
| 7-12 | Osc 1 Sync, Osc 2 Tri, Osc 1 Saw, Osc 2 Saw, Osc 1 Pulse, Osc 2 Pulse | panel buttons |
| 13, 14 | Osc 1 / 2 PW | 0-127 shown -63..+64 (the Param menu's range) |
| 15, 16 | Osc 1 / 2 Level | mixer |
| 17-21 | Feedback On / Level, Noise On / Level, Noise Type | White, Pink, Violet (the document says 0-3; the factory programs use 0-2) |
| 22, 32, 39, 55 | Reserved (kept as read) | "---" in the document; 0 in every factory program |
| 23-26 | Glide On, Glide Mode (Fixed Rate, Fixed Rate A, Fixed Time, Fixed Time A), Glide Rate, Pitch Bend Range (Wheel Range 0-12) | |
| 27 + 28 | Filter Cutoff, low + high byte | 0-1023, sent whole on NRPN 27 |
| 29-31 | Resonance 0-255, Key Track On, Key Track Amount (Quarter, Half, Full) | the document's 0-127 for 31 is not what the guide or the programs show |
| 33-38 | LFO Sync, Freq 0-255, Sync Freq (16: 32 Steps ... 1/16 Step), Shape (bits), Reverse Saw, S/H Type (S/H, Random, Pink, White, Violet, DC) | Shape: bit 3 = S/H (it goes with every non-zero S/H Type in the factory programs), bit 0 = Triangle (the shape of 106 of the factory vibratos), bits 1 / 2 = Saw / Square in the guide's order |
| 40-47 | Filter / Amp envelope A, D, S, R interleaved | times 0-255, sustains 0-127 |
| 48-51 | Velocity On / Amount, filter and amp | |
| 52 | Env Retrig | |
| 53, 54 | Filt Env Amt (bipolar, 127 = 0), Amp Env Amt | 54: no control in the guide; 127 in every factory program |
| 56, 57 | Voice Volume (Program Vol), Vintage | |
| 58-64 | Unison On, Unison Voices (1-4 Voices, Chord), Detune, Chord notes 1-4 | chord notes: semitones above the lowest, 127 = none (the 25 Chord programs hold them) |
| 65-71 | Mod source routes (Off, Direct, Mod Wheel) and amounts (0-254, 127 = 0); aftertouch amount | |
| 72-79 | Destination routes Freq A, Freq B, PW A, PW B, Cutoff, Amp, LFO Freq, LFO Amt (Off, Direct, Mod Wheel, both) | |
| 80-82 | Aftertouch destinations (Off, first, second, both): Freq A / B, Filt / Amp, LFO Freq / Amt | the guide's cycling order (A / B, FILT / AMP, FRQ / AMT; FRQ before AMT to confirm on a unit); filt is the common first choice in the programs |
| 83-88 | Key Priority (Low, High, Last), Alt Tune (Use Global, 1-65), Transpose (-2..+2 oct), Category (17), BPM 30-250, Clock Div (11) | Category 1-16 = the guide's list from Misc (checked by 11 programs named after theirs), 0 = Favorites (the Global menu's first; to confirm on a unit) |
| 89-108 | Name, 20 characters | |
| 109 | Editor Byte | 0-10 in the factory programs |
| 110-118 | Arp On, Mode (Up, Down, Up+Down1, Up+Down2, Random, Assign, Seq Note, Seq Mod), Octave (1-3), Repeat (Off, 1-3), Relatch, Beat Sync, Seq Reset (1-64), Seq Play Mode (Retrig, Continue, One Shot, Step), Seq Mod Dest (11) | the document's 0-2 for Play Mode and 0-10 lists follow the guide's four modes / eleven destinations |
| 119-150, 151-182 | Seq 1-4 rest flags, tie flags | 8 bytes per voice, a bit per step, step 1 = bit 0 |
| 183-438, 439-694 | Seq 1-4 notes, velocities | 64 each; a step is a chord: voice 1 the first note, note 128 (velocity 1) = no note in that voice, 0 / 0 an empty step |
| 695-726 | Seq 1-4 glide flags | |

## Globals

NRPN 4096-4124, which is also the order of the globals reply, with the Global menu's names from the User Guide. The MIDI
Implementation's table (4096-4122) is the Take 5's and differs at three places (the editor's NRPNs 4112-4124, the
reply's layout and the curve orders: to confirm on a unit):

| NRPN | Editor (Guide's name) | MIDI Implementation | Values (in value order) |
|---|---|---|---|
| 4096, 4097 | Coarse Tune -12..+12, Fine Tune -50..+50 | "Coarse 0-100, Fine 0-24" (two rows mixed up) | 24 / 100 steps |
| 4098 | MIDI Channel | the same | All, 1-16 |
| 4099-4101 | Clock Mode, Clock Input, Clock Output | the same | Off, Out, In, In/Thru; MIDI, USB; None, MIDI, USB, All |
| 4102, 4103 | MIDI Param Out / In | "0 NRPN, 1 CC, 2 Off" | Off, CC, NRPN |
| 4104-4109 | MIDI Control, MIDI SysX, SysX Port, Out Port, Prog Send, Prog Rcv | the same (Out Port 0-2) | Out Port: Off, MIDI, USB, All |
| 4110, 4111 | Arp Xmits MIDI, Local Control | the same | Local Control: All Off, Key/Wh Off, On |
| **4112** | **Pot Mode** | Mono/Stereo | Relative, Passthru, Jump |
| **4113** | **Preset Mode** | Pot Mode | Off, On |
| 4114-4116 | Exp Pedal Function, FtSw Polarity, Ft Switch Function | the Take 5's pedal lists | Filter Full, Filter Half, Mod Filter Env, Mod Osc B, Mod LFO, Volume; Normal, Reverse; Sustain, Arp Hold, Arp Hold Mom, Seq Start/Stop, Trigger, Gate, Trigger+Gate |
| 4117 | Alt Scale | the same | 1. Equal Temperament, 2-65 the tunings |
| 4118 | Aftertouch | Pressure Enable 0-1 | Off, Mono, Poly |
| 4119 | Atouch Curve | 0-7 | **Hard 2, Hard 1, Medium, Soft 1, Soft 2** (the Guide lists Medium first) |
| 4120 | Velocity Curve | 0-7 | **Hard+, Hard, Medium, Soft, Soft+** (the Guide lists Medium first) |
| 4121 | Screen Saver | the same | Off, On |
| **4122** | **Category** | Arp Beat Sync | Off, On |
| **4123** | **Foot Control** | (none) | Exp Pedal, Foot Switch |
| **4124** | **Seq Review** | (none) | Off, On |

The reply: global n is at message byte 5 + n + floor(n / 7), i.e. MS-bit-packed groups as the Take 5 and Pro 3 send
theirs (each group's MS-bit byte first: the globals sit at reply positions 0-6, 8-14, 16-22, 24-30, 32). The editor reads
that form (and the MIDI Implementation's 50 nibbles); the demo unit sends it. The curves: Medium in the middle, as the
keybed's five pressure settings (the Key OS: two one way, a neutral one, two the other way); the Guide lists Medium
first, which may be the menu's order only. Changes are sent as NRPN; the Fourm keeps them only after its Global menu is
entered and left (press GLOBAL twice; to confirm on a unit).

## Files and tools (rows 55, 57)

**Program files.** Every one holds whole 4096-byte program records (the program's 727 bytes, byte n = NRPN n, then zeros)
between a mark and its mirror:

| File | Content |
|---|---|
| `.fourm_prog` | one bare record |
| `.fourm` (All FOURM Data), a factory `FOURM_*.dat` | `FOURM   Data>` + records + `<FOURM   Data`: 512 records = U1, U2, F1, F2; a factory file of 256 = F1, F2 |
| `.fourm_lib` (Program Library) | `FOURM   Libr>` + records + `<FOURM   Libr` |
| `.fourm_seq` / `.fourm_arp` / `.fourm_filter` (templates) | `FOURMSeqTmpl>` / `FOURMArpTmpl>` / `FOURMFltTmpl>` + records + the mirror; a template applies its sequencer, arpeggiator (with BPM and clock divide) or filter (with the filter envelope) part |
| `.fourm_bank` / `.syx` | raw program dumps `F0 01 3B 02 bank prog <4688> F7` (or edit buffers `03`) |

A factory `FOURM_factory.dat` holds Sequential's U1 and F2 banks: 256 of 256 records equal the factory .syx files (all 4096
bytes); the editor writes it back byte for byte, and its F2 records saved as a .syx bank are Sequential's F2 file byte for
byte. A `Basic Program.fourm_prog` file has format byte **0** (the factory programs: 1), Osc A and B saws, cutoff 900, a
15-step demo sequence: not the Guide's Basic Program (only Osc A's saw), so the editor keeps its own.

**Program page actions:** Open file… (any of the files above or a .syx: the chosen program to the editor and the edit
buffer), Save .fourm_prog, Copy / paste… (sequence: 116-726; arpeggiator: 110-115 with BPM and clock divide), Templates…
(save this program as a filter / arp / sequencer template; apply the part of a template or any program file),
Initialize… (empty sequence: every step a rest, 16 steps; or the sound back to the Basic Program keeping name, category
and sequence), Snapshots… (keep / go back, until the page reloads).

**Banks** page (the Bank Loader): open a file or read the User / all banks from the Fourm (stop any time); search names,
filter by category; per program Play (edit buffer), Edit, Store…, Save; Send to their slots (each program where it came
from) or to a bank (from slot 1); save the list as .syx / .fourm_bank, .fourm or .fourm_lib.

**Generator** page: the generic one (`js/devices/generic/generator.js` and `views/generator.js`, row 57), switched on by
`generator` on the program object, with the Fourm's own parts (`GROUPS` in seq-fourm.js: Oscillators, Mixer, Glide,
Filter, Filter Envelope, Amp Envelope, LFO, Modulation, Aftertouch, Unison & Chord, Arpeggiator & Clock, Misc, Sequencer;
the name its own part; bytes 0, 22, 32, 39, 55 and 109 in none, never generated), a step's note 0-128 and velocity 0-127,
and the Fourm files for File… and Save:
- Program Genetics: mother and father from the Program page, a file or a slot; Mix / Morph / Mutate (with a spread) /
  Random; 8-32 children; parts kept from the mother; names bred too; Play / Edit / Store… / Save / As A / As B per child.
- Program Morpher: a slider from A to B, played live: the whole edit buffer first, then only what changed, as NRPN (the
  changes go as the edit buffer whenever an NRPN cannot carry them); a pad over two chosen settings (sent as NRPN) or over
  four programs A, B, C, D at its corners; Keep on the Program page (named "A>B").
- Patch Maker: each part from A, B, the Program page or a child; built, played and opened.

**Elsewhere in the app:** bank collections are the Branch Library / Head Library (generic); the audition keyboard is the
shell's; undo is a generic feature for later.

## Editor

Program page in five tabs (Oscillators; Filter & Envelopes; LFO & Modulation; Unison, Arp & Misc; Sequencer), the lit
buttons as switches, the 16-bit pitches and cutoff as one knob each, the LFO shape buttons as four switches over one
byte, the sequence as step grids (four note voices, velocities, rests, ties, glides; steps after Seq Reset dimmed), the
name box (20 characters); each change as its NRPN; "Receive NRPN" sets MIDI Param In; the program actions (above);
4 x 128 slots (Edit, Store, Play); the Banks and Generator pages; alternative tunings 1-64 (MTS, sent twice: the Take 5 /
Pro 3 / Prophet-5 Rev4 receivers keep a whole tuning only from a second copy, and a second identical copy is harmless);
the globals; Head Library hooks; the complete dump (512 programs + globals); translators (families `sequential-fourm`,
`sequential-fourm-tuning`). The Basic Program the editor starts from follows the guide's description (the OS's own is not
published; the Basic Program file above differs).

## Checks (no unit; no main OS to run)

`node tools/sequential/check_fourm.mjs` (prints "all as the documents and the factory programs"):
1. the Key OS decoded and identified as above;
2. the document's 114 named program NRPNs and 20 sequence ranges found in its text, each the editor's parameter at that
   byte with that NRPN; every byte 0-726 owned;
3. the 296 factory programs (U1 128, F2 128, the Pro-One bank's 40): every parameter inside the editor's range or list,
   each re-sent by the editor byte for byte as Sequential's file holds it, 256 of 256 names as the presets list prints
   them, the categories by name;
4. the 64 factory tunings: slots 1-64 with the names the editor lists, the same payload in the editor's (twice-sent) dumps;
5. the 29 globals on 4096-4124; the demo unit;
6. (when an editor installer's files are extracted in re/) its factory file = Sequential's U1 + F2 (256 of 256 records),
   its Basic Program file reads, no Fourm OS in any of its files.
`tests/seq-fourm.test.js` holds the same and the messages, bits, name, translators and hooks; `tests/seq-fourm-files.test.js`
the files, templates, copy / paste, Initialize, the generator over the Fourm's program (parts, genetics, the morpher's
messages, the patch maker), the Generator page with the fake DOM, the wiring, and the factory and Basic Program files
when present; `tests/generator.test.js` the generator over every registered editor.

## Open (needs the Fourm's main OS, or a unit)

- Everything a receiver decides: the clamp of received values, the format byte 0 (factory programs 1, the Basic Program
  file 0; whether loads upgrade it), what the Reserved bytes 22 / 32 / 39 / 55 and Amp Env Amt (54) do (no document and no
  panel control shows them), whether any SysEx receiver reads past the bytes it has (as the Pro 3 / Prophet X / Take 5 /
  Prophet-5 Rev4 did), the CC 32 bank numbers, the MTS device byte.
- To confirm on a unit: CC 38 completes an NRPN; the globals' NRPNs 4112-4124 and the packed reply; the curve orders
  (against the Guide's listing); Lo 2 = value 0; Category 0 = Favorites; the aftertouch LFO pair FRQ / AMT; a global
  change kept after leaving the Global menu.
- Not settled: the LFO shape bits 1 / 2 (Saw / Square in the guide's order; nothing else orders them); how the sequencer
  plays the four voices' flags when they differ (they are equal in 293 of 296 factory programs).
- A hardware check (no Fourm was connected).
