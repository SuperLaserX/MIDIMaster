# Dave Smith Instruments Prophet 12

12-voice hybrid polysynth (2013; keyboard and desktop module): per layer four oscillators with wave morphing (Wave
Left / Center / Right), sub-octave, FM and AM, a lowpass and a highpass filter, four envelopes, four LFOs, sixteen mod
slots, four delays with filters, character effects, unison and an arpeggiator with 32 locked notes; two layers (A / B,
Stack or Split); 8 banks of 99 programs of 1024 bytes. Editor: `js/devices/defs/dsi-prophet12.js` (catalog id
`sequential-prophet-12`) with the generated `dsi-prophet12-data.js`. No unit.

## Sources

- The OS update `z:\firmwares\Sequential\Prophet 12\Prophet12_Keyboard_OS1.4.2.3-ReadMe.zip`
  (`P12_Keyboard_Main_1.4.2.3.syx`, `F0 01 2A 77`: 512 blocks of 1024 bytes packed one by one): a readable PIC32 image
  at 0x9D000000 (crt0 0x9D07D020: gp 0xA00086F0); Ghidra project and listing in `re/sequential/prophet12/`.
- The Operation Manual 1.0 (May 2013) names the parameters; the OS 1.4.1 addendum lists FM Mode, assignable unison
  voices, the new destinations and alternate tunings. Where the manual differs (the name's NRPNs 483-502, BPM at NRPN
  296, destinations 0-104), the OS is followed.

## From the OS

| Table | What |
|---|---|
| 0x9D071840 | NRPN 0-511 -> parameter (443 = none); layer B is NRPN 512 + n |
| 0x9D068AC0 | 444 parameter records {max, default, name, label}; the defaults are the Basic Program |
| 0x9D030224 | the dump packer: words 0xA0001FB4 + 2 (512 layer + parameter), layer A then B: 1171 packed bytes |
| 0x9D01AFAC | the display routine (?, parameter, value, buffer), run in unicorn for every value |
| 0x9D0688F8, 0x9D0717FC, 0x9D01B6C0 | global descriptors, NRPN 1024-1049 -> global, the global display |
| 0x9D017620 | the globals request: header 0F, globals 0-20 and 30-34 one byte each, F7 |

`node tools/sequential/p12_extract.mjs` rebuilds the data (with `pro2_emu.py`, profile `p12`).

## Editor

Program page in ten tabs (A and B: Oscillators, Filters & Envelopes, Modulation, Delays, Unison & Arp; the locked notes
as a step grid), name boxes for both layers, each change as its NRPN; 8 x 99 slots; Global page (26 globals with the
OS's texts); translator (family `dsi-prophet12`, layer A).

## Checked

`tests/dsi-prophet12.test.js`: both layers' bytes and NRPNs owned once and every byte placed, the names, messages,
translator, and the generated data against the OS's NRPN, descriptor and global tables when the OS is in `re/`.

## Open

The 101 unnamed bytes per layer; the receive path was not run; a hardware check.
