// The Korg M50 as a model for the korg-m50-*.js builders: its tables, ROM names, sizes and places.
import * as D from './korg-m50-data.js';
import * as N from './korg-m50-names.js';
import { INIT } from './korg-m50-init.js';

// Favorite has no text on the display, so the table read from the OS leaves it out; its place and number: the OS and Korg's MIDI document
const FAVORITE = { program: ['Play', 'Category', 'Favorite', 836, 'u8.5.1', 0, 1, 5, 55, 2], combi: ['Common', 'Category', 'Favorite', 825, 'u8.0.1', 0, 1, 5, 1, 2] };
const after = (rows, row) => rows.flatMap((r) => (r[2] === 'Sub-category' ? [r, row] : [r]));
const LFO = D.PROGRAM.find((r) => r[1] === 'Common LFO' && r[2] === 'Waveform');
export const M50 = {
  id: 'korg-m50', name: 'M50', product: 0x05, pcg: 0x85, ...D, ...N, PROGRAM: after(D.PROGRAM, FAVORITE.program), COMBI: after(D.COMBI, FAVORITE.combi), INIT, lfoWaves: LFO[7],
  size: { program: 1788, combi: 2628, song: 8468, kit: 12824, pattern: 424, global: 17344 },
  at: { mode: 0x344, channel: 0x43b6 },
  programBanks: 5, combiBanks: 4, kits: 48, patterns: 1028,
  osc2: 0x188, layers: 4, kitKey: 100, // oscillator 2 from oscillator 1; samples by velocity; bytes of a drum kit's key
  samples: [N.MULTISAMPLES, N.STEREO_MULTISAMPLES], drumSamples: [N.DRUMSAMPLES, N.STEREO_DRUMSAMPLES], bankWords: ['Mono', 'Stereo'],
  double: 154, lastDrumPreset: 671, globalGroup: 231, globalSendOnly: (g) => g === 231, version: 0x20,
};
