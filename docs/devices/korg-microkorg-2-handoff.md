# Korg microKORG 2: work handoff

Queue row 27 (intdocs/EDITOR_QUEUE.md). The user (2026-12-01): "Please complete the micro Korg-series next". Device
notes: `docs/devices/korg-microkorg-2.md`. **No microKORG 2 is connected**: nothing was sent over MIDI.

## State (keep this current)

- **Stage 1 done (2026-12-01): update file analysed, documents and Korg's Sound Librarian read, editor built.**
  - The system update (2.0.2, and 1.02 for comparison) is **encrypted** from its first byte (device doc, "The system
    update"). Stopped there as the task says: no key, no brute force. The OS is not readable, so there is no emulator
    stage unless Korg's key or a plain image turns up (and it would be an ARM Linux system). **Main asks the user.**
  - Sources: MIDI implementation rev 1.0 (OS 1.x), Owner's Manual (PDF and HTML, figures rendered), Update 2.0 guide,
    Voice Name List; Korg's Sound Librarian 1.1.0 (OS 2.0) and 1.0.2 (OS 1.x) read in headless Ghidra; the 256
    factory programs from the Librarian.
  - Found: OS 2.x programs are 1412 bytes (OS 1.x 1324), the effect types renumbered in OS 2.0 (User types), a 96-byte
    global over 0E / 51 with the favorites at 64-71, the MOD parameters stored by panel knob, synced DELAY time and
    TREMOLO speed at +32, Vocoder Resonance +24 / E.F.Sens +26, Patch Connect 1 = On, LFO Key Trigger 1 / 2.
  - Editor `js/devices/defs/korg-microkorg-2.js` (programs, favorites, identity, requests, whole-program live edits,
    Store 4C, Branch Library hooks, simulator, translator, MIDI channels page, def.link), registry, catalog,
    researched.js regenerated, STATUS.md regenerated; tests `tests/korg-microkorg-2.test.js` (10 tests: messages,
    layout, the lists against the MIDI implementation text, all factory programs in range and sent back unchanged,
    OS 1.x / 2.x types, simulator round trips, complete dump, translator, link).
  - Page checked in headless Chrome (demo): see the queue row.
- No background work left running.

## Left

- **The OS 2.0 data**: the 88 bytes after 1323 and the OS 2.0 parameters (OSC 1 USER and its unit / parameters, User
  effects, OSC 3 low modes, patch source Osc3 and the new destinations, split point, bend down range, vocoder scales).
  Only a unit (or a published 2.0 MIDI implementation, or program files saved by an OS 2.x unit) can place them:
  with a unit, change each on the panel and compare the 40 dumps (back up first, restore after).
- **The global**: only the favorites are known. With a unit: change each GLOBAL / CONTROL / MIC / MIDI / MIDI FILTER /
  LOOP SETTING value on the panel and compare 51 dumps (Write favorites restores nothing else; save the 51 first).
- **How OS 2.x tells OS 1.x data from its own** (the editor's rule: first word 2+ or a non-zero tail = OS 2.x): a
  40 from an OS 2.x unit shows it at once (first word, tail).
- Hardware check: identity version bytes, 10 / 1C / 0E answers, a 40 per edit (pace on DIN: 1622 bytes, 0.52 s),
  4C Store and its answer time, bank select + program change, 51 with the favorites, a complete dump and send-back,
  OS 1.x unit sizes if one is around.
- The user tuning messages (14 / 15 / 44 / 45) in the Librarian's code: whether the unit answers them (nothing in the
  documents).

## Tools

- `re/microkorg2/lib.sh OUT cmd...` (Librarian 1.1.0) and `re/microkorg2/lib102.sh` (1.0.2): headless Ghidra queries
  with `re/microkorg2/ghscripts/SeRefs.java` (`str:` `bytes:` `refs:` `dec:` `decrange:A-B` `dis:A-B` `disp:HEX`
  `dispr:LO-HI-A0-A1` `symref:NAME`). Notable addresses (1.1.0): program list columns FUN_1401f0d30, .mk2prog reader
  FUN_1401f1920, file program size check FUN_1401ff2c0, 40 / 4C builders FUN_14021ab60 / FUN_14021a1d0, Korg SysEx
  dispatcher FUN_140215f70, 51 parser FUN_140215700, favorites read / write FUN_140217c80 / FUN_14021d430, the
  Librarian's own 1412-byte init record at 140487E90 (OS 1.x effect numbers with a non-zero tail: not used).
- Files: `re/microkorg2/fw/` (update zips unpacked), `re/microkorg2/dl/` (documents, `html/`, `pages/`),
  `re/microkorg2/lib/` and `lib102/` (Librarian installers, unpacked programs, `res/z2` factory programs),
  `re/microkorg2/work/` (`words.txt`: every word of the 256 factory programs, `gh/` Ghidra outputs).
