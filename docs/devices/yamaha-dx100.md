# Yamaha DX100 / DX27

Definition: `js/devices/defs/yamaha-dx100.js` over `yamaha-dx4.js` (see `yamaha-tx81z.md`). **Checked in an emulator of its v1.1 OS (30 checks), not on a DX100 or DX27.**

From the DX100 v1.1 firmware (`z:/firmwares/Yamaha_DX100_ROM_v1.1.zip`; for the tools at `re/dx/fw/dx100/DX100 v1.1.bin`, not in git; 32 KB at 8000h; listing: `python -I tools/yamaha/hd6303_dis.py "DX100 v1.1.bin" 8000 OUT B3E6 B591 B5C0 B34A B7EC CA81 --auto`): the SysEx parser (B0D5), the maximum table (986B, file offset 186B), the INIT VOICE (packed, A205) and its short screen labels: the label pointer table AB9A points into AC5E-AE51 ("ALG", "FBL", "LW", "L SYNC", "EBS", "KVS", "F", "DET", "AR ", "D1R", "D1L", "D2R", "RR ", "OUT", "RS ", "LS ", "MID.C", " Poly" / " Mono", "PBend", "Full T." / "Fingered", "Porta", " Time", "Foot Sw" with " Sus" / " Por", "saw up", "square", "triangl", "S/Hold"). Labels with display tokens: the print routine (A5AA) shows a byte of 80h or more as the word at AD7E + the byte: 80h "LF", 83h "PM", 86h "AM", 89h "Midi", 8Eh " Ch", 92h "Tape?", 98h " Mode", 9Eh "Porta", A4h "Range", AAh "MW ", AEh "BC ", B2h " Bias ", B9h "Ampli ", C0h "Pitch ". So the LFO and sensitivity pages read LFS, LFD, PMD, AMD, PMS, AMS and the controllers MW Pitch, MW Ampli, BC Pitch, BC Ampli, BC P Bias, BC E Bias. BC P Bias goes to 99 (maximum table 986B; the TX81Z's 100). The DX27 shares the DX100's MIDI implementation (one catalog entry).

## Messages (parser B0D5)

- `F0 43 0n 03 00 5D` + 93 bytes: the voice edit buffer. Bytes 0-86 go to RAM 0ED7h (VCED 0-86); 9827 then clamps
  them to the maxima and sets PO = not SU. A voice received turns all four operators on (B715).
- `F0 43 0n 04 20 00` + 4096 bytes: 32 voices; voices 1-24 are kept (bytes 0-66 of each, RAM 0800h + 67 x n, B6A0),
  25-32 dropped. Refused while M.Protect is on (0F35h, B648).
- `F0 43 2n 03 F7` / `F0 43 2n 04 F7`: requests, answered by BBC9 (the edit buffer) and BB8D (the 24 voices, then the
  INIT VOICE as voices 25-32) while Midi and Sys.Info are on and RAM 00CAh is clear (below). No other format or
  header is answered (checked: "LM  8976S0", formats 0, 9, 7Dh).
- `F0 43 1n 12 pp vv F7` (B168): 00h-3Eh the voice in EDIT, 3Fh-56h the voice bytes of the FUNCTION pages (Poly,
  PBend, Porta, Foot Sw, MW, BC) and the name, 5Dh the operator switches (RAM 0FA9h-0FACh = OP1-OP4), 5Eh the operator
  being edited; 67h-7Fh the function settings (B3E6, below). Ignored: 43h (FC Volume), 45h (PO), 46h (chorus), 57h-5Ch
  (the pitch EG). The receiver presses EDIT or FUNCTION itself (B1E0, B407): no EDIT gating is needed.
- `F0 43 1n 08 ss vv F7` (B7EC): panel switches (below).
- Gates: Midi off (0F2Fh) makes it deaf to all MIDI (the main loop takes no input); Sys.Info off (0F34h) to every
  SysEx; Omni off (0F31h) restricts the 0n / 1n / 2n messages to Midi R Ch (0F32h, B0FA); Ch.Info off (0F30h) makes
  it ignore program changes and most controllers (AFE8). Seen in the emulator (controllers read in the code only).

**No answer after a change.** Every parameter change (12h, B173) and panel switch (08h, B7EE) received sets RAM 00CAh,
and while it is set the DX100 answers no dump request and sends none of its own changes (BBC9, BB8D, BB5E). Only a
button pressed on the DX100 clears it (S8683; also a key played while it waits for a Key Shift or MID.C key, 8162 /
818D). So the editor reads voices and the bank freely until it has sent something; after that a Get fails until a
button is pressed: its message asks the user to press PLAY (seen in the emulator: PLAY keeps the edit buffer and the
COMPARE state; it turns all four operators on, as every change to PLAY does). A device limit.

## The voice

The 93-byte voice of the family. What the DX100 keeps (code above, checked in the emulator):

- FC Volume (67), chorus (70) and the pitch EG (87-92) are always sent as 99, 0 and 99 99 99 50 50 50 (BBC9; the bank
  sender BC7D the same) whatever it received: read only in the editor ("not kept"). FC Volume has no DX100 screen and
  keeps the TX81Z's word.
- PO (69) is always the opposite of SU (68): set so by 9827 for every voice received or selected and by the Foot Sw
  page (A16F); its own panel change sends 44h and then 45h (B9BD). The editor shows SU as **Foot Sw** with the
  DX100's values Por / Sus ("Foot Sw = Sus", "Foot Sw = Por") and PO read only, following it.
- The operator switches (parameter 93, 5Dh) are the edit buffer's only; the voice bulk, a voice selected and the PLAY
  button turn all four on, so the editor sends them after a whole voice when one is off.

## Internal voices

24 voices of 67 bytes at RAM 0800h. The editor's slot list has 24 slots ("1".."24", as the PLAY screen shows " 1"..
"24"); Get reads the 32-voice answer and keeps its 24, Store puts the voice into the copy and sends the 32-voice bulk
after M.Protect off (77h 0: the DX100 turns M.Protect on at every power-on, A38B, and refuses the bulk). The Branch
Library splits the answer into 24 voices (the INIT VOICE padding of 25-32 is left out). Play presses PLAY (08h 1Bh) and
sends the program change: program changes are taken only in PLAY (0FADh = 2; 0-23 the internal voices, 24-119 the bank
slots A1-D24).

The ROM holds 192 more voices in two sets of 96 (CDA0h and E6C0h + 67 x n, names at +57): FUNCTION mode banks 1-4
("F101".."F424") of the set in use, whose address is RAM 0FDAh (98B1). Every power-on selects the first set (A2E0);
holding PLAY and pressing +1 on the DX100 selects the second, -1 the first again (94FE, reached from the key handling at
86B8; seen in the emulator). No MIDI message switches the set. Over MIDI a ROM voice is reached only by 7Dh n (B573:
FUNCTION, the bank key, the voice key; the voice goes into the edit buffer), in the set in use. The voice page's **ROM
voice** action and the Banks page name each ROM voice with both its names ("101 IvoryEbony / Piano    1"), since the
editor cannot know which set the DX100 is in.

## Function settings (parameter changes 67h-7Ch)

The editor's **Function** page (object `system`, sent only: no message reads these values, so the page shows the
defaults until a value is changed there). Receiver B3E6: it presses FUNCTION (B407) and the page's key (table B61A),
then stores the value through the page's RAM address and maximum (table 9D09). The DX100 reports them itself only
after a power-on with a key held (RAM 63h, A313; sender B9CA, parameter numbers BA5F); the page takes them back then.

| pp | Screen | RAM | Values |
|---|---|---|---|
| 67h | "M. Tune=+ 1" | 0F2Eh | 0-127, shown -64..+63 |
| 68h | "Midi:on" | 0F2Fh | off / on (AE48 / AE45); off = deaf to MIDI |
| 69h | "Ch.Info:on" | 0F30h | off / on |
| 6Ah | "Omni:on" | 0F31h | off / on |
| 6Ch | "Midi R Ch= 1" | 0F32h | 0-15 = 1-16, used while Omni is off |
| 6Bh | "Midi T Ch= 1" | 0F33h | 0-15 = 1-16 |
| 6Dh | "Sys.Info:on" | 0F34h | off / on; off = every SysEx ignored |
| 77h | "M.Protect:on" | 0F35h | off / on; on at every power-on (A38B) |
| 78h | "Key Shift=+ 1" | 0F37h | 0-48 = -24..+24 (a key played on the page sets it to note - 36, 8183) |
| 7Ch | "Bend Mode=low" | 0F38h | 0-2: "low", "high", "kon" (ADEF-ADF9) |
| 7Ah | (Key Shift switch) | 59h | off / on: the Key Shift key in PLAY; "K" first on the PLAY screen; the DX100 goes to PLAY for it (B591) |
| 79h | (Bend Mode switch) | 55h | off / on: the Bend Mode key in PLAY (S83E2 applies Bend Mode; the LCD cursor blinks); to PLAY too |
| 6Fh | "Recall Edit?" | - | action: a value other than 0 answers YES twice (B49D): the voice edited before the last voice change (0E94h) comes back |
| 70h | "Init Voice?" | - | action, the same way: the INIT VOICE (A205) into the edit buffer |
| 7Bh | (COMPARE) | 0FC0h | action: 1 = compare (while edited), 0 = back (B5C0) |
| 6Eh | "Midi Transmit?" | - | shows the page only: its YES (9ECF) sends nothing while 00CAh is set, which the message itself sets. Not offered (the 32-voice request does the same) |
| 71h-74h | "Save to Tape?", "Verify Tape?", "Load Tape?", "Load Single?" | - | tape: not offered |
| 75h-76h | - | - | unused |

Defaults on the page: the factory initialisation (test mode C41F: M. Tune 40h; C533: Midi, Ch.Info, Omni, Sys.Info
on, channels 1), Key Shift 24 (0) and Bend Mode low as the power-on keeps them (A3B3, A3D7), both switches off, M.Protect
off (the user's setting). Send all sends Omni, Midi R Ch, Sys.Info and Midi last. 0F36h is the scratch byte of the
YES / NO pages; 0F99h-0FA8h the power-on message ("<Welcome to DX!>", set by the factory initialisation, no MIDI path).

The FUNCTION keys 13-23 (Poly Mode, PBend Range, porta, Foot Sw, MW / BC) edit the voice: they are on the Voice page.

## Banks A-D (parameter changes 7Eh / 7Fh)

96 slots A1-D24 at RAM 0F39h-0F98h, each a voice number: 0-23 the internal voices, 24-119 the ROM voices 1-96 (98B1);
the bank keys A-D in PLAY play them ("PA 1 IvoryEbony"), and program changes 24-119; a ROM voice number means the
voice of the set in use (above). Set over MIDI by 7Eh with the slot
(0-95, kept at 1100h, B3F7) and then 7Fh with the voice (0-119; B53F: the FUNCTION page "Edit BANK ?", the slot's bank
and voice keys, the value): the DX100 shows the slot and the voice's name ("FA 1 OldElectro"). 7Fh 120 or more is
refused. Factory (CA81): slot n = ROM voice n. No message reads them: the editor's **Banks** page (object `setup`:
device settings, not a sound, so it has no Head Library translator) is sent only, each slot a list of the 120 voices
(internal ones with the names of the editor's bank copy, ROM ones with their numbers and both names).

## Panel switches (08h)

`F0 43 1n 08 ss 7F F7` presses switch ss (releases are ignored except for 18h); B7EC turns ss into the key code the
panel scan gives (S9557: column x 8 + row + 1): 00h-17h the voice keys 1-24 (08h-1Fh), 18h key 3 / 4 (pressed /
released), 19h FUNCTION (5), 1Ah EDIT (6; in EDIT with an edited voice: COMPARE), 1Bh PLAY (7), 1Ch-1Fh the bank keys A-D
(24h-21h; a bank key plays the bank's last slot), 20h Bend Mode (26h: in PLAY the switch, in FUNCTION its page), 21h Key
Shift (27h, the same), 22h -1 (2), 23h +1 (1). FUNCTION pressed on a FUNCTION page of the voice (keys 13-23) with an
edited voice also toggles COMPARE (seen in the emulator).

## Emulator check

`node tools/yamaha/check_editor.mjs dx100` (plan `dx100` in `tools/yamaha/check_dx4.mjs` on the shared `dx4Family`;
test `tests/yamaha-dx-emu.test.js`). Board `dx100` in `tools/yamaha/dx_emu.mjs`: an HD6303X (RAM 40-FF on chip), ROM
8000-FFFF (reset 8000), RAM 0800-17FF (stack 17FF), MIDI in ring 1181-1580 (SCI interrupt B849 at 00B9, main loop AE9B
at 00B5), the LCD (one line of 16, addressed as two of 8) at 2000h / 2001h, the OPP at 3800h / 3801h, the A/D converter
(channel written to 3000h, done on port 6 bit 4, 949F; value at 2800h; channel 5 the battery into 0FD9h, 70h-CBh
good, else "CNG RAM BATTERY!", A53D), the panel key matrix (column on port 6 bits 0-3, rows read inverted on port 5;
`u.press(code, held)`). The RAM is first set as its own factory initialisation (test mode C41F) leaves it: CA81 (the 24
voices from the ROM voices of table CAC6, the banks A-D, the message), M. Tune 40h, the operator switches on, PLAY, and
as C533 sets them Midi, Ch.Info, Omni, Sys.Info on, channels 1; then a power-on. With an all-zero RAM it boots but reads
no MIDI (Midi off).

30 checks, all equal: boot; requests answered after power-on, not after a parameter change (00CAh), again after the
PLAY button (the check presses PLAY before each request, as the editor asks the user to); M.Protect on after power-on
(a 32-voice bulk refused); the voice (INIT whole, every parameter as a live edit twice, renamed, both range ends);
all 16 operator switch combinations in RAM and on the EDIT screen; FC Volume, chorus and the pitch EG answered fixed;
the 24 voices (Store with M.Protect off, Get, all 24 played from EDIT, FUNCTION and PLAY); RAM 0800h against the answer,
the INIT VOICE in 25-32, a bulk's voices 25-32 not kept, 24 library items; Foot Sw both ways with PO following, a bare
PO change ignored; program changes only in PLAY; no request but formats 3 and 4; every function setting at both ends
from PLAY, EDIT and FUNCTION in RAM with its screen text; Init Voice, Compare on / off, Recall Edit, three ROM voices by
name in each ROM set (PLAY held and +1 / -1); all 96 bank slots in RAM with the voice's name on the screen, three bank slots played by program change; the
panel switch codes; Sys.Info off; Omni off with Midi R Ch 2.

Found and fixed in the editor (2026-11-30): 24 internal voices (the slot list had 32; voices 25-32 of a DX100 bank are
its INIT VOICE padding), FC Volume, chorus and the pitch EG read only (always answered 99 / 0 / 99 99 99 50 50 50), PO
following Foot Sw, Play presses PLAY first (program changes were ignored in EDIT and FUNCTION), M.Protect off before
the bank store (refused after a power-on), the Get hint (no answer after a change until a button is pressed); added:
the Function page (the "Bend Mode" and "Key Shift" screens ADB0 / ADA6 are function settings 0F38h / 0F37h, not voice
bytes), the Banks A-D page, the ROM voices by name (both sets).

Open: a hardware check (none of this was tried on a DX100 or DX27).

## Name box

Voice name: 10 characters 20h-7Fh as the HD44780 LCD (A00 ROM) shows them (5Ch the yen sign, 7Eh / 7Fh arrows); each changed character sent as a group 4 parameter change 100h + 77-86 (checked in the emulator). (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 59)

The Generator page is the generic one (`js/devices/generic/generator.js`, `views/generator.js`); the family's settings are `voiceGenerator` in yamaha-dx-voice.js, switched on by buildDX4 (yamaha-dx4.js).
- Parts: the Voice tab's cards, Algorithm first (Algorithm, LFO, Play mode, Controllers, Voice: no pitch EG), and OP1-OP4 (each operator tab); the name is its own part. Genetics keeps ticked parts from the mother; the Patch Maker takes each part from another voice.
- Left alone: the operator on/off switches (edit buffer only, not in a voice dump: every result has all 4 on, as a voice the DX100 loads), the name characters (the name box is bred on its own); the bytes the DX100 does not keep (FC volume, chorus, the pitch EG: read only) and PO (it keeps it as the opposite of Foot Sw).
- Algorithm: made first. **Keep operator roles** (a switch above the tools, on by default): an operator's settings come only from a voice in which it is a carrier (or a modulator) as in the result's algorithm. A child takes such an operator from the parent whose algorithm it has; the morpher changes it half way, with the algorithm; the Patch Maker keeps it as the first part's voice (Algorithm) and says which. Off: from any voice. Voices on the same algorithm (or the same carriers) are not affected. Tick Algorithm under "Keep the mother's" to keep the mother's algorithm.
- Sending: Play sends the voice as the editor's Send does (format 3; the operator switches after it when one is off). The morpher sends it once, then a change as its parameter change when that is quicker, else the whole voice: each SysEx message waits the DX100's pause (60 ms or more), so the whole voice goes once two or three values change (`shorter: 'time'`), and whenever a changed value is one the DX100 takes no change of in the voice before (`locks`).
- Checked in the emulator of its OS (`node tools/yamaha/check_editor.mjs dx100`, the generator steps): 11 generated voices (random, mix, mix with roles off, mutate, patch maker, four morph steps, a pad move) sent whole and as the changes from the one before, and every parameter that differs between two random voices changed alone: the edit buffer equal after each.
- Speed (Node, this PC): a brood of 16 about 10 ms.
