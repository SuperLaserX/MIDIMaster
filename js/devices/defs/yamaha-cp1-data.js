// Yamaha CP1: start values and presets, read from its own program 1.21 in the emulator (generated: re/tmp/fromdocs/cp1/gen.py; docs/devices/yamaha-cp1.md).
/** What a new effect type puts into its settings, from the first on (zeros at the end left out). */
export const STARTS = {
  '1.0': '18 0 0 13 0 0 0 0 0 0 0 0 0 8', '1.1': '25 0 0 8 0 0 0 0 0 0 0 0 0 5', '1.2': '5 0 0 4 0 0 0 0 0 0 0 0 0 8', '1.3': '7', '1.4': '12 0 0 4 0 0 0 0 0 0 0 0 0 8',
  '1.5': '9 0 0 5 0 0 0 0 0 0 0 0 0 8', '1.6': '19 0 0 7 0 0 0 0 0 0 0 0 0 6', '1.7': '11 0 0 7 0 0 0 0 0 0 0 0 0 6', '32.0': '70 0 8', '33.0': '64 0 3', '34.0': '64',
  '35.0': '111 7 60 58 0 0 64', '36.0': '64 0 127 64 0 0 8', '37.0': '0 0 127 64 0 0 8', '38.0': '144 0 24 0 0 0 64', '39.0': '3', '40.0': '13 8 68 15 0 0 0 0 0 66',
  '41.0': '12 24 16 0 0 0 0 0 0 38', '48.0': '50 0 64 0 100', '49.0': '25 1 64 0 100', '50.0': '25 2 64 0 100', '51.0': '35 3 64 0 100', '52.0': '45 4 64 0 100',
  '53.0': '45 5 64 0 100', '54.0': '100', '55.0': '20 100 1 86 69',
};
/** The pre-amplifier that each voice brings: [its type, its start values]. */
export const PRE = [
  [0x1502, '64 67 64 64 100 0 0 0 0 0 0 0 0 0 58 1'],
  [0x1500, '48 64 98 64 100 0 0 0 0 0 0 0 0 0 58 1'],
  [0x1503, '67 49 61 68 100 0 0 0 0 0 0 0 0 0 60 1'],
  [0x1501, '48 67 76 60 100 0 0 0 0 0 0 0 0 0 60 1'],
  [0x1400, '25 25 25 1 100 0 0 0 0 0 0 0 0 0 64 1'],
  [0x1401, '25 25 25 1 100 0 0 0 0 0 0 0 0 0 64 1'],
  [0x1000, '25 25 10 6 100 0 0 0 0 0 0 0 0 0 64 1'],
  [0x1001, '25 25 10 10 100 0 0 0 0 0 0 0 0 0 64 1'],
  [0x1002, '25 25 6 15 100 0 0 0 0 0 0 0 0 0 64 1'],
  [0x1100, '25 25 20 20 100 0 0 0 0 0 0 0 0 0 64 1'],
  [0x1200, '7 43 36 0 100 0 0 0 0 0 0 0 0 0 56 1'],
  [0x1300, '25 25 25 25 100 0 0 0 0 0 0 0 0 0 64 1'],
  [0x1301, '25 0 25 25 100 0 0 0 0 0 0 0 0 0 64 1'],
  [0x1600, '64 64 64 64 100 0 0 0 0 0 0 0 0 0 64 1'],
  [0x1600, '64 64 64 64 100 0 0 0 0 0 0 0 0 0 64 1'],
  [0x1600, '64 64 64 64 100 0 0 0 0 0 0 0 0 0 64 1'],
  [0x1600, '64 64 64 64 100 0 0 0 0 0 0 0 0 0 64 1'],
];
/** The presets: [name, voice of part 1, voice of part 2 (null: the part is off)]. */
export const PRESETS = [
  [['CF Grand', 0, null], ['S6 Grand', 3, null], ['CF Rock', 1, null], ['S6 Lounge', 2, null], ['Lush Piano', 0, null], ['CF Chorus', 0, null], ['CF Comp', 0, null], ['TheOldPno', 0, 2],
    ['CP80Studio', 4, null], ['CP80 Live', 5, null], ['CP80Chorus', 4, null], ['CP Blend', 0, 5], ['DX EP 1', 13, null], ['DX EP 2', 14, null], ['DX EP 3', 15, null], ['DX EP 4', 16, null]],
  [['Case 71', 6, null], ['Case 73', 7, null], ['Case 75', 8, null], ['Case 78', 9, null], ['71 Tremolo', 6, null], ['Simple 73', 7, null], ['Phase 75', 8, null], ['Chorus 78', 9, null],
    ['Dyno Live', 10, null], ['DynoChorus', 10, null], ['West Coast', 9, 10], ['Dist Drive', 7, 8], ['Groove 69', 11, null], ['Loud 6x9s', 12, null], ['Fat Wurli', 11, null], ['77 Tremolo', 12, null]],
  [['APmeetsDX', 0, 13], ['ChimeStack', 2, 15], ['CPDXHybrid', 5, 16], ['Ultra Warm', 0, 15], ['MyCF&Dyno', 0, 10], ['CP Backed', 4, 10], ['CF75 AsOne', 8, 0], ['Film Blend', 2, 9],
    ['Bell Tines', 10, 13], ['High Tines', 8, 13], ['FunkyWurli', 12, 15], ['8va Latin', 0, 2], ['75Phase/S6', 8, 2], ['WahLead/75', 8, 8], ['Jazz Split', 6, 0], ['What a CP!', 0, 8]],
];
