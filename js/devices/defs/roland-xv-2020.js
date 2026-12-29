// The Roland XV-2020 (2002), from the MIDI implementation in its Owner's Manual alone: no program of it is read. Its patches, rhythm sets
// and performance parts are the XV-5050's and the Fantom FA-76's; it has one multi-effect with 40 types. docs/devices/roland-xv-2020.md

import { BLOCKS, GM2_PATCHES, GM2_RHYTHM } from './roland-xv-fw.js';
import { addUnit, fxTypes } from './roland-xv-map.js';
import { by } from './roland-fantom.js';
import { xv16, A, range, ownRows, unused, outputsOf, sources, fixed, list, userBank, srxBanks } from './roland-xv16.js';
import { ROWS, NAMES } from './roland-xv-2020-data.js';

const own = ownRows(ROWS);
// What the manual marks as not used by the unit: outputs B, C, D and 3 to 8, parts 17 to 32, MFX B and C, multi-partial patches, one shot mode
const outputs = outputsOf({ part: (v) => v < 2 || v === 5 || v === 6 || v === 13, fx: (v) => v === 0 });
const upTo = (rows, max) => rows.map((r, i) => (i ? r : [...r.slice(0, 3), max, ...r.slice(4)]));
const fx = { mfx: 41, chorus: 2, reverb: 2 }; // how many types, off included
addUnit('2020', {
  rows: {
    ...own,
    patch: outputs(unused(BLOCKS.patch, 13, 32), 38), tone: outputs(BLOCKS.tone, 16),
    rhythm: outputs(unused(BLOCKS.rhythm, 15), 16), key: outputs(BLOCKS.key, 27),
    pMfx: upTo(outputs(BLOCKS.pMfx, 4), fx.mfx - 1), pChorus: upTo(outputs(BLOCKS.pChorus, 2), fx.chorus - 1), pReverb: upTo(outputs(BLOCKS.pReverb, 2), fx.reverb - 1),
    perform: sources(unused(BLOCKS.perform, 14, 15, ...range(16, (i) => 32 + i), 49, 50), 12, 48, 51, 52),
    part: [...unused(outputs(BLOCKS.part, 30), 2, 3, 31), ...own.partMore],
  },
  types: Object.fromEntries(Object.entries(fx).map(([kind, n]) => [kind, fxTypes('5050', kind).slice(0, n)])),
  cards: {
    setup: by([[/Bank|Program|^Sound/, 'Sounds'], [/^(MFX|Chorus|Reverb)/, 'Effects'], [/./, 'Keyboard']], own.setup),
    sysCommon: by([[/Scale Tune for/, 'Scale tune'], [/^System Control/, 'System controllers'], [/Channel|^Receive/, 'MIDI'], [/Clock|Tempo/, 'Tempo'], [/./, 'General']], own.sysCommon),
    perform: (i) => (i >= 48 ? 'Effect sources' : undefined),
    part: (i) => (i < 32 ? undefined : i < 33 ? 'Tone' : i < 36 ? 'Vibrato' : 'Scale tune'),
  },
});

// ------------------------------------------------------------------ banks (manual page 144)
const presets = (msb, names) => Object.entries(names).map(([k, s], i) => fixed(`PRESET ${k}`, msb, 64 + i, list(s)));
const GM = (pc, v) => (pc === 48 && v === 0 ? 'Strings' : GM2_PATCHES[pc][v] ?? ''); // the one name that differs from the XV-5050's
const BANKS = {
  patch: [userBank(87, 128), ...presets(87, NAMES.patch),
    ...range(Math.max(...GM2_PATCHES.map((r) => r.length)), (v) => fixed(v ? `GM2 variation ${v}` : 'GM2', 121, v, range(128, (pc) => GM(pc, v)))), ...srxBanks(93)],
  rhythm: [userBank(86, 4), ...presets(86, NAMES.rhythm), fixed('GM2', 120, 0, range(57, (pc) => GM2_RHYTHM[pc] ?? '')), ...srxBanks(92)],
  performance: [userBank(85, 64), ...presets(85, NAMES.performance)],
};

const { def, _test } = xv16({
  id: 'roland-xv-2020', name: 'XV-2020', short: 'XV-2020', fromDocs: true,
  identity: [0x10, 0x01, 0x00, 0x03, 0x00, 0x00, 0x00, 0x00],
  user: {
    patch: [A('30 00 00 00'), A('00 01 00 00'), 128], performance: [A('20 00 00 00'), A('00 01 00 00'), 64], rhythm: [A('40 00 00 00'), A('00 10 00 00'), 4],
  },
  mode: { patch: 1, performance: 2 },
  banks: BANKS, preset: { patch: 64, rhythm: 64 }, caps: { jv80: false, samples: false },
  translator: {
    rhythmBanks: [86, 92, 120], noJv80: true, plainChorus: true,
    mfx: { eq: 1, overdrive: 2, distortion: 3, phaser: 4, rotary: 8, tremolo: 12, flanger: 15, delay: 17, reverb: 24 },
  },
  family: 'roland-xv-2020',
  unitSetup: [
    { name: '[CATEGORY/BANK] knob', value: 'any but DEMO', where: 'front panel', need: 'every MIDI message: with DEMO the unit ignores MIDI.', required: true },
    { name: 'USB DESCRIPTOR', value: 'GEN', where: 'hold [VOLUME], press [VALUE]; [CATEGORY/BANK] to USB', need: 'USB without Roland\'s own driver.', when: 'you use USB', more: 'Turn [VALUE] to GEN and press it to write it. It counts after the next power on. VEN is for Roland\'s driver.' },
    { name: 'MIDI-USB Thru', value: 'OFF', where: 'hold [VOLUME], press [VALUE]; [CATEGORY/BANK] to USB', need: 'MIDI IN to reach the sounds.', when: 'you use MIDI IN', more: 'With ON the unit plays only what comes over USB. A change counts after the next power on.' },
  ],
  coverage: 'Edits patches, rhythm sets, performances and the system settings. Built from Roland\'s manual: not checked in an emulator, not on an XV-2020.',
});

export default def;
export { _test };
