# Alesis Quadraverb 2: MIDI implementation from the v2.01e firmware

Source: `Alesis_QV2_v2.01e_D9AB.zip` (one 128 KB EPROM image, 8031 code; the power-up banner reads
"ALESIS  QUADRAVERB 2", the credits at hi DDB1 name Michel Doidic, Curtis Senffner, Michael Mecca and Marcus
Ryle). Work copy and listing are in `re/fx/alesis-quadraverb2/` (`fw/qv2_v201e.bin`, the two banks
`fw/qv2_lo.bin` / `fw/qv2_hi.bin`, the listing `qv2_lo.lst` made with `re/fx/tools/rdis8051.py`). "lo" and
"hi" addresses below are in the two 64 KB banks of the image.

The tables (`js/devices/defs/alesis-quadraverb2-fw.js`) come from `tools/alesis/qv2_fw.py`, which runs the
firmware from reset in the 8051 emulator (`tools/alesis/i8051.py`, board `tools/alesis/qv2_board.py`, panel
driver `tools/alesis/qv2_emu.py`) and works the front panel: keys, the encoder and its ENTER push. Every block
type is set up on block 1 through the CONFIG pages, then every EDIT page is shown and its display routine run
for each value the encoder steps through. The same for the MOD, GEN, MIX, routing, GLOBAL and MIDI pages; the
100 ROM presets are recalled and requested over SysEx; the SysEx formats are checked by feeding messages into
the MIDI receive buffer.

    python -I tools/alesis/qv2_fw.py re/fx/alesis-quadraverb2/fw/qv2_v201e.bin js/devices/defs/alesis-quadraverb2-fw.js --cache <dir>

(about 40 minutes without a cache; `--cache DIR` keeps every stage as JSON; stages can be named:
`blocks mods modes routes presets sysex config emit`.)

**Not checked on hardware** (no Quadraverb 2 is connected): validated in an emulator of its OS instead, the v2.01e
firmware run from reset against the editor's own messages (section "Emulator check"); the unit tests also use the
definition's simulator and the values the generator recorded from the firmware (`CHECKS` in the tables).

## Hardware as the firmware uses it

- Two code banks: a write to 8008 selects the bank code fetches and `MOVC` read (0 = image 0-FFFF, 1 = image
  10000-1FFFF); lo 0000-17C1 and FF00-FFFF are the same in both (FF00 / FF12 switch, FF25 copies a ROM preset
  from hi 1C00 + C0h n into 0900). The hi bank holds the presets, DSP tables and most texts.
- XDATA: RAM 0000-7FFF (system 0000-1BFF, user programs 1C00 + 100h n; P1.5 picks one of two RAM banks for
  1C00-7FFF: User 0 and User 1), the LCD at 8004 / 8005 (the firmware keeps the 32 characters at 0200-021F,
  custom characters at 0220), the ASIC / DSP at 8010-801C (801B status: bit 0 answers each write to 8017).
- Front panel: a 4 x 4 key matrix (8002 bits 4-7 drive the columns, P1.0-P1.3 read the rows): BLOCK (4,0),
  PROGRAM (4,3), cursor right / left (5,0) / (5,1), BYPASS (5,2), STORE (5,3), CONFIG (6,0), ROUTING (6,1),
  EDIT (6,2), MIX (6,3), GLOBAL (7,0), NAME (7,1), MIDI (7,2), MOD (7,3); (4,1) and (4,2) do nothing in these
  modes. The encoder counts on timer 0 (P3.4 pulses, P1.4 the direction) into 13h:14h; its push button (P3.5)
  is ENTER. Footswitches on P1.6 / P1.7.
- MIDI: receive ring 1000-13FF (serial interrupt 003B), parser B05F as a coroutine (B05B keeps its place);
  sending through BB94 (buffer 1400).

## The UI tables

A mode (key) sets XDATA 0056 to a group table: per group a title record (length, text) and a page list (the
rest of the screen line, the page count, then 15-byte page records). 38h is the group, 39h the page, 3Bh the
block. A page record: cursor column, encoder step, display width, minimum and maximum (16 bits, signed when
the minimum is negative), default, a text table pointer, the display routine and the store routine. The page
set-up (2660) puts the parameter's address in XDATA 0065 (page 01 in EDIT mode: the block data at
0100 + 1Ah x block) and the 16-bit flag in 21.6.

The block types: function table lo 2A67 (EQ, PITCH, DELAY, REVERB), per type a descriptor: group count,
"16-bit page" mask bytes (bit 6 first, bit 7 = another byte follows) and the group table. A type's block data
is one byte per page and two for each 16-bit page (the pack routine counts it so, 74C3).

## Programs (256 bytes)

| Bytes | Meaning |
|---|---|
| 00-0D | name, 14 characters 20h-7Fh (EDIT NAME) |
| 0E-15 | blocks 1-8: function << 5 \| type; 0 = OFF. Functions 1 EQUALIZATION (19 types), 2 PITCH (13), 3 DELAY (7), 4 REVERBERATION (14) |
| 16-35 | MOD 1-8, four bytes each: SOURCE (0 PITCH BEND, 1 AFTERTOUCH, 2 NOTE NUMBER, 3 NOTE VELOCITY, 4-127 CONTROLLER 000-123, 128 / 129 LOCAL GENERATOR 1 / 2), TO block (1-8, 9 OUT L, 10 OUT R, 11 MIX), TO parameter (0-63 the block's parameters in page order, 64 + source column the level of a route into that block or output, 128 + n the MIX level n), AMPLITUDE (-99..+99) |
| 36-47 | levels 0-100 %: DIRECT LEVEL FROM INPUT, then per block LEVEL TO L/R (MIX TO L/R) and INMIX TO L/R, MASTER EFFECTS LEVEL (the MOD targets MIX 128-145 name them) |
| 48-5B | GEN 1 / GEN 2, ten bytes each: TYPE (ENVELOPE, PEAK FOLLOWER, RAMP, LOW FREQ. OSCILLATOR, FOOTSWITCH), then the type's pages (trigger source, thresholds, times, gain, footswitch source, action) |
| 5C- | the data of every block in use, block 1 first |
| then | the routes, two bytes each: the low byte of the matrix cell and level 0-58 (OFF, -48.0 dB ... +0.0 dB) with bit 7 = the cell is in page 04h; FF FF after the last when there is room; zeros |
| FF | the block bypass bits (00CF) as STORE found them |

The ROM presets are the first 192 bytes (hi 1C00 + C0h n). A recalled program is unpacked by 7738 (78C3 checks
the block bytes: a bad one loads "*BAD  PROGRAM*" with INPUT -> OUT routes) and packed again by 7488 for STORE
and the dumps.

Routes: matrix 0300h + 34 x destination + source. Destinations 0-7 the inputs of blocks 1-8, 8 OUT L, 9 OUT R.
Sources 0 INPUT LEFT, 1 INPUT RIGHT, then four per block: INMIX (its input mix), MIX and, for types with a
stereo output, LEFT / RIGHT (ADD ROUTE FROM texts; mono types show MIX on all three). The matrix cell holds
80h + level; LEVEL FROM sets the level, DELETE ROUTE clears the cell.

CONFIG (the block type pages), as the unit's own panel does it in the emulated firmware (every pair of types of a
function, three value sets, `tools/alesis/emu/qv2_carry.mjs`; the editor's `setBlockTypes` checked against the panel by
`check_quadraverb2.mjs`): another function (or OFF) starts the block from the type's defaults and sets its LEVEL TO
L/R and INMIX TO L/R to 100 % (65DC); within a function the new type starts from its defaults and takes some values
of the old type as they are, page by page as the CARRY table lists them (228 of the 722 pairs carry something: 8 EQ,
34 PITCH (chorus / flanging / phasor speeds and depths, feedback and predelays among the choruses, the two LEZLIEs),
4 DELAY, 182 REVERB); the changed block is no longer bypassed. The data of the following blocks moves along. Routes
from LEFT / RIGHT of a type that has only MIX move to MIX, a block that turns stereo sends its MIX routes to OUT L /
OUT R from LEFT / RIGHT, and routes from and to a block turned OFF go. Defaults: EQ, PITCH and DELAY types as the
firmware set them when the generator changed Concert Hall's reverb (another function); REVERB types from their page
records. A change the DSP cannot run is refused (section "What the unit does itself"). STEREO DELAY and SAMPLING to the other
delays did not change on the panel with the survey's values (long delay times): those 10 pairs are not in the table.

Value texts: each page's display routine (record bytes 11-12) run for every value. Ranges over 3000 values
(delay times, 0.1 mS steps up to 5000.0 mS) are run for the first and last thousand and every 61st value in
between, extended by the last template and checked against all of these. The delay pages also show the tempo
"[xxx.xBPM]" and the note value "1/4" of the stored time: the editor lists the time without the bracket.
SAMPLING's MAXIMUM SAMPLE LENGTH, START and END show the sampler's state, not a function of the value: they
are typed in raw (0.1 mS units). MOD target names belong to the type (lo 5F50, names at hi E683 + 17 n) and
are paired with the pages by their order and words (the pages without a name are not modulation targets).

The trigger types (TRIGGERED PANNING, MONO / STEREO TRIGGER FLANGE, SAMPLING) start with two records whose
display routines (5455 / 5462) only move the cursor round; their bytes 0 / 1 are the modulation-only targets
"PANNING / FLANGE TRIGGER 1 / 2", "SAMPLE PLAY / REC TRIG." (0 / 1), with no page.

## SysEx

`F0 00 00 0E 0F` (Alesis, model 0F), no channel byte; taken only with SYSTEM EXCLUSIVE RECEIVE ON (00E5).

| Message | Meaning |
|---|---|
| `01 f b g p v1 v2 v3` | one page value as the panel sets it: f 0 EDIT (block parameters), 1 MIX, 2 GLOBAL, 3 CONFIG; b the block 1-8, g / p group and page from 1 (B80B); the value 16 bits, low byte first, as three 7-bit groups; clamped to the page range |
| `02 n <293>` | program n: 0-99 User 0, 64h the edit buffer (loaded at once, 76E9). 256 bytes as a stream of 7-bit groups, high bit first (B765) |
| `0C n <293>` | program n of User 1 |
| `03 n` | request: 0-63h User 0 program, 64h the edit buffer (packed first), 65h-7Fh everything: 200 programs, globals, the program table (BC30) |
| `0D n` | request a User 1 program (64h: the edit buffer) |
| `07 <16>` | GLOBAL data, 14 bytes: 00F0, F2, F4-FE, then F3 bit 0 << 1 \| F1 bit 0 (BD8E / B577); `08` requests it |
| `11 <256>` | MIDI program table, 128 entries of two bytes: low 7 bits, then bit 8 << 1 \| bit 7 (0C00 + bit table 0C80); `12` requests it |
| `0F b1 b2` | block bypass bits (b1 << 1 \| b2 >> 6); `10` requests them; the unit sends it when its BYPASS key changes a block |
| `0A n` | sent by the unit (BE2F) when it cannot run a program or a change: n 1 EFFECT MEMORY IS FULL, 2 OUT OF LFOs, 4 DSP IS FULL, 8 BLOCK COMBINATION NOT ALLOWED (05F3); taken in, it is ignored |
| `09 a b` | bypass / factory test switches (E1C1, E772) |
| `0B` | asks for a display refresh (1BEF) |
| `05`, `06` | DSP microcode upload, one DSP register: factory functions, not offered |

MIDI CHANNEL (00E0, 1-16 / OMNI), MIDI PROGRAM CHANGE (OFF / ON / TABLE), MIDI THRU and SYSTEM EXCLUSIVE
RECEIVE travel in no message (set on the panel). The parser starts a request's answer as soon as it has the byte before
F7 and switches the receiver off (SCON REN) while it sends, so it never sees the request's F7 (it needs none); after
an answer it empties its receive ring.

## GLOBAL pages

| XDATA | Dump byte | Page |
|---|---|---|
| 00F0 | 0 | ADJUST DISPLAY CONTRAST 1-10 |
| 00F1-F2 | 13 bit 0, 1 | FOOTSWITCH (from) Preset00 ... User1-99 (0-299) |
| 00F3-F4 | 13 bit 1, 2 | FOOTSWITCH TO |
| 00F5 | 3 | VU METER PEAK HOLD OFF / ON |
| 00F6 | 4 | INPUT AUDIO SOURCE ANALOG DATA / OPTICAL DATA (the unit sets the clock with it) |
| 00F7 | 5 | SAMPLE CLOCK SOURCE INTERNAL / OPTICAL / 48kHz INPUT (texts lo 5EDA) |
| 00F8-FB | 6-9 | DIG CH IN L / R, OUT L / R 1-8 |
| 00FC | 10 | DIGITAL OUTPUT MODE NORMAL / THRU (texts lo 5BCA) |

The GLOBAL dump (07) runs every GLOBAL page's own routine (B601): the OPTICAL DATA input sets the clock to OPTICAL,
which needs that input (with ANALOG DATA it goes to INTERNAL); THRU needs the optical input (else NORMAL); OUT L never
equals OUT R (it moves to R + 1, below R at 8); FOOTSWITCH ends above 299 come back as 299. The editor does the same
(`fitGlobals`). The generator's texts for OPTICAL, THRU and OUT L 2 / OUT R 1 were the neighbours' (the survey state
refused those values): `qv2_fw.py` now takes them from the firmware's tables (`fix_global`). Checked 2026-12-01 by a full run: the clock-name table at 5EDA has no length byte (the output-mode table at 5BCA has one, 06), so its start is 5EDA, not 5EDB; with that, the generator reproduces `alesis-quadraverb2-fw.js` byte for byte.
| 00FD | 11 | TAP TEMPO FOOTSWITCH NONE / BYPASS / ADVANCE |
| 00FE | 12 | GLOBAL DIRECT SIGNAL ON / MUTE |

## The editor

- Program object (the edit buffer): name, the eight blocks (function / type, then the type's pages with the
  LCD's label and value texts; pages with more than 1500 values are typed in raw with the LCD text shown),
  the MIX levels, MOD 1-8, GEN 1 / 2, the routes (one slot per route, cells named with the program's blocks),
  the bypass bits. EDIT and MIX page values go live (SysEx 01), bypass too (0F); everything else sends the
  program to the edit buffer (02 64h) and the editor's copy follows what the unit makes of it (`unitLoad`).
  Changes the unit could not run are not sent and taken back with the reason (`dspRefusal`); a 0A from the unit
  shows a warning on the page until the program is read again. Slots User 0 / User 1 (request 03 / 0D, store
  02 / 0C) and the ROM presets; Play sends the program to the edit buffer (a program change only reaches the
  bank the unit is in, and does nothing in the reset state). A gallery of the presets with their blocks
  (fx-blocks.js, two to a row).
- Messages are paced as the unit takes them (`def.gapAfter`, measured in the emulated firmware: an EDIT page up to
  108 ms, MIX DIRECT / MASTER 168 ms, GLOBAL 163 ms, a program into the edit buffer up to 315 ms after its 96 ms on
  the cable); its receive ring (1 KB) would overflow otherwise.
- Globals object: the GLOBAL pages and the program table (07 / 08, 11 / 12).
- Simulator and translator (reverb, delay and chorus blocks to effects.*, the program in extra).

## What the unit does itself

Found by running the v2.01e firmware against the editor's messages (section "Emulator check"); the editor models each
point (`unitLoad`, `dspRefusal`, `fitGlobals`, `gapAfter`, the SAMPLING and CONFIG rules).

- **A program into the edit buffer (02 64h, 76E9)** is taken as sent except the MOD check (797D): a SOURCE above 129
  becomes PITCH BEND, a TO block 0 or above 11 becomes block 1, a TO parameter beyond the block's 32 parameters, the
  34 route columns or the 18 MIX levels becomes 0, each with AMPLITUDE 0 (blank memories hold TO block 0). A store
  into a user memory (02 n / 0C n) keeps the bytes as sent.
- **The trigger bytes** (TRIGGERED PANNING, MONO / STEREO TRIGGER FLANGE bytes 0 / 1, MOD targets only) are the
  triggers' running state: the unit sets and clears them as it plays. The editor shows them read only.
- **DSP resources.** Its DSP compiler (81A7) refuses a program, a CONFIG change or an EDIT page value that needs more
  than the DSP has; it shows the reason, sends `0A n` (BE2F) and keeps or recalls what it had:
  - delay memory (05D0-D2, n = 1): 100h words plus per block a fixed amount (DSP_USE) and its delay times: MONO /
    TAP TEMPO MONO DELAY the time t, STEREO DELAY L + R, PING PONG twice its time, MULTI TAP the five taps together,
    SAMPLING the MAXIMUM SAMPLE LENGTH, each as 48 x (t div 10) + (0, 5, 10, 14, 19, 24, 30, 34, 38, 43)[t mod 10]
    words (checked for every t from 1 to 50000); the total must stay under 40000h;
  - LFOs (05D6, n = 2): fewer than 5 (choruses, flangers, tremolos, MONO LEZLIE 2, pitch shifter / detune, the
    second-generation reverbs);
  - trigger units (0801, n = 8): under 31 (PHASOR, STEREO LEZLIE, RING MODULATOR and the trigger types 25 each,
    A34C; SAMPLING 14, AA86) and at most 3 MULTI TAP DELAYs;
  - the DSP program (512 bytes from 0600h, n = 4 DSP IS FULL): its size depends on how the compiler merges the routes
    into the blocks' code (route costs from -4 to 20 bytes with the same blocks): not predicted by the editor.

  The editor refuses changes that break the first three as the unit's own pages do (nothing sent, the value taken
  back, the reason shown). For a program it sends that the unit refuses (DSP IS FULL) the unit recalls the program it
  had recalled (Preset 00 after a reset) but keeps the refused program's GEN 1 / 2 and the last name character; the
  editor's page then shows a warning until the program is read again. For about 2.4 s after a refusal (the message
  on its display, 27.2) the unit takes no program.
- **SAMPLING:** a MAXIMUM SAMPLE LENGTH change sets START to 0 and END to the length (7366); a START or END change
  puts them inside what the sampler has recorded (with nothing recorded START 0.0mS, END 50.0mS): the editor shows
  START / END read only. Every SAMPLING block of a program takes the edited block's data (7393).
- **CONFIG** (the type of a block): the new type starts from its defaults with some values of the old type of the
  same function carried over, as measured for every pair (CARRY, `tools/alesis/emu/qv2_carry.mjs`); a changed block
  is no longer bypassed; another function sets its LEVEL TO L/R to 100 %.
- **GLOBAL** (07): the clock follows the input, THRU needs the optical input, OUT L never equals OUT R (above).
- **Program changes:** OFF after a reset. ON: program n recalls program n of the bank the unit is in (Preset, User 0
  or User 1; 100-127 as 0-27, B259); TABLE: through the program table. The editor's Play sends programs whole.
- **MIDI THRU ON** sends on everything that comes in, SysEx included, byte by byte (BA45).
- **Pacing.** The unit needs up to 108 ms for an EDIT page value, 67 ms for a MIX LEVEL TO, 168 ms for DIRECT /
  MASTER, 163 ms for the GLOBAL dump and up to 315 ms to load a program into the edit buffer (after its 96 ms on the
  cable); its receive ring (1000-13FF) overflows when messages come faster ("MIDI INPUT BUFFER OVERFLOW", 005E).
- **Power-up:** with the RAM empty (no 43 53 at 0084) it clears its system RAM and sets the defaults (1958) but
  leaves the user memories as the RAM held them; holding PROGRAM and the two keys beside it initialises both user
  banks (18B5: blank name, INPUT -> OUT, MOD TO block 0) and the program table (000 = User0-00 ...).

## Emulator check

No Quadraverb 2 is connected: the editor is validated in an emulator of its OS, not on hardware. The v2.01e image (the
only Quadraverb 2 firmware in the collection) runs from reset in the JS 8031 emulator of queue rows 14 / 15
(`tools/alesis/emu`): `qv2_units.mjs` is its board, ported from `qv2_board.py` / `qv2_emu.py` (code banks by the
8008 latch, the User 1 RAM bank by P1.5, the LCD, the DSP status 801B, the key matrix 8002 / P1, the encoder and its
ENTER on P3.5; timers and the serial port as the chip has them: timer 0 in mode 3, a byte that arrives while the
receiver is off or the byte before is unread is lost). It powers up with the factory initialisation and runs to its
main loop; every MIDI byte goes through its serial interrupt into its 1 KB ring and its own parser.
`check_quadraverb2.mjs` drives the editor's own functions against it (`node tools/alesis/emu/check_editor.mjs
quadraverb2`, about 4 minutes; `--quick` in `tests/alesis-emu.test.js`). 29 checks, all equal (about 160 s):

- every request answered as the editor reads it (edit buffer, User 0 / User 1 programs, everything: 200 programs +
  GLOBAL + table, GLOBAL, table, bypass);
- the editor's 100 presets equal the ROM (hi 1C00 + C0h n) and Play of each (02 64) reads back equal;
- 50 programs (each of the 53 types in turn in blocks 1-8 with a second block, routed, every page, MIX level, MOD,
  GEN, route level, name and bypass changed) sent whole and read back as the editor models the load; 620 live
  EDIT page values at both ends of every range; 116 MIX (live), MOD, GEN, route level and name changes at both ends;
- 865 block type changes as the editor makes them, read back; 607 CONFIG changes on the unit's own panel (every EQ
  to EQ, every other pair within the other functions, to other functions, to OFF) equal to the editor's
  `setBlockTypes` byte for byte (MONO CHORUS SHAPE from another function aside: the unit leaves what the block's
  memory held; 3 pairs the emulated panel did not set, with the slow main loop of a trigger type; 1 refusal within
  1 % of the memory limit from another function, where the unit counted that memory too);
- DSP resources: 300 random programs: the editor's delay memory, LFOs and trigger units equal the unit's compiler's,
  and its refusals equal the unit's 0A (DSP IS FULL aside: 49 of 88 refusals, not predicted); a refused program, the
  0A, what the unit plays then and the editor's warning;
- bypass live (0F) at every block, the 10 request and the program byte FF;
- slot stores into User 0 / User 1 00, 01, 98, 99 read back, in RAM (both banks) and played; Rename; the names of
  all 200 user memories read slot by slot;
- every GLOBAL page and every program table entry at both ends (07 + 11), read back and in RAM, the 180 combinations
  of input, clock, output mode and digital channels as `fitGlobals` keeps them;
- the MIDI page set on the emulated panel: program changes OFF / TABLE / ON (bank-relative), MIDI CHANNEL 3, THRU
  (it echoes program changes and SysEx), SYSTEM EXCLUSIVE RECEIVE OFF / ON;
- the complete dump (203 messages, 202 library items) sent back after changes as the app paces it: a second dump
  equal byte for byte; 32 live edits and 8 whole programs as the app paces them; no ring overflow and no byte lost
  at the serial port in the whole plan (the F7 of a request aside, see "SysEx").

Found and fixed with it: the MOD check on load (`unitLoad`), the DSP resource limits and the 0A message (refusals,
warning, monitor), SAMPLING MAXIMUM SAMPLE LENGTH and shared SAMPLING data, START / END and the trigger bytes read
only, the CONFIG carry-over of every pair (CARRY), INMIX TO L/R 100 % and no bypass on a CONFIG change, stereo
routes after a change from another function, the GLOBAL rules (`fitGlobals`) and four GLOBAL value lists, the first
power-up's FOOTSWITCH TO (User1-99), bypass sent live (0F) and taken from the unit, Play sending programs whole, the
pacing (`gapAfter`). Left: a check on hardware; the DSP program size (DSP IS FULL) is reported by the unit, not
predicted.

## The 53 block types

Byte = function << 5 | type; size = bytes of block data; pages in order (LCD label; `*` = a modulation-only trigger byte with no page; `raw` = typed in raw).

| Byte | Function | Type | Size | Pages |
|---|---|---|---|---|
| 20h | EQUALIZATION | LOWPASS FILTER | 2 | LOWPASS Fc |
| 21h | EQUALIZATION | BANDPASS FILTER | 3 | BANDPASS Fc, BW |
| 22h | EQUALIZATION | HIGHPASS FILTER | 2 | HIGHPASS Fc |
| 23h | EQUALIZATION | LOWPASS SHELF EQ | 4 | LOWPASS, GAIN |
| 24h | EQUALIZATION | 1 BAND LOW PARAMETRIC | 5 | BANDPASS, BANDPASS GAIN, BANDPASS WIDTH |
| 25h | EQUALIZATION | 1 BAND HIGH PARAMETRIC | 5 | BP, G, BW |
| 26h | EQUALIZATION | HIGHPASS SHELF EQ | 4 | HIGHPASS, GAIN |
| 27h | EQUALIZATION | 2 BAND SWEEP SHELF EQ | 8 | LOWPASS, GAIN, HIGHPASS, GAIN |
| 28h | EQUALIZATION | 3 BAND PARAMETRIC EQ | 13 | LOWPASS, GAIN, MID BAND, BANDPASS GAIN, BANDPASS WIDTH, HIGHPASS, GAIN |
| 29h | EQUALIZATION | 4 BAND PARAMETRIC EQ | 18 | LOWPASS, GAIN, LOW MID, LOW BP GAIN, LOW BP BANDWIDTH, HIGH MID, HIGH BP GAIN, HIGH BP BANDWIDTH, HIGHPASS, GAIN |
| 2Ah | EQUALIZATION | 5 BAND GRAPHIC EQ | 5 | 63Hz, 250Hz BAND GAIN, 1KHz BAND GAIN, 4KHz BAND GAIN, 16KHz BAND GAIN |
| 2Bh | EQUALIZATION | RESONATOR | 2 | TUNING, DECAY |
| 2Ch | EQUALIZATION | MONO TREMOLO | 3 | SPEED, DEPTH, SHAPE |
| 2Dh | EQUALIZATION | STEREO TREMOLO | 3 | SPEED, DEPTH, SHAPE |
| 2Eh | EQUALIZATION | STEREO SIMULATOR | 1 | STEREO SPREAD |
| 2Fh | EQUALIZATION | SOFT OVERDRIVE | 3 | EFFECT MIX: OVERDRIVE, BRIGHTNESS, DRIVE LEVEL |
| 30h | EQUALIZATION | HARD OVERDRIVE | 3 | EFFECT MIX: OVERDRIVE, BRIGHTNESS, DRIVE LEVEL |
| 31h | EQUALIZATION | TRIGGERED PANNING | 8 | *PANNING TRIGGER 1, *PANNING TRIGGER 2, SPEED, DOPPLER, DISTANCE, RETRIGGER POINT, SWEEPING MODE, TRIGGER SOURCE |
| 32h | EQUALIZATION | PHASE INVERTER | 1 | OUTPUT PHASE |
| 40h | PITCH | MONO CHORUS | 5 | SPEED, DEPTH, FEEDBACK, CHORUS PREDELAY, CHORUS SHAPE |
| 41h | PITCH | STEREO CHORUS | 6 | SPEED, DEPTH, FEEDBACK, PREDELAY CHR1, CHR2, CHORUS SHAPE |
| 42h | PITCH | QUAD CHORUS | 7 | SPEED, DEPTH, FEEDBACK, PREDELAY CHR1, CHR2, PREDELAY CHR3, CHR4 |
| 43h | PITCH | MONO FLANGING | 4 | SPEED, DEPTH, FEEDBACK, FLANGING SHAPE |
| 44h | PITCH | STEREO FLANGING | 4 | SPEED, DEPTH, FEEDBACK, FLANGING SHAPE |
| 45h | PITCH | PHASOR | 2 | SPEED, DEPTH |
| 46h | PITCH | MONO LEZLIE | 3 | LEZLIE MOTOR, SPEED, HIGH ROTOR LEVEL |
| 47h | PITCH | STEREO LEZLIE | 4 | LEZLIE MOTOR, SPEED, HIGH ROTOR LEVEL, STEREO SEPARATION |
| 48h | PITCH | PITCH SHIFTER | 2 | PITCH SHIFT FINE, COARSE |
| 49h | PITCH | PITCH DETUNE | 1 | DETUNE AMOUNT |
| 4Ah | PITCH | RING MODULATOR | 1 | SPECTRUM SHIFT |
| 4Bh | PITCH | MONO TRIGGER FLANGE | 8 | *FLANGE TRIGGER 1, *FLANGE TRIGGER 2, SPEED, DEPTH, FEEDBACK, RETRIGGER POINT, SWEEPING MODE, TRIGGER SOURCE |
| 4Ch | PITCH | STEREO TRIG. FLANGE | 8 | *FLANGE TRIGGER 1, *FLANGE TRIGGER 2, SPEED, DEPTH, FEEDBACK, RETRIGGER POINT, SWEEPING MODE, TRIGGER SOURCE |
| 60h | DELAY | MONO DELAY | 4 | DELAY, DELAY (2), FEEDBACK |
| 61h | DELAY | STEREO DELAY | 8 | L DLY, L DLY (2), L FDBACK, R DLY, R DLY (2), R FDBACK |
| 62h | DELAY | PING PONG DELAY | 4 | DELAY, DELAY (2), FEEDBACK |
| 63h | DELAY | MULTI TAP DELAY | 26 | TAP1, TAP 1 LEVEL, L, FB, TAP2, TAP 2 LEVEL, L, FB, TAP3, TAP 3 LEVEL, L, FB, TAP4, TAP 4 LEVEL, L, FB, TAP5, TAP 5 LEVEL, L, FB, MASTER FEEDBACK |
| 64h | DELAY | TAP TEMPO MONO DELAY | 4 | DELAY, DELAY (2), FEEDBACK |
| 65h | DELAY | TAP TEMPO PING PONG | 4 | DELAY, DELAY (2), FEEDBACK |
| 66h | DELAY | SAMPLING | 14 | *SAMPLE PLAY TRIG., *SAMPLE REC TRIG., SAMPLE PLAY, REC, raw MAXIMUM SAMPLE LENGTH, raw START, raw END, PLAY TRIGGER, REC TRIGGER, MIDI NOTE#, REC OUTPUT |
| 80h | REVERBERATION | MONO ROOM | 15 | DECAY, DAMPING HI, LO, DENSITY, DIFFUSION, INPUT HIGH FREQ ROLL OFF, PREDELAY, MIX:DIRECT, GATE TRIG, GATED LEVEL, GATE HOLD, RELEASE |
| 81h | REVERBERATION | ROOM 1 | 15 | DECAY, DAMPING HI, LO, DENSITY, DIFFUSION, INPUT HIGH FREQ ROLL OFF, PREDELAY, MIX:DIRECT, GATE TRIG, GATED LEVEL, GATE HOLD, RELEASE |
| 82h | REVERBERATION | HALL 1 | 15 | DECAY, DAMPING HI, LO, DENSITY, DIFFUSION, INPUT HIGH FREQ ROLL OFF, PREDELAY, MIX:DIRECT, GATE TRIG, GATED LEVEL, GATE HOLD, RELEASE |
| 83h | REVERBERATION | PLATE 1 | 15 | DECAY, DAMPING HI, LO, DENSITY, DIFFUSION, INPUT HIGH FREQ ROLL OFF, PREDELAY, MIX:DIRECT, GATE TRIG, GATED LEVEL, GATE HOLD, RELEASE |
| 84h | REVERBERATION | CHAMBER 1 | 15 | DECAY, DAMPING HI, LO, DENSITY, DIFFUSION, INPUT HIGH FREQ ROLL OFF, PREDELAY, MIX:DIRECT, GATE TRIG, GATED LEVEL, GATE HOLD, RELEASE |
| 85h | REVERBERATION | ROOM 2 | 18 | DECAY, DAMPING HI, LO, DENSITY, DIFFUSION, INPUT HIGH FREQ ROLL OFF, PREDELAY, MIX:DIRECT, LEVEL, SPREAD, REVERBERATION SWIRL, GATE TRIG, GATED LEVEL, GATE HOLD, RELEASE |
| 86h | REVERBERATION | HALL 2 | 18 | DECAY, DAMPING HI, LO, DENSITY, DIFFUSION, INPUT HIGH FREQ ROLL OFF, PREDELAY, MIX:DIRECT, LEVEL, SPREAD, REVERBERATION SWIRL, GATE TRIG, GATED LEVEL, GATE HOLD, RELEASE |
| 87h | REVERBERATION | PLATE 2 | 18 | DECAY, DAMPING HI, LO, DENSITY, DIFFUSION, INPUT HIGH FREQ ROLL OFF, PREDELAY, MIX:DIRECT, LEVEL, SPREAD, REVERBERATION ATTACK, GATE TRIG, GATED LEVEL, GATE HOLD, RELEASE |
| 88h | REVERBERATION | CHAMBER 2 | 18 | DECAY, DAMPING HI, LO, DENSITY, DIFFUSION, INPUT HIGH FREQ ROLL OFF, PREDELAY, MIX:DIRECT, LEVEL, SPREAD, REVERBERATION ATTACK, GATE TRIG, GATED LEVEL, GATE HOLD, RELEASE |
| 89h | REVERBERATION | LARGE PLATE | 18 | DECAY, DAMPING HI, LO, DENSITY, DIFFUSION, INPUT HIGH FREQ ROLL OFF, PREDELAY, MIX:DIRECT, LEVEL, SPREAD, REVERBERATION SWIRL, GATE TRIG, GATED LEVEL, GATE HOLD, RELEASE |
| 8Ah | REVERBERATION | LARGE ROOM | 18 | DECAY, DAMPING HI, LO, DENSITY, DIFFUSION, INPUT HIGH FREQ ROLL OFF, PREDELAY, MIX:DIRECT, LEVEL, SPREAD, REVERBERATION SWIRL, GATE TRIG, GATED LEVEL, GATE HOLD, RELEASE |
| 8Bh | REVERBERATION | SPRING | 15 | DECAY, DAMPING HI, LO, DENSITY, DIFFUSION, INPUT HIGH FREQ ROLL OFF, PREDELAY, MIX:DIRECT, GATE TRIG, GATED LEVEL, GATE HOLD, RELEASE |
| 8Ch | REVERBERATION | NONLINEAR | 7 | GATE HOLD TIME, DENSITY, DIFFUSION, INPUT HIGH FREQ ROLL OFF, PREDELAY, MIX:DIRECT |
| 8Dh | REVERBERATION | REVERSE | 7 | REVERSE TIME, DENSITY, DIFFUSION, INPUT HIGH FREQ ROLL OFF, PREDELAY, MIX:DIRECT |

## Firmware references from the editor's former page texts

The page texts were rewritten in plain language (2026-11-27); these details they held are kept here.

- The program a user memory holds after the unit's initialisation (18B5): no blocks, INPUT -> OUT

## Name box

Program name: 14 characters 20h-7Fh (EDIT NAME) as the HD44780 LCD (A00) shows them (5Ch the yen sign, 7Eh / 7Fh arrows); sent with the whole program, as the name characters are (checked in the emulator). (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 62)

`fxGenerator` (`fx-generator.js`): parts as the cards (Block 1-8, each with its type, MIX, MOD 1-8, GEN 1-2, ROUTES,
the name); the eight block types are made first, then their pages. "Same block types only" (on): a block's pages come
only from a program whose block has the same type; MODs and routes only from one with the same eight types. Play sends
the whole program to the edit buffer (the unit takes about half a second); the morpher the EDIT / MIX page changes, or
the whole program when quicker. Checked on the simulator. Tests: `tests/generator-wave5.test.js`.
