# Yamaha DX21

Definition: `js/devices/defs/yamaha-dx21.js` over `yamaha-dx4.js` (see `yamaha-tx81z.md` for the format). **Checked in an emulator of its v1.5 OS (23 checks), not on a DX21.**

From the DX21 v1.5 firmware (`z:/firmwares/Yamaha DX21 Firmware v1.5.zip`, v1.4 also present): the INIT VOICE in edit form (3CB6; it fixes the VCED byte order, including the pitch EG at 87-92), the coarse frequency ratio table (7587) used for the CRS display of every 4-op model, and the labels and value texts of its own screens (zero-terminated texts): the voice edit texts F614-F772 ("ALGORITHM SELECT", "FEEDBACK", "LFO WAVE:", "LFO SPEED", "LFO DELAY", "LFO PMD", "LFO AMD", "P MOD SENS.", "A MOD SENS.", "E BIAS SENS.", "KEY VELOCITY", "FREQUENCY =", "DETUNE    =", " EG  AR" ... " EG  RR", "OUTPUT LEVEL", "RATE SCALE", "LEVEL SCALE", "PEG RATE 1-3", "PEG LEVEL 1-3", "SAW UP", "SQUARE", "TRIANGL", "S/HOLD", "LFO SYNC : ") and the function texts FECE-FFD9 ("Poly Mode" / "Mono Mode", "P Bend Range", "Fingered Porta" / "Full Time Porta", "Porta Time", "Foot Volume", "Foot Sustain:", "Foot Porta  :", "MW Pitch", "MW Amplitude", "BC Pitch", "BC Amplitude", "BC Pitch Bias", "BC EG Bias", "Middle C = ", "Chorus      :"). AME has no own text and keeps the TX81Z's.

Message formats: the DX21's own parser (v1.5, listing `re/dx/dx21_v15.lst`: `python -I tools/yamaha/hd6303_dis.py DX21romv15.BIN 8000 OUT sw:B676 --auto`; SysEx states E20A, the bytes after F0 in RAM DDh-E2h) takes:

- `F0 43 0n 03 00 5D` + 93 bytes: the voice edit buffer (to RAM 1920h, E5FE); `F0 43 0n 04 20 00` + 4096 bytes: 32 voices, refused while Mem Protect is on (RAM 53h bit 0, E2CA). The 32 voices are kept as 73 bytes each at 1000h-191Fh; the sender (E947) pads each to 128 with zeros.
- `F0 43 2n 03 F7` / `F0 43 2n 04 F7`: requests, answered with the edit buffer (E8DF) or the 32 voices (B338, while Sys Info is on, 275Dh). Channel n is checked against Midi Recv Ch (26BFh, 0 = omni).
- `F0 43 1n 12 pp vv F7` (E2F0): 0-56h and 57h-5Ch the voice (VCED byte pp, so 87-92 the pitch EG), 5Dh the operator on/off switches (RAM 1C69h, not stored with the voice), 5Eh the operator being edited, 5Fh-64h panel switches (codes 24h, 26h, 21h-23h, 25h, table E5A0), 65h-7Ch the function settings (below); `F0 43 1n 08 ss vv F7`: panel switch ss (0-2Fh) pressed (vv 0 = released).

MIDI gates (DFD6, E000, E008): with Midi Switch OFF the DX21 ignores every MIDI message, with Sy Info OFF every SysEx; with a receive channel set (not omni) it takes 0n/1n/2n messages only on that channel.

## Function settings (parameter changes 65h-7Ch)

The editor's **Function** page (object `system`, sent only: no message reads these values, so the page
shows the firmware's defaults until a value is changed there). Receiver E4AF writes the RAM address of
table E5CE and shows the FUNCTION CONTROL page of table E5B6 (RAM 1C6Ch); the page texts FD2F-FFCF are
drawn by F7BA-FBC9, the data entry takes each page's maximum from B653 + page (slider B1BD, +1 B2DD,
-1 B5A7; pages 2Fh/30h use entries 21h/22h), the value pointers are FC03.

| pp | Screen text | RAM | Values |
|---|---|---|---|
| 67h | "Master Tune =" (page 1) | 2758h | 0-127, shown -64..+63 (F7C7); cold start 40h (A492) |
| 65h | "Dual Detune" (page 2) | 2759h | 0-99 (B655; times A5h into the detune of DUAL play, CC49) |
| 68h | "Midi Switch :" (page 3) | 275Bh | OFF / ON (texts F34A / F347) |
| 6Ah | "Midi Omni : ON" (page 4) | 26BFh | value XOR 1: 1 = omni (26BFh 0), 0 = receive channel 1 |
| 6Ch | "Midi Recv Ch =" (page 4) | 26BFh | value + 1: 0-15 = channel 1-16 (page maximum 16, 0 = omni) |
| 6Bh | "Midi Trns Ch =" (page 5) | 26C0h | 0-15 = 1-16 |
| 69h | "Midi Ch Info:" (page 6) | 275Ch | OFF / ON |
| 6Dh | "Midi Sy Info:" (page 7) | 275Dh | OFF / ON |
| 6Eh | "Midi Transmit ?" (page 8) | - | action: sends the 32 voices (B338) when the value is not 0 |
| 6Fh | "Recall Edit ?" (page 9) | - | action (B35D) |
| 70h | "Init. Voice ?" (page 0Ah) | - | action (B3A2) |
| 71h-76h | (tape and group pages) | - | ignored (page table entry 0) |
| 77h | "Mem Protect:" (page 10h) | 53h | OFF / ON; set ON at every power-on (A998) |
| 78h | "Key Shift = " (page 30h) | 275Ah | 0-48 = -24..+24 (FBAD); set from a key: note - 36 (BE5D) |
| 7Ch | "Bend Mode = " (page 2Fh) | 1EECh | 0-2: "Low", "Hi", "Kon" (pointer table FBF2) |
| 7Ah | (Key Shift switch) | 57h | OFF / ON: the panel switch of page 30h (AB4F); while on the notes move by Key Shift (D486) and the screen's first character is "K" (AAAB) |
| 79h | (Bend Mode switch) | 80h | OFF / ON: the switch of page 2Fh (AB1A); while on the bend reaches only the voice Bend Mode picks (C436, D55E) |
| 7Bh | (EDIT COMPARE) | 1C6Ah | action: 1 = compare (while edited), 0 = back to the edit (AC54) |
| 66h | (split point, "SP:" screen) | 1EDBh | the MIDI note, shown as a number on the SPLIT play screen (EF15); set by a key (BE51) |

When they are taken (RAM 1C65h = the display mode, 0 DUAL, 1 SPLIT, 2 EDIT, 3 SINGLE, 4 FUNCTION, 5
performance memory; switch EE96): 65h, 67h-78h and 7Ch only in EDIT or FUNCTION (E4BE), 79h not in
EDIT, FUNCTION or SPLIT, 7Ah not in EDIT or FUNCTION (E482), 66h only in SPLIT (E4A7), 7Bh in EDIT or
FUNCTION (E578). The DX21 sends 65h, 67h, 78h and 7Ch itself when they change on its panel (E867-E883,
while Midi Switch and Sy Info are on); the page takes them back. Defaults on the page: the cold start
(A480: Master Tune 64, A5BA: MIDI ON, Ch Info ON, Sy Info ON, omni, transmit channel 1) and the INIT
performance (A5DB: Dual Detune 20, split point 60, Bend Mode Low); Key Shift 0, both switches off, Mem
Protect OFF (the user's setting; the DX21 itself turns it on at power-on). The page also offers the
actions (Midi Transmit, Recall Edit, Init. Voice, Compare on / off) and "Send all".

The FUNCTION pages 11h-1Fh (Poly Mode, P Bend Range, porta, foot switches, MW / BC, Chorus, Middle C)
edit the voice (VCED 63-76), on the Voice page. Their screen shows BC Pitch Bias as the plain number
0-99 (page 1Ch, maximum B66F), and so does the Voice page.

There is no 7Eh ("LM  ...") format and no other bulk: the DX21 sends and takes nothing else over MIDI. The voice has the pitch EG and chorus; no additional data (TX81Z/DX11 data loads without it, reported).

## Performance memories (PMEM)

32 memories of 16 bytes at RAM 1C89h-1E88h (1E89h = the one selected; "Performance Mode Store
PMEM ?" F195, display F0A4): byte 0 bits 5-6 the play mode (SI, DU, DU, SP: pointer table F184, F0D1), bytes 1-3
voice numbers and settings (byte 1 bit 4 = bank B, F12F; bytes 2-3 shown by F11F / F123), byte 5 bits 0-5 Key Shift (24 = none, FBAD) and bits
6-7 Bend Mode (texts FBF2), bytes 6-15 the name. The parser above has no format for them, so they
travel only on cassette (Save to Tape); the editor cannot read or write them. Dual Detune, Key Shift
and Bend Mode of the performance being played can be set with parameter changes 65h, 78h and 7Ch.

PMEM byte 0 bits 0-4 hold the receive channel (26BFh), byte 2 Dual Detune, byte 3 the split point, byte
4 Midi Switch / Ch Info / Sy Info (bits 6-4) and the transmit channel (bits 0-3), byte 5 bits 6-7 Bend
Mode (packing B6F0, unpacking B775).

## EDIT first, panel switches

Read in the v1.5 receiver (group 12h, dispatch E302): voice numbers 0-3Dh and 57h-5Eh (E343) and 3Eh-56h (E422) are taken
only while the DX21 shows EDIT or FUNCTION (1C65h = 2 or 4; E343 sets 2, E422 sets 4); in play they are ignored, and
program changes are taken only in play. 5Dh (93) = the operator switches (RAM 1C69h = value AND 0Fh, bit 3 OP1),
5Eh (94) = the operator being edited (1C67h = 3 - value).

Panel switches `F0 43 1n 08 ss vv F7` (vv 7Fh pressed, 0 released), seen in the emulator from SINGLE play: 00h-1Fh the
voice keys A1-A16 / B1-B16 (select the internal voice), 21h DUAL, 22h SPLIT, 23h EDIT (with an edited voice in EDIT it
toggles COMPARE; from FUNCTION it goes to the performance memory page), 24h SINGLE, 25h FUNCTION, 2Fh the Key Shift
switch ("K"); 20h and 26h-2Eh show no change from SINGLE.

So the editor:
- presses SINGLE and EDIT before its first voice or function change, before a whole voice, and after anything of its
  own that leaves EDIT (Play); it remembers this per connection. When the DX21 was played from its own panel meanwhile,
  the voice page's **Edit mode** action presses SINGLE and EDIT again (pressing SINGLE from DUAL, SPLIT or FUNCTION
  brings back the stored voice into the edit buffer, so a whole voice goes after it);
- sends the operator switches after every whole voice (the DX21's voice bulk leaves them as they were; selecting a
  voice turns all four on);
- plays a voice with SINGLE and its voice key; the Key Shift / Bend Mode switches (79h / 7Ah, play only) after SINGLE;
  the split point (66h, SPLIT only) after SPLIT;
- before a 32-voice bulk presses SINGLE and FUNCTION and sends Mem Protect OFF (77h 0): the DX21 turns Mem Protect on
  at every power-on (A998, on-chip RAM 53h bit 0) and refuses the bulk (E2CA).

A voice request and a 32-voice request (format 3 / 4) leave the DX21 in EDIT. Its voice bulk is taken in every mode.

## Emulator check

`node tools/yamaha/check_editor.mjs dx21` (plan `dx21` in `tools/yamaha/check_dx4.mjs` on the shared `dx4Family`; test
`tests/yamaha-dx-emu.test.js`). Board `dx21` in `tools/yamaha/dx_emu.mjs`: an HD6303X (RAM 40-FF on chip), ROM 8000-FFFF,
RAM 1000-27FF; MIDI in ring 253F-263E (SCI interrupt E734 at 00DA, main loop at 00D6); the LCD byte at 0026 latched by
port 2 (bit 7 E, bit 6 R/W, bit 5 RS; EE7D / EE8F), its busy flag on port 5 bit 7; 2800 / 3000 / 3800 the scan strobes
of the timer interrupt DF2A (inputs read 0). The RAM is first set by its own A5BA (Midi Switch, Ch Info, Sy Info on,
omni, transmit channel 1) with the cold start's master tune (A492), the 32 voices from its presets (ROM 8000, 128 voices
of 73 bytes, the first four groups as "Group to Bank ?" copies them), then a power-on.

23 checks, all equal: boot; Mem Protect on after power-on (a 32-voice bulk refused); the voice (INIT whole, every
parameter as a live edit twice, renamed, both range ends: the pitch EG and chorus kept); all 16 operator switch
combinations; the 32 voices (Store with Mem Protect off through FUNCTION, Get, all 32 played from EDIT, FUNCTION,
SINGLE and DUAL); EDIT first (a bare change in SINGLE ignored; the editor's SINGLE, EDIT and change taken; Edit mode
from DUAL); no request but formats 3 and 4 answered (the function page cannot be read: a device limit); every function
setting at both ends from DUAL and SINGLE in RAM with its FUNCTION page text; Midi Transmit, Init. Voice, Compare on /
off, Recall Edit; Sy Info off; Midi Recv Ch 2.

Found and fixed in the editor (2026-11-30): EDIT first for every change (they were ignored in play), Mem Protect off
before the bank store (refused after a power-on), the operator switches after every whole voice, Play by SINGLE and
the voice key, Edit mode action.

Open: a hardware check (none of this was tried on a DX21).

## Firmware references from the editor's former page texts

The page texts were rewritten in plain language (2026-11-27); these details they held are kept here.

- Every change is a parameter change (12h); voices and the 32-voice bank are read by request (formats 3 and 4; the DX21 answers while Sys Info is on). Its performance memories (PMEM) have no MIDI format: they go to tape only.

## Name box

Voice name: 10 characters 20h-7Fh as the HD44780 LCD (A00 ROM) shows them (5Ch the yen sign, 7Eh / 7Fh arrows); each changed character sent as a group 4 parameter change 100h + 77-86 (checked in the emulator). SINGLE and EDIT are pressed once before the characters, as for every voice change. (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 59)

The Generator page is the generic one (`js/devices/generic/generator.js`, `views/generator.js`); the family's settings are `voiceGenerator` in yamaha-dx-voice.js, switched on by buildDX4 (yamaha-dx4.js) with the DX21's own `generator` (send: all).
- Parts: the Voice tab's cards, Algorithm first (Algorithm, LFO, Play mode, Controllers, Pitch EG, Voice), and OP1-OP4 (each operator tab); the name is its own part. Genetics keeps ticked parts from the mother; the Patch Maker takes each part from another voice.
- Left alone: the operator on/off switches (edit buffer only, not in a voice dump: every result has all 4 on, as a voice the DX21 loads), the name characters (the name box is bred on its own).
- Algorithm: made first. **Keep operator roles** (a switch above the tools, on by default): an operator's settings come only from a voice in which it is a carrier (or a modulator) as in the result's algorithm. A child takes such an operator from the parent whose algorithm it has; the morpher changes it half way, with the algorithm; the Patch Maker keeps it as the first part's voice (Algorithm) and says which. Off: from any voice. Voices on the same algorithm (or the same carriers) are not affected. Tick Algorithm under "Keep the mother's" to keep the mother's algorithm.
- Sending: the whole voice each time (Play and every move of the morpher): SINGLE and EDIT pressed first when the editor has not put the DX21 in EDIT, then format 3 and the operator switches. The editor tracks the DX21's mode as it builds messages, so the page never works out changes it may not send; a whole voice is the quicker anyway once two values change.
- Checked in the emulator of its OS (`node tools/yamaha/check_editor.mjs dx21`, the generator steps): 11 generated voices (random, mix, mix with roles off, mutate, patch maker, four morph steps, a pad move) sent whole and as the changes from the one before, and every parameter that differs between two random voices changed alone: the edit buffer equal after each.
- Speed (Node, this PC): a brood of 16 about 10 ms.
