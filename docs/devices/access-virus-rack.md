# Access Virus Rack

The Virus Rack (2000; "Virus Rack Classic" from OS 2.0 on) has the Virus B's sound engine and its own operating
system: Rack OS ("OSR") 1.0x, a cut-down build of the 4.0x OS, then Rack Classic OS 2.0 and 2.1 (the sources below).
Its editor, `js/devices/defs/access-virus-rack.js`, is built with `abcModel()` of `access-virus-abc.js` over the
tables of its own **Rack Classic OS 2.1 build 071** (`access-virus-rack-os.js`). The SysEx and the shared editor:
[access-virus-abc.md](access-virus-abc.md). Mapped from the firmware only and validated in an emulator of its OS, not
on hardware: no Rack was connected.

## Firmware

- `Virus_rackC_OSR210x071_INT.zip`, straight from Access (the collection's `Access/Virus Rack Classic`, read only;
  unpacked to `re/virus/upd/rackc210`). Its readme: "OSR2.10 is compatible with the Virus rack classic"; 2.10 build
  071 fixes a hang at boot, 2.10 adds Copy FX, 2.00 the phaser and the ring modulator in the effects, 1.50 the 1024
  sounds (second file) and the alphabetical definable destinations.
- First file, T version `OS/T Version/first_rt_210x071.mid` (update id 54h; the S version 52h), decoded with
  `re/virus/old/osupd.py` to `re/virus/upd/bin/rackc_t071.bin`: boot texts "VIRUS rack", "OS 2.1 T", build `31.01.03
  071`. The S and T first files differ only in the update id each accepts and refuses (52h / 54h, eight places) and the
  S / T letters in the host code, and in the DSP program from 18000h: the receiver is the same.
- Second file `OS/OSR_second1024.mid` (update id 56h; RAM multis at flash 48000h, ROM banks C-H at 50000h-7FFFFh),
  decoded to `re/virusabc/flash/rackc_second.bin`; the R2.00 update carries the same file. The ROM is the Rack's own
  factory set (183 of its 768 sounds equal the B 4.9's; 701 hold sound format 6, the rest 0, 3, 4 or 5 from older
  OS versions); the RAM multis are the B 4.9's.
- The older `VirusOSR200_INT.zip` (R2.00, build 056, 03.10.02; `re/virus/upd/rackc200`, decoded to
  `re/virus/upd/bin/rackc_t200.bin` / `rackc_s200.bin`), for comparison only: 301 menu records against 316; R2.10 adds
  the Assign 1-3 destination records, the KNOB 1 / 2 SINGLE / GLOBAL destination menus, the STORE TO FLASH
  "[STORE] Bnk" label, and renames PURE SCALE Intensity to PURE TUNING.

Regenerate (the extract takes about 4 minutes; config `RACKC` in `tools/virus/abc_host.py`):

    python -I re/virus/old/osupd.py "re/virus/upd/rackc210/OSR210x071_INT/OS/T Version/first_rt_210x071.mid" re/virus/upd/bin/rackc_t071.bin
    python -I re/virus/old/osupd.py "re/virus/upd/rackc210/OSR210x071_INT/OS/OSR_second1024.mid" re/virusabc/flash/rackc_second.bin
    python -I tools/virus/abc_tables.py extract rackc re/virus/upd/bin/rackc_t071.bin re/virus/tabs/rackc_raw.json
    python -I tools/virus/abc_tables.py js rackc re/virus/upd/bin/rackc_t071.bin re/virus/tabs/rackc_raw.json js/devices/defs/access-virus-rack-os.js

## Host OS (Rack Classic 2.1 x071 addresses)

The build the Rack XL's OS 6.5 was made from ([access-virus-rack-xl.md](access-virus-rack-xl.md)): the fixed code up
to 3DD3 is at the Rack XL's addresses, with the parameter reader 0788 and its handler table 1408 (all three pages
equal), the SysEx dispatch 248F and the knob kind dispatch 2AB0; from there the code moves by -28h (menu loader 3DFC,
knob value 4EC3, the factory sound loader 4187) and then by -4Eh (LCD routines 692E / 6989, label printer 6E2D, item
display 6F69, knob display 7172). Texts in bank 1: titles D68C (63h), labels DCBC (C2h, one fewer than the Rack XL),
knob short names E8DC, the definable list BF71. XRAM as on the Rack XL: play mode 4202, part 51h, knob display
variables 425C-4263, part buffers (p + 3) x 100h, multi 2300h, globals 2400h.

## What the OS shows

- 11 edit modes, 316 menu records: the Rack XL's without the analog filter modes (Filter 1 Mode 0-3: LowPass, HighPass,
  BandPass, BandStop) and Filter 1 Drive, and with 40 arpeggiator patterns (0-39); the same value knob and four
  parameter knobs on 24 knob pages, the same reader classes, definable list and the 22 categories (the C's Organ,
  Piano, String, FM and Digital among them). Like the Rack XL, the menus show the oscillator shapes, pulse widths,
  semitones and detune, the mixer and the LFO rates; cutoffs, resonances, env amounts and envelope stages are on the
  parameter knobs (names and value texts from the knob display); the vocoder page's names are listed as other menus.
- Page A 4 holds two panel selections:
  - bits 0-1, the **filter select**: the FILTERS menu shows it as page B 122 ("Select": Filt1 / Filt2 / Filt1+2; the
    reader 08E4 gives 1 -> 0, 2 -> 1, 3 -> 2 and 0 -> 7Fh, which the screen shows as Filt1+2 too). A page B 122
    parameter change v stores v + 1 (2 and more: 3) and keeps the other bits. The editor edits it as Filters: Select
    (1-3) and sends it as page B 122. Page B 126 / 127 (reader 0908 / 091A) are the selected filter's resonance / env
    amount: a change stores into A 42 / 44 (Filt1), A 43 / 45 (Filt2) or both (Filt1+2 or 0); the editor does the same
    with what the Rack sends;
  - bits 5 / 6: whether parameter knob 2 on the Osc 1 / Osc 2 knob page edits Wave or Pulse Width (knob kinds 9 / 10,
    2BD5 / 2BF9). The Virus sets them itself when the Shape knob of that page is turned (kinds 7 / 8, 2D58 / 2D7A: set
    at 64 and more, cleared below); no parameter change sets them (A 17 / 22 changes leave them, checked in the
    emulator). Shown read only (Set by the Virus: "Osc knob selections"), with the other bits kept as sent.
  - Controller 4 (Foot) is a performance control: a page A 4 change does not touch the stored byte.
- Page C 17-19: no menu shows them; parameter knobs 1, 3 and 4 of the multi effects knob page (15) do (Predelay or
  Time (ms), Feedbck, Time or Rate by the multi's delay / reverb mode C 16 and reverb type C 20), and the receiver
  sets them from a page A 114-116 change of a part in multi mode: the editor names them by the knob display and sends
  them that way. Page C 127 is the master volume (parameter knob 4 of knob page 5), a global setting only the whole
  global dump sets.
- Bytes no screen shows (page B 122, 126 and 127 themselves, the performance controllers, the reserved page A / B
  places) are read only with what the reader does with them, as on the Rack XL.
- Sounds: format 6 (B), banks RAM A-B and ROM C-H, 128 RAM multis, 16 parts.

## Emulator check

Validated in an emulator of its OS, not on hardware: the Rack Classic 2.1 x071 OS (T build) boots in the A / B / C
host board emulator (`tools/virus/abc`, model `rackc`), loads the factory sounds with its own LOAD FACTORY routines,
and every message of the editor goes through its own receiver (`node tools/virus/abc/check_editor.mjs rackc`, 55
checks, all passed; `tests/access-virus-abc-emu.test.js` runs the quick plan; [access-virus-abc.md](access-virus-abc.md),
"Emulator check"):
- every request the editor offers answered as its fetch functions take it (single edit buffer, the 16 part buffers,
  multi edit buffer, arrangement, global, the eight single banks, the 128 RAM multis);
- the single edit buffer and part buffers 1 and 16 sent whole and read back; 195 single parameters as live edits at
  both ends of their ranges, read back (the filter select through page B 122);
- the names and first and last slot of every bank; stores into RAM A and RAM B slots 1 and 128 read back; a dump into
  ROM C refused; Play;
- a RAM multi into the edit buffer and the arrangement (16 part singles); every multi parameter changed and sent whole;
  283 multi parameters as live edits in Multi mode (C 17-19 through page A 114-116); stores into RAM multis 1 and
  128 read back; the 128 names;
- the global settings sent whole (12 01 66, 31 bytes changed, the master volume among them) and read back; 22 global
  live edits; Memory Protect (Warn / On do not stop a SysEx store, as on the other models);
- the complete dump (1171 messages with the ROM banks), each parsed by its object, sent back after changes and dumped
  again: equal byte for byte (the bytes the Virus writes left out).

Rack specifics, from the probes of every value (`probe.mjs`, `access-virus-abc-rx.js` entry `rackc`; the Rack XL's
entries for the parameters both editors have): it stores a switch (Osc 2 sync, LFO 1 / 2 env mode) sent as 1 as 127;
global settings only the whole dump sets (C 55, 71, 98, 116, 117, 124, 126 and the master volume C 127) and none sets
(C 3, 44, 45, 97); knob 1 / 2 global 0-64 over MIDI (the menu offers 0-117); multi tempo as page B 16, the multi's
delay / reverb (C 17-21) as page A 114-118 of a part, part effect send as page A 113.
Bulk Delay: 32 ms + 30.8 ms a step (10: 340 ms; 127: 3.94 s), 17 ms sooner than the Rack XL. The universal identity
request gets no answer (the receiver takes Access SysEx only; gearmulator's stand-in has none either); the device scan
finds the Rack by the single edit buffer request (30 00 40), answered and recognised in the emulator.

## Open

- A hardware check (no Rack was connected).

## History: does the Rack run the Virus B OS? (2026-11-30, queue row 13: public sources, nothing downloaded)

No. The sources show the Rack has its own operating system:
- Sound On Sound's Virus Rack review (2001, https://www.soundonsound.com/node/4923088): Access made the Rack by
  "truncating the operating system from Virus OS v4.0x to the Rack OS v1.0x (or OSR)"; the Rack lacks the B's 48
  effects and its surround; Rack OS updates 1.01 (June) and 1.02 (August) were posted on access-music.de; like the B,
  the Rack came in S and T hardware revisions needing their own OS version.
- Sonicstate (3 Oct 2002, https://sonicstate.com/news/2002/10/03/access-virus-classic-rack-os20-out-now/): OS 2.0 for
  the "Virus Rack Classic", free for "existing Virus Rack users", adding the C series' RetroPhaser and ring modulator.
- A later Access release named OS 2.1 for the Virus rack classic beside the C OS 5.5 (Harmony Central news, page
  refused to the fetch tool); fan sites list "Virus Rack Classic OS 2.1 Build 071" in virus.info's downloads (category
  "Operating Systems (older versions)", https://www.virus.info/downloads/8/Operating-Systems) and a forum post offers
  OS 2.2 build 083 as an attachment (http://www.infekted.org/virus/showthread.php?t=33292); a Gearspace thread
  ("Updating a Virus Rack", https://gearspace.com/board/electronic-music-instruments-and-electronic-music-production/909128-updating-virus-rack.html)
  calls 2.2 the last Rack Classic OS.
- The B 4.9 readme in the collection (`re/virus/upd/b490/.../OS490_readme.htm`): "compatible with the Virus b, kb and
  Indigo", and "attempts to install an incompatible update will be quit with an error message": the B update does not
  install on a Rack.

So the B evidence cannot make the Rack full: the Rack's receiver is its own build (OSR 1.0x, later 2.x), which may
differ from the B 4.9's in parameters, ranges, banks and SysEx. The Wayback Machine copies of access-music.de could not
be read with the tools here (refused), so no official file URL was found; the fan copies above were not downloaded.

**Resolved 2026-12-01 (queue row 22):** the user added the Rack Classic OS 2.1 build 071 and 2.00 updates straight
from Access; the editor is now built from 2.1 x071 and checked against its receiver in the emulator (above). The
earlier text: a Virus Rack OS image was missing to replace the B 4.9 assumption.

## Name box

Single and multi names: 10 characters, printable ASCII (the name bytes as the editor keeps them, 20h-7Eh), sent with the whole single or multi as Send to Virus sends it (the editor has no checked message for one name character). (generic/namefield.js; queue row 28, 2026-12-02.)


## Generator (queue row 60)

The Virus single's Generator settings (`virusSingleGenerator` in access-virus-ti2.js; see access-virus-abc.md): the Single page's cards as parts, the labels, panel selections, output balance, Backup values and kept bytes left alone, the whole single once and then the changes when quicker. Checked in the emulator of its host OS (`node tools/virus/gen_check.mjs rackc`): 11 generated singles (random, mix, mutate, patch maker, four morph steps, a pad move) sent whole, then each as the page sends it after the one before: the edit buffer read back equal after each.
