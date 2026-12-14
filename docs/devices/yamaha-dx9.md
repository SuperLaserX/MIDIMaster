# Yamaha DX9

Definition: `js/devices/defs/yamaha-dx9.js`: the DX7 definition (`yamaha-dx7.md`) with the DX9's
parameters marked, and its Function page. **Validated in an emulator of its OS, not on hardware** (no DX9
was connected; section "Emulator check").

## From the firmware

`z:/firmwares/Yamaha-DX9-IG11470-YA3128.zip` (Intel HEX, converted to `re/dx/fw/dx9/dx9.bin`,
16 KB at C000h; listing `re/dx/dx9.lst`):

- The DX9 sends a voice as the DX7's single-voice bulk (F231 with the header at F262:
  `F0 43 00 00 01 1B`, then the 155 bytes it builds at 0DCA, checksum) and its memory as the DX7's
  32-voice bulk (header at F27A: `F0 43 00 09 20 00`, 4096 bytes from 0F00; 20 voices used). The
  channel byte is fixed: it always sends on MIDI channel 1.
- Table F0B9 maps each DX9 parameter to a DX7 parameter number (used for its parameter-change
  messages): DX7 operators 6, 5, 4 and 3 (EG rates and levels, R SCALE DEPTH, RATE SCALING,
  A MOD SENS., OUTPUT LEVEL, F COARSE, F FINE, OSC DETUNE), and ALGORITHM, FEEDBACK, OSC KEY SYNC,
  LFO SPEED, DELAY, PM DEPTH, AM DEPTH, WAVE, P MOD SENS. and MIDDLE C. Its screens (E7AD-EA4E)
  name the same things (ALGORITHM, FEEDBACK, A MOD SENS., P MOD SENS., F COARSE, OUTPUT, MIDDLE C,
  OSC KEY SYNC, TRIANGLE, SAW DWN...).

## Editor

The DX7 voice page, with every DX7 parameter the DX9 does not use marked "Not used by the DX9"
(operators 1-2, break point, left depth and the curves, key velocity, oscillator mode, the pitch EG,
LFO KEY SYNC), so a DX9 voice is edited exactly and still loads into a DX7. Voices and the bank are
received when the DX9 sends them (it answers no requests in this editor; not checked), and sent as
DX7 messages.

## Algorithms and receiver (2026-11-26)

- ALGORITHM 1-8 are DX7 algorithms 1, 14, 8, 7, 5, 22, 31 and 32 (table D0D4: the sender F34A
  converts the DX9's own number, the receivers F576 / F6B2 look a received DX7 number up in it). The
  editor's algorithm list names them "1 (DX7 1)" ... "8 (DX7 32)"; the algorithm card picks only
  those (the other 24 stay listed as DX7-only, for DX7 voices kept as they are).
- Receiver (SysEx states C5B8, switch helper DC32: `hd6303_dis.py dx9.bin C000 OUT sw:DC32 --auto`):
  status 0n / 1n on the DX9's MIDI CH (15D7h); 2n (dump requests) is refused. Bulks (format 0 with
  count 011Bh, format 9 with 2000h) need SYS INFO AVAIL (15D8h), the 32 voices also MEM. PROTECT off
  (15DAh). Parameter changes: group 0 (voice, with SYS INFO AVAIL, F495), groups 1-2 ignored, group 3
  (byte 0Ch) as below.
- Its screens (E7AD-E96B) use the DX7's words (ALGORITHM, FEEDBACK, A MOD SENS., P MOD SENS., F
  COARSE, F FINE, OSC DETUNE, OUTPUT, MIDDLE C, OSC KEY SYNC), so the DX7 labels stay.

## Group 3: function settings and panel buttons (2026-11-30)

`F0 43 1n 0C pp vv F7` (receiver C649): numbers 41h-4Dh are the function settings (F59C, with SYS INFO
AVAIL), stored at 15CAh + pp - 41h; numbers 0-1Bh are the panel buttons (F5C7, value 7Fh; button 4 only
with value 0). Named from the FUNCTION CONTROL screens of the DX9 itself (its LCD read in the emulated
OS, each page stepped to its ends; maxima also in the page table E134: address, maximum):

| Number | RAM | Screen (number button) | Range |
|---|---|---|---|
| 41h | 15CA | MASTER TUNE ADJ (1; set with the data entry slider, no number shown) | 0-127 |
| 42h | 15CB | POLY MODE / MONO MODE (2) | 0-1 |
| 43h | 15CC | P BEND RANGE= (3) | 0-12 |
| 44h | 15CD | FULL TIME PORTA / FINGERED PORTA (4; FINGERED only in MONO MODE) | 0-1 |
| 45h | 15CE | PORTA TIME  = (5) | 0-99 |
| 46h-49h | 15CF-15D2 | WHEEL RANGE = (11), WHEEL PITCH, WHEEL AMP, WHEEL EG B. (12-14) :OFF / : ON | 0-99, 0-1 |
| 4Ah-4Dh | 15D3-15D6 | BREATH RANGE= (15), BREATH PITCH, BREATH AMP, BREATH EG B. (16-18) | 0-99, 0-1 |

Not in group 3: MIDI CH / SYS INFO AVAIL / UNAVAIL / MIDI TRANSMIT ? (button 6, pressed again), tape
(7-10), EDIT RECALL ? / VOICE INIT ? / BATTERY VOLT= (19), MEM. PROTECT (20).

Panel buttons (number = button): 0 the data entry slider (its position applied to the shown parameter,
E39A), 1 YES / +1, 2 NO / -1, 3 STORE (MEMORY PROTECT shown while protected), 4 (value 0) leaves STORE
for MEMORY SELECT, 5 FUNCTION, 6 EDIT, 7 MEMORY SELECT, 8-27 the number buttons 1-20.

The editor's **Function** page sends 41h-4Dh as group 3 (`functionGroup: 3` in the shared builder). The
DX9 cannot report them: it sends a setting when its page is selected (E0D2-E10C: F040, the page's value
as a group 3 change), and its +1 / -1 and slider as control changes 60h / 61h / 6. The editor takes the
first.

## Program changes, F7, MIDDLE C

- A program change selects a voice only in MEMORY SELECT mode (C4E2; as the number buttons, 20 and up =
  20). The editor's Play sends the MEMORY SELECT button (group 3 number 7) first.
- The DX9 sends no F7: its voice and 32-voice dumps end with the checksum (F231, F299), its parameter
  changes with the value (F040). Every 64 timer interrupts (about 80 ms) with nothing else to send it
  sends a bare F0 43 (D89B / C427). The editor completes such a message when one arrives; a computer's MIDI
  input may drop an unterminated SysEx before the editor sees it (not checked on hardware).
- MIDDLE C is C2-C4 on the DX9 (12-36; its receiver F727 takes value - 12). Its clamp at F72C-F730 loads
  the wrong register: a whole voice (or a bank voice) with MIDDLE C at C4 or higher arrives with LFO WAVE
  TRIANGLE and P MOD SENS. 3. The editor offers C2-C4 and sends LFO WAVE and P MOD SENS. again after a voice
  at C4; in a 32-voice bulk the DX9 changes them (factory ROM1 A voice 14 shows it).
- Received voices: the DX9 keeps a received voice in 1500h, unpacks it into its edit layout 1583h (DCC8)
  and selects it as voice 20 (ED63); live edits (group 0) go to 1583h through table F500.

## Emulator check

`node tools/yamaha/check_editor.mjs dx9` (test: `tests/yamaha-dx-emu.test.js`, skipped without the
firmware) runs the DX9 OS in `tools/yamaha/dx_emu.mjs`: RAM 0800h-17FFh, the MIDI rings (in 0AAAh-0DC9h,
pointers 00DD / 00DF), the LCD at 0028h / 0029h, the A/D converter (channel at 0024h, done on port 1 bit
4, value at 0022h: pitch bend, wheel, breath, data entry slider, battery), the EGS at 1800h as latches.
SYS INFO AVAIL on and MEM. PROTECT off are set as on its panel. 13 checks, all equal:

- a whole voice (format 0) and every DX9 parameter as a live edit (70 changes, twice) and at both range
  ends: the DX9's own dump of its edit (packed by DC68, sent by F188) equal in the DX9 parameters, and
  the dump ends without F7;
- the 32 voices stored (format 9); Play (MEMORY SELECT + program change) of voices 1-20: the voice the
  DX9 sends (F172) equal, but the MIDDLE C fault above (shown); MIDI TRANSMIT from its panel: the bulk,
  completed by the editor, equal;
- every function setting (group 3) in its RAM place; a page selected on the DX9 reports its value and the
  editor takes it; another channel ignored.

## Open

- Not checked on a DX9 (validated in the emulated OS).
- Whether a computer's MIDI input passes the DX9's unterminated SysEx on.

## Name box

Voice name: kept by the editor only. The DX9 keeps no names: it sends every voice named "DX9." with its number (F36B), so the box sends nothing (10 characters 20h-7Fh, as a DX7 shows them). (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 59)

The Generator page is the generic one (`js/devices/generic/generator.js`, `views/generator.js`); the family's settings are `voiceGenerator` in yamaha-dx-voice.js, switched on by buildDX (yamaha-dx.js) with the DX9's own `generator` in yamaha-dx9.js.
- Parts: the Voice tab's cards, Algorithm first (Algorithm, LFO, Voice: no pitch EG), and OP3-OP6 (the DX9's four operators) (each operator tab); the name is its own part. Genetics keeps ticked parts from the mother; the Patch Maker takes each part from another voice.
- Left alone: the operator on/off switches (edit buffer only, not in a voice dump: every result has all 6 on, as a voice the DX9 loads), the name characters (the name box is bred on its own); the DX7 settings the DX9 does not use (kept as they are: OP1 and OP2, the keyboard level scaling but R SCALE DEPTH, KEY VELOCITY, OSC MODE, LFO KEY SYNC, the pitch EG).
- Algorithm: made first. **Keep operator roles** (a switch above the tools, on by default): an operator's settings come only from a voice in which it is a carrier (or a modulator) as in the result's algorithm. A child takes such an operator from the parent whose algorithm it has; the morpher changes it half way, with the algorithm; the Patch Maker keeps it as the first part's voice (Algorithm) and says which. Off: from any voice. Voices on the same algorithm (or the same carriers) are not affected. Tick Algorithm under "Keep the mother's" to keep the mother's algorithm.
- Algorithms: only the DX9's eight (DX7 1, 14, 8, 7, 5, 22, 31, 32: `range` values); a parent on another one gives the nearest of them.
- Sending: Play sends the voice as the editor's Send does (format 0 on channel 1, LFO WAVE and P MOD SENS. again after a voice with MIDDLE C C4 or higher). The morpher sends it once, then a change as its parameter change when that is quicker, else the whole voice: each SysEx message waits the DX9's pause (60 ms or more), so the whole voice goes once two or three values change (`shorter: 'time'`), and whenever a changed value is one the DX9 takes no change of in the voice before (`locks`). The DX9 keeps no names, so a step whose name changes goes whole.
- Checked in the emulator of its OS (`node tools/yamaha/check_editor.mjs dx9`, the generator steps): 11 generated voices (random, mix, mix with roles off, mutate, patch maker, four morph steps, a pad move) sent whole and as the changes from the one before, and every parameter that differs between two random voices changed alone: the edit buffer equal after each.
- Speed (Node, this PC): a brood of 16 about 10 ms.
