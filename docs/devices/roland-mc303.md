# Roland MC-303 Groovebox: MIDI implementation

Queue row 56. What the MC-303 sends and takes, read from Roland's own documents, its OS and the unit on
"MIDI (OCTA-CAPTURE)". The editor (`js/devices/defs/roland-mc303.js`) has the sound module (system and effects,
the 16 parts with the Tone List, the drum maps, a MIDI channels page and a Mixer), the sequencer (user patterns, songs,
RPS and pattern sets, variations, song and pattern setups; the Pattern, Song and Pads pages; a guided Send of the whole
sequencer memory) and the complete dump. The generic
groovebox controls are designed in `intdocs/GROOVEBOX_CONTROLS.md`.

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
  nPTN / nRPS (counts) [F]. The 133 preset patterns (A-C) and the 211 RPS phrases (E-i) are here (session 5).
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
| `tools/roland/mc303/mc303probe.py` | Live: one RQ1 per address (`scan`), the 48 / 49 bulks decoded, `bulkdiff` / `drumdiff` (one parameter changed, the bulk bytes that move, put back). |
| `tools/roland/mc303/check_bulk.mjs` | The editor's 48 bulk decoding against the unit's single answers. |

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
| 00 49 m0 00-mE 17 | Bulk drum setup per map: the eight parameters (2 packets each) and DRUM MAP NAME (mE 00, 18h) [M]; the unit takes this order; it sends from the field the address names upward, so a read from 49 m2 00 gives all seven arrays, LEVEL first (session 5) [F, U] |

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

## Stage 2 findings (2026-12-10, on the unit) [U]

Tools: `tools/roland/mc303/mc303probe.py` (`scan`: one RQ1 per address; `bulk48`; `bulkdiff`: one part parameter
changed by DT1, the 48 bulk read, the changed bulk bytes printed, the value put back; `drumdiff`: the same for the
drum setup and the 49 bulk), `tools/roland/mc303/check_bulk.mjs` (the editor's bulk decoding against the single
answers). Results in `re/roland/mc303/probe/`.

- **Single parameters**: a scan of 40 19 00-7F, 40 29 00-7F, 40 18 00-7F, 40 01 00-7F answered exactly the manual's
  addresses, each with its own size (tone and pitch offset fine 2, master tune 4, voice reserve 16, any scale tuning
  address 12 bytes from that address), plus two the manual does not list: **40 01 00** (16 bytes "MC Sound Source ",
  the GS patch name place; the editor shows it as the System page's name) and **40 01 20** (1 byte, 00), **40 1x 50**
  (12 bytes of 20h; in no bulk). What 40 01 20 and 40 1x 50 are is for the OS (open).
- **Blocks 8 and 9**: block 9 (40 19) is **Pattern part R** (USE FOR RHYTHM PART = MAP1, Rx. channel 10, ASSIGN MODE
  SINGLE), block 8 (40 18) Pattern part 1 (channel 9). The manual's table prints x=8 for part R and x=9 for part 1, and
  its notes give r=8; the unit has them the other way round. In the 48 bulk the part images are in part order with
  index 8 = block 9 and index 9 = block 8.
- **The 48 bulk's part image** (112 bytes as nibble pairs at 48 01 10 + n x 01 60), every byte placed by changing one
  parameter at a time (and 180 values cross-checked with check_bulk.mjs): 00-01 tone (CC#0, P.C.); 02 bits 0-7 Rx.
  RPN, modulation, volume, panpot, expression, hold 1, portamento, sostenuto; 03 bits 0-7 Rx. soft, note message,
  poly pressure, control change, program change, channel pressure, pitch bend, NRPN; 04 Rx. channel; 05 bit 7 poly,
  bits 0-1 assign mode, bit 4 rhythm part on with bit 5 MAP1 / bit 6 MAP2 (bit 6 stays set after MAP2 is left: bit 4
  decides); 06 key shift; 07 pitch offset fine (one byte); 08 level; 09 pan; 0A-0B velocity sense depth / offset;
  0C-0D key range; 0E chorus send; 0F reverb send; 10-17 tone modify 1-8; 18 Rx. bank select (1 = OFF); 19 LFO wave
  form (codes 0 1 2 4 5 6 for SINE ... TRIANGLE); 1A-25 scale tuning C-B; 26-27 CC1 / CC2 controller numbers; 28-6F
  the six controllers (MOD, BEND, CAf, PAf, CC1, CC2) in groups of 12: pitch, TVF, amplitude, **one byte without an
  address** (00 for MOD, BEND, CC1, CC2; 40 for CAf, PAf), LFO1 rate, pitch, TVF, TVA, LFO2 rate, pitch, TVF, TVA.
  A DT1 of the part images is taken as sent (stage 1 restored with it; the simulator writes the same).
- **System 1 / 2 of the 48 bulk**: sys2 00-1F is 40 01 00-1F one to one (name, voice reserve); the effects lie at sys2
  22-28 (reverb 40 01 30-36) and 2A-31 (chorus 40 01 38-3F); sys2 40-7F repeats part block 0's first 64 bytes; sys1
  is `00 04 7F 54 7F 40 40 00` (master tune 0400h, volume 7F, then 54 7F to name). The editor reads the system and
  effects by single RQ1s (24 requests) and does not use sys1 / sys2.
- **The 49 bulk (drum setup) as OS 1.03 sends it**: from 49 m0 00, five arrays of 256 nibbles: PLAY NOTE NUMBER,
  ASSIGN GROUP NUMBER, PANPOT, REVERB SEND, CHORUS SEND, then one byte a note of Rx. bits (bit 0 note off, bit 1 note
  on). **The LEVEL array is not sent** (the manual places it second); after the Rx. bits come 140 bytes of the memory
  that follows (the name "MC Sound Source", the voice reserve...), some changing from read to read (49 mC 42-49). This
  is why stage 1 found the bulk "not taken back as sent": a DT1 of what was read lands one array off. A partial DT1
  at 49 12 48 changed nothing. (Session 5 found why, from the OS, and reads all seven arrays from 49 m2 00 and writes
  the bulk in the order the unit takes.)
- Writing a part's tone: 40 1x 00 with both bytes (40 1x 01 is not a starting address).
- Writing part R's tone (40 19 00), even with the value it holds, reloads MAP1 from the rhythm set (play note, group,
  levels... all change): a tone change on the rhythm part is a rhythm set change.

## Stage 2 session 3 (2026-12-10) [M, F, U]

- **Tone List** (pp. 85-89) read from the page images into `js/devices/defs/roland-mc303-lists.js`: 448 tones in 29
  banks (bank-number as the display shows it, PC#, CC#0, name, voices). Checked against the OS's tone table
  (prog103.bin 064000h: 128 words, the first tone index of each program number, 0FFFFh = none; each tone's index =
  first + CC#0 - 64): every tone in place after four corrections of the manual's misprints: Church Org.1 51/64 (printed
  50/64), Lo Conga Mute 89/67 (printed "Hi Conga Mute"; the OS's record is named `LoCongaMute`, 05589Ah), 808 Conga
  89/69 (printed 89/70), Open Cuica 92/65 (printed 91/65). The part's two tone bytes are now one list (`Tone`, size 2:
  CC#0 * 256 + PC); a rhythm part lists the 12 rhythm sets; a value off the list is shown as CC#0 / PC.
- **Rhythm Set List** (pp. 90-93): the 12 sets (TR909 Set PC 1, TR808&Elec. 9, CR78&TR606 17, Jazz 25, Brush 26,
  Jungle 33, House 41, Techno 1-3 49 / 57 / 65, Abstract 73, HipHop 81; display texts 909 808 C78 JA2 br5 JGL HU5 tC1
  tC2 tC3 Abt HiP), each with its instrument on notes 11-118 and the PART button that mutes it (SD, CLP, BD, TOM/PERC,
  HH, CYM, HIT, OTHERS). `def.groove.kits` gives the drum grid the set part R plays (its tone's program number). Two
  misprints kept as printed (not checkable): HipHop note 50 "Ac.Hi Tom 1" (note 48 has the same), Techno Set1 note 39
  "707Å@Clap" read as "707 Clap".
- **Preset patterns** (pp. 94-97): A-01..C-33 the 133 patterns (PTBD holds 133 pointers), E-01..i-11 the 211 RPS
  phrases (RPBD 211); names as printed ("Goa Trance Pattern 1"; a phrase: category + type). Bank D is not printed.
- **Pattern events** (the OS's event-to-MIDI routine FA965B and the data ROM's patterns, which end at 3072 ticks for an
  8-measure pattern: 96 ticks a quarter note): 8 bytes an event, `js/devices/defs/roland-mc303-pattern.js` (header
  comment; decode / encode tested byte for byte). Part codes 0-6 = parts 1-7, 9 = part R. Knob events (FAh) use knobs 3
  and 4 only in the presets; which knobs those are is open.
- **Sequencer data is taken only while the unit waits for a bulk dump** [M p.79, U]: SHIFT + FUNC + pad 16 (Bulk Dump
  display), then SELECT ("waiting for bulk dump"); receiving **erases all user patterns and songs first**. On the unit
  a DT1 of the pattern setup tempo (14 31 00 00) and a test pattern for U50 (71 00 00 00, the event format as nibbles)
  were both ignored (read back unchanged, U50 still empty) outside that mode. So the U50 test, and any write of
  patterns, songs or sets, needs someone at the unit, and the whole user memory goes in one bulk (send the backup back in
  the same sitting).
- **Complete dump**: the 48 bulk, both 49 bulks (since session 5 read from 49 m2 00 with the levels, no level steps),
  then the seven sequencer requests (group "Sequencer"); afterwards
  `def.afterFullDump` (generic, opt-in: `js/devices/generic/fulldump.js` header, called by `dumpjob.js`) sends the 48
  bulk back as the dump read it, so the sound module is as before (MAP1 is reloaded from the rhythm set by part R's
  tone, as any tone write on part R does).
- Unit: after this session's reads (pattern setups of U01 / U50, which load U01's part settings) the 48 bulk was sent
  back from `backup/2026-12-10_before/sm_all.syx` and read back equal byte for byte.

## Stage 2 session 4 (2026-12-10): the sequencer section [M, F, U]

Tools: `tools/roland/mc303/mc303seq.py` (one sequencer RQ1, then the 48 bulk: which sound-module settings the read
loaded), `seqmap.mjs` / `seqfind.mjs` (those settings against the data ROM's PTIF records), `fnview.py` (one OS function
of the listing, the compares and field accesses only), `crop_pages.py` (the manual's pages in quarters at 260 dpi:
legible, unlike the 200 dpi OCR). Results in `re/roland/mc303/probe/s4/`. The editor: `js/devices/defs/roland-mc303-seq.js`.

**Pattern references** (5 bytes, in variations, songs, pattern sets and RPS sets): a kind byte and the number in four
nibbles, 0-based within the kind. Kinds (the OS's power-on check F96522: anything else is reset to 0/0): **0** preset
pattern A-01..C-33 (number < nPTN 133), **1** RPS phrase E-01..I-11 (< nRPS 211), **3** variation L-01..Q-50 (< 300),
**4** user pattern U-01..U-50 (< 50). The display shows A b C E F G H i L M N O P Q U and the number (manual p.14:
"A01-C33, E01-I11, L01-Q50").

**Variation setup** (10 vv vv 00, 13 bytes; RAM A1:A226, 8 bytes each: kind word, number word, word A, word B): the
manual p.19: a variation is a pattern's bank/number with its own Part Mute and Rhythm Mute. Bytes 00-04 the pattern;
05-08 word A in four nibbles (high byte first): its low byte the rhythm mute (bit 0 BD, 1 SD, 2 HH, 3 CLP, 4 CYM,
5 TOM/PERC, 6 HIT, 7 OTHERS: the PART buttons R-7 in rhythm mute, p.16; set = plays), its high byte FF or FD; 09-12
word B, sent inverted (the RAM holds ~B: the sender writes the complement). The OS's accessor F9137D / F9149C names the
two words parameters 15 and 16. Which of A-high and B is the part mute (and its bit order) is open: the factory
values (B = 00FF on "drums only" steps of demo song 1, 0002 on a full step) point at B = part mute by the pattern
data's part code (bit 0-6 parts 1-7, bit 9 R, set = muted). (Settled in session 5 by a pattern made at the unit: word A is
the part mute by part code, word B's low byte the rhythm mute, both as sent.) **Factory contents**: the OS fills all 300 from a
69-entry ROM table "FVPT" (prog103.bin 0205E1h), from Q-50 downwards, repeating it (F95108): P-32..Q-50 (231-299)
hold the table once, the variations below repeat it. P-32..Q-50 are the six demo songs' patterns (songs 1-6 use them).

**RPS sets** (11 ss pp 00, 6 bytes a pad): 00-04 the pattern the phrase comes from, 05 the part: 1 = R, 2-8 = parts 1-7
(P-R, P-1..P-7 as the manual's picture p.36 prints them; the data ROM's phrases E-I have their notes on R or part 1 and
their pads hold 1 or 2 accordingly).

**Pattern sets** (12 ss pp 00, 11 bytes a pad): 00-04 the pattern; 05-10 the set's **arpeggio settings** (manual p.18,
38-41), sent with every pad, the same on all 16: style (0-33: 1/4 ... LIMITLESS, the OS's texts 1-4 ... LtL), motif
(0-33 = 1-34), beat pattern (0-72 = 1-73), shuffle rate (50-90 %), accent rate (0-100), octave range (3D-43 = -3..+3).
The manual's size 00 1D 0F 06 cuts the last pad to 7 bytes; 00 1D 0F 0A returns all 11 [U] (the size is the last
address, offset from the first).

**Song setup** (13 nn 00 00, 10 bytes; RAM A1:CF76, 9 bytes, check F96401: types 0-7, tempo 2000-24000 else 12000):
delay/reverb type, reverb level, reverb time, flanger/chorus type, chorus level, chorus rate, tempo x 100 in four
nibbles (manual p.69: the song's tempo and effects; the patterns' tempos are ignored).

**Songs** (15 nn pp 00): up to 999 steps of 8 bytes, 16 a packet (pp the packet); a step = a pattern reference and
three bytes 00 (no other value seen; the manual: "they only contain the pattern numbers"). An empty song sends nothing.

**Pattern setup** (14 nn 00 00 header 21 bytes, 14 nn 4p 00 part p 20 bytes; RAM A1:AB86 + nn x B8h, 184 bytes: the
data ROM's PTIF format). **The parts are in the order 1-7, R** (p = 0-6 parts 1-7, 7 = R): the OS's check F95FF8 lets
part 7's program change be only a rhythm set's (0, 8, 16, 24, 25, 32, 40, 48, 56, 64, 72, 80) and the others' CC#0
40h-74h; reading a variation loads its pattern's parts in this order [U, 9 presets x 8 parts, all matching]. A part's
20 bytes, named from the OS's routine F966A7 (it turns a setup into the pattern's opening events: knob events FAh with
the knob numbers 13 14 15 16 3 4 5 6 7 0 for bytes 0-9, then RPN 0 and CC 6, 7, 10, 5, 65, 91, 93, 16 for bytes 10-17)
and from what a variation read put in the sound module:

| Byte | Parameter (manual p.21) | Goes to | Knob event |
|---|---|---|---|
| 00 | LFO PITCH | 40 2x 44 (CC1 LFO1 pitch depth) | 13 |
| 01 | LFO FILTER | 40 2x 45 | 14 |
| 02 | LFO AMP | 40 2x 46 | 15 |
| 03 | LFO WAVE (1 in every pattern; the sound module part stays SINE: the code of each wave is to check) | | 16 |
| 04-08 | CUTOFF, RESONANCE, ENV ATTACK, DECAY, RELEASE (0E-72) | 40 1x 32-36 | 3-7 |
| 09 | LFO RATE (40h in nearly every preset) | 40 1x 30 | 0 |
| 10 | BEND RANGE | RPN 0 (40 2x 10 = 40h + range) | |
| 11, 12 | LEVEL, PANPOT | CC 7, CC 10 (40 1x 19, 1C) | |
| 13, 14 | PORTA TIME, PORTAMENTO (CC 65: 64 and over on) | CC 5, CC 65 | |
| 15, 16 | Delay/reverb and flanger/chorus part levels | CC 91, 93 (40 1x 22, 21) | |
| 17 | LFO MOD | CC 16 (the part's CC1 controller, 40 1x 1F = 10h) | |
| 18, 19 | Tone: CC#0, program change (part R: the rhythm set) | 40 1x 00-01 | |

The header: 00 (00 on every empty pattern; the RAM header holds number, beat 2-4, measures, 0, tempo, a word, ...),
01-04 the tempo x 100 (2000-24000, default 12000), 05-08 a word (0000), 09-12 a word (FFFF: its low byte the rhythm
mute as in a variation, the high byte presumably the part mute), 13-20 zero. The header's bytes other than the tempo
wait for a user pattern made on the unit (below).

**Knob events in pattern data (FAh)**: byte 4 is the knob, numbered as above: in the data ROM's patterns knob 3
(CUTOFF, 2035 events, values 0-127) and knob 4 (RESONANCE, 106); bytes 5-6 are 0 in all of them.
**A note event's second velocity byte** differs from the first in 31 032 of the data ROM's 54 660 notes: the note-off velocity (session 5).

**The data ROM's pattern order is not the preset numbers'**: a variation of preset n loads PTIF record r with
(n, r) = (1, 7), (10, 16), (22, 0), (40, 110), (58, 56), (83, 29), (88, 57), (116, 67), (129, 121); the PTBD event lists
are in the PTIF order (each record's part mask, header 06-07, matches its event list's parts). The table between the
two was not found (no byte or word table holds these pairs); tempo and measures of the manual's Preset Pattern List
with the part masks could rebuild it. Found in session 5: the OS's own table (prog103.bin 022216h, counted from 1).

**Reading** (unchanged): any request works at any time; a variation or pattern-setup read loads that pattern's parts
into the sound module (the editor sends its sound-module state back after: `def.groove.afterRead`, and each table
object's read). **Writing**: only while the unit waits for a bulk dump, which erases all user patterns and songs
[M p.79, session 3]. The editor's Send of any sequencer data (a pattern, a song, a set, a table object) is one guided
step (`sendSequencer` in `roland-mc303.js`): a warning that everything is replaced, a backup (.syx) offered, the unit's
whole sequencer memory read first when the editor has not read it, the steps on the unit (stop; SHIFT + FUNC + pad 16;
SELECT ▶ until rEC ▶ iuE), every message 45 ms apart in the unit's own order (variations, RPS sets, pattern sets, song
setups, pattern setups, songs, user patterns), then a read back compared message for message. Tested against the
simulator, which takes sequencer DT1s only in bulk receive and erases user patterns and songs on entering it.

**User patterns (40-71)**: still empty on the unit (read again at the start of this session: no reply). The editor
takes them, until a pattern made on the unit shows otherwise, as the data ROM's event bytes in nibbles from
(40 + n) 00 00 00 (`userPatternBytes`). Settled in session 5 (U-50 made at the unit): a 7-bit bit stream of the events.

## Stage 2 session 5 (2026-12-10): preset patterns and the OS checks [F, M, U]

Tools: `tools/roland/mc303/mc303probe.py drum49` (the 49 bulk read from 49 m2 00 against the read from 49 m0 00 and the
single LEVEL reads; `--write`: the receiver test). Results in `re/roland/mc303/probe/s5/`. Backup at the start:
`re/roland/mc303/backup/2026-12-10_s5_start/` (every sequencer block equal to `2026-12-10_before/`).

**The preset patterns A-01..C-33** (`js/devices/defs/roland-mc303-rom.js`). The OS finds the data ROM's blocks by tag
(FB761F: a word at F00020h counts 16-byte entries from F00022h: the tag, 4 bytes 0, the offset; FB7682 adds F00000h)
and keeps PTBD / RPBD at D:919E / 91A2, nPTN / nRPS at D:91A6 / 91A8. A preset number goes through a table of its own:
FB778B (and FB77D3, which fetches the event list) reads **D:4A36 + n - 1**, a 133-byte table the start-up copies from
**prog103.bin 022216h** (the initialised data: D:4B8E "PTBD", 4B93 "RPBD", 4B98 "nPTN", 4B9D "nRPS" and 4BC2 "FVPT"
are its strings at FA236E... in the same way), while D:91AA = 0; FB75F1 sets D:91AA from the data ROM's first two
version digits ("00-100-09": 0), so another ROM version would read record n for preset n. The table maps preset n to
record PRESET_RECORDS[n] (1-based): all nine pairs session 4 saw on the unit agree, and every preset's tempo (header
bytes 4-5 x 100, little-endian, e.g. 3779h = 142.01 for 142.0) and measures (byte 2) equal the manual's Preset Pattern
List (pp. 94-95, read from the page images), and each pattern's event list ends after its measures (tests). Session 4
searched for a table of record numbers counted from 0; the OS counts from 1. The RPS phrases have one too (D:4ABB,
211 bytes at 02229Bh): phrase n -> record n for 1-133, n + 2 after (RPBD records 134 and 135 are skipped; FB776B takes
2 from nRPS 213). Their setups (RPSU, read by F911C2) are 6 bytes: +0 the part (0 R, 1 part 1: in all 211 phrases every
event is on that part), +1-2 02 04 in every record (not named: no other value to tell them by), +3-4 the tone (CC#0,
program: in all 211 a Tone List tone, or a rhythm set on part R), +5 0.
The editor does not hold the ROM's patterns: the Pattern page has banks Preset A / B / C and Phrase E-I (a phrase: its
one part, its tone, its events, at 120 BPM: phrases play at the current tempo); Get on one asks once for
a copy of the unit's data ROM (IC 8, 512 KB, begins "RolandMC-303N"; a dump with the bytes of each word swapped is
taken too), reads the preset from it (name from the list, tones, tempo, length, events) and does not send the sound
module back (nothing was read from the unit). They are read only (Send is off); MIDI file ⇩ exports them. A song step
with a preset or a phrase gets its length and events from the opened ROM.

**A note's second velocity byte (event byte 5) is its note-off velocity.** Recording from MIDI IN, FA7C96 turns
`8n kk vv` into an event with byte 4 = FFh and byte 5 = vv, `9n kk 00` into one with byte 5 = 40h, and a note on into
one with byte 5 = FFh (open); FB4503 keeps the open notes; FB5968 finds the open note of the same note and part when
its note off comes and writes the note off's byte 5 and the gate (elapsed ticks, 1-FFFFh) into it. FA965B, the event to
MIDI message routine, sends an event whose byte 4 is over 7Fh as `8n kk (byte 5)`. The note offs the OS makes itself
(the note pool D:94FC: FB1754, FB8161; all notes off FB4D44) carry 40h, and the sound module ignores note-off velocity
[M p.101]. In the data ROM it is 40h (2931 notes) or the note-on velocity in most notes. The codec names it `offVel`
(a new note gets 40h); `def.groove.patterns.noteFields` describes it for an event list column (the generic event list
has no such column yet).

**The 49 bulk (drum setup)**: each note of a map is a 9-byte record (MAP1 A1:30DC, MAP2 A1:355C): +2 LEVEL, +3 PLAY
NOTE, +4 GROUP, +5 PANPOT, +6 REVERB, +7 CHORUS, +8 the Rx bits (the single handlers 41 m1-m8 write these fields).
- The **receiver** (F89BAD, handlers from the table at A1:233B) takes the manual's order: a DT1 must start at
  49 m(2k) 00 (or go on from the one before); from 49 m0 00 PLAY NOTE, LEVEL, GROUP, PANPOT, REVERB, CHORUS, the Rx
  bits, 128 bytes each as nibbles, then the 12-character name at 49 mE 00, which it takes and drops (F8A063).
- The **sender** (F88CD0) starts at the field the address names (m0 -> +3, m2 -> +2, m4 -> +4 ... mC -> +8, mE -> a
  name buffer) and walks the record upward, then the memory after the tables (name buffers of spaces, the message
  buffer A1:3068 that changes from read to read, the system block "MC Sound Source"...). From 49 m0 00 LEVEL (+2) is
  below the start and never comes, and every later array is one place off for the receiver: why stage 1 found the
  bulk "not taken back as sent". From **49 m2 00** all seven come, LEVEL first.
- On the unit (both maps, `drum49 --write`): the read from 49 m2 00 holds arrays 1-6 equal to the read from 49 m0 00
  and a LEVEL array equal to the 128 single reads; the bulk sent in the receiver's order with one level changed set
  that level and every other array as sent; sent back as read, read again equal.
- The editor now reads a map with one request at 49 m2 00 (size 00 00 0E 00: 14 packets; the 256 level requests are
  gone, the complete dump too) and writes it as the bulk the receiver takes (15 packets a map instead of 1024 DT1s).
  The complete dump stores the drum maps in the receiver's order (`afterFullDump`: the values read, the arrays at the
  addresses the receiver reads them from), so the dump can be sent back. A .syx with a stream as the unit sends it from
  49 m0 00 (dumps before this session) is not read as drum data (memory where the Rx bits belong).

**40 01 20 and 40 1x 50** (the address tables FA631E: 40, 41, 48, 49; FA6086: 40 00 / 40 01; FA613E: 40 1x; FA6266:
40 2x; FA62C6: 41 m; 8-byte entries: kind, the last address, the DT1 and RQ1 handlers).
- 40 01 20: a byte of the system block (A1:30BC, the 48 bulk's system 2 byte 20h) between the voice reserve and the
  reverb. Its DT1 handler (F88F89) stores nothing and steps on to 40 01 30 (the voice reserve handler F88F54 leads to
  it after the 16th part); its RQ1 handler (F885DA) answers the byte; no code reads it; the OS's default system images
  (FECA00 GS, FECA78 Normal mode) hold 00. On the unit a DT1 of 05 read back 00. The editor shows it read only (System,
  "Not used by the MC-303"; kept at the system object's offset 47) and never sends it.
- 40 1x 50: a 12-character part name nobody keeps: the DT1 handler (F89735) takes 12 characters (under 20h as 20h) and
  stores none; the RQ1 handler (F888A8) answers 12 bytes from A1:3033 for every part, spaces from the start-up image
  (F8FF58). 41 m0 00, the drum map name, is the same (F89874 / F88933, A1:3040). On the unit a DT1 of "ABCDEFGHIJKL" to
  40 18 50 read back 12 spaces. Not shown (nothing is stored).

**The controller groups' byte 3** (no address; the 48 bulk part image 28h + group x 12 + 3): the controller DT1 handler
(F8975E) stores dd 0-2 at +0-2 and dd 3-A at +4-B, its RQ1 handler (F888B4) reads the same, and the group evaluator
(F87614) reads +0, 1, 2, 4-11, never +3; the OS's default part image (FECAF0) holds 00 00 40h 40h 00 00 for MOD, BEND,
CAf, PAf, CC1, CC2. Shown read only per part ("Not used by the MC-303"), kept, sent back in the bulk as read.

**Part byte 05 bits 5-6**: the setter of USE FOR RHYTHM PART (F809C6) sets bits 4 + 5 for MAP1 (clearing 6), 4 + 6
for MAP2 (clearing 5), and clears bit 4 only for OFF; the RQ1 handler (F886DB) and the map choice (F80BBB, the note
table A1:355C or 30DC) read bit 6 (MAP2, else MAP1) only while bit 4 is set; bit 5 is never read. The editor now
decodes the map from bit 6, keeps bits 5-6 as read ("Last drum map (kept while OFF)", read only) and updates them as
the setter does, so the 48 bulk goes back byte for byte.

**A pattern made at the unit (the user, 2026-12-10, step A of the handoff)**: on U-50 one note on part R twice
(note 71, ticks 70 and 86), part 1 notes 65, 65, 66, one note each on parts 2 and 3 (so they could be muted), parts 2
and 3 and the rhythm group SD muted, CUTOFF turned while recording part R, part settings changed (the user: LFO WAVE,
PORTA TIME, LFO MOD), Pattern Setup Write; Variation Write went to **L-02** (not L-01). Read with a full backup
(`re/roland/mc303/backup/2026-12-10_userA/`, only reads) and compared with the reference (`tools/roland/mc303/seqdiff.mjs`):
- **User pattern data (40-71)**: 13 packets from 71 00 00 00 (12 of 128 bytes, then 119). The 8-byte events as one bit
  stream, 7 bits to a MIDI byte, highest first (`pack7` / `unpack7` in `roland-mc303-seq.js`): 1448 bytes = 181 events,
  read back to the same messages byte for byte. Two 80h steps open it (byte 7 FFh, then 00h); no 8Fh end: the events'
  ticks add up to 1536 (4 measures), then 80h steps with byte 7 00h or FFh fill the rest. What the unit records beyond
  the ROM's events: byte 3 of a note = the part's track (R 1, part 1 2, part 2 3, part 3 4); knob events have bit 6 set
  in the part byte (49h on part R) and a byte 5 (8Bh in 151 of 158, 41h, 26h, 00h); notes have velocity 7Fh (pads) and
  note-off velocity 40h. The CUTOFF turn: 158 knob events (knob 3) on part R, 120 down to 0 and back. The codec keeps
  these bytes (`pb`, `b3`, `b5`, `b6`). Not settled: how the unit marks a pattern's length and its framing (the opening
  and closing 80h steps): an edited pattern is sent with the ROM's framing (8Fh end) until the live Send test shows what
  the unit takes; an unedited one goes back exactly as read.
- **The mutes** (pattern setup 14 31 00 00 and L-02 alike): bytes 05-08 = 0006, bytes 09-12 = 00FD. Word A is the part
  mute, a bit a part by its pattern-data code (bit 1 part 2, bit 2 part 3; so bit 0-6 parts 1-7, bit 9 R), set = muted;
  word B's low byte the rhythm mute, set = plays (FD: SD, bit 1, muted). Session 4's reading (A's low byte the rhythm
  mute, B the part mute, sent inverted) was the wrong way round. Word B's high byte was FF and is 00 after the writes;
  word A's bits of no part (7, 8, 10-15) are set in the factory variations (FD81 has bits 0 and 7-15 except 9). Both kept
  as read, shown read only.
- **Pattern setup header**: byte 0 still 00; the tempo 120.00; byte 20 became 01 (was 00; meaning not known).
- **Part bytes**: part 1 (14 31 40) changed only at byte 9 (40h -> 60h) and byte 12 (40h -> 00h); bytes 3 (01), 13 (05)
  and 17 (00) did not move, so the user's LFO WAVE / PORTA TIME / LFO MOD changes did not land where session 4 placed
  them (or went to another part): part byte 03's wave codes and the names of bytes 9 and 12 stay open. Parts 2-7 and R
  hold another pattern's settings (tones, levels...: the parts as they were when written).
- **L-02** (10 00 01 00): was `00 00 00 06 01 0F 0D 08 01 00 00 0F 0F` (preset 98 = B-48 Jungle Pattern 6, A FD81,
  B 00FF), now `04 00 00 03 01 00 00 00 06 00 00 0F 0D` (U-50, A 0006, B 00FD). L-01 and every other variation, the
  RPS and pattern sets, song setups and songs unchanged; only U-50's pattern setup and data are new.
- Unit afterwards: the 48 bulk sent back from `2026-12-10_before/sm_all.syx` and read back equal.

**State at the end**: the 48 bulk sent back from `2026-12-10_before/sm_all.syx` and read back equal; the drum arrays of
both maps equal to the session start (only the memory tail after them differs, as on every read); the sequencer
unchanged (reads only, the start backup equal to the reference).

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
- The sequencer tables are named (session 4, above) except the bytes whose factory values cannot tell: the pattern
  setup header (byte 0, 05-08, the part-mute byte of 09-12, 13-20), the variation's part mute (word A's high byte,
  word B, the bit order), part byte 03 (the LFO WAVE codes). One pattern made on the unit with a part and a rhythm
  group muted and LFO WAVE changed, then a Variation Write of it, settles them (the handoff lists the steps). The
  Variation Setup's sysex writes cannot be tried without the bulk receive (they are ignored, session 3).

## Open questions

- Clock out: INT or SLAVE (the two manual pages differ)?
- (Answered in session 5: the drum setup bulk (49) as sent and as taken, the name packet, the bytes that change
  between reads.)
- Which pattern the unit shows after a sequencer read (the sound module keeps the last one's
  setup; whether the display's current pattern changes too needs someone at the unit).
- The Out Assign setting's stored place and its effect on what the editor hears.
- Whether a DT1 to the sequencer section is taken while a pattern plays (the manual's System Setting
  screens are closed during playback).
