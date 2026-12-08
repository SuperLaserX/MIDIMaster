# Dave Smith Instruments Prophet '08

Eight-voice analog polysynth (2007; keyboard, desktop module, Special Edition): the Mopho / Tetra voice without
sub-oscillators, programs of two layers (Stack / Split), 2 banks of 128 programs. Editor:
`js/devices/defs/dsi-prophet08.js` (catalog id `sequential-prophet-08`), shared parts in `dsi-common.js`. Tag:
Firmware Encrypted. No unit.

## Sources

- The Operation Manuals 1.0 (2007) and 1.3 (May 2010, the OS 2.x Global menu; Wayback copy of the zZounds PDF) in
  `re/sequential/prophet08/docs/`.
- The OS update `Prophet_08_Keyboard_Main_2.3.syx` / `P8_Voice_1.5.syx`: encrypted, nothing read from them.
- The Tetra's readable Main OS 1.5 imports Prophet '08 programs (`F0 01 23 / 24`, 0x9D00DE90) by reading each byte b
  as NRPN b: every byte of the editor's map lands on the Tetra parameter of the same name
  (`tools/sequential/check_dsi_tables.mjs`).

## MIDI

`F0 01 23` (the Special Edition: 24) + 05 bank program request, 06 edit buffer request, 0E globals request; 02 bank
program `<439 packed>`, 03 `<439>` the edit buffer, 0F `<38 nibbles>` the globals (19 values, sent only). Parameters:
NRPN, layer A 0-199, layer B 200-399, globals 384-399.

## The program (384 bytes)

Byte = NRPN: layer A 0-101, the split point 118 and keyboard mode 119 (layer A only), the sequencer 120-183, the name
184-199; 102-117 unused; layer B 200-301 and 320-383. Bytes 95 and 96 are Unison Mode and Key Mode: the manuals'
table has them the other way round, but the Tetra reads a Prophet '08 program so, and the Mopho (numbered "for NRPN
compatibility with the Prophet '08") has Key Assign at 96. Destinations 0-43 and 44 = Seq Slew on tracks 2 / 4; 15
arpeggiator modes (OS 2.x); value texts as the Tetra OS shows them (the same voice).

## Globals (the 19 of the reply)

Program and bank playing (shown), Transpose, Fine Tune, MIDI Channel, Poly Chain (Off, Out 4, Out 8, In: the 2.x
menu), Clock (Internal, MIDI Out, MIDI In, MIDI In / Out), Local Control, Parameter Send / Receive, MIDI Program,
Pressure, Controllers, SysEx, Pedal, Sustain (Norm +, Norm -, Arp +, Arp -: the 2.x menu; the MIDI table's damper
polarity), Velocity / Pressure Curve 1-4, LCD Contrast (no NRPN).

## Editor

Program page in six tabs (A / B: Voice, Modulation, Sequencer; step grids), the name box, each change as its NRPN;
2 x 128 slots (Edit, Store, Play); the globals; translator (family `dsi-prophet08`).

## Open

- The OS is encrypted: the 2.x additions (arpeggiator modes, slew value 44, the Sustain and Poly Chain lists) follow
  the manual and the Tetra, not its code.
- The 2.x globals without a documented NRPN or reply place: Audio Out, MIDIParamLCD, CntrolReset, BalanceTweak,
  PotMode, EncMode, MultiMode.
- A hardware check.
