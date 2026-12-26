// The Korg KROME as a model for the korg-m50-*.js builders: its tables, ROM names, sizes and places. docs/devices/korg-krome.md.
import * as D from './korg-krome-data.js';
import * as N from './korg-krome-names.js';
import { INIT } from './korg-krome-init.js';

const LFO = D.PROGRAM.find((r) => r[1] === 'Common LFO' && r[2] === 'Waveform');
export const KROME = {
  id: 'korg-krome', name: 'KROME', product: 0x15, pcg: 0x95, ...D, ...N, INIT, lfoWaves: LFO[7],
  size: { program: 1884, combi: 2628, song: 8552, kit: 25112, pattern: 424, global: 17344 },
  at: { mode: 0x344, channel: 0x43b6 },
  programBanks: 6, combiBanks: 4, kits: 48, patterns: 1028,
  osc2: 0x1b8, layers: 8, kitKey: 196, // oscillator 2 from oscillator 1; samples by velocity; bytes of a drum kit's key
  samples: [N.MULTISAMPLES, N.STEREO_MULTISAMPLES, N.XL_MULTISAMPLES, N.XL_STEREO_MULTISAMPLES], drumSamples: [N.DRUMSAMPLES, N.STEREO_DRUMSAMPLES, N.XL_DRUMSAMPLES, N.XL_STEREO_DRUMSAMPLES], bankWords: ['Mono', 'Stereo', 'XL.M', 'XL.St'],
  double: 172, lastDrumPreset: N.DRUM_TRACKS.length - 1, globalGroup: 232, globalSendOnly: (g) => g === 232, version: 0x30, trackView: true,
};
