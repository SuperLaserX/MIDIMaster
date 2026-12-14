# Access Virus Rack XL

Editor: `js/devices/defs/access-virus-rack-xl.js`, built with `abcModel()` of `access-virus-abc.js` over the
tables of the Rack XL's own OS 6.5 build 079 (`access-virus-rack-xl-os.js`). The SysEx and the shared editor:
[access-virus-abc.md](access-virus-abc.md). Mapped from the firmware only: no Rack XL was connected.

## Firmware

- The update `Virus_rackXL_OS650x79_INT (1).zip` (OS 6.5 build 079, `10.11.03 079`), decoded from its first MIDI file
  with `re/virus/old/osupd.py` to `re/virus/upd/bin/rxl079.bin` (boot text "VIRUS rack XL", `OS 6.5`; update id 58h).
- Validated 2026-12-01 (queue row 24) against the files straight from Access in the collection's `Access/Virus Rack XL`
  (read only; unpacked to `re/virus/upd/rxl650_new` and `re/virus/upd/rxl600`): the 6.5 zip there is the same file
  (MD5 367d991a53f95e738dbf147276de9672); its first file decodes to `rxl079.bin` byte for byte and its second file
  (`virus_rxl_second1024.mid`) to `re/virusabc/flash/rxl_second.bin` byte for byte. The editor was built from that OS.
- `Virus_rackXL_OS600x76_INT.zip` (OS 6.0 build 076, `03.06.03 076`, boot text `OS 6`; decoded to
  `re/virus/upd/bin/rxl076.bin`), for comparison only: its second file is the 6.5's (the same MIDI file). Its host code
  is the Rack Classic 2.1's (the same text tables at D68C / DCBC / E8DC, the same labels) with the 6.0 features of the
  readme (new arpeggiator patterns: 64 against the Rack's 40, PureTuning, panel shortcuts); 316 menu records. 6.5 adds
  only the analog filter: Filter 1 Mode 4-7 (Analog 1P-4P) and the record FILTER 1 / Drive (page A 36, one more
  label: 317 records), and moves the code from the menu loader on by 28h (loader 3DFC -> 3E24). Nothing in 6.0 names
  a byte the 6.5 tables do not.

Regenerate (about 4 minutes; config `RXL` in `tools/virus/abc_host.py`):

    python -I tools/virus/abc_tables.py extract rxl re/virus/upd/bin/rxl079.bin re/virus/tabs/rxl_raw.json
    python -I tools/virus/abc_tables.py js rxl re/virus/upd/bin/rxl079.bin re/virus/tabs/rxl_raw.json js/devices/defs/access-virus-rack-xl-os.js

## Host OS (Rack XL 6.5 x079 addresses)

The C's code reorganised for a rack with a value knob and four parameter knobs:

- Edit menus: 11 edit modes (pointers in the fixed code at 0138, records in bank 2): program select (two),
  oscillators, filters, envelopes, LFOs, effects, common / mod matrix, arpeggiator / setup (soft knobs,
  categories, random, second output, globals), multi parts, store. Records are 23 bytes: the C's with one byte
  fewer (byte 7 is the record's knob page, no second parameter): 5 / 6 page and index, 0A / 0B range, 0E reset
  value, 10 layout, 11 display type (94 routines, jump table 76B1), 12 title (bank 1 D6D6, 99 texts), 13 label
  (bank 1 DD06), 16 marker AAh (bit 0 a flag, so AAh or ABh). The record reader 0150 checks the marker.
- Loader 3E24 (R7 edit mode, R6 record), item display 6FB7 (prints the stored value, then the edited one),
  main loop 1E94. Play mode XRAM 4202 (page C 122), part IRAM 51h.
- Parameter reader 0788 (part 54h, page 55h, index 56h -> 57h; a 2-byte handler per index at 1408 + 100h x
  page): the C's memory layout (part buffers 0000h / (p + 3) x 100h, multi 2300h, globals 2400h). Page B 126 /
  127 are not bytes of the sound: the reader shows the selected filter's resonance / env amount there (A 42 / 43
  or 44 / 45 by the filter select in page A 4).
- Knobs: the value knob and four parameter knobs (2AB0, knob number in R0). The shown record's byte 7 picks a
  knob page (bank 2 9FE1: 24 pages of 4 x 16 bytes: kind, page, index, range, title, short name (12-byte texts
  E936), display type, and a second parameter for kinds that switch, e.g. an LFO's rate or its clock); the
  kind's handler stores the parameter at 2CC5 for the knob display 71C0.

`abc_host.py` runs the loader and display for every record and value (the multi parts, effects and setup pages a
second time in multi mode) and each parameter knob on each of the 24 knob pages, following every branch its
handler tests.

## What the OS shows

- 317 menu records; the Rack XL's menus also show what the B / C edit with knobs only: oscillator shapes,
  pulse widths, semitones and detune, the mixer, filter envelope attack, Osc 3, the distortion, the LFO
  rates. Cutoffs, resonances, env amounts and the other envelope stages are knob-only (parameter knobs on the
  filter / envelope pages): their names, titles and value texts are the knob display's.
- The vocoder page shows filter parameters under vocoder names (A 41 Offset, A 42 Q-Carrier, A 55 Release,
  A 57 SpecBalance ...); the editor names them by the knob that edits them elsewhere (Cutoff2, Reso1, Decay,
  Time) and lists the vocoder name as another menu.
- Page C 43 is the part's pan (the reader takes it from the part row); the RANDOM menu shows the same index
  as ParaDepth (listed as another menu of it).
- Page A 4 holds two panel selections, as on the Rack ([access-virus-rack.md](access-virus-rack.md); the same reader
  08E4 / 0908 / 091A and knob kinds 2BD5 / 2BF9 / 2D58 / 2D7A at the same addresses in this image, and the same
  receiver behaviour in the emulator):
  - bits 0-1, the filter select: the FILTERS menu shows it as page B 122 (Select: Filt1 / Filt2 / Filt1+2; 0 shows as
    Filt1+2 too); a B 122 change v stores v + 1 (2 and more: 3), the other bits kept. The editor edits it as
    Filters: Select and sends it as page B 122 (it was a read-only "Filter select" before 2026-12-01). B 126 / 127 store
    into the selected filter's resonance / env amount (A 42 / 44, A 43 / 45, both with Filt1+2 or 0); the editor does
    the same with what the unit sends;
  - bits 5 / 6: whether parameter knob 2 on the Osc 1 / Osc 2 knob page edits Wave or Pulse Width (kinds 9 / 10); the
    Virus sets them when knob 1 (Shape) of that page is turned (kinds 7 / 8: set at 64 and more); no parameter change
    sets them (A 17 / 22 changes leave them). Read only (Set by the Virus: Osc knob selections).
- Page C 17-19 (multi): no menu shows them; parameter knobs 3, 4 and 1 of the multi effects knob page (15) do
  (Predelay or Time (ms), Feedbck, Time or Rate by the multi delay / reverb mode C 16 and reverb type C 20), and the
  receiver sets them from a page A 114-116 change of a part in multi mode: named by the knob display and sent that way
  (they were reserved bytes before). Page C 127 is the master volume (parameter knob 4 of knob page 5), a global
  setting only the whole global dump sets (a page C 127 change leaves it), sent with the Global page's Send to Virus.
- Everything else as on the C ([access-virus-c.md](access-virus-c.md)): format 7 sounds, banks A-H (RAM A-B), 128
  multis, 16 parts.

## Emulator check

Validated in an emulator of its OS, not on hardware: the editor's requests, dumps, stores and parameter changes run through its own OS's receiver (`tools/virus/abc/check_editor.mjs`; [access-virus-abc.md](access-virus-abc.md), "Emulator check"). Rack XL 6.5 specifics: it stores a switch (Osc 2 sync, LFO 1 / 2 env mode) sent as 1 as 127; global settings
only a whole dump sets (C 55, 71, 98, 116, 117, 124, 126, 127) and none sets (C 3, 44, 45, 97); knob 1 / 2 global 0-64
over MIDI; part effect send as page A 113. Sound format 7: its update's second file (the ROM banks) equals the C's byte
for byte and every ROM sound holds 7.

2026-12-01 (queue row 24): the full plan again with the panel selections, C 17-19 and C 127 (`node
tools/virus/abc/check_editor.mjs rxl`: 55 checks, all passed; 195 single parameters live, the filter select through
page B 122; 283 multi parameters live, C 17-19 through page A 114-116; the master volume with the global dump); the
probes of every value (`access-virus-abc-rx.js` entry `rxl`, now equal to the Rack's `rackc`) add C 17-19 (page A
114-116) and C 127 (dump only).

## Open

- A hardware check.

## Name box

Single and multi names: 10 characters, printable ASCII (the name bytes as the editor keeps them, 20h-7Eh), sent with the whole single or multi as Send to Virus sends it (the editor has no checked message for one name character). (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 60)

The Virus single's Generator settings (`virusSingleGenerator` in access-virus-ti2.js; see access-virus-abc.md): the Single page's cards as parts, the labels, panel selections, output balance, Backup values and kept bytes left alone, the whole single once and then the changes when quicker. Checked in the emulator of its host OS (`node tools/virus/gen_check.mjs rxl`): 11 generated singles (random, mix, mutate, patch maker, four morph steps, a pad move) sent whole, then each as the page sends it after the one before: the edit buffer read back equal after each.
