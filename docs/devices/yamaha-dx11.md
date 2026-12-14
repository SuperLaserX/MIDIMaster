# Yamaha DX11

Definition: `js/devices/defs/yamaha-dx11.js`, built on the TX81Z's (`yamaha-tx81z.js`, `yamaha-dx4.js`; see
`yamaha-tx81z.md`). **Checked in an emulator of its own OS (65 checks), not on a DX11.**

Firmware: `z:/firmwares/Yamaha DX11.zip` (XD820 BO, 64 KB), split into `re/dx/fw/dx11/lower.bin` / `upper.bin`.
Listings: `re/dx/dx11_lower.lst`, `re/dx/dx11_upper.lst` (`--auto`); the lower half also with the cross-call entries
of table 8177 as start points (`hd6303_dis.py ... 81CB 96A4 ... --auto`).

## What the editor covers

- **Voice**: the TX81Z's voice (VCED 0-92, operator switches 93, ACED 94-116) plus the DX11's after touch at
  117-120 and its pitch EG (PR1-PR3 / PL1-PL3: the DX11 keeps and shows them, "PEGR" / "PEGL" pages; the TX81Z does
  not). Labels from the DX11's screens: "Foot Sw" = Por / Sus (VCED 68), "AT Pitch", "AT Amplitude", "AT P. Bias",
  "AT EG Bias".
- **32 internal voices**: Get, Edit, Store (memory protect off first), Play by the panel keys.
- **Performance** (the TX81Z's PCED) with its MIDI channels page and **32 performance memories** (PF01-PF32).
- **System** ("LM  8976S0") and **Setup** ("LM  8023S0"), **program change table**, **four effect sets**, both
  **micro tuning** tables.

## Formats (compared with the TX81Z's, in the firmware and the emulator)

| Data | Header | RAM | Changes | Differences from the TX81Z |
|---|---|---|---|---|
| Voice edit buffer | format 3 | 2BB5 (93) | 12h 0-93 | chorus (70) sent as 0 (EED0); PO (69) change ignored; the pitch EG kept |
| Additional data | "LM  8976AE" | 2C12 (23) | 13h 0-22 | OP1's EG shift (19) not kept, as the TX81Z |
| After touch | "LM  8023AE" (4 + 6 zeros) | 2C29 | 13h 23-26 (E07B, page 1Bh) | DX11 only |
| 32 voices | format 4 | 2001 + 88 x n | - | bytes 84-87 = the after touch (see below); byte 48 sent with PO = not SU, chorus 0 |
| Performance | "LM  8976PE" | 2F75 (110) | 10h 0-109 | Effect 0-12, MICTUN texts (below) |
| Performance memories | "LM  8976PM" | 2FE3 (32 x 76) | - | 32 memories (the TX81Z: 24 + 8 templates) |
| System | "LM  8976S0" | 3AE3-3AED, 3AEE | 10h 7Bh 0-26 | byte 10 not used (change ignored at E343, cleared by the check 8859) |
| Setup | "LM  8023S0" (9 + 7 zeros) | 3AFE-3B06 | 10h 7Bh 27-35 | DX11 only |
| Program change table | "LM  8976S1" | 3B0D (128) | 10h 7Fh | PGM values 0-191 (PF01-PF32); 192 and up are taken and shown as "?01" |
| Effects 1-4 | "LM  8976S2" .. "S5" | 3963 + 55 x n | 10h 7Ch / 78h / 79h / 7Ah | four sets (the TX81Z: one, S2) |
| Micro tuning | "LM  MCRTE0" / "MCRTE1" | 3BC4 / 3BDC | 10h 7Dh / 7Eh | same |

The voice memory is 88 bytes: the 4-op VMEM bytes 0-83 and the after touch 84-87. The 32-voice sender (lower AC96)
sends them with 40 zeros and converts three bytes: 48 (PO = not SU, chorus 0), 79 (OP1's EG shift cleared) and 86, the
AT pitch bias: in the edit buffer and in "LM  8023AE" it is 0-100 (50 = 0, shown -50..+50), in the 32-voice bulk
0..50 = 0..+50 and 51..100 = -50..-1. The editor packs and unpacks it so (`atBiasToMem`, `atBiasFromMem`).

The performance sender (EFDF) shifts each instrument's voice byte 1 in RAM at every send, as the TX81Z's E383: only bit
0 is the voice's bit 7.

### Screen texts used

- Effect (PCED 98): off, delay1, pan  1, chord1, delay2 ... chord4 (13 values).
- MICTUN (PCED 96): Oct., Full, then 1-11 (the preset tunings by number; the TX81Z shows their names and puts the
  user tables last). The screen adds the key for the tunings that use one.
- System: "Pgm Change" (off / com / ind), "Cont.Change" and "Pitch Bend" off / norm / G 1-G16, "Basic Rcv.Ch" 1-16 /
  omn, "MEMORY PROTECT INT:" (byte 8).
- Setup (pp = 27 + byte): 0 "Midi" off/on, 1 "Local" off/on, 2 "A.Touch" off / norm / G 1-G16, 3 "D.Ent." 0-31 with the
  controller's name (1 Mod.W, 2 BC, 4 FC, 5 Por.T, 6 D.Ent, 7 Vol., 8 Bal., 10 Pan, 11 Exp., the rest undef), 4 "CRT
  CONT. BK:" 1A-16B, 5 "Controller" hold / reset, 6 "MEMORY PROTECT CRT:" off/on, 7 "Fix Velocity" off, 1-127, 8 "EG
  Damp" veryslow / slow / medium / fast. Bytes 9-15 are sent as 0.
- System changes 43-46 (10h 7Bh 2Bh-2Eh) are the QUICK EDIT pages (ATK, REL, VOL, BRI): they change the voice's
  operators and are not offered (the editor sets those values itself).

### Panel switches

`F0 43 1n 13 pp vv F7` (receiver E6DE; vv >= 40h presses): 4Ch-6Bh the number keys 1-32, 6Ch-6Fh banks A-D, 70h
I, 71h the cartridge, 72h STORE (held: "Mem Str" / "PFM Str"), 73h UTILITY, 74h the MEMORY PROTECT page, 75h
EDIT/COMPARE, 76h PLAY SINGLE, 77h PERFORM, 7Ah -1/NO, 7Bh +1/YES; 7Ch restarts the DX11 (not offered). Mode in RAM
3D05h: 0 UTILITY, 1 EDIT, 2 PLAY SINGLE, 3 its memory protect page, 4 performance UTILITY, 5 PERFORMANCE EDIT, 6
performance play; 3D0Ch the performance memory selected.

The editor's Play of a voice presses PLAY SINGLE, I and the number key; of a performance memory PERFORM, I and the
number key (no program change table needed). Compare presses EDIT/COMPARE.

### Device behaviour to know

- Memory protect INT is on after every power-on (as the TX81Z): Store, Send bank and Send memories send memory
  protect off (`10 7B 08 00`) first.
- A voice request (format 3, "LM  8976AE" or "LM  8023AE") is answered from PLAY SINGLE: the DX11 leaves EDIT and turns
  all four operators on. The editor's Get shows them on.
- MIDI off ("Midi", 3AFEh) makes the DX11 deaf: the main loop reads no MIDI (D100).
- Program changes act only in play (single or performance).

## Emulator check

`node tools/yamaha/check_editor.mjs dx11` (plan `dx11` in `tools/yamaha/check_dx4.mjs`, on the shared `dx4Family`; test
`tests/yamaha-dx-emu.test.js`). Board `dx11` in `tools/yamaha/dx_emu.mjs`: an HD6303Y; the halves at 8000h by port 2
bit 7 (1 = upper, the MIDI code; cross calls through 804F with the index in RAM 40h, tables upper 824C / lower 8177);
RAM 2000-5FFF; MIDI in ring 4411-4810 (SCI interrupt E7C6 at 00BB, main loop D100 at 00B7); OPZ 1800h; LCD 1C00h with
its address counter. The keyboard sub-CPU (port 6, IRQ1 9224: status byte 80h-ECh then data; 80h = the battery into
438Eh, checked at power-on 820D, below 70h "Cng RAM Battery!") is not modelled: the plan sets 438Eh.

The battery-backed RAM is first set as the DX11's own initialisation leaves it: A8FF (mode, master tune 40h, operator
switches on, the system 3AE4h-3B06h), BF16 (MIDI on, "< How are you? >"); the 32 internal voices from its presets
(lower D3E0, 128 voices of 88 bytes), the 32 memories from its SINGLE template (lower 9282), PGM n = voice n and
equal micro tunings; then a power-on (30 M cycles). Every result is read through the DX11's own answers and its RAM.

65 checks, all equal: boot; memory protect on after power-on; the voice (INIT whole, every parameter as a live edit
twice, renamed, both range ends, the bytes it does not keep); all 16 operator switch combinations; a voice request
leaves EDIT with all operators on; the after touch changes and its bytes in the 32-voice bulk; FIN at CRS 0-3; the 32
voices (Store, Get, all 32 played from four modes); Compare; the panel switch codes; the performance (SINGLE whole,
every parameter twice, Effect and MICTUN texts on the screen, the five templates, MAX NOTES, the byte 1 shift); the 32
memories (Get = RAM, Store PF29, Edit, Play from four modes, Branch Library 32 items); system and setup (every setting
at both ends, answer and RAM after each, Message, byte 10, every setup text on the screen, Init); program change table,
four effect sets and both micro tuning tables (every value twice, Init); Exclusive off; Basic Rcv.Ch 2.

Found and fixed in the editor (2026-11-30): the after touch moved into the voice (it is part of every stored voice and
of the 32-voice bulk; the editor's Store wrote zeros there, AT P. Bias -50); the system, setup, tables, effects and
memories (kept as data before) are now edited; 32 memories; four effect sets; OP1's EG shift and chorus read only; the
pitch EG used; PO follows SU in memory; the SPLIT template (instrument 1 low, 2 high on the DX11); Effect, MICTUN, D.Ent.
texts; PC table to PF32; Play by the panel keys.

## Open

- Not checked on a DX11 (checked in the emulator of its OS).
- The effects Init uses the TX81Z's initial values (the DX11's ROM has none of its own).
- The cartridge (RAM4, banks 1A-16B) is not modelled or offered beyond the setup's bank number and protect switch.

## Firmware references from the editor's former page texts

- The after touch bytes 4-9 of "LM  8023AE": sent as 0 by the DX11 (EE5A), ignored when received (DE17).

## Name box

Voice name: 10 characters 20h-7Fh as the HD44780 LCD (A00 ROM) shows them (5Ch the yen sign, 7Eh / 7Fh arrows); each changed character sent as a group 4 parameter change 100h + 77-86 (checked in the emulator). Performance name: 10 characters (A00), group 4 parameter changes 100-109. Power-on message: a box labelled Message, 16 characters, 7Bh changes of bytes 11-26 (checked in the emulator). (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 59)

The Generator page is the generic one (`js/devices/generic/generator.js`, `views/generator.js`); the family's settings are `voiceGenerator` in yamaha-dx-voice.js, switched on by buildDX4 (yamaha-dx4.js).
- Parts: the Voice tab's cards, Algorithm first (Algorithm, LFO, Play mode, Controllers, After touch, Pitch EG, Voice), and OP1-OP4 (each operator tab, with its FIX, range, FIN, wave and EG shift); the name is its own part. Genetics keeps ticked parts from the mother; the Patch Maker takes each part from another voice.
- Left alone: the operator on/off switches (edit buffer only, not in a voice dump: every result has all 4 on, as a voice the DX11 loads), the name characters (the name box is bred on its own); the bytes the DX11 does not keep (chorus, OP1's EG shift: read only).
- Algorithm: made first. **Keep operator roles** (a switch above the tools, on by default): an operator's settings come only from a voice in which it is a carrier (or a modulator) as in the result's algorithm. A child takes such an operator from the parent whose algorithm it has; the morpher changes it half way, with the algorithm; the Patch Maker keeps it as the first part's voice (Algorithm) and says which. Off: from any voice. Voices on the same algorithm (or the same carriers) are not affected. Tick Algorithm under "Keep the mother's" to keep the mother's algorithm.
- Found with the generator check and fixed for the voice page too: the DX11 ignores a Fix Range change while the operator's FIX is off (RATIO; the TX81Z takes it), so such a change sends the whole voice.
- Sending: Play sends the voice as the editor's Send does (the after touch "LM  8023AE", the additional data "LM  8976AE", then format 3). The morpher sends it once, then a change as its parameter change when that is quicker, else the whole voice: each SysEx message waits the DX11's pause (60 ms or more), so the whole voice goes once two or three values change (`shorter: 'time'`), and whenever a changed value is one the DX11 takes no change of in the voice before (`locks`).
- Checked in the emulator of its OS (`node tools/yamaha/check_editor.mjs dx11`, the generator steps): 11 generated voices (random, mix, mix with roles off, mutate, patch maker, four morph steps, a pad move) sent whole and as the changes from the one before, and every parameter that differs between two random voices changed alone: the edit buffer equal after each.
- Speed (Node, this PC): a brood of 16 about 10 ms.
