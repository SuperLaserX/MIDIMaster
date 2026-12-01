# Yamaha EX5 / EX5R / EX7: work handoff

The user (2026-11-30): "begin work on implementing the Yamaha EX5 ... break it into stages ... the EX7 is a
slimmed-down version, and the VL-series (VL-1, VL-70, etc) use the same VL engine as the EX5 ... My unit is
temporarily connected on the MIDI port named KS4". Device notes: `docs/devices/yamaha-ex5.md`.

## State of the unit (keep this current)

- EX5 (identity 33h), port "KS4" in and out, Device No 1 (n = 0), in Voice mode. Connected only for now.
- Backed up completely before any write: `re/ex5/backup/2026-11-30/` (`INDEX.md`, `index.json`; 675 replies, all
  checksums good).
- Written on 2026-11-30 (main's OK): the voice edit buffer (voice bulks to 40 00 00, parameter changes for the sweep
  and the editor check) and one store test on Internal 1 voice 128. Afterwards: Int1 128 identical to the backup byte
  for byte; the voice edit buffer ("Big Brass", Pre1 081, with its flag bits) identical to the backup; performance and
  VL edit buffers never written (identical). Nothing else stored, no utility change, Memory Protect untouched, Voice
  mode throughout (the unit was in Voice mode; no mode switch was needed).
- Stage 2 (2026-11-30): no writes; one identity request (`tools/midi_probe.py KS4`): still an EX5 (33h) on "KS4".
- Stage 3 (2026-11-30; the user then allowed writes anywhere, everything set back from the backup at the end):
  written: the voice edit buffer (VL and AN voices, parameter changes: sweeps and checks), the VL edit buffer (bulks,
  Table 7 parameter changes), the user VL voice VL272 (store tests), Int1 002 (its own backup data, by a bulk file
  addressed to its slot), program changes (Pre1 077, back to Pre1 081), remote keys EXIT x3 and VOICE x2.
  Restored and verified with `tools/yamaha/ex5_restore.py` (`ex5live.py verify`): voice edit buffer ("Big Brass",
  Pre1 081 selected, flag bits), performance edit buffer, VL257-VL271, Int1 002 identical to the backup.
  **Not identical:** (1) VL272: the unit changes breakpoint bytes and reserve bytes 61 / 69 when it stores a user
  VL voice (Open questions); 102 of its 1387 bytes differ from the backup ("InitVL", name and parameters as before).
  (2) The VL edit buffer: all zeros in the backup (nothing loaded since power-on); a bulk of zeros is clamped by the
  unit (name to spaces, EQ Band 2-5 Freq to their minimums), so 14 bytes differ; power-on clears it. Memory Protect
  untouched, no utility change, Voice mode throughout.

- **Stage 4 (2026-11-30): THE UNIT STOPPED ANSWERING.** Written: the voice edit buffer (drum kits, a two-key kit
  made from Pop Kit, parameter changes 60 kk al / 70 kk al: sweeps and the drum check), Internal 1 voice 128 (drum
  store tests: an 86-key kit at full speed left it broken; restored from the backup and read back identical; then a
  two-key kit stored there, after which the EX5 answered no MIDI at all: no identity reply, no dumps, remote EXIT did
  nothing; polled for 10 minutes). **To do when it answers** (or after the user power-cycles it):
  `python -I tools/yamaha/ex5_restore.py re/ex5/backup/2026-11-30 --int1-128 --vl272` (Pre1 081 selected, Int1 128,
  the voice and VL edit buffers, VL272) and check the verify lines (performance edit buffer and parts, VL257-272,
  Int1 002 and 128). Not touched in stage 4: performances, utility, Memory Protect, the mode (Voice mode throughout).
  The VL edit buffer and VL272 were already not identical after stage 3 (below).
  (After stage 4 main restored the unit and the user power-cycled it; it answered again.)
- **Stage 5 (2026-11-30):** the unit answered throughout (no hang). Written: Performance mode (remote PERFORMANCE,
  back with VOICE), the performance edit buffer (sweep, check: bulks and parameter changes), performance 128 (store
  test, then the backup stored back: identical), performance 001 (the backup file stored back to restore its edit
  flags: identical), program changes (performances 6, 10, 8; Pre1 077, Pre1 081), the voice edit buffer (flag tests,
  drum kits, the drum Wave page by remote keys EDIT / F2 / F6 / cursor / INC / DEC / EXIT, byte 115 test, the AN-layer
  check), the VL edit buffer (VL257 loaded, InitVL bulk), VL272 (stores of the backup data: canonical form, below).
  Not written: Internal voices (no store), utility, Memory Protect. Restored with `ex5_restore.py` and verified:
  **identical** to the backup: the voice edit buffer ("Big Brass", Pre1 081 selected, flag bits A0h / 88h), the 16
  performance edit buffer parts, all 128 performances, all 256 Internal voices, VL257-VL271. **Not identical:**
  (1) VL272 (canonical form of "InitVL": cannot be stored back exactly, see Open questions), (2) the VL edit buffer
  (14 clamped bytes, as after stage 3), (3) the performance edit buffer common block (8 controller nibbles the power-on
  INIT holds as 0, a bulk gives 1). (2) and (3) are volatile: a power cycle returns them to the backup's power-on
  contents. Voice mode at the end; the current performance is 8 ("Epic", as the unit had it).

- **Stage 6 (2026-11-30):** the unit answered throughout (no hang). Written: the voice edit buffer (the nine factory
  kits as the editor sends them, margin runs, remote-key and edit-flag tests: EDIT / F1 / F2 / INC / DEC / Compare /
  STORE page / SCENE 1 / KNOB MODE, Performance mode and back), Internal 1 voice 128 only (panel-path stores by remote
  keys: "EX5 STORE1", the two-key kit "EX5 DRUM2", FX Kit "EX5 DRUMFX", "Wurli Amp" back; one bulk store of a 4-element
  voice "EX5 MIDI4" (broken: 3 elements of data), then "Wurli Amp" back by the panel path), program changes (Int1 128,
  Pre1 081). Not written: performances, VL voices, other voice slots, utility, Memory Protect. Verified after the FX
  Kit store: the 255 other internal voices identical; after the bulk-store test and "Wurli Amp" stored back by the
  panel path: all 256 internal voices identical. The Performance-mode trip loaded performance 8 into the performance
  edit buffer: put back with `ex5_restore.py --perf-edit` (new option). End state (`ex5_restore.py ... --perf-edit`
  and single verifies): **identical** to the backup: the voice edit buffer ("Big Brass", Pre1 081 selected, flag bits
  A0h / 88h), the 16 performance edit buffer parts, all 256 internal voices, VL257-VL271 (performances not written
  this stage). **Not identical** (as after stage 5, all known): VL272 (canonical "InitVL", 101 bytes), the VL edit
  buffer (14 clamped bytes, volatile), the performance edit buffer common block (13 controller curve nibbles 1 where
  the power-on INIT holds 0: Bend Wheel ... Knob6, volatile; stage 5 had counted 8). Voice mode at the end; utility
  and Memory Protect untouched. (The restore's own verify can show Int1 002 "DIFFERENT" when it is read right after
  VL272: read alone it is identical, twice.) Nothing holds "KS4".
- **Stage 7 (2026-11-30): THE EX5 STOPPED TAKING WRITES (partial hang; the user is away, it stays so for now).**
  - What was sent: a Branch Library-style dump of five internal voices through the page's own send path
    (`def.rewriteOnSend`: the EX5 STORE of each slot), rotated so that every store changes its slot
    (`re/ex5/live/stage7/plan_swap.json`, 101 messages, 42 s: Int1 001 <- Trumpet (VL, from Int1 011), Int1 011 <- AN
    Layer, Int1 019 <- Wurli Amp, Int1 128 <- Alien Kit, Int2 126 <- Grusin Split; the Pre2 123 bulk left out).
  - **Only the first store landed:** Int1 001 holds "Trumpet" (the VL voice of Int1 011, byte for byte). The
    second sequence alone, sent again later, was not taken either.
  - **Since then the EX5 ignores every incoming write:** remote keys (EXIT x4, VOICE, PERFORMANCE: the performance
    edit buffer did not change), program changes (Pre1 081 not loaded), voice bulks to 40 00 00 and a parameter
    change (name character 12), each read back. It still answers dump requests and the identity. The receiver
    (main ROM 2C8058) answers requests itself (2C898E) but hands remote keys (2D28A6 -> panel key queue 703408,
    64 entries, read by the UI task), parameter changes (2BDD76) and bulks (2C8BE8 -> 2D200A) to the application
    task: that task seems stuck. Most likely a page or dialog after the panel STORE of a VL voice (the first VL
    voice ever stored by the panel path: stage 6 stored AWM voices and kits only); not traced further. The user
    will report what the screen shows (firmware texts that fit: "Sub-CPU communication error !" 2266AA, "Task
    communication error !" 226A6A, "Completed !", "Are you sure?  Yes[INC]/No[DEC]").
  - **Now on the unit:** Int1 001 = "Trumpet" (from Int1 011); all 255 other internal voices identical to the backup
    (all 256 read after the run, `re/ex5/live/stage7/verify_int_after_swap.log`); the voice edit buffer holds
    "Trumpet", the VL edit buffer the "Trumpet!" VL wave (its VL voice); the performance edit buffer unchanged ("Init
    Perfrom", with the 13 known nibbles). Not touched: performances, VL voices, utility, Memory Protect. Mode: Voice
    mode as far as known (PERFORMANCE was ignored). Main told at once. Nothing holds "KS4"; no background work.
  - **Restore steps** (when the user is back):
    1. The user reads the screen text, then **power-cycles** the EX5 rather than pressing keys: the remote keys sent
       while it was stuck may still sit in its key queue (about 18 after a queue overflow, among them ENTER, INC/YES,
       EXIT, VOICE, PERFORMANCE), and a resumed UI task would act on them; a power cycle clears that queue. The
       voices are kept (battery-backed RAM).
    2. `python -I tools/midi_probe.py KS4` (identity), then `python -I tools/yamaha/ex5_restore.py
       re/ex5/backup/2026-11-30`: selects Pre1 081, sends the voice and VL edit buffers, verifies. "current-voice.syx
       identical" shows the unit takes writes again (the VL edit buffer: 14 known clamped bytes; the performance edit
       buffer common block: the known nibbles; Int1 001 is not in that list).
    3. Int1 001 back by the panel path, alone: `node tools/yamaha/ex5_sendback.mjs re/ex5/backup/2026-11-30
       re/ex5/live/stage7/plan_restore001.json --files voice-int1-001.syx`, then `python -I tools/yamaha/ex5live.py
       seq re/ex5/live/stage7/plan_restore001.json re/ex5/live/stage7/result_restore001.json`. Its program change
       selects Int1 001 = Trumpet (a VL voice) before Grusin Split (AWM, 4 elements) goes to the edit buffer and is
       stored: if the unit stalls again, it is the VL voice being selected, not stored (tell main). A bulk store to
       53 00 00 is no way back: it keeps the slot's old size (1 element of Trumpet; Grusin has 4).
    4. Verify: `python -I tools/yamaha/ex5live.py verify re/ex5/backup/2026-11-30/voice-int1-*.syx
       re/ex5/backup/2026-11-30/voice-int2-*.syx` (all 256 identical expected), then step 2 again (the store leaves
       Int1 001 selected; the restore puts Pre1 081 and the edit buffers back).
  - (Done in stage 8: the user saw "Init Perform" and power-cycled the unit; restored and verified, below.)

- **Stage 8 (2026-11-30): the unit answered throughout (no stall).**
  - **Found after the power cycle:** the EX5 came up in Performance mode with performance 8 ("Epic") in the
    performance edit buffer (a voice parameter change was not taken, a performance one was): the keys queued during the
    stage 7 stall (PERFORMANCE among them) had been acted on later. All 128 performances and the 255 other internal
    voices identical to the backup (`re/ex5/live/stage8/verify_start.log`); only Int1 001 (Trumpet) differed.
  - **Written:** `ex5_restore.py --perf-edit` (PERFORMANCE, the performance edit buffer, VOICE: back in Voice mode),
    Int1 001, 011, 019, 128 and Int2 126 (panel STOREs: the stall search and the send-back checks; one bulk store of
    Int1 001's own data to the same-size slot), the voice edit buffer (voices, parameter-change probes on name
    character 11, set back each time), program changes. Not written: performances (memory), VL voices, utility,
    Memory Protect.
  - **End state** (`ex5_restore.py`, then `verify_end.log`): identical to the backup: all 128 performances, 255 of
    256 internal voices, VL257-VL271, the voice edit buffer ("Big Brass", Pre1 081 selected, flag bits), the 16
    performance edit buffer parts. **Int1 001** ("Grusin Split") differs in one byte: element 4 byte 124 is 00h, the
    backup 80h (bit 7, which the TG ignores and MIDI cannot put back: device doc "AWM element byte 124 bit 7"; the
    sound is the same). Known as before: VL272 (canonical "InitVL", 101 bytes), the VL edit buffer (14 clamped bytes,
    volatile), the performance edit buffer common block (13 curve nibbles, volatile). Voice mode; nothing holds
    "KS4"; no background work.

## Design (for reuse)

- **Family layer** `js/devices/defs/yamaha-ex-*.js`, one definition per catalog entry (`yamaha-ex5.js` today for
  "EX5/EX5R/EX7"; the EX7 a slimmed model of the same code once it has its own entry):
  - `yamaha-ex-sysex.js`: messages (bulk, request, parameter change, remote keys), 7-to-8 packing, parsing.
  - `yamaha-ex-voice.js`: voice codec (bulk with only the elements that are on <-> 764-byte editor voice), the INIT
    VOICE from the firmware, names, types.
  - `yamaha-ex-common.js`: the common block (236 bytes) as parameters with their parameter changes; categories.
  - `yamaha-ex-awm.js` + generated `yamaha-ex-awm-map.js`: the AWM element (132 bytes).
  - `yamaha-ex-translate.js`: the voice translator (family `yamaha-ex`).
  - The VL and AN elements of a voice: engine views in `yamaha-ex-awm.js` (`ENGINES`: the same element bytes,
    the engine's own layout, descriptors and labels); the VL element data: `yamaha-ex-vl.js` over `yamaha-vl.js`.
  - Later: `yamaha-ex-effects.js` (reverb / chorus / insertion types with their parameter lists and
    value texts), `yamaha-ex-perf.js` (performances, `obj.multi`), `yamaha-ex-drum.js` (drum voices: common + up to
    129 keys).
- **The VL engine** `js/devices/defs/yamaha-vl.js` (stage 3, done): Table 7 of the EX5 data list (the VL element
  data, 1387 bytes, 7-bit, address = byte offset am x 128 + al) as parameters with no transport of its own:
  `vlParams({base, prefix, sectionPrefix})` gives each parameter `vl: {offset, size}`; the model sends
  `vlValue(data, p)` (the stored 7-bit bytes, high first) to its own address. Also `VL_SECTIONS`, names, the 272 VL
  wave names, `vlToCommon` / `vlFromCommon` (family `yamaha-vl`). Generated map: `yamaha-vl-map.js`
  (`tools/yamaha/vl_table7.mjs` from the data list text). The EX5 side is `yamaha-ex-vl.js` (model 57h, 20 00 00
  edit buffer, 31 00 nn user VL voices). Other VL models: "Stage 8" below.
- **Catalog:** one entry `yamaha-ex5` "EX5/EX5R/EX7". The EX7 has no VL (its TG program XT672/673 differs; the main
  program is shared) and a 61-key keyboard; the EX5R no keyboard. Recognise all three identities (33h / 34h / 40h).

## Done (stage 1, 2026-11-30)

- Manuals: the data list (MIDI pages as text) and the EX5/5R/7 owner's manual in `re/ex5/docs/`.
- Firmware extracted into `re/ex5/fw/`; CPU images `re/ex5/img/` (Fujitsu FR, 32-bit big-endian, ROM at 200000h);
  `tools/yamaha/fr_dis.py` (FR disassembler). Found: the SysEx receiver (2C8058) and its address dispatch
  (bulk 2C9100, request 2C957C): only the documented addresses, no system dump; the INIT VOICE common (232834h),
  INIT element (2327B0h) and INIT performance common (23272Ch); the screen strings (`ex5_main_v111_strings.txt`;
  control destination names at 2673FC, arpeggio type names at 232A2C).
- Backup tool and live tool: `tools/yamaha/ex5live.py` (identity, req, backup, sweep, put, raw).
- Parameter map measured on the unit: `tools/yamaha/ex5live.py sweep` over every address of Tables 3-6 (each set to
  0, 1 and its maximum in the edit buffer, the buffer read back) -> `re/ex5/live/sweep_voice.json`,
  `tools/yamaha/ex5_sweepmap.py` -> `re/ex5/live/voice_map.json` / `.txt`, `tools/yamaha/ex5_awm_gen.py` ->
  `js/devices/defs/yamaha-ex-awm-map.js`.
- Live checks of the editor's messages (268 steps) and of Store: `docs/devices/yamaha-ex5.md` "Live checks".
- Editor: the voice object (common + four AWM elements): read the edit buffer, live parameter changes, Send to edit
  buffer, the four banks in the slot list (fetch, Play by bank select + program change, Store to Internal 1/2 by a
  voice bulk to 5b 00 nn), Rename, Init, Head Library hooks (recognise, libraryItems, category, setName), the
  translator. Tests: `tests/yamaha-ex5.test.js`.

## Done (stage 2, 2026-11-30): value texts from the firmware

- `tools/yamaha/fr30.mjs`: an FR30 CPU core (runs the main ROM's routines in Node); `fr_dis.py` corrected (AB MULU,
  BF MULH).
- `tools/yamaha/ex5_texts.mjs` -> `js/devices/defs/yamaha-ex-fw.js` (generated) + `re/ex5/fw/texts.txt`: the
  parameter descriptors of the common block and the AWM element, every effect type with its parameters (reverb,
  chorus, insertion S / L, FDSP), static filter types and parameters, DCF1 types, wave banks, 420 wave names (TG
  ROM), categories, VC destination names, arpeggio types. Device doc "Value texts" has the addresses.
- `yamaha-ex-texts.js`: helpers; `yamaha-ex-common.js` / `yamaha-ex-awm.js` use them: effect parameters named and
  ranged per type (dynamic, hidden when unused), 16-bit effect values as one parameter (high x 256 + low), VC
  destinations by the firmware's rules, arpeggio types, categories, waves "0001 Pf:Grnd1", LFO2 destination, static
  filter parameters per type, the composite DCF1 Type (firmware getter / setter), firmware ranges (Pitch EG Depth
  0-127, Detune 53-203...). Factory values beyond the ranges are listed in the device doc and pinned by a test.
- Tests: `tests/yamaha-ex5.test.js` (10): emulator formatters, tables, DCF1 round trip, every factory value texted.

Left from stage 2 (small): the controller Assign Switch bytes (Table 4 50 00 00-19; the firmware draws them as a
grid, no formatter: their bit meaning is still to read from the page code), the VC destination element bytes'
bits 4-7, common byte 115 bits 6-7 (factory 64 / 128: data list "Insertion Large / Small"), bytes 111 / 112 and 136
bit 2 (reserve), the element "Other bits"; all shown as typed values. Find them in the page code (the area F
composite parameters F0xx are the screen's own: 2BCC00 dispatch).

## Done (stage 3, 2026-11-30): the VL engine

- `yamaha-vl.js` + `yamaha-vl-map.js` (above); `yamaha-ex-vl.js`: the VL page (VL edit buffer read / live
  parameter changes 57 20 am al with one or two data bytes / Send / Init = InitVL / Rename; the 16 user VL voices as
  slots with fetch and Store; Head Library items; translator). Breakpoints offer the range between their neighbours
  (the unit keeps them there).
- The VL element of a VL voice (element 1, element type 1): the EX5's own view (descriptor table 2863F4 chosen by
  the element type in 2B9E5E; labels from the VL edit pages; layout measured by a sweep): `yamaha-ex-awm.js`
  `ENGINES` / `engineParams` (53 parameters; the AWM view of element 1 hidden for a VL element). The same code
  takes the AN element once its layout (`AN_EL`) is measured (sweep prepared: `re/ex5/live/an_params.json`).
- `ex5_texts.mjs` now also writes ELEMENT_VL, ELEMENT_AN (286EB4) and the VL / AN screen labels (page items).
- Live checks on the unit: `re/ex5/live/vl_check*.log` (device doc "VL"). Tests: `tests/yamaha-vl.test.js`.

### Also done in stage 3: the AN element and FDSP voices

- The AN element view (element 1 of an AN voice): `AN_EL` in `yamaha-ex-awm.js` (measured), AN descriptors and
  AN page labels; 170 of 170 live checks; every factory AN value texted. FDSP voices need nothing beyond the common
  block's FDSP type and parameters (stage 2). Device doc "AN element".
- Voice warnings name the engine (VL / AN / FDSP). Breakpoints of the VL data go as the whole VL element (some of
  their parameter changes store a fixed value): 60 of 60 live checks exact.

## Done (stage 4, 2026-11-30): drum voices, performances, stage 2 leftovers

Details in the device doc ("Drum voices", "Performances", "Stage 2 leftovers").

- **Drum voices** (`yamaha-ex-drum.js`, object `drum`, page "Drum voice"): common + up to 128 keys, drum key
  descriptors 287974, drum page labels, the TG ROM's 1484 sample names, layout measured by two sweeps, live check of
  every key parameter (exact), the nine factory kits byte for byte, rhythm translator, Head Library items. Large kits
  (over 61 keys) lose data when the whole voice is sent at full speed (the editor warns; paced sending works:
  `tools/yamaha/winmm_send.py`); drum Store is not offered (the store test broke a slot and preceded the hang).
- **Performances** (`yamaha-ex-perf.js` + `yamaha-ex-perf-map.js`, object `perf`, MIDI channels page): areas 3 / B
  descriptors and labels, part control sets (Table 2 "reserve" 1D-66), edit buffer (17 blocks), live edits, store
  (11 00 nn), translator. **The bulk map is from the data list order** (checked against the 128 factory
  performances), not yet measured; nothing of the performance was tested on the unit yet.
- **Stage 2 leftovers:** assign switches as 16 switches per controller (whole byte sent), Elem Sw 1-4 bits, bits 4-7
  read only (no page), bytes 111 / 112 and byte 136 bit 2 named from their descriptors (no page), byte 115 bits 6-7
  still kept with the FDSP type (TG use unknown). AWM fix: Velocity Limit Low / High and Level Scaling BP 2 at bit 0.
- Tools: `ex5live.py` (`--settle`, `--rquiet`, sweeps of any bulk address and several baseline bulks), `ex5_cmp.mjs`,
  `ex5_drum_plan.mjs`, `ex5_perf_gen.mjs` (`--datalist` or from `re/ex5/live/sweep_perf.json`), `winmm_send.py`;
  `ex5_texts.mjs` writes ELEMENT_DRUM, DRUM_LABELS, SAMPLES, PERF_COMMON, PERF_PART, PERF_LABELS, PART_LABELS.
- Tests: `tests/yamaha-ex5.test.js` (17) and `tests/yamaha-vl.test.js` (7) pass.

## Done (stage 5, 2026-11-30): performances on the unit, drum offsets, VL272, Branch Library, EX7 / EX5R

Details in the device doc (Performances, Drum voices, VL live checks, AN element, Stage 5).

- **Performances:** the sweep on the unit confirms the data list map (`ex5_perf_gen.mjs` now checks each data list
  row against `re/ex5/live/sweep_perf.json` and places the three stored "reserve" rows: common 56-58, part 101 bit 4,
  read only); the control sets take no parameter change (the part bulk is sent); Arp Tempo above 127 goes as the
  common bulk; edit flags cleared on read (`clearEditFlags`); Play = bank select 63 / 64 + program change. Live
  check 318 steps (`ex5_perf_plan.mjs`, `re/ex5/live/perf_check.log`): exact apart from the unit's own rules; Store
  on performance 128 exact and restored.
- **Drum voices:** Start Offset = key bytes 62-63 (60 kk 51), Loop Length Offset = 64-65 (60 kk 53), measured on the
  Wave page by remote keys (stage 4 had them at 60-61 / 62-63); bytes 60-61 read only. Large kits: the pattern of the
  full-speed loss (a few bytes from key 62 on left as the buffer held them); element bulks 60 ee 00 are taken but not
  byte for byte; a fix needs a pause after a message (asked of main). Drum store: firmware explanation (the panel
  STORE allocates elements in the main CPU's 1024-slot table before sending the voice to the TG; a MIDI bulk store
  bypasses that allocator); Store stays off.
- **VL272:** the user VL store canonicalises the data (deterministic, idempotent, independent of the loaded wave);
  the factory InitVL cannot be stored back byte for byte.
- **AN-layer voices:** element 2 as a second AN element gets the AN view (21 factory voices; 171 of 171 live).
- **Branch Library / complete dump:** performances as library items; `fullDump` (675 steps).
- **EX7 / EX5R:** `describeIdentity`; the EX7's TG has the same waves and samples; VL / AN-layer / AN+FDSP noted as
  EX5 / EX5R only.
- Tools: `ex5live.py check` reads any 5B block (`read: [ah, am, al]`, `fixed`), `verify` waits 0.6 s quiet (a
  performance arrives in 1 KB pieces); `ex5_perf_plan.mjs`, `ex5_an2_plan.mjs`; `ex5_vlslot_restore.py` docstring.
- Tests: `tests/yamaha-ex5.test.js` (19) and `tests/yamaha-vl.test.js` (7) pass.

## Done (stage 6, 2026-11-30): large kits, Store through the EX5 STORE, pacing, edit flags

Details in the device doc ("Drum voices": Large drum voices, Pacing, Store; "Edit flags").

- **Pacing:** `def.gapAfter` (main's generic feature) with `PACE` in `yamaha-ex5.js`: voice bulks (DIN time + 300 /
  600 / 1000 ms for normal / drum / kits over 61 keys), element bulks (+60 ms), program changes (300 ms), remote keys
  (150 ms), INC/YES released in a store (1500 ms).
- **Large kits:** `drumSendMsgs`: the whole voice, then keys 62 on as element bulks 60 kk 00. All nine factory kits
  (66-105 keys) sent as the editor sends them read back byte for byte; margins (0-1500 ms after the voice, 0 / 60 ms
  between keys) all exact; control (whole voice alone) wrong from key 62. Tool `tools/yamaha/ex5_pace_plan.mjs`
  (kits / store / analyse / compare) + `ex5live.py seq` (the editor's messages with its gaps, then a read-back).
- **Store through the EX5's own STORE** (`panelStore`): EXIT, EXIT, VOICE, bank select + program change (the STORE
  page offers the current voice: main ROM 39A6E0), the voice / kit to the edit buffer, STORE, ENTER, INC/YES, EXIT.
  Checked on Int1 128: a normal voice, the two-key kit, FX Kit (105 keys), "Wurli Amp" back: all exact, the 255 other
  internal voices identical afterwards. **Drum Store is offered** (Internal 1 / 2). **Normal voice Store moved to it
  too:** a bulk store (53 00 7F) of a 4-element voice over the 3-element Int1 128 kept 3 elements of data under a
  4-element header (the slot's old size), as the stage 4 kit did. The Branch Library leaves voice bulks to Internal 1 /
  2 out of a dump's send-back (`def.skipOnSend`).
- **Edit flags:** nothing reachable over MIDI sets them (remote-key edits, Compare, STORE page, SCENE, KNOB MODE,
  mode changes: all tested); program changes clear them; outside every descriptor range; documented as a device
  detail (device doc "Edit flags").
- Tests: `tests/yamaha-ex5.test.js` (23) and `tests/yamaha-vl.test.js` (7) pass.

## Done (stage 7, 2026-11-30): sending a dump back (code and tests; the live check stopped)

Details in the device doc ("Sending a dump back").

- **`def.rewriteOnSend`** (`yamaha-ex5.js`, exported `rewriteOnSend`; main's hook in `librarian.js` sendMessages): a
  voice or drum voice bulk to an Internal 1 / 2 slot (53 / 54 00 nn) becomes `panelStore` of that slot (bank select
  LSB 2 / 3, program nn) with the voice data exactly as dumped (bytes 11 / 12 too) into the edit buffer, addressed to
  the unit's Device No and voice channel now (ctx); a kit over 61 keys as `drumSendMsgs` (whole voice + element bulks
  for keys 62 on). A kit over 61 keys to the edit buffer (40 00 00) becomes `drumSendMsgs` too. Every other message
  goes as it is. Paced by `def.gapAfter` with the client's minimum gap (150 ms by default): about 7 s a normal voice,
  13 s a 72-key kit.
- **`def.skipOnSend`** now leaves out only what cannot go back: a bulk to Internal 1 / 2 that cannot be stored
  (checksum wrong, or fewer elements / keys than its header says) and the preset voices (51 / 52 00 nn, which the
  receiver ignores).
- **Tests** (`tests/yamaha-ex5.test.js`, 25 pass; `tests/yamaha-vl.test.js` and `tests/mainlib-ui.test.js` pass): all
  256 internal voices of the backup become their slot's STORE (keys, slot, data as dumped, kits with element bulks,
  nothing of it skipped); the rest unchanged; damaged and preset bulks left out (no apostrophes in the reasons); the
  big kit to the edit buffer; the Branch Library page itself (fake DOM) sending a dump of Int1 128, Pre2 123, Int2 126
  and performance 1: two STOREs and the performance, the preset left out (toast).
- **Tool** `tools/yamaha/ex5_sendback.mjs`: runs the Branch Library page's own send (librarian.js, the app's
  DeviceClient with def.gapAfter, minimum gap 150 ms, 2900 bytes per second) on a dump of backup files and records
  the messages and their times as a plan for `ex5live.py seq` (`--swap` rotates the voices over the slots,
  `--expect DIR` writes the bulks the slots should then hold, `--files` picks the dump).
- **Live check:** stopped after the first store (State of the unit, stage 7). Before it the five slots were identical
  to the backup (`re/ex5/live/stage7/verify_before.log`); the rotated dump's first store (Trumpet into Int1 001)
  landed byte for byte; then the EX5 took no more writes. Not done: the stores of AN Layer, Wurli Amp, Alien Kit and
  Grusin Split by this path, the backup dump sent back (`plan_backup.json`, ready), the read-back of every slot.

## Done (stage 8, 2026-11-30): the stall searched, the send-back checked on the unit

Details in the device doc ("Sending a dump back", stage 8; "AWM element byte 124 bit 7"; "Pacing").

- **Restore:** Int1 001 by the panel path (stepwise, probes between the parts), all 256 internal voices and 128
  performances compared; the performance edit buffer put back (the unit had come up in Performance mode).
- **The stall:** not reproduced in 20 panel STOREs with the stage 7 timing (VL voice stored slow and fast, AWM / AN
  voices over a just selected VL voice, VL store chained to the next STORE of an AN voice over another VL voice, the
  stage 7 messages on the same slots) nor in the 15 of the send-back checks. Measured: the store ends 1.6-1.9 s after
  INC/YES is released (no request answered meanwhile; then the EX5 sends the bank select and program change of the
  stored voice); the editor's closing EXIT came at 1.65 s. **Fix:** `PACE.store` 3000 ms.
- **AWM element byte 124 bit 7:** a panel STORE of a voice bulk with it writes 70h (B/C Random Sens 7); the TG ignores
  the bit (TG ROM 23D8DE / 23D87A). **Fix:** `withoutB124` (exported) clears it in every voice the editor sends
  (`voiceMsgFor`: Send, Store, the send-back); AWM elements only.
- **Send-back live check** with the new code: the backup dump, the rotated dump (`plan_swap`), the backup dump again;
  every slot read back equal to what the editor sent, the EX5 took writes after each, all 256 internal voices compared.
- Tools: `tools/yamaha/ex5_steps.py` (steps with probes, stops sending when a write is not taken, logs what the EX5
  sends); `ex5_sendback.mjs --expect` writes the slots as the editor sends them (bit 7 cleared);
  `re/ex5/live/stage8/` (`mkplan.py`, `seq2steps.py`, `pollplan.py`, `readdress.mjs`, `clearbit.mjs`, plans, logs).
- Tests: `tests/yamaha-ex5.test.js` (27) and `tests/yamaha-vl.test.js` (7) pass.

## Next stage starts with

**After stage 8:** the editor meets the criteria (FULL proposed to main). Left, none of it missing data:
1. Hardware checks the user can do: listen to Start / Loop Length Offset; turn a knob / the data dial in Voice Edit
   and read the edit buffer (the edit flags).
2. The stage 7 stall: if it ever comes back, `ex5_steps.py` probes show where; never send keys to a unit that takes
   no writes.
3. EX7 / EX5R: no units; covered from their firmware and identity only.
4. Stage 8 of the stage plan (the VL family editors) when main schedules it.

**After stage 7 (done in stage 8):**
1. The unit: the user reports the screen text and power-cycles it; then the restore steps (State of the unit,
   stage 7) and the verify of all 256 internal voices.
2. Find out what stalls the EX5 after the panel STORE of a VL voice (the first one stored this way), carefully, one
   step at a time with read-backs, on Int1 128 only: (a) a VL voice selected by program change, then an AWM voice
   stored over it (the Int1 001 restore does this); (b) a VL voice stored with a long pause (2-3 s) after its bulk
   before STORE. Until it is known, the Voice page's Store and the send-back of VL voices (3 internal: Int1 011
   Trumpet, Int1 021 Shakuhachi, Int2 037 Talk Mod) can stall the unit; if it is the VL store itself, rewriteOnSend
   and slots.store need a guard or a different path for VL voices (AN voices were not stored this way yet either).
3. Then the stage 7 live check again: `plan_swap.json` / `plan_backup.json` (or with the VL voice replaced), every
   slot read back, the other internal voices compared, the backup restored and verified.

**After stage 6 (1 done in stage 7):**
1. Main: a generic hook so the Branch Library can send a voice bulk of a dump back as a panel store (asked: e.g.
   `def.rewriteOnSend(bytes, ctx) -> msgs | null`; the EX5 would return `panelStore` for 53 / 54 00 nn), then the
   complete dump's voices go back too (about 5 s a voice).
2. EX7 / EX5R: no units; the EX7 main program v1.03 / TG v1.01 could be run in the FR30 emulator against the editor's
   messages if main wants that standard (the receivers are not emulated yet: only value formatters are).
3. Hardware checks the user can do: listen to Start / Loop Length Offset; turn a knob / the data dial in Voice Edit
   and read the edit buffer (the edit flags).
4. Stage 8 of the plan (the VL family editors) when main schedules it.

**Earlier plan (stages 1-5 done):**

1. **The unit:** check it answers (`python -I tools/midi_probe.py KS4`); if not, the user looks at its screen /
   power-cycles it. Then restore and verify (State of the unit, stage 4) and read Int1 128 once more.
2. **Performance sweep** in Performance mode (remote key PERFORMANCE 0A 00 21; back with VOICE 0A 00 20 and the
   restore's program change): `python -I tools/yamaha/ex5live.py sweep re/ex5/live/perf_params.json
   re/ex5/live/perf_baseline.syx re/ex5/live/sweep_perf.json`, then `node tools/yamaha/ex5_perf_gen.mjs` (from the
   sweep) and compare with the data-list map; then a live check of the performance editor (edit buffer, live edits,
   Store into a backed-up performance and back) and restore the performance edit buffer (common + 16 parts, in
   Performance mode) from the backup.
3. Drum: which of key bytes 60-61 / 62-63 is Start Offset (TG or a listening test); why a drum store breaks the voice
   memory (bank memory? the receiver 2C9100 for 5b 00 nn with voice type 6); a paced send for large kits needs a
   generic feature (a SysEx sent in timed pieces: ask main) if Web MIDI allows it.
4. VL272 (Open questions), then the Branch Library complete dump, then the EX7 and EX5R.

## Stage plan

1. **Stage 1 (this one):** backup, protocol, the normal voice (AWM) end to end. System / utility: **no MIDI dump
   exists** (receiver checked): documented as a device limit; a remote panel page (Table 16 keys) is possible.
2. **Value texts from the firmware:** the screens of every voice parameter (wave names per bank, LFO waves, filter
   types, EG modes, controller destinations (2673FC), arpeggio types (232A2C), effect types and their parameter
   pages). Needs: FR disassembly of the voice edit pages (the display routines and their tables); Ghidra cannot load
   FR, so `fr_dis.py` plus a small FR emulator (p-code is not available) to run the value formatters, as the DX work
   did with the HD6303. Also the 16-bit H/L effect values (H sets both bytes: clamped per type).
3. **VL engine** (`yamaha-vl.js`, Table 7) and the VL voice (common + VL element), VL user voices 31 00 nn. Done.
4. **AN and FDSP voices** (done in stage 3: AN element view, FDSP voices need nothing more): where the AN element's parameters live (the control destination list names AN VCO1/2,
   VCF, FEG, AEG...; the element byte 0 element type 2 = AN); FDSP parameters (common 115-135, its type list).
5. **Performances** (10 00 00, 3p 00 00, 11 00 nn; packed; MIDI channels page `obj.multi`), **drum voices**
   (common + 129 keys; up to 19584 bytes), **effects** (reverb 0-12, chorus, insertion S / L types).
6. **Branch Library:** complete dump (performances 128 x 2467 bytes, four banks of voices, VL voices: about 12
   minutes at DIN speed), recognise for every message, `libraryItems` for performances / drum voices / VL.
7. **EX7 and EX5R:** the EX7's TG program (no VL: the receiver ignores 57h when RAM 734D78h = 1), its own catalog
   entry if main wants one; the EX5R (no keyboard controls).
8. **VL family editors** (later, separate). Each passes its transport and voice count to `yamaha-vl.js`. Known so far
   (firmware extracted to `re/vl/fw/`, not disassembled):
   - **VL70-m** (`z:/firmwares/Yamaha/VL70-m`, v1.11 "VL70-m TEST MODE Ver1.11 96-JUN-04", 1 MB 27C800 image of a
     16-bit bus: strings read byte-swapped): screens "CURRENT CUSTOM INTERNL", "Dump Custom", Breath settings. Its
     custom voices are VL element data of the Table 7 kind (Yamaha's VL70-m data list: model 57h); the XG-style
     part parameters and its voice map are its own. To confirm from its receiver (the CPU: see MAME's vl70 driver).
   - **PLG100-VL** (MAME `plg100_vl`, xt47810.ic03, 1 MB): the same program family, "VL70-m TEST MODE Ver1.12
     96-JUN-28" (byte-swapped strings): a VL70-m core on the XG plug-in bus; host messages through the XG host
     (model 4Ch plug-in addresses) plus the VL custom voice data.
   - **VL1** (MAME `vl1` v2, vl1v2h.ic26 + vl1v2l.ic67, 2 x 512 KB interleaved H / L): no plain strings in either
     half (interleave first). Its voices have two elements and an older format; Table 7 is the later single-element
     layout, so the VL1 needs its own map.

## Findings to remember

- The main CPU's parameter world: descriptor tables (16 bytes: formatter, init, min, max, offset, flags), parameter
  id = area << 12 | index (1 common, 9 AWM element, 3 performance common, F the screen composites...), get value
  2BAFC6, get descriptor 2B9CB0, format 2BAA36, set 2BBAFA. Strings in `re/ex5/img/ex5_main_v111_strings.txt`.
- Next stages can reuse `ex5_texts.mjs`: descriptor tables by area (2B9CB0, jump table 268130): 0 28E428, 2 28E748
  (wave edit), 3 2915E8 (performance common), 4 291F88, 5 292628, 6 2921A8 / 288434, 7 28D238 (utility / system:
  not the VL element, which has no descriptors), 8 2863A4 (drum key), 9 the element (AWM 28EC18, VL 2863F4, AN
  286EB4, drum voice 287974, chosen by element / voice type at 2B9E5E), A 28E5E8 (performance part), B 290888,
  C 28B2F8, D 2924C8, E 2920A8 / 288484, F 28C238 (screen composites). Screen labels: page items
  {parameter id << 16, label pointer} (`pageLabels` in `ex5_texts.mjs`).

- Parameter changes act in Voice mode only; the unit clamps every value to the current effect type / wave bank range.
- Not as parameter changes (the editor sends the whole voice): the element switches (common byte 14: the unit then
  drops every element) and the voice / element type (ignored).
- After a voice bulk the unit ignores requests for a moment: 0.3 s after the end of the bulk is enough.
- The edit buffer marks a voice selected on the unit with bit 7 of name character 12 and of the category.
- The 4-element voice answer is one byte short of its count (see the device doc).

## Open questions

- **The stage 7 stall** (the EX5 took no writes after the first STORE of a send-back, answered requests only, and later
  acted on the queued keys): not reproduced in stage 8 (35 panel STOREs, among them the same messages on the same
  slots). Candidates left: the closing EXIT arriving at the very end of the store (1.65 s after YES; the store ends
  1.6-1.9 s after it: now 3 s), or state left by earlier tests without a power cycle since stage 5 (the stage 6 bulk
  store left Int1 128 with a 4-element header over 3 elements of data in the TG before the panel STORE put it right).

- **User VL voice store** (answered in stage 5): the unit stores a canonical form (reserve bytes 61 / 69 = 01, some
  breakpoint groups rewritten); deterministic, idempotent, independent of the loaded VL wave or edit buffer (VL257
  loaded first and the same data in 20 00 00 first: same result). The first stage 3 store (6 bytes) had other input
  data. VL272 keeps the canonical "InitVL" (101 bytes from the factory form). Where the form comes from (main CPU or
  VL board) is not traced.

- Byte 82 bit 7 (FEG 2nd Rate above 127): answered in stage 5: those were AN element 2 bytes of AN-layer voices read
  as AWM fields. The other bits outside the firmware ranges: what the TG does with them is still open.

- The edit flags (bit 7 of bytes 11 / 12 of the voice and of every performance block): status bits (device doc
  "Edit flags"); stage 6: nothing reachable over MIDI sets them on the voice edit buffer (remote-key edits, Compare,
  STORE page, SCENE, KNOB MODE, mode changes); a knob, the data dial or a disk load may. Performance 001's stored
  flags disappeared during stage 5 without a store to it (put back by storing the backup file).

- Voice store over MIDI (bulk to 5b 00 nn): stage 6 showed it keeps the slot's old size (a normal voice too); why the
  2-key kit then hung the unit in stage 4 is not traced (the TG side). The editor no longer stores by bulk.
- AN element storage; the FDSP type list; the 16-bit effect parameter encoding per type.
- **Stage 7:** after the panel STORE of a VL voice (Trumpet into Int1 001, rotated send-back) the EX5 answered
  requests but took no write at all (keys, program changes, bulks, parameter changes). A page or dialog after the
  store, or a stuck application task (the VL board?): the screen text decides; see "Next stage starts with".
