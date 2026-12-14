# Korg microKORG S

Virtual analog synthesizer and vocoder (2016): the microKorg engine (two timbres or the 8-band vocoder, the same
254-byte program, parameters and display texts) in a case with built-in speakers (3 W + 2 x 0.5 W), 256 programs,
Favorites, MIDI IN / OUT / THRU (DIN only, no USB). It has its own SysEx model ID; it does not answer the microKorg's
messages (the identity, header and dump sizes differ).

Editor: `js/devices/defs/korg-microkorg-s.js` over `korg-microkorg.js` (the program list, value texts, INIT
PROGRAM, `unitLoad`) and the shared translator `korg-ms2000-translate.js`; tests `tests/korg-microkorg-s.test.js`.
**No microKORG S is connected and its OS is not available** (Korg posts no system update for it): nothing has run
against the S's own receiver. The editor follows the S documents and what Korg's own Sound Editor sends to an S.
Work state: `docs/devices/korg-microkorg-s-handoff.md`.

## Sources (all public downloads from korg.com, `re/microkorg-s/`, git-ignored)

- **MIDI Implementation** rev 1.01 (2026.06.22), `re/microkorg-s/dl/microKORG_S_MIDIimp.txt` (MD5 6ca0c16d...).
- **Owner's Manual** E1a (2016.09.01) `microKORG_S_OM_E1a.pdf` (text `.txt`), **Voice Name List** (`microKORG_S_VNL_EFGSCJ1.pdf`,
  names parsed to `vnl_names.json`), **Quick Start Guide** (`microKORG_S_QG_EFGSJ1.pdf`).
- **microKORG Sound Editor 2.00** for Windows (2016.11.25, one editor for the microKORG and the microKORG S):
  `re/microkorg-s/editor/microKORG_SoundEditor_200E.zip`. Read without running anything: the installer's
  InstallShield stream decoded with `tools/korg/is_stream.py` (`editor/isx/`), its .msi and Data1.cab read with
  7-Zip (`editor/msi/`, `editor/cab/`: `semkorg.exe.bin` the editor, `semkorg.pdf` its help). The editor in headless
  Ghidra: project `re/microkorg-s/ghidra_se`, script `re/microkorg-s/ghscripts/SeRefs.java` via `sh re/microkorg-s/se.sh
  OUT cmd...`; all application functions decompiled to `re/microkorg-s/ghidra_se/app.c`.
- No system update, no sound data on the S download pages (checked 2026-12-01 on the US, UK and JP sites):
  manuals, the Sound Editor (Win / Mac) and a RoHS sheet only.

## What differs from the microKorg

| | microKorg | microKORG S | Source |
|---|---|---|---|
| SysEx header | F0 42 3g 58 ff | **F0 42 3g 00 01 40 ff** | MIDI imp. 3, NOTE 5; OM p.55 |
| Identity reply | family 58 00, member 11 00 | **family 40 01, member 01 00** | MIDI imp. 1-3 |
| Search Device | - | 42 50 00 dd -> 42 50 01 fg dd 40 01 01 00 maj min rel 00 | MIDI imp. 1-4, 2-5 |
| Programs | 128: A.11-b.88 | **256: A, b, C, d sides x 8 banks x 8** | OM p.8, p.68 |
| Program change | program 0-127 (program change map) | **bank select MSB 0, LSB 0 (A / b) or 1 (C / d)**, then 0-127 | MIDI imp. *2; OM p.52 |
| 1C | all programs request -> 4C (128) | **one program: 1C pp PP -> 4C pp PP + 254 bytes** | MIDI imp. 3 (3), (7) |
| 4C | all programs dump | **one program dump into memory (pp PP)** | MIDI imp. 3 (7) |
| 0F / 50 | all data: 128 programs + global | **all programs: 256 x 254 (74 314 packed), no global** | MIDI imp. 3 (5), (8), NOTE 2 |
| 11 | 11 00 pp | **11 pp PP (0-255, 7-bit LSB then MSB)** | MIDI imp. 3 (2) |
| 41 parameter change | ignored (no receiver, found in its OS) | **documented: parameter ID PPpp, value VVvv, answer 23** (the MS2000 IDs) | MIDI imp. 3 (10), Tables 1-3 |
| Global 60-71 | user scale (not used) | reserved | MIDI imp. Table 5 |
| Global 72-199 | program change map | **72 b0 Speaker, 80-87 Favorite 1-8 (program 0-255)**, the rest reserved | MIDI imp. Table 5 |
| GLOBAL page knob 4 | POSITION | **SPEAKER (oFF / on)**; POSITION moved to MIDI knob 4 (PoS / PrE) | OM p.47, p.51 |
| Saving the global | WRITE on the GLOBAL page | **saved at power off** (GLOBAL, MIDI, SHIFT settings, favorites); a dump writes at once | OM p.58, p.55 |
| Favorites | - | hold BANK SIDE; 8 favorites on the PROGRAM NUMBER keys | OM p.59 |
| MIDI DATA DUMP | PROG, GLOBAL, ALL | **1PG (one program), Pr9, GLb, ALL** | OM p.63 |
| Other | - | auto power-off (a power-on setting, not in any dump), demo mode | QG; OM p.6 |

Same in both MIDI implementations: Tables 1-3 (the program bytes, values and texts), the NRPN and knob control
change lists, T-1 ... T-13, the packing. The S tables call "(Reserved)" the bytes the microKorg one gives fixed MS2000
values (17-18 scale; timbre +0 MIDI channel, +1 b0-2 priority, +23, +27 b1-7 with Amp Sw, +28; vocoder +1 b4, +32-35
EG 1), list a parameter ID for every other parameter, and keep the vocoder velocity sense at "64=0" (with an ID).
T-9 [+18], [+36] and [+41] are N/A (the microKorg ones the emulated microKorg OS showed have no control).

The Owner's Manual shows the same display texts on its pages (spot-checked: VOICE Syt / Vcd, SGL / LAy, Mon / PLy /
uni, SGL / MLt; OSC 1 SAw ... Aud; ARPEG. A uP / dwn / At.1 / At.2 / rdM / trg, 1.24 ... 1. 4; GLOBAL CrV, SPEAKER
oFF / on; MIDI int / Ext / Aut, PoS / PrE; MIDI FILTER P-E / P-d ...).

Factory programs (Voice Name List): side A 64 new programs, sides B and C the 128 microKorg programs (A.11-A.88 ->
B, b.11-b.88 -> C: all 128 names equal to the microKorg voice name list), side d INIT programs (OM p.58).

## Korg's microKORG Sound Editor 2.00 (read from its code)

- `FUN_00402510`: the identity reply decides the model: 58 00 / 11 00 the microKorg (1-byte model ID, 128
  programs), **40 01 / 01 00 the microKORG S (model ID 00 01 40, 256 programs)**; anything else is not taken.
- `FUN_00402670`: reading the S sends **0E then 0F** (its 51, then the 50 of 256 programs); the microKorg 0F only.
- `FUN_00404480` (receive): 40 is 7 + 291 + 1 bytes, 51 7 + 229 + 1, the S's 50 7 + 74 314 + 1 (the microKorg's
  50 holds 128 programs and the global).
- Program edits go as the **whole program (40)** for both models (`FUN_00403fe0`); a program write is **40, then on
  its 23 the 11 pp PP** (`FUN_00403ee0`, the receive handler). It never sends 41 or 1C (4C only as the microKorg's all programs dump).
- `FUN_00406170` / `FUN_00406460`: one parse / build code for the 254-byte program of both models.
- `FUN_00404ca0` / `FUN_00404e60`: the global fields it edits: bytes 0-17 (the microKorg ones), the knob CC map
  18-58, **72 b0 Speaker, 80-87 the favorites** (all other bytes kept as read); the "Favorite Program" tab is "microKORG
  S only" (its help, `semkorg.pdf`).
- A setup is written with one 50 (`FUN_004036e1`); a microKorg setup sent to an S fills A / b and C / d with its 128
  programs; an S setup sent to a microKorg sends its first 128 programs as 4C (`FUN_00403866`).

## The editor

- **Program**: the microKorg program list (keys, bytes, values, texts; `PROGRAM` mapped with S help texts). The
  reserved bytes are read only and kept at what the microKorg OS sets (`unitLoad` before each send), so the S gets
  the values its factory programs (the microKorg ones) hold. `tests/korg-microkorg-s.test.js` checks every program
  parameter against Tables 1-3 of the S MIDI implementation: its byte and bits, and the parameter ID its key names (c
  = the ID, timbre 1 40h + offset, timbre 2 D0h + offset, vocoder 160h + offset); reserved ones have no ID (the vocoder velocity
  sense has one, with its single value 64), and every documented ID has its parameter.
- **Live edits**: the whole program (40) on each change, one send key, as the Korg Sound Editor does (the 41
  parameter change is documented but untested on a unit; not used). `def.gapAfter`: 200 ms after a 40 (its transfer
  and time to take it), since the Sound Editor waits for the 23 before a write request.
- **Slots**: the 8 genre banks of the BANK SELECT dial, 32 slots each (A, b, C, d x 8); labels A.11 ... d.88 (the
  display shows b and d in lower case). Play: bank select (00 00, 20 0 / 1) and program change. Fetch and names: 1C pp
  PP -> 4C (the current program is not changed; 32 requests per bank, about 3 s). Store: 40 + 11 pp PP.
- **Global**: Table 5 with Speaker (GLOBAL), Position (MIDI), Favorites 1-8 (program labels); MIDI1 / MIDI2 / Note
  Receive read only at their documented values; Memory Protect, MIDI Ch and System Excl read only. Send writes a 51
  (`globalToSend`: Crv = 2 or a constant = 8, protect off, SysEx on, the editor's channel, the fixed values).
  `notLive`: sends only with Send.
- **Complete dump**: 10 -> 40, 0F -> 50 (about 25 s on DIN), 0E -> 51. **Branch Library**: 256 program items from a 50
  (each 40 + 11), a 4C as an item of its own (it writes its slot), the global, the edit buffer last; send-back sends a
  whole 50 as the Sound Editor does and the dump's 40 again after it (in case the S reloads the current program, as the
  microKorg does); `awaitOnSend` waits for 21 / 23 (20 s + the transfer for a 50).
- **Head Library**: translator family `korg-microkorg` (model `korg-microkorg-s`): microKorg and microKORG S programs
  go between the two byte for byte (the same format); MS2000 and other programs translate as for the microKorg.
- **Simulator** (demo mode, tests): what the MIDI implementation documents (identity, Search Device, every request,
  dumps into the edit buffer or memory, 11 writes, WRITE PROTECT, bank select). Not the S's own treatment of reserved
  bytes, and no 41 (both unknown without its OS).
- No MIDI channels page: one global MIDI channel for both timbres and the vocoder (OM p.52).

## Validation

- Checked: the S documents byte for byte against the editor (the tests), the editor's requests, fetch, names, Store,
  global, complete dump and send-back against the simulator, the page in the app (headless Chrome, demo: Program,
  slots with A / b / C / d, Global with Speaker and Favorites).
- **Not checked**: the S's receiver. The microKorg emulator results (OS 1.03) do not carry over: the S runs its own OS
  (other SysEx header, bank select, one-program dumps, a parameter change receiver), and nothing shows it keeps the
  microKorg's rules for reserved bytes. Its OS is not published; a check needs a microKORG S on MIDI.

## Left

- A hardware check (back up first: 0E, 0F, 10): identity, 1C / 4C, live edits (40), Store (40 + 11), Play with bank
  select, the global with Speaker and Favorites, the complete dump and its send-back; what the S does to the reserved
  bytes and to a 41; whether a 50 reloads the current program; the gap a 40 needs before an 11.
- The S OS version in the identity reply (the simulator answers 1.00).

## Name box

Program name: 12 characters, printable ASCII; kept with the program, not shown by the LED display; sent with the whole program. (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 60)

The microKorg's Generator settings (`GENERATOR` in korg-microkorg.js, the same program; see korg-microkorg.md): the same parts and what is left alone, Synth/Vocoder made first without the editor's memory, every result as the microKORG S takes a program after `unitLoad`, sent whole as every change is. Not run against an S OS (none is available); the microKorg OS 1.03 takes the same programs (`node tools/korg/gen_check.mjs microkorg`).
