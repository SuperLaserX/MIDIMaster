# Korg microKORG 2

Virtual analog synthesizer and vocal processor (2024; MK-2, MBK and MWH colours): per program one or two timbres
(Single / Dual; OS 2.0 also splits the keyboard), each with 3 oscillators (Saw, Square, Triangle, Sine, 64 DWGS, 32
OneShot), noise, a morphing filter (LP4 ... HP4), filter and amp EG, 2 LFOs and 6 virtual patches; a vocal processor
(16-band vocoder, hard tune, harmonizer); MOD (9 types), DELAY (6) and REVERB (6) effects and a 2-band EQ; the step
arpeggiator; a loop recorder. 256 programs: banks CLASSIC, MODERN, FUTURE, USER x 8 genres (POP/ROCK ... GAME/SFX)
x 8. USB-C (USB-MIDI and mass storage) and MIDI IN / OUT. Queue row 27 (intdocs/EDITOR_QUEUE.md); work state:
`docs/devices/korg-microkorg-2-handoff.md`.

Editor: `js/devices/defs/korg-microkorg-2.js`, tests `tests/korg-microkorg-2.test.js`. **No microKORG 2 is
connected** and **its OS is not readable** (the system updates are encrypted, below): the editor is built from
Korg's public documents and Korg's own Sound Librarian, checked against them and against a simulator of what they
document, not against the unit's receiver.

## Sources (`re/microkorg2/`, git-ignored)

- System update 2.0.2: `z:/firmwares/korg/microKORG 2/microkorg2_system_update_v2_0_2.zip` read with Python zipfile
  into `re/microkorg2/fw/zip/` (`microkorg2_system_update_v2_0_2.bin` 15 700 215 bytes, release notes, update
  procedure: copied to the USB drive "UPDATE" the unit mounts when started with FUNCTION 3 held). For comparison
  the older 1.02 update from the same Korg page, `re/microkorg2/fw/v1_02/` (14 861 688 bytes). Nothing was run.
- korg.com (US and JP download pages, plain requests, 2026-12-01) in `re/microkorg2/dl/`: MIDI Implementation
  `microKORG2_MIDIimp.txt` (Revision 1.0, 2024.05.10, the only one published), Owner's Manual En1 (published 10/2024;
  `.pdf` and text), the HTML Owner's Manual (`html/`: topics and the SVG figures; the wave, patch and Performance
  Edit lists are figures only, rendered to PNG in headless Chrome and read), "microKORG2 Update Ver. 2.0" (En1),
  Voice Name List, the logue SDK unit `Vibrato.mk2unit`, the download pages (`pg_*.html`, `product_*.html`).
- Korg's microKORG2 Sound Librarian (Windows) 1.1.0 (2025.10.07, release note "microKORG2 version 2.0.0 support")
  and 1.0.2 (OS 1.x): Inno Setup 6.3.0 installers unpacked statically with
  `z:/firmwares/korg/tools/inno_extract_files.py` into `re/microkorg2/lib/inno/` and `re/microkorg2/lib102/inno/`
  (x64 JUCE 8.0.4 programs, internal name x13290), read without running them in headless Ghidra (projects
  `re/microkorg2/ghidra_lib`, `re/microkorg2/ghidra_lib102`; queries `sh re/microkorg2/lib.sh OUT ...` /
  `lib102.sh`, script `re/microkorg2/ghscripts/SeRefs.java`: `str:` `bytes:` `refs:` `dec:` `decrange:` `dis:`
  `disp:` `dispr:` `symref:`). 1.1.0 carries two zips in its data (`re/microkorg2/lib/res/`): `z2` is the microKORG2
  factory preset (256 `Prog_nnn.prog_bin` of 1324 bytes, `FileInformation.xml` / `PresetInformation.xml`, dated
  2024/12/11), `z1` a leftover minilogue preset (100 programs of 448 bytes).

## The system update: encrypted

- No header, magic or structure from the first byte: byte entropy 7.99999 bits, chi-square 227.8 over the whole
  file (random: about 255), no 64 KB block deviates, no 8-byte sequence repeats anywhere (15.7 M windows), no
  autocorrelation, no zlib / gzip / raw deflate / LZMA / LZMA2 / bzip2 / zstd / brotli stream at its start, and the
  size is not a multiple of 16 (15 700 215 = 16 n + 7). The 1.02 update is the same (14 861 688 bytes, chi-square
  245.4), and so is the drumlogue update, which Korg installs the same way (USB drive "UPDATE").
- That is ciphertext (a stream or counter mode, with whatever header it has encrypted too), not a container or a
  compression. **The key is not public; per the task the line stopped there**: no attempt to break it, and no key
  taken from other products or units. Main asks the user.
- The unit runs ARM Linux: `Vibrato.mk2unit` (Korg's logue SDK unit for the microKORG 2) is a 32-bit ARM EABI5
  hard-float ELF shared object linked against libstdc++, libm, libc and libgcc_s (`unit_note_on`, `unit_get_preset_index`
  ...). A decrypted image would be a Linux system (as the drumlogue), not something the project's CPU cores run.

## Messages (MIDI implementation rev 1.0, both Sound Librarians)

| Function | Message | Notes |
|---|---|---|
| Identity | F0 7E 0g 06 02 42 71 01 01 00 v1 v2 v3 00 F7 | family 71 01, member 01 00, system version 3 bytes (shown x.y.z); Search Device (42 50) answers with the same 10 bytes |
| 10 | current program request | -> 40 |
| 1C pp PP | one program request, program 0-255 (7-bit LSB, MSB) | -> 4C pp PP |
| 0E | global request | **not in the MIDI implementation**; both Librarians use it -> 51 |
| 40 / 4C pp PP | program into the edit buffer / into memory | answers 23 (or 24, 26) |
| 51 | global (96 bytes) | **not in the MIDI implementation**; the Librarians send it back with the favorites changed; answer 23 |
| 11 pp PP | write the edit buffer into program pp | answers 21 / 22; the Librarians never send it (they write with 4C) |
| 14, 15, 44, 45 | user scale / octave tuning requests and dumps | in both Librarians' code (classes TuneScale / TuneOct, 393 / 45-byte dumps) inherited from Korg's minilogue xd librarian; no microKORG 2 document or page has user tunings: not used |

Sizes: a program dump packs 1412 bytes into 1614 (OS 2.x; 40 = 1622 bytes, 4C = 1624: Librarian 1.1.0 builds them
and takes nothing shorter), or 1324 into 1514 (OS 1.x; 1522 / 1524: the MIDI implementation, Librarian 1.0.2); the
global 96 into 110 (118 bytes). Korg's 7-to-8 packing (NOTE 2, `pack` / `unpack` of `korg-ms2000.js`).

Also on MIDI: CC 5-118 and NRPN for many program parameters (*3, *4). The editor does not use them: their values go
through lossy tables (*3-4, *3-5, *3-7), timbre 2 listens on the Timbre 2 channel and the MIDI FILTER can turn them
off, all global settings the editor cannot read. Every edit sends the whole program instead.

## Program: OS 1.x (1324 bytes) and OS 2.x (1412 bytes)

Every value is a 16-bit little-endian word (NOTE 3), signed. Table 1: name (19 ASCII characters, 4-22), Timbre Mode
24, Octave Shift 26, background color 36, Performance Edit knobs 1-5 (42, 50, 58, 66, 74: T-1), timbre 1 at 104 and
timbre 2 at 456 (352 bytes each, Table 2 with OSC 1-3 at +40 / +64 / +88, Table 3), the arpeggiator 808-855, the
vocal processor at 856 (Table 4), MOD at 1100, DELAY at 1164, REVERB at 1228 (64 bytes each), routing 1292-1297, EQ
1308-1319. Dummy words hold FFFFh in the factory programs.

**OS 2.0 programs are 1412 bytes**: Librarian 1.1.0 (its release note: OS 2.0 support) packs and unpacks 1412 bytes
(0x584) where 1.0.2 had 1324 (0x52C); its file reader takes .mk2prog data of either size (FUN_1401ff2c0 checks
0x584 or 0x52C) and pads a 1324-byte program with zero bytes (FUN_1401f0c80). Bytes 1324-1411 are OS 2.0 data whose
layout is not published; the Librarian reads none of them (no code touches record offsets 0x53C-0x593).

**Effect type numbers changed in OS 2.0** (the program list of both Librarians, FUN_1401f0d30 / FUN_1401efeb0):

| | OS 1.x (MIDI implementation T-3, Librarian 1.0.2, factory programs) | OS 2.x (Librarian 1.1.0) |
|---|---|---|
| MOD | 0-8 Chorus ... AmpSimulator | 0-8, 9 User |
| DELAY | 9-14 Stereo ... LoRes | 10-15, 16 User |
| REVERB | 15-20 Hall ... LoRes | 17-22, 23 User |

The editor keeps every program at 1412 bytes and shows the types in OS 2.x numbers. A program counts as OS 2.x data
when its first word is 2 or more or its 88 bytes after 1323 are not all zero, else as OS 1.x data (the factory set,
a 1324-byte dump or file: first word 1, padded with zeros as the Librarian pads it); a type change is stored in the
program's own numbers (no User in OS 1.x data). How OS 2.x itself tells the two apart is not documented (the
Librarian sends OS 1.x files to an OS 2.x unit unchanged, so the unit must). An OS 1.x unit (it answered a 1324-byte
dump) gets 1324 bytes, OS 2.x types moved back.

What the 256 factory programs show against the tables (each value in range in all of them; `tests/korg-microkorg-2.test.js`):

- **MOD parameters are stored by panel knob**, not as Tables 5-1..5-9 list them: MOD page knobs 2-5 at +14, +16,
  +18, +20 and MOD EXTRA knobs 1-5 at +22..+30 (Owner's Manual pp.97-104 number the knobs). E.g. Comp Knee / Attack /
  Release / Dry-Wet are at +24 / +26 / +28 / +30 (Table 5-7: +22..+28), Distortion and AmpSimulator Pre EQ Freq at
  +24, Chorus Dry/Wet at +30. Unused knobs keep stale values. Mod Control 1-3 (CC 12, 111, 112; "Effect Mod
  Param1-3") are knobs 3-5.
- **Synced times at +32**: DELAY Time with BPM Sync On (0-14, 1/64 ... 1/1; 3/16 by default) and TREMOLO Speed with
  BPM Sync On (1/1 ... 1/64) are separate words at +32 of their effect; +18 / +16 hold the free values (Tables 5-5 /
  6 give one word for both).
- **Vocoder Resonance at +24, E.F.Sens at +26** (NRPN 5, 4 and 5, 5: the words follow the NRPN order); Table 4 has
  E.F.Sens at +24, no Resonance, and +26 as dummy, but the factory programs hold 64 / 0-64 at +24 and 32-100 at +26.
- **Patch Connect**: 1 = On (patch 1, the vibrato patch, is 1 in 255 programs); Table 2 says 0 On, 1 Off.
- **LFO Key Trigger** holds 1 (Timbre) or 2 (Voice), as Key Sync's 0 Off / 1 Timbre / 2 Voice (511 of 512 LFOs: 2);
  Table 2 says 0 / 1.
- The Performance Edit knobs use T-1 numbers (factory programs use 139, 141, 142: EQ Low Freq, EQ High Freq, EQ High
  Gain); the manual's Performance Edit List leaves the EQ entries out and numbers the stutter entries 139-140.
- T-1 numbers Timbre2 Filter Type 70; it is 80 (70 is Timbre2 OSC2 FineTune). T-15 prints "}+1 Oct", T-16 "^-1" for
  ^-11 at 13 (the editor builds T-10..T-16 from the scale size: -2 Oct, steps -1 Oct, -1 Oct, steps, Unison ... +2 Oct).
- Words without a documented meaning (kept as read, constant in all factory programs): word 0 = 1 (probably a format
  version), the three words after each knob (0, 127, 0), timbre +10 (1), Filter EG +154 (127), Amp EG +168, LFO +188 /
  +214 (0), vocal +6..+14 (FFFFh or 0) and +28 / +30, the harmony pitch slot +204 / +220 between Raga and Fourths (18;
  14 or 20: a scale kind without a published list), vocal +228..+243 (a copy of the harmony 1 pitch defaults), OSC 3
  OSC Mod (0: OSC 3 has none), the effect words +4..+13, the arpeggiator 830-839.
- OS 2.0 parameters whose place is not published (Update 2.0 guide): OSC 1 Wave USER and its unit and parameters,
  MOD / DELAY / REVERB User units and their parameters, OSC 3 Ratio Low / Fixed Low with BPM Sync and Frequency, the
  patch source Osc3 and the destinations Vocoder Level / Pan Scale, the keyboard split point, the pitch bend down
  range, the vocoder Level / Pan Scale. They are in the 88 new bytes or in dummy words; the editor keeps them as read.

Init Program: the factory one of the USER bank (U.A1, 1324 bytes from the Librarian's factory preset; the USER
programs differ only in background color 24 + genre).

## Global (96 bytes)

Read with 0E, written with 51 (both Librarians; not in the MIDI implementation). Only bytes 64-71 are known: the
programs (0-255) on PROGRAM NUMBER 1-8 in favorites mode (Librarian 1.1.0 FUN_140217c80 reads them, FUN_14021d430
writes them: request the global, put the 8 favorites in, send it back). The GLOBAL (Tuning, Transpose, Aux
Routing, Battery, Auto Power Off), CONTROL, MIC, MIDI (Global Ch, Timbre 2 Ch, Routing, Clock Source, Local
Control), MIDI FILTER and LOOP SETTING values are in the other 88 bytes in an unknown layout. The editor shows the
favorites; "Write favorites" does what the Librarian does (read, change 64-71, send back), so nothing else changes.
The unit also keeps programs and the global as `.mk2prog` / `.mk2glob` files on its USB mass storage drive (start
with FUNCTION 1 held; Owner's Manual p.123).

## Editor

- Program page: Common (Timbre Mode, Octave Shift, color, Performance Edit knobs), Timbre 1 / 2 (Timbre Mix, Voice,
  Pitch, OSC 1-3, Noise, Mixer, Filter, Filter EG, Amp EG, LFO 1-2, Patch 1-6), Arpeggiator, Vocal (setting,
  vocoder, filter band, band formant, hard tune, harmonizer, harmony pitches per scale kind), Effects / EQ (MOD with
  its 9 knob slots named by type, DELAY, REVERB, routing, EQ). Value texts from the MIDI implementation lists and
  the manual (pan L63 ... Center ... R63, keytrack T-6, EQ T-4 / T-5, DWGS / OneShot names). Each change sends the
  whole program (40). Store: 4C into the memory (as the Librarian). Play: bank select 00 / bank, program change.
- Global page: Favorites 1-8 and Write favorites.
- MIDI channels page: Level, Pan, Poly/Mono, Transpose of both timbres (the two MIDI channels are global settings).
- Complete dump: current program, 256 one-program requests, global; the Branch Library sends 4C / 40 / 51 items as
  they are and waits for 23.
- Connection: USB and MIDI carry the same; over MIDI IN / OUT the unit needs GLOBAL > MIDI Routing USB+MIDI (def.link
  says so for a non-microKORG2 port; nothing is disabled).
- Translator `korg-microkorg-2`: timbre 1 to the shared model, timbre 2 as a layer in Dual, the whole 1412 bytes in
  `extra`.

## Name box

Program name: 19 characters, printable ASCII (Table 1: ASCII, ended by a 0); sent with the whole program. (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 60)

The Generator page is the generic one (`js/devices/generic/generator.js`, `views/generator.js`); the settings are `GENERATOR` in korg-microkorg-2.js.
- Parts: the Program page's cards: Voice, Knobs (the Performance Edit assigns); for each timbre T1 / T2: Voice & Pitch, Oscillators (OSC 1-3, Noise), Mixer (with Timbre Mix), Filter (with Filter EG), Amp EG, LFOs, Virtual Patch; Arpeggiator; Vocoder; Hard Tune & Harmonizer; MOD, DELAY, REVERB, Routing & EQ; the name.
- Left alone: Color (a label) and Octave Shift (a playing setting); the OS 2.0 data is kept as read.
- Sending: every result as the whole program (40), as every change is (`send: 'all'`): about 0.5 s a morph step on the MIDI cable (1622 bytes), less over USB.
- Not run against its OS (encrypted); the definition's own simulator takes every result as sent.
