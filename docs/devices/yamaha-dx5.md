# Yamaha DX5

Definition: `js/devices/defs/yamaha-dx5.js`; the 94-byte performance shared with the TX7 and the
TX816 in `js/devices/defs/yamaha-dx-fn94.js`. **Not yet checked on a DX5**: checked against its own
v6 software run in an emulator (2026-11-30; section "Emulator check").

Source: DX5 v6 firmware (`z:/firmwares/Yamaha DX5 v6.zip`, one 27256 = 32 KB
at 8000h; v5's two 27128s are in `Yamaha DX5 v5.zip`). The DX5's processor is a **6809** (reset 9100:
`clra / tfr a,dp / orcc #FF / lds #8000`), not the HD6303 of the DX7 family, so it is read with
`tools/yamaha/m6809_dis.py` (listing `re/dx/dx5_v6.lst`: `python -I tools/yamaha/m6809_dis.py ROM
8000 OUT --auto tab:A264:8 A504`); strings `re/dx/dx5_v6_strings.txt`. 40x2 LCD.

## Edit parameters

Each edit parameter (panel button x 4) has a record in table **8234**: value position, label position,
length, label text. Indices 0-55 are the voice ("RD", "RC", "BP", "LC", "LD", "RS", "AM", "KV",
"OPL", "Freq", "Detune", "ALG", "FBL", "Wave", "Spd", "Dly", "PMD", "PMS", "AMD", "Sync",
"Os K Sync", "Transpose", "Voice name"; mapped to VCED by table CA2D), 56-99 the performance,
100-118 the utilities (Copy, Temp, Init, Recall, Save, Load, Format, M prot, M clear, Battery, Midi,
Status, Dump). Table **866D** gives each performance parameter's byte in the buffer (73A2h) and
maximum (bit 7 set); table **B8A7** its value display.

| Byte (A / B) | Label | Range / display |
|---|---|---|
| 0 / 30 | voice | bits 5-0 voice 1-64, bit 6 cartridge (FA9F) |
| 1 / 31 | Source | 0 the keyboard, 1-16 MIDI channel |
| 2 / 32 | Ply/Mon | Poly, Mono (BAC9) |
| 3 / 33 | PB rng | 0-12 (shows 12 while a step is set) |
| 4 / 34 | PB stp | 0-12 |
| 5 / 35 | P time | 0-99 |
| 6 / 36 | PG sw | Port, Glis (BB01) |
| 7 / 37 | P mode | Retain, Follow (poly) / Finger, FulTim (mono) (BB20) |
| 8 / 38 | Por P&K | Off, On |
| 9-16 / 39-46 | Mod, Ft., Aft, Br. ranges (0-15) and their EAP bits (E bit 2, A bit 1, P bit 0; BB4C) | Mod 9-10, Ft. 11-12, Aft 13-14, Br. 15-16 |
| 17-25 / 47-55 | (none) | never read; 0 ... 99 99 (the DX1's) |
| 26 / 56 | Att | 0-7 |
| 27 / 57 | P out | Off, On (output P, EC51) |
| 28 / 58 | Sus pdl | Off, On |
| 29 / 59 | Key sft | 0-48 = -24..+24 |
| 60 | Key assign | SNGL, DUAL, SPLT |
| 61 | Single channel | A, B (73DF: the channel that plays and is edited in single mode) |
| 62 | Detune | 0-15 (dual detune) |
| 63 | Split | 0-96, shown as the note value + 21 (C3 = 60; E0E2) |
| 64-93 | P name | 30 characters |

M tune (index 56, byte 5Eh = 7400h) is a system value, not part of the performance. INIT (SUBJOB2,
D550): bytes 1-29 of both channels from D533 (PB rng 5, Por P&K on, Mod 15 to pitch, Att 7, Sus pdl
on, key shift 0), 62 = 0, 63 = 39, blank name; the voices and bytes 60-61 are kept.

## MIDI (receiver A505, status dispatch A264)

- SysEx is taken on the Source channel of the current channel (A or B per byte 61), unless that
  channel is omni. Source 0 (the keyboard) with OMNI off makes the DX5 deaf to SysEx.
- Formats: 0 the current channel's voice (address at 76C7: 7000h for A, 709Bh for B), 1 the performance
  (73A2), 2 the performance memories (6000h, 4096 bytes), 9 32 voices (INT 01-32 at 4000h when A is
  current, 33-64 at 5000h when B). The DX5 sends them with n = its transmit channel (740A; F0EE, F10A)
  and a 7Dh "LM  DX5   " message. M prot refuses formats 2 and 9 ("Memory protected!").
- Group 0: voice parameters (DX7 numbers, below 155), 155 the operator switches (76E2h, inverted), 156
  the operator being edited; **9Dh EDIT, 9Eh FUNCTION, 9Fh STORE** (0 off, 1 on; C8BB): the panel's
  mode switches. The DX5 also sends these three when they change on its panel (CA5E: `F0 43 1n 01 1D..1F
  v F7`). Leaving EDIT turns every operator on (BDE3); a voice bulk and a program change keep the
  operator switches.
- Group 1 (C919): each number selects its page in FUNCTION mode, as the panel does, and sets the value
  (table CA40: number -> page; page + 56 = the edit record in 8234): 1-16 and 26-29 the current
  channel's bytes, 17-25 ignored (the DX1 bytes), 30 key assign, 31 single channel (these two direct),
  32 detune, 33 split, 34-63 the name. **Numbers 0 and 40h set M tune** (page 0; 0-127 taken, the
  panel stops at 126 = +63), not the voice: a voice is set only by the whole performance or a program
  change. Numbers 41h-7Fh only switch to FUNCTION mode.
- Program changes (A459): ignored in EDIT and STORE, and in FUNCTION on the name pages (voice name 89h,
  performance name 2Ah). Prog. change mode VOICE (7408 = 0): 0-31 select channel A's voice 1-32,
  32-63 channel B's 33-64 (single mode: on the current channel's Source; dual / split: each on its own
  channel's Source). PERFORMANCE: memory 1-64 (F999), **only with OMNI A and B both on** (A471).

The editor: Voice page (the current channel), Performance page (channel A, channel B, key assign;
changes to the other channel than the current one, and the voices, send the whole performance; after a
name character it re-sends Detune, after a voice name character the algorithm, to leave the name page),
Play in the voice list (9Dh 0 and 9Eh 0, then program change n, or 32 + n with channel B current),
System page (the 7Dh answer read only; M tune sent as group 1 40h), MIDI channels page
(A and B with voice, Source, key shift, attenuation), translator (exact DX5 / TX7 / TX816; from other
performances: two parts, key mode, split point).

Performance memories (format 2, RAM 6000h): Format 2 (4096 bytes) is 64 memories of 64 bytes in the DX5's packing (`yamaha-dx-fn94.js`
packFn94 / unpackFn94, from the DX5 v6 pack CB27 and unpack F999; the TX7 sender E32A/E396 and the
TF1 sender D347 build the same records): 0/16 voice bits 4-0 | half B 20h | Ply/Mon 40h, 1/17 PB stp
<< 4 | PB rng, 2/18 P time, 3/19 Source << 3 | Por P&K 4 | P mode 2 | PG sw 1, 4-7/20-23 the four
controllers (EAP << 4 | range), 8-13/24-29 the DX1 bytes 17-25, 14/30 Att | P out 8 | Sus pdl 10h |
Source 16 as 20h | voice cartridge bit 40h, 15/31 Key sft | PB stp bit 3 as 40h, 32 Key assign |
Single channel << 2 | Detune << 3, 33 Split, 34-63 the name. Unpacked as the DX5 does (voice A from
1-32, B from 33-64; PB rng shown 12 while a step is set). The Branch Library splits the 64
memories into performance items (sent as format 1). The Performance page's slot list (Performance
memories 1-64) reads them (request format 2), Edits one and Stores by packing it into the editor's
copy (CB27's packing) and sending all 64 (the DX5 takes format 2 into 6000h).

## Voice value texts

The voice page uses the DX5's own displays (table B8A7, one routine per edit index of the records
8234): curves "-L", "-E", "+E", "+L" (B99C), oscillator mode "R" / "Hz" (B9CC), Detune "-7" .. "+0" ..
"+7" (B9B7), Sync and Os K Sync "Off" / "On" (BAE4, texts BAFB), Transpose "-24" .. "+0" .. "+24"
semitones (BB38; the DX7 shows a note), LFO waves (BB74), ALG + 1, BP as a key (E0E2: value + 21, the
same names as the DX7's), and the frequency (B9E3): the ratio as the DX7 shows it ("0.50" ..
"61.69"), the fixed frequency with three digits from its own table 80F4 (BCD per F FINE) and the decade
from coarse bits 0-1: "1.00", "10.0", "100", "1000" (the DX7 shows four: 1.000Hz; the DX5's table is
right at fine 44, 2.75, where the DX7's has 2716). The editor adds " Hz" (the DX5 shows the mode "Hz"
next to the value). The EG and level values are plain numbers on both.

## System status (7Dh) and the FUNCTION / MIDI settings

The DX5 answers `F0 43 2n 7D F7` (request handler F06F -> EFA7, only while SUBJOB4 System exclu.
communication is on) with `F0 43 0n 7D 00 10` + 16 bytes:

| Byte | Contents |
|---|---|
| 0-9 | "LM  DX5   " (F048) |
| 10, 11 | ROM bytes 8000h-8001h: 06 00 (version 6) |
| 12 | bits 0-4: RAM 76EA bits 3-7, the status line's EDIT, FNCT, STOR, CTGA, CTGB (texts F1F7: the panel modes, and channel A's / B's voice from the cartridge); bit 5: M prot (7401, "Internal memory write protect": set at every power-on 919E, refuses bulks A600); bit 6: flag 7720 (set while the routine A92D runs: MIDI and SysEx off, M tune 3Fh, a note table B708) |
| 13 | bit 0 MIDI switch (7402), 1 SUBJOB1 Basic event data output (7403), 2 SUBJOB2 Other event data output (7404), 3 SUBJOB4 System exclu. communication (7405), 4 / 5 SUBJOB5 OMNI mode A / B (7406 / 7407), 6 SUBJOB7 Prog. change mode VOICE (0) / PERFORMANCE (D99A) |
| 14 | bit 0 SUBJOB3 After touch data output (7409); bits 1-4 SUBJOB6 Transmit channel (740A, also the n of every message the DX5 sends, F052) |
| 15 | SUBJOB8 Y/N switch assign: 0 off, else the control number 64-95 (740B 1-32 + 3Fh, DA42) |

(MIDI utility pages D6CA-D830, texts DA62-DC9E.) The DX5 takes none of these over MIDI: no 7Dh bulk
(formats 0, 1, 2, 9 only) and no parameter change for them (groups 0 and 1, C7F0 / C919). M tune
(7400h, 0-126 shown as -63..+63 with the digit padded, "+ 0", BBF6; edit index 56) is the other way
round: in no answer, but taken as group 1 number 40h (or 0). So the editor's **System** page (object
`system`, 7 bytes: the answer's 10-15 and M tune) reads the 7Dh answer (Get from device; the Branch
Library also takes the message as this object) and sends only M tune, which keeps what the editor last
sent (63 = +0 at first). Before Get it shows MIDI and SysEx on and M prot off (the user's setting; the
DX5 turns it on at power-on).

## Emulator check

`node tools/yamaha/check_editor.mjs dx5` (test: `tests/yamaha-dx-emu.test.js`, skipped without the
firmware) runs the v6 OS (`re/dx/fw/dx5/`) in `tools/yamaha/dx_emu.mjs`: the 6809 core of
`tools/m6809/cpu.mjs` behind the HD6303's interface (class `M6809Acia`), the 6850 ACIA at 0060h / 0061h
as the MIDI port (its interrupt on NMI: A66E fills the ring 7882h-7A81h, the main loop takes from 787Bh;
sending is polled, F5D5), a periodic IRQ (the OS does not acknowledge it), RAM 4000h-7FFFh, the LCD at
0085h (data) / 0086h (RS bit 0, E bit 2), the other I/O as latches. MIDI switch, System exclu.
communication and the Sources 1 are set in RAM (panel settings; a battery change clears them). 33
checks, all equal:

- M prot on (power-on): a 32-voice bulk refused; then off;
- system: the 7Dh answer for three panel settings, each value the editor shows equal to the RAM
  (7402h-740Bh), the answer on the transmit channel;
- the voice: sent whole, every voice parameter as a live edit (161 changes, twice), the name, both
  range ends: the DX5's voice answer equal (operator switches from 76E2h) and the edit buffer 7000h;
- the frequency display: the editor's text equals the DX5's own routine B9E3 for both modes, every
  coarse and fine (6400 values);
- the performance: every parameter as the editor sends it (89 messages, twice), each checked in 73A2h
  at once, M tune untouched; with channel B current (56 messages); the Source of A moved to 3 (the DX5
  answers on channel 3 only) and back; sent whole;
- the performance memories: the answer equals 6000h; Store into 03, read back and unpacked equal;
  selected on the DX5 (EDIT and FUNCTION off, program change in PERFORMANCE mode with OMNI A and B):
  its unpacking (F999) equals the editor's but for the DX1 bytes 17-25 / 47-55, which F999 leaves as
  they were; a bare program change on the name page, and one with OMNI B off, are ignored;
- the 32 voices: Store into 4000h, the 32-voice answer taken by the editor equal, all 32 played and read
  back equal; with channel B current Store goes to 5000h and Play selects 33, 38, 64 for channel B;
  Play after a voice edit (EDIT on: a bare program change is ignored) and after a rename by the editor;
- M tune: 0, 63, 100, 126 from the System page are in 7400h and on the DX5's M tune page; Get keeps the
  value sent;
- a parameter change on another channel is ignored.

Fixed by the check (2026-11-30): the voice bytes went as group 1 number 0, which the DX5 takes as M tune
(now the whole performance); Play sent a bare program change, ignored in EDIT and on the name pages
(now 9Dh 0 and 9Eh 0 first, and 32 + n with channel B current); after a name the DX5 stayed on the name
page (now one more change leaves it); a whole voice kept the DX5's operator switches (now 155 is always
sent); the fixed frequency showed the DX7's four digits; M tune added; the status line's EDIT, FNCT,
STOR, CTGA, CTGB named (were one "Play state" number).

Open: a hardware check.

## DX1

No DX1 firmware or document is in the collection. The DX1 uses this performance format; its own
bytes are 17-25 of each channel, which none of the DX5, TX7 and TF1 firmwares reads.

## Firmware references from the editor's former page texts

The page texts were rewritten in plain language (2026-11-27); these details they held are kept here.

- Single, dual or split (the status line's SNGL / DUAL / SPLT, F1F7).
- The panel mode bits EDIT, FNCT and STOR (08h, 10h and 20h of 76EA), sent and taken as group 0 numbers 9Dh, 9Eh and 9Fh.

## Name box

Voice name: 10 characters 20h-7Fh as the HD44780 LCD (A00) shows them, the changed characters as parameter changes 145-154, then the algorithm once to leave the name page (A461). Performance name: 30 characters the same way, group 1 numbers 34-63, then Detune once. (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 59)

The Generator page is the generic one (`js/devices/generic/generator.js`, `views/generator.js`); the family's settings are `voiceGenerator` in yamaha-dx-voice.js, switched on by buildDX (yamaha-dx.js).
- Parts: the Voice tab's cards, Algorithm first (Algorithm, LFO, Pitch EG, Voice), and OP1-OP6 (each operator tab); the name is its own part. Genetics keeps ticked parts from the mother; the Patch Maker takes each part from another voice.
- Left alone: the operator on/off switches (edit buffer only, not in a voice dump: every result has all 6 on, as a voice the DX5 loads), the name characters (the name box is bred on its own).
- Algorithm: made first. **Keep operator roles** (a switch above the tools, on by default): an operator's settings come only from a voice in which it is a carrier (or a modulator) as in the result's algorithm. A child takes such an operator from the parent whose algorithm it has; the morpher changes it half way, with the algorithm; the Patch Maker keeps it as the first part's voice (Algorithm) and says which. Off: from any voice. Voices on the same algorithm (or the same carriers) are not affected. Tick Algorithm under "Keep the mother's" to keep the mother's algorithm.
- Sending: Play sends the voice as the editor's Send does (format 0 to the current channel, then the operator switches). The morpher sends it once, then a change as its parameter change when that is quicker, else the whole voice: each SysEx message waits the DX5's pause (60 ms or more), so the whole voice goes once two or three values change (`shorter: 'time'`), and whenever a changed value is one the DX5 takes no change of in the voice before (`locks`).
- Checked in the emulator of its OS (`node tools/yamaha/check_editor.mjs dx5`, the generator steps): 11 generated voices (random, mix, mix with roles off, mutate, patch maker, four morph steps, a pad move) sent whole and as the changes from the one before, and every parameter that differs between two random voices changed alone: the edit buffer equal after each.
- Speed (Node, this PC): a brood of 16 about 10 ms.
