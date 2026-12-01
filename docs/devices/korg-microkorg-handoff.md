# Korg microKorg: work handoff

The user (2026-12-01): "I'd like to add the Korg microKorg, since it is very similar to the MS2000." Queue row 21
(intdocs/EDITOR_QUEUE.md). Device notes: `docs/devices/korg-microkorg.md`. **No microKorg is connected**: the check
is the emulator standard (its OS 1.03 run against the editor's messages); nothing is sent over MIDI, "2- MS2000" is
not touched.

## State (keep this current)

- **Stage 2 done (2026-12-01): full editor, validated in an emulator of its OS, not on hardware.** No unit, no MIDI
  sent, "2- MS2000" not touched. FULL entry sent to main (report).
  - Panel model corrected: the panel is read on PORT5 and PORT4 with PBDR bit 0 set (rows 0-7), the keyboard with it
    clear (rows 0-4 / 8-12, first and second contacts); stage 1 had both on one array, so its rows 3 / 4 worked
    through the keyboard scan and the VOICE knob 1 looked like Cutoff. Every EDIT SELECT position (AMP EG, LFO 1 / 2
    on PORT4 row 4, ARPEG. B, GLOBAL, MIDI on PORT4 row 3), BANK SELECT, every key found.
  - The display read as the characters the OS converts (font index at 6860, digit write at 6876: `text()`).
  - `tools/korg/microkorg_panel.mjs`: `map` (every page x knob in 12 contexts), `texts` (every value of every
    parameter a knob moves, 258 parameters, 19 493 values), `init` (INIT PROGRAM). The editor's texts are now the
    display's (VOICE page as two knobs Syt / Vcd and SGL / LAy, numbers without "+", pan cnt / R.n / L.n, CrV, the
    MIDI FILTER P-E / P-D ..., CONTROL CHANGE off / C.nn, EQ frequencies without units); a test compares all.
  - INIT PROGRAM from the OS (synth and vocoder) in `initProgram()`; the Init action follows the voice mode.
  - Found: the vocoder data runs to 179 (E.F. hold levels 116-179, read by the OS for the DSP), not 141 as Table 1
    says (fixed: `VOC_END`); a program write clamps the unused motion step bytes (`unitWrite`,
    `microkorg_write_rules.mjs`); the dummy program / global bytes are never used (`microkorg_unused.mjs`).
  - Full check plan all OK (`re/microkorg/work/check.json`: 16 453 live edits, 603 global dumps, store, play,
    complete dump, send-back). Tests: 12 microKorg + 23 MS2000 pass.
  - The page opened in headless Chrome (port 9333, Web MIDI off, scratch profile, `node serve.js 8137`), both closed.
- Left: a check on a real microKorg when one is connected (the user has none).
- Changed outside the microKorg files (stage 1): `korg-ms2000.js` identity hooks (member 11h left to the
  microKorg), `korg-ms2000-translate.js` options (MS2000 defaults unchanged), `tools/korg/ms2000_sendback.mjs`
  libraryPage `{def, device}` options. Stage 2 changed no shared code.
- No background work left running.

## Design

- `js/devices/defs/korg-microkorg.js` for the catalog entry `korg-microkorg` (registry line added). It imports from
  `korg-ms2000.js` (pack / unpack, `msg`, lists) and uses the shared translator
  `korg-ms2000-translate.js`, which got options (family, model, split, layerName, bands, vocEnd; MS2000 defaults
  unchanged, its 23 tests pass).
- `korg-ms2000.js`: only its identity hooks changed (member 11h is not an MS2000 any more).
- Program keys follow the MS2000 editor (`c<41 ID>`, `t<n>_<Table 10 offset>`, `v<Table 11 offset>`) so the
  translator reads both; the microKorg-only bytes are `cOct` (37), `cLast` (14), `cStep1-8` (15); byte 16 b4-5 is two
  parameters as on the VOICE page: `c10` Synth/Vocoder, `cLayer` Single/Layer.
- Live edits: the whole program (40) on each change, send key `program`; `unitLoad` applies what the OS rewrites
  when it takes a program, so the editor holds what the edit buffer holds.
- Slots: 8 genre banks x 16 (A side, b side), `progOf(g, i)`, labels "A.11" as the display shows them.
- Head Library: `recognise` only the messages the microKorg takes; `prefer` scores programs (microKorg vs MS2000).
- Branch Library send-back: a whole 4C / 50 as it is (kept byte for byte) and the dump's edit buffer again after it
  (rewriteOnSend); awaitOnSend; skipOnSend also leaves out the MS2000 parameter / mode messages.
- No MIDI channels page: the OS sets every timbre channel to GLB (device doc "MIDI channels").
- Global: `unitGlobal` (what the OS keeps of a 51); Memory Protect, MIDI Ch, System Excl and the program change map
  read only.

## Tools

- `tools/korg/microkorg_machine.mjs`: `MicrokorgMachine` (the MS2000 board with the microKorg panel and keyboard
  matrices, `PANEL` / `PAGES`, `contact`, `press`, `editPage`, A/D, LED display with `text()`, RAM addresses),
  `MicrokorgOs` (messages to their answers), `swap` (the archive image to flash.bin).
- `tools/korg/microkorg_check.mjs [OUT] [--quick] [--only=...] [--part=i/n]`, `merge OUT IN...`: the editor's
  messages against the OS (identity, requests, read, liveEdits, voiceModes, store, play, global, completeDump,
  sendBack through the Branch Library page code: `ms2000_sendback.mjs` libraryPage got `{def, device}` options).
  Results `re/microkorg/work/check.json` (the full plan in 16 parts and one for the rest: about 10 minutes).
- `tools/korg/microkorg_panel.mjs map | texts | merge | init` (`--part=i/n`, `--ctx=`, `--keys=`): the panel sweep
  and the display texts (`panel_map*.json`, `panel_texts.json`), INIT PROGRAM (`init_program.json`).
- `tools/korg/microkorg_write_rules.mjs`: what a program write does (`write_rules.json`).
- `tools/korg/microkorg_unused.mjs`: the dummy program and global bytes against the whole RAM (`unused.json`).
- `tools/korg/microkorg_rules.mjs`: what the OS rewrites on a 40 load (every byte, test values, the three voice
  modes, byte 16, Layer timbre voices, kind swaps): `re/microkorg/work/load_rules.json`.
- `tools/korg/microkorg_global_rules.mjs`: what the OS keeps of a 51, Memory Protect: `re/microkorg/work/global_rules.json`.

## Stage plan

1. **Stage 1 (done):** firmware analysis (board, layout, SysEx, display texts in the image), the definition
   reusing the MS2000 one, registry line, the OS booted in the emulator, the editor's messages run against its
   receiver, what it rewrites modelled, tests, docs.
2. **Stage 2 (done):** the panel and keyboard matrices, every EDIT SELECT page / knob / SHIFT function mapped and
   every value's display text read; the editor's texts replaced; INIT PROGRAM from the OS; the unused bytes and the
   program write traced; the full check plan; the page in the app; the FULL entry.
3. **Later (hardware):** a microKorg connected: back up, the live edits, Store / Play, the global, the complete
   dump and the send-back on the unit (as on the MS2000R), Memory Protect left Off.
