# Roland JV-2080: MIDI implementation from the v1.02 firmware

The editor (`js/devices/defs/roland-jv2080.js`) is built from the firmware: the address map,
every range and default, the edit-screen labels and option lists, the names of the EFX
parameters for each EFX type, and the bank-select decoder. It was checked against a JV-2080
over MIDI (see "Checked on a unit" below).

## Getting the firmware

The collection holds Roland's updater `JV2080 (1.02).exe`. It is an LZH self-extractor
(7-Zip opens it) with 24 MIDI files. Each file is a run of DT1 messages to model 6A at
address `70 aa bb cc`, 256 data bytes each. Every 8 data bytes carry 7 firmware bytes: the
first holds the high bits (bit 0 belongs to the next byte), then 7 low-bit bytes. The 7-bit
address is the byte offset in a 2 MB flash (files 1-23 and 32; the rest is blank).
`tools/roland/jv2080_image.py` rebuilds the image; the CPU is a big-endian SuperH (SH-2
code), with flash mapped at 0x0E000000. The updater's own receiver is at 0x0E147038.

## Address map

The DT1 builder (0x0E12294C) asks the decoder at 0x0E122554 for an address. Each block is a
contiguous range of internal parameter IDs that maps one to one onto the block's bytes:

| IDs | Block | Size | Temporary area | User | Card |
|---|---|---|---|---|---|
| 000-061 | System common | 98 | 00 00 00 00 | | |
| 08B-096 | Scale tune, performance part p | 12 | 00 00 1p 00 | | |
| 098-0A3 | Scale tune, patch mode | 12 | 00 00 20 00 | | |
| 0C7-10A | Performance common | 68 | 01 00 00 00 | 10 nn 00 00 (nn 00-1F) | 20 nn 00 00 |
| 113-12C | Performance part p | 26 | 01 00 1p 00 | 10 nn 1p 00 | 20 nn 1p 00 |
| 13A-183 | Patch common | 74 | 03 00 00 00 (patch mode), 02 pp 00 00 (part pp) | 11 nn 00 00 | 21 nn 00 00 |
| 19F-21F | Patch tone t | 129 | +00 00 10 00 + t × 00 00 02 00 | | |
| 23B-246 | Rhythm set name | 12 | 02 09 00 00 | 10 40 00 00, 10 41 00 00 | 20 40 00 00 |
| 24B-284 | Rhythm note, key k | 58 | 02 09 kk 00 | 10 4n kk 00 | |

The bases in the firmware are plain 7-bit integers (aa << 21 | bb << 14 | cc << 7 | dd), so
a 129-byte tone carries into the next address byte. Part 10's temporary area (02 09) is the
rhythm set; the other parts' patches are at 02 pp. There are two user rhythm sets.

## Ranges and defaults

The value getter (0x0E12B8A4) reads an 8-byte descriptor per ID from 0x0E058100:
`[u16 mask][internal byte][shift][default][min][max][0]`. `tools/roland/jv2080_params.py`
dumps them into `js/devices/defs/roland-jv2080-fw.js`.

## Labels, option lists and EFX parameters

`tools/roland/jv2080_ui.py` writes `js/devices/defs/roland-jv2080-ui.js` from three tables
(`tools/roland/jv2080_screens.py` prints the screens for checking):

- **Screens** (0x0E078ECC, 288 records of `[u32 text][u32 fields][u16 count][u16 flags]`).
  The text is the title and `[x][y]label` entries; each field is 16 bytes
  `[u16 field][..][u16 display][u16 arg][..][x][y]`. The field table at 0x0E08C0AC (8 bytes
  per field) gives the parameter ID, so every on-screen label ties to an address.
- **Option lists** (0x0E091958, 118 pointers; each list is a width byte and fixed-width
  strings). Display routine 0x36 with argument n shows list n.
- **EFX screens**: one per EFX type, in type order (40). Within a type, the virtual
  parameter ID minus the type's first ID is the EFX parameter slot; hidden slots (the
  unused feedback slot of the chorus types) keep their place. The editor relabels EFX
  parameters 1-12 when the EFX type changes, shows the type's option lists, pans as L/R
  and gains (display 0x68/0x1C) as -15..+15 dB.

Every patch-common, tone and rhythm name in the editor matches a screen label. The option
lists from the firmware corrected several earlier guesses: tone delay mode (NORMAL, HOLD,
PLAYMATE, CLOCK-SYNC, KEY-OFF-N, KEY-OFF-D, TEMPO-SYNC), the fourth choice of the
TAP/HOLD/PEAK control switch (SOSTENUTO), patch control sources 2/3 (16 entries), EFX
sources (PERFORM, PART 1-9, 11-16), and the patch category names (patch common 49h).
Performance common 41h is the performance clock source (PERFORM/SYSTEM).

## Bank select and selection

The program change handler (0x0E12A4C6) sends every part's bank select through the decoder
at 0x0E1230BC:

| MSB/LSB | Group | Reported as (type, ID) |
|---|---|---|
| 80/0 | USER | 0, 1 |
| 82/0 | CARD | 0, 2 |
| 81/0-4 | PR-A, PR-B, PR-C, PR-D (GM), PR-E | 0, 3-7 |
| 84/2k, 84/2k+1 | expansion slot k (A-H), patches 1-128 and 129-256 | 2, board number |
| 83/x | PCM card (not a patch group; ignored) | |

Performances on the control channel: USER 80/0 (performance numbers 0-31), PR-A 81/0
(64-95), PR-B 81/1 (96-127), and a data card's 82/0 (the decoder's CARD group; numbers 32-63,
CARD:01-32 in the address map). The type/ID pairs and the performance numbers are as a unit
reports them in system bytes 02-05 and 01.

A panel mode change (system byte 00) takes the JV-2080 about half a second, and a program
change sent meanwhile lands late; replies can also take more than 400 ms to start while a
patch loads. The editor therefore switches the mode only when it differs and confirms every
selection by reading system bytes 00-05 before it reads the temporary area.

## Preset names, wave names and expansion boards

The preset patches and performances live in the wave ROM, not the updatable flash. Their
names (`js/devices/defs/roland-jv2080-presets.js`) were read from a unit by selecting each
preset and reading the temporary name. The preset rhythm sets are the exception: they are in
the flash (see "Rhythm sets (part 10)"). Wave names are in the wave ROM too: the 60-byte name
records in the flash (0x0E061FC8 and 0x0E066C30) are not in wave-number order (a preset
using INT-A 4 plays "Ac Piano1 A", record 0), so tones show wave numbers only.

Expansion boards cannot be listed by SysEx. When the JV-2080 connects (unless switched off on
the Connect page) and with **Find boards**, the editor selects patch 1 of each slot (starting
from USER 1, so an empty slot leaves the selection unchanged), records the board numbers in
the device settings, selects the previous patch again and writes back the temporary patch it
read first, so edits to it survive. **Read names** on an expansion bank is only needed for a
board whose names are not in the board data below: it selects each patch in turn, the first
number the JV-2080 does not select ends the scan, and the names and count are remembered per
board.

## SR-JV80 board ROMs

`tools/roland/srjv80_rom.py` reads dumps of the boards' mask ROMs (8 MB; the Experience boards
2 MB) and writes `js/devices/defs/roland-srjv80.js`: each board's ID text, date, wave names in
wave-number order and patch names in patch-number order. The editor uses them for the
expansion banks' names and sizes and for named wave lists in tones and rhythm notes, so nothing
has to be read from the unit.

The dumps are the chips as wired, so address and data lines are scrambled the way Roland's PCM
chips expect (the Sound Canvas wiring from the Nuked-SC55 project): within each 1 MB, CPU
address bit j is chip address bit `2 0 3 4 1 9 13 10 18 17 6 15 11 16 8 5 12 7 14 19`[j], data
bit j is chip data bit `2 0 4 5 7 6 3 1`[j]. Unscrambled (big-endian):

| Offset | Contents |
|---|---|
| 20 | Board ID text (POP100, ETH100, ...) |
| 30 | Date |
| 60 | u16 counts: samples, waves, 0, patches, rhythm sets |
| 80 | u32 tables: samples, waves, 0, patches, rhythm sets |
| waves | 60 bytes each: name[12], top key[16], sample number[16] (u16, FFFF unused) |
| patches | 362 bytes each, JV-80 format: name[12], 14 common bytes, 4 tones of 84 bytes |
| rhythm | 61 notes (C2-C7) of 44 bytes, no name |

The board loader (0x0E13779C) reads more of the header: the format bytes at 0x50-0x54 (0x53: patches
2 = 362-byte records, 5 = 401-byte records; 0x54: rhythm sets 2 = JV-80 format, 61 notes of 44
bytes without a name, 4 = the JV-2080's own named format), the counts at 0x60-0x68 and the tables at
0x80-0x90. Every board in the collection with rhythm sets (05: 1; 06, 07, 09-12, 14-19: 4 each) has
them in the JV-80 format, so they carry no names: when the JV-2080 converts one it writes the name
"JV rhythm" (0x0E126C88, called from the converter 0x0E1272DC). The names some third-party lists
give these sets (e.g. "909 Set" for the Dance board) are not on the boards or in the JV-2080.

No board holds performances. The JV-2080 converts board patches from the JV-80 format when it
selects one, so Edit still reads the converted patch from the unit. The Experience boards
SR-JV80-97 and -98 hold waves only: the 98's 100 patches come from the patch list shipped with
its dump (the ROM of the 99 confirms that a leading `*` is part of a name), and the 97's are
read from the unit once. Board patch counts differ (SR-JV80-01 holds 145, -19 holds 156), so an
expansion bank shows only the patches the board has.

## Rhythm sets (part 10)

Part 10 of a performance plays a rhythm set. Its bytes 02-05 (group type, group ID, number) select
the set through the same groups as patches; the program change handler (0x0E12A4C6) checks part 10
against the rhythm set count of the group (0x0E12467E) instead of the patch count, and ignores a
number past the last set. The counts and where the sets are:

| Group | Type, ID | Sets | Where |
|---|---|---|---|
| USER | 0, 1 | 2 | user memory 10 40 / 10 41 |
| CARD | 0, 2 | 2 | a data card |
| PR-A .. PR-E | 0, 3-7 | 2 each | the flash: descriptors 0x0E060620, ..630, ..640, ..650, 0x0E061B88 ([count][..][u32 data]) |
| expansion board | 2, board number | header 0x68 | the board ROM |

The preset rhythm sets are in the flash, unlike the preset patches: 2699 bytes each, an 11-byte
name (12 seven-bit characters) and 64 notes of 42 bytes, packed like the internal memory (each
parameter is the little-endian word at the descriptor's byte, masked and shifted, as the getter
0x0E127388 reads it). `tools/roland/jv2080_rhythm.py` decodes them and writes
`js/devices/defs/roland-jv2080-rhythm.js`; all ten decode byte for byte equal to Roland's "PrA-PrE
Rhythm 001-002 (via User)" dumps. The names: PR-A PopDrumSet 1 / PopDrumSet 2, PR-B PowerDrumSet /
RaveDrumSet, PR-C JazzDrumSet2 / OrchDrumSet, PR-D GM Drum Set / BrushDrumSet, PR-E PowerDrmSet2 /
PowerRaveSet (the owner's manual lists the same). A sixth descriptor (0x0E060660) holds the factory
contents of the two user sets, HouseDrumSet and JazzDrumSet1.

The editor offers rhythm sets wherever part 10's group and number are chosen (Performance page and
MIDI channels page): INT groups USER, CARD, PR-A..PR-E with two sets each, by name (user names as
read), and the installed boards that hold rhythm sets. The Rhythm set page has banks USER, PR-A..PR-E,
CARD and XP-A..H: Play puts the set on part 10 of the temporary performance (performance mode, a DT1
to 01 00 19 02 with the group type, ID and number, as the PERFORM Part page does), Edit then reads
it from 02 09 00 00, and the user banks store from the editor. The JV-2080 reloads a part when its
bytes 02-05 change: the part apply 0x0E1290BA calls the loader (0x0E127D90) for IDs 0x115-0x118.

## JV-1080 / XP-80 bytes (Roland's address map)

The address map in the JV-2080 owner's manual (p. 188-189) names every byte the editor had left
unnamed, with this note: "Parameter values enclosed in < > are for the JV-1080 or XP-80, and will be
ignored if received by the JV-2080". The editor uses those names, ranges and value lists:

- System 28h-5Fh: Transmit Program Change, Transmit Bank Select, Patch Transmit Channel (1-16,
  RX-CH, OFF), Transpose Switch / Value (-5..+6), Octave Shift, Keyboard Velocity (REAL, 1-127),
  Keyboard Sens (LIGHT, STANDARD, HEAVY), Aftertouch Sens, Pedal1/Pedal2 Assign (CC01-CC05, CC07-CC31,
  CC64-CC95, PITCH BEND, AFTERTOUCH, PROG-UP, PROG-DOWN, START/STOP, PUNCH-IN/OUT, TAP-TEMPO,
  OCTAVE-UP, OCTAVE-DOWN), Output Mode (OFF, INT, MIDI, INT&MIDI) and Polarity (STANDARD, REVERSE), C1
  and C2 Assign / Output Mode, Hold Pedal Output Mode / Polarity, Bank Select Group 1-7 Switch / MSB /
  LSB, Pedal3/Pedal4, and the arpeggio: Style (1-33), Motif (1-34), Beat Pattern (1-61), Accent Rate,
  Shuffle Rate (50-90), Keyboard Velocity, Octave Range (-3..+3), Part Number (PART1-16).
- System 60h-61h: System Tempo, 20-250 in two nibbles (the SYSTEM Setup screen shows it through the
  virtual ID 7Dh).
- Performance common 40h: Keyboard Mode (LAYER, SINGLE).
- Performance part 13h-18h: Octave Shift, Local Switch, Transmit Switch, Transmit Bank Select Group
  (PATCH, GROUP1-7), Transmit Volume (0-127, OFF; two nibbles).
- Performance part 19h: Output Select (A, B, C), the JV-2080's own (not in angle brackets).

What the firmware does with them:

- System 28h-51h are stored (descriptors with masks). 52h-5Fh have no storage under their own IDs
  (mask 0); the SysEx getter 0x0E12C14E and setter 0x0E12C1CC remap them to IDs 6Dh-7Ah, which are
  stored, so all of 28h-5Fh read back as written. `tools/roland/jv2080_params.py` takes the ranges of
  52h-5Fh from 6Dh-7Ah too: the defaults of Pedal 3 / Pedal 4 Assign are 7 and 11 (as a unit
  reports), not the 100 / 101 of the unused IDs.
- Transmit Program Change and Transmit Bank Select are applied: the system apply (0x0E128048,
  0x0E128C0A) passes them to 0x0E119868, which sets the flags the MIDI output encoder checks before it
  sends a program change (0x0E119A52) or CC 0 / 32 (0x0E119A16). No other of these bytes is applied,
  and no screen shows any of them (the screen table 0x0E078ECC has no field for them).
- Performance 40h is stored; only the JV-1080 performance converter (0x0E124FCC) writes it.
- Part 13h-18h have no storage at all (descriptors 0x126-0x12B have mask 0): the getter 0x0E127388
  returns the default for a mask-0 parameter, so a DT1 changes nothing and an RQ1 always returns 3 0 0
  0 8 0. A unit's performance read in earlier work (re/jv2080/live_backup.json) has exactly these bytes
  in all 16 parts. The editor shows them read only. The performance translator therefore takes a
  part's transpose from Coarse Tune alone.
- Part 19h is stored (descriptor 0x12C, the bits of byte 11). The PERFORM Output field shows Output
  Assign and Output Select as one value (virtual ID 137h, 0x0E12E3BC, option list 66: MIX, EFX-A,
  EFX-B, EFX-C, DIR1, DIR2, PAT-A, PAT-B, PAT-C): EFX or PATCH with A, B or C. When Output Assign
  arrives by SysEx the setter first resets Output Select (0x0E12C1CC calls 0x0E12B8D6 for ID 12Ch
  when ID 11Dh arrives; 0x0E12B8D6 is the reset-to-default the firmware also uses for spare bits),
  so a single Output Assign change leaves Output Select at A; the editor's copy does the same. A
  whole part is sent in address order, so 19h follows 0Ah and keeps its value.

The firmware also holds option lists for some of these that no JV-2080 screen uses (list 93, the XP
controller names; list 96, LIGHT / MEDIUM / HEAVY); the editor follows the address map.

## Wave and patch group lists

Wave group type and patch group type offer INT and EXP. PCM (type 1) is in angle brackets in the
address map ("INT, <PCM>, EXP", "USER&PRESET, <PCM>, EXP"): the JV-2080 has no PCM card slot, so the
lists show PCM only when the data already holds it (e.g. a JV-1080 patch). Expansion boards: once
Find boards has run, the group lists offer the installed boards only (with their slots); a board in
the data that is not installed stays shown, marked "not installed". Before the first Find boards,
every known board is offered.

## MIDI channels page

The performance object has a `multi` hook, so the editor shows a MIDI channels page: one row
per part with its receive switch, receive channel, patch (group type, group and number, with
names), level, pan and key range, a list of the parts on each channel, and a Channels in order
button (part n on channel n). Changes go to the temporary performance like those on the
Performance page; the JV-2080 plays them in performance mode.

## When the JV-2080 connects

The editor reads the system block first (it gives the patch receive and control channels),
then the temporary patch and performance, then the names of the 128 user patches and 32
user performances (12-byte RQ1 reads, which change nothing on the unit). On a unit this
takes about 40 seconds and runs in the background. With Tx Edit Data on, DT1 messages the
JV-2080 sends for panel edits update the open editor page.

## Checked on a unit

A JV-2080 (identity `41 6A 00 03 00 00 00 00 00`, device ID 17) with six SR-JV80 boards,
through `tools/roland/jvlive.py` and through the app in Chrome (Web MIDI):

- every block reads back complete at the documented addresses and sizes;
- a parameter changed in the editor reads back from the unit;
- bank select and performance selection as in the tables above, presets PR-A..PR-E and
  performances PR-A/PR-B by name;
- Store: a user patch written back unchanged into its memory reads back identical;
- the patch of performance part 1 at 02 00 00 00; both user rhythm sets;
- Find boards and expansion name scans, restoring the previous patch.

`tools/roland/jv_restore.py` puts a unit back to a snapshot the tests write
(`re/jv2080/live_backup.json`).

The rhythm set selection and the bytes named from the address map (2026-11-27) are not yet checked
on the unit: its interface did not answer. `tools/roland/jv2080_rhythm_check.py` does that check
when the port is confirmed: it backs up system, temporary performance and temporary rhythm set,
puts every preset set on part 10 the way the editor does and compares the whole set with the flash
decode, checks the user sets and which boards answer with "JV rhythm", checks that part 13h-18h do
not store and that part 19h, performance 40h and system 2Bh / 58h do, then restores and verifies
byte for byte. Until then the evidence is the firmware analysis above (Ghidra: the parameter calls
are listed by `tools/roland/ghidra/JvParamCalls.java`, `JvDis.java` disassembles with literal-pool
values) and the unit's earlier performance read. The receiver cannot be run in an emulator as a
stand-in: the firmware calls routines in the CPU's on-chip ROM (below address 0x10000: the bit-field
setter 0x3A9C and reader 0x0BE0 the parameter functions use, block copies 0xBE48 / 0xBEAC), which the
updater does not contain.

## Not covered

Data cards: none was available. The editor selects card patches (82/0), card performances (82/0
on the control channel) and card rhythm sets (part 10, INT group 2) and reads the selected copy from
the temporary area; it does not read card memory addresses directly (the SysEx getter answers for
the card area only when a card is in: 0x0E12294C asks 0x0E11E878 and returns an error code without
one). GM mode, and receiving panel edits (implemented, not tried: it needs Tx Edit Data and someone
at the panel). The internal wave names (INT-A 255, INT-B
193) are the owner's manual's (`roland-jv2080-waves.js`), since the wave ROM is not in the flash.

## Translator (Head Library)

`js/devices/defs/roland-jv2080-translate.js` moves patches, performances and rhythm sets through
the shared synth model (`intdocs/HEAD_LIBRARY.md`). Each keeps its exact bytes in `common.extra`
(family `roland-jv`), so another JV-2080 gets it back byte for byte.

**Patch.** Every tone that is switched on is an oscillator: its wave as `rom:<name>` (INT-A/INT-B
from the manual, SR-JV80 boards from their ROMs; the INT-B synth waves Synth Saw 1, JP-8 Saw A,
Synth Square, JP-8 SquareA, Synth Pulse1, Triangle, Sine and White Noise as `saw`, `square`,
`pulse`, `triangle`, `sine`, `noise`), coarse and fine tune, level and pan. Tone 1 (the first one
on) gives the filter (type, cutoff, resonance, keyfollow, envelope depth and envelope, LFO depths),
the amplifier envelope and LFO depths, the pitch envelope and LFO depths, and LFO 1/2; the
4-segment envelopes read as ADSR (T1 attack, T2 + T3 decay, L3 sustain, T4 release). Key assign,
solo legato, portamento, bend ranges, octave shift, patch level and category (the Head Library uses
the same 38 Roland categories), and the effects: the EFX (when a tone is routed to it) as the
modulation effect, chorus, and the reverb (types DELAY and PAN-DLY as a delay).

Into a JV-2080 patch from another model: one tone per oscillator (up to 4), waves by name (exact,
then a board's, then the nearest internal wave by shared words) or by shape; every tone gets the
same filter, envelopes and LFOs. Effects: a chorus-like effect uses the chorus, others the EFX
(nearest type, parameters kept in range), reverbs the reverb, a delay the reverb's DELAY type or
the EFX STEREO-DELAY. Reported: sync, ring and cross modulation, tone, velocity and controller
depths dropped; waves on boards that must be installed.

**Performance** as `keyMode: 'multi'`, `tempo` and 16 `parts` (`on` = receive switch, `channel`,
`program` {type, group, number}, `level`, `pan`, `transpose` = coarse tune (the part octave shift is
a JV-1080 / XP-80 byte the JV-2080 does not store),
`fine`, `low`/`high` key range, `rhythm` for part 10). From another model the parts' layout is set
(parts fill 1-9 and 11-16; part 10 stays the rhythm part), keyboard key modes put the parts on one
channel, a split sets the key ranges at the split point, and the patches are left to choose.

**Rhythm set** as `kind: 'rhythm'` with `notes` for the keys that are switched on: `{note, wave,
coarse (source key - note), fine, level, pan, muteGroup, sustain, filter {type, cutoff,
resonance}, env}`. Keys outside 35-98 are dropped.

Checked on the JV-2080 (2026-11-27, `tools/roland/jv2080_rhythm_check.py`, port "2- JV2080"): every preset rhythm
set PR-A 1 to PR-E 2 put on part 10 and read back equal to the set decoded from the v1.02 flash; USER 1 / 2
(HouseDrumSet, JazzDrumSet1) read back; board 05 answers with its rhythm set; part 13h-18h are not stored
(defaults 3 0 0 0 8 0), part 19h, performance 40h and system 2Bh / 58h are stored. Everything restored byte for byte.

## Name box

Patch, performance and rhythm set names: 12 characters 20h-7Dh, the name entry list of the v1.02 image (089C43; no ~); each changed character sent as its name parameter (a DT1 to the object being edited). (generic/namefield.js; queue row 28, 2026-12-02.)
