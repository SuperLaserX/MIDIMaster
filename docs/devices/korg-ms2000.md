# Korg MS2000 / MS2000R / MS2000B / MS2000BR

Virtual analog synthesizer with vocoder (2000). MS2000: 44-key keyboard; MS2000R: rack (16 keys on the panel
for the note test); MS2000B / MS2000BR: the black editions of the same two. One OS image for all: it carries both
model names ("KeyBoard:MS-2000" / "Rack : MS-2000R", "MS2000" / "MS2000R") and tells them apart by a port pin
(PORTA bit 5: 1 keyboard, 0 rack; 006D56, 020534), which also sets the identity member (01h / 08h, checked by
running the OS both ways).

Editor: `js/devices/defs/korg-ms2000.js` (+ `korg-ms2000-translate.js`); tests `tests/korg-ms2000.test.js`. A full
editor: every criterion of `js/devices/levels.js` met (stage 3, 2026-12-01).
Work state and stage plan: `docs/devices/korg-ms2000-handoff.md`.

## Sources

- Korg's MS2000(R) MIDI Implementation rev 1.1 (2000-01-05), `re/ms2000/docs/MS2000_MIDIimp.TXT` (Korg USA
  download library, MS2000 manuals).
- OS 1.05: `z:/firmwares/korg/MS2000/MS2KOS105.zip` -> `re/ms2000/fw/os105/X811v105.sys` (256 KB) with Korg's
  update notes (MS2000OS.doc: 1.01-1.05 changes). Strings: `re/ms2000/fw/os105_strings.txt`.
- `MS2000_Full_Firmware.rar` -> `re/ms2000/fw/full/`: `flash.bin` (1 MB flash dump), `hd44780_a00.bin` (the LCD
  character ROM), `full FW/boot-362.ms2000.bin` (768 bytes).
- The unit: an MS2000R, OS 1.05, on "2- MS2000" (backup `re/ms2000/backup/2026-12-01/INDEX.md`).

## CPU, board and images

- **Hitachi H8S** (H8S/2357 family, advanced mode): the H8S/2000 instructions are used (STM / LDM, EXR with
  interrupt control mode 2, bit instructions on @aa:32, shifts by 2). Vector table at 0 (reset 000810h).
- Memory: flash 000000-0FFFFF (16 bit, AMD command set: unlock 5555 / 2AAA, A0 program, 80 + 30 sector erase;
  the OS copies its flash routines from 430200 to 400000 at start and runs them from RAM), RAM 400000-47FFFF,
  on-chip RAM FFDC00-FFFBFF. MIDI on SCI1 (vectors 84-86), the DSP link on SCI0 fed by DMAC channel 0B, timers
  TPU2 / TPU4 (vectors 44 / 56). LCD: an HD44780 in 4-bit mode on port 2; the OS builds the 2 x 16 screen in
  402D92 and sends changed characters from its main loop (006F4E). Panel keys: rows selected by P5DR bits 0-2,
  read on PORT6 (0 = pressed).
- RAM: edit buffer 402E0E (254 bytes, the dump layout), compare buffer 402F0C, the copies 40300A / 403108 (the
  Voice Mode swap), global 403206 (200 bytes, the dump layout), global MIDI channel 40320F.
- `flash.bin`: 000000-03FFFF an OS (not byte-equal to 1.05: 133398 bytes differ; not identified), 040000 a
  "KORG 01 00 58 01" block (DSP / wave data), **0A0000 "KORG 01 00 58 02" = the user memory**: global at 0A0010,
  128 programs at 0A0400 (the OS reads its programs there: checked by running it; a 51 global dump or a program
  write erases and rewrites this 64 KB sector), **0B0000 the preload (factory) set** (128 programs, read by
  GLOBAL MEMORY "Preload"): 125 of this unit's 128 programs equal it (it differs at A01, A02, F05), 0D0000 /
  0E0000 tables. (Stage 1 had the two blocks the other way round.)

## The OS in an emulator

`tools/korg/ms2000_h8s.mjs` (the H8S additions to the H8/300H core `tools/novation/h8/cpu.mjs`) and
`tools/korg/ms2000_machine.mjs` (the board: flash with the OS 1.05 image over `flash.bin`, RAM, SCI1 MIDI,
SCI0 / DMAC as far as the DSP link needs, TPU, interrupt priorities, the panel, the model pin, the flash
commands, the LCD as the OS sends it). The OS boots to its Program Play page ("A01:Stab Saw") in 12 M cycles
(0.3 s), answers every SysEx message as the unit does, and draws its pages.

- `tools/korg/ms2000_texts.mjs run / merge`: every program parameter, every value of the editor's range and one
  beyond each end, sent as 41 changes to the OS in LCD Edit mode (contexts: A01 Single; timbre 2 in Dual; the
  vocoder in Vocoder; DWGS with OSC1 Wave DWGS; Control 1 / 2 for each wave; Trigger with Assign Mono; Detune
  with Assign Unison; motion steps and Motion with the lane Knob on Pitch, Step Length and Cutoff; Sync Note
  with Tempo Sync on): the reply, the screen and where the value lands (10 read back): 32 000 changes,
  `re/ms2000/work/texts.json`. `tests/korg-ms2000.test.js` compares every value text with the editor's (16 000+
  values) and checks every value stored where the definition reads it.
- `tools/korg/ms2000_global.mjs`: the GLOBAL pages (list at 35D20) drawn by the OS page routine (00B584) for all
  256 values of the byte each shows: `re/ms2000/work/global_texts.json`, compared by the tests.
- The tests also run the OS against the editor's live-edit code (the refused edit below).

## SysEx

`F0 42 3g 58 ff ... F7`, g = global channel (identity reply byte 2). Identity: `F0 7E 0g 06 02 42 58 00 mm 00
v1 v2 v3 v4 F7`, mm 01 MS2000, 08 MS2000R; this unit: `05 01 01 00` (OS 1.05).

| Func | Message | Notes (checked on the MS2000R, 2026-12-01) |
|---|---|---|
| 12 | mode request | -> 42 `m 00 00 04`: 0 Program Play, 1 LCD Edit, 2 Global |
| 10 | current program request | -> 40, 297 bytes (254 packed), after 0.1 s |
| 1C | all programs request | -> 4C, 37163 bytes, first byte after 0.33 s, 11.8 s on DIN |
| 0E | global request | -> 51, 235 bytes (200 packed) |
| 0F | all data request | -> 50, 37392 bytes (programs then global), 11.9 s |
| 40 | current program dump | into the edit buffer, in Program Play too; reply 23 after 0.29 s |
| 4C / 51 / 50 | dumps | into memory (23 / 24 protected); each is written into the user flash sector at once, and a 4C / 50 then reloads the current program into the edit buffer (OS 1.05, Program Play and LCD Edit). The 4C and 50 (37 KB) sent whole through this unit's MIDI interface (python-rtmidi, Windows MME) come back 24 after 4 s: the message reaches the unit damaged; the OS in the emulator takes the same files (23). 40 + 11 and 51 work: the Branch Library sends a 4C / 50 that way (below) |
| 11 00 pp | program write request | the edit buffer into program pp (21 / 22); the 21 comes after the flash work (about a second on the unit; a message sent meanwhile is lost) |
| 4E m 00 | mode change | 23 |
| 41 pl ph vl vh | parameter change | 14-bit ID and 14-bit signed value; **only in LCD Edit mode**: Program Play answers 24 DATA LOAD ERROR. Edits stay in the edit buffer when the mode goes back to Program Play |

All dumps are 7-in-8 packed (each group of 8: a byte of top bits, bit n = byte n, then 7 bytes). SysEx is only
taken with Global "SystemEx" ENA (global byte 16 bit 7; on in this unit).

## Program (254 bytes)

Tables 1-4 of the MIDI implementation; parameter IDs Tables 8, 10, 11. The editor's parameters
(`PROGRAM` in korg-ms2000.js) carry both: the dump place (offset / bits) and the 41 ID, with the shown value
(the "64 +/- n" bytes as bias 64; the timbre MIDI channel and Swing signed). The live sweep checks both at once.

- 0-11 name (ASCII), 12 and 13 **carry values** in every program though the table says "not use": byte 13 is a
  sound category in the factory bank (3 every bass, 10 the vocoder programs, 11 INIT / AudioIn INIT, 6 pads,
  2 leads, 5 keyboards / organs ...), byte 12 is 0-2. The OS never shows or uses them (Value texts, below): the
  editor keeps them and has no parameter for them. 14, 15, 37 zero in every program (Table 1 "not use"; no page
  shows them either: the program pages show only the parameter IDs of Tables 8, 10, 11).
- 16 b6-7 Timbre Voice (1+3, 2+2, 3+1), b4-5 Voice Mode (Single, Split, Dual, Vocoder), 17 Scale Key / Type,
  18 Split Point, 19-22 Delay FX (b7 Tempo Sync, b0-3 Time Base, Time, Depth, Type), 23-25 Mod FX, 26-29 EQ,
  30-31 arpeggio tempo (20-300, high byte first), 32 b7 On, b6 Latch, b4-5 Target, b0 Key Sync, 33 b0-3 Type,
  b4-7 Range, 34 Gate, 35 Resolution, 36 Swing (signed).
- Timbre 1 at 38, timbre 2 at 146 (108 bytes each, Table 2); Vocoder mode: the vocoder at 38-115 (Table 4),
  116-253 zero in the factory vocoder programs.
- **Vocoder byte +1 holds Priority (b0-1) and EG 1 / EG 2 Reset (b4 / b5)** as a timbre does, with parameter
  IDs 164, 166, 167, which Table 11 calls "none": the OS 1.05 has their pages (VOICE, EG 1, EG 2) and stores them
  (found running the OS, checked on the unit: H09 "Vocoder Ens" in the edit buffer, 41 164 2 / 166 0 / 167 0 ->
  byte 39 01110000 -> 01000010; the factory vocoder programs hold both resets on). The definition has them.
- Unused bits are zero in all 128 programs of the unit (16 b0-3, 19 b4-6, 32 b1, timbre +1 b2, +11, +12 b2-3
  b6-7, +15 b7, +27 b1-5 b7, +38 / +41 b2-3 b6-7, +40 / +43 b5-6, +52 b5, SEQ +1 b1-7; vocoder +11, +12 b1-7,
  +13, +14 b7, +29 b1-7).

## Value texts

Every text is the one the OS 1.05 shows (above); the editor leaves out the LCD padding and the leading zeros of
its number fields ("+05" -> "+5", "064" -> "64", "[%]" -> "%", "[cent]" -> " cent"). Pages are built from
records (page list 31DD0 for the program pages, 35D20 for GLOBAL; commands: strings, routines, value fields with
a parameter ID, a list or a display routine). Built-up texts found this way:
- the 64 DWGS names ("01 SynSine1" ... "64 Voice4": SynSine1-7, SynBass1-7, SynWave1-9, 5thWave1-3, Digi1-8,
  Endless, E.Piano1-4, Organ1-7, Clav1-2, Guitar1-3, Bass1-5, Bell1-4, Voice1-4), from the word list at 2EED8;
- custom characters: 0 / 1 arrows, 2 "-1" (the octave of C-1), 3 a note (the tempo "note=120"), 4 the mode mark
  (inverse E edit, G global, P program);
- the patch pages show "SOURCE >DESTINATION" on one line (Velocty, KBD Trk, OSC2Ptch, OSC1Ctr1, NoiseLvl,
  LFO2Freq), the vocoder carrier wave 3 is "Sin" (Sin(Cross) on the timbres), MIDI ch "01G": G marks the
  channel equal to the global one, EQ "40 Hz" / "1.00kHz", Swing "+010[%]", Detune "05[cent]";
- labels as the pages show them: HiEQFreq / HiEQGain / LowEQFreq / LowEQGain, Gate Time, Sync Note (the delay
  time base and the LFO note), OSC Mod, Amp Sw, EG Reset, Seq Type, Mod Src, Detune, CH[01]-CH[16].
- No page: Arpeggio on/off, Latch and SEQ on/off (keys with a LED).
- Bytes 12-13 of a program are **never shown or used by the OS**, nor bytes 14, 15, 37 and byte 11 of each timbre
  (the vocoder's 11 is the same byte): no instruction addresses them; running every page of every parameter in
  both layouts, notes, program changes and all dumps, only block copies read them
  (00368A saves bytes 0-37 on a SysEx edit, 01CECA / 01CEDA copy the edit and compare buffers, 003D00 sends a
  dump). Factory programs hold Korg data there (byte 13 a sound category); the editor keeps them as they are
  and has no parameter for them.

## Global (200 bytes)

Table 6; no parameter IDs (51 dump only). The editor's object (page Global: GLOBAL, MEMORY, MIDI, MIDI FILTER,
PEDAL&SW; Ctrl Change; User Scale; Program Change Map) has every byte and bit a GLOBAL page shows, with its
texts (Mst.Tune 430.0-450.0 Hz, Vel.Curve 1-8 / CONST, A.SwFunc Damper ... Arpegio, MIDI1 / MIDI2 P.Bend,
A.Touch, CC#0-95, the 41 CC map functions Portament ... DelayDepth, KEY[C]-KEY[B] in cents, P.Chg[000]-[127] to
A01-H16 or OFF). Not shown by any page and so not parameters: bytes 12-13 and 59 (the 42nd CC map byte, "dummy"
in Table 6), byte 2 bits 1-7, 5 bits 4-7, 6 bits 4-5, 7 bits 3-7, 8 bits 2-7, 16 bits 2-6, 17 bits 1, 3-5, 7.
Audio In Thru (GLOBAL, rack) is kept outside the global data (FFF700) and is not in any dump.

A 51 global dump is written into the user flash sector at once (erase and rewrite, about a second; 24 with
Memory Protect on): the editor sends the global with Send to MS2000, not on each change.

## Branch Library send-back (stage 3)

The definition gives the Branch Library page (`js/devices/generic/views/librarian.js` sendMessages) three hooks:
- **rewriteOnSend:** a whole 4C or 50 goes as the program items do: for each program 40 (into the edit buffer)
  then 11 00 pp, then the global (51) of an all data dump, then the edit buffer of the dump again when the entry
  has one before the 4C / 50 (a complete dump: 40, 50). A whole 50 / 4C ends with the current program reloaded
  into the edit buffer (found running the OS 1.05, either mode); the writes leave the last program there, so the
  dump's own edit buffer goes again. Besides: a dump taken on another global channel goes on the unit's (the
  MS2000 takes SysEx on its global channel only); a 41 goes after 4E 01 00 (LCD Edit only).
- **awaitOnSend:** each 11 waits for 21 / 22 (24 / 26 count as refused too), each 40 / 51 / 4C / 50 for 23 / 24
  (26), each 4E / 41 for 23 / 24 / 26; 5 s, a whole 4C / 50 its 13 s on the wire more. Running the OS 1.05: after
  an 11 its flash work (erase and rewrite of the 64 KB user sector) runs 3.1-8.0 M cycles after the message and the
  21 comes at 17 M; after a 51 the work runs 2.1-7.0 M and the 23 comes at 16 M: the answer always follows the
  write, so the next message is safe once it has come. Memory Protect on: 40 23, 11 22, 51 / 4C / 50 24 (the
  page counts the refusals).
- **skipOnSend:** answers of the MS2000 (21, 22, 23, 24, 26, 42), requests (0E, 0F, 10, 12, 1C) and incomplete
  dumps are left out (the page says how many).
- Library items: no item holds the whole 50 (its 128 programs and the global are items, so a selection never
  writes a program twice); the edit buffer item comes last, so a selection sent back ends with it.
- A complete dump sent back takes about 5.5 minutes on DIN (322 s on the MS2000R: 2.5 s a program with its two
  answers and the 150 ms SysEx gap) and rewrites the user flash sector 128 times (one erase per program write;
  the sector holds all programs and the global).

Emulator check (`tools/korg/ms2000_sendback.mjs emu`, `re/ms2000/work/sendback_emu.json`): the page's own send
code (librarianView on a fake DOM, a DeviceClient) with the OS 1.05 as the unit: its complete dump with eight
programs rotated (A03-A06, H09-H12) and A10 as the edit buffer: 130 x 40, 128 x 11, 1 x 51 sent, 131 x 23 and
128 x 21 answered, the all data and the edit buffer read back equal; the same dump sent whole (50) to a second
OS: the user flash sector (0A0000-0AFFFF) identical byte for byte.

## What the unit does itself (found on the MS2000R, 2026-12-01)

- **41 only in LCD Edit mode.** Program Play answers 24; the editor sends 4E 01 00 before its first change.
  Edits stay when the mode goes back to Program Play.
- **Program changes only in Program Play.** In LCD Edit a program change is ignored (the edit buffer stays); Play
  and the slot read send 4E 00 00 first.
- **Unison Detune of a timbre** (IDs 042 / 0D2) is acknowledged (23) but kept unless that timbre's Assign is Unison.
  The vocoder's Unison Detune (162) is taken in any Assign mode. The editor shows the timbre one read only outside
  Unison.
- **Changes of the other layout are refused** with 26 DATA FORMAT ERROR: vocoder IDs on a synth program, timbre IDs
  on a vocoder program. Timbre 2 IDs on a Single program are taken (written into the unused timbre 2 bytes).
- **Voice Mode across Vocoder swaps the sound data.** The MS2000 keeps two hidden copies: the last synth timbres
  (38-253) and the last vocoder data (38-115) of its edit buffer, saved whenever the edit buffer leaves that kind
  (a Voice Mode change or a 40 load of the other kind) and brought back by the next Voice Mode change into that kind;
  116-253 are zeroed in Vocoder mode. Seen: Vocoder to Single / Split / Dual gave the timbres of D07 (the last synth
  program in the edit buffer, byte for byte); Single to Vocoder gave the H09 vocoder data with its last parameter
  change (Ch 16 Pan R63). Single / Split / Dual among themselves change only byte 16. The editor keeps its own copies
  the same way (first time: INIT Program timbres, the factory H09 "Vocoder Ens" vocoder data) and sends such a
  change as the whole program (40), so the edit buffer holds what the editor shows. The two hidden copies cannot be
  read over MIDI (volatile; a power cycle presumably clears them: to check in the firmware).
- 11 00 pp works in either mode (21 WRITE COMPLETED, Memory Protect Off).
- **The user can leave LCD Edit on the panel** without the unit saying so; the next 41 is then answered 24. The
  editor sends the changes of the last 2 s again after 4E 01 00 (once; checked on the unit and in the emulator).

Found running the OS 1.05 (receiver, `tools/korg/ms2000_texts.mjs`):
- **41 values are not checked.** A value beyond the range is acknowledged (23) and its bits are stored in the
  field as sent (the screen shows the nearest end): Split Point 128 stays 128, -1 becomes 255. Virtual patch
  sources and destinations 8-15 (a -1 or 8 sent to them) **crash the OS**: its routing jump tables have 8 entries
  (018CEE ... 01991C). The editor never sends a value outside the range.
- Unison Detune: each timbre's is stored only while that timbre's Assign is Unison (all nine Assign pairs run).
- Motion: with the lane Knob on Step Length the screen shows Step whatever the byte holds (the editor shows it so).
- The Arpeggio, Latch and SEQ on/off changes are taken with no page (they are panel keys with a LED).
- The arpeggiator sends no notes to MIDI OUT (the unit with MIDI clock, and the OS in the emulator with the
  internal clock): its settings are checked by the sweep and the screens, its sound only by ear.

## Live checks (MS2000R, OS 1.05, 2026-12-01)

- **Parameter sweep** (`tools/korg/ms2000_plan.mjs` + `ms2000live.py plan`): every program parameter of the
  definition (358) sent as 41 changes onto unit programs in the edit buffer (A01 Single for common and timbre 1, A06
  Dual for timbre 2, H09 Vocoder for the vocoder), up to three values each (minimum, maximum, middle), each followed
  by a 10 read: 851 steps, then 18 Unison Detune steps on A06 / H09 with Assign Unison. Every change replied 23 and
  left exactly the bytes the definition computes (offset, bits, bias, signed, two-byte tempo); results
  `re/ms2000/live/result_sweep.json`, `result_unison.json` (pinned by `tests/korg-ms2000.test.js` when present).
  Recorded besides: Voice Mode changes (above) and the cross-layout changes.
- **Send:** 40 into the edit buffer in Program Play and LCD Edit (23 after 0.29 s), read back equal.
- **Store:** a test program "MM STORE 1" stored into H16 by 40 + 11 00 7F (21); H16 read back by a program change
  and by the 4C bank dump equal; the other 127 programs unchanged. H16 then stored back from the backup the same way.
- **Play / slot read:** 4E 00 + program change A03, H16, A01: the edit buffer equals each program.
- **End state:** current program, global, all programs, all data and mode identical to the backup byte for byte
  (`re/ms2000/live/verify1/`).

Stage 2 (2026-12-01), the editor's own code (the definition) over a MIDI bridge (`tools/korg/ms2000_live2.mjs`,
`tools/korg/midi_bridge.py`; log `re/ms2000/live/stage2/live2.json`):
- **Refused edit sent again:** a change in LCD Edit (23 23), 4E 00 as the panel EXIT does, the next change: 24,
  the definition's resend (4E 01 + the change): 23 23, the edit buffer holds it.
- **Global object:** read (0E -> 51, equal to the backup), sent unchanged with Send (51: 23, read back equal), sent
  with A.SwMode changed (23, read back changed), sent back as it was (23, equal to the backup).
- **Branch Library item:** program H16 from the backup bank dump sent back by its item messages (40 + 11 00 7F:
  23, 21), read back equal.
- **Complete dump:** the definition's fullDump (10, 0F): 40 and 50, 131 Branch Library items (the edit buffer,
  128 programs, the global, the all data message; since stage 3 130: no item for the whole message), the data
  equal to the backup. Its all data message sent back whole: 24 (above: the interface), nothing written.
- **Arpeggiator:** Type, Range, Tempo, Resolution, Gate Time, Key Sync, Latch, on / off through the editor: each
  23 (no notes come out of MIDI OUT, above).
- **Vocoder Priority / EG Resets** (IDs 164, 166, 167, above) on H09 in the edit buffer, read back.
- **Three program items back to back** (H14-H16 from the backup, 40 + 11 each, no wait): replies 23 21 23 23 21:
  one write request got no answer while the MS2000 wrote the one before (about a second of flash). The contents
  were the same as before, so the loss is not visible in the data: items need a wait for each 21.
- **End state:** Program Play, A01 in the edit buffer, all data identical to the backup byte for byte.

Stage 3 (2026-12-01), the Branch Library send-back through the page's own send code (`tools/korg/ms2000_sendback.mjs
live`: librarianView with the definition's rewriteOnSend / skipOnSend / awaitOnSend, a DeviceClient with the app's
MIDI defaults (150 ms SysEx gap, 2900 bytes/s), midi_bridge.py; log `re/ms2000/live/stage3/sendback.json`, the
sent entries `sendback.json.complete.syx`, `sendback.json.rotated.syx`). Each entry opened with all items selected,
Send selected; then the current program, all data and the mode read back:
- **The unit's complete dump** (fullDump: 10, 0F) sent back: 130 x 40, 128 x 11, 1 x 51; 131 x 23 and 128 x 21
  back (no refusal, nothing unanswered), 322 s; all data, the global and the edit buffer read back equal, Program Play.
- **A dump with eight programs rotated** (A03-A06, H09-H12: synth and vocoder programs; each takes the one before,
  the last the first) and A10 as the edit buffer: the same counts, 315 s; every program read back as rotated, the
  global equal, A10 in the edit buffer: the writes land.
- **The backup** (`re/ms2000/backup/2026-12-01`: current-program.syx + all.syx as one entry) sent back: the same
  counts, 313 s; all programs, the global and the A01 edit buffer read back equal.
- **End state:** Program Play; the current program, all data, the global, all programs and the mode answers equal
  to the backup files byte for byte. Nothing holds "2- MS2000".

## Name box

Program name: 12 characters 20h-7Fh (letters, digits and the OS 1.05 symbol list at 02FE4A: space to /, : to @, [ to ` and { to 7Fh) as the HD44780 LCD (A00 ROM, hd44780_a00.bin in the full dump) shows them: 5Ch the yen sign, 7Eh / 7Fh arrows; sent with the whole program (the name has no parameter ID). (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 60)

The Generator page is the generic one (`js/devices/generic/generator.js`, `views/generator.js`); the settings are `GENERATOR` in korg-ms2000.js.
- Parts: the Program page's cards: Voice, Effects & EQ, Arpeggio (Common); for each timbre T1 / T2: Voice & Pitch, Oscillators, Mixer, Filter, Amp, EGs, LFOs, Virtual Patch, Motion SEQ; the vocoder: Voice & Pitch, Carrier (OSC 1, Mixer, Audio In 2), Filter, Amp & EGs, LFOs, Channels; the name.
- Left alone: each timbre's and the vocoder's MIDI Ch (the MIDI channels page) and the LATCH key; the bytes the program only copies are not parameters.
- Voice Mode is made first. Across Vocoder a result takes the other kind's bytes from INIT Program (synth) or the factory H09 vocoder data, then its settings from the parent of that kind (so a child of a synth and a vocoder program is either kind). The editor's own memory of the last synth / vocoder settings (Voice Mode on the Program page) is neither used nor changed (`write`).
- Sending: Play sends the whole program (40). The morpher sends it once, then each change as its parameter change (41, LCD Edit first) when that is quicker, else the whole program (`shorter: 'time'`: a change is 10 bytes and the 20 ms pause, the program 297 bytes). A Voice Mode change across Vocoder is always the whole program; a parameter of the other kind (a vocoder one in a synth program: the MS2000 refuses it, 26) sends nothing, its bytes go with the parameters of the program's kind.
- The pad also offers the timbres' and the vocoder's knobs (named by part where they repeat, "T1 Filter: Cutoff"); a knob the sound does not use (timbre 2 in Single) stays as it is.
- Checked in the emulator of its OS 1.05 (`node tools/korg/gen_check.mjs ms2000`, and `--seed=2`): 12 generated programs (random, mix, mutate, patch maker, morph steps across Vocoder and within a mode, a pad move) sent whole, then each as the page sends it after the one before (the 41 changes, or the whole program): the edit buffer equal after each.
- Speed (Node, this PC): a brood of 16 about 35 ms, a morph step about 2 ms; on the MIDI cable a morph step is one or a few 41s, or the whole program (about 0.1 s).
