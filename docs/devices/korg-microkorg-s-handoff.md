# Korg microKORG S: work handoff

Queue row 25 (intdocs/EDITOR_QUEUE.md). The user (2026-12-01): "Please complete the micro Korg-series next".
Device notes: `docs/devices/korg-microkorg-s.md`. **No microKORG S is connected, and its OS is not available**
(Korg posts manuals and the Sound Editor only): nothing was sent over MIDI.

## State (keep this current)

- **Stage 1 done (2026-12-01): an editor from the S documents and Korg's Sound Editor, not checked on a unit.**
  - Downloaded (korg.com, public): the MIDI implementation rev 1.01, Owner's Manual E1a, Voice Name List, Quick Start
    Guide, Sound Editor 2.00 (Win) -> `re/microkorg-s/` (dl/, editor/). No system update exists.
  - The Sound Editor read without running it: `tools/korg/is_stream.py` (InstallShield stream), 7-Zip (msi, cab),
    headless Ghidra (`re/microkorg-s/ghidra_se`, `se.sh`, `ghscripts/SeRefs.java`, all app functions in `app.c`).
  - `js/devices/defs/korg-microkorg-s.js` over `korg-microkorg.js` (which now exports VOC_INIT, VOC_END, CC_MAP,
    NO_CC; nothing else changed there); registry line; catalog-data.js entry (no firmware archive); families.js
    already matches it (korg-microkorg prefix: VA).
  - Tests `tests/korg-microkorg-s.test.js` (9): identity and messages, the program equal to the microKorg one, every
    program parameter against Tables 1-3 of the S MIDI implementation (byte, bits, parameter ID; both ways), the
    global (Table 5, one owner per bit, reserved bytes free), slots, the simulator, the editor's reads through the
    simulator, Branch Library items and send-back, the translator (microKorg <-> S byte for byte).
  - Checked in the app (headless Chrome 9333, Web MIDI off, demo, `node serve.js 8139`): Program with the A / b / C / d
    slots and names, Global with Speaker, Position on MIDI, Favorites. Chrome and the server closed.
- Left (needs a unit; or the S OS if Korg ever posts it): the receiver behaviour, see "Stage 2".
- No background work left running.

## Stage 2 (hardware, when a microKORG S is connected)

1. Ask main for the port. Back up first: 0E (global), 0F (all programs, 74 KB), 10 (edit buffer); Memory Protect
   (WRITE PROTECT) left Off.
2. Identity reply (version bytes for the doc), Search Device.
3. 1C pp PP for programs in each side (A, b, C, d); compare with the 50.
4. Live edits (40) of a spread of parameters, read back with 10; does the S rewrite the reserved bytes (send a program
   with other values there and read it back)? Does a 41 change the edit buffer (the documented IDs)?
5. Store (40 + 11 pp PP) into a d slot: is the 200 ms gap after the 40 enough; Play (bank select + program change).
6. The global: Speaker, Favorites, Position, the MIDI filter; what the S keeps of a 51 (channel, protect, SysEx,
   velocity curve, the fixed bytes).
7. The complete dump and its send-back (50 whole, then the 40): does a 50 reload the current program; the time it
   takes (awaitOnSend allows 20 s plus the transfer).
8. Restore the backup and verify byte for byte.
