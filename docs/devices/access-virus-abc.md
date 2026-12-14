# Access Virus A / B / C family: how the editors are made

The editors of the earlier Virus models share one definition, `js/devices/defs/access-virus-abc.js`
(`abcModel()`), and differ in the tables read from each model's own operating system
(`access-virus-<os>-os.js`, written by `tools/virus/abc_tables.py`). No unit was connected: each model's editor
is checked against its own OS run in an emulator ("Emulator check" below, 2026-11-30).

| Model | OS used | Device file | Doc |
|---|---|---|---|
| Virus b (desktop) | B OS 4.9 (T build 049 = the VB_490T flash dump) | `access-virus-b.js` | [access-virus-b.md](access-virus-b.md) |
| Virus kb | B OS 4.9 (boot text "VIRUS kb") | `access-virus-kb.js` | [access-virus-kb.md](access-virus-kb.md) |
| Virus Indigo | B OS 4.9 (boot text "VIRUS Indigo") | `access-virus-indigo.js` | [access-virus-indigo.md](access-virus-indigo.md) |
| Virus Rack | Rack Classic OS 2.1 build 071 (its own OS; the Rack XL's OS was made from it) | `access-virus-rack.js` | [access-virus-rack.md](access-virus-rack.md) |
| Virus Classic | Classic OS 4.9 build 061 | `access-virus-classic.js` | [access-virus-classic.md](access-virus-classic.md) |
| Virus C | C OS 6.6 (flash dump am29f040b_6v6) | `access-virus-c.js` | [access-virus-c.md](access-virus-c.md) |
| Virus KC | C OS 6.6 (boot text "V I R U S    K C") | `access-virus-kc.js` | [access-virus-kc.md](access-virus-kc.md) |
| Virus Indigo 2 | C OS 6.6 (boot text "I n d i g o  2") | `access-virus-indigo2.js` | [access-virus-indigo2.md](access-virus-indigo2.md) |
| Virus Rack XL | Rack XL OS 6.5 build 079 (the Rack Classic code with the analog filter; 6.0 build 076 compared) | `access-virus-rack-xl.js` | [access-virus-rack-xl.md](access-virus-rack-xl.md) |
| Virus A | A OS 2.8 (update Virus_A_Series_OS280) | `access-virus-a.js` | [access-virus-a.md](access-virus-a.md) |

## Firmware

- Flash dumps (am29f040b, 512 KB): Virus B OS 4.9 (`re/virus/b/flash`), Virus C OS 5.5 and 6.6
  (`re/virus/c/flash55`, `flash66`).
- OS updates as standard MIDI files (A 2.80, B 4.9 S / T, Classic 4.9 x061, C 6.5 x352, Rack XL
  6.5 x79 and 6.0 x76, Rack Classic 2.10 x071 S / T and 2.00), unpacked to `re/virus/upd/` and decoded with `re/virus/old/osupd.py`: messages
  `F0 00 20 33 01 kk bb ss <128 nibbles, low nibble first> cs F7` carry 64 bytes at block bb
  (256 bytes) quarter ss of the current 32 KB segment, `kk 7F nn 7F` starts segment nn; kk is the
  model's update id (50 A, 51 B "S", 53 B "T", 57 C, 58 Rack XL, 59 Classic, 52 Rack "S", 54 Rack "T", 56 the Rack's
  second file). The decoded B T image
  equals the flash dump byte for byte. Images: `re/virus/upd/bin/*.bin`, first 64 KB in
  `re/virus/hosts/`.
- The readmes name the models of each OS: B 4.9 for the Virus b, kb and Indigo (the S and T
  versions are two hardware revisions, "no quality or performance difference"); C 6.5 for the
  Virus c, kc and Indigo-2; the Classic and the Rack XL have their own builds; A 2.8 for the Virus A; OSR 2.10 for
  the Virus rack classic.

## Host OS

The host is an 8051 driving a 2 x 16 LCD (HD44780 on port 1); 0000-7FFF is fixed code, 8000-FFFF a
32 KB bank of the flash chosen by SFR F8 bits 4-7 (B 4.9: 2AC6). It receives MIDI on its serial port and parses the
SysEx itself ("Emulator check"); the sound engine runs on the DSP (56300 code in the flash from bank 3, loaded through
the host port at boot, B 4.9 41EF), which also sends the MIDI out bytes back to the host.

What the tables come from (addresses of B 4.9; the Classic's build is the same code with everything
from 2A3C on moved by -44h; the C OS 6.6 is reorganised: 18 edit-mode tables, its own reader and knob
dispatch, see [access-virus-c.md](access-virus-c.md)):

- Edit menus: three tables of 24-byte records in bank 2 (8000, 96F9, AE82), one per play mode
  (Single, Multi Single, Multi: page C 122, read from 7F02 by 2A52). Record bytes: 3 kind, 5/6 page and
  index of the parameter, 7/8 a second parameter, 0B/0C the range, 0F the value the OS resets to
  (Value + / - together, 56DC), 11 the layout, 12 the display type (83 routines, jump table 1881),
  13 the title (16-byte texts at DB66), 14 the label (16-byte texts at E086), 17 AAh. The loader is
  40D2, the item display 1164.
- Panel knobs: handler table 2688 (32 knobs, dispatch 267A); each handler picks the parameter by the
  panel state (sound byte 4 bits, 2F0E) and stores display type, short name (12-byte texts at 8BC8),
  page and index for the knob display 130B. Knob names: CADB.
- Parameter reader 65ED (part 53h, page 54h, index 55h -> 56h): per index a handler (jump table 7724,
  three pages of 128): page A / B from the part's edit buffer (single mode at 0000, part p at
  (p + 2) x 100h), the performance controllers from the controller table (page A 1-16, 64-66), the
  remapped destination lists (B 65, 68, 70, 73, 75, 77, 79, 81 through A414; B 62 / 63 and C 112 /
  113 through A514: the alphabetical lists of OS 4.07), page C multi parameters from the multi at
  1200 (common bytes at 1200 + index, part rows 1220 + 10h x (index - 32) + part, part bits 12F0 + part),
  global ones from 2400 + index, and a few from the DSP (A 0, A 32, A 123, C 0, 1, 14, 30, 127).
- Page A names per index: the definable MIDI list (15-byte records "name ... number" at AF22).

`tools/virus/abc_host.py` runs that code in the 8051 emulator of `tools/alesis/i8051.py`: for every
menu record the loader once, then the item display for each stored value 0-127, with only the leaf
routines that fetch a stored byte hooked (so the remapping and the special handlers run as on the
unit) and the LCD routines captured; for every knob the handler in each panel state, then the knob
display. The text a display prints after the label is the value's screen text. The tables keep the
range and texts of the record shown in single mode first (some multi-mode records print the part's
bank and program instead of a title).

## SysEx

| Message | Meaning |
|---|---|
| `10 bb pp <256> cs` | single: page A (0-127) and page B (128-255); bb 0 = edit buffer (pp 40 single mode, 0-15 part), 1-2 RAM A-B; banks 3 on (ROM) are refused |
| `11 bb pp <256> cs` | multi: bb 0 = edit buffer (pp 7F), 1 = RAM multis 0-127; common bytes = page C index, part p of page C ci at 32 + 16 (ci - 32) + p, part switches C 72-78 = bits 0-6 of byte 240 + p |
| `12 01 66 <256> cs` | global settings: byte i = page C index i (the host's 2400h + i). The receiver takes bank byte 01 only (B 4.9 2393) and checks every byte against a min / max table (bank 1 8100h: lo <= v < hi) |
| `30 bb pp` | single: bb 0 with pp 40 or 0-15 (edit buffers), bb 1 to the bank count (8; the A 4) with pp 0-127 |
| `31 bb pp` | multi: bb 0 (edit buffer, answered 11 00 pp) or 1 (RAM multi pp) |
| `32 bb` / `33 01` | a single bank (128 dumps) / the 128 RAM multis |
| `34` | arrangement: the multi edit buffer (11 00 7F) and the singles of its enabled parts (10 00 p; part enable = bit 0 of byte 240 + p) |
| `35` | the global settings (answered 12 01 66) |
| `36` / `37` | everything (the OS's TOTAL dump: edit buffer, RAM banks, multis, global) / the edit buffer as controllers (through the DSP); the editor uses neither |
| `70 / 71 / 72 pp ii vv` | parameter of page A / B / C, part pp (40 single mode, 7F the current part) |

cs = (sum of dd .. the last data byte) & 7F; a bad checksum shows a message and the dump is still taken (B 4.9 20BB).
The dump layouts are also those of the dumps Access shipped with the updates (`ABM.mid` of the B and the C, the C's
"Analog Filter Sounds.syx", `re/virus/dumps/`).

## Single page

Every page A / B byte with a menu record or a panel knob is a parameter with the screen's label (the
menu title as its group), range and value texts; selections are dropdowns, amounts knobs showing the
screen's text. Knob-only parameters (cutoff, resonance, envelopes, oscillator shape / wave / pulse
width, detune, FM, mixer) use the definable list's page A name and the knob's display. Sound
parameters set with panel buttons and shown by LEDs only (sync, filter modes, routing, LFO envelope
modes) use the definable list's names and the value names of Access's documentation. Bytes no screen
shows are read-only entries saying what the reader does with them (performance controllers, the
DSP, nothing). Page A 0 is the sound format (6 in B sounds, 7 in C sounds); in a B / Classic sound
page A 4 holds the panel selections the knob handlers test (filter select bits 0-1, Osc 1 / Osc 2
knob Wave or Pulse Width bits 5 / 6).

## Emulator check (2026-11-30): the receiver run against the editor's messages

**Where the receiver is.** The SysEx receiver of the A / B / C is the host OS's, not the DSP's: MIDI In is the 8051's
serial port (B 4.9: interrupt 0023h -> 60FC stores each byte in a ring at XRAM 3000h-37FFh), the main loop's parser
1AE1 takes the bytes (status dispatch 1AB0, SysEx states through 1A28: header 1F13-1F2B, device ID 1F3F against XRAM
245Dh or 10h omni, commands 1F62), the dump states store into the edit buffers / RAM pages, and the requests set XRAM
7F30 for the dump sender 615B. The same dispatch is in every OS (A 2.8 5533, B 4.9 1F62, Classic 1F4C, C 6.6 2C23,
Rack XL 248F, Rack Classic 2.1 248F). gearmulator's source agrees (Osirus, `re/virusabc/gearmulator`, fetched 2026-11-30, nothing of it run):
its `virusLib/microcontroller.cpp` is a C++ stand-in for this host code and answers the SysEx itself; the DSP only gets
presets and parameter changes from the host and sends MIDI out back to it. So the firmware's own receiver is the 8051
code, and it runs in an emulator here; no DSP emulator is needed for it.

**The emulator** (`tools/virus/abc/`): `i8051.mjs` an 8051 / 80C535 core (every instruction with its cycles, the four
interrupt levels, timers 0-2, serial port 0 at 31250 baud from the 12 MHz clock); `board.mjs` the host board read from
the OS code (code 0000-7FFF fixed, 8000-FFFF the 32 KB flash page P5 bits 4-7 select; XRAM 0000-7FFF RAM, 8000-FFFF a
RAM page by the same bits (RAM A = page A, RAM B = page B, RAM multis = page 9); the DSP's host port HI08 at XRAM
0400-0407 while P3.3 is low (ICR bit 5 swaps the byte order, address 7 completes a word), its request line on P3.2 /
INT0; the HD44780 LCD on port 1); `emu.mjs` the flash images (first + second file of each OS update = the flash dumps
byte for byte), boot from reset, the factory sounds loaded by the OS's own LOAD ... FACTORY-SOUNDS routines (B 4.9
50EF / 50F6 / 50FD: RAM multis from flash 48000h, RAM A from 50000h = ROM C, RAM B from 58000h = ROM D), a snapshot per
model; `check_editor.mjs` the editor's own functions against it; `probe.mjs` every value of every parameter;
`rx_tables.mjs` writes what the probes found to `js/devices/defs/access-virus-abc-rx.js`.

**The DSP stand-in.** The host talks to the DSP in words: commands with ICR 31h (F4 75 55 then 10 pp 00 / 11 60 00 a
preset to load, 22 66 00 / 23 66 00 a single / multi to bring to the current format, 56h words each, answered F4 F4 F4
"nothing to change" or F4 xx F4 and the updated words; 20 01 then MIDI bytes packed three a word up to F4 F4 75 55 20 00:
MIDI out; F4 F4 7x pp ii vv a parameter change), MIDI bytes it passes on with ICR 39h. The stand-in answers F4 F4 F4 to
every preset and gives the MIDI-out bytes back one a word, which the host's INT0 routine (429A) writes to its serial
port: so every answer the checks read is built and sent by the host OS. The same protocol is in gearmulator
(`microcontroller.cpp` sends F47555 + 10/11 presets and F4F4 7x parameter words; `hdi08TxParser.cpp` takes F4F4F4 /
F400F4 + preset and the A / B / C MIDI out as one byte a word). It plays no sound and changes no preset format: a sound of
an older format sent to these models is not converted here.

Run it (the images are local, not in git; `re/virusabc/flash/<os>_second.bin` are the update's second files decoded
with `python -I re/virus/old/osupd.py "<update>/OS/<second>.mid" re/virusabc/flash/<os>_second.bin`):

    node tools/virus/abc/check_editor.mjs [--quick] [a28 b49 classic c66 rxl rackc]
    node tools/virus/abc/probe.mjs --json re/virusabc/probe/probe.json    (every value of every parameter, global dumps)
    node tools/virus/abc/probe.mjs --find re/virusabc/probe               (which message edits each multi byte)
    node tools/virus/abc/rx_tables.mjs re/virusabc/probe                  (-> js/devices/defs/access-virus-abc-rx.js)

**What was checked** (`node tools/virus/abc/check_editor.mjs [--quick] a28 b49 classic c66 rxl rackc`; tests/access-virus-abc-emu.test.js
runs the quick plan, skipped without the firmware), each model on its own OS (A 2.8, B 4.9 T (b, kb, Indigo), Classic 4.9
x061, C 6.6 (C, KC, Indigo 2), Rack XL 6.5 x079, Rack Classic 2.1 x071 (2026-12-01)); validated in an emulator of its OS,
not on hardware:
- every request the editor offers, answered as its fetch functions take it (single and part edit buffers, multi edit
  buffer, arrangement, global, every single bank, the RAM multis);
- the single edit buffer read, every parameter changed and sent whole, read back; every editable parameter as a live
  edit at both ends of its range (`probe.mjs`: every value 0-127), read back: all kept as sent, except the Rack XL's
  and the Rack's switches (Osc 2 sync, LFO 1 / 2 env mode), where they store a 1 as 127;
- the part edit buffers 1 and 16, sent whole and read back;
- every bank read (names and the first and last slot); Store into RAM A and RAM B slots 1 and 128 read back; a dump
  into a ROM bank refused (the single receiver takes bank 0-2 only, B 4.9 2047); Play;
- a RAM multi sent into the edit buffer, the arrangement read, every parameter changed and sent whole, live edits in
  Multi mode, stored into RAM multis 1 and 128 and read back, the 128 names;
- the global settings changed and sent (12 01 66), read back; live edits; Memory Protect;
- the complete dump (Branch Library) taken, each message parsed by its object, sent back after changes, a second dump
  equal to the first (data bytes 1-3, which the Virus writes, left out).

**Found, and what the editor does now:**
- *Bulk Delay.* After each dump it sends, the Virus ignores requests for a while, and the messages of a bank are that
  far apart (B 4.9: the request states refuse while XRAM 7F30 is not FFh; 6182 arms the delay from global C 48 "Bulk
  Delay", at least 4 steps; 5581 counts it down). Measured from the request's last byte: A / B / Classic 17 ms + 24.6 ms
  a step (10, the value after Initialize Global Memory: 263 ms; 127: 3.15 s); Rack XL 49 ms + 30.8 ms a step (10: 357 ms;
  127: 3.96 s); Rack Classic 2.1 17 ms sooner (32 ms + 30.8 ms a step); the C 6.6 497 ms whatever C 48 holds (it has no
  menu for it). The editor waits out the delay it knows
  (C 48 read with the global settings) after each request and asks once more when nothing came; the complete dump's
  steps end half a second after the longest delay without an answer instead of counting answers.
- *Global dump.* The receiver takes `12 01 xx` only (bank byte 01); the editor sent `12 00 00`, which every model ignored.
  It now sends `12 01 66`, the header the Virus itself uses. After a global dump the Virus misses what arrives for up to
  a second (B 4.9 23EF -> 0349), so the complete dump records the global last.
- *Global settings over MIDI* (`access-virus-abc-rx.js`, from the probes): some settings no parameter change sets, only
  the whole dump (B: LED blink repeat, store bank, buttons, program-select category, pure tuning, MIDI dump TX, knob
  mode, LCD contrast; they are sent with the Global page's Send to Virus); some neither (B: C 3, knob display, C 109,
  soft thru: read only); some keep a smaller range than the menu offers (B: Def 1 / 2 global 0-99, clock RX 0-1).
  The A takes knob display as a step number and stores 0 / 33 / 77 / 127.
- *Multi edits* reach the Virus in Multi and Multi Single mode only (single mode ignores 72 for the multi). The tempo is
  page B 16, the delay page A 112-119 and page B 20 (clock) of any part; C 15-24 do nothing. Delay output (multi byte
  22) and the part pan row (C 43) have no message that edits them (C 43 changes the current part only), so they go with
  the whole multi; the B / Classic / Rack XL / Rack part effect send is page A 113 of the part. The editor sends each as its model takes it.
- *Bytes the Virus writes.* Page A 1-3 of a single: 1 / bank / number when it arrives in an edit buffer (the bank
  letter then shows in lower case), 0 / bank / number after a program change, A 1 = 0 when stored into a RAM slot.
  Multi bytes 0-3: format (0 A, 1 B / C), the edited marker, byte 2, the multi number. Shown read only.
- *Virus A arrangement.* The A 2.8 starts the arrangement's singles at the program number of the request before it
  (7F33 not cleared: after 30 00 40 it sends none). The editor asks for the multi edit buffer (31 00 00) first.
- *Memory Protect* (Warn / On) does not stop a SysEx store on any model (only the panel's).
- *Banks and formats.* Virus A: RAM A-B, ROM C-D (the OS counts 4 banks: 30 / 32 for bank 5 unanswered), sound format
  2, 128 RAM multis (33 01 answers 128; multis 1 and 128 stored and read). B / Classic / C / Rack XL / Rack: 8 banks, 128
  multis. The Rack XL's ROM is the C's (its update's second file equals the C's byte for byte; format 7). The Rack's ROM
  C-H is its own factory set (183 of its 768 sounds equal the B 4.9's; format 6), its RAM multis the B 4.9's.

## Open

- A hardware check of every model (none was connected): the emulator covers the host OS; the DSP's own handling
  (sound, converting older sound formats) is the stand-in's.
- The Virus Rack (2026-12-01): built from its own Rack Classic OS 2.1 x071 and checked against it in the emulator
  (access-virus-rack.md); only the hardware check is open, as for the others.

## Firmware references from the editor's former page texts

The page texts were rewritten in plain language (2026-11-27); these details they held are kept here.

- Filter select (page A 4 bits 0-1): the OS reads it at 15F0.

## Name box

Single and multi names: 10 characters, printable ASCII (the name bytes as the editor keeps them, 20h-7Eh), sent with the whole single or multi as Send to Virus sends it (the editor has no checked message for one name character). (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 60)

The Generator page is the generic one (`js/devices/generic/generator.js`, `views/generator.js`); the settings are `virusSingleGenerator` in access-virus-ti2.js, for every Virus single (the TI family and the Snow, the A / B / C family in access-virus-abc.js).
- Parts: the Single page's cards: Common (with unison and punch), Osc 1 (with its wavetable), Osc 2, Osc 3, Osc Mixer (sub, noise, ring and the section), Filter Envelope, Filter 1, Filter 2, Filter Routing, Amp Envelope, Env 3 & 4 (TI), LFO 1-3, Mod Matrix (the assign slots), Velocity & Knobs, Vocoder & Input, Chorus & Phaser, Delay & Reverb, Distortion, EQ & Filters (the other effects), Arpeggiator (with the user pattern); the name.
- Left alone: the categories and the soft knob names (labels), the panel selections, the surround / second output balance (where the sound goes), the Backup values (what the panel's on / off keys bring back), the reserved and kept bytes.
- Sending: into the edit buffer chosen at Edit buffer (single mode or a part), as Send to Virus does: the whole single once, then each change as its parameter message when that is quicker (each waits the 20 ms pause), else the whole single (`shorter: 'time'`).
- Checked in the emulator of its host OS (`node tools/virus/gen_check.mjs a28 b49 classic c66 rxl rackc`): 11 generated singles (random, mix, mutate, patch maker, four morph steps, a pad move) sent whole, then each as the page sends it after the one before: the edit buffer read back equal after each.
- Speed (Node, this PC): a brood of 16 about 10 ms, a morph step about 1 ms.
