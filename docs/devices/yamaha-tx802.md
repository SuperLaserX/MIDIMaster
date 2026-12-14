# Yamaha TX802

Definition: `js/devices/defs/yamaha-tx802.js` (built on the DX7II definition, `yamaha-dx7ii.md`).
**Checked against its own v1.5 OS (with its data ROM) in an emulator ("Emulator check" below), not yet on a TX802.**

Sources (read only, never run):

- Program ROM v1.5 (XB224, 32 KB at 8000h): `z:/firmwares/Yamaha_TX802_ROM_v1.5.zip`; listing
  `re/dx/tx802.lst` (`python -I tools/yamaha/hd6303_dis.py ROM 8000 OUT --auto`: the `--auto`
  option follows the firmware's jump tables), strings `re/dx/tx802_v15_strings.txt`. v1.1 (from
  `Yamaha TX802_XB223_XB224.zip`), v1.3, v1.4 are also in the collection.
- Data ROM (XB536, 32 KB): the screen texts, value names, maxima, INIT data and the preset voices.
  It is bank-switched into 6000h-7FFFh (write 10h to 1200h: file 0000h-1FFFh; 11h: 2000h-3FFFh).
  The collection has an alternate XB536-B image (`Yamaha_TX802-jp_XB536-B.zip`, two of its voice
  banks replaced by user voices); its texts are the ones the v1.5 program ROM addresses (text table
  at 7100h, shown by FDE6). Strings: `re/dx/tx802_xb536_strings.txt`. The 8 KB XB223 is another
  processor's code, not used here.
- The TX802 has a 40x2 LCD; its menus are 40-character lines such as "******   PERFORMANCE EDIT MENU
  *******" / "rcvch vol  out  lmt shft mtt# dtune name".

## Voice

The DX7II voice formats (VCED + ACED, VMEM + AMEM) and the DX7II labels: the TX802's voice pages
(data ROM texts 70-96, "OP    Osc    >Mode  >Coarse>Fine >Detune", "LFO  >Wave>Speed>Delay>Mode>Pmd
>Amd>Sync", "Mod. wheel   >Pmod >Amod >EGbias"...) use the same words. Differences, all from the
firmware:

| What | TX802 | Evidence |
|---|---|---|
| ACED bytes 39-48 (foot control 2, MIDI IN control, unison detune, FC1 as CS1) | not used: sent as 0, ignored when received | sender A915 (39 bytes, then ten zeros), receiver A12E (stores bytes 1-39 only); VOICE EDIT(II) MENU "mode bend rpch prta wheel foot brth aftr" has no FC2 / MIDI IN page |
| Pitch bend mode (ACED 18) | none (maximum 0) | ACED maximum table, data ROM 0D34 |
| Key mode (ACED 15) | poly / mono (bit 0) | F2B3: "polymono" at F2D5 |

The editor shows those as read-only (kept for DX7II voices). Seen in the emulator: a pitch bend mode sent as 2 is
held to 0, and ACED 39-48 are answered as 0.

Also seen in the emulator (2026-11-30), and set in the editor:

- **Fractional mode locks**, as on the DX7II: an operator whose Scaling mode is fractional takes no change of its level
  and keyboard level scaling (VCED operator bytes 8-12, 16); the editor shows them read only (`editLocks`).
- **No pitch bend lock**: with a pitch bend Step the TX802 still takes a range change (the DX7II does not): `pbLock: false`.
- **A voice from memory keeps the DX7 Ams of its VMEM** (VCED operator byte 14): the DX7II makes it from the AMEM's
  Ams, the TX802 does not (`amemFix` keeps the voice as it is).

### 64 voices, program changes and the slot list

The TX802 keeps 64 internal voices in two blocks (VMEM at 6000h and 7000h of its voice RAM page).
System byte 2, "Voice data receive block" (SYSTEM4, RAM 565Fh, also parameter change `19 4D`, A779),
names the block for both directions: a received 32-voice bulk goes into it (receiver 9F77 / 9F94 adds
10h to the page) and a request for the voices (format 9) or their AMEM (format 6) is answered from
it (request handler ABF3 copies 565Fh into RAM FBh; senders A9AB 6000h / 7000h, A974 39E6h / 3D26h).
UTIL1 "Transmit 1-32 voice data" / "Transmit 33-64 voice data" set FBh themselves (A81C).

Program change (J99E6): on the "Perform select channel" (system byte 0; 17 = all) it selects a
performance (with the assign table, 56E4h). Otherwise, with "Program change" receive (byte 3) at norm,
it reaches every TG that starts a group on the message's channel (the channel map 3888h, built by CCCA;
omni TGs on every channel); at "G n" a program change on channel n reaches every group (mask 5987h).
Each TG keeps the bank of its voice (I, C, A, B: bits 7-6 of the performance's voice byte, FECF) and
takes voice (program AND 3Fh) + 1 of it (9A42): programs 0-63 select voices 1-64, 64-127 the same again.
So a program change cannot move a TG to another bank; the voice parameter of the performance
(`1A 10+t hi lo`) can.

The editor's Voices slot list (voice page): INTERNAL I01-I32 and I33-I64 (Get / Read names switch the
receive block to the block, request the AMEM and the voices, and set it back; Store sends the AMEM and
voices with the same switch around them), CARTRIDGE C01-C64, PRESET A01-A64 and B01-B64 (the data
ROM's banks: voices at data ROM 4000h / 6000h). Play reads the performance and sets the voice of each
group on the editor's channel through it (exact bank; TG1 when no group is on the channel). It never
sends a program change: on the Perform select channel (system byte 0, channel 1 after Init system) that
selects a performance, and elsewhere the TG keeps its bank. Edit and Read names of any bank put the voice into one TG (the first group on the editor's
channel, else TG1) with that voice parameter and read the TG's voice back (the parameter change makes
it the TG being edited, A6F4; the voice requests answer that TG through D614, A93C / A915), so that TG's
voice in the performance edit buffer is replaced. A 32-voice bulk the TX802 sends by itself (UTIL1) is
taken as the block the receive block names (the menu's choice is not in the message).

## Performance ("LM  8952PE", 116 bytes)

Eight tone generators (TG1-8) of two notes each: the parameter is stored for TG1-8 one after the
other (byte = parameter x 8 + TG), then the 20-character name. The parameter-change receiver
(A6E2) takes the same numbering; the edit pages are E849-EB40; maxima table 8F6E; INIT data ROM
0E00h (UTIL5 "Initialize perf. edit buffer": the same twelve values for every TG and "Init perf").

| Bytes | Parameter | Range | Screen |
|---|---|---|---|
| 0-7 | TG link: the number of the TG whose group this TG is in (its own: it starts a group) | 0-7 | the play screen shows a voice only for each group's first TG (E180); rule 8DED: a TG starts a group or joins the group before it |
| 8-15 | Receive channel | 0-15 = 1-16, 16 = omni ("om") | PERF.EDIT1 "Receive channel (►Altr asgn)" |
| 16-23 | Voice | bits 7-6 I, C, A, B; bits 5-0 voice 1-64 | "ICAB" (FECF) |
| 24-31 | Detune | 0-14 = -7..+7 | PERF.EDIT7 "Performance detune" |
| 32-39 | Volume | 0-99 | "vol" page (numbers and bars, E8FD) |
| 40-47 | Output assign | off, I, II, I+II | PERF.EDIT3 "Output assign" (E8F1) |
| 48-55 | Note limit low | C-2..G8 (data ROM 2400h) | PERF.EDIT4 "Note limit low" ("alt" in alternate assign) |
| 56-63 | Note limit high | C-2..G8 | PERF.EDIT4 "Note limit high" |
| 64-71 | Note shift | 0-48 = -24..+24 | PERF.EDIT5 "Midi note shift" |
| 72-79 | EG forced damp | off / on | PERF.EDIT1 "EG forced damp" |
| 80-87 | Alternate assign | off / on | the "►" mark of "Altr asgn" on PERF.EDIT1 and the play screen |
| 88-95 | Micro tuning | see below | PERF.EDIT6 "Micro tuning" |
| 96-115 | Name | 20 characters | PERF.EDIT8 "Performance name" |

Micro tuning value (EA6E-EB40): high nibble = table, named from data ROM 1F00h ("Equal tmpr",
"Pure/major", "Pure/minor", "Mean tone", "Pythagorean", "Werckmeistr", "Kirnberger",
"Vallotti&Y", "1/4 shift", "1/4 tone", "1/8 tone"), low nibble = the key of the pure, mean tone and
Pythagorean tables (major key names data ROM 1090h "C Db D ... B", minor 10A8h "A A# B ... G#");
B0h-B1h the internal tables 1-2; C0h-FEh the cartridge's 1-63 (maximum FEh).

Links: a link change sent as a parameter change toggles whether the TG starts a group (the value
byte is ignored, AD83/B3DF), then the TX802 applies rule 8DED, so the TGs after it follow.

Alternate assign (8B39, run with every channel map, CCCA): TG1 never; TG n only while TG n-1 and TG n both
start a group on the same receive channel (the two groups take the notes in turn); otherwise the TX802
clears it. The editor applies the same rule after a link or channel change and shows the byte read only
where it cannot be on (checked in the emulator). The
editor offers each TG "starts a group" or "joins TG n" and applies the same rule. Only the group's
first TG plays its voice on its channel (channel map CCCA, note count CC89: two notes per TG);
alternate assign rejects note limit changes (A73D) and the TX802 shows "alt" for them.

### Messages

| Message | Bytes |
|---|---|
| Edit buffer | `F0 43 0n 7E 01 68 "LM  8952PE" <232> cs F7`: the 116 bytes as ASCII hex, two characters "0"-"9" "A"-"F" a byte, high digit first (D70E; decoder D652). The count is the data only (0168h = 232), unlike the other 7Eh dumps whose count includes the header; the checksum covers header and data (A9DD, 9FA4). |
| Memories | ONE message `F0 43 0n 7E` + 64 blocks `01 28 "LM  8952PM" <168> cs` + `F7`: performances 1-64 in order, each block its count, header, the 84-byte packed form as ASCII hex and its checksum (sender AA0B; 11589 bytes). The receiver (J9FB8, JA22F) writes block n into memory n (4066h + n x 84, counted from the F0; memory protect off). The editor read 64 separate messages before 2026-11-30 (wrong). |
| Parameter | `F0 43 1n 1A pp vv F7`, pp = byte number (0-73h). Voice and micro tuning (pp 10h-17h, 58h-5Fh) carry two data bytes `hi lo` (hi = bit 7) (A6E2, A35C). |
| Requests | `F0 43 2n 7E "LM  8952PE" F7` / `"LM  8952PM"` / `"LM  8952S "`. |

Packed memory (84 bytes, pack C84F, unpack C921): 0-7 link << 5 | receive channel, 8-15 voice,
16-23 micro tuning, 24-31 volume, 32-39 detune << 3 | alternate assign << 2 | output, 40-47 note
limit low, 48-55 note limit high, 56-63 EG forced damp << 6 | note shift, 64-83 name.

The editor: the Performance page (one section per TG), the MIDI channels page (link, voice,
channel, volume, note limits, note shift, output per TG; a TG plays when it starts a group),
Branch Library (edit buffer and the 64 memories, unpacked), translator (exact TX802 to TX802; from
other performances: the eight TGs shared out between the parts).

### Performance memories in the slot list, and the panel switches

No message selects or writes one performance memory. The panel switch messages do: `F0 43 1n 1B 41h+code vv F7`
(receiver A78F; `40h` restarts the TX802). Each message is one press: the value byte is not read, so a press
is one message (not a press and a release). Codes, seen in the emulator: 0-9 the digits, 0Ah INT, 0Bh CRT, 0Ch
ENTER, 0Dh -1 / NO / off, 0Eh +1 / YES / on, 10h PLAY (performance play, mode 0 in RAM 5964h), 11h VOICE
SELECT (1), 12h SYSTEM SETUP (2; the menu page is cleared, B7C6), 13h UTILITY (3), 14h PERFORMANCE EDIT (4),
15h VOICE EDIT (I) (5), 16h VOICE EDIT (II) (6), 17h STORE, 18h-1Fh the eight keys under the menu line.

| Editor | Panel switches |
|---|---|
| Play INTnn / CRTnn | PLAY, INT or CRT, two digits, ENTER (the digits wait for ENTER) |
| Store into INTnn | the performance (edit buffer bulk), then PLAY, STORE, INT, two digits, ENTER, YES ("Are you sure?"), YES ("Completed!") |
| Memory protect off (System page) | SYSTEM SETUP, the eighth menu key (SYSTEM8 "Internal memory protect"), -1 (off), PLAY |

A program change on the Perform select channel also selects a performance (J99E6 -> 9A69; with the assign table
on, through table 56E4h), but only in the play modes (5964h 0 or 1), and that channel can be off; the editor uses
the panel switches, which work whatever the setup. The slot list: INTERNAL INT01-INT64 (names from the 64 read in
one message, kept by the editor under `performance-memories`; Edit selects and reads the edit buffer, or, without
the TX802, unpacks the copy), CARTRIDGE CRT01-CRT64 (Play and Edit only).

Internal memory protect (565Ch) does not stop a store from the panel: STORE shows "Memory protected!" (the display
checks it), but YES, YES store the performance (BCA0 and C822 check only the cartridge's protect). It does stop
the bulks: AMEM, VMEM, the 64 performances, the system setup and the internal micro tunings (SA0B6, called by
9F45, 9F7C, 9FB8, 9FD6, A050). The TX802 sets it at every power-on (8B68), and no parameter change reaches it:
the editor's Memory protect off goes through the panel switches.

## System setup ("LM  8952S ", 263 bytes)

An edited object (System page). RAM 565Dh (internal memory protect, 565Ch, is not in it);
receiver 9FD6 (count 0211h with the header), sender AA58. The SYSTEM SETUP MENU pages (data ROM
11C8h "midi ctrl pfrm syex bank mted mtun prtct") are shown by table E1FD and edited through BDCA,
whose byte index lists (BE0C, BEA8, BEB8, BF42) point into the maxima 8F8B; INIT DBC2, with the
control number table 8E06 and the program table 8E27 (UTIL6).

| Bytes | Page | Values |
|---|---|---|
| 0 | SYSTEM3 Perform select channel | off, 1-16, all (FB1C) |
| 1 | SYSTEM4 System exclusive device number | off, 1-16, all |
| 2 | SYSTEM4 Voice data receive block | 1-32, 33-64 (also parameter change 19h 4Dh, A779); also the block a voice or AMEM request is answered from (ABF3) |
| 3, 4, 5, 12 | SYSTEM1 Midi message receive switch: Program change, After touch, Pitch bend, Control change | off, norm, G1-G16 (E25D) |
| 6 | SYSTEM1 Note on/off | all, odd, even |
| 7 | SYSTEM3 Perform select assign table | off, on |
| 8-10 | SYSTEM5 Cartridge bank select: TX802, Frac.scaling, M.tuning | 1-16 |
| 11 | SYSTEM7 Master tuning | 64 = centre (parameter change 04h 40h, A4FB) |
| 13-134 | SYSTEM2 Control number assign, controls 0-121 | off, Mod. wheel, Breath control, Foot control, Portamento time, Volume, Sustain switch, Portamento sw (data ROM 1000h), stored as their usual numbers 0, 1, 2, 4, 5, 7, 64, 65 (BE98) |
| 135-262 | SYSTEM3 Perform select number assign, programs 1-128 | INT01-64, CRT01-64 |

The TX802 takes no other system parameter change (group 19h only 4Dh; 1Bh the panel switches
41h-60h, 40h a reset), so the editor sends the whole setup for any other change (memory protect off:
the System page's Memory protect off action, above).

## Micro tuning and fractional scaling (per TG)

Both are edited objects (the DX7II's, `yamaha-dx7ii-data.js`, with a TG choice). The TX802 keeps them
per tone generator and applies dumps, requests and key changes to the TG being edited (RAM 596Bh),
which any performance parameter change for a TG selects (A6F4: TG = pp & 7):

| What | TX802 | Evidence |
|---|---|---|
| Micro tuning "LM  MCRYE " (256 bytes: 128 keys, hi / lo of the 14-bit value as on the DX7II) | the TG's table, RAM 3000h + TG x 100h (kept as value x 4 inside) | sender AB04, receiver A039, key change `18 7E kk hh ll` A7AB |
| Internal tables "LM  MCRYM" 00h / 01h | RAM 5764h + n x 100h, shared | sender AB43, receiver A050 |
| Fractional scaling "LM  FKSYE " (246 bytes as two characters 30h + nibble) | the TG's voice buffer 2000h + TG x 200h, from offset FEh | sender A8E2 (SADE0), change `18 7F` A7BB |

The pages choose a TG: with the performance read from the TX802 they first send that TG's receive
channel again (unchanged, `1A 08+t ch`) so the TX802 edits it; without it, they address the TG the
TX802 is editing. A TG that joins a group uses the group's first TG (the TX802 moves the TG being edited
to the group's head, S8EE1), so the TG choice lists the groups (e.g. "TG4-6") and selects the head.

The internal tables ("LM  MCRYM" 00h / 01h, RAM 5764h / 5864h) are kept as received (hi / lo); a TG's table
holds four times the value (converted when loaded, CB21, and when sent, CA16).

**Preset tables (the TX802's own, 2026-11-30).** They are not the DX7II's: a performance's micro tuning value
(high nibble 0-10) makes the table in the TG's RAM from the data ROM (page 11h, file 2000h-23FFh; CA72-CB7B): 23
steps for each table at 2000h + table x 46 and, for each of the 12 keys, the value of key C-2 at 2200h + table x 24;
only tables 2-5 (Pure/major, Pure/minor, Mean tone, Pythagorean) use the key (CAA3). Key C-2 takes the first value
and each next key adds the next of twelve steps starting at step 11 - key, the twelve over again (CB3D); a value
from F000h up is stored 1000h (an octave) higher. Equal temperament and the three quarter / eighth tone tables
come out as the DX7II's; tables 2-8 differ from the DX7II's by a step here and there (seen in the emulator: up
to 128 of 256 bytes). The editor's Preset action makes them (`tx802MtPreset`, the table names from data ROM 1F00h,
the keys from 1090h); checked for all 55 tables and keys against the v1.5 OS in an emulator.

Fractional scaling: the TX802 takes a change (18h 7Fh) directly into the operator the message names (no
operator select first, unlike the DX7II).

## AMEM

The TX802 handles the DX7II's 32-voice additional data (format 6, 32 x 35 bytes): it sends each
voice's 26 bytes (ACED 0-38) from RAM 39E6h (block 1-32) or 3D26h (33-64) followed by nine zeros
(A974), keeps bytes 1-26 of each 35 when receiving (9F40, A195), answers its request (AC0B) and sends
it before the 32 voices (A961). The editor's bank reads and writes it as on the DX7II.

The cartridge tables ("LM  MCRYC", "LM  FKSYC") are read by the Branch Library only.

## Emulator check

`node tools/yamaha/check_editor.mjs tx802` (test: `tests/yamaha-dx-emu.test.js`, skipped without the firmware) runs
the v1.5 OS (`re/dx/fw/tx802/Yamaha TX802-1.5  XB224 IC6 27C256.bin`) with its data ROM (`re/dx/fw/tx802/XB536.bin`,
the XB536 of the v1.4 set `Yamaha_TX802_ROM_v1.4.zip`; the XB536-B image differs only in its voice banks) in
`tools/yamaha/dx_emu.mjs`: an HD6303Y (on-chip RAM 40h-13Fh), ROM 8000h-FFFFh, RAM 2000h-5FFFh, the window
6000h-7FFFh chosen by the latch at 1200h (00h the 64 internal voices, 10h-13h the four 8 KB pages of the data ROM,
20h-3Fh the cartridge: none, port 5 bit 6 high), the LCD (2 x 40) at 1600h / 1601h, the panel keys as a matrix (port
2 selects a column, 1000h reads its rows, 1 = pressed: AEB7, AE09), the tone generator side on port 6 with the
handshake flag 21h bit 7 always ready. MIDI in: the SCI interrupt (8115) fills the ring 5CF0h-5E7Fh at 0046h, the
main loop takes from 0048h. The battery-backed RAM is first set as the TX802's own initialisation leaves it (test
mode's Init system DBD0 / DBAD and its first step DB6C / DB8D, run as subroutines), then the OS powers on again. Every
result is read through the TX802's own answers to the editor's requests and its RAM. 48 checks, all equal:

- boot to the performance screen; memory protect on after every power-on (a 32-voice bulk refused); the editor's
  Memory protect off (panel switches) clears 565Ch and returns to performance play;
- the voice (of the TG being edited): sent whole, every parameter as a live edit (twice), the name, both range ends:
  the answers to requests 5 and 0 equal (ACED 39-48 and the pitch bend mode not kept); Get equals 2000h + TG x 200h;
  the fractional mode locks and no pitch bend lock;
- the system setup: every setting as the editor sends it (19h 4Dh, 04h 40h, the rest whole), both tables, the
  answer ("LM  8952S ") and RAM 565Dh equal;
- the 64 internal voices: Store into I05 and I39 (receive block switched and back), Get both blocks (VMEM equal, AMEM
  equal in the 26 bytes the TX802 keeps), all 64 played by the editor and read back equal to its Edit of the slot;
  preset voices A01, A38, B01, B64 read by Edit equal the data ROM's;
- the performance: sent whole, every byte as a live edit (twice, links toggled as the TX802 groups them), renamed,
  RAM 3800h; alternate assign as the TX802 keeps and clears it;
- the 64 performance memories: Read names (one message), the Branch Library's 64 items, Play of INT01 / 05 / 32 / 64,
  Edit (on the TX802 and from the copy), Store into INT12 (also with memory protect on: it stores);
- micro tuning: all 55 preset tables and keys selected by the performance equal the editor's Preset; every key as a
  live edit (3000h, x 4), sent whole, internal tables 1 / 2 sent and read back; the TG choice (TG6 alone, and TG6 in
  TG4's group: TG4 edited);
- fractional scaling: every value as a live edit (twice), sent whole;
- device number off: no answer, no change; device number 1: another channel ignored.

Found by the check and fixed in the editor (2026-11-30): the 64-memory message format; the preset micro tuning
tables (the TX802's own); the voice Ams from memory (VMEM kept); the fractional mode locks (as the DX7II) and no
pitch bend lock; alternate assign; the TG choice for TGs in a group; voice Play without a program change.
Added: performance memory Play / Edit / Store and Memory protect off through the panel switches.

## Open

- A hardware check on a TX802.
- The cartridge (voices C01-C64, performances CRT01-CRT64, cartridge micro tuning and fractional scaling) is not in
  the emulator.

## Firmware references from the editor's former page texts

The page texts were rewritten in plain language (2026-11-27); these details they held are kept here.

- SYSTEM7 (E4AE): 64 = centre; sent as F0 43 1n 04 40 vv F7.
- micro tuning (RAM 3000h + TG x 100h: the bulk sender AB04, receiver A039 and the 18h 7Eh key change A7AB all use the TG being edited)
- Eight tone generators of two notes each. A TG that starts a group plays its voice on its receive channel; the TGs that join it add notes. Changes are parameter changes (1Ah, number = byte; a link change starts or ends a group).

## Name box

Voice name: 10 characters 20h-7Fh as the HD44780 LCD (A00 ROM) shows them: 5Ch the yen sign, 7Eh / 7Fh arrows (the panel itself types only 0-9, A-Z, space, - and ., DX7 v1.8 table D306); each changed character sent as a voice parameter change 145-154. Performance name: 20 characters 20h-7Fh (A00), each changed character sent as a performance parameter change 96-115 (checked in the emulator). (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 59)

The Generator page is the generic one (`js/devices/generic/generator.js`, `views/generator.js`); the family's settings are `voiceGenerator` in yamaha-dx-voice.js, switched on by buildDX (yamaha-dx.js, through buildDX7II) with the TX802's own `generator` fix.
- Parts: the Voice tab's cards, Algorithm first (Algorithm, LFO, Pitch EG, Voice, Key mode, Pitch bend, Portamento, Controllers), and OP1-OP6 (each operator tab, with its Scaling mode and Ams 0-7); the name is its own part. Genetics keeps ticked parts from the mother; the Patch Maker takes each part from another voice.
- Left alone: the operator on/off switches (edit buffer only, not in a voice dump: every result has all 6 on, as a voice the TX802 loads), the name characters (the name box is bred on its own); the additional bytes it does not keep (39-48) and the pitch bend mode (read only).
- Algorithm: made first. **Keep operator roles** (a switch above the tools, on by default): an operator's settings come only from a voice in which it is a carrier (or a modulator) as in the result's algorithm. A child takes such an operator from the parent whose algorithm it has; the morpher changes it half way, with the algorithm; the Patch Maker keeps it as the first part's voice (Algorithm) and says which. Off: from any voice. Voices on the same algorithm (or the same carriers) are not affected. Tick Algorithm under "Keep the mother's" to keep the mother's algorithm.
- Found with the generator check (fixed for the voice page too): a change of either Ams sets the other on the TX802 (the additional Ams to the DX7 Ams; the DX7 Ams to the additional Ams, at most 3), so the editor now shows both as the TX802 makes them (after()), and a generated voice holds them that way (its DX7 Ams = the additional Ams up to 3). An operator in fractional scaling keeps its level and scaling as the mother's.
- Sending: Play sends the voice as the editor's Send does (the additional data, then format 0). The morpher sends it once, then a change as its parameter change when that is quicker, else the whole voice: each SysEx message waits the TX802's pause (60 ms or more), so the whole voice goes once two or three values change (`shorter: 'time'`), and whenever a changed value is one the TX802 takes no change of in the voice before (`locks`).
- Checked in the emulator of its OS (`node tools/yamaha/check_editor.mjs tx802`, the generator steps): 11 generated voices (random, mix, mix with roles off, mutate, patch maker, four morph steps, a pad move) sent whole and as the changes from the one before, and every parameter that differs between two random voices changed alone: the edit buffer equal after each.
- Speed (Node, this PC): a brood of 16 about 10 ms.
