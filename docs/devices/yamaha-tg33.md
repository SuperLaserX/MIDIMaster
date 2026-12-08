# Yamaha TG33

Vector synthesis module (1990): two AWM sample elements (A, C) and two 2-operator FM elements (B, D), mixed and
detuned by a joystick whose movements a voice records as two vectors. Editor: `js/devices/defs/yamaha-tg33.js`
(data `yamaha-tg33-bulk.js`, generated tables `yamaha-tg33-fw.js`, the Vector page `yamaha-tg33-vector.js` with
`yamaha-tg33-vector-data.js`, translators `yamaha-tg33-translate.js`). Work notes: `yamaha-tg33-handoff.md`.

## Sources

- OS 1.05 (14 Sep 1990): `z:\firmwares\Yamaha - TG-33_OS.zip`, two 27C010 EPROMs, extracted into `re/tg33/fw/`
  (`ic2.bin` XI117 at 80000h, `ic3.bin` XI118 at A0000h). CPU Hitachi H8/523 (H8/500 family, maximum mode). Its
  internal mask ROM (vector table, reset, some routines) is not dumped; the external ROMs hold the rest.
- `tools/yamaha/h8500_dis.py` (disassembler) and `tools/yamaha/h8500.mjs` (CPU), ported from MAME's H8/500 core;
  `tools/yamaha/tg33_machine.mjs` the board (ROMs, RAM 40000-5FFFFh, HD44780 LCD at 60000h / 60001h, A/D, internal-ROM
  calls skipped). The OS's own SysEx parser (B8C54) and page routines run in it.
- Checked on the user's TG33 (port "MIDI (OCTA-CAPTURE)").

## MIDI

| Message | |
|---|---|
| `F0 43 2n 7E 'LM  0012' tt F7` | request: VE voice edit buffer, VC 64 internal voices, ME multi edit buffer (Multi mode only), MU 16 multis, SY system |
| `F0 43 0n 7E cc cc 'LM  0012' tt data cs F7` | bulk (count 7-bit split; checksum the two's complement of the 7-bit sum of header and data). VC: 16 blocks of 4 voices in one message, blocks 2-16 without the header |
| `F0 43 1n 26 gg st tt f1 f2 b1 b2 v1 v2 F7` | parameter change: byte f (f1 x 128 + f2) of area gg gets value v, keeping the bits b (b = FFh: the whole byte); st is the page the TG33 then shows; tt the element or part |

Areas: 0 voice common (00-19h), 1 vector (8Eh +), 2 element (A / C: pair bytes 0-9; B / D: 16h-1Fh, 21h, 2Dh), 3 element
envelope (A / C: 08h, 0Bh-13h; B / D: 1Eh, 2Fh-37h), 4 multi (common, or part tt at 20h + 9tt), 5 master (system
bytes 1, 4, 5), 6 MIDI (system bytes 0-3). The parser also takes `PK  2203` bulks (VM, AE: SY22 data).

The unit needs about a second between requests (answers were missed at 0.2 s); the 64-voice bulk (37 631 bytes)
takes about 12 s to arrive. A VC or MU bulk sent to the TG33 writes the 64 internal voices or the 16 multis (checked
on the unit: a changed name read back, then the backup restored).

## Data (the OS's RAM layout)

Bulk data is the RAM structure byte by byte; a byte flagged in the OS's table (ic3 B8000h for a voice, B8038h for a
multi) goes as two bytes (top bit, low 7 bits). Voice 444 bytes (587 in a bulk), multi 176 (208), system 6 (9).

Voice: common 00-19h (configuration, effect, name 0Ch-13h, pitch bend, wheel and after touch switches, EG delay
rate, AR / RR offsets; 03-05h and 07-0Bh unused), element A 1Ah (22 bytes), B 30h (36), C 54h, D 6Ah, vector:
level rate 8Eh, detune rate 8Fh, 50 level steps from 90h and 50 detune steps from 126h (time, X, Y each).

## What the TG33 does with a change (found running its OS, checked on the unit)

- A wave change loads the wave's own LFO and detune (AWM) or operator settings (FM) into the element.
- An EG type other than USER loads its envelope (PRESET: the wave's own).
- Setting AM depth switches the element's AM on (bit 4 AWM, bit 5 FM).
- A level change sets the MAX bits (D1R byte bits 6-7): the first of IL, AL, D1L, D2L with the highest level.
- An FM element's DELAY switch sets the modulator's delay bit too.
- Pan takes 0-4, Rate Scaling 0-7; step 50's time stays End.

The editor does the same to its copy (the parameters' `after` hooks); tests/yamaha-tg33.test.js runs every
parameter change through the OS's parser in the emulator and compares.

## Voice memory and program changes (checked on the unit, 2026-12-07)

- Program changes 0-63 select the internal voices I11-I88; 64-127 select nothing (voice mode, Program Change on).
  Presets P11-P88 are chosen on the panel only. The user keeps Program Change **on** (switched on 2026-12-07: system
  byte 1 bit 0, the SY dump reads `fd`).
- In Multi mode a program change on channel n sets part n's voice in the multi edit buffer (PC 4 on channel 1: part 1
  voice 1 -> 4; the voice edit buffer unchanged). The multi edit buffer request (ME) is answered in Multi mode only
  (no answer in voice mode, answered in Multi mode: both on the unit).
- The editor's voice slots (Voice page, the multi parts, the Vector page): one VC read (14.8 s) gives the 64 internal
  voices and their names, kept for the session. Edit: with Program Change on (the System page as read) and the TG33
  in voice mode (no answer to ME within 0.8 s), a program change selects the voice and the edit buffer is read back;
  otherwise the voice from the bank read goes to the edit buffer as a VE bulk. Preset names come from the OS
  (PRESET_VOICES); a preset is read from the edit buffer after choosing it on the TG33.
- Demo mode runs the definition's simulator (`simulate`): 64 demo voices (some with vector shapes), the requests
  answered (ME in Multi mode only), bulks, parameter changes and program changes taken (Multi mode: the part's voice).

## Complete dump (checked on the unit, 2026-12-07)

The user's complete dumps came back without the voices or without the multis (and the System). On the unit
(`re/tg33/live/dump_timing*.json`, `dump_gap_*.json`):
- The 64 voices are one message that ends 14.8 s after the request; the step waited 15 s, and the browser hands a
  SysEx message over only once it is whole.
- The TG33 drops a request that comes while it is sending (the multis request during the voice bank) and one that
  comes the moment its multis end (every time with no gap; every request answered with 50 ms and more).

The dump now asks for VE, ME, VC, MU, SY, each 100 ms after the last reply (`gap`), once more when nothing came
(`retry`), with a 30 s wait for the voices, and each step takes only its own bulk type (`accept`): a late bank is
kept with its step and the next request goes again (generic/fulldump.js). Run with the app's code against the unit
(through a Python MIDI bridge): all five in 16.8 s (`re/tg33/live/fulldump_live1.json`); the old steps on the same
path lost the multis in one run and the voices and System in the next (`fulldump_old1/2.json`).

## Multi: the two groups

Found drawing the multi pages with each ASSIGN MODE (the first sweep ran at 32/0, where these show `*`):

| Page | Byte | Meaning |
|---|---|---|
| ASSIGN MODE `G1/G2=` | 15h: 0 32/0, 1 24/8, 2 16/16 | how many of the 32 notes each group of parts gets (3 and up draw 16/16) |
| SEND `CH n Group=` | part byte 0, bit 2: group 1 / 2 | the group a part plays in; `*` with 32/0 |
| OUTPUT SELECT `G1= G2=` | 07h bit 0 G1, bit 1 G2: out1 / out2 | each group's output; G2 `***` with 32/0 |
| EFFECT SEND `G1= G2=` | 05h G1, 06h G2 (0-127) | each group's effect send; `***` when the group goes to out2 (no effect there) or, for G2, with 32/0 |

Two reviews describe it the same way: a maximum polyphony per output group, 32 notes in all, fewer with four-element
voices (the manual's "Multi Play Polyphony and Dynamic Voice Allocation", p. 41, was not readable online). The
editor shows the group and G2 settings read only where the TG33 shows `*`. Bytes no multi page reads (common 02-04h,
08-0Ch, 16-1Fh; part bytes 7-8, 7 holds 2 in every stored multi) are kept read only and hidden.

## Vector page

The user (2026-12-07) asked for every idea at once, to see which works best; changes go to the TG33 as they are made;
recording, the play preview and the A/B/C/D mix wanted. One page, `yamaha-tg33-vector.js`:

1. **Joystick:** the steps as a numbered path on the square (A top, B bottom, C right, D left); points dragged, a
   line clicked to add a step there, a double click to add one at the end; a Rpt vector draws its way back.
2. **Timeline:** X and Y over time and the four meters under them (one pass, two for a Rpt vector); a step's line
   dragged sideways sets the time to it, its dots dragged up and down X and Y.
3. **Step table:** time 1-254 (the last step End or Rpt), X and Y -31..+31, a mini mix per step; + adds a copy, −
   removes.
4. **Play:** note 60 on the voice's channel (the TG33 plays its own vector) while a cursor runs along the path, the
   timeline and the meters.
5. **Record:** a movement drawn with the mouse, or from two controllers learned from a MIDI input; sampled once per
   time unit (the Vector Rate), repeats merged, thinned to 50 steps (49 when looping).
6. **Tools:** start shapes (centre, A to C, B to D, across, circle, figure eight), reverse, mirror, rotate, shrink,
   grow, even times, twice as slow / fast, copy to the other vector.

Up to 12 changed bytes go as parameter changes (area 1), more (a tool, a recording) as the whole voice. Checked on
the unit: 14 step changes over both vectors (a Rpt and an End ending) left its voice equal to the editor's copy.

The meters are the TG33's own: its L.ED / D.ED pages draw a 0-7 bar per element from table 82A98h (routine 941BE),
X and Y quartered to 0-14; `mixAt` equals the emulated pages at all 1 024 positions swept
(`tools/yamaha/tg33_vector.mjs`, tests/yamaha-tg33-vector.test.js). How the TG33 moves between steps is in its
internal ROM (not dumped): the play cursor moves in straight lines, an assumption. A step's time is how long the
move to the next step takes; a looping vector holds 49 steps, as step 50 is always End.

## Head Library

`yamaha-tg33-translate.js`: the voice's elements as oscillators (A, B, C, D), their waves as `rom:<name>` or the
synth waves the alias table names (OSC:Saw 1, OSC 1:Square...), element A's envelope and LFO as the voice's, the
level vector's first position as the balance of A and B, the effect by kind. Into a TG33: an FM element gets an FM
wave and loads its operators, as the TG33 does; the envelope (USER) and LFO go to every element; the filter,
pitch envelope and fine tune are reported as dropped. A multi's 16 parts are channels 1-16 (no setting: multi mode
is fixed so); another instrument's parts go to their channel's part, the voices left to choose. Both keep the whole
data, so a TG33 voice or multi comes back byte for byte (all 64 voices and 16 multis of the unit are tested).

## Values

Every value text is what the OS's own pages draw (tools/yamaha/tg33_texts.mjs sweeps every byte a page reads through
0-255), the limits from its edit calls (tools/yamaha/tg33_ranges.py). Levels are 0-127 bytes shown 99-0 through the
OS's scale (two bytes can show the same number); EG delay rate, LFO delay and rate 0-127 bytes shown 0-99 (tables
85A31h / 85AB1h). The LFO waves are named from the shapes the LFO page draws. Bytes no page shows (the FM
modulators, DT1 / DT2, CONNECT, reserved bytes) carry the names of Yamaha's voice data and are read only.
