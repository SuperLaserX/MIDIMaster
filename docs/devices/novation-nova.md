# Novation Nova (desktop and Laptop): MIDI implementation from its OS 4.1 image

The editor (`js/devices/defs/novation-nova.js`, built with the first SuperNova on
`novation-os4.js`) is made from the Nova's OS 4.1, decoded from Novation's update
`nova-laptop-os3.zip` → `nova4.1/novaos41.mid` with `tools/novation/os_mid.py` (format and checks:
`docs/devices/novation-supernova.md`, "Firmware"; image `re/novfw/nova_os41.bin`, 260736 bytes, not in
git). **No Nova was available: nothing here is checked on a unit.** The editor's messages were checked
against the Nova's own OS 4.1 run in an emulator instead ("Emulator check" below): **validated in an
emulator of its OS, not on hardware.**

## One OS for the desktop and the Laptop

Novation published one Nova OS. The image ("NOVATION NOVA" at 110h) has no model or keyboard check
and no keyboard-only menu field (no keyboard octave, aftertouch or key velocity Tx, unlike the
SuperNova II Keyboard OS), so the Nova desktop/rack and the Nova Laptop keyboard share one editor; the
Laptop's keys simply play. The readme and the update addendum also speak of "the Nova" only.

## SysEx

`F0 00 20 29 01 21 dd tt ... F7`. The receiver (15A32) accepts model bytes 20-25 and types 00-1D;
lengths (table 36D4C) are the SuperNova's plus:

| Type | Length | Message |
|---|---|---|
| 1B | 25 | the current performance's vocoder settings (16 bytes) |
| 1C bb nn | 27 | the vocoder settings of performance nn of bank bb (memory) |
| 1D | 10 | data byte 7F: copy program banks A-B into C-D and performance bank A into B (below) |

Memory protect: RAM 27498 (78h = On, 79h = Off). While it is on, the receiver refuses types 01 02 06 07 0B
0C 0F 15 16 1C 1D (type list 15BD1, then error 2); it is set by packed NRPN 1 = 120 / 121 on the global
channel (the editor's **Memory protect off / on** on the Global page), but in performance mode only when a
part listens on the global channel (a part on Global, on its number or on Omni; checked each): with no
part there the Nova ignores it, also on a part's own channel (emulated OS 4.1; the same in the Nova II OS).
Program mode always takes it.

Banks: programs A-B (5-6) and performance bank A (1) on every Nova; programs C-D (7-8) and performance
bank B (2) while RAM 27487 = FFh ("Message 1D" below). The Sysex transmission list (25614) goes to program
bank D and performance bank B (stored values 88-115), reception 66-73 (66 Disabled refuses every
message, 15A92; 68-71 / 72-73 redirect stores to one bank). The editor reads and stores performances as
05 + 1B and 07 + 1C.

## Message 1D: copy banks, and banks C-D / performance bank B

Handler 1675A. It acts only when the data byte is 7F, the model byte is 21, the CC 99 handler
(C8CA) has just seen CC 99 = 127 (it sets RAM 2743B), and RAM 27487 is not FFh. It then sets 27487 to
FFh (so it works once), copies program banks A-B (5-6) into banks C-D (7-8), 128 programs each, and
performance bank A into bank B.

**RAM 27487 = FFh is what gives a Nova banks C-D and performance bank B** (2026-11-30): 1E998 returns the
highest program bank (8 with FFh, else 6) and 1E9AA the number of performance banks (2, else 1); the
menus (their bank field maximum 3A14D, set at 1CC1C, 1DD96, 1E062, 1E406, 17BD8, 17E82: program select,
write and name pages), the panel's program +1 / -1 (C518), bank select and the SysEx handlers all ask
them. The byte is kept with the global settings in the flash (the 62h bytes from 27486 are loaded at
power-on from 8FFF00, 80A6) and is not in the 0F / 15 messages. So a Nova shows the extra banks when
its flash holds FFh there or once Copy banks has run; which a given Nova has is not known (no unit). In
the emulated OS (erased flash, FFh) checked both ways: with 27487 cleared the Nova does not answer for
C 7 or performance B 7 and changes a received part bank 7 into bank 6 (program 120); the Copy banks
message then copies A-B into C-D and A into B (slots 0, 7, 127 equal), sets 27487 and ignores a second
one.

**Banks C-D and performance bank B over MIDI** (emulated OS 4.1, with 27487 = FFh): the Nova answers single
requests (13 07 nn, 13 08 nn, 13 02 nn) and bank requests (12 07 / 12 08: 128 programs; 12 02: 128
performances with their vocoder settings) for them, stores 02 07-08 nn and 07 02 nn + 1C 02 nn, bank
select 7-8 / 2 with a program change selects them, and a performance part plays a program of bank C (a
performance stored with part 1 on C 007 loaded that program into part 1). In the flash they lie between
program bank B and performance bank A (programs 288 bytes apart: A 8C0000, B 8C9000, C 8D2000, D 8DB000;
performance bank A from 8E41D0). The factory data leaves them empty (7Fh). The editor offers them in the
slot lists, the part Bank lists, the Power-up banks and the program change map (the slot, part and
Power-up lists say that they need Copy banks); the Global page has **Copy banks** (asks first; sends CC
99 = 127 and then 1D 7F).

## Arpeggio patterns

As on the SuperNova (`novation-supernova.md`, "Arpeggio patterns"): the SuperNova II pattern format,
user bank U, the same **Arp patterns** page (generic step grid; gates shown as Norm/Tie/Rest/Glide).
The Mono / Poly presets the editor shows are the OS's own records (tables 2A284 / 2FEB4, all 245 equal to
the editor's, checked by the emulator check). Message 0A (receiver 16180) takes its pattern number only
when it moves between mono (000-063) and poly (064-127); otherwise the edit buffer keeps its number (the
global User pattern edit number) and only the steps change. The steps are always taken, as mono or poly by
the resulting number (the Pattern number help says so).

The header byte of a mono pattern (Highest note, read only in the editor) is made again by the OS after
every 0A (136F4): the highest note of the **first 16 steps** that sound, at least 1, with no limit. It
reads its step count from the second byte of the first Mono preset record (2A285 = 16) instead of the
pattern's No of steps; the Nova II (1CD1E) and SuperNova II Rack OS 2.0 (18FE0) have the same code. The
editor sends the highest sounding note within No of steps, at most 12 (as Novation's preset records have
it); a pattern stored into memory (0C) keeps that byte as sent, the edit buffer gets the OS's own. The
check expects each.

## Programs, performances, global

Programs are the SuperNova's OS 4.1 format: the Nova's CC, NRPN and packed-NRPN setters are the
SuperNova's handler for handler (`re/novwork/stores.py`), so everything in
`novation-supernova.md` ("Programs") applies; in addition the Nova's menus have **Constant gate**
(237 bit 3, values 79/80), and filter fields with short labels (*cutoff, *type 6-14, *width 00-56).

Performances: **6 parts** (part menus Pt1-Pt6, Part outputs 1 & 2 / 3 & 4 / 5 & 6); the message keeps
8 part slots, parts 7-8 are shown read-only. Sustain includes Voc freeze (77-90). Found in the
Nova only:

- **Expression pedal** per part (Off/On, values 118/119): part byte 10 bit 5 (setter B492). No
  SuperNova II or Nova II OS sets or reads that bit.
- Vocoder (message 1B): Voc input (18-25: Input (1)/(2), Part 1-6; the receiver limits it to 25,
  1761C), Voc insert (28-33, limited to 33), Vocoder width (112-127), balance, Sibilance level
  (96-111) and type (16/17). Byte 0 is 21h; bytes 5 and 8 are not used (below); 9-15 are cleared by
  the transmitter. The editor shows 0, 5 and 8-15 read only.
- **Current part** (performance byte 18): 0-5; the receiver changes 6 or 7 into 0 (emulated OS 4.1).
- **Selected envelope** (program byte 21 bits 4-5): Env 2 or Env 3; the program fix-up (1689A, for
  programs with model byte 21 or 23) turns Env 1 (2) into Env 2, so the editor offers the two.

Global (0F 272 + 15 288 bytes, the SuperNova II RAM order from 27488): as the SuperNova, plus

| Message 15 byte | Nova menu |
|---|---|
| 12 | **Pedal mode**: Off, Breath-R, Breath-T, Sustain, Sustain-I (11-15, stored as sent, B750) |
| 13 | **Headphones out**: 1 & 2, 3 & 4, 5 & 6, Mix (92-95, BCBC; 5Fh = Mix is the default) |
| 24, 25 | **Trim1**, **Trim2**: 54-74 shown -10..+10 (handler ABC4: values 37-57 → Trim1, 58-78 → Trim2) |

These explain three SuperNova II bytes that its own OS never reads (15 byte 13 = 5Fh, bytes 24-25 =
40h, part byte 10 bit 5).

## Translator

Programs: exact copy to and from the SuperNova (same OS 4.1 format); a SuperNova II converts them
with 1DE84 (it does so for model 21 too). Performances through the SuperNova II's model.

## Factory data

`total.mid` in the update (the same file as in the SuperNova update) holds 256 programs, 128
performances with their vocoder blocks, 128 arpeggio patterns and the global, all with model 21.
It was used to check the defaults (global 0F/15, vocoder block) and the reserved bytes.

## Vocoder bytes 5 and 8 (message 1B / 1C): not used

**Where the block lives.** The Nova keeps a performance as 372 bytes in RAM and flash; its vocoder settings
take the first 16 bytes of the slot of part 8 (performance + 148h: the Nova has 6 parts). The 1B handler
(166B0) copies the 16 bytes into the edit buffer there (36FDA + 148h = 37122) and limits bytes 1-2 (1761C);
the 1C handler (166C4) loads the stored performance (1781A), copies them to +148h and writes it back
(179FE). The transmitter (16ECC) saves the block, fills part slots 7-8 with copies of parts 5-6 (their
polyphony cleared), sends 05 / 07, puts the block back, and sends it as 1B / 1C with byte 0 = 21h and bytes
9-15 cleared (16F18-16F34). The sound side, E3CE (in performance mode; program mode uses the program's
vocoder bits), sends bytes 1, 2, 7, 6, 3, 4 (Voc input, Voc insert, Sibilance type and level, Vocoder width,
balance) to the DSP and nothing else.

**Who reads them**, run in the emulated OS 4.1 (`node tools/novation/h8/nova_vocoder.mjs`, about 7 min,
2026-11-30; output in `re/novwork/h8/nova_vocoder_2026-11-30.txt`, not in git): bytes 5 and 8 of the edit
buffer's block were set to markers (5Ah, 3Ch) by 05 + 1B; every read of the edit buffer's two bytes
(whatever they held) and of every RAM copy of the marked block was recorded, and the OS was driven
through: the editor's Send, 30 s of running (DSP updates, display), the current performance request, notes
/ bend / wheels / pressure / sustain on all 16 channels, Voc freeze on every part with notes held, a store
as 07 + 1C into A 007 with its read back, selection and bank request, Total data, Copy banks, every
performance of banks A and B selected, every CC 1-127 (0, 64, 127) on the global channel and the part
channels, every NRPN 0-127 with every value, every one of the 128 panel switches with the knobs turned
after each, program mode and back. Result:

| Access | Instruction | What it is |
|---|---|---|
| read | 16F0A | the transmitter saving the block before it sends 05 |
| read | 17758 | the SysEx output copy (17744) sending message 05 (slot 8 then holds the part 6 copy) |
| write | 17724 | the receiver's copy (05, then 1B) |
| write | 1F800 | the flash read (a performance selected or loaded) |
| write | 16F50, 16FC4 | the transmitter's part copy into slot 8 and the block put back |

The copies elsewhere (the receive buffer 390A2, the send buffers 2A00C and 39220, the MIDI ring buffers)
were read only by the receive and send paths (17722, 7552, 1FC96, 8AC). No menu, controller, panel, DSP or
sound code reads or writes vocoder bytes 5 and 8: OS 4.1 only stores and sends them. They are shown
read only in the Reserved group ("Not used"). In the factory performances byte 8 is 0 in all 128; byte 5 is
3 in the 124 with Voc insert Part 1 and 4 in the 4 with Voc insert Part 6 (from an older format, perhaps;
OS 4.1 does not use it).

## Complete dump

The Branch Library's **Complete dump** is the current performance (with its parts' programs: 8 x 00, 05,
1B) and Total data (11: all program banks, both performance banks with their vocoder settings, the 128
user patterns, the global 0F + 15): 1164 messages, about 95 s at MIDI speed. The editor also has requests
for each bank (12 bb), all programs (04), all performances (09) and all patterns (0E); every one is
answered in the emulated OS (2026-11-30). Sent back (Memory protect Off) it restores the unit: checked
below.

## Global settings

**Write global settings** sends 0F + 15 and then breath sensing and breath mode again by NRPN (packed
NRPN 1 and 113 on the global channel being written): the Nova's 15 receiver has the SuperNova II's fault
(byte 2, breath mode, lands in byte 1: a written Mod. + read back as Absolute with breath sensing
changed, emulated OS 4.1). The NRPNs are the SuperNova II's (checked: NRPN 1 59-69 set breath sensing
-5..+5, 113 89-91 breath mode); like Memory protect they need program mode or a part on the global
channel, and Incoming control change Enabled (a global written with it Disabled keeps breath mode
Absolute: the SysEx alone cannot set it).

## Emulator check (no unit)

No Nova was available. Its own OS 4.1 runs in the H8/300H emulator (`tools/novation/h8`; flash
800000-9FFFFF, RAM A00000, DSP host ports 400h apart from 900000; `novation-supernova2.md`, "Emulator").
With Novation's factory file loaded over MIDI, `node tools/novation/h8/check_editor.mjs nova` (about
15 min) runs the editor's own fetch, Send, live-edit, Store, Recall, slot, action and complete-dump
functions against it through a fake MIDI client and compares every round trip byte for byte. Result of
2026-11-30 (695 s; the output is kept in `re/novwork/h8/check_nova_2026-11-30.txt`, not in git), all 32
steps equal:

- **Programs**: the edit buffer with every editable parameter changed (284), sent and read back; every
  editable parameter as the editor's live edit at both ends of its range (481 edits), each read back from
  the edit buffer; stored with a name into A, B, C and D 007, read back by a single request (the name with
  it), recalled by bank select + program change (the old sound put back first) and read back.
- **Performances**: the same (320 parameters; 493 live edits with the vocoder settings and the MIDI channels
  page columns; A and B 007).
- **Arpeggio patterns**: a user pattern put into the edit buffer, every value changed, sent and read back;
  every step value as a live edit at both ends (323 edits); stored into U 005 (mono, also with 1 step: the
  header byte kept as sent) and U 070 (poly) and read back; the 117 Mono and 128 Poly preset records the
  editor shows equal the image's tables.
- **Memory protect**: on, a store into A 003 is refused; off, it is kept.
- **Copy banks**: with RAM 27487 cleared (a Nova before the copy) bank C and performance bank B are not
  answered; Copy banks copies A-B into C-D and A into B (slots 0, 7, 127 equal) and a second one is ignored.
- **Complete dump**: 1164 messages split into 906 library items, each parsed by its object; programs,
  a performance and a pattern then changed on the unit, the dump sent back message by message (40 ms
  apart, as the Branch Library sends), and a second dump equal to the first byte for byte.
- **Global**: every setting changed (287; Incoming control change kept Enabled, see "Global settings"),
  written with Write global settings and read back (the program change map of 0F as the editor makes it
  from 15's copy); the original written back and read back.

Compared without the bytes the OS sets itself: the format markers (program 238 bit 6, 249 bit 2),
performance byte 16, part slots 7-8 (the transmitter fills them with copies of parts 5-6) and vocoder
bytes 9-15 (cleared). Found and fixed by the check (2026-11-30): Selected envelope Env 1 (the Nova turns it
into Env 2), Current part 7-8 (turned into part 1), banks C-D / performance bank B in the part, Power-up
and map lists (a part plays them), Memory protect and Copy banks actions with their conditions, Write
global settings without the breath repair, the pattern number and header rules; the complete dump now
holds every memory (before: only the edit buffers and the global). **Validated in an emulator of its OS,
not on hardware.** `tests/novation-emu.test.js` runs the quick plan (every 9th parameter, no dump) when the
image is present.

Program byte 237 bits 4-6 is the effects page (as on the Nova II; `novation-supernova2.md`, "Panel
selections").

## Open

1. A check on a Nova unit (none available): the emulator check above stands in for it.

## Firmware references from the editor's former page texts

The page texts were rewritten in plain language (2026-11-27); these details they held are kept here.

- Format marker (2): Set on programs in the OS 4 value scale; without it the OS converts the program (Nova 176D2 / 1763C)
- Global Format: Always 21h: the OS 4.1 transmitter writes it (SuperNova 1591E)
- SuperNova global 15 13: rs(13, 'The SuperNova transmitter always writes 5Fh (1593E)

## Name box

Program and performance names: 16 characters, printable ASCII; sent with the whole object, as every change is. (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 60)

The SuperNova II's Generator settings (`PROGRAM_GENERATOR` in novation-supernova2.js; see novation-supernova2.md): parts Osc 1-3, Mixer, LFO 1-2, Env 1-3, Filter, Voice, Arpeggiator, Effects and the name; the category, panel selections, the arpeggiator's MIDI routing, the keyboard settings and the kept bytes left alone; every result sent as the whole program, as every change is. Checked in the emulator of its OS (`node tools/novation/h8/gen_check.mjs nova`): 11 generated programs, the edit buffer equal after each.
