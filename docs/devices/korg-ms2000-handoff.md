# Korg MS2000 / MS2000R / MS2000B / MS2000BR: work handoff

The user (2026-12-01): "When the effects processors are complete, please begin work on the Korg MS2000. Mine is
connected on MIDI Port "2- MS2000"". Queue row 18 (intdocs/EDITOR_QUEUE.md). Device notes:
`docs/devices/korg-ms2000.md`. Live writes allowed without asking (back up first, restore and verify).

## State of the unit (keep this current)

- An **MS2000R** (identity member 08h), OS 1.05, global channel 1, port "2- MS2000" in and out. Program Play mode,
  program A01 "Stab Saw" current. Memory Protect Off (global byte 5 bit 0), SystemEx ENA, Clock External.
- Backed up before any write: `re/ms2000/backup/2026-12-01/` (`INDEX.md`, `index.json`, `backup.log`): mode,
  current program, global, all programs, all data. **Restore:** program by program (40 + 11 00 pp, one at a time,
  waiting for 21) and the global (51): the Branch Library does exactly this with the backup as an entry
  (current-program.syx + all.syx; `node tools/korg/ms2000_sendback.mjs live` step restore, about 5.5 minutes);
  `ms2000live.py put all.syx` does NOT work through this interface (the 37 KB 50 / 4C sent whole come back 24,
  nothing written). Then read back and compare.
- **Stage 1 (2026-12-01):** edit buffer, modes, program changes, H16 (store test, then the backup H16 back).
- **Stage 2 (2026-12-01):** written: the edit buffer (live edits, the refused-edit check), modes, program changes,
  the global three times (51: unchanged, A.SwMode changed, the backup global back), H16 (the backup H16 by its
  Branch Library item), arpeggiator settings and H09 vocoder Priority / EG Resets in the edit buffer; refused (24, nothing written): the backup all data
  (50) and programs (4C) sent whole. **End state:** Program Play, A01 in the edit buffer, all data (128 programs +
  global) and the current program identical to the backup byte for byte (`re/ms2000/live/stage2/live2.json`,
  `live2_arp.json`). Nothing holds "2- MS2000"; no background work.
- **Stage 3 (2026-12-01):** written through the Branch Library page code: the unit's complete dump, a dump with
  A03-A06 and H09-H12 rotated and A10 in the edit buffer, then the backup (128 program writes and the global each).
  **End state:** Program Play, A01 in the edit buffer; the current program, all data, the global, all programs and
  the mode answers identical to the backup files byte for byte (`re/ms2000/live/stage3/sendback.json`). Memory
  Protect Off. Nothing holds "2- MS2000"; no background work.

## Design

- One definition `js/devices/defs/korg-ms2000.js` for the catalog entry `korg-ms2000` (all four models: one OS,
  the same SysEx; the identity member says MS2000 01h or MS2000R 08h; the B / BR are the black editions).
- `PROGRAM`: every program parameter carries its dump place (offset, shift / bits, bias 64 or signed) and its 41
  parameter ID (Tables 8, 10, 11), the value being the shown one, so a live edit sends `readParam` as is. Keys:
  `c<id>` common, `t1_<n>` / `t2_<n>` timbre (n = Table 10 offset, hex), `v<n>` vocoder (Table 11 offset, hex).
- The voice mode decides the layout: timbre 1 (Single / Split / Dual), timbre 2 (Split / Dual), the vocoder at the
  timbre 1 bytes (Vocoder): `dynamic` hides what the mode does not use; sections Common, Timbre 1, Timbre 1 SEQ,
  Timbre 2, Timbre 2 SEQ, Vocoder.
- Live edits: 41 needs LCD Edit mode, so `needEdit` sends 4E 01 00 before the first edit (the definition remembers
  the mode; `receive` notes 42 / 4E from the unit). Send = 40 (any mode). Store = 40 + 11 00 pp. Play = 4E 00 +
  program change (the unit program change map is identity). Names: one 4C dump (12 s).
- Translator `korg-ms2000-translate.js` (family `korg-ms2000`): whole program in `extra` (exact between MS2000s);
  timbre 1 to the shared model and back (waves, levels, filter, EGs, LFOs, virtual patches as model depths,
  effects); Split / Dual: timbre 2 in `layers[0]` with `keyMode` / `splitPoint`; Vocoder: carrier, voice, amp,
  LFOs, and `vocoder` (formant shift, cutoff, resonance, E.F.Sense, levels, EG 1, the 16 bands).
- Global object (stage 2): 200 bytes, every byte / bit a GLOBAL page shows (texts from the OS), Send writes it
  whole (51; the OS writes its flash sector at once, so not on each change). Sections Global, Ctrl Change, User
  Scale, Program Change Map.
- MIDI channels page (`multi`): Timbre 1, Timbre 2, Vocoder (MIDI Ch, Assign, Level, Transpose), on by Voice Mode.
- Step views: each timbre's motion sequencer as one step grid (three lanes, Knob and Motion in the lane header,
  ranges by knob, Last Step); the vocoder's 16 bands as a level / pan band grid.
- Live edits refused after a panel exit (24): `receive` sends the changes of the last 2 s again after 4E 01 (the
  api comes from the program fetch).
- Branch Library send-back (stage 3; device doc "Branch Library send-back"): `rewriteOnSend` turns a whole 4C / 50
  into the program items' messages (40 + 11 00 pp each), the global (51) and the dump's edit buffer again at the end
  (a whole 50 reloads the current program into the edit buffer; per-program writes leave the last one there);
  `awaitOnSend` waits for 21 / 22 after each 11 and 23 / 24 after each 40 / 51 / 4C / 50; `skipOnSend` leaves out
  answers, requests and incomplete dumps. Library items: no item for the whole 50, the edit buffer item last.

## Tools

- `tools/korg/ms2000live.py`: identity, req, raw, backup, names, put, param, write, compare, plan.
- `tools/korg/ms2000_h8s.mjs`, `ms2000_machine.mjs`: the OS 1.05 in an emulator (boots, answers SysEx, draws its
  pages; flash, panel, model pin). `ms2000_texts.mjs` (every program value through the OS receiver: texts, stored
  values, limits; `run OUT PART/PARTS` in 6 processes about 10 minutes, `merge`), `ms2000_global.mjs` (GLOBAL pages
  for every value). Results in `re/ms2000/work/` (texts.json, global_texts.json), pinned by the tests.
- `tools/korg/midi_bridge.py` + `ms2000_live2.mjs`: the definition's own code against the unit (stage 2 checks).
- `tools/korg/ms2000_sendback.mjs` (stage 3): the Branch Library page's own send code (librarianView on the fake
  DOM of tests/helpers/fakedom.js, a DeviceClient with the app's MIDI defaults) against the OS 1.05 (`emu OUT.json`,
  about a minute) or the unit over midi_bridge.py (`live BACKUP_DIR OUT.json`: the unit's complete dump sent back, a
  rotated dump, the backup; about 20 minutes). Its `libraryPage` / `EmuTransport` are used by the tests.
- `tools/korg/ms2000_plan.mjs`: `make BACKUP_DIR OUT.json` builds the parameter sweep from the definition (each
  value sent as a 41 onto a unit program in the edit buffer, with the edit buffer the definition expects);
  `check RESULT.json` lists differences. `ms2000live.py plan PLAN.json RESULT.json` runs it (about 0.5-1 s a step).

## Done in stage 1 (2026-12-01)

- Identity (`tools/midi_probe.py "2- MS2000"`), backup (above), the MIDI implementation (`re/ms2000/docs/`),
  firmware extracted (`re/ms2000/fw/`: OS 1.05, flash dump with the preload factory data, LCD character ROM),
  OS strings (`re/ms2000/fw/os105_strings.txt`).
- Definition: the program object (common, two timbres, their motion sequences, the vocoder; 358 parameters with
  dump place and 41 ID), read (10), live edits (41 in LCD Edit), Send (40), Store (40 + 11), Play (4E 00 + program
  change), the 128 programs as slots A01-H16 with names from one 4C dump, Rename, Init (factory INIT Program),
  Branch Library items (4C / 50 split, write requests per program), fullDump (current program + all data), requests,
  templates, identity (member 01 / 08), simulator (models the unit behaviour found: LCD Edit rule, 26 refusals,
  Unison Detune rule, the hidden Voice Mode copies), first translator.
- Live checks: device doc "Live checks" (sweep 851 + 18 steps all equal, Send, Store, Play, end state identical).
- Tests `tests/korg-ms2000.test.js` (11): packing / messages, layout coverage (no overlapping bits), INIT ranges,
  voice-mode layout and step ranges, simulator, Voice Mode swap (editor and simulator), library items, translator,
  the backup within ranges, the live sweep results.

## Done in stage 2 (2026-12-01)

- The OS 1.05 runs in an emulator (H8S core on the H8/300H one, board model): it boots, takes the editor's messages
  and draws its screens. Every program value's text and storage from the OS (32 000 changes), the GLOBAL pages for
  every value; the definition uses the OS texts and labels (tests compare 16 000+ program and 3 000+ global values).
- Found in the OS: CPU H8S/2357 family; memory map; flash blocks (A0000 user memory, B0000 preload: stage 1 had them
  swapped); model pin PORTA bit 5; bytes 12-13 never shown or used (traced); 41 values not range-checked (stored
  as sent; patch source / destination 8-15 crash the OS); Unison Detune rule (per timbre Assign); Motion on a Step
  Length lane is Step; no arpeggiator notes on MIDI OUT; a 51 rewrites the user flash sector.
- Definition: vocoder Priority and EG 1 / EG 2 Reset (IDs 164, 166, 167: "none" in Table 11, found in the OS,
  checked live), firmware texts and labels, bytes 12-13 no longer parameters, Motion rule, global object, MIDI channels
  page, motion step grids, vocoder band grid, refused-edit resend, fullDump steps with expect, translator for
  timbre 2 and the vocoder. Tests 18 (emulator / data dependent ones skip without re/ms2000).
- Checked in the app (headless Chrome, demo): Program (all tabs), the motion grid, the vocoder bands, Global, MIDI
  channels.
- Live (the editor's code over a bridge): refused edit resent, global object Send x3, a library program item sent
  back, the complete dump and its items, arpeggiator settings; unit restored (above).

Open after stage 2 (both closed in stage 3, below): the 37 KB 50 / 4C sent whole are refused (24) through this
unit's interface; the library sent items back to back with no wait for the unit's 21.

## Done in stage 3 (2026-12-01)

- Main added `def.awaitOnSend` to the Branch Library send (generic/views/librarian.js). The definition: a whole 4C /
  50 goes as program writes (40 + 11 00 pp each), the global (51) and the dump's edit buffer again at the end
  (`rewriteOnSend`; a whole 50 / 4C reloads the current program into the edit buffer, found running the OS in both
  modes); each 11 waits for 21 / 22, each 40 / 51 / 4C / 50 for 23 / 24, each 4E / 41 for 23 / 24 / 26
  (`awaitOnSend`); answers, requests and incomplete dumps left out (`skipOnSend`); a dump taken on another global
  channel goes on the unit's; a 41 after 4E 01 00. Library items: no item for the whole 50 (no program written
  twice in a selection), the edit buffer item last. Simulator: Memory Protect (11 22, 4C / 51 / 50 24), the whole
  50 taken, the current program reloaded after a 4C / 50.
- Found running the OS 1.05: the 21 of a write and the 23 of a 51 come after the flash work (erase and rewrite of
  the 64 KB user sector), so the next message is safe once the answer has come.
- `tools/korg/ms2000_sendback.mjs`: the page's own send code (librarianView on the fake DOM, a DeviceClient) against
  the OS 1.05 (`emu`: a rotated complete dump through the page leaves the user flash sector byte for byte as the same
  dump sent whole; `re/ms2000/work/sendback_emu.json`) or the unit (`live`: device doc "Live checks", stage 3).
- On the MS2000R: the unit's complete dump, a rotated dump and the backup sent back through the page code, each
  130 x 40, 128 x 11, 1 x 51 with 131 x 23 and 128 x 21 back, 313-322 s, read back equal; unit restored byte for byte.
- Translator: a JP-8080 patch into a program and back (the oscillator, sync, octave, filter, envelope depth and
  mono bytes come back), every value within its range.
- Tests (23): the hooks, the page against the simulator (complete dump, a selection, Memory Protect refusals), the
  page against the OS 1.05 (items written and read back), the recorded emulator and live send-backs, the JP-8080
  round trip.

Left (conveniences): the arpeggiator sound by ear only (no MIDI out of its notes; its settings are checked by the
sweep and the screens).

## Stage plan

1. **Stage 1 (done):** backup, docs, program object: read / live edits / Send / Store / Play / names, checked on
   the unit; tests; registry line; translator (first version).
2. **Firmware texts and rules (done in stage 2):** a board model for the OS 1.05 image on `tools/novation/h8/cpu.mjs` (memory map,
   LCD HD44780 with `re/ms2000/fw/full/hd44780_a00.bin`, MIDI UART, panel), or Ghidra (no instance running on
   2026-12-01); run the display routines for every parameter value: the exact screen texts (DWGS wave names built
   from the stems at 2F11F, channel numbers, "Sin (Cross)"), program bytes 12-13 (read by the OS or not; byte 13
   looks like a category of Korg's editor software), the receiver rules (which 41 changes it ignores or limits:
   Unison Detune is ignored unless Assign is Unison, found live), the 1.05 vs flash OS difference.
3. **Timbres and voice modes (done in stage 2: MIDI channels page; timbre 2 swept live in stage 1):** Split / Dual on the unit (Timbre Voice, Split Point, both timbres live), a MIDI
   channels page (`obj.multi`: each timbre has its own MIDI channel, GLB or 1-16), the arpeggio Target.
4. **Vocoder (done in stage 2: band view; OS texts):** the vocoder section live (sweep on H09 is in stage 1), channel level / pan as a band view
   (groupInfo draw), Audio In 2.
5. **Arpeggiator and motion sequencer (done in stage 2: step grids, Step Length rule, arpeggiator settings live):** the step grid (`groupInfo.pattern`, core/ui/stepgrid.js) for the three
   lanes of each timbre, step ranges by knob (NOTE 9, done), DWGS step rule (NOTE 8).
6. **Global (done in stage 2):** the 200-byte object (51 dump only: no parameter IDs for global), knob CC map (T-11), program change
   map, user scale; Memory Protect stays as the user keeps it (Off).
7. **Branch Library and complete dump (done; the whole 50 / 4C send-back in stage 3):** 4C / 50 split (done in stage 1: libraryItems), send back, fullDump
   checked on the unit (all data 50 takes 12 s).
8. **Translator (done in stage 2: layers / keyMode, vocoder; the JP-8080 round trip in stage 3):** both timbres (Split / Dual as a performance-like `keyMode`?), the vocoder, a round-trip test
   with another VA (JP-8080 / SuperNova).
9. **Models (stage 2: the OS tells them by PORTA bit 5, the emulator runs both: identity 01h / 08h, the same receiver):** MS2000 keyboard (member 01h) vs MS2000R (08h) differences in the OS (keyboard / rack checks, note
   range 5-120 vs 21-108); B / BR identical firmware.
