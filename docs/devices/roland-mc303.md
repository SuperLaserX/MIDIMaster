# Roland MC-303 Groovebox: MIDI implementation (research draft, stage 1)

Queue row 56. A research draft: what the MC-303 sends and takes, read from Roland's own documents,
its OS and the unit on "MIDI (OCTA-CAPTURE)". No editor yet (stage 2). The generic groovebox
controls the editor will use are designed in `intdocs/GROOVEBOX_CONTROLS.md`.

Sources, each marked where it is used: **[M]** the owner's manual (1996 scan; its MIDI implementation
"Version 1.00, Mar. 25 1996" pp. 101-116, the two implementation charts, and the v1.03 insert "New
Features Have Been added"), **[S]** the service notes (May 1996), **[F]** the firmware (Program OS
1.03, IC 7, and Data ROM 1.0, IC 8, from `z:\firmwares\Roland MC-303 v1.03.zip`), **[U]** the unit
(2026-12-10).

## Hardware

- **CPU: Fujitsu MB90705**, an F²MC-16L microcontroller [S parts list, IC1] — not a Hitachi part.
  The 512 KB program EPROM (IC 7, 27C4096 / HN27C4000G) is mapped at F80000h-FFFFFFh; the interrupt
  and CALLV vectors are the last 400h bytes (reset FF:05C9, mode 80h) [F]. The OS is compiled C
  (LINK / UNLINK frames, RW3 as the frame pointer); most routines are reached through function
  pointers.
- Data ROM (IC 8, 4 Mbit mask ROM, "RolandMC-303N 00-100-09"): a directory of blocks: PTBD (pattern
  bank data, 7B290h), RPBD (RPS bank, 7B4A4h), PTIF (pattern info, A062h), RPSU (RPS setup, 6F1D8h),
  nPTN / nRPS (counts) [F]. The 300 preset patterns and the RPS phrases are here.
- Sound: PCM custom TC6116AF with a 32 Mbit wave ROM (µPD23C32000-364) and a 256K PSRAM; 28 voices
  [M]. 448 tones, rhythm sets [M].
- RAM: two 1 Mbit SRAMs (KM681000), battery backed (CR2032) [S]. The OS keeps its work RAM at A0:xxxx
  and A1:xxxx [F].
- **Display: two 3-character 7-segment LED displays, CURRENT and NEXT** [S, M] — no LCD. Every screen
  text is three 7-segment shapes (see "Screen texts").

## Tools (this row)

| Tool | What it does |
|---|---|
| `tools/roland/mc303/f2dis/` (`build.bat`, `f2dis.cpp`, `emu.h`) | An F²MC-16 listing tool: MAME's BSD-licensed disassembler (`f2mc16d.cpp`, fetched into `re/roland/mc303/mame/`, not in git) compiled with a small stand-in for MAME's headers, driven by a recursive descent from the vectors and an entries file. Built with Visual Studio's C++ tools into `re/roland/mc303/bin/f2dis.exe`. Ghidra 12.1.4 has no F²MC-16 language. |
| `tools/roland/mc303/seed_entries.py` | Function entries for f2dis (LINK / PUSHW right after a RET / RETP): 110 837 instructions reached (`re/roland/mc303/prog103.lst`). |
| `tools/roland/mc303/find_font.py`, `seg7.py` | Find and decode the 7-segment font. |
| `tools/roland/mc303/screen_texts.py` | Every string the display writers are given, decoded (`re/roland/mc303/screen_texts.txt`). |
| `tools/roland/mc303/ocr_pages.py` | OCR of the manual's scanned MIDI pages (a reading aid; every value used here was read from the page images). |
| `tools/roland/mc303/mc303live.py` | Live: identity, RQ1 reads, the full backup, restore, one DT1, listen. |
| `tools/roland/mc303/syx_info.py` | List the DT1 messages of a .syx file. |

Python packages installed for this row: pypdf, pymupdf (render the scanned PDFs), rapidocr_onnxruntime
(OCR).

## Modes

- **Normal mode** (the groovebox) and **Sound Module mode** (a 16-part GS-style module; the sequencer
  off). DT1 `00 40 00 7F` = 00 enters Sound Module mode, 7F leaves it ("MODE SET", receive only) [M].
- In Normal mode the 16 parts are: blocks 0-7 the **RPS parts**, block 8 **Pattern part R** (rhythm),
  block 9 **Pattern part 1**, blocks A-F **Pattern parts 2-7** [M p.108]. In Sound Module mode block
  x is part x+1's MIDI channel (block 0 = part 10, the rhythm part) as in GS [M].

## What it sends [M charts p.115-116, U]

| Message | When |
|---|---|
| Note on / off | Normal mode, Out Assign = Ext (or Both), on the parts' transmit channels (default 1-7 and 10) [M] |
| Timing clock, Start, Continue, Stop | Sync Out = ON [M p.73; the implementation page says "Sync Mode is SLAVE", the system-settings page says the clock is sent in INT: to check on the unit in stage 2] |
| Active sensing | every ~250 ms [M] (filtered out by our tools) |
| Identity reply | `F0 7E dd 06 02 41 03 01 00 00 00 03 00 00 F7`: family 01 03, member 00 00, revision 00 03 00 00 [M, U]. The unit echoes the request's device byte (7F gives 7F) [U]. |
| DT1 | answers to RQ1 only [M, U]; the panel's Bulk Dump (SHIFT + FUNC + pad 16, then ENTER) sends the same DT1 stream [S p.14] |
| MIDI thru | v1.03: a system setting re-sends what arrives at MIDI IN (not SysEx, not while the arpeggiator is on) [M insert] |

**Nothing else**: no control changes, no program changes, no knob or button messages in either mode
[M charts]. Listening for 6 s on the idle unit (clock included) showed nothing [U]. So the editor
cannot follow panel edits; it reads with RQ1.

## What it takes [M Section 1, U]

- Channel voice: note on / off, poly pressure, channel pressure, pitch bend, program change (1-128,
  tone within the bank), bank select (CC 0; CC 32 ignored but must be sent), CC 1, 5, 6 / 38, 7, 10,
  11, 64, 65, 66, 67, 84 (portamento control), 91 (reverb send), 93 (chorus send), RPN (100 / 101),
  NRPN (98 / 99: 01 08 vibrato rate, 01 09 depth, 01 0A delay, 01 20 TVF cutoff, 01 21 resonance,
  01 63 / 64 / 66 envelope attack / decay / release, all relative 0E-40-72 = -50..+50; drum
  instrument 18 rr pitch, 1A rr level, 1C rr pan, 1D rr reverb, 1E rr chorus). Rx NRPN is set OFF at
  power-on in Normal mode [M]. Each is gated by the part's Rx switches (40 1x 03-23). Notes, CC 1, 5,
  6, 7, 10, 64, 84 and NRPN are recorded by realtime recording [M].
- Channel mode: 120, 121, 123-127 [M].
- Realtime: clock in SLAVE, start / continue / stop in SLAVE or REMOTE (Normal mode only) [M].
- SysEx: identity request, universal master volume `F0 7F 7F 04 01 ll mm F7`, RQ1, DT1 [M].

## SysEx: model 00 03, device 10h [M p.105-106, U]

`F0 41 10 00 03 11 aa bb cc dd ss ss ss ss sum F7` (RQ1) and `F0 41 10 00 03 12 aa bb cc dd data… sum F7`
(DT1); Roland checksum. Larger data comes as packets of at most 128 bytes about 40 ms apart; send DT1
packets at least 40 ms apart [M]. A request for an individual parameter answers that parameter only
(asking `00 40 00 00` for 7 bytes gave the 4-byte master tune) [U]. The device ID variable is
D:47E4h (compared at FA93F0, 7Fh also taken; set through FA95AA) [F]; no panel setting for it is in
the manual, and the unit answers 10h and 7Fh only [U].

### Sound module section (GS layout) [M p.107-112]

| Address | Block |
|---|---|
| 00 40 00 00-06, 7F | System: MASTER TUNE (4 nibbles, 0018-07E8 = -100.0..+100.0 cent), MASTER VOLUME, MASTER KEY-SHIFT (28-58), MASTER PAN, MODE SET |
| 00 40 01 10-1F | VOICE RESERVE, 16 parts (sum ≤ 28) |
| 00 40 01 30-36 | REVERB MACRO (Room 1/2/3, Hall 1/2, Plate, Delay, Panning Delay), CHARACTER, PRE-LPF, LEVEL, TIME, DELAY FEEDBACK, SEND TO CHORUS |
| 00 40 01 38-3F | CHORUS MACRO (Chorus 1-4, Feedback Chorus, Flanger, Short Delay, Short Delay (FB)), PRE-LPF, LEVEL, FEEDBACK, DELAY, RATE, DEPTH, SEND TO REVERB |
| 00 40 1x 00-23 | Part x: TONE NUMBER (CC#0 value, P.C. value), Rx. CHANNEL (1-16, OFF), Rx switches (pitch bend, CAf, program change, control change, PAf, note message, RPN, NRPN, modulation, volume, panpot, expression, hold 1, portamento, sostenuto, soft), MONO/POLY, ASSIGN MODE, USE FOR RHYTHM PART (OFF / MAP1 / MAP2), PITCH KEY SHIFT, PITCH OFFSET FINE (2 nibbles, ±12.0 Hz), PART LEVEL, VELOCITY SENSE DEPTH / OFFSET, PART PANPOT (00 = random), KEY RANGE LOW / HIGH, CC1 / CC2 CONTROLLER NUMBER, CHORUS / REVERB SEND LEVEL, Rx. BANK SELECT |
| 00 40 1x 30-37 | TONE MODIFY 1-8: vibrato rate, depth, TVF cutoff, resonance, envelope attack, decay, release, vibrato delay (0E-72 = -50..+50) |
| 00 40 1x 39 | LFO WAVE FORM: SINE, RANDOM1, RANDOM2, SQUARE, SAW, TRIANGLE (MC-303's own) |
| 00 40 1x 40-4B | SCALE TUNING C..B (-64..+63 cent) |
| 00 40 2x 00-5A | Controllers: MOD, BEND, CAf, PAf, CC1, CC2 (00 / 10 / 20 / 30 / 40 / 50 + 0-A): pitch, TVF cutoff, amplitude, LFO1 rate / pitch / TVF / TVA depth, LFO2 the same |
| 00 41 m1-m8 rr | Drum setup, map m (0 = MAP1, 1 = MAP2), note rr: PLAY NOTE NUMBER, LEVEL, ASSIGN GROUP NUMBER, PANPOT, REVERB SEND, CHORUS SEND, Rx NOTE OFF, Rx NOTE ON. A rhythm set change initialises them. |
| 00 48 00 00 + 00 00 1D 10 | Bulk, nibbles: system 1 (48 00 00), system 2 (48 00 10, holds the name "MC Sound Source"), parts blocks 0-F (48 01 10 + n x 01 60): 34 packets [M, U] |
| 00 49 m0 00-mE 17 | Bulk drum setup per map: the eight parameters (2 packets each) and DRUM MAP NAME (mE 00, 18h) [M]; our request `49 m0 00 / 00 00 0E 18` gave 15 packets per map [U] (the layout of the name packet is to check in stage 2) |

### Sequencer section [M p.106, 112, U]

The manual gives only the requests; the data format below is from the unit's replies (2026-12-10).

| Request (address / size) | What | Reply [U] |
|---|---|---|
| 10 00 00 00 / 00 02 2B 1C | all **Variation Setup** (10 xx xx 00, xx xx = 00 00-02 2B) | 300 messages of 13 bytes: one per **preset pattern** (the MC-303's 300 presets; the "variation" = a preset's own settings kept in RAM) |
| 11 00 00 00 / 00 1D 0F 05 | all **RPS Set** (11 ss pp 00) | 30 sets x 16 pads, 6 bytes each |
| 12 00 00 00 / 00 1D 0F 06 | all **Pattern Set** (12 ss pp 00) | 30 sets x 16 pads, 11 bytes each (the last pad 7) |
| 13 00 00 00 / 00 09 00 28 | all **Song Setup** (13 nn 00 00) | 10 messages of 10 bytes |
| 14 00 00 00 / 00 31 47 14 | all **Pattern Setup** (14 nn 00 00) | 50 user patterns: a 21-byte header (14 nn 00 00) and 8 parts R, 1-7 (14 nn 40-47 00, 20 bytes each) |
| 15 00 00 00 / 00 09 3E 07 | all **Song** (15 nn pp 00) | 7 messages: songs 1-6 hold steps of 8 bytes (`03 00 bb pp pp 00 00 00`: a preset pattern number in nibbles); empty songs send nothing |
| 40 00 00 00 / 31 7F 7F 7F | all **User Pattern** (pattern nn at (40+nn) 00 00 00) | **no reply**: U01-U50 hold no notes on this unit (U01 has only its tempo changed); also none per pattern |

First readings (stage 2 confirms each from the OS and by changing it on the unit):
- Values are mostly in nibbles. The pattern setup header holds the tempo as four nibbles x 100:
  `02 0E 0E 00` = 12000 = 120.00 BPM (49 patterns), U01 `03 04 0B 0C` = 135.00 BPM.
- A pattern-setup part (`40 00 00 01 40 40 40 40 40 40 02 64 40 05 00 14 00 00 40 00`) looks like the
  part's tone (bank, number), six realtime-modify offsets at 40h (cutoff, resonance, attack, release,
  LFO rate / depth: the TONE MODIFY values), a level 64h = 100, pan 40h, sends.
- **Preset patterns cannot be sent** [M]; their notes are in the data ROM (PTBD), in the format user
  patterns use (to confirm).

## Screen texts [F, M]

- **Font** (FA19C7, active low: bit 0 = segment a … bit 6 = g, bit 7 = the dot): 0-9, then
  A b C d E F G H J L N O P q r t U y. Other shapes in the strings: - _ c n o u h i I and a dot. "N"
  is the ∩ shape (the manual prints it as M: "NC-303" is the MC-303 logo).
- Writers (bank FF): FF82AA (a string up to FFh), FF830F (n codes from a table: base + index x n),
  FF82EE (one code); positions 0-2 = CURRENT, 3-5 = NEXT (map FA4D09); the buffer is D:5D1A.
- The **function names** (FA65DE, three codes each, 54 entries): Pt5 rP5 tnE Not bEP 5Fr Acc 0ct 5ty
  tP5 bA5 uAL 5tr rE5 uLo Gro tNP tyP Atc rL5 dcy PAn CUt LuL t1N rAt Nod Grd 5FL Nt1 Nt2 5y1 5y2
  AuN Cnt rCA rPL rdF rPd r5C CPL CFb Cdt CdP C5r tP5 CuL CGt 5CL dtn PuL LoP PdL LGH.
- **Value texts** (packed tables FA412A-FA42B6, three codes each), checked against the manual's
  pictures where it prints them:
  - Pedal Assign (PdL): HLd 5Ft FUC Pti tAP tP5 = HOLD, SHIFT, FUNCTION, PATTERN INC, TAP,
    R.TRANSPOSE [M p.72].
  - LFO wave: 5in rd1 rd2 5qU 5A tri = SINE, RANDOM1, RANDOM2, SQUARE, SAW, TRIANGLE [M p.109].
  - Metronome: oFF ALy rEC P-r = OFF, ALWAYS, REC ONLY, PLAY & REC [M p.73].
  - Sync Mode: int 5Lu rEt = INT, SLAVE, REMOTE; Sync Out and MIDI thru: oFF on [M p.72-73].
  - Out Assign: int EHt bot = INT, EXT, BOTH.
  - Song Loop (LoP): oFF LP1 LP2 [M p.72]; RPS Trigger Quantize: rEL 16 4 NE5 = REAL, 16th note,
    quarter note, MEASURE [M insert]; pad velocity "PuL" [M p.73].
  - Rhythm / kit names 909 808 C78 JA2 br5 JGL HU5 tC1 tC2 tC3 Abt HiP; arpeggio, quantize and
    beat texts (4-4, 3-4, 2-4, Cnt, 1-4, 1-8, 1.12, 1.16, 1.32, "--5-0", b5.1-b5.4, rG.1-rG.5 …);
    dump and status texts: d5t, ALL, End, NE5, PrN, Ptn, uri, Err, Con, God, t01-t09 (test mode),
    bAt (battery), rEC, PLy, CLr, 5nG, Edt, dEN (demo).
  - The full raw list: `re/roland/mc303/screen_texts.txt`. Splitting each packed table at its exact
    base and range, and naming every parameter from it, is stage 2 (the code that indexes each table
    gives its range).
- Numbers are drawn by FF84CF (decimal, 3 places) with the digit tables at FA4D0F; note names as two
  codes (C, C#, d, d#, E, F, F#, G, G#, A, A#, b; the sharp is the 5-like shape) at FA4D4F.

## Live session 2026-12-10 [U]

- Port "MIDI (OCTA-CAPTURE)" in and out; identity as above.
- **Backup** (only RQ1 sent): `re/roland/mc303/backup/2026-12-10_before/` — `sm_all.syx`,
  `sm_drum_map1.syx`, `sm_drum_map2.syx`, `seq_variation_setup.syx`, `seq_rps_set.syx`,
  `seq_pattern_set.syx`, `seq_song_setup.syx`, `seq_pattern_setup.syx`, `seq_song.syx`
  (`seq_user_pattern.syx` empty: no reply), `summary.json` (requests, counts, sha256).
  **Restore**: `python -I tools/roland/mc303/mc303live.py restore re/roland/mc303/backup/2026-12-10_before/*.syx`
  (each DT1 as stored, 60 ms apart). Not needed so far: nothing was changed.
- One DT1 test: REVERB LEVEL (`00 40 01 33`) 40h → 41h, read back 41h, written back 40h, read back 40h.
- Device ID: RQ1 to 11h gets no answer, to 7Fh an answer carrying 7F: the ID is fixed at 10h [U].
- A second full backup (`2026-12-10_after/`): every **sequencer** block equal byte for byte; the
  **sound module** blocks (48, 49) differed.
- **Reading the sequencer section changes the sound module's current state** [U]: each sequencer
  request (already Variation Setup) left other part settings (tones, rhythm part) in the 48 bulk:
  the unit loads each pattern's setup while it sends it. The editor must read the sound module
  first and put it back after a sequencer read (or say so). This, not anyone at the unit, explains
  the difference between the two backups.
- The **drum setup bulk (49)** is not taken back as it is sent: DT1 of the packets read gave other
  values on the next read (the blocks land elsewhere), and its values are not plain nibble pairs
  (D6h, FEh appear). Some bytes of the packet at 49 mC 18 change between reads with nothing sent.
  Its layout (sender and receiver) is for the OS reading in stage 2; until then the editor writes
  drum setup only by individual parameters (41 m1-m8 rr).
- **State at the end**: the 48 bulk (system, effects, all 16 parts) restored by DT1 and read back
  equal to the first backup; every stored sequencer block unchanged (only RQ1 sent there). The
  temporary drum setup differs from the first read: MAP1 (used by block 9) in 3 packets (49 0A 00,
  0B 00: the chorus-send area, and 0C 18), MAP2 (used by no part) in 9. The manual: a rhythm set
  change initialises the drum setup, so selecting a pattern on the unit reloads it. Reads of the
  end state: `re/roland/mc303/backup/2026-12-10_check/*_final.syx`.
- Memory Protect: the MC-303 has none (not in the manual's system settings). No system setting was
  changed.

## What needs more than the unit

- **User pattern data (40-71)**: the unit's user patterns are empty, so no example came back. Ways in
  stage 2: (a) read the format from the OS (the dump sender behind FA9074 / FAAA7A and the pattern
  writer) and the preset patterns in the data ROM (PTBD); (b) with the user's word, record a short
  pattern into a free user pattern on the unit and read it back (it can be erased again from the
  panel: Pattern Edit, Erase / Clear); (c) an F²MC-16 emulator running the OS (MAME has a full core,
  `f2mc16.cpp`, BSD-3; it would be compiled the way f2dis is, or ported to JS like `tools/novation/h8`)
  to make patterns without the unit and to see each screen's text for each parameter.
- Screen texts per parameter: the code that indexes each packed table (static reading; the emulator
  would show them directly).
- The Variation Setup, RPS Set, Pattern Set, Song Setup and Pattern Setup bytes: named in stage 2 from
  the OS's readers, each confirmed on the unit by changing a value from the panel (needs the user at
  the unit) or by DT1 (restorable).

## Open questions

- Clock out: INT or SLAVE (the two manual pages differ)?
- The drum setup bulk (49): its layout as sent and as taken, the name packet, the bytes that change
  between reads.
- Which pattern the unit shows after a sequencer read (the sound module keeps the last one's
  setup; whether the display's current pattern changes too needs someone at the unit).
- The Out Assign setting's stored place and its effect on what the editor hears.
- Whether a DT1 to the sequencer section is taken while a pattern plays (the manual's System Setting
  screens are closed during playback).
