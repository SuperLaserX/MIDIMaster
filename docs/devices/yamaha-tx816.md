# Yamaha TX816 (TF1 modules)

Definition: `js/devices/defs/yamaha-tx816.js`. **Not yet checked on a TX816**: checked against the TF1's
own software run in an emulator (2026-11-30; section "Emulator check").

The TX816 is a rack of eight TF1 modules; each is a DX7 tone generator with its own MIDI IN / OUT /
THRU, its receive channel (panel MIDI CH, or omni) and 32 voices. The editor reaches a module by
its channel: the Voice and Function data pages work on the channel in the top bar, the Modules page
and its MIDI channels page send each module's settings on that module's channel.

Source: TF1 firmware `z:/firmwares/Yamaha_TF1_iN0104-2.zip` (HD6303, 16 KB
at C000h); listing `re/dx/tf1.lst` (`python -I tools/yamaha/hd6303_dis.py ROM C000 OUT --auto`),
strings `re/dx/tf1_strings.txt`. (The other archive, `Yamaha TF1 TX816 (MBM27128-25) CA00H.rar`, is
not unpacked.) The TF1 has only a two-digit LED display (F9B7 drives it), so the voice labels are the
DX7's (`yamaha-dx7.md`) and the function data's the DX5's (`yamaha-dx5.md`).

## Messages (SysEx receiver CFC0)

| What | Message | Firmware |
|---|---|---|
| Voice | format 0 (155 bytes) at 52F3; request answered | D0C2, sender D238 |
| Function data | format 1 (94 bytes) at 538F; request answered | D0DE, sender D280 |
| Function memories | format 2 (4096 bytes; 32 x 16 packed at 5080) | D0F7, sender D347 |
| 32 voices | format 9 (4096 bytes) at 4000; refused while memory protect is on | D0FF, sender D2F0 |
| Status | request `F0 43 2n 7D F7` answers `F0 43 00 7D 00 10 "LM  8950  " 01 01 ff cc bb 00 cs F7`: ff = 0Ah + 10h omni (5401h) + 20h memory protect (53FFh) + 40h while the panel shows its voice select page (11h), cc = channel (5400h), bb = the battery (5407h, tenths of a volt) | D49F |
| Group 1 | 1 = MIDI channel (1-16, the module moves to it), 2-16 and 26 the function data bytes (maxima EB69), 64 = master tune (53FB, 64 = 0; the DX7 function number) | EA8E |
| Group 4 (+128) | 5 / 6 key limit low / high, 7 memory protect (0 off, 7Fh on), 8 = 7Fh initialise ("TF1 INITIALIZED") | ED7C |
| Program change | voice 1-32, which also recalls the voice's function memory | CD9A |

## Function data

The DX1/DX5 performance format (`yamaha-dx-fn94.js`, names from the DX5 firmware). The TF1 reads
channel A's bytes 2-16 and 26 (group 1 numbers; maxima EB69), takes channel B instead when byte 61
(single-mode channel) is B (D1A8), and keeps its key limits in the name: it sends
`"NN VOICENAME  Lo:C -2 Hi:G 8 "` (D826: voice number, the voice's name, the limits as note and
octave texts D8BD / D8D5) and reads the limits back from those characters (D980; no text: 0 and 127).
The rest it sends as constants and never reads (D7F0: byte 1 = 0, 8 = 1, 17-25 = 0 ... 99 99,
27-29 = 0 1 24, 60-63 = 0 0 0 39; channel B = channel A): those show read-only. Byte 8 (Por P&K) it
takes as group 1 number 8 but never uses (the controller code EF8C stops before it) and sets to 1
before sending: read only too. The key limit fields
edit the name text and send group 4 numbers 5-6.

## Modules page

One section per module: MIDI channel (a change is sent on the module's old channel as group 1
number 1), voice (program change), key limits (group 4, 5-6), master tune (group 1, 64),
attenuation (group 1, 26), memory protect (group 4, 7; the user keeps it off; on after every
power-on, C3FE), and from the status answer, read only: omni (set on the module's panel only: the
key on its MIDI page sets 5401h, C607; no message changes it) and the battery (status byte 14, 5407h:
CCEE steps the DAC on port 6 until the comparator on port 5 bit 0 drops, volts x 10 = steps x 5Ch /
256; measured at power-on and on the panel's battery page; below 22 = 2.2 V the module shows a
warning, C3F3). **Find modules**
asks channels 1-16 for the 7Dh status and fills the modules' channels in the order they answer (only
modules whose MIDI OUT reaches the computer can answer). The MIDI channels page shows the eight
modules with voice, channel, key limits, attenuation and master tune.

Translators: function data (exact TX816 to TX816; a TX7 / DX5 function data keeps its bytes and gets
the TF1 name text), Modules (eight parts: channel, voice, key limits, attenuation).

Function memories (format 2): the TF1 keeps each memory as the 16 bytes of one half of the packed
record (5080h) and sends 64 records, its 32 twice (D347: half B a copy of A, Por P&K on, Sus pdl on,
split 39, name "               Lo:     Hi:   "); on receipt it takes half A, or half B when the record
is in single mode on channel B (D151). Format 2 (4096 bytes) is 64 memories of 64 bytes in the DX5's packing (`yamaha-dx-fn94.js`
packFn94 / unpackFn94, from the DX5 v6 pack CB27 and unpack F999; the TX7 sender E32A/E396 and the
TF1 sender D347 build the same records): 0/16 voice bits 4-0 | half B 20h | Ply/Mon 40h, 1/17 PB stp
<< 4 | PB rng, 2/18 P time, 3/19 Source << 3 | Por P&K 4 | P mode 2 | PG sw 1, 4-7/20-23 the four
controllers (EAP << 4 | range), 8-13/24-29 the DX1 bytes 17-25, 14/30 Att | P out 8 | Sus pdl 10h |
Source 16 as 20h | voice cartridge bit 40h, 15/31 Key sft | PB stp bit 3 as 40h, 32 Key assign |
Single channel << 2 | Detune << 3, 33 Split, 34-63 the name. Unpacked as the DX5 does (voice A from
1-32, B from 33-64; PB rng shown 12 while a step is set). The Branch Library splits them into function
data items.
The Function data page's slot list (Function memories 1-32, one copy per module) reads them
(request format 2, D05C), Edits one and Stores by packing it into the editor's copy (both copies, the
voice bits set to the slot) and sending all 64 records (taken by D151 into 5080h + 16 x memory). Play
sends program change n, which recalls voice n with its function memory (CD9A).

## Emulator check

`node tools/yamaha/check_editor.mjs tf1` (test: `tests/yamaha-dx-emu.test.js`, skipped without the
firmware) runs the TF1 OS (`re/dx/fw/tf1/`) in `tools/yamaha/dx_emu.mjs`: an HD6303X-type CPU (RAM
40h-FFh on chip, as the TX7), RAM 4000h-5FFFh, the two-digit LED at 77FFh / 7800h, port 5 with the
three panel keys (bits 5-7, 0 = pressed), the battery comparator (bit 0, against the DAC on port 6)
and bit 1 low. Bit 1 is a line that, when high, stops every answer and transmission (requests D021,
the voice select page's dump C746, the dump page CA18). 25 checks, all equal:

- the 7Dh answer after power-on (channel 1, memory protect on, battery 3.0 V) as the Modules page
  shows it; memory protect turned off from the Modules page; the battery at three levels;
- the voice: sent whole, every voice parameter as a live edit (161 changes, twice), the name, both
  range ends: the TF1's voice answer equal (operator switches in RAM 538Eh) and the edit buffer 52F3h;
- the 32 voices: Store into 4000h, the 32-voice answer taken by the editor equal, all 32 played (program
  change) and read back equal;
- function data: every value the TF1 reads changed as the editor sends it (46 messages, twice), channel
  A checked in 538Fh at once, the answer equal; sent whole with Single channel B (taken as A, D1A8); key
  limits 36-96, 0-127, 60-61 in 53F9h / 53FAh and in the answer's name text;
- function memories: the format 2 answer; Store into 03, read back; Play 03 recalls voice 3 with its
  function data equal;
- the Modules page: master tune (53FBh) and attenuation (53A9h); the channel moved to 5 (sent on 1: the
  TF1 then answers on 5 only) and back; omni on (5401h, panel only): the TF1 answers any channel and its
  status says so; a parameter change on another channel is ignored.

Fixed by the check (2026-11-30): Por P&K (byte 8) was editable (now read only); omni and the battery
named and shown on the Modules page (status byte 12 bit 4, byte 14).

## Firmware references from the editor's former page texts

The page texts were rewritten in plain language (2026-11-27); these details they held are kept here.

- The channel the module listens on (its panel MIDI CH). A change is sent on the old channel as group 1 number 1 (EB44).

## Name box

Voice name: 10 characters, printable ASCII: the TF1 has a two-digit LED display and keeps the name as sent (parameter changes 145-154 of the changed characters). The function data name is not editable: the TF1 writes the voice and key limits into it (D826). (generic/namefield.js; queue row 28, 2026-12-02.)

## Generator (queue row 59)

The Generator page is the generic one (`js/devices/generic/generator.js`, `views/generator.js`); the family's settings are `voiceGenerator` in yamaha-dx-voice.js, switched on by buildDX (yamaha-dx.js).
- Parts: the Voice tab's cards, Algorithm first (Algorithm, LFO, Pitch EG, Voice), and OP1-OP6 (each operator tab); the name is its own part. Genetics keeps ticked parts from the mother; the Patch Maker takes each part from another voice.
- Left alone: the operator on/off switches (edit buffer only, not in a voice dump: every result has all 6 on, as a voice the TF1 loads), the name characters (the name box is bred on its own).
- Algorithm: made first. **Keep operator roles** (a switch above the tools, on by default): an operator's settings come only from a voice in which it is a carrier (or a modulator) as in the result's algorithm. A child takes such an operator from the parent whose algorithm it has; the morpher changes it half way, with the algorithm; the Patch Maker keeps it as the first part's voice (Algorithm) and says which. Off: from any voice. Voices on the same algorithm (or the same carriers) are not affected. Tick Algorithm under "Keep the mother's" to keep the mother's algorithm.
- Sending: Play sends the voice as the editor's Send does (format 0 to the module on the editor's channel). The morpher sends it once, then a change as its parameter change when that is quicker, else the whole voice: each SysEx message waits the TF1's pause (60 ms or more), so the whole voice goes once two or three values change (`shorter: 'time'`), and whenever a changed value is one the TF1 takes no change of in the voice before (`locks`).
- Checked in the emulator of its OS (`node tools/yamaha/check_editor.mjs tf1`, the generator steps): 11 generated voices (random, mix, mix with roles off, mutate, patch maker, four morph steps, a pad move) sent whole and as the changes from the one before, and every parameter that differs between two random voices changed alone: the edit buffer equal after each.
- Speed (Node, this PC): a brood of 16 about 10 ms.
