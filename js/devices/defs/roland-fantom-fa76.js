// The Roland Fantom FA-76 (2001), the first Fantom, from Roland's MIDI Implementation alone: no update of it is known.
// Its patches, rhythm sets and effects are the XV-5050's, byte for byte (model ID 00 10 too); its setup, system and performances lie
// where the Fantom-S has them, and only it has multitimbres. docs/devices/roland-fantom.md

import { BLOCKS, GM2_PATCHES, GM2_RHYTHM } from './roland-xv-fw.js';
import { SRJV80_BOARDS } from './roland-srjv80.js';
import { addUnit, SRJV_TITLES, boardLabel } from './roland-xv-map.js';
import { by } from './roland-fantom.js';
import { xv16, A, range, ownRows, unused, outputsOf, sources, fixed, list, userBank, srxBanks } from './roland-xv16.js';
import { ROWS, NAMES } from './roland-fantom-fa76-data.js';

const ID = 'roland-fantom';
const own = ownRows(ROWS);
// What the document marks as not used by the unit: outputs C, D and 5 to 8, parts 17 to 32, multi-partial patches, one shot mode, samples
const outputs = outputsOf({ part: (v) => v < 3 || (v > 4 && v < 9) || v === 13, fx: (v) => v < 2 });
const CONTROL = [[/^Beam/, 'D Beam'], [/^Knob/, 'Knobs'], [/^Switch \d/, 'Switches'], [/^Arpeggio/, 'Arpeggio'], [/^Pattern/, 'Rhythm pattern'], [/./, 'Tempo']];
const partRows = [...unused(outputs(BLOCKS.part, 30), 2, 3), ...own.partMore];
addUnit(ID, {
  rows: {
    ...own, eq: BLOCKS.eq.slice(0, 17),
    patch: outputs(unused(BLOCKS.patch, 13, 32), 38), tone: outputs(BLOCKS.tone, 16),
    rhythm: outputs(unused(BLOCKS.rhythm, 15), 16), key: outputs(BLOCKS.key, 27),
    pMfx: outputs(BLOCKS.pMfx, 4), pChorus: outputs(BLOCKS.pChorus, 2), pReverb: outputs(BLOCKS.pReverb, 2),
    perform: sources(unused(BLOCKS.perform, 14, 15, ...range(16, (i) => 32 + i), 49, 50), 12, 48, 51, 52), part: partRows,
  },
  cards: {
    setup: by([[/Bank|Program|^Sound/, 'Sounds'], [/^(MFX|Chorus|Reverb)/, 'Effects'], [/./, 'Keyboard']], own.setup),
    sysCommon: by([[/Scale Tune for/, 'Scale tune'], [/^System Control/, 'System controllers'], [/Channel|^Receive/, 'MIDI'], [/./, 'General']], own.sysCommon),
    eq: by([[/^EQ(\d)/, (n) => `EQ ${n}`], [/./, 'EQ']], BLOCKS.eq),
    sysCtl: by([[/^Transmit|Channel/, 'MIDI'], [/^Beam/, 'D Beam'], [/Pedal/, 'Pedals'], [/./, 'Keyboard']], own.sysCtl),
    patchCtl: by(CONTROL, own.patchCtl), rhythmCtl: by(CONTROL, own.rhythmCtl), perfCtl: by(CONTROL, own.perfCtl),
    perform: (i) => (i >= 48 ? 'Effect sources' : undefined),
    part: (i) => (i < 32 ? undefined : i < 33 ? 'Tone' : i < 36 ? 'Vibrato' : 'Scale tune'),
  },
});

// ------------------------------------------------------------------ banks (document pages 66 and 99)
const JV = Object.keys(SRJV_TITLES).map(Number).filter((id) => id < 65);
const jv = (msb, names) => JV.flatMap((id) => {
  const known = names(id);
  return range(known && known.length > 128 ? 2 : 1, (h) => ({ label: `${boardLabel(id)}${h ? ' 129-256' : ''}`, msb, lsb: (id - 1) * 2 + h, from: h * 128, count: known ? Math.min(128, known.length - h * 128) : 128, board: true, ...(known ? { known: known.slice(h * 128, h * 128 + 128) } : {}) }));
});
const BANKS = {
  patch: [userBank(87, 128), ...Object.entries(NAMES.patch).map(([k, s], i) => fixed(`PRESET ${k}`, 87, 71 + i, list(s))),
    ...range(Math.max(...GM2_PATCHES.map((r) => r.length)), (v) => fixed(v ? `GM2 variation ${v}` : 'GM2', 121, v, range(128, (pc) => GM2_PATCHES[pc][v] ?? ''))),
    ...jv(89, (id) => SRJV80_BOARDS[id]?.patches), ...srxBanks(93)],
  rhythm: [userBank(86, 16), fixed('PRESET', 86, 71, list(NAMES.rhythm)), fixed('GM2', 120, 0, range(57, (pc) => GM2_RHYTHM[pc] ?? '')), ...jv(88, () => null), ...srxBanks(92)],
  performance: [userBank(85, 64), fixed('PRESET', 85, 64, list(NAMES.performance))],
  multitimbre: [userBank(85, 16), fixed('PRESET', 85, 64, list(NAMES.multitimbre))],
};

const { def, _test } = xv16({
  id: ID, name: 'Fantom FA-76', short: 'FA-76', multi: true, controls: true,
  // the same family and model numbers as the XV-5050; the revision tells them apart
  identity: [0x10, 0x01, 0x02, 0x02, 0x03, 0x03, 0x00, 0x00],
  user: {
    patch: [A('30 00 00 00'), A('00 01 00 00'), 128], performance: [A('20 00 00 00'), A('00 01 00 00'), 64],
    multitimbre: [A('50 00 00 00'), A('00 01 00 00'), 16], rhythm: [A('40 00 00 00'), A('00 10 00 00'), 16],
  },
  mode: { performance: 0, patch: 1, multitimbre: 2 },
  banks: BANKS, preset: { patch: 71, rhythm: 71 }, names: NAMES, caps: { jv80: true, samples: false },
  translator: { rhythmBanks: [86, 88, 92, 120] }, family: 'roland-fantom-fa76',
  refused: ' Is Exclusive Protect ON in its MIDI settings? Turn it OFF and store again.',
  unitSetup: [
    { name: 'Rx Exclusive', value: 'ON', where: 'SYSTEM: MIDI', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: '17', where: 'SYSTEM: MIDI', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Exclusive Protect', value: 'OFF', where: 'SYSTEM: MIDI', need: 'storing in the user memories.' },
    { name: 'Tx Edit Data', value: 'ON', where: 'SYSTEM: MIDI', need: 'following what you change on the unit.' },
  ],
  coverage: `Edits patches, rhythm sets, performances, multitimbres and the system settings. The sequencer, songs and the GS part settings are not here. Made from Roland's MIDI document alone: not checked in an emulator, not on hardware.`,
});

export default def;
export { _test };
