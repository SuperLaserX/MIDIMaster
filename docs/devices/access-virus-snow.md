# Access Virus TI Snow

The Snow (2008) is the Virus TI sound engine in a small desktop unit with its own host OS build. The editor
(`js/devices/defs/access-virus-snow.js`) uses the TI editor's single, multi page layout and messages
(`access-virus-ti2.js`, documented in `access-virus-ti2.md`) with the Snow's own tables:
`access-virus-snow-fw.js` (Virus Control's Snow description: `python -I tools/virus/vc_xml.py <dll>
re/virus/snow/snow.json "Virus TI Snow"`, then `python -I tools/virus/gen_fw.py re/virus/snow/snow.json
js/devices/defs/access-virus-snow-fw.js`) and `access-virus-snow-os.js` (`python -I tools/virus/os_tables.py snow`).

**No Snow was connected: nothing here is checked on a unit.** Everything is from the firmware (the Snow host OS in
the Virus TI Software Suite 5.1.7, `vti_snow.bin`; host banks in `re/virusti/fw/snowhost/`, Ghidra project
`re/virus/ghidra_snow`, `sh re/virus/snow/gh.sh BANK OUT lin:A:B`) and the Snow's parameter reference manual
(`re/virus/snow/pdf/snow_ref.txt`). **Validated in an emulator of its OS, not on hardware** (2026-11-30, queue row 13):
the Snow's own host OS runs in an emulator of its uPSD3212 board and every function of the editor was checked against
it (see "Emulator check").

## What differs from the TI (firmware evidence)

| What | Snow | Where |
|---|---|---|
| Single | the TI's 512 bytes; the OS parameter table (bank 2 8701), display lists (banks 10-13) and reordering tables are the TI2's byte for byte | `re/virus/snow/p5/probe2.py` |
| Value-list table | bank 1 D19D (TI2 D720), same content | `find_tbl.py`, `os_tables.py` `VALUE_LISTS` |
| Range routines | bank 2 BB19 (TI2 BB6D); they call 01C5 / 0180 where the TI2 calls 0826 / 012A, and test bit 14h where the TI2 tests 13h | `os_tables.py` `RANGES`, `GET_PARAM`, `BANK_COUNT`, `USB_BIT` |
| Output selects | internal parameters 035D / 035F (part output, lists 119 / 121, reordering tables 6 / 7) and 0441 (surround output, list 117, table 4) where the TI2 has 035C / 035E / 0440: the screen lists Out 1, USB 1-3, then the greyed Out 2 / Out 3 (stored values 0-2, 9-17, 3-8); a part offers 12 positions (3 without USB audio, 9 with Virus Control's third USB pair off) | `access-virus-snow-os.js` `PARAM` |
| LED Mode | 5 values (Lfo, Ext Inputs, Auto, Output1, Output2); Virus Control offers 7 | range routine |
| Parts | 4: single dumps and parameter messages to parts 4-15 are refused (352E `CJNE R7,#04`; request slot check 46BF) | receiver |
| Single banks | banks of 64 named RAM 1-8 and ROM 1-8 (display list 68); SysEx keeps banks of 128: bank 1 = RAM 1 + RAM 2 (slots 0-63 / 64-127), 4 = RAM 7 + 8, 5-8 = ROM 1+2 ... 7+8. The slot address routine 5A52: memory bank 2 + 2 x (bank - 1) + slot / 64, 512 bytes a slot. The OS's own dump menu (list 79): Single Buffer, RAM 1+2, RAM 3+4, RAM 5+6, RAM 7+8, Controller Dump, Arrangement, Multis | 5A52, 3673, 4597 |
| ROM | 512 singles (sections P064-P071, 64 each, format 8): SysEx banks 5-8 | `re/virusti/fw/snow_sections.txt` |
| Multis | 64; each holds its 4 part singles (memory banks 0A-0D: 16 multis a bank, 2 KB of singles each; the factory multis are S010-S014 of the image) | 5A91 |

## SysEx (the TI's family: F0 00 20 33 01 dd cc ... F7)

| Message | Snow |
|---|---|
| 30 bb pp | single request: bb 0 (pp 40 single mode, 0-3 a part, 7F the current part), 1-4 RAM, 5-8 ROM (any pp 0-127), 20h + m (multi m, pp 0-3) |
| 31 bb pp | multi request: 00 = the edit buffer (answer 11 00 7F), 01 mm, or 20h + m (answer 11 01 m) |
| 32 bb | single bank request: 128 singles for bb 1-8, the 4 part singles for 20h + m |
| 33 01 | the 64 multis (11 01 00-3F); other banks are refused (receiver state 37: 3AF0) |
| 34 bb | bb 00: the multi edit buffer and the singles of its **enabled** parts (11 00 7F, 10 00 pp; the part check 0076 tests Part enable, so a part switched off is left out: the editor reads those with 30 00 pp); bb 20h + m: multi m with its 4 singles (11 01 m, 10 (20h + m) 00-03) (state 38: 3AFC, kinds 3C64) |
| 38 tt kk / 13 tt kk | remote template tt (0-31), record kk 1-31 (5EC8 refuses 0) or 20h for the name; see "Remote templates" |
| 10 bb pp | single: bb 0 into an edit buffer (40, 0-3), 1-4 store into RAM (any slot), 20h + m store as part pp (0-3) of multi m (receiver 34FF, store 366D; MIDI Dump RX: Enable stores where the dump says, Force To Bank A+B ... G+H (2-5) store bank 1-4 dumps into that pair, To Edit Buffer (6) into the edit buffer, Verify (7) compares) |
| 11 bb pp | multi: 00 7F the edit buffer; 32h mm stores multi mm (0-63); bank 1 is always refused (3791) |
| 70 71 6E 6F, 72, 73 | parameters as on the TI (parts 0-3 and 40) |

The OS sends 11 32 m followed by the 4 singles 10 (20h + m) pp from its own "Multis" dump (kind 3 continuing
through banks 20h-5Fh, 3D64): the editor's multi store sends the same messages.

## The editor

- Single page: as the TI; the edit buffer is single mode or one of the 4 parts. Slots: RAM 1-8 and ROM 1-8 of 64;
  reading a bank's names asks for its SysEx bank of 128 (both halves arrive) and shows this half.
- Multi page: the 256-byte multi plus its 4 part singles (2304 bytes). Get from device = 34 00 (and 30 00 pp for the
  parts it leaves out because they are switched off); a slot = 34 20h + m; store = 11 32 m and the 4 singles; Send to
  Virus = 11 00 7F and 10 00 00-03. MIDI channels page with 4 parts. The places of parts 5-16 in the multi bytes are
  read-only reserved entries.
- Global page: Virus Control's Snow globals with the Snow's ranges (sent only: no global request). Page F 10-12 are
  labelled "Soft knob 1-3 value" (they move the VALUE knobs' destinations; the OS stores nothing, handler 1433), 58-60
  (USB cable numbers) say that the Snow keeps them only in USB MIDI mode (handler A828; over DIN it keeps 1).
- Remote templates page (object `setup`): the 32 templates, name, channel switch and records 1-31 (see "Remote
  templates"); Get from device, Edit record, Rename, Import .vrt, Write to the Virus; the complete dump reads all of them.
- Translator (`access-virus-snow-translate.js`): singles as the TI2 (exact within the TI family); multis with 4 parts,
  exact between Snows through `extra`.
- USB and DIN: as the TI (access-virus-ti2.md, "DIN and USB"): the same `def.link` (`TI_CONNECTION`), needs and DIN
  warning (with "play mode not Remote": the Snow has the play mode MIDI REMOTE too). The Snow's host build routes MIDI
  the same way: USB MIDI mode is bit 25h (set by the global 82 "USB MidiPort active" handler at bank 2 A839, cleared
  at 12E5 / 61F3); while it is set the MIDI In receive (2A5D) passes the socket's bytes to USB instead of the synth, and
  the Virus answers over USB; while it is clear everything works through a MIDI interface on the MIDI In / Out
  sockets. Reproduced in the emulated OS ("Emulator check", routing).

**Multi part Bank** (2026-11-30): internal 0353 shows list 67 (RAM-A ... ROM-Z) as the value table says, with the
range routine's last value min(global 68, 26) + 3; the Snow's start-up (bank 1 481E) sets global 68 to 4 and then to
the number of ROM banks holding sounds if fewer, so the list is RAM-A ... RAM-D, ROM-A ... ROM-D: the SysEx banks
1-8 of 128, each two of the screen's banks of 64 (RAM-A = RAM 1 + RAM 2). The parameter reference manual says the
same for Multi Patch: "Bank A to Z", "Program 0 to 127". The editor offers those 8 with what each holds.

## Checked from the images (2026-11-30, queue row 10)

Details and tools: `access-virus-ti-models.md` and `re/virusti/models/`. Nothing of this was run on a Snow.

- **Its image.** The Software Suite 5.1.7 package holds one Snow image, `vti_snow.bin`; its updater gives it to every
  unit whose USB product name is "Virus TI Snow" (generation 1, FUN_0040aa40) and lists the Snow with 4 parts and 4
  ROM banks where the TI and TI2 have 16 and 26. The host bank files the tools read (`re/virusti/fw/snowhost`) equal
  the package's sections.
- **Its own build.** Against the TI2's host OS, 116 660 of 458 752 bytes differ; F004, F005 and the display texts
  (F010-F013) are identical; build number 261 and text "5.1.7.00" as the TI2. DSP and USB controller code differ
  (same USB IDs 133E:0815, so the same driver and port names "Virus TI Synth" / "Virus TI MIDI"). Of the TI2's seven
  recorded code reads only the bank 2 parameter table (8000) is also in the Snow image.
- **OS tables.** `python -I tools/virus/os_tables.py snow` regenerates `access-virus-snow-os.js` and
  `re/virus/snow/os_vs_vc.txt` identically.
- **ROM.** 4 SysEx banks of 128 (sections P064-P071, format 8), equal to the Suite's `BackupTISnowROMA`-`D` byte for
  byte, no erased slot; the start-up count (bank 1 481E) gives min(banks before the first erased slot, 4) = 4: the
  editor's ROM 1-8 of 64 = SysEx banks 5-8.
- **Tests.** `tests/access-virus-snow.test.js` and `tests/access-virus-ti-link.test.js` pass.

Not shown from the images alone: the receiver against the editor's messages; done in the emulator (next section). The
format 8 conversion of its ROM sounds stays the TI's in the editor (the conversion runs in the DSP program, which the
emulator does not run; the edit buffers of the emulated unit hold what arrives).

## Emulator check (2026-11-30, queue row 13): the Snow's OS against the editor

**The emulator** (`tools/virus/snow/`; validated in an emulator of its OS, not on hardware):
- `upsd.mjs`: the uPSD3212 (the 8051 core of `tools/virus/abc/i8051.mjs` with the uPSD321x interrupts: INT0, timers
  0-2 (8052 timer 2), UART0 0023, I2C 0043, UART1 004B; IE / IP and IEA / IPA; two priority levels; UART1 in mode 2 with
  the 9th bit). Clock 24 MHz (timer 1 reload FCh gives 31250 baud with SMOD; 0.5 us machine cycles).
- `board.mjs`: memory as the OS uses it: code 0000-7FFF = section F000; code 8000-FFFF = image section p for PSD page
  register value p (XRAM 02E0 bits 0-6, routine 5471): 1-13 the host banks, 20-35 the DSP program, 60-61 the USB
  controller's code, 64-71 the ROM sounds (read with MOVC, 5AB5). XRAM 0000-7FFF RAM with the DSP host ports at
  0000-0007 / 0100-0107, the PSD registers 0200-02FF, the panel at 20xx while P3.4 is low; XRAM 8000-FFFF = data page
  p: 2-9 RAM single banks (S002-S009), 0Ah-0Dh the multis' singles, 0Eh the multis (S014), 0Fh the remote templates.
  Stand-ins: the DSP (takes the words, answers nothing; the host does not wait on it after loading its program), the
  A/D converter (8 knobs through P4.0-P4.2, constant), the USB controller (loads its firmware from the host over I2C:
  taken as read at 1AD5; sends 55h after its reset, 0308 bit 7; 4-byte USB-MIDI packets with the per-byte P1.1 / P1.0
  handshakes of the UART1 routines 2AA5 / 2B3F). Code page 3Fh (section F063, not in the image) reads 0 at 8000 so the
  start-up (4CB1) does not enter the update code. The boot code (not in the image) is taken to set UART0 to mode 1.
- `emu.mjs`: boot from reset (12 s: the USB controller started, the DSP program loaded from code pages 20-35, the
  globals initialised as on a first start), a program change loads RAM 1 01 into the edit buffer, snapshot.
  `exchange()` plays MIDI into the MIDI In at 31250 baud and returns the MIDI Out; `usbExchange()` sends USB-MIDI
  events on a cable and returns what goes to the computer.
- `check_editor.mjs`: the editor's own functions (fetch, sendAll, sendParam, slots, fullDump, the template page) through
  a fake MIDI client answered by the emulated OS. `node tools/virus/snow/check_editor.mjs` (full plan, about 25 min),
  `--quick`, `--only=requests,single,banks,multi,global,templates,routing,dump`. `tests/access-virus-snow-emu.test.js`
  runs the quick plan (skipped without the image sections in `re/virusti/fw/snow`). Outputs: `re/virusti/snowemu/`.

**What was checked** (over the MIDI In / Out sockets with USB MIDI mode off; the parser is one for every source):
- every request the editor offers, answered as its fetch functions read it (edit buffers, parts 1-4, multi edit buffer,
  34 00, the 8 SysEx banks of 128, the 64 multis, the 32 template names); part 5 unanswered;
- the single edit buffer and the 4 part buffers: every parameter changed, sent whole, read back; all 374 editable
  parameters as live edits at both ends of their ranges, single mode and part 4, read back; Play;
- all 16 banks of 64: names (the pair arrives, the half shown), first and last slot; Store into the first and last slot
  of RAM 1-8, read back (byte 1 set to 0 by the Snow); a dump into a ROM bank refused;
- multis: a stored multi with its singles into the edit buffers and read back by Get from device; every multi
  parameter and the 4 singles changed and sent whole; all 70 multi parameters as live edits at both ends; Store into
  multis 1 and 64 with their singles, read back; the 64 names;
- globals (no global request): every setting at both ends written into the OS's global memory (XRAM 0400 + index,
  where its handler stores page F index i; device ID, Receive Dump, USB MidiPort active and play mode each on a fresh
  unit); Memory Protect against a store;
- remote templates 0 and 31: name, channel switch and every record (name, range, byte 11, MIDI string) written with
  13 tt kk and read back; record 0 not answered as a knob record;
- routing: with USB MIDI mode off a request on cable 1 is answered at the MIDI Out socket; after "USB MidiPort active"
  Yes it is answered on cable 1 and the MIDI In goes to the computer on cable 0 unanswered; the short form F0 30 00 40
  F7 is taken; in the play mode MIDI REMOTE cable 1 is ignored;
- the complete dump (Branch Library): every step, each message parsed by its object; the unit changed, the dump sent
  back, a second dump equal to the first (bytes the Snow writes itself and checksums left out).

**Found and fixed:**
- 34 00 sends only the singles of enabled parts (0076 tests Part enable): Get from device then filled the switched-off
  parts with init singles and Send to Virus overwrote them. The editor now reads those parts with 30 00 pp.
- A multi that arrives in the edit buffer (11 00 7F) gets the parts' Bank and Patch (bytes 32-35, 48-51) set to 0 by
  the Snow (its singles come from SysEx); noted on the Multi page.
- Memory Protect (Enabled) does not stop a SysEx store (as on the A / B / C); the simulator and slot notes no longer
  say it does.
- Globals: 10-12 are soft knob movements, not settings; 58-60 kept only in USB MIDI mode (labels and help).
- The Snow has the play mode MIDI REMOTE (it sets USB MIDI mode and drops cable 1): the DIN warning names it again.
- Remote templates page added (next section); the complete dump reads the 1024 template records.
- Complete dump: it now reads the multi edit buffer and the 4 part buffers one by one (34 00 left out switched-off
  parts). Sent back, its multis (11 01 m, as the Snow sends them) were refused (bank 1, 3791): the definition's
  `rewriteOnSend` (the Branch Library's send-back hook) sends them as the store 11 32 m. (The TI2 editor's send-back
  has the same question for multis 1-16, which the TI takes only as 11 32 m; not checked here.)

**Limits of the emulator:** the DSP and the panel are stand-ins (no sound, no format conversion by the DSP program, no
display); the USB controller's firmware is not run: its stand-in is exact for requests and answers, but long messages
sent into the host at full USB pace sometimes arrive damaged in the emulator (the editor checks therefore run over the
DIN path; on the TI2 unit the same messages went over USB byte for byte).

## Remote templates

The Snow keeps the TI's 32 remote templates of 32 records of 32 bytes (data page 0Fh, 8000 + 400h x template + 20h x
record: 5EC8 / 5EF7), with one difference: the **name is in record 0** (the TI keeps it in record 16).
- 38 tt 20 / 13 tt 20: record 0's first 17 bytes as they are: the name (16 characters) and byte 16, the channel switch
  (read at 5FB5 when a template is chosen: 1 = channel messages of the strings go out on the global Remote Channel).
- 38 tt kk / 13 tt kk, kk 1-31: the knob record (name 10 bytes, then 22 bytes as nibbles: value range (the TI's knob
  range table, identical in the Snow OS), byte 11 (not read), the MIDI string (FFh the knob's value, FEh ends it)).
  5EC8 refuses record 0 (no answer to 38 tt 00).
- The OS's table of initial records is in bank 7 at B997 (the TI's: "Remote 20" ... "Remote 3F", CC 20h + k); the
  emulated unit's template memory was not initialised by the start-up (it holds what the flash holds).

**The Snow's panel knob table** (bank 1; the knob handler 099D, knob number = analog input 0-7, scanned at 144D):
D014 conditions (bank 2 C5C2: terms [internal parameter, range]), D079 the internal parameter, D0DE the function (0 edit
the parameter, 1 Remote record, 2-4 the menu's soft knob assignment, 5-7 soft knob 1-3 by mode; jump table D4AB), D121
the soft knob slot (0, 3-8, kept as knob state byte 4), D159 the name (display list 45). Decoded: knob 0 Master Volume,
1 / 2 / 4 the three VALUE knobs (soft knobs 1-3; in MIDI REMOTE knob 1 edits Part Volume), 5 Filter 1 Cutoff (Vocoder
Center Frequency), 6 Filter 1 Resonance (Filter 1+2 Resonance), 3 and 7 nothing. **No entry selects function 1**, the
TI's "send record k of the Remote Patch template" (0C1B), which the TI2's table selects in its Remote screen: in the
emulated OS every record set to a CC string and every knob turned, in the play modes Single and MIDI REMOTE, sent
nothing. The Remote screen's display routines show the names of records 1, 2 and 4 (bank 2 B203 / B208 / B20D, display
types 96-98), the records of the VALUE knobs. So the editor's page shows records 1, 2, 4 as "VALUE 1-3" and the others
as "Record n", and says that the Snow's own knobs do not send the strings (Virus Control and a TI read the same data).

## Open

- A check on a Snow (none connected): over USB with Virus Control's drivers, DIN with an interface.
- Patch numbers within a bank are shown 01-64 (not seen on the Snow's screen).
- What the Snow's MIDI REMOTE mode does with the template records beyond showing three names (the firmware has no knob
  entry that sends them).

## Name box

Single and multi names: 10 characters, printable ASCII (the name bytes as the editor keeps them, 20h-7Eh), sent with the whole single, or the multi with its 4 part singles as Send to Virus sends it (the editor has no checked message for one name character). Remote template name: 16 characters, printable ASCII, written with Write to the Virus (Rename template... removed). (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 60)

The Virus single's Generator settings (`virusSingleGenerator` in access-virus-ti2.js; see access-virus-ti2.md): the Single page's cards as parts, the labels, panel selections, output balance, Backup values and kept bytes left alone, the whole single once and then the changes when quicker. Checked in the emulator of its OS (`node tools/virus/gen_check.mjs snow`): 11 generated singles sent whole, then each as the page sends it after the one before: read back equal after each.
