# Korg microKORG XL+

Virtual analog synthesizer and vocoder (2012): the microKORG XL (`docs/devices/korg-microkorg-xl.md`) with a new
PCM/DWGS wave set, new genres and factory programs, an auto power-off and its own SysEx model ID. The program (346
bytes), the global (100 bytes), the parameters, value texts and messages are the XL ones. Queue row 26
(intdocs/EDITOR_QUEUE.md); work state: `docs/devices/korg-microkorg-xl-handoff.md`.

Editor: `js/devices/defs/korg-microkorg-xl-plus.js`, built by `xlDevice()` of `korg-microkorg-xl.js` (messages,
reading, Branch Library, simulator, translator) with the XL+ model ID, names and global; tests
`tests/korg-microkorg-xl-plus.test.js`. **No microKORG XL+ is connected and its OS is not available** (Korg posts no
XL+ system update): nothing has run against the XL+ receiver. The editor sends exactly the XL editor's messages under
the XL+ model ID; those were validated against the XL OS 1.04 in an emulator (below: what carries over).

## Sources (`re/microkorg-xl/`, git-ignored; all public korg.com downloads)

- **Owner's Manual** E1 (2012), `dl/microKORG_XL_plus_OM_E1.pdf` (text `.txt`; the US page lists it 2017.03.17).
- **microKORG XL+ Sound Editor 1.0.0** for Windows (`dl/MkXL_Plus_Editor_100E.zip`), unpacked without running
  anything (`python -I tools/korg/is_stream.py Setup_E.exe stream`, then 7-Zip on the MSI and its cab) into
  `se-plus/`: `cab/mkxl_plus_soundeditor.exe` (the editor), `cab/microkorg_xl__sound_editor_o` (its manual, text in
  `se-plus/doc/se_plus_om.txt`) and six library files (the MSI File table names them): `_D629B963...` =
  `microKORG_XL+_FactoryPreset.mkxlp_all`, `_451299DB...` KorgUK, `_FF526241...` KorgUSA, `_07F14D16...` microKORG,
  `_C7CD8C82...` MS2KB, `_2C60ADA7...` MS2K. The editor in headless Ghidra: project `ghidra_se_plus`, queries with
  `sh re/microkorg-xl/se_plus.sh OUT dec:ADDR | refs:ADDR | str:TEXT | bytes:HEX | disp:VALUE` (`ghscripts/SeRefs.java`).
- For comparison: the XL Sound Editor 1.1 (`se/cab/mkxl_soundeditor.exe`, its library files in `dl/preset/`).
- **No XL+ system update and no XL+ MIDI implementation** on korg.com (US and JP download pages for the XL+, checked
  again 2026-12-01: manuals, Sound Editor Win / Mac 1.0.0, USB-MIDI driver). A korgforums.com thread (seen only as a search
  summary; the page did not load) reports an owner who got XL+ system files 1.00 and 1.01 (.vsb) from support; they
  are not published.

## What differs from the microKORG XL

| | microKORG XL | microKORG XL+ | Source |
|---|---|---|---|
| SysEx header | F0 42 3g 7E ff | **F0 42 3g 00 01 19 ff** | OM p.89; the Sound Editor's message templates (1A7EC8h on: 10, 1C pp 00, 0E, 12, 40, 4C, 51, 4E, 42, 41, answers 21-26) |
| Identity reply | family 7E 00, member 00 00 | **family 19 01** (member not checked) | the Sound Editor: FUN_004ee630 reads family / member / version from bytes 6-13 (14 bits, LSB first), FUN_004effc0 requires family code 99h (`CMP [EDI+998h], 99h`; the XL editor `CMP [EDI+998h], 7Eh`) |
| PCM/DWGS waves 1-28 | APIANO, ROSE EP, WURLY EP, VPM EP1, VPM EP2, CLAV1-3, ORGAN1-3, M1ORGAN, FULORGAN, VOXORGAN, PIPEORG, STRINGS, BRASS, GUITAR1 / 2, BASS1-3, BELL1-3, SYNPAD1-3 | **SG PIANO, ROSE EP, DYNO EP, WURLY EP, E GRAND, CLAV1-3, CXORGAN1 / 2, M1ORGAN1 / 2, VOX ORG1 / 2, TAPE FLT, TAPE STR, BRASS, GUITAR1 / 2, BASS1-3, BELL1-3, CHOIR, SYNPAD1 / 2** | OM p.39; the Sound Editor's *SynthPcm (365A71h) |
| PCM/DWGS waves 29-64 | SYNSINE1 ... NOISE4 | the same at the same numbers | OM p.39; *SynthPcm of both editors |
| Genres | VINTAGE, ROCK/POP, R&B/HIP HOP, JAZZ/FUSION, TECHNO/TRANCE, HOUSE/DISCO, D'N'B/BREAKS, FAVORITE | **70'S VINTAGE, ROCK, POP, HIPHOP, DANCE, DUBSTEP, ELECTRONICA, FAVORITE** | OM p.96-97 (Program List); *ProgramGenre |
| Categories | POLY SYNTH, BASS, LEAD, ARP/MOTION, PAD/STRINGS, KEYBOARD/BELL, S.E./HIT, VOCODER/AUDIO IN | the same | OM Program List; *ProgramCategory |
| Factory programs | A11 SYNBRASS ... B88 AUDIO IN | **A11 ANALOG ... B88 AUDIO IN**: 60 of them byte for byte XL factory programs (moved: A23 ROBOSYNC = XL A13 ...), 35 more under an XL name with changes (B16 WURLY EP = XL B36 but its PCM wave select 2 -> 3, WURLY EP's new number) | OM p.96-97; `microKORG_XL+_FactoryPreset.mkxlp_all` (128 names equal to the Program List, a test) |
| Global byte 99 | dummy (OS 1.04 does nothing with it) | **bit 0: A.PWR.OFF** DISABLE / 4 HOURS (on the GLOBAL page; factory setting enabled) | OM p.11, p.58; the Sound Editor's global record "Auto Power Off" (byte 99, bit 0, mask 1, 0-1, list Disable / 4 Hours) and its default global (126050h: byte 99 = 1) |
| Global byte 2 bits 0-1 | OS 1.04: INPUT1 / INPUT2 / INPUT1+2, no page, no effect | named **Audio In Thru** (Off / Ext 1+2, 0-1) by the Sound Editor, no GLOBAL page (OM p.57-58); AUDIO IN THRU is SHIFT + VOCODER (OM p.13) | the Sound Editor's global record; both Sound Editors name it so (below) |
| Program format, parameters, other global settings | | the same | below |
| Library file chunks | "6140" | "6141" (the same layout) | the preset files |

Everything else Korg's two Sound Editors hold is equal: their static parameter tables (277 records: display name,
byte, bit, mask, range, value list; parsed by `soundEditor()` in the test) differ only by Auto Power Off, and their
value lists only by *ProgramGenre, *SynthPcm and *AutoPowerOff. The XL+ Sound Editor's "Import microKORG XL Library
Data" (its manual p.24; FUN_004ac680 / FUN_004ac1b0 read "6140AllD" files) copies each XL program's 346 bytes and the
100-byte global unchanged. Its embedded INIT program (12C0C0h) is the XL OS INIT program but for the effect byte 0
bit 7 (set, like the XL Sound Editor's). The Owner's Manual's MIDI chapter is the XL one but for the model ID (its
dump sizes p.29, "1 Prog 402 Bytes", "Global 121 Bytes", are the XL figures: with the 3-byte ID they are 404 and 123).

The XL+ factory programs and the four other library files read with the XL program parameters: the same free bits
and leftovers as the XL factory programs, PCM wave selects below 64, every value in range as the XL OS getters read
it (the stored band pans of 0 and effect parameters with bit 7 set read clamped, as in the XL factory programs). The microKORG, MS2K and MS2KB library files
hold the XL Sound Editor's programs and global byte for byte.

## Byte 15 bits 0-3 and global byte 2 in both Sound Editors

- **Program byte 15 bits 0-3**: both Sound Editors call it "Category" with *Category (Bass, Lead, Synth Hard, Synth
  Soft, Motion, Strings/Pad, Keyboard, Guitar/Pluck, Bell/Decay, Hit/Drum, S.E, Arp/Seq, Split, Audio In, Vocoder,
  User) and their program lists show it; the factory programs hold matching values (MG BASS Bass, ROBOSYNC Lead, VOC
  PULS Vocoder ...). The XL OS has the record (sub ID 1Ch) without display text and takes it from a 41 (checked in the
  emulator). Both editors show it as Category now.
- **Global byte 2 bits 0-1**: both Sound Editors call it "Audio In Thru" (Off / Ext 1+2). On the XL (OS 1.04) the
  THRU of SHIFT + VOCODER is a RAM flag (0C03E048 + 1Ch: FUN_0c042b92 toggles it and shows THRU ON / THRU OFF; boot
  and FUN_0c041438 clear it), not this byte. The XL editor keeps the OS texts, the XL+ editor the Sound Editor ones.

## The editor

- **Program**: the XL program list (`PROGRAM` of korg-microkorg-xl.js) with the XL+ PCM/DWGS names; help texts say
  where a behaviour is the XL OS's (OSC1 class memories, effect sync switches, the LFO start phase, formant hold).
- **Messages**: the XL ones under 00 01 19: 10 / 1C pp 00 / 0E requests, 40 / 4C / 51 dumps, 11 pp 00 writes, 41 live
  edits (ID, sub ID, shown value, 14 bits LSB first). The Sound Editor's receive code for 41 (FUN_004eeaf0) reads the
  same LSB-first 14-bit fields and treats ID 0 sub IDs 0-7 as the name, as the XL OS does.
- **Slots**: the 8 XL+ genres, 16 programs each (bank A and B categories), labels A11-B88; Play bank select 00 00 and
  a program change; Store 40 + 11 pp 00; the complete dump 10, 128 x 1C, 0E.
- **Global**: the XL global, with Audio In Thru (byte 2 bits 0-1, Sound Editor texts) and Auto Power Off (byte 99 bit
  0, DISABLE / 4 HOURS as the display shows them) on the Global tab; Memory Protect, MIDI channel, Routing and SysEx
  filter read only (the XL OS keeps the unit's own on a global dump). Send writes the 51 (notLive). The initial global
  is the XL+ Sound Editor's default: the XL factory global with Auto Power Off 4 HOURS and byte 97 FFh.
- **Identity**: family 19 01, any member (as the Sound Editor); shown as "Korg microKORG XL+ (OS x.yy)" with the XL's
  version byte layout. The simulator answers 1.01 (unknown).
- **Translator**: the XL one (family `korg-microkorg-xl`, model `korg-microkorg-xl-plus`, the whole program in
  `extra`). **XL <-> XL+**: the 346 bytes go across unchanged, as the Sound Editor imports them, but the PCM/DWGS wave
  select of each timbre (byte +19) moves to the wave of the same name: WURLY EP (XL 3 <-> XL+ 4), SYNPAD1 (26 <-> 27),
  SYNPAD2 (27 <-> 28); a wave the other model lacks keeps its number and the report says which wave plays instead
  (`convertPcm`). Same-named waves are assumed to be the same multisample (Korg moved WURLY EP that way when it made the
  XL+ factory program of that name).
- No other device claims its messages or identity (the M1's model ID is 19 in F0 42 3g 19; its identity family 19 00).
  Port names: "microKORG XL" and "microKORG XL+" give the same name form (`modelForms`), so a port name alone
  offers both; the identity reply and the requests (different headers) tell them apart.

## Validation: what carries over from the XL emulator

Checked here (tests, no unit): every message of the XL+ editor (requests, dumps, Store, Play, the complete dump, the
global Send, and the 41 / 40 of every program parameter at its ends and middle with every effect type) is the XL
editor's message with 00 01 19 in place of 7E; the XL+ Sound Editor's lists and records against the editor; the
factory programs against the Program List; the simulator (identity, Search Device, requests, live edits, Store,
names, global with Auto Power Off and the keep rule); Branch Library items; the translator both ways.

- **Carries over** (as far as the XL+ OS treats these messages as XL OS 1.04 does): what the XL check plan showed for
  the message bodies and the program / global bytes: the 346-byte program and 100-byte global as the receiver takes
  them, every parameter value as its 41 setter writes it, the OSC1 control class memories (whole program for wave /
  OSC MOD), the effect type defaults and sync switches moving the CTRL assigns, the LFO start phase, the formant hold
  levels (whole program), the unused bits, the global keep rules (Memory Protect, channel, Routing, SysEx filter), no
  answer to a 41, the value texts drawn on the LCD. The XL+ Sound Editor's identical tables and byte-for-byte import of
  XL data say the format is the same; the OS behaviour is the XL's.
- **Does not carry over** (not run on an XL+ OS): the XL+ receiver itself (its header handling, answers 21-26,
  Memory Protect, the 12 / 4E / 7F leftovers), its identity member and version bytes, Search Device, whether it takes
  11 pp 00 (Store) and 41 the same way, the PCM wave count (the XL OS counts the waves from its PCM data), what it does
  with byte 99 (Auto Power Off) and byte 2 (Audio In Thru) from a global dump, its own factory global (the preset file
  and the Sound Editor disagree on byte 99; the Owner's Manual says the auto power-off is on at the factory).

## Left

- A hardware check (back up first: 0E, 10, 128 x 1C): identity, the requests, live edits (41: no answer as the XL?),
  the OSC1 class memories, Store (40 + 11), Play, the global with Auto Power Off and Audio In Thru, the keep rules, the
  complete dump and its send-back.
- The XL+ OS (1.00 / 1.01, not published): with it the emulator (tools/korg/mkxl_machine.mjs) could run the XL+
  receiver as it runs the XL one.

## Name box

Program name: 8 characters, printable ASCII, each changed character sent as its 41 (ID 0, sub ID 0-7), as on the XL. (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 60)

The Generator page is the generic one (`js/devices/generic/generator.js`, `views/generator.js`); the settings are `GENERATOR` in korg-microkorg-xl.js (the XL and the XL+ share it).
- Parts: the Program page's cards: Voice (voice mode, scale, arp assign, split key); for each timbre T1 / T2: Voice & Pitch (with the knob assigns), Oscillators, Mixer, Filters, Amp, EGs, LFOs, Virtual Patch, EQ; Vocoder, Vocoder Bands, Vocoder Filter; MST FX1, MST FX2; Arpeggio (with its steps); the name.
- Left alone: Category (a label), Octave and Latch (playing settings), timbre 2's MIDI Ch (MULTI: the MIDI channels page), the formant hold levels (typed values), byte 208 bit 6 (read only).
- Sending: the whole program once, then each change as its 41 when that is quicker (the changes the Program page sends as the whole program, the OSC1 wave and OSC MOD or an LFO start phase, go so here too), else the whole program; the page counts the pause the unit takes after a whole program (def.gapAfter, 150 ms).
- Checked in the emulator of the XL OS 1.04 (`node tools/korg/gen_check.mjs xl`): 12 generated programs sent whole, then each as the page sends it after the one before: the edit buffer equal after each. Not run against an XL+ OS (none is published).
- Speed (Node, this PC): a brood of 16 about 50 ms, a morph step about 3 ms.
