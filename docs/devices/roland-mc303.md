# Roland MC-303 Groovebox: MIDI implementation

Queue row 56. What the MC-303 sends and takes, read from Roland's own documents, its OS and the unit on
"MIDI (OCTA-CAPTURE)". The editor (`js/devices/defs/roland-mc303.js`) has the sound module (system and effects,
the 16 parts with the Tone List, the drum maps, a MIDI channels page and a Mixer), the sequencer (user patterns, songs,
RPS and pattern sets, variations, song and pattern setups; the Pattern, Song and Pads pages; a guided Send of the whole
sequencer memory) and the complete dump. Since row 56a the editor keeps the sequencer memory it read (a dated Branch
Library entry, opened again with the editor), edits batch up with a list of changes and one guided Send, and the editor
plays a pattern itself through the sound module. Since row 56b it keeps the data ROM copy (presets open at once), plays
songs too, and says what to set on the unit for "MC-303 plays" (Sync Mode REMOTE). Since row 56d the Drum setup page
is a Drum kit view: a row per instrument of the rhythm set loaded now, Kit defaults reloads the set. Since row 56e a kit
is kept by name (Save kit / Apply kit), attached to a user pattern or a song (the editor sends it with them), and goes
into MIDI files and .syx files. Since row 56f the editor reads the unit's mode back instead of waiting a fixed time, never
takes a read without a reply as an empty song or pattern, and says which songs are the factory demo songs (all ten are
writable). Since row 56g "MC-303 plays" checks the unit's mode before Start and says that the unit plays its own selected
pattern (the editor cannot select one over MIDI), presets open without Get, and the kit buttons say what they do. Since
row 56h the editor checks after Start whether the MC-303 started (it answers no sequencer read while it plays) and says
what to set at the unit when it did not (a switch back from Sound Module mode stops it taking Start). The
generic groovebox controls are designed in `intdocs/GROOVEBOX_CONTROLS.md`.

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
| `tools/roland/mc303/mc303preview.py` | Row 56a: `knob` (a variation read: how the unit loads a setup's knob values), `smmode` (what MODE SET 00 / 7F do to the 16 parts), `map` (which block a DT1 and which channel reaches in Sound Module mode), `setup` (the editor's preview messages for a pattern in Sound Module mode, read back part by part, then put back). |
| `tools/roland/mc303/preview_msgs.mjs` | The editor's preview messages for a user pattern of a backup (`roland-mc303-preview.js setupMessages`), for `mc303preview.py setup`. |
| `tools/roland/mc303/bulk_test.mjs` | The files for the bulk receive test with the user (below, "Row 56a"): RPS set 30 alone with pad 1 changed, and the whole memory of a backup. |
| `tools/roland/mc303/kit_live.py` | Row 56d: `maps` (both drum maps' seven arrays from 49 m2 00, levels included, and each part's tone and map: the reference the end state is compared with), `putmaps` (send them back as the 49 bulk), `diff`, `rhythm` (a part's USE FOR RHYTHM PART), `tone` (write a part's tone, read which map values and part bytes moved), `timing`. |
| `tools/roland/mc303/kit_tables.mjs` | Row 56e: the twelve rhythm sets' own drum maps from the OS (prog103.bin 068180h) into `js/devices/defs/roland-mc303-kits-data.js`; `--check` compares. |
| `tools/roland/mc303/kit_apply.py` | Row 56e: when a kit sent to the unit sticks: `apply` (part R's tone, then 48 values back to back), `start` (Start / Stop with a kit value set), `sm` (Sound Module mode: the setup's program change, then the kit), `after7f` (the kit 0.3-1.2 s after MODE SET 7F), `bulk` (does part R's 48 bulk image reload MAP1). |
| `tools/roland/mc303/remote_probe.py` | Row 56g: `parts` (the 8 pattern parts as the sound module holds them), `current` (MODE SET 00 then 7F, then the parts: the settings of the pattern selected on the panel), `read` (one sequencer read, the parts it loaded, then `current`: does the read select the pattern?), `rt` (realtime bytes sent, what comes back). |
| `tools/roland/mc303/which_pattern.mjs` | Row 56g: which preset (data ROM setups) or user pattern (a backup's pattern setups) a `remote_probe.py` result's parts come from. |
| `tools/roland/mc303/sync_probe.py` | Row 56f: `mode` (MODE SET 00 / 7F and one RQ1 after another: when the unit answers, and in which mode), `taken` (a part DT1 T ms after MODE SET 00, the mode confirmed by a read), `start` (Start / Continue with kit values and a part marker set, and the parameters a playing pattern moves, polled), `listen` (everything that arrives, clock included). Every message 40 ms after the unit's last reply. |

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

## Row 56a (2026-12-10 / 12-14): editing without a dump each time [U, F, M]

The user, after the live Send test: "The dump rec->iue process took several minutes to process once it received, the
user should be warned about that. ... Is there not a better way to edit a pattern? This is pretty brutal--can we run
the dump of the user patterns and songs and cache that (or save it to the branch library) so we don't have to dump each
time?" Built (code: `roland-mc303-memory.js`, `roland-mc303-preview.js`, the generic pieces in
`intdocs/GROOVEBOX_CONTROLS.md`, "Row 56a"; tests `tests/roland-mc303-batch.test.js`):

**The editor keeps the sequencer memory.** Get all (the Pattern, Song and Pads pages' bar, and every sequencer table
page) reads the whole memory and keeps it as a Branch Library entry "Sequencer memory YYYY-MM-DD HH:MM" (its notes say
what it is); a read with the same content dates the newest entry anew instead of adding one. When the editor opens, the
newest such entry becomes its copy (`def.restore`): the pages show the user patterns, songs, sets and tables at once,
nothing is asked of the unit, and the bar says how old the copy is. A page's Get of one pattern, song or set (and a
table page's Get from device) takes that item into the copy and updates the newest entry in place; a complete dump
becomes the copy too. **The whole read takes about 6 minutes**: the MC-303 sends its sequencer data at about 3 messages
a second (on the unit, 2026-12-14: 300 variations in 101 s, 7 song packets in 2.5 s, 12 user pattern packets in 4.2 s,
the browser's whole read about 6 min), and the 48 bulk comes at about 220 ms a packet (34 packets, 7.8 s). A read of a
whole table now ends as soon as its messages are in (`SQ.EXPECT`), so a page in the background (its timers slowed) does
not stall on the quiet time.

**Edits batch up.** Every edit is kept in the copy as it is made: patterns (notes re-encoded only when they changed;
tempo; the part mute buttons are the pattern setup's part mute, word A), songs, RPS and pattern sets on their pages,
and any table on its page. The changes not sent are the items that differ from the copy as read: user pattern n (its
notes and / or its setup), song n (its steps and / or its tempo and effects), RPS set n, pattern set n, variation n:
a short list in the bar (and "Changes not sent…" on the table pages), each with Undo. Get all keeps them on top of what
it reads.

**One guided Send** (`sendSequencer`): the list of changes and the warnings (everything is replaced; storing takes
several minutes with pads 1-16 lighting); then, because the MC-303 sends nothing when its panel is used, a quick check:
its songs and user patterns are read again (two requests, about 8 s for the user's memory: 19 messages) and compared
with the copy. If they differ ("the MC-303 holds other U-03, Song 2"): Read them (the copy takes them, a change of
yours to the same item is dropped and said so; nothing is sent) or Keep the editor's (what the unit holds now is first
kept as a Branch Library entry "MC-303 before Send ..."). Without a whole copy the editor reads the whole memory first
(about 6 min), keeping the edits. Then the steps at the unit, the messages 45 ms apart, the read back (the new copy;
a change that did not land stays in the list) and the comparison. The tables are not checked (a Pattern Setup Write
or Variation Write at the unit since the copy is not seen): reading them takes most of the 6 minutes.

**The editor plays a pattern** ("Editor plays" on the Pattern page's transport, Loop on by default; "MC-303 plays"
sends Start / Stop as before). In Normal mode the MC-303 turns any channel at MIDI IN into the part PART SELECT shows
[M p.74], so the editor uses Sound Module mode (MODE SET 00), where the sequencer is off (it cannot play its own
pattern meanwhile) and each part takes its own channel. Found on the unit (`mc303preview.py smmode`, `map`, `setup`):
- MODE SET 00 sets the 16 parts to Sound Module defaults (tone 40 00, level 100, pan 64, reverb 40, chorus 0, TONE
  MODIFY 40h, every Rx switch on); MODE SET 7F returns to Normal mode and loads the current pattern's part settings (as
  selecting a pattern does), not what the parts held before.
- **A channel reaches the block of the same pattern part as in Normal mode**, not the GS order the manual's table gives
  for Sound Module mode: channel 10 block 9 (part R), channel 1 block 8 (part 1), channels 2-7 blocks A-F (parts 2-7),
  channels 8, 9 blocks 0, 1, channels 11-16 blocks 2-7 (a DT1 of the level to each block and a CC 7 on each channel,
  read back). The 48 bulk's part images are then in the order block 9, 0-8, A-F, and their Rx. channel byte does not
  follow the routing. So the pattern parts play on channels 1-7 and 10 (the parts' transmit channels).
- A setup sent the OS's way (its opening events, F966A7: CC 121, bank select, program change, the knob values, RPN 0 /
  CC 6, CC 7, 10, 5, 65, 91, 93, 16) lands in every part (all of U-50's eight parts read back: tone, level, pan, sends,
  TONE MODIFY, bend range). The knob values go as TONE MODIFY NRPNs (01 08 LFO rate, 01 20 cutoff, 01 21 resonance,
  01 63 / 64 / 66 attack / decay / release), the LFO depths as DT1 to 40 2x 44-46 when they differ from the defaults
  (40h, 0, 0), PANPOT 00 (RND) by DT1 to 40 1x 1C (CC 10 = 0 is hard left). A CC right after a DT1 was lost once (part
  1's reverb level): the DT1s go last. TONE MODIFY 2 (vibrato depth, 40 1x 31) read 0 in every part after the setup:
  it follows CC 16 (LFO MOD, 0 in all of U-50), as the unit's own opening events would set it.
- **Knob values are taken as they are, clamped to 0E-72**: a read of variation L-12 (preset 109) loaded part 3's
  cutoff 2Dh, resonance 49h, attack 2Dh, release 5Ah unchanged and its decay 7Dh as 72h (`mc303preview.py knob`). The
  preview clamps the same way. Only the parts the load reached changed (part 3; parts 2 and 4-7 kept their settings).
- Stop: All Notes Off on the eight channels, MODE SET 7F, then the editor's copy of the sound module (system effects
  and the 16 parts, as after every sequencer read). Reading the 48 bulk first would be exact but costs about 8 s.
  Checked in the browser on the unit: U-50 played (about 2-3 s to start, MODE SET and the setup), Stop put it back.
- Knob motion: each knob event as its NRPN (or DT1), and at the top of each pass the moved knobs go back to the
  setup's values. The LFO wave (knob 16, part byte 03) is not sent: its values are open (below).

**Part bytes 9 and 12 settled, 03 and header byte 20 open.** In step A the user meant to change PORTA TIME, LFO MOD
and LFO WAVE on part 1; bytes 9 (40h -> 60h) and 12 (40h -> 00h) moved. The panel explains it [M pp. 22-24]: the LFO
knob is LFO RATE or LFO MOD (the LFO button) and PORTA TIME only with FUNC lit; the RANDOM PAN button is PORTAMENTO
only with FUNC lit. With FUNC dark the knob turned LFO RATE (byte 9, as session 4 named it from F966A7: knob 0, 40 1x
30) and the button set random pan (byte 12 PANPOT, 00 = RND, as GS's 40 1x 1C). The editor shows byte 12's 00 as RND.
Byte 03 (LFO WAVE): the OS's pattern setup accessor (F915E9: parameters 15h-1Ch the parts 1-7, R; fields 1Dh-30h the 20
bytes in order) returns the bytes as stored; the LFO WAVE screen (FF34F2) shows texts from FA413C in the order 5in rd1
rd2 5qU 5A tri (SINE, RANDOM 1, RANDOM 2, SQUARE, SAW, TRIANGLE) by the menu's value. Every preset holds 1, and loading
one leaves the sound module part on SINE: whether the menu's value is byte 03 itself (1 = RANDOM 1, the load not
applying it) or byte 03 - 1 the OS does not show without following the menu's handlers further; the test below settles
it in a minute. Header byte 20 (01 after U-50's Pattern Setup Write, 00 elsewhere and in every PTIF record's
corresponding bytes): no reader of it found; the same test reads it for patterns of other lengths.

**The test for a later sitting with the user** (about 20 minutes; the MC-303's whole memory is put back at the end):
1. Before (the editor closed: Python holds the port): `python -I tools/roland/mc303/mc303live.py backup
   re/roland/mc303/backup/<date>_bulktest_before`, then `node tools/roland/mc303/bulk_test.mjs
   re/roland/mc303/backup/<date>_bulktest_before re/roland/mc303/probe/bulktest` (rps30.syx: RPS set 30 alone, its 16
   pads, pad 1 changed; whole.syx: the whole memory as backed up).
2. **Does a bulk receive keep what is not sent, and how long does a small one store?** At the unit: stop; hold SHIFT
   and FUNC, press pad 16; SELECT ▶ (rEC ▶ iuE). Then `python -I tools/roland/mc303/mc303live.py restore
   re/roland/mc303/probe/bulktest/rps30.syx` (16 DT1s, 60 ms apart). The user times the storing with a stopwatch from
   the last message until rEC ▶ iuE shows again (and notes whether pads 1-16 light), then presses EXIT.
3. Read: `mc303live.py backup re/roland/mc303/backup/<date>_bulktest_rps30` and
   `node tools/roland/mc303/seqdiff.mjs re/roland/mc303/backup/<date>_bulktest_before re/roland/mc303/backup/<date>_bulktest_rps30`.
   Expected from the manual: user patterns and songs gone. To learn: variations, pattern sets, song setups and pattern
   setups unchanged or not; RPS set 30 pad 1 changed, the other 29 sets as before or not.
4. Put everything back: at the unit SHIFT + FUNC + pad 16, SELECT ▶; then `mc303live.py restore
   re/roland/mc303/probe/bulktest/whole.syx` (1739 messages, about 2 minutes); time the storing again (the whole memory),
   EXIT; read back (`mc303live.py backup ..._bulktest_after`) and compare with `_before` (seqdiff: 0 differ; the pattern
   sets' last pad as backed up has 7 bytes, the rest stays as it was).
5. LFO WAVE and header byte 20, at the unit (pattern mode, U-49, an empty pattern): record one note on part 1 (any
   length), then FUNC menu LFO WAVE on part 1: set it to each of SIN, rd1, rd2, SQU, SAW, tri in turn, and after each a
   Pattern Setup Write (SHIFT + FUNC + pad 15, ENTER) and `python -I tools/roland/mc303/mc303seq.py read "14 30 40 00"
   "00 00 00 14"` (part 1 of U-49: byte 03 = the wave's value); finally set the pattern's length to 2 measures (or 8),
   Pattern Setup Write, `mc303seq.py read "14 30 00 00" "00 00 00 15"` (byte 20). Then erase U-49 at the unit (Pattern
   Edit, Erase) or put it back with step 4.
If step 3 shows the tables kept, Send could send only the user patterns and songs (always: they are erased) and the
changed table records; if the storing time of step 2 is much shorter than step 4's, such a Send stores faster.

Unit at the end of row 56a (2026-12-14): backups `2026-12-10_s6_start/` (this row's start) and `2026-12-14_s6_resume/`
(on resuming: the sequencer equal to `2026-12-10_after_send/`, message for message); after the probes and the browser
checks the 48 bulk was sent back from `2026-12-10_s6_start/sm_all.syx` and read back equal, both drum maps' arrays equal
to the start (`drum_restore.py`; only the memory tail differs, as on every read); the sequencer unchanged (reads only).

## Row 56b (2026-12-14): the user's observations [U, M, F]

The user's notes after using the editor (`intdocs/WEEK_1214.md`), each checked against the editor after row 56a:

1. **Mixer: controls over the next column.** The strips were allowed to shrink to 92 px while a list field is at least
   120 px (and the Tone list as wide as its longest name), centred, so they spilled left over the neighbour. Fixed in the
   shared mixer (`css/app.css`: a strip keeps its width, 132 px, the lists fill it, a long tone name is cut and is the
   list's tooltip, `groove-mixer.js`); checked in the browser at 760 and 1900 px (the mixer scrolls sideways).
2. **Get all and the preset patterns.** Get all never asked the unit for preset patterns: the MC-303 sends none. It
   reads the MC-303's own memory: user patterns, songs, the 300 variations L-01..Q-50 (each a pattern reference with
   mutes, rewritten by Variation Write: the user's L-02 is one), RPS and pattern sets, song and pattern setups. While it
   sends a variation the unit loads that variation's pattern into its sound module (stage 1), which its display may show
   as the presets going by. Nothing there comes from the ROM, so nothing is skipped; the busy line and Get all's tooltip
   now say what is read and that presets come from the data ROM file. What was open: a preset showed empty until Get,
   and the data ROM was asked for again in each session. Now the copy the user opens is kept in the Branch Library (an
   entry of its own kind, `mc303-data-rom`: `def.files`, the library can also import one; never sent anywhere), opened
   with the editor (`def.restore`), and a preset or phrase opens at once from it (`patterns.open`, decoded once a
   session); Get on a preset reads the file, not the unit (generic `patterns.offline`, `getTitle`).
3. **"MC-303 plays" gives no sound.** The transport sends Start (FAh), Stop (FCh), Continue (FBh) and, with Clock from
   the editor, the clock. The MC-303 takes Start / Stop only with **Sync Mode SLAVE or REMOTE**, in Normal mode [M MIDI
   implementation, Section 1 "System Realtime"]; it comes set to INT, where it ignores them [M p.72: "REMOTE: ...
   Start/Stop messages from an external MIDI device will start/stop the internal sequencer"]. Sync Mode is a system
   setting with no MIDI address (the SysEx map has only the sound module and the sequencer tables), so the editor cannot
   set it: **the user sets it once**: hold SHIFT, press pad 16 (System Setting), SELECT ▶ to `5y1`, VALUE to `rEt`
   (REMOTE), EXIT [M p.72]. It then plays the pattern or song chosen on the unit (PLAY MODE) at its own tempo; SLAVE
   (`5Lu`) follows the editor's clock and tempo and plays only while the clock comes. The page says so in a plain line
   under the transport whenever "MC-303 plays" is chosen (generic `transport.unitNote`), and the clock box's tooltip
   tells SLAVE. Not checked by ear on the unit: its audio does not reach the OCTA-CAPTURE's inputs (each input pair
   recorded while notes played: no signal; `re/roland/mc303/s7/audio_probe.py`).
4. **Loop length and position.** The editor's loop is the pattern's own length: a preset's PTIF record measures (the
   manual's Preset Pattern List), a user pattern's end. **A-01 is 8 measures** (its record: beat 4, 8 measures,
   147 BPM; the manual's list p.94 the same; part 2 plays only in bars 1-4, so its second half sounds different), so it
   loops after 8 bars, right; A-02 and A-03 are 4. The position did not start again at a loop: the transport counted
   from Play. Now the player gives the position within the pass (`player.pos()`, per-pass lengths kept, an edit's new
   length from the next pass), the transport shows bar : beat within the pattern (`loopBeats`, `barBeats`: its own bar)
   and for the unit's playback wraps by the shown pattern's length. Checked on the unit: A-01 played 1:1 .. 8:4, then
   1:x again.
5. **Song page: Play did nothing.** It sent Start to the unit (see 3; and the unit plays a song only in song mode).
   Now "Editor plays" on the Song page plays the song through the sound module like a pattern (generic `songMessages`,
   `groovePreview(..., { song })`): each step's pattern (repeats), a user pattern from the editor's copy, a preset or
   phrase from the data ROM, a **variation as its pattern with its mutes** (word A: parts muted, set = muted; word B:
   the rhythm groups, set = plays; the rhythm part's notes of a muted group left out by the Rhythm Set List's PART
   button column); at the **song setup's tempo** (the patterns' own tempos are not used in a song) with its **effects**
   sent first (the song setup's type / level / time and chorus type / level / rate as 40 01 30, 33, 34, 38, 3A, 3D; the
   editor's own effects go back at Stop); where the pattern changes, each part whose setup differs gets the new setup
   (the OS's opening events, `preview.setup`; at the step's first tick, so a change of sound costs about 30 ms a part).
   The step that plays is lit in the list and named beside the position ("Step 5/14 P-36 Variation"); Loop repeats the
   song. A song read from the unit now brings its song setup (one more request). The transport's tempo on the Song
   page is the song's (a change is kept in its song setup). Checked on the unit: Song 1 (14 variations P-32..P-45 of
   A-02 / A-03 / A-11 / A-23 / C-30; 142.01 BPM) read, its variations read one by one (no copy in the scratch browser:
   about 8 s before it starts), played with the steps advancing every 4 bars; Stop put the unit back.
   The song's variations in the user's memory make sense with this reading: P-32 plays only parts 3 and 6 (an intro),
   P-33 adds the snare group alone, P-45 (the last step) mutes everything.
6. **Drum setup (MAP1 / MAP2).** Not redesigned here (row 56d built the "Drum kit" view). The page now says
   what it is: the temporary settings of the drum kit loaded now, one row per note (pitch, level, pan, sends, assign
   (choke) group, Rx note off / on); MAP1 used by part R, MAP2 by a second rhythm part (Sound Module mode); reloaded from
   the rhythm set when a rhythm set or pattern is chosen. Each card says which part uses it; every column has a tooltip.
7. **Variations, RPS sets, Pattern sets.** Each page's note now begins with what it is (main's explanation to the user),
   the Pads page's notes too, and every parameter has a tooltip (part and rhythm mutes, pad pattern and part, the
   arpeggiator's motif, beat pattern, shuffle rate, accent rate and octave range named as the manual's headings).

Tests: `tests/roland-mc303-play.test.js` (presets kept and opened, variations' mutes, the song's tempo, effects, setups,
a variation read from the unit, the pages' notes), `tests/groove-controls.test.js` (the player's position and per-pass
length, songs, the transport's wrap, the lit step, groovePreview with a song).

Unit at the end of row 56b: backup `re/roland/mc303/backup/2026-12-14_56b_start/` first; only reads, notes, MODE SET
00 / 7F and the sound module sent back (the editor's Stop); see the queue row for the read-back.

## Row 56c (2026-12-14): putting the unit back [U, M]

Row 56b's report: after Stop the editor put the MC-303 back (MODE SET 7F, a 1.2 s wait, then the system and all 16
parts: 64 messages through the request queue at its 150 ms pace, about 10 s; 20 still waiting after 6 s), and leaving
the page meanwhile dropped the rest. Now:

**A job of the device.** Stop starts the put-back as a background job (generic: `groove-common.js` `grooveJob`,
`dumpjob.js` `startTransfer` with `exclusive: false`; `intdocs/GROOVEBOX_CONTROLS.md`, "Row 56c"): it goes on when
another page of the device opens, the status line shows "Putting the MC-303 back: n %", a toast says "MC-303 put back
(2.1 s)", leaving the device asks first ("The MC-303 is being put back ... Leaving now stops that"), reads are refused
meanwhile with a short text, and a new Play (or a groove page's Get) waits for it. A read's put-back (`afterRead`,
after a pattern, song, pad set or variation was read from the unit) runs the same way, also when the read failed half
way or the song did not play.

**What MODE SET 7F leaves** (`tools/roland/mc303/mc303preview.py` modeback, modesys, timing, systiming, replay,
readback; the editor in a scratch browser):
- The pattern parts hold the current pattern's settings (as after selecting it).
- An RPS part at the editor's defaults is as before; one set otherwise (level 50h, pan 30h, reverb 11h) is left at the
  Sound Module defaults (64h, 40h, 28h).
- Every system parameter is set to fixed values, not to what it held: master volume 7F, key shift and pan 40h, the
  name "MC Sound Source", the voice reserve 0 (RPS parts) / 3, reverb macro 0, character 0, pre-LPF 3, level 40h, time
  50h, feedback 0, to chorus 0, chorus macro 0, pre-LPF 0, level 0, feedback 0, delay 70h, rate 3, depth 5, to reverb 0
  (each set off its value first: the same after). The master tune comes from the unit's Tuning system setting (tUn,
  owner's manual p.72), which a DT1 to 40 00 00 does not change.
- The drum maps: MODE SET 00 sets both to the Sound Module kit, MODE SET 7F loads MAP1 from the current pattern's
  rhythm set and leaves MAP2 at the Sound Module kit. The put-back did not send them (they are temporary: reloaded
  whenever a pattern or rhythm set is chosen; the Drum setup page's Send puts the editor's copy back). Since row 56e
  it sends the editor's maps where they differ from their rhythm sets, after the parts (below).
So the editor sends the pattern parts, the RPS parts off the editor's defaults and the system parameters that differ
from those values (a reverb or chorus macro brings the rest of its effect after it; the voice reserve as one message):
usually 16 part messages and the chorus level (40h as read, 0 after MODE SET).

**Times.** The unit takes the 48 bulk's part messages back to back (about 45 ms each on the cable; 16 sent 5 ms apart,
all landed). A system message right before part messages made it drop two of them (the chorus level, then part R and
part 1's first halves): the system messages go after the parts, 20 ms apart (4 ms: some lost; 10 ms and more: all
landed). After MODE SET 7F the unit sets things again for about a second: the master volume and key shift sent 300 or
600 ms after it were overwritten (1000 ms: kept); after the editor played, part messages sent 300 or 800 ms after it lost
part 1 and RPS part 3's first halves in the browser (1200 ms: kept, three times each). So everything goes from 1.2 s
after MODE SET 7F. **Measured in the browser: 2.1 s from Stop** for the usual 18 messages (MODE SET 7F, 16 part
messages, the chorus level), 2.4 s with an RPS part, a reverb macro and the master volume to put back; before: about
10 s. Read back after each (the parts and the system by the editor's own reads): equal. A read's put-back (16 part
messages, no MODE SET) takes about 0.7 s; right after a variation read (which loads its pattern) the parts read back
equal. Since one put-back test that sent messages 300 ms after MODE SET 7F (with a reverb macro and the master volume
and key shift), each mode switch sets the master tune to 00 04 00 01 (+0.1 cent) where it set 00 04 00 00 before; a DT1
to 40 00 00 in either mode, or 300, 800 or 1200 ms after MODE SET 7F, does not change that (`re/roland/mc303/s7/
tune2.py`). Likely the Tuning setting: to check at the unit (SHIFT + pad 16, SELECT to tUn: 440.0 Hz shows 40.0).

Tests: `tests/groove-putback.test.js` (the job surviving a page change on the Pattern page, Play waiting or refused, a
read waiting, a read's put-back after a failed read, waiting for another job), `tests/roland-mc303-batch.test.js` (only
what differs, the order and times, a read's put-back, the master tune left to the unit).

Unit at the end of row 56c: backup `re/roland/mc303/backup/2026-12-14_56c_start/` first; the 48 bulk sent back and read
back equal to it, both drum maps equal (`drum_restore.py`: 0 values to send), the master tune reads 00 04 00 00; the
sequencer only read.

## Row 56d (2026-12-14): the Drum kit view [U, M, F]

The user: "Let's make the proposed changes to the drum setup on the MC-303". The Drum setup page was a grid of all 128
notes per map. Now it is a **Drum kit view** (generic `js/devices/generic/views/kit.js`, opted in by the drums object's
`kit`; `intdocs/GROOVEBOX_CONTROLS.md`, "Row 56d"):
- **A row per instrument of the rhythm set the map holds now**: MAP1 the set part R plays (its tone's program number),
  MAP2 the set of the part using MAP2. Named as the Rhythm Set List names them ("36 909 BD 1"), the same names the
  Pattern page's drum grid gives its rows (`kitMap`); the note's name beside its number; the PART button that mutes it
  in the name's tooltip.
- **Columns**: Pitch (PLAY NOTE NUMBER, with its note name), Level, Pan (RANDOM, L / R), Reverb send, Chorus send, Assign
  group (OFF, 1-127), Rx note on, Rx note off: typed values with their ranges and shown texts, the Rx switches as lamp
  switches; a row whose Rx note on is OFF is dimmed. Every cell's tooltip gives the manual's name.
- **Empty notes hidden**, a "Show all notes" switch for all 128. **MAP1 / MAP2 switch** only when a part uses MAP2 (in
  practice Sound Module mode). A note at the top: the kit is temporary.
- **Play notes**: clicking a row's name plays its note on the map's part channel (part R: 10; a MAP2 part: the channel
  that reaches its block in Sound Module mode). In Normal mode the MC-303 plays any MIDI IN note on the part PART SELECT
  shows [M p.74]: the switch's tooltip says to select part R.
- **Kit defaults** (toolbar): reads the part's tone and USE FOR RHYTHM PART from the unit (the editor's copy of the parts
  may be older), writes the tone back as it is, then reads the map (49 m2 00). About 3.7 s in the browser, both maps.
  The toolbar is where row 56e's Save kit / Apply kit go.
- Unchanged: the reads (49 m2 00), the live edits as single parameters (41 m1-m8 rr), Send to MC-303 (both maps as the
  49 bulk in the order the OS takes), the .syx files, the translators.

**Found on the unit** (`tools/roland/mc303/kit_live.py`, results in `re/roland/mc303/s8/`):
- Writing part R's tone (40 19 00), even the one it holds, reloads MAP1 from the rhythm set: three values changed
  beforehand (a level, a pitch, a pan) went back, no other map value and no part byte moved, MAP2 was untouched. A map
  read sent right after the DT1 already holds the reloaded values.
- Setting a part's USE FOR RHYTHM PART to MAP2 loads MAP2 from the part's tone (block 0: tone 40 00, TR909 Set); writing
  that part's tone (40 08, TR808&Elec.Set) reloads MAP2 with that set, again each time; MAP1 stays.
- **Notes 126 and 127 play in every kit** (Rx note on, pitch 85 / 88, level 99, no sends; seen in the Jungle, TR909 and
  TR808 sets) though the Rhythm Set List ends at 118: the OS's metronome click routine (F817A4) plays note 7Fh or 7Eh
  (by a flag of its own), at a level of its own (zero: no click). The view names them "Metronome click". Notes 0-10 and
  119-125 are empty (Rx note on OFF, pitch 0, no sends). PLAY NOTE NUMBER is the pitch the sound plays at, not the key:
  60 for many instruments, others 32-96.
- The simulator does the same (`rhythmSetMap`: made-up values, the set's instruments and 126 / 127 playing).

Tests: `tests/roland-mc303-kit.test.js` (the maps and their kits, the names the drum grid uses, the view with the fake
DOM: rows, Show all notes, no tabs, edits as 41 m1-m8 rr, the Rx switch dimming, a name playing its note, the MAP2
switch; Kit defaults against the simulator; the simulator's reloads), `tests/roland-mc303-play.test.js` (the notes).

Unit at the end of row 56d: backup `re/roland/mc303/backup/2026-12-14_56d_start/` first, the sound module put back from
it after the backup's own sequencer reads; reference of both maps with levels `re/roland/mc303/s8/maps_start.json`. After
the probes and the browser checks (MAP1 and MAP2 edits, Kit defaults on both, part 2 set to MAP2 / House Set) the 48 bulk
sent back and read back equal to the backup, both maps sent back (`kit_live.py putmaps`) and read back equal to the
reference in all seven arrays (and to the backup's 49 files); the sequencer only read.

## Row 56e (2026-12-14): keep a drum kit you made [U, F]

The user: "if someone makes a setup their enjoy, can we design a feature to persist those settings in a more meaningful
way? It would be a lot of work to change them, only to lose it all on pattern change is sub-optimal." The MC-303 keeps no
drum map edit, so the editor keeps it (`js/devices/defs/roland-mc303-kits.js`, the generic `js/devices/generic/groove/
kits.js`; `intdocs/GROOVEBOX_CONTROLS.md`, "Row 56e"):

- **Save kit…** (Drum setup page): the map shown as a named kit, 12 characters (the MC-303's DRUM MAP NAME, 41 m0 00,
  which it takes and drops), kept in the Branch Library (an entry of kind `drum-kit`, listed with Apply / To Head
  Library / Export / Rename / Delete; "Import Drum kit..." takes .syx files) and, ticked by default, in the Head Library
  (a patch of kind `drum-kit` in the sub-library "MC-303 drum kits"); a kit saved again under its name is replaced.
  "Save as .syx file" saves it as a file only. The card's head says which kit the map holds ("Kit: Big Kick", "(changed)"
  after an edit).
- **Apply kit…**: a saved kit (Branch Library or Head Library: one from the Head Library is copied into the Branch
  Library) or a .syx file (kept too) to MAP1, or MAP2 when a part uses it; the kit of the pattern the Pattern page shows
  comes first. For when a pattern was chosen on the MC-303's panel (it sends nothing then).
- **Kit** on the Pattern page (user patterns) and the Song page: attaches a kit (kept on the kit's entry, so it outlives
  Get all and Send). It is sent when the pattern or song is chosen there or attached, when the MC-303 is started from the
  editor ("MC-303 plays": before Start and its values again 0.5 s later), and when the editor plays it: after the setup
  (Sound Module mode: part R's program change loads its set into MAP1, then the kit), and in a song at each step whose
  part R setup or kit changes (a song's kit plays every step; without one each step's user pattern brings its own; a
  step without a kit after one with goes back to the set's own values by part R's tone). Variations bring their base
  pattern's kit.
- **MIDI files** of a pattern or song start with the kit's SysEx in a track of its own ("Kit <name>"), so a DAW or
  sequencer playing the file makes the kit again; a song's file has the song's kit only (the report says so when its
  patterns have kits).
- **The editor's put-backs** (after Editor plays, after a sequencer read) now send its drum maps after the parts, where
  they differ from their rhythm sets: part R's 48 bulk image reloads MAP1, so before this the unit lost any kit there.

**A kit's SysEx** (a .syx file, a Branch Library entry, the start of a MIDI file): the name (DT1 41 m0 00, 12
characters), the tone of the part playing the map (DT1 40 19 00 for MAP1: the rhythm set; the MC-303 loads the set's
own values, which also clears what the map held), then each value that differs from the set's own (DT1 41 mk rr, one
byte). The Branch Library splits such a dump as one "Drum kit" item, the Head Library import makes it a `drum-kit` patch
(`libraryItems` item `kind`, `patches.js` dataPatch).

**The rhythm sets' own maps are in the OS** (prog103.bin 068180h, 12 records of 48Ch bytes in the Rhythm Set List's
order, named 909, 808_ELCT, CR78_606, ACIDJAZZ, BRASHJAZZ, JUNGLE, HOUSE, TRANCE_GOA, GABA_HRDCR, DETROIT, AMBNT_ABST,
HIPHOP: seven arrays of 128 bytes, LEVEL, PLAY NOTE, ASSIGN GROUP, PANPOT, REVERB, CHORUS and the Rx switches (bit 4 note
on, bit 0 note off), the name at +380h, a word a note at +38Ch). Found by searching the firmware for the unit's arrays;
`tools/roland/mc303/kit_tables.mjs` writes them into `roland-mc303-kits-data.js`. On the unit MAP1 on the Jungle Set and
MAP2 on the TR808&Elec. Set read back equal to them in every array; each set plays the Rhythm Set List's notes plus 126 /
127. So the editor knows every set's values without asking the unit (the simulator loads them too). The Real Clap's
ASSIGN GROUP (Jazz Set note 39, Brush and House Set note 27) is E2h: the 49 bulk sends E2h, a single RQ1 of it gets no
reply, a DT1 of 5 reads back 5. No DT1 carries it, so a kit never sends a value over 127.

**Measured on the unit** (`tools/roland/mc303/kit_apply.py`; backup `re/roland/mc303/backup/2026-12-14_56e_start/`, maps
`re/roland/mc303/s9/maps_start.json`):
- Part R's tone, then 48 values (levels, pans, pitches of 16 notes) back to back: all landed, nothing else changed; the
  same without the tone.
- Sound Module mode (MODE SET 00, 1.2 s): part R (block 9) is a MAP1 rhythm part (tone 40 00); the setup's program
  change on channel 10 and then the 48 values at once: all landed, the rest equal to the set. MODE SET 7F loads MAP1
  from the current pattern's set (the kit gone).
- After MODE SET 00 / 7F the kit (tone and values) 0.3, 0.6, 1.0 or 1.2 s later: all landed each time.
- Part R's 48 bulk image (two DT1s, as the put-back sends it): MAP1 reloaded (the kit gone).
- Start (FAh) with the unit in Sync Mode INT: ignored (it echoes FAh and FCh: MIDI thru), the kit stayed. Whether Start in
  REMOTE (or each pass of a playing pattern) loads the set again is open (the Sync Mode has no MIDI address).
- In the browser (scratch Chrome on the unit): a kit saved (Branch Library and Head Library), Kit defaults (127 / 64 back),
  Apply kit (66 / 20 again); U-50 read (the read's put-back left the kit in MAP1), the kit attached to U-50 (sent),
  Editor plays U-50 (the kit in MAP1 while it played), Stop (the put-back left it), "MC-303 plays" (sent).

Tests: `tests/roland-mc303-kits.test.js` (the tables, against the OS and the unit's map when re/ has them; a kit's SysEx;
Apply on the simulator; the Drum kit view's Save kit / Apply kit with the Branch Library and a Head Library; attached
kits; the preview and a song; the put-backs; MIDI files, libraryItems, the Head Library import, the Branch Library file
kind; the Pattern page's Kit list).

Unit at the end of row 56e: the 48 bulk sent back and read back equal to the backup, both maps sent back (`kit_live.py
putmaps`) and read back equal to `re/roland/mc303/s9/maps_start.json` in all seven arrays; the sequencer only read.

## Row 56f (2026-12-14): Sync Mode REMOTE, the editor's Play, the Song page [U, F]

The user: "I turned Sync mode to Remote, and on pattern mode, when I press play, it looks like it's not delaying long
enough for the mc-303 to switch into sound module mode, timing out, then switching modes back. ... In song mode, it shows
variations selected, I press play and it says there are no steps to play. I press get, and all the steps in the song
disappear". The unit: Sync Mode REMOTE, master tune 40.0 (440.0 Hz). Tool: `tools/roland/mc303/sync_probe.py` (`mode`,
`taken`, `start`, `listen`); work files `re/roland/mc303/s10/`.

**The mode is read, not waited for.** The system name (40 01 00, 16 characters) reads "MC Sound Source " in Normal mode
and "GS Sound Source " in Sound Module mode, a read that says which mode the unit is in. Measured in REMOTE (Sync Mode
has no MIDI address, so INT could not be measured again; row 56c's INT times stand):
- MODE SET 00: an RQ1 sent right after it is answered about 70 ms later with "GS"; a part DT1 sent 0-700 ms after it stays.
- MODE SET 7F: no RQ1 is answered for about 1.65 s (those sent in its first 0.6 s are lost, those from about 1 s on
  answered at about 1.65 s), then "MC". DT1s from 1.2 s on are taken (the put-back's parts at 1.2 s read back equal).
- The unit drops a message that comes within about 10 ms after one of its replies (0-10 ms: none of 6 answered, 20 ms
  and more: all). The client's queue keeps 45 ms.
- After MODE SET 7F it sends CC 124 and CC 127 (omni off, poly on) on all 16 channels.

**What went wrong at Play**, reproduced in the browser by pressing Play while the editor was still reading as it opens:
the editor's copy of the memory arrived meanwhile, the Pattern page redrew and stopped the play, and the put-back's
MODE SET 7F (sent at once by the put-back job) overtook the MODE SET 00 still waiting in the client's queue behind the
reads; the reads then went out in the 1.65 s after MODE SET 7F and got no reply ("No reply from the MC-303"). Now:
- Play waits for the editor's queued reads and its reads at opening (`g.loadingStandard`), sends MODE SET 00, reads the
  mode until "GS" (about 0.15 s through the queue), then the setup at once: the first note about 0.9 s after Play (was
  about 2.3 s with the fixed 1.2 s wait). No answer within 4 s: a plain error; Stop puts the unit back. Without an input
  port the old 1.2 s wait.
- Stop waits for a Play still preparing the unit (it sends nothing more), so the switch back always comes after the
  switch in (generic, `groove-common.js`); the put-back waits for queued reads, sends MODE SET 7F, reads the mode from
  1 s and sends the parts once the unit answers (about 1.65 s), not before 1.2 s: 2.5 s from Stop in REMOTE.
- The Pattern page plays on when the copy is opened again with the same pattern; the transport's Play follows the
  connection (it stayed off when the page opened before the ports).
Checked on the unit: U-50 and Song 1 played by the editor and put back (the 48 bulk and both maps read back equal).

**"MC-303 plays" (Start / Stop / Continue)**: the editor sends FAh at Play, FCh at Stop, FBh at Continue (seen going out).
Whether the MC-303 then plays could not be seen from here: it sends no clock (Sync Out off) and no notes (Out Assign
INT), MIDI thru is off now (no echo of notes or controllers; row 56e saw FAh / FCh echoed in INT), and nothing it would
change while playing A-01 (part 2's cutoff and part 6's pan, which A-01's knob and CC events move; the effects) moved in
16 s after Start; with clock sent too, the same. In Normal mode a controller from MIDI IN does not show in any part's
parameters either, so a read cannot tell. A kit applied before Start (three MAP1 levels) and a part marker stayed for 16 s
after Start (one pass of A-01 is 13 s): if the unit played, neither Start nor the next pass reloaded the rhythm set; this
is not settled. The editor keeps sending the kit before Start and again 0.5 s after (row 56e). To see it: with Sync Out ON
(5y2) the MC-303 may send its clock, which would show the editor when it plays and when a pass begins.

**The Song page.**
- **Songs 1-6 are the factory demo songs, in the user memory, and writable**: steps of the factory variations P-32..Q-50
  (231-299: 14, 11, 8, 8, 20 and 8 steps). The OS keeps the ranges as words in its initialised data (the first steps at
  prog103.bin 0223C3h: 0, 14, 25, 33, 41, 61; the last at 0223CFh: 13, 24, 32, 40, 60, 68; found by search, the code that
  reads them not followed); the data ROM has no song block (its directory: PTBD, RPBD, PTIF, RPSU, nPTN, nRPS). All ten
  songs are writable (the guided Send replaced and restored them in row 56a). The page says "Factory demo song
  (writable)" beside such a song (generic `songs.slotNote`) and its ⓘ note says so for all ten
  (`SQ.FACTORY_SONGS`).
- **"No steps to play"**: every step of songs 1-6 is a variation of a preset pattern, whose notes come from the data ROM
  copy. Without one in the Branch Library the editor asked for it once per step, and a "no" left every step out. Now it
  asks once (a "no" is kept 20 s) and Play says why ("No data ROM opened: ...") instead of "no steps to play" (generic: the
  first reason when no step can play). With the copy in the Branch Library the presets load by themselves.
- **Get emptied the song**: an empty song sends nothing, so a song read that got no reply (the unit busy, e.g. in the 1.65 s
  after MODE SET 7F) was taken as an empty song. Now the song setup is read first (it always answers): no reply, an error
  and the editor's copy is kept; the same for a user pattern (its setup), RPS and pattern sets, and the check before a Send.
- **A song setup read loads that song's effects** into the sound module (every one, after about 0.5 s; pattern setup reads
  do not): the read's put-back (Get on the Song page, the Song setup page, Get all) now sends the editor's reverb and chorus
  back too (15 messages after the parts).

Tests: `tests/roland-mc303-sync.test.js`. Unit at the end of row 56f: backup `re/roland/mc303/backup/2026-12-14_56f_start/`
first; the 48 bulk read back equal to it, both maps equal to its 49 files and, in all seven arrays (levels included), to
their rhythm sets' own values (`re/roland/mc303/s10/maps_end.json`), Normal mode, stopped; the sequencer only read (songs,
song setups and user patterns compared equal). After `mc303live.py restore` of the 48 bulk, part R's image once did not
land (it reloads MAP1): sending its two packets alone fixed it; read the unit back after a restore.

## Row 56g (2026-12-14): what the unit plays, presets without Get, the clock option, the kit wording [U, F, M]

The user: "I selected "MC-303 plays" on multiple patterns and pressed play, and nothing was heard on the unit. ... when we
switch to a Preset pattern, I'd like it to auto-load the pattern without having to press Get each time ... If I switch the
clock control (SY1) to external or slave, and I check "clock from the editor" it will play the currently selected pattern
on the MC-303. Not what is in our pattern editor window ... Apply a drum kit is unclear". The unit: Sync Mode REMOTE, master
tune 40.0. Tools: `tools/roland/mc303/remote_probe.py`, `which_pattern.mjs`; work files `re/roland/mc303/s11/`
(`latency.py`, `rt_tests.py`, `sm_visit.py`, `slave_test.py`). Backup at the start: `re/roland/mc303/backup/2026-12-14_56g_start/`
(the sequencer equal to row 56f's start, message for message).

**What the OS does with Start, Continue, Stop, the clock, Song Position and Song Select** [F]. The MIDI IN parser
(FAAB76: a jump table for F0-FF at FAAB8B) passes each realtime byte on only when its bit in a receive mask (D:51CE) is
set: bit 3 Timing Clock (F8h, FB69C8), bit 4 Start (FAh, FB6A8D), bit 5 Continue (FBh, FB6AB9), bit 6 Stop (FCh, FB6AD2);
bit 1 Song Position Pointer (F2h, FB695C) and bit 2 Song Select (F3h, FB699F) are parsed but their bits are cleared in
every case (FA7FB0 at start-up, FB65D5 for each Sync Mode): the MC-303 never takes them. The Sync Mode (D:DF21: 0 INT,
1 SLAVE, 2 REMOTE, a system setting checked at start-up, FB0A2B) is applied at start-up (FB06FC) and when it is changed
in the menu (FBB7EF): INT: internal clock, Start / Continue / Stop off; SLAVE: the external clock (bit 3) and Start /
Continue / Stop on; REMOTE: the internal clock and Start / Continue / Stop on. Start (state 0 only) asks for a start from
the top (the position set to 0) and the sequencer starts at the next tick of its own clock (REMOTE) or with the next
clock (SLAVE: without clock it waits); Continue the same without the position; Stop (while starting or playing) stops at
the next tick. **MODE SET 7F restarts the OS** (F88EE9: JMPP FF05C9, the reset entry): this is why the unit is silent
for about 1.65 s after it, sends CC 124 / 127 on all channels and sets its system to fixed values (row 56c).

**On the unit (REMOTE).** A playing sequencer keeps the MC-303 busy: its answers to a one-byte RQ1 take 14 ms at the 90th
percentile when it is stopped and 27-31 ms (max 36-113 ms) while it plays A-01 (`latency.py`, `rt_tests.py`); in Sound
Module mode, where the sequencer is off, Start changed nothing (the control). So:
- Start (FAh) from MIDI IN started the MC-303 five times, also 1 ms after one of its replies and in the middle of a long
  reply (the 48 bulk); Continue (FBh) started it too; Stop (FCh) stopped it each time.
- It plays its own **current pattern**: the one selected on its panel, as stored in it. MODE SET 00 then 7F loads that
  pattern's part settings (row 56a), and `remote_probe.py current` + `which_pattern.mjs` named it: **A-01** (all 56 part
  values equal). A sequencer read does not select a pattern: after the backup (all 300 variations, all pattern setups and
  user patterns read; the last read loads U-50's parts) the current pattern was still A-01.
- **The editor cannot select a pattern or song on the MC-303 over MIDI**: program change and bank select set a part's
  tone (in Normal mode the part PART SELECT shows) [M]; Song Select and Song Position are never taken (above); the SysEx
  map has no address for the current pattern or the system settings (the sequencer addresses, FA814F: tables 10-15 and
  the user patterns, taken only in bulk receive) [F, M].
- After one Sound Module mode visit in which Start and Stop were sent (MODE SET 00, Start, part reads, Stop, MODE SET 7F:
  `rt_tests.py sm`), the MC-303 took no Start any more: not Start alone, not Start with a running clock (SLAVE style),
  also after more mode switches (`sm_visit.py`), while the same pattern (A-01) stayed selected. Since MODE SET 7F
  restarts the OS, which applies the stored Sync Mode, the stored setting was then most likely no longer REMOTE (or the
  user changed it at that moment: not known from here). Row 56f's Start test, which saw nothing, also came after the
  editor had played in Sound Module mode; the user's silent "MC-303 plays" likely the same. **Open, for the user at the
  unit**: what 5y1 shows now; then, with 5y1 rEt again, which Sound Module visit stops Start (`sm_visit.py`: nothing sent
  in it, reads in it, Start in it). The editor no longer sends Start, Continue or Stop into Sound Module mode (below), and
  the page says to set 5y1 again if the MC-303 stays silent.

**The editor (row 56g).**
- **"MC-303 plays" checks before Start** (`def.groove.transport.ready`, generic in `transport.js` / `groove-common.js`):
  it waits for the editor's put-back (after Editor plays) and queued reads, reads the mode (40 01 00): Normal mode, then
  the pattern's kit (if one is attached) and Start; Sound Module mode, the put-back first (MODE SET 7F and the editor's
  sound settings), then Start; no answer, an error and nothing sent. A Stop pressed meanwhile sends nothing. Start,
  Continue and Stop are no longer sent into Sound Module mode or the 1.65 s restart after MODE SET 7F (before, Play right
  after switching from Editor plays sent Start at once, while the put-back was still running).
- **The words**: the choices read "Editor plays (your edits, through the MC-303's sounds)" (Song page: "your song") and
  "MC-303 plays (the pattern selected on it)" (Song page: "the song or pattern selected on it"), each with a tooltip; the
  clock box "Send MIDI clock (the MC-303 follows the editor's tempo; needs Sync Mode SLAVE)", its tooltip saying it still
  plays its own pattern; the line under the transport while "MC-303 plays" is chosen: "The MC-303 plays the pattern or
  song selected on its own panel, as stored in it: the editor cannot select it over MIDI, and edits not sent are not
  heard", then what Sync Mode it needs and how to set it.
- **Presets open by themselves**: choosing a preset pattern or an RPS phrase (and opening the page on one) reads it from
  the data ROM copy at once (generic: `patterns.offline` slots open by themselves, `read(..., { auto: true })`). Without a
  copy kept, the first such slot asks for the file once; after a "no" the slots stay empty without asking again in the
  session (Get asks again). Song steps and variations already took their presets from the copy without Get (row 56b).
- **The drum kit wording** (main's explanation is the model): "Apply kit…" is **"Send a saved kit…"**: it sends a saved
  kit's per-drum settings (pitch, level, pan, sends, choke group, note on / off) into the MC-303's current drum map now, so
  part R plays with them; temporary (the unit loads the rhythm set's own map again when a pattern or rhythm set is
  chosen); nothing is stored on the MC-303; the rhythm set is not changed. Its dialog is "Send a saved kit" with a Send
  button and that note. "Kit defaults" is **"Reset to the rhythm set"** (the set's own values back into the map; a saved
  kit stays saved). The Pattern and Song pages' list is **"Kit sent with this pattern"** / **"Kit sent with this song"**,
  its tooltip saying when the editor sends it. The Branch Library's kit action "Apply" is "Send to MC-303".

Tests: `tests/roland-mc303-remote.test.js` (the transport's ready, MC-303 plays on the simulator: the mode read, the kit,
then Start; Sound Module mode put back first; no answer; presets opening by themselves; the kit wording).

## Row 56h (2026-12-14): a kit through the unit's own play; what turns Start off [U, F]

The user: "5y1 showed rEt and tUn 40.0. "MC-303 plays" on A-01 played back A-01." Tool: `tools/roland/mc303/start_probe.py`
(`test`, `send`, `visit`, `kit`, `seqread`); work files `re/roland/mc303/s12/` (`sequence.sh`: each step then the Start
test, `read_restart.py`, `rps_pad.py`, `mapcheck.py`, the logs). Backup at the start:
`re/roland/mc303/backup/2026-12-14_56h_start/` (the sequencer equal to row 56g's start, file for file).

**Whether it plays: a sequencer read.** While the MC-303 plays it answers no sequencer read: RPS set 1 (16 messages)
answered stopped after 40 ms, nothing 0.5 s after Start, all at once again after Stop (also a single pad, 11 00 00 00 size
00 00 00 05: one message; the read changes nothing in the sound module or MAP1). Row 56g's sign, slower answers (p90 14.5 ms
stopped, 23-40 ms playing A-01), shows only a busy pattern: after a read of the whole sequencer memory the unit played with
p90 14.5 ms (its sequencer left on another, likely empty, pattern; MODE SET 7F loads A-01 again), the read refused. The
Start test (`start_probe.py test`) uses the read.

**A kit holds while the MC-303 plays** (row 56e's question). A-01 (part R tone 40 30), 5y1 rEt: the kit sent as the editor
sends it (part R's tone, then the levels and pans of notes 36, 38, 42, 46 back to back) and part 1's level set to a marker,
then Start: for 45 s (three and a half 13 s passes, the unit busy all along) the 8 values read back as sent every 0.6 s,
MAP1 read whole while it played held them and the set's own values elsewhere (888 of 888), the same after Stop; the marker
stayed. Start and each pass load neither the rhythm set nor the pattern's setup (`re/roland/mc303/s12/kit_play2.json`). So
the editor sends the kit once, before Start (row 56e's second send 0.5 s after Start is gone), and needs no pass timing.
Not measured: a song the MC-303 plays chooses a pattern at each step, which likely loads that pattern's rhythm set (the kit
then holds until the first step change; with Sync Out ON the clock would let the editor count to a step).

**What turns Start off.** At the start of the row the MC-303 took no Start; the user then found 5y1 at int (it had been set
to rEt and had played). With 5y1 rEt again, each thing this row had done before was repeated with the Start test after it
(`sequence.sh`, logs `sequence1.log`, `sequence2.log`): the identity request, the 48 and 49 reads, a read of the whole
sequencer memory (the backup), the 48 bulk sent back, the drum maps sent back: Start taken after each. Then a Sound Module
visit with nothing in it (MODE SET 00, 1 s, MODE SET 7F, nothing sent for 3 s): **no Start any more**. So the switch back
(MODE SET 7F restarts the OS) is the cause; row 56g's Start and Stop in Sound Module mode were not (its visit had the
switch back too). No sequencer read restarts the unit (no CC 124 / 127 after any of them: `read_restart.py`).
- The OS [F]: only three places write Sync Mode (D:DF21): the 5y1 menu (FBB8EC; its handler FBB7A4 applies a change, from
  the old value to the new, through FB654A / FB65D5), the start-up check (FB0A2B: a value out of 0-2 becomes INT) and the
  factory defaults copy of the whole system block (FB0AB8 from FB1275 / FB12AF, reached only with panel keys held at
  power-on: FFF075 / FFF08A). No MIDI message writes it; Start is taken only through the receive mask FB654A / FB65D5 set,
  and the sequencer task applies the stored value at each start (FB6CFC, FB06FC). As read, the reset's RAM clear
  (A0:0000-D5A0, A0:F209-FFFF, A1:0000-A1FA, A1:D006-FFFF) leaves the system block alone if the tasks' data bank is A0, as
  most bank switches suggest; the manual says the system settings are kept at power-off. Why the switch back still leaves
  Start off is not found in the listing.
- Open, a look at the unit: after the switch, does 5y1 show int (the stored value changed) or still rEt (only not
  applied)? The editor's words cover both (VALUE to rEt; if it shows rEt, to int and back). Also the user's idea that a
  power cycle resets it to INT (the OS says the value is kept).
- Nothing over MIDI brings Start back after the switch: Stop, Start, another Sound Module visit (with or without reads in
  the restart) did not; only the 5y1 menu does.

**The editor (row 56h).**
- **The check after Start**: 0.7 s after a Start or Continue that "MC-303 plays" made ready, the editor reads RPS set 1's
  first pad; an answer means the MC-303 did not start, and an error says so with what to set at the unit (hold SHIFT,
  press pad 16, SELECT ▶ to 5y1, VALUE to rEt, EXIT). A Stop or another Start meanwhile: no read.
- **Sound Module mode at Play**: the editor still puts the MC-303 back (MODE SET 7F and its sound settings), then sends
  no Start (it would be ignored) and says what to set at the unit.
- The kit goes once, before Start. The page line says that the editor checks after Play.

Tests: `tests/roland-mc303-remote.test.js` (the check: the read, an answer said, none quiet, Stop meanwhile not checked,
Continue checked, a Start not made ready not checked; Sound Module mode put back, then no Start and the words).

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
- The sequencer tables are named (sessions 4 and 5, row 56a) except part byte 03 (which value is which LFO wave) and
  the pattern setup header's byte 20: the test with the user in "Row 56a" settles both; and whether a bulk receive
  keeps the tables not sent (the same test).

## Open questions

- Clock out: INT or SLAVE (the two manual pages differ)?
- (Answered in session 5: the drum setup bulk (49) as sent and as taken, the name packet, the bytes that change
  between reads.)
- (Answered in row 56g: a sequencer read does not change the current pattern; MODE SET 7F loads the current pattern's
  parts, which name it.)
- The Out Assign setting's stored place and its effect on what the editor hears.
- Whether a DT1 to the sequencer section is taken while a pattern plays (the manual's System Setting
  screens are closed during playback).
- (Answered in row 56h: Start and each pass of a pattern the MC-303 plays load neither the rhythm set nor the pattern's
  setup: a kit sent before Start holds.)
- (Answered in row 56h: the switch back from Sound Module mode, MODE SET 7F, stops the MC-303 taking Start until the 5y1
  menu is used; Start and Stop sent in Sound Module mode were not the cause.)
- Whether a song the MC-303 plays loads each step's rhythm set (a kit sent with the song would then hold until the first
  step change).
