# Access Virus TI family: the models sharing the TI2 editor

The Virus TI (2004) and Virus TI2 (2009) come as Desktop, Keyboard (61 keys) and Polar (37 keys). The editor for
all six is the TI2 editor (`js/devices/defs/access-virus-ti2.js`, documented in `access-virus-ti2.md`), checked on
the user's TI2 Desktop. The other five are thin files (`access-virus-ti-desktop.js`, `-ti-keyboard.js`,
`-ti-polar.js`, `-ti2-keyboard.js`, `-ti2-polar.js`) made with `tiModel()`, which changes only the name and the
note on what was checked. The Snow runs its own host OS and has its own device (`access-virus-snow.md`).

Everything below was checked from the firmware on 2026-11-30 (queue row 10); nothing was sent to the TI2. Tools and
outputs: `re/virusti/models/` (listed at the end).

## Which image each unit runs

The only Virus TI firmware in the collection is the Virus TI Software Suite 5.1.7.00
(`z:\firmwares\Virus TI Software Suite 5.1.7.00 64-bit (1).msi`, unpacked in `z:\firmwares\VirusTI2\`).
Its `firmware_bin` (`firmware_bin64` is the same file) is an IFF `FORM`: a `TABL` chunk with 52 file names, then
one chunk per file. Files 44-46 are the three OS images: `vti.bin` (3 083 108 bytes), `vti_2.bin` (3 369 804)
and `vti_snow.bin` (1 900 058). There is no other image: one for the first TI, one for the TI2, one for the Snow.

How the Suite's updater (`firmwareupdater_exe`, 32-bit; headless Ghidra project `re/virusti/models/ghidra_upd`,
`sh re/virusti/models/upd.sh OUT dec:ADDR`) picks the image:

| Step | Function | What it does |
|---|---|---|
| load the package | FUN_0040be10 / FUN_0040c670 | `vti.bin` -> image 0, `vti_snow.bin` -> image 1, `vti_2.bin` (or `vti2.bin`) -> image 2; each section by number (F000 = 80h ... F061 = BDh, P064 = C0h ..., S002 = 2 ...) |
| find the units | FUN_0040ab90 -> FUN_0040aa40 | the generation from the USB product name and the 16-bit version the driver reports (logged as "BIOS"): "Virus TI" with 0100h -> 0 (TI), "Virus TI" with 0300h -> 2 (TI2), "Virus TI Snow" with 0100h -> 1 (Snow); anything else "Unknown Device" |
| name the unit | FUN_0040b100 | reads the unit's device information block (60h bytes at flash 7FFFA0h, else 40FFA0h) and its build at 400009h; the serial number in it (11 bytes, XORed with "BaAd Fo0d !", FUN_0040b9a0) starts with the generation ("D" TI, "E" TI2) and the model ("D" Desktop, "K" Keyboard, "P" Polar, "S"/"T" Snow): only for the names "Virus TI2 Keyboard" etc. |
| update | FUN_0040b790, FUN_004061c0, FUN_004066a0 | the units of generation n get image n: its host / DSP / USB code (sections 80h-BDh, written in pairs, the unit's own device information block copied in) and ROM banks (C0h-FDh) |

So every TI2 (Desktop, Keyboard or Polar) gets `vti_2.bin` and every first TI `vti.bin`; the model letter plays no
part. Its device table (DAT_00435758, 3Ch bytes a generation) gives the TI and the TI2 the same values and the
same Virus Control descriptions (editor.xml, remotedevice.xml ...); the Snow's differ in two of them (16 / 4: the
parts, 26 / 4: the ROM banks) and in its descriptions.

**The user's TI2 Desktop runs `vti_2.bin`.** Request 3B reads the host's code memory (32 bytes an answer). Seven
reads were recorded on the unit (2026-11-25/26, `re/virusti/p2/req38_3b*.syx`): all seven equal `vti_2.bin`, byte
for byte (0000-007F, 1000, 2000 and bank 2 8000). The read at 0000 includes 0009-000A = 02 05, which only
`vti_2.bin` has (`vti.bin`: 02 07; the Snow image differs from 0001 on). (`unitcode.py` -> `unitcode.txt`.)

## The images compared

`re/virusti/models/compare.py` (-> `compare.txt`) reads the package, splits each image into its sections and
compares their data:

| Sections | `vti.bin` (TI) vs `vti_2.bin` (TI2) | `vti_snow.bin` (Snow) vs `vti_2.bin` |
|---|---|---|
| Host OS, 8051 (F000 = code 0000-7FFF, F001-F013 = the banks at 8000-FFFF; 458 752 bytes) | identical except **one byte, 000A** (07 / 05) | another build: 116 660 bytes differ; F004, F005 and F010-F013 (display texts) identical |
| DSP code (F020-F035) | identical | differs |
| USB controller code (F060, F061) | identical | differs (7352 bytes; the same USB IDs 133E:0815) |
| ROM sounds (P sections, 64 singles each) | P064-P115: 26 banks of 128; TI: ROM A-S its own factory sounds (format 8), T-Z 128 singles named "Empty" each; TI2: A-U its sounds (format 9), V-Z "Empty". P120/P121 in both: not sounds | P064-P071: 4 banks of 128 (format 8) |
| Factory RAM banks (S sections) | none in `vti.bin`; S002-S009 in `vti_2.bin` | S002-S014 (singles and multis) |

The host bank files the tools read (`re/virusti/fw/host`, `ti1host`, `snowhost`: F000 + F0nn) were rebuilt from the
package and are equal to it.

ROM banks against the Suite's backup files (`romcmp.py`): `vti.bin` ROM A-S = `BackupTIROMA`-`S` byte for byte;
`vti_2.bin` ROM B-U = `BackupTI2ROMB`-`U` byte for byte, V-Z = `BackupTI2ROMV`-`Z` (all "Empty"), but ROM A is not
`BackupTI2ROMA` (3 of 128 sounds equal: OS 5.1.7 ships another ROM A than the backup file); the Snow's 4 banks =
`BackupTISnowROMA`-`D`.

## The byte at 000A

It sits in the vector area, between the INT0 jump (0003: LJMP 2E80) and the timer 0 jump (000B), as data. 0009-000A
is the OS **build number**, byte 0009 x 128 + byte 000A: 263 in `vti.bin`, 261 in `vti_2.bin` and `vti_snow.bin`;
002E holds the version text "5.1.7.00" in all three.

- **The updater reads it.** FUN_0040ca90 takes the image's build from section F000 offsets 9 and 10, FUN_0040c9c0
  the text from offset 2Eh; FUN_0040b100 reads the unit's from flash 400009h (50h bytes: the build, and the text at
  +25h = 002E). A unit whose build or text differs from its generation's image is updated ("INFO: Device Firmware is
  not current"). The two numbers keep a TI and a TI2 apart; the code is the same.
- **The host OS does not.** No instruction loads 0009 / 000A (no `MOV DPTR,#0009/#000A`, no `MOV DPL`, no generic
  code pointer FF 00 09 / FF 00 0A in code or tables; searched in all 13 banks); the one routine that sums the code
  memory (bank 6 CE5E, at start-up: compared with XRAM 5A99, a new sum clears RAM 1000-11FF and 4F00-7FFF) reads
  0100-7FFF only. Request 3B returns it with any other code address (Virus Control reads versions that way). The
  165 MOVC instructions of the TI2 host (Ghidra listing, `MovcList.java` -> `movc_ti2.txt`): 52 read a table at a
  constant address (none below 0100h), one is MOVC A,@A+PC, 112 read through a computed pointer (parameter and
  display tables, generic pointers).

So on a first TI the editor meets the TI2's code: the receiver, the parameter tables, the transmitter and the USB /
DIN routing that were checked on the TI2 Desktop.

## Model checks at run time

None found in the host OS:
- the model letter is only in the unit's device information block, which the updater reads at flash 7FFFA0h or
  40FFA0h (host bank 1 FFA0-FFFF; the image has FFh there) and copies into the host code it writes; no host
  instruction addresses FFA0-FFFF or 7FA0-7FFF (searched: DPTR, DPH, generic pointers; the start-up sum covers the
  common 7FA0-7FFF);
- the PSD port registers (XRAM 0200-02FF) are read only to change outputs (`MOV DPTR,#02xx` + `MOVX A,@DPTR`: bank 1
  0059, 60B0, 60B8; bank 2 A94F-A986; bank 6 CEA1, CEAC), no model straps;
- the start-up ROM bank count (common 4A8B) is data-driven: internal parameter 68 = the number of ROM banks before the
  first slot whose format byte has bit 7 set (erased flash), at most 32; the range routine (bank 2 C5A6) offers
  min(that, 26) ROM banks. Both TI images fill all 26 banks (every slot format 8 or 9; `romconv.txt`), so both count
  26: RAM-A ... ROM-Z, as the editor offers.

## What the editor uses that could differ by model

| What | TI2 Desktop (checked) | TI2 Keyboard / Polar | TI Desktop / Keyboard / Polar | Snow (own device) |
|---|---|---|---|---|
| Host OS (receiver, transmitter, parameter tables, value lists, ranges) | `vti_2.bin`, checked on the unit | the same image | the same code (000A aside); `os_tables.py ti` re-extracts the TI2's tables from `vti.bin`: identical file (`re/virusti/models/access-virus-ti-os.js` = `access-virus-ti2-os.js` but the header line; the report `os_vs_vc_ti.txt` = `os_vs_vc.txt`) | its own build; `os_tables.py snow` regenerates `access-virus-snow-os.js` identically |
| Parts | 16 | 16 | 16 | 4 |
| Single banks | RAM A-D, ROM A-Z (A-U sounds, V-Z "Empty") | the same | RAM A-D, ROM A-Z (A-S the first TI factory sounds, format 8; T-Z "Empty") | RAM 1-8 and ROM 1-8 of 64 = SysEx banks 1-8 |
| Older ROM formats | format 9, converted on arrival | the same | format 8: the editor's conversion (`upgradeSingle`) gives format 12 for all 3328 ROM singles and equals the TI2 unit's own conversion of three of them, which are `vti.bin` ROM A 0, F 96 and M 118 byte for byte (`re/virusti/p2/t_conv.json`, recorded; `romconv.mjs`) | format 8 (not checked) |
| Multis | 128 RAM multis | the same | the same | 64, each with its 4 singles |
| Remote templates and panel knobs | 32 x 32 records; knob table bank 1 D014 / D3FE / D209 / D614 (`PANEL_KNOBS`) | the same code and table | the same code and table | 32 x 32 records with the name in record 0; its knob table (bank 1 D014 / D079 / D0DE / D121 / D159, 8 knobs) sends no record: the page shows records 1, 2, 4 as the VALUE knobs (`access-virus-snow.md`, "Remote templates") |
| Global settings | Virus Control's one description "Virus TI Desktop/Polar/Keyboard", keyboard settings included | the same | the same | Virus Control's Snow description |
| USB / DIN routing | host bit 24h, USB code F060 / F061 (`access-virus-ti2.md`, "DIN and USB") | the same | the same code | the same scheme in its own build (bit 25h) |
| USB port names | "Virus TI Synth", "Virus TI MIDI": one driver (`vtimidi.inf`, USB\VID_133E&PID_0815&MI_03) | the same | the same | the same |

The front panels differ slightly (the manual: on the TI2 EFFECTS SELECT has an OTHERS position, on the TI and the
Snow the frequency shifter is a page of EDIT FX), but the panel knob table the editor uses is in the shared code.
Keyboard and Polar add keys, wheels and pedals; their global settings are in the shared description and OS.

## Checks run on each image (2026-11-30)

| Check | TI2 (`vti_2.bin`) | TI (`vti.bin`) | Snow (`vti_snow.bin`) |
|---|---|---|---|
| The editor checked on a unit running it (see `access-virus-ti2.md`, "Checked on the unit", phases 1-5) | yes, the user's TI2 Desktop | the same code (byte compare) | no unit; its OS run in an emulator against every function of the editor (`access-virus-snow.md`) |
| Recorded code reads from the unit (3B) | 7 of 7 equal | 6 of 7 (the one at 0000 differs at 000A) | 1 of 7 (the bank 2 table) |
| `os_tables.py` (OS tables -> the editor's `-os.js`) | regenerated: identical | identical to the TI2's | regenerated: identical |
| ROM banks vs the Suite's backups, bank count | 26 (A-U sounds) | 26 (A-S sounds), = `BackupTIROMA`-`S` | 4, = `BackupTISnowROMA`-`D` |
| Recorded format conversions (t_conv) vs the editor | 1 sound (format 9) | 3 sounds of its ROM (format 8) | - |
| Tests (`node --test tests/access-virus-ti2.test.js tests/access-virus-ti-link.test.js tests/access-virus-snow.test.js tests/access-virus-ti2-eq.test.js`) | pass | pass (same objects) | pass |

The TI / TI2 were not emulated (the TI2 was checked on hardware); the Snow's own host OS runs in an emulator of its uPSD3212 board since 2026-11-30 (`tools/virus/snow`, `access-virus-snow.md`, "Emulator check"). None of these models was connected.

## DIN and USB

The same for all six (one host code): see `access-virus-ti2.md`, "DIN and USB". Not checked over DIN on any model.

## Not checked

Only a TI2 Desktop was connected: nothing was run on a first TI, a Keyboard, a Polar or a Snow. For the TI and TI2
models the editor met the same host code on the TI2 Desktop (above). The Snow: `access-virus-snow.md`.

## Files (`re/virusti/models/`, not in git)

| File | What |
|---|---|
| `compare.py` -> `compare.txt` | the package, the three images and their sections compared; ROM banks per image; the tools' host bank files rebuilt from the package |
| `unitcode.py` -> `unitcode.txt` | the unit's recorded code reads against the three images |
| `romcmp.py` | ROM banks of each image against the Suite's backup files |
| `romconv.mjs` -> `romconv.txt` | the editor's conversion over every TI / TI2 ROM single; the recorded unit conversions found in `vti.bin` |
| `upd.sh`, `ghidra_upd/` | the updater in headless Ghidra (`re/virus/ghscripts/VcRefs.java`); decompiled functions in `ghidra_upd/*.txt`; `UpdDis.java` lists instructions |
| `MovcList.java` -> `movc_ti2.txt` | every MOVC of the TI2 host (project `re/virusti/ghidra/vti2host`) |
| `access-virus-ti-os.js`, `os_vs_vc_ti.txt` | `python -I tools/virus/os_tables.py ti` |
| `strs.py` | strings in a binary (ASCII and UTF-16) |

`re/virusti/scripts/sections.py` now keeps all 1024 records of a section (the TI2's P sections have no 2-byte check;
it dropped their last record before); `re/virusti/fw/ti2/P*.bin` were extracted again.
