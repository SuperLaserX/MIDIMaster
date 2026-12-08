# Dave Smith Instruments Mopho

One-voice analog synth (2008; the Mopho Keyboard, SE and x4 use the same program format here): the Prophet '08
voice with two sub-oscillators and an audio input (envelope follower, peak hold, Push It gate), a four-track 16-step
sequencer, 3 banks of 128 programs. Editor: `js/devices/defs/dsi-mopho.js` (catalog id `sequential-mopho`), shared
parts in `dsi-common.js`. Tag: Firmware Encrypted. No unit.

## Sources

- The Mopho Operation Manual 1.2 (MIDI chapter: the 256-byte program, byte -> NRPN) and the 1.4 Manual Addendum
  (15 arpeggiator modes, Seq 1 / Seq 3 Slew on tracks 2 / 4, new globals), `re/sequential/mopho/`.
- The OS update `Mopho_Main_1.4.syx` (`z:\firmwares\Sequential\Mopho\Mopho_OS+ReadMe.zip`): 1024-byte blocks packed
  one by one, as the Tetra's; unpacked it is noise (encrypted), so nothing is read from it.
- The Tetra's readable Main OS 1.5 imports Mopho programs (`F0 01 25 ...`) through a Mopho byte -> Tetra byte table
  (0x9D0197A4): every byte of the editor's map lands on the Tetra parameter with the same NRPN
  (`tools/sequential/check_dsi_tables.mjs`), and byte 117 is the editor byte. The value lists are the Tetra OS's
  display texts (the shared voice).

## MIDI

`F0 01 25` + 05 bank program request, 06 edit buffer request, 0E globals request; 02 bank program `<293 packed>` (a
program, stored), 03 `<293>` the edit buffer, 0F `<20 nibbles>` the globals (sent only). Parameters: NRPN, program
0-199 and globals 384-406; program change with bank select CC 32.

## The program (256 bytes)

Bytes 0-108 and 117 parameters (the manual's order: Sub Osc 1 at byte 5 = NRPN 114, Key Assign at 16 = NRPN 96, Audio
In level at 19 = NRPN 116...), 109-116 and 118-119 unused, the sequencer at 120-183 (track 1: 0-125, Reset, Rest;
tracks 2-4: 0-125, Reset), the name at 184-199, 200-255 unused. Destinations 0-46 (the shared 0-43, Audio In Level,
Sub Osc 1 / 2) and 47 = Seq 1 / Seq 3 Slew on tracks 2 / 4; sources 0-22 (the shared 0-20, the envelope follower,
peak hold).

## Editor

Program page in three tabs (Voice, Modulation, Sequencer; the sequencer as a step grid), the name box, each change as
its NRPN; 3 x 128 slots (Edit, Store, Play); the globals (the manual's 10, each change as its NRPN); translator
(family `dsi-mopho`).

## Open

- The Mopho's own OS is encrypted: the 1.4 additions (arpeggiator modes, slew value 47) are not confirmed in its code.
- The 1.4 globals (BalanceTweak, Pedal Mode, M Program Ch): no documented NRPN or place in the globals reply.
- Whether the Mopho switches the arpeggiator and the sequencer off for each other, as the Tetra does.
- A hardware check.
