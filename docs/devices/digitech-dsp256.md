# DigiTech DSP-256: MIDI implementation from the v1.05 firmware

Source: `Digitech DSP_256_1.05.zip` (`DSP_256_105.bin`, 64 KB, HD6303 code at 2000-FFFF; it shows "DIGITECH
DSP-256Version 1.05"). Work copies: `re/fx/digitech-dsp256/fw/dsp256_v105.bin` and `dsp256_v104.bin` (v1.04, the
same MIDI code); listing `re/fx/digitech-dsp256/dsp256.lst`:

    python -I tools/yamaha/hd6303_dis.py re/fx/digitech-dsp256/fw/dsp256_v105.bin 0 re/fx/digitech-dsp256/dsp256.lst $(cat re/fx/digitech-dsp256/entries.txt) --auto

The tables (`js/devices/defs/digitech-dsp256-fw.js`) and the test vectors (`tests/digitech-dsp256.vectors.json`)
come from `tools/digitech/dsp256_fw.py` (about 1.5 minutes):

    python -I tools/digitech/dsp256_fw.py re/fx/digitech-dsp256/fw/dsp256_v105.bin js/devices/defs/digitech-dsp256-fw.js --vectors tests/digitech-dsp256.vectors.json

The generator finds every address it uses by code pattern (`layout()`), so it also serves the DSP-256XL (see
`docs/devices/digitech-dsp256xl.md`); the editor is shared too (`digitech-dsp256-common.js`, thin model files).
It runs the firmware in a new HD6303 emulator (`tools/yamaha/hd6303.py`, general: it uses the opcode table of
`hd6303_dis.py`) on a board model (`tools/digitech/dsp256_board.py`): boot from reset (the empty RAM counts as a
battery failure, so the factory presets are loaded as on a new unit), then the edit display (5034h) for every value
of every page of every configuration, and the utility pages' display and value routines. Each text is what the LCD
buffer (04C2h, 2 x 16) holds afterwards. Every page was also run with other values in the other program bytes: no
text depends on them. The vectors feed MIDI bytes through the SCI interrupt (at MIDI speed) and the main-loop parser.

**Not checked on hardware** (no DSP-256 is connected): validated in an emulator of its OS instead (v1.05 and v1.04, see
"Emulator check").

## Hardware as the firmware uses it

- HD6303: internal registers 0000-001F, RAM to 1FFF (stack at 1FFE), HD44780 LCD at 0100 (instruction) / 0101
  (data), output latches 0300-0305 (DSP, key scan columns), EPROM 2000-FFFF. Reset 3DA4.
- The hand controller's 16 keys are read through port 1 bits 5-7 and the latch 0304 (timer interrupt 3E7F). Key
  codes (table 47D9): 0F / 0B parameter up / down, 07 / 03 value up / down, 06 / 02 program up / down, 08 utility,
  0C title, 0E copy, 04 compare.
- MIDI: SCI. The receive interrupt (60A3) runs a state machine (next state in 0700h) that checks the SysEx header
  and the channel, and queues the bytes (100-byte ring at 0725h); the main loop parses the queue (state in 0702h).

## Programs

A program is 22 bytes: byte 0 the configuration, bytes 1-21 the parameters of that configuration in page order
(the parameter list is 22 words at 6400h + 2Ch x configuration; each word points at the page's record, whose first
byte is the parameter's "Linked to CC" number). The 16-character title is kept apart. A value above the page's
range is shown (and set) as 0 (5E9E).

| Memory | Where |
|---|---|
| User titles 1-128 | 08CEh, 16 bytes each |
| User programs 1-128 | 10CEh, 22 bytes each |
| Configuration memories 0-26 | 1BCEh, 22 bytes each: the values a program takes when the panel switches it to that configuration (626Dh); every value change saves the program there (62A3h) |
| Settings | 1E20h-1F23h |
| Factory presets 129-256 | ROM: titles 2A82h, programs 3282h |

The 27 configurations: Mute, Dry, Stereo Chorus, Stereo Flange, Stereo Delay, 4-Tap Delay, Ultimate Reverb, Gated
Reverb, Reverse Reverb, Parametric EQ, Graphic EQ, Para+Delay+Mixer, Para+Chorus+Mix, Chorus+Room+Mix,
Delay+Room+Mixer, Chorus+Hall+Mix, Delay+Hall+Mixer, EQ+Gated+Mixer, EQ+Reverse+Mixer, Para+Cho+Dly+Mix,
Para+Fla+Dly+Mix, Cho+Dly+Room+Mix, Fla+Dly+Room+Mix, Cho+Dly+Hall+Mix, Fla+Dly+Hall+Mix, EQ+Chor+4Tap+Mix,
EQ+Flan+4Tap+Mix (0-26). Every page's label and value texts are in the generated table.

The title editor (table 4D76h) steps through space, A-Z, LCD character 1, a-z, character 2, 0-9, character 3,
! to /, : to @, [, ] to ` and { to 7Fh; the HD44780 shows 7Eh / 7Fh as arrows (factory preset 153 uses 7Fh).

After the first power-up (factory init 42F7h) the user programs hold the factory presets, each configuration memory
holds the first factory preset with that configuration (zeros for Mute and Dry), the MIDI channel is 1, the map
1:1.

## Settings (utility pages, table 46FAh: display, up, down routine per page)

| Page | Byte | Values |
|---|---|---|
| MIDI Channel | 1E21h | 0 NONE, 1-16, 17 OMNI |
| <parameter> Linked to CC | 1E22h + link number | 0-128 (CC n), 129 ChP. The selector lists 90 names (link numbers 1-92 except 23 and 90, which no page uses; 0 is unused); Bypass is 91, Repeat Hold 92 (S45F3 treats those two as switches) |
| Midi Program n is m on DSP256 | 1E7Fh + n | program 1-256 |
| Transmit ProgramChange? | 1EFFh | NO, YES |
| Hand / Foot Controller | 1F00h | FFh Hand Controller, 0 Foot Controller; with a foot controller each switch code k (1-15) does the function in 1F01h + k (No Function, Program Up / Down, Parameter Up / Down, Right, Left, Compare, Store, Name, Utility, ByPass, Repeat Hold, Patch Select; names 2A4Eh) and Patch Select loads the program in 1F12h + k |
| LCD Contrast | 1F23h | 1-10 (high four bits 0-9) |
| Dump MIDI data? / Dump program ? | | send the 41h / 42h dumps |
| Restore Presets? | | the factory init |

Byte 1E20h is the program loaded. 1F01h, 1F11h, 1F12h and 1F22h are in the dump; no page shows them.

## SysEx

`F0 00 00 10 <n> 06 <command> ... F7`: DOD / DigiTech (00 00 10), DSP-256 (06); n is the MIDI channel - 1 (with
OMNI any n; with NONE nothing is taken). Data bytes travel as pairs: bit 7, then bits 6-0.

| Command | Meaning |
|---|---|
| `00` | request: the unit sends the 41h dump at once (41F0h) |
| `41 <5718 pairs>` | all memory 08CEh-1F23h: titles, programs, configuration memories, settings |
| `42 <39 pairs>` | one program: number 0-127, 22 program bytes, 16 title characters. Stored into that user program; not loaded |
| `01 hb lo` | program request: the handler does `JSR $42` (direct page) and so runs RAM at 0042h, in v1.04 and v1.05 alike (`JSR $4204`, the 42h sender, was probably meant). Not used |
| `40 a b c d` | a DSP register write (5E65h): not used |

With MIDI Channel OMNI or NONE the unit answers no request: its sender (S42A0) leaves out channels above 16 and 0.
A whole 41h message makes the unit restart (L45CD: `jmp` to the reset code) once its last byte is in; a 41h message cut
short (F7 before the end) writes the bytes it has and does not restart.

Program change: the program map turns MIDI program 1-128 into program 1-256 (taken while the unit shows a program:
modes 0 and 2). Control changes move the parameters linked to them.

## Found by running the unit (emulator, 2026-12-01)

- **The receive ring overlaps the 42h buffer (v1.04 and v1.05).** The SCI interrupt queues every byte for the unit (its
  SysEx after the header, and B0 / C0 / D0 messages on its channel) at 0725h + index (S61CB), and both the interrupt and
  the main loop (S4423) wrap the index with `subd #$64 / bls`: the index runs 0-100, so the ring has 101 slots and slot
  100 is 0789h, the first byte of the 42h buffer (0789h-07AFh: the program number, 22 program bytes, the title). When the
  index passes slot 100 while a 42h message comes in, after its program number and before its last pair (76 of every 101
  positions), the number becomes a byte of that message and the program and title go into another user program (or, for
  the bit-7 bytes, program 1 / 2). In the emulator 24 of 30 42h messages in a row (as other software sends them) went into
  the wrong program. The DSP-256XL fixed it (wrap at 99, ring 0727h-078Ah, buffer 078Bh).
  The editor therefore writes DSP-256 programs as a 41h message cut after the program (titles 1-128, programs 1 to n, from
  the memory read last: 4148 bytes for program 1, 9736 for program 128, written as they come in, no restart) and needs
  the memory read first (Get or Read names; without it nothing is sent and the Program page says why). A live edit is
  one message (the cut 41h and the program change together) so that a queued edit is replaced by the next one; the
  Branch Library turns a 42h message from a file or the library into the same (def.rewriteOnSend) and leaves it out when no
  memory was read (def.skipOnSend).
- **A program load holds the main loop up to 236 ms** (measured for all 128 factory programs: 71-236 ms by configuration),
  while the 100-byte queue fills in 32 ms at MIDI speed; a full queue shows "Midi Data Buffer Overflow" and waits for a
  key, then restarts. def.gapAfter waits 300 ms after a program change (also on the DSP-256XL).
- **The restart after a whole 41h** takes 4.4 s (ROM checksum, initialisation, the program load); bytes in the first
  2.5 s are lost (the receiver is off). def.gapAfter waits the message's time and 5 s.
- **v1.04 differs from v1.05 only in the foot switch functions:** the same configurations, pages, texts, factory
  presets, dump layout and messages (tools/digitech/dsp256_fw.py run on both images: equal output but the list), but its
  function list (2A3Fh) has no Repeat Hold, so Patch Select is 12, not 13 (its value page stops at 12). The Settings page
  has a Firmware choice (v1.05 / v1.04) for that list.
- The configuration switch on the panel (Configuration page, value up) loads the next configuration's memory exactly as
  the editor's Configuration list does; the panel also saves the program it leaves into its configuration's memory
  (S62A3, on every value change). Programs written and loaded over MIDI leave the memories alone, so the editor's copy
  follows the last read.
- The panel's keys are a 4 x 3 matrix on port 1 (0305h selects the column) and a remote's 4-bit code on 0200h (active
  low, 0Fh none; codes through table 47D9h in Hand Controller mode, the switch functions in Foot Controller mode).

## Emulator check

`tools/digitech/emu/` runs the DSP-256 firmware (v1.05 and v1.04) from its reset vector in the HD6303 core of
`tools/yamaha/hd6303.mjs` (its on-chip timer and serial port; the SCI clock comes from outside, so the E clock is taken
from the delay routines: 1 MHz, S3F0F counts 250 x 4 cycles per millisecond): board `board.mjs` (RAM 0020-1FFF, the LCD,
the key matrix and the remote input, the latches; boot with empty RAM: "Battery Failure", a key, the factory
initialisation), plan `check_editor.mjs` through the editor's own functions (requests, object fetch, writeParam +
sendParam, sendAll, Rename, slots fetch / store / recall / scanBank, the Settings actions, fullDump with libraryItems /
fromSyx, rewriteOnSend, gapAfter; messages paced as the app's client sends them), quick plan in
`tests/digitech-emu.test.js` (skipped without the images). 15 checks on each image, all equal:

- the first power-up memory (5718 bytes) equals the editor's First power-up contents;
- the request (def.requests, Settings Get, Program Get) answered with the whole memory, equal to the RAM;
- all 128 factory presets played through the program map equal the editor's copies (program and title as loaded);
- 1291 live edits (both ends and the middle of every page of all 27 configurations, each in another user program)
  stored and loaded (edit buffer 0436h, title 0416h, current program 1E20h);
- the Configuration list against the panel's own configuration switch;
- Rename with every character of the title list, shown on the LCD;
- stores into user programs 1, 2, 3, 64, 65, 127, 128, read back with Read names and slot Edit, played;
- the Generator's Play into user program 34 (row 62a), from no memory read: the program read first (the backup) equals
  the RAM, four generated programs written and loaded as the page sends them, the backup's library message reads back
  as it, the backup written back and read back equal, the whole memory as before;
- every setting at both ends sent whole (the unit restarts) and read back; settings at work: MIDI Channel 5 / OMNI /
  NONE, the program map, LCD contrast, a CC link, a foot switch with Patch Select (and the function list's length
  against the unit's value page);
- the complete dump, sent back after two stores, equal; 10 stores and 10 writes back to back with the editor's pacing;
- the 42h message as other software sends it (24 of 30 in the wrong program: the ring overlap above);
- no receive overflow, MIDI error or illegal opcode in the plan.

    node tools/digitech/emu/check_editor.mjs dsp256 dsp256v104     (about 1.5 minutes each; --quick for the test's plan)

## The editor

- Program: the configuration (switching it loads that configuration's memory, as the panel does: from the memory read
  with Settings, else as after the first power-up), every page of the configuration with the LCD text of every value,
  the 21 bytes as numbers, the title (Rename). The unit has no edit-buffer message: each change writes the program into
  the chosen user program and loads it with a program change; on the DSP-256 the write is the memory up to that program
  (a cut 41h, see above), on the DSP-256XL a 42h message. Slots: user programs 1-128 (read from the 41h dump, stored the
  same way) and the factory presets 129-256 (from the firmware). Gallery of the configurations.
- Settings: the whole 41h dump (MIDI, program map, Linked to CC, foot controller, configuration memories). Send writes
  the whole memory back (the user programs too, as read); the unit restarts. Firmware choice (v1.05 / v1.04) for the
  foot switch function list.
- Complete dump (Branch Library): the 00 request, one 41h answer (128 program items and the memory); sent back whole.
- Translator (Head Library): reverb, delay, chorus / flange and EQ blocks from the configuration, values as fractions of
  the pages' ranges; exact bytes and title in extra.

## Open

- A hardware check (the emulator check stands in for it).
- The 01h program request (jumps to 0042h): what a real unit does with it (never sent).
- The E clock (1 MHz from the delay loops): the program load and restart times scale with it.

## Name box

Title: 16 characters of the title editor's list (table 4D76h: space, A-Z, LCD characters 1-3, a-z, 0-9, punctuation without 5Ch, 7Eh / 7Fh the arrows), written with the program into the chosen user program as every change is (checked in the emulator: stored, loaded and shown). (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue rows 62, 62a)

`fxGenerator` (`fx-generator.js`, in the shared DSP-256 code: also the XL): the configuration first and its own part,
then the cards; "Same configuration only" (on); the bytes as typed numbers left alone.

The unit has no edit buffer, so Play (and the morpher, the Patch Maker) writes the result into the user program chosen
on the Program page and loads it (`generator.playInto`, generic: `js/devices/generic/views/generator.js`):

1. Before the first write the editor reads that program from the unit (the whole memory, as Get does) and keeps it: in
   the editor and as a Branch Library entry "Backup of user program N before the Generator" (its 42h message; marked
   until settled). The page says which program it writes into and, while a result is there, what it held.
2. Leaving the Generator page (another page of the DSP-256, Settings, the Head Library) while a result is in the program
   asks: keep the result, or put the backup back (written, then read back and compared; a difference is reported and
   the backup stays open). Leaving the device (another device, the home page) asks the same before it closes, with
   Stay (shell `route()` through the module's `beforeLeave()`). A Store into that program settles it too. A backup left
   unsettled (the page closed, a reload) is offered again when the Generator page opens.
3. Store (Program page slot list and the Generator page) and Write and load first say which user program they replace
   and the title it holds now, with Cancel (`slots.storeQuestion`, `sendAll.question`).

After a reload the editor's copy of the memory is gone: the first write reads it again (the DSP-256 writes a program as
the memory up to it). Checked with the simulator (`tests/generator-playinto.test.js`) and on the firmware in the emulator
(`check_editor.mjs`, "the Generator's Play into user program 34"); no unit connected. Tests also in
`tests/generator-wave5.test.js`.
