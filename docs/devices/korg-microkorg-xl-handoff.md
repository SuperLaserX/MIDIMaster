# Korg microKORG XL: work handoff

Queue row 26 (intdocs/EDITOR_QUEUE.md). The user (2026-12-01): "Please complete the micro Korg-series next". Device
notes: `docs/devices/korg-microkorg-xl.md`. **No microKORG XL is connected**: nothing was sent over MIDI. The check
standard is the emulator one: the OS 1.04 receiver run against the editor's messages (as the microKorg).

## State (keep this current)

- **Stage 1 done (2026-12-01): OS decoded, every parameter and value text from the OS, the editor, tests.**
  - OS image understood (0x100 header + flash image; boot block at 0, program linked at 0C000000 from flash 0x1000);
    SH-3 with SH-DSP host, a separate DSP for the engine; records, ID map, ranges, effect descriptors, global
    records, INIT program and factory global located (device doc, "Where things are").
  - SH-3 core `tools/korg/sh3.mjs`; `tools/korg/mkxl_fw.mjs` (single OS functions called: formatters, setters,
    `sweep`); `tools/korg/mkxl_gen.mjs` writes `js/devices/defs/korg-microkorg-xl-os.js`.
  - Editor `js/devices/defs/korg-microkorg-xl.js`, registry, catalog, families (VA), MIDI channels page, translator.
- **Stage 2 done (2026-12-01): the whole OS booted in an emulator of the board; the editor's messages through its
  receiver; editor fixed where the OS disagreed.**
  - `tools/korg/mkxl_machine.mjs` (XlBoard / XlOs): reset at A0000000, boot copy, interrupts (INTEVT2 table), TMU,
    the SCIF that carries MIDI (64-byte FIFO), the LCD (HD44780-type on port A; the glass's segments are CGRAM
    pixels, decoded back with the OS font: `lcdText()`), the DSP host port (B6000000, memory kept, DSP not run),
    flash (AMD word mode: program, unlock bypass, sector erase), the user region built from the Sound Editor's
    factory preset file (`re/microkorg-xl/dl/preset/`, or INIT programs), snapshot / restore; the PCM loader and
    the delay loop return at once (wave count 64). `tools/korg/sh3dis.mjs`: SH-3 disassembler.
  - `tools/korg/mkxl_check.mjs`: the check plan (results in `re/microkorg-xl/work/`; `merge` joins `--part` runs).
    Full plan: see the device doc, "Check plan". The test runs the quick plan (a quarter of the live edits).
  - Found and fixed: OSC1 Control 1 / 2 per wave / OSC MOD class (ranges, x4 for VPM, texts swept per class;
    wave / OSC MOD changes send the whole program: the OS recalls per-class memories on a 41); effect sync
    switches move the CTRL assigns; a global dump keeps the unit's Memory Protect, channel, Routing (now read-only)
    and SysEx filter (`unitGlobal`); no answer to a 41; identity version bytes 04 01 01 00; 12 / 4E / 7F found
    (constant mode data, no-op mode change, an unused flag); the LFO start phase (LFO +68 / +72 bits 0-4, read by
    the OS with Key Sync: new parameters); the unison byte's high bits (whole byte tested: keep 0); the sound engine
    queue limit (733h entries: effect reload with defaults).
  - `tools/korg/mkxl_unused.mjs`: each byte's free bits flipped in eight programs (SINGLE, LAYER, SPLIT, MULTI,
    vocoder, PCM, arpeggio, key sync), loaded and played: DSP messages and display compared (no effect but timbre
    byte +4 bits 4-7); `--global`: the free global bits and the input select in a global dump (no effect).
  - The board's power input (port H bit 3) matters: with it low the OS goes to "battery empty" after a 500-tick
    debounce and answers 24 to global dumps (found when the full global check failed after 138 dumps).
  - The page opened in headless Chrome (9333, Web MIDI off, demo, `node serve.js 8141`): Program (OSC1 controls
    follow the wave, PCM wave select, LFO start phase, effects with the sync assigns), Global (the four kept settings
    read-only); both closed.
- **XL+ done (2026-12-01): `korg-microkorg-xl-plus` over this editor** (device doc
  `docs/devices/korg-microkorg-xl-plus.md`; no unit, no XL+ OS, nothing sent over MIDI).
  - `korg-microkorg-xl.js` now builds its definition with `xlDevice(cfg)` (messages for any model ID: `xlMessages`;
    reading, Branch Library, simulator, translator, objects); the XL is `xlDevice` with ID 7E, the XL+
    (`korg-microkorg-xl-plus.js`) with 00 01 19, family 19 01, the XL+ PCM/DWGS names, genres, Audio In Thru and Auto
    Power Off (byte 99 bit 0). Registry, catalog, families (VA through the korg-microkorg pattern).
  - From the XL+ Sound Editor (Ghidra project `re/microkorg-xl/ghidra_se_plus`, `re/microkorg-xl/se_plus.sh`): the
    identity check (family 99h), the same tables and lists as the XL Sound Editor but genres, PCM names, Auto Power Off,
    XL library data imported byte for byte, its default global (Auto Power Off 1). The preset file names = the Owner's
    Manual Program List; 60 factory programs are XL programs byte for byte.
  - Translator: XL <-> XL+ byte for byte, the PCM/DWGS wave select moved to the same name (`convertPcm`).
  - The XL editor gained: byte 15 bits 0-3 as Category (both Sound Editors; the OS takes it from a 41, checked in the
    emulator), clamped reads as the OS getters read out-of-range bytes (a test sweeps every value 0-255 of every field
    against the OS getters), the Sound Editor names in the docs (its *SynthPcm is the XL list; Audio In Thru).
- Not done: a hardware check when a unit (XL or XL+) is connected; the XL+ OS (not published).
- No background work left running.

## Left

- **XL+**: done (above); left: a hardware check on an XL+ and its OS (a forum thread names system files 1.00 / 1.01 an
  owner got from support; not published): with the OS image the emulator could run the XL+ receiver as it runs the XL one.
- Hardware: identity, 41 live edits (no answer), the OSC1 class memories, Store, the global keep rules, the complete
  dump and its send-back, when a microKORG XL is connected.

## Tools

- `tools/korg/sh3.mjs`: SH-3 core. `tools/korg/sh3dis.mjs FILE BASE FROM TO`: disassembly.
- `tools/korg/mkxl_fw.mjs`: `records` / `fx` / `fmt P V` / `sweep OUT.json` (single OS functions).
- `tools/korg/mkxl_gen.mjs [texts.json]`: writes `korg-microkorg-xl-os.js` (re-run after changing the sweep).
- `tools/korg/mkxl_machine.mjs`: the board (`node tools/korg/mkxl_machine.mjs N` runs N instructions from reset).
- `tools/korg/mkxl_check.mjs [OUT] [--quick] [--only=...] [--part=i/n]`, `merge OUT IN...`: the check plan.
- `tools/korg/mkxl_unused.mjs [OUT] [--base=n,...]`: the free-bit comparison.
- `re/microkorg-xl/xl.sh OUT dec:ADDR dis:A-B refs:ADDR lit:VALUE str:TEXT`: headless Ghidra queries.
- `re/microkorg-xl/se_plus.sh OUT dec:ADDR refs:ADDR str:TEXT bytes:HEX disp:VALUE`: the XL+ Sound Editor in headless
  Ghidra (project `re/microkorg-xl/ghidra_se_plus`, script `ghscripts/SeRefs.java`).
- Files: `re/microkorg-xl/fw/` (zip contents, `mkxl_0104.bin` flash image, `mkxl_ram.bin` program,
  `mkxl_strings.txt` (flash offsets), `param_records.txt`), `re/microkorg-xl/work/` (texts.json, check results),
  `re/microkorg-xl/dl/` (downloads, `preset/` factory preset files), `re/microkorg-xl/se/` (the Sound Editor
  unpacked).
