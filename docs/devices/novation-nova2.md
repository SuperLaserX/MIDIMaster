# Novation Nova II Keyboard: MIDI implementation from its Keyboard OS 2 image

The Nova II Keyboard editor (`js/devices/defs/novation-nova2.js`) is the SuperNova II definition
(`novation-supernova2.js`) with model byte 23 and the Nova II's banks, parts and lists. It is made
from Novation's `nova-ii-keyboard-os2.zip` → `nv2kos2/n2kos2.mid`, decoded with
`tools/novation/os_mid.py` (`re/novfw/novaii_kbd_os2.bin`, 442176 bytes, "NOVATION S2 NOVA 4OCT
KBD", not in git). **No Nova II was available: nothing here is checked on a unit.** The editor's
messages were checked against the Nova II's own Keyboard OS 2 run in an emulator instead ("Emulator check"
below): **validated in an emulator of its OS, not on hardware.** Novation published no Nova II rack or
desktop OS; only the keyboard is covered.

## Same formats as the SuperNova II OS 2

- Receiver 1F1EE: model bytes 20-25; its length table (5C452) is the SuperNova II OS 2.0's for
  types 00-22 (1D: 0), so programs are 286 + 88 bytes (00 + 1E), performances 372 + 16 + 464 (05,
  1B, 20), global 272 + 288 (0F, 15), patterns 194.
- The controller map (5C498) is the SuperNova II Rack OS 2.0 table (6525C) word for word.
- The CC, NRPN and packed-NRPN setters (C7C6, CF34, D302, 15B6A) are the SuperNova II Keyboard OS
  2.0's handler for handler; of NRPN 120 (11E7C) and 122 (129EE), the Nova II lacks NRPN 122 MSB
  49-57 (the digital I/O option card: sample rate, sync, optical/electrical in and out), NRPN 122 MSB
  86-87 and NRPN 120 MSB 22-23, 46-47, 54-55, 62-63 and 125 (Keyboard performance and Sysex settings
  the SuperNova II Keyboard has more of). `re/novwork/n2_diff.txt` lists them.

The editor therefore takes the SuperNova II's pages, with the Keyboard settings always shown and no
Rack/Keyboard choice, and leaves out the Digital I/O option group.

## What the Nova II menus change (records 61E0A-69876, `re/novfw/novaii_vs_sn2kbd.txt`)

| Menu | Nova II | SuperNova II |
|---|---|---|
| Program banks / drum maps | A-D (5-8), a-d (18-21) | A-H, a-h |
| Performance banks | A-B | A-D |
| User pattern banks, Pattern bank | U, V | U, V, W |
| Performance parts (1 prog to, Part outputs, Voc input, Voc insert) | 6 (outputs 1 & 2 to 5 & 6) | 8 |
| Unison mode | 2-6 voice (83-87) | 2-8 voice |
| Keyboard octave | -3..+4 | -3..+3 |

The editor trims those option lists and bank lists; parts 7-8 of a performance are shown read-only
(the message keeps 8 slots). The Nova II has **6 External Parts**: its NRPN 120 table (11E7C) has the handlers MSB 16 + 8 x field
+ part for parts 1-6 only, in all 12 field groups (the SuperNova II Keyboard has 8); External Parts
7-8 are shown read-only. Their menus are the SuperNova II Keyboard ones (Ext part MIDI ch, bank,
program, notes, velocities, the MIDI stream: docs/devices/novation-supernova2.md, "External Parts").

## What its OS does with the editor's messages (emulated Keyboard OS 2, 2026-11-30)

- **Selected envelope** (program byte 21 bits 4-5): Env 2 or Env 3. A program with Env 1 (2) comes back
  with Env 2, as on the Nova (whose fix-up 1689A does it for model bytes 21 and 23); the editor offers
  the two.
- **Current part** (performance byte 18): parts 1-6; 7 and 8 come back as part 1.
- **Pattern number** (message 0A): taken only when it moves between mono (000-063) and poly (064-127);
  otherwise the edit buffer keeps its number (the global User pattern edit number) and takes the steps.
- **Highest note** (header byte of a mono pattern): made again after every 0A (1CD1E) from the first 16
  steps that sound, without the 12 limit (the step count read from the first Mono preset record, as on the
  Nova, `novation-nova.md`, "Arpeggio patterns"); memory keeps the byte the editor sends.
- **Memory protect** and the other global NRPNs (packed NRPN 1 = 120 / 121, the breath settings): in
  performance mode taken only when a part listens on the global channel; program mode always. The
  factory performances have every part on Global.
- **Write global settings**: the breath repair NRPNs (`novation-supernova2.md`, "SysEx") now go on the
  global channel being written; when a write moved the channel, the old channel's NRPNs were ignored and
  breath mode / sensing came back wrong (fixed in `globalRepair`, shared with the SuperNova II). With
  Incoming control change Disabled the NRPNs are ignored and breath mode stays Absolute.

## Emulator check (no unit)

No Nova II was available. Its Keyboard OS 2 runs in the H8/300H emulator (`tools/novation/h8`; the
SuperNova II board map). With the SuperNova II Keyboard factory files loaded over MIDI (programs, drum
maps, performances, user patterns; the snapshot was made again on 2026-11-30: the earlier one had no user
patterns, its pattern memory and edit buffer still erased), `node tools/novation/h8/check_editor.mjs nova2`
(about 30 min) runs the editor's own fetch, Send, live-edit, Store, Recall, slot, action and complete-dump
functions against it through a fake MIDI client and compares every round trip byte for byte. Result of
2026-11-30, all 40 steps equal (programs and performances from the full run, 1601 s; the other sections run
again after the last fixes, 387 s; output in `re/novwork/h8/check_nova2_2026-11-30.txt`, not in git):

- **Programs**: the edit buffer with every editable parameter changed (351), sent (00 + 1E) and read back;
  every editable parameter as the editor's live edit at both ends of its range (582 edits), each
  read back; stored with a name into A, B, C, D 007 and drum maps a, b, c, d 007, read back by a single
  request, recalled by bank select + program change (the old sound put back first) and read back.
- **Performances**: the same (05 + 1B + 20; 591 parameters, 945 live edits with the vocoder,
  External Parts and MIDI channels page columns; A and B 007).
- **Arpeggio patterns**: a user pattern put into the edit buffer, every value changed, sent and read back;
  every step value as a live edit at both ends (323 edits); stored into U and V 005 (mono, also with
  1 step: the header byte kept as sent) and 070 (poly) and read back; the 117 Mono and 128 Poly preset
  records the editor shows equal the image's tables (423A2, 4A052).
- **Memory protect**: on, a store into A 003 is refused; off, it is kept.
- **Complete dump**: current performance with its 8 programs, global, Total data: 2471 messages, 1235
  library items, each parsed by its object; programs, a performance and a pattern then changed, the dump
  sent back message by message (40 ms apart) and a second dump equal to the first byte for byte.
- **Global**: every setting changed (294; Incoming control change kept Enabled), written with Write global
  settings and read back; the original written back and read back.

Compared without the bytes the OS sets itself: format markers (program 238 bit 6, 249 bit 2), the derived
filter width step 209, 1E 42 and 75, performance byte 16, part slots 7-8 and External Parts 7-8 (its
transmitter fills them). Found and fixed by the check (2026-11-30): Selected envelope, Current part, the
breath repair channel, the pattern number and header rules (above). **Validated in an emulator of its OS,
not on hardware.** `tests/novation-emu.test.js` runs the quick plan (every 9th parameter, no dump) when the
image is present. Found with the first check (2026-11-27): 1E 9 Keyboard octave goes to 68 (+4) and is applied
when a program is selected (a key played 24 semitones down with 62); program byte 237 bits 4-6 is the
effects page (switches 22, 19, 20, 18, 23, 21, 63: Distortion, Reverb, Chorus, Delay, Pan, Fx config,
Vocoder). The other SuperNova II Keyboard findings (External Parts, transpose zone, part mutes) apply.

## Open

1. A check on a Nova II unit (none available): the emulator check above stands in for it.
2. (Done 2026-11-30) The MIDI stream bytes: the same as the SuperNova II Keyboard's (No of bytes in External Part byte 13, the 12 bytes in the part blocks with their top bits in bytes 14-15); checked in the emulated Nova II OS 2: No of bytes 3 and 90 3C 64 written by NRPN, the performance stored and selected, the unit sent 90 3C 64.
3. Message 1D has length 0 here (not accepted).

## Name box

Program and performance names: 16 characters, printable ASCII; sent with the whole object, as every change is. (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 60)

The SuperNova II's Generator settings (`PROGRAM_GENERATOR` in novation-supernova2.js; see novation-supernova2.md): parts Osc 1-3, Mixer, LFO 1-2, Env 1-3, Filter, Voice, Arpeggiator, Effects and the name; the category, panel selections, the arpeggiator's MIDI routing, the keyboard settings and the kept bytes left alone; every result sent as the whole program, as every change is. Checked in the emulator of its OS (`node tools/novation/h8/gen_check.mjs nova2`): 11 generated programs, the edit buffer equal after each.
