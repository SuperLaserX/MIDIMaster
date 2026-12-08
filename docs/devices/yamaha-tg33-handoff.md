# Yamaha TG33: work handoff

The user (2026-12-07, intdocs/WEEK_1207.md): "Next Gear: TG33 (Connected on MIDI Port "MIDI (Octa-Capture)")".
Live work without asking (back up first, restore and verify). Memory Protect stays Off.

## State of the unit (keep this current)

- Port: in "MIDI (OCTA-CAPTURE) 1", out "MIDI (OCTA-CAPTURE) 2" (python-rtmidi names; the bridge and the probe
  match "MIDI (OCTA-CAPTURE)"). Answers on device number 1 (requests F0 43 20 ..., replies F0 43 00 ...).
- No answer to the Universal Identity Request.
- **Backed up 2026-12-07, before any write:** `re/tg33/backup/tg33_{VE,VC,MU,SY}_2026-12-07.syx` (edit buffer voice
  "SE*Neuro", the 64 internal voices = the factory set "SP*Pro33"..., the multis, the system settings).
- Written so far (each restored and read back equal to the backup): parameter changes (effect balance, element A
  pan; AM depth, IL, FM delay, EG type ORGAN, FM wave), and the backup voice sent back to the edit buffer (VE bulk).
- Stage 3 (2026-12-07): a fresh read equal to the backup (`re/tg33/live/stage3_backup.json`); test banks written
  (VC with voice 64 named MMTEST64, MU with multi 16 named MMTEST16: `re/tg33/live/bank_test_*.syx`) and read back
  equal; the backup VC, MU and VE sent back and read back equal (`stage3_restore.json`); 14 vector step parameter
  changes read back equal to the editor's copy (`stage3_vector.json`), then the VE backup restored and verified.
  End state: edit buffer, 64 voices, 16 multis and system equal to the 2026-12-07 backup; nothing holds the port.
- Later 2026-12-07: Program Change switched on, program changes 5, 64, 127, 63 sent (I16, nothing, nothing, I88),
  then Program Change off and the VE backup sent back: system and edit buffer equal to the backup
  (`re/tg33/live/pc_check.json`, `pc_restore.json`).

## Stages

- **Stage 1 (2026-12-07): done.** Memory map, SysEx receiver (B8C54), bulk formats and the 2-byte tables, the
  parameter change format and its areas, live reads and edits, backup. H8/500 tools (h8500_dis.py, h8500.mjs),
  the board (tg33_machine.mjs).
- **Stage 2 (2026-12-07): done but for the vector UI.** `js/devices/defs/yamaha-tg33.js` (voice, multi, system),
  `yamaha-tg33-bulk.js`, generated `yamaha-tg33-fw.js` (tools/yamaha/tg33_gen.mjs from the page sweeps,
  tg33_defaults.mjs); every parameter change checked against the OS's parser (tests/yamaha-tg33.test.js) and the
  side effects on the unit (tools/yamaha/tg33_live_check.mjs: the editor's copy equals the unit's voice).
  Device notes: `docs/devices/yamaha-tg33.md`.
- **Stage 3 (2026-12-07): done.** The Vector page with all six ideas (the user: "implement all 6, and see which one
  is best"; see the device doc), its data module and tests (meters against the emulated pages); translators for voice
  and multi with tests; the multi's MIDI channels page (parts per section p0-p15); registered; the bank writes,
  the complete dump requests and the vector messages checked on the unit; levels.js FULL.
- **Follow-up (2026-12-07, the user):** the multi parts' voice as a list with names; what Assign does (explained on
  the Multi page; the missing part Group, G2 output and G2 send added from the pages drawn with 24/8 and 16/16); a
  voice list on the Vector page. Voice slots (internal from one bank read, presets named), a demo simulator, the
  editor page's `namesFrom` hook (generic/views/editor.js). Tests: tests/yamaha-tg33-voices.test.js.
- **Open:** which Vector view works best is the user's call after trying them; the play cursor assumes straight
  moves between steps (the TG33's vector playback is in the internal ROM); the multi edit buffer (ME) answers in
  Multi mode only (emulated OS; on the unit: no answer in voice mode, answered in Multi mode).
- **Follow-up 2 (2026-12-07, the user):** Program Change switched on and left on; the complete dump lost sections
  (fixed: gap, retry, accept, late replies kept with their step, the ME step; checked live with the app's code);
  Edit selects voices by program change in voice mode. Tests: tests/yamaha-tg33-dump.test.js, tests/fulldump.test.js.

## Protocol found so far (live, 2026-12-07)

Requests `F0 43 2n 7E <10 ASCII bytes> F7`, n = device number - 1. Every reply is one message:
`F0 43 0n 7E <count hi> <count lo> <10 ASCII bytes> <data> <checksum> F7`.

| Request        | Reply                                  | Bytes  | Count field |
|----------------|----------------------------------------|--------|-------------|
| `LM  0012VE`   | the voice edit buffer                  | 605    | 04 55 (597) |
| `LM  0012VC`   | the 64 internal voices, one message    | 37 631 | 12 36       |
| `LM  0012MU`   | the multis                             | 3 346  | 1A 0A       |
| `LM  0012SY`   | the system settings                    | 27     | 00 13       |

- The unit needs time between requests: answers were missed with 0.2 s between them; with 1 s all came. The voice
  bank takes 14.8 s to arrive (`tools/yamaha/tg33_live.py req:VC:25` waits for it). Measured later (2026-12-07): it
  drops a request while it sends and one the moment its multis end; 50 ms after the last reply is enough (yamaha-tg33.md
  "Complete dump").
- VC's count field does not match the message length: the bank is 16 blocks of 4 voices inside one F0..F7, blocks
  2-16 without the header (yamaha-tg33-bulk.js `bankMessage`).
- No answer: `VM MC MM MV SC SE SS AL ME`, and the `PK  2203` header with `VE`.
- Voice data (VE): the name is 8 ASCII bytes at message offset 0x1C ("SE*Neuro"); a long run of 4-byte entries
  `00 1F 1F 00` follows the element data (per-key or table data: to find).

## Firmware

`z:\firmwares\Yamaha - TG-33_OS.zip` (the `(1)` copy has the same bytes), extracted into `re/tg33/fw/`:
two 27C010 EPROMs, not interleaved. `XI117 ic2` holds code and every screen string (`re/tg33/ic2_strings.txt`:
TG33 V1.05 14/Sep/90, voice / element / multi / utility pages, effect names, the test menu). `XI118 ic3` holds the
preset voices and more code; the bulk headers `PK  2203` and `LM  0012` are at ic3 0x180D8. "TG33SY" and "SY22VM"
sit in a table at ic2 0x569E. The CPU is not identified yet (the reset area of ic2 starts 13 08 78 80 13 08 96 81).

## Next

Hardware-free follow-ups only: the user's choice among the Vector views.
