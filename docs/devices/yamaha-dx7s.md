# Yamaha DX7s

Definition: `js/devices/defs/yamaha-dx7s.js` (+ `yamaha-dx7s-data.js`): the DX7II definition
(`yamaha-dx7ii.md`) with one voice per performance, the DX7II's micro tuning and fractional scaling
objects, and the DX7s's own labels, value texts, ranges, performance and system pages. Tests:
`tests/yamaha-dx7ii.test.js` ("DX7s: ...").
**Checked against its own v1.3 OS in an emulator ("Emulator check" below), not yet on a DX7s.**

The DX7s v1.3 firmware (`z:/firmwares/Yamaha DX7S V1.3 with service manual - 27C256.zip`, 32 KB,
with the service manual) holds the same bulk headers as the DX7II ("LM  8973PE", "LM  8973PM",
"LM  8973S ", "LM  MCRYE", "LM  MCRYM", "LM  MCRYC", "LM  FKSYE", "LM  FKSYC" at 4CB5) and has no
dual or split voice mode texts, so it reads and sends the DX7II's voice, additional data and
performance formats; a performance from another model loads with voice mode single (reported).

Its MIDI receiver (listing `re/dx/dx7s.lst`: `python -I tools/yamaha/hd6303_dis.py ROM 8000 OUT
sw:A97B --auto`; SCI vector BE8B, SysEx states BF45, parameter groups C273) takes the same
parameter changes as the DX7II v1.9: 00/01 the voice, 04 the master tuning, 18h the additional data
(numbers 0-49h, so bytes 39-48 as 40h-49h; 7Eh micro tuning key, 7Fh fractional scaling; 5Ah a
reset), 19h the performance (0-34h, stored from 2FF2h) and the system setup (40h-52h from 3058h, 53h
memory protect), 1Bh the panel switches. Its screens use shorter words ("Osc detune =", "Unison
detune=", "Master tune =", "Omni mode   :", "Local       :", "Note on/off:", "Program SW [  ] Trns
#", "Device number=", ">Micro tune<", "Soft"); the labels here are the DX7II's longer ones.

Its 64 internal voices are kept as the DX7II keeps them (VMEM at 2000h and 3000h): a request answers
with the bank of system byte 12 (3064h, sender CA0D), a received bulk goes to that of byte 13 (3065h,
C256; refused while memory protect is on, 30BEh), and a program change in voice play mode (RAM 3192h
= 0, routine 8A1C from C022) selects I01-I64 with 0-63 and C01-C64 with 64-127 (bit 6 = cartridge;
in performance play mode, 3192h = 1, bit 5 is the cartridge's performances). So the slot list is the
DX7II's: I01-I32, I33-I64 and C01-C64, the banks switched with 19h 4Ch / 4Dh.

## Its own pages (v1.3)

Each edit page has a number (RAM 36A1h) and a sub-page (319Fh + page - 6, or - 12 from 10h on).
Table 9B1C gives, per page, the list of bytes it edits; 99A5 resolves an entry: pages 6-0Ch to the
voice (28C6h, operator entries 0-14h + 21 x operator; on the scaling page entry 0, the sensitivity
page's "A mod sens.", the LFO page's mode and the first three PEG entries to the additional data at
2961h instead), 10h-19h to the additional data (group 18h, entries above 26h numbered + 19h, so
47 = 48h), 1Ah-1Ch to the performance (2FF2h, group 19h) and 1Eh-1Fh to the system setup (3058h, 19h
40h + byte). Table 9BCD / 9BED gives the maxima in the same order, and each label group is followed
by its pointer table:

| Page | Bytes (9B1C) | Labels |
|---|---|---|
| 6 common | VCED 134, 135, 136, 144, 145 | DEA9: Algorithm select, Feedback, Osc key sync, Middle C, Name |
| 7 oscillator | op 17, 18, 19, 20 | "Frequency(Ratio)" / "Fixed freq (Hz)" (D1B0), DEF3: F-coarse, F-fine, Osc detune |
| 8 EG | op 0 (rates), 4 (levels), 13 | DF14: EG-R, EG-L, Rate scaling |
| 9 scaling | ACED 0-5, op 16, 8, 11, 12, 9, 10 | DF76: Scal. mode (nomal / frac.), Output level, Break point, L-curve, R-curve, L-depth, R-depth (curves -LIN -EXP +EXP +LIN, DF98) |
| 0Ah sensitivity | op 15, ACED 6-11, VCED 143 | DFDD: Key velocity, A mod sens. (the additional data's Ams 0-7), P mod sens. |
| 0Bh LFO | VCED 141, 142, 137, 138, ACED 13, VCED 139, 140 | E041: LFO key sync, LFO wave (Triangl, Saw dwn, Saw up, Square, Sine, S/Hold), LFO speed, LFO delay, LFO mode (Single / Multi, D39B), LFO PM depth, LFO AM depth |
| 0Ch pitch EG | ACED 12, 14, 38, VCED 126, 130 | E0C3: PEG range (8oct, 2oct, 1oct, 1/2oct), PEG velocity, PEG scaling, PEGR, PEGL |
| 16h key mode | ACED 15, 47 | E21A: KeyMode (Poly, Mono, Uni Poly, Uni Mono), Unison detune |
| 17h bend, portamento | ACED 18, 16, 17, 20, 22, 21, 19 | E2F1: PB mode (Normal, Lowest, Highest, Key-on), P-bend range, P-bend step; portamento mode "Sus-key p" retain / follow (poly) or Fingerd porta / Full time porta (mono, D8A3); E2F9: Porta time, Porta step, Random pitch |
| 18h controllers | ACED 23-25, 30-37 | E399: MW / BC / AT PM depth, AM depth, EG-bias, P-bias |
| 19h controllers | ACED 48, 26-29, 39-46 | "FC1 -> CS1 :", FC1 / FC2 / MC PM depth, AM depth, EG-bias, volume |
| 1Ah performance | PCED 10, 12, 17, 18 | E4C9: FS (sustain, portamento, key hold, Soft), FS soft, CS1, CS2 (destinations E92E: 22 names, then six per operator name, D7CF) |
| 1Bh | PCED 16, 8 | E517: Total volume, Forced damp |
| 1Ch | PCED 1, 3, 13, 31 | Voice number, >Micro tune< (D6A6: 1-11 by name, then User 1-2 [INT], User 3-65 [CRT 1-63]; Key for tables 1-4, flats from C, Pure(minor) sharps from A), Key shift, Name |
| 1Eh Midi edit | system 0, 2, 4, 11, 5, 7, 8, 9, 10, 21+ | E69E: Trns ch (off = 16 in byte 0, 8750), Recv ch, Omni mode, Local, IN control#, CS1 control#, CS2 control#, Note on/off, PC trns (off, Normal, Memory), Program SW [n] Trns #; "After touch" is RAM 3E9Fh, not in the setup |
| 1Fh Exclusive | system 15, 14, 13, 12 | E76E: Exclusive, Device number, Recv block, Trns block (1-32 / 33-64) |

Every maximum is the DX7II's except the micro tuning table (4Bh: the DX7II stops at 4Ah, CRT 62).
When it loads a performance the DX7s sets voice mode 0, the micro tuning / sustain / foot switch A/B
bytes 5, 9, 11 to 1 and the slider switches (19) to 5 (8C91); bytes 2, 6, 7, 14, 15 and 20-30 are
never read. The system setup's bytes 1, 3, 6 and 19 have no page and no reference (initial values
B186: byte 19 = 1; program change table 0-63, B178). The editor shows the unused bytes read-only.

## Emulator check

`node tools/yamaha/check_editor.mjs dx7s` (test: `tests/yamaha-dx-emu.test.js`, skipped without the firmware) runs
the v1.3 OS (`re/dx/fw/dx7s/`) in `tools/yamaha/dx_emu.mjs` with the same plan as the DX7II (`dx7iiFamily` in
`check_editor.mjs`): an HD6303Y like the DX7II's, ROM 8000h-FFFFh, RAM 2000h-3FFFh twice with the bank chosen by
port 5 bit 6 (AEDF / ACE2 set it around each access to the voice memory): bank 0 the work RAM (3058h the system
setup, 2FF2h the performance, 28C6h the voice edit buffer, 318Ch the operator switches, 3B73h the micro tuning edit
buffer, 3973h / 3A73h the user tables, 2006h / 2686h the AMEM, the MIDI in ring 3459h-3558h: the SCI interrupt BE8B
writes at 008Fh, the main loop reads at 008Bh), bank 1 the 64 voices (2000h / 3000h). The LCD (2 x 16) at 30h
(command, bit 7 busy) and 31h (data) (DD71 / DD8A); the tone generator at 1000h-101Fh; the panel and keyboard
sub-CPU (port 6 with IRQ1) not modelled: buttons go in as panel switch messages (1Bh nn); the battery the sub-CPU
reports (33B6h) is set to a good value (below 70h the power-on check A9DF shows "Change battery !"). 39 checks, all
equal:

- boot; memory protect INT and CRT on after every power-on (30BEh / 30BFh, set at 8066): a 32-voice bulk refused
  ("Memory Protected"), the editor's Memory protect off clears them; Exclusive (system byte 15) is also turned on at
  every power-on (80AF);
- the voice: sent whole, every voice parameter as a live edit (twice), the name, both range ends: the answers to
  requests 5 and 0 equal (switches 318Ch); unlike the DX7II, the DX7s takes level and level scaling changes of an
  operator in fractional mode and pitch bend range changes with a step;
- the system setup: every setting the editor sends (master tuning as 04h 40h: the DX7s's receiver keeps the value),
  the answer and RAM 3058h equal; sent whole;
- the 64 internal voices: Store into both banks (receive block switched), Get both banks (MIDI out bank switched),
  all 64 played (VOICE, then program change) and read back equal to the editor's Edit of the slot; in EDIT (3192h = 2)
  a bare program change is ignored and Play selects; C01 with no cartridge in leaves the voice ("Format Conflict!");
- the performance: sent whole, every byte its pages show as a live edit (twice), renamed: the answer and 2FF2h equal
  (a received performance keeps every byte, voice mode included);
- micro tuning: all 55 preset tables and keys equal to the editor's Preset (the same tables as the DX7II's), every
  key as a live edit, sent whole, both user tables;
- fractional scaling: every value as a live edit (twice, no operator select needed: the DX7s stores into the
  message's operator), sent whole;
- Exclusive off: no answer, no change taken; another channel ignored.

Found by the check and fixed in the editor (2026-11-30):

- **Play and Edit of a slot**: the DX7s takes no program change in EDIT and selects performances in performance play
  (3192h: 0 voice, 1 performance, 2 EDIT); VOICE (panel switch 20h) returns to voice play from both and does
  nothing in voice play, so Play presses it first.
- **A voice from memory**: each operator's DX7 Ams (VCED byte 14) becomes the additional data's Ams when that is above
  3 and stays the VMEM's otherwise (B005-B028: the value is stored, not held to 3; so 4-7 can stand there): the
  editor's Edit of a slot does the same, and the DX7 Ams is 0-7 on the DX7s.
- **Master tuning** stays a parameter change on the DX7s (the DX7II's receiver of it is faulty); the DX7s has no PAN
  button (19h 54h changes nothing), so the System page offers none.
- With no fractional scaling cartridge in, a voice from memory plays with every scaling mode normal and a ? before
  its name (8B1E -> A66F): the DX7s has no internal fractional scaling; the Scal. mode help says so.
- System byte 19: only the power-on check (B0CC) and the setup's dump (CC41) read it.

Open: a hardware check on a DX7s; the cartridge is not in the emulator.

## Firmware references from the editor's former page texts

The page texts were rewritten in plain language (2026-11-27); these details they held are kept here.

- (its "A mod sens." page edits the additional data's Ams 0-7, 99F1).
- Scal. mode: normal ("nomal" on the DX7s), or fractional scaling (D26C).
- A mod sens. (0-7): the DX7s edits this byte of the additional data on its sensitivity page (99F1).
- The page "FC1 -> CS1 :" (E3BA): foot controller 1 acts as continuous slider 1.
- Voice number= (E51B): I01-I64 internal, C01-C64 cartridge.
- Key (E54D): shown for
- FS : (E4AC): what the foot switch does (texts E4F2).
- FS soft = (E4B1): the soft pedal range 0-7.
- Key shift = (E529): 24 = none.
- Trns ch = (E5FB): 1-16, or off (stored as 16; 8750, D9D1).
- Recv ch = (E609): 1-16, or off (16).
- IN control# = (E633): the control number
- PC trns: (E66D, texts E6D5): no program change
- (E6DB): off = no bulk dumps, requests or parameter changes.
- Recv block: (E6F5): where a received 32-voice bulk goes.
- Trns block: (E768 + E701): the 32 voices a bulk sends and a request answers.
- Master tune = (E0FE): 64 = centre (sent as F0 43 1n 04 40 vv F7).
- Set bank >VP >FS >MT (E1A7, E1C9): the cartridge bank
- Program SW [ ] Trns # (E676, DA1D): the program number

## Name box

Voice name: 10 characters 20h-7Fh as the HD44780 LCD (A00 ROM) shows them: 5Ch the yen sign, 7Eh / 7Fh arrows (the panel itself types only 0-9, A-Z, space, - and ., DX7 v1.8 table D306); each changed character sent as a voice parameter change 145-154. Performance name: 20 characters 20h-7Fh (A00), each changed character sent as a group 6 parameter change 1Fh-32h (checked in the emulator). (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 59)

The Generator page is the generic one (`js/devices/generic/generator.js`, `views/generator.js`); the family's settings are `voiceGenerator` in yamaha-dx-voice.js, switched on by buildDX (yamaha-dx.js, through buildDX7II).
- Parts: the Voice tab's cards, Algorithm first (Algorithm, LFO, Pitch EG, Voice, Key mode, Pitch bend, Portamento, Controllers), and OP1-OP6 (each operator tab, with its Scal. mode and A mod sens.); the name is its own part. Genetics keeps ticked parts from the mother; the Patch Maker takes each part from another voice.
- Left alone: the operator on/off switches (edit buffer only, not in a voice dump: every result has all 6 on, as a voice the DX7s loads), the name characters (the name box is bred on its own).
- Algorithm: made first. **Keep operator roles** (a switch above the tools, on by default): an operator's settings come only from a voice in which it is a carrier (or a modulator) as in the result's algorithm. A child takes such an operator from the parent whose algorithm it has; the morpher changes it half way, with the algorithm; the Patch Maker keeps it as the first part's voice (Algorithm) and says which. Off: from any voice. Voices on the same algorithm (or the same carriers) are not affected. Tick Algorithm under "Keep the mother's" to keep the mother's algorithm.
- The DX7 voice's Ams follows the additional A mod sens. as the DX7s makes it from memory (4-7 copied).
- Found with the generator check and fixed for the voice page too: a change of "Ams (DX7 voice)" sets the additional A mod sens. on the DX7s, so the editor sends that again after it.
- Sending: Play sends the voice as the editor's Send does (the additional data (format 5), then format 0). The morpher sends it once, then a change as its parameter change when that is quicker, else the whole voice: each SysEx message waits the DX7s's pause (60 ms or more), so the whole voice goes once two or three values change (`shorter: 'time'`), and whenever a changed value is one the DX7s takes no change of in the voice before (`locks`).
- Checked in the emulator of its OS (`node tools/yamaha/check_editor.mjs dx7s`, the generator steps): 11 generated voices (random, mix, mix with roles off, mutate, patch maker, four morph steps, a pad move) sent whole and as the changes from the one before, and every parameter that differs between two random voices changed alone: the edit buffer equal after each.
- Speed (Node, this PC): a brood of 16 about 10 ms.
