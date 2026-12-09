# Dave Smith Instruments Pro 2

Mono / paraphonic synth (2014): four oscillators (with Wave Left / Center / Right and super shapes), two filters,
five envelopes, four LFOs, sixteen mod slots, four delays, character effects (Air, Girth, Hack, Decimate, Drive), a
16-track sequencer; 8 banks of 99 programs of 1024 bytes. Editor: `js/devices/defs/dsi-pro2.js` (catalog id
`sequential-pro-2`) with the generated `dsi-pro2-data.js`. No unit.

## Sources

- The OS update `z:\firmwares\Sequential\Pro 2\Pro2_OS1.4ReadMe.zip` (`Pro2_Main_1.4.0.1.syx`, `F0 01 2C 79`: 512
  blocks of 1024 bytes, each packed on its own). Unpacked it is a readable PIC32 image at 0x9D000000 (crt0
  0x9D07FE20: gp 0xA0008CE0); Ghidra project and listing in `re/sequential/pro2/`.
- The Operation Manual 1.2 (April 2017): its NRPN table names the parameters
  (`re/sequential/pro2/docs/program_nrpns.json`). It omits OS 1.4's additions (Wave Center, FM Mode, the delay Mode,
  Delay FB Mode, Direction, Paraphonic, destinations 143-184 and Seq Note) and gives some lists in another order.

## From the OS

| Table | What |
|---|---|
| 0x9D044A94 | NRPN 0-1023 -> program parameter (511 = none) |
| 0x9D045C54 | the 1024 program parameters: 12-byte records {max, default, name, label}; the defaults are the Basic Program |
| 0xA0006B68 | the edit buffer: 1024 words, parameter p at word p (FUN_9D02DA6C sets one, clamped) |
| 0x9D02D214 | the dump packer: the 1024 words' low bytes in order, 146 x 7 + 2 = 1171 packed bytes |
| 0x9D001E4C | the display routine (parameter, value -> text), run in unicorn for every value of every parameter |
| 0x9D03F6C0 | the 648 value texts the routine picks from |
| 0x9D04493C, 0x9D045438 | NRPN 1024-1194 -> global, and the global descriptors; 0x9D002544 shows a global's value |
| 0x9D013BF4 | the globals request: header 0F, then globals 0-171 one byte each, F7 |
| 0x9D038860 | a step's on / rest bit: byte 478 + track (+8 per 8 steps), bit = step mod 8 |

`node tools/sequential/pro2_extract.mjs` rebuilds `dsi-pro2-data.js` from these (with `pro2_emu.py`).

## The program (1024 bytes)

Byte = parameter index. 309 named parameters (oscillators 0-64, filters and amp 83-102, delays 103-142, LFOs
143-178, envelopes 179-220, mod slots 226-273, keyboard / arp 274-286, the panel mod pair 373-374, track destinations
398-413, sequencer settings 414-422, track resets 462-477), the name at 378-397 (20 characters, NRPN 480-499), the
steps: values 512-767 (tracks 1-8 x 32 steps; in 16x16 tracks 9-16 are steps 17-32 of 1-8), slew / tie 768-1023
(bit 7 the tie), track 1's slews 430-461, the on / rest bits 478-509 (NRPN 404-435, which the manual leaves out).
119 bytes have no name and (but one) no NRPN in the OS: kept as read.

## Editor

Program page in six tabs (Oscillators, Filters & Envelopes, Modulation, Delays, Keys / Arp / Sequencer, Steps: four
step grids for values, on / rest, ties and slews), the 20-character name box, each change as its NRPN (a step's on bit
or tie sends its whole byte); 8 x 99 slots; Global page (the user's 26 globals with the OS's texts); translator
(family `dsi-pro2`).

## Checked

`tests/dsi-pro2.test.js`: bytes and NRPNs owned once, every byte placed, the step addressing, the messages, the
translator, and the generated data against the OS's NRPN and descriptor tables when the OS is in `re/`.

## Open

- The 119 unnamed bytes; the MIDI receive path (an RTOS queue) was not run; Track Reset shows 0-32 (the manual: NRPN
  1-33); the globals reply's calibration values over 127; a hardware check.
