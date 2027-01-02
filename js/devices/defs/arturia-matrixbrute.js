// Arturia MatrixBrute: every controller of the maker's manual 2.0 (chapter 7.1), live in both directions. The unit's update is scrambled and
// stays closed; no document describes its presets, so the editor cannot read one. See docs/devices/arturia-matrixbrute.md.

import { openTable, fx } from './cc-unknown.js';
import { CENTER, chan } from './cc-live.js';
import { analogTranslator } from './cc-analog-translate.js';

const ID = 'arturia-matrixbrute', S = { osc: 'Oscillators', filter: 'Filters', env: 'Envelopes', mod: 'LFOs and sequencer', fx: 'Effects and macros' };
const both = (help, more) => ({ ...CENTER, help, ...more }), PITCH = { def: 64 };
const osc = (n, [fine, coarse, wave, sub, ultra, saw, square, tri, pw, metal], on) => { const g = `VCO ${n}`, k = `o${n}`; return [
  fx(`${k}.coarse`, 'osc', g, 'Coarse', coarse, both('2 octaves down to 2 octaves up. The middle is no change', PITCH)),
  fx(`${k}.fine`, 'osc', g, 'Fine', fine, both('1 semitone down to 1 semitone up. The middle is no change', PITCH)),
  fx(`${k}.saw`, 'osc', g, 'Sawtooth', saw, { def: on ? 127 : 0, help: 'Level of this wave' }), fx(`${k}.ultra`, 'osc', g, 'Ultrasaw', ultra, { def: 0, help: 'Adds shifted copies of the sawtooth' }),
  fx(`${k}.square`, 'osc', g, 'Square', square, { def: 0, help: 'Level of this wave' }), fx(`${k}.pw`, 'osc', g, 'Pulse width', pw, { def: 0, help: 'Width of the square wave' }),
  fx(`${k}.tri`, 'osc', g, 'Triangle', tri, { def: 0, help: 'Level of this wave' }), fx(`${k}.metal`, 'osc', g, 'Metalizer', metal, { def: 0, help: 'Folds the triangle wave' }),
  fx(`${k}.sub`, 'osc', g, 'Sub', sub, { def: 0, help: 'Level of the sub oscillator, one octave below' }), fx(`${k}.subwave`, 'osc', g, 'Sub wave', wave, { def: 0, help: 'From a pure sine wave to a clipped one' }),
]; };
const STAGE = [['d1', 'Delay', 0], ['a', 'Attack', 0], ['d', 'Decay', 64], ['s', 'Sustain', 100], ['r', 'Release', 20]];
const env = (n, title, ccs, velo) => [...STAGE.flatMap(([k, t, def], i) => (ccs[i] === null ? [] : [fx(`e${n}.${k}`, 'env', title, t, ccs[i], { def })])), ...(velo ? [fx(`e${n}.velo`, 'env', title, 'Velocity', velo[0], { def: 0, help: velo[1] })] : [])];
const vcf = (k, title, [drive, brute, cut, amt, reso, out]) => [
  fx(`${k}.cutoff`, 'filter', title, 'Cutoff', cut, { def: 100 }), fx(`${k}.reso`, 'filter', title, 'Resonance', reso, { def: 0 }), fx(`${k}.drive`, 'filter', title, 'Drive', drive, { def: 0 }),
  fx(`${k}.brute`, 'filter', title, 'Brute Factor', brute, { def: 0 }), fx(`${k}.env`, 'filter', title, 'Env 1 amount', amt, both('The middle is no envelope', { def: 64 })), fx(`${k}.out`, 'filter', title, 'Output level', out, { def: 100 })];
const mix = (k, t, cc, def = 0) => fx(`m.${k}`, 'osc', 'Mixer', t, cc, { def });
const audio = (k, t, cc, a, b) => fx(`x.${k}`, 'osc', 'Audio Mod', t, cc, both(`Left of the middle: ${a}. Right: ${b}. The middle is no modulation`, { def: 64 }));

export const ROWS = [
  ...osc(1, [65, 66, 67, 9, 68, 10, 12, 13, 69, 70], true), ...osc(2, [71, 72, 73, 14, 74, 15, 16, 17, 75, 76]),
  fx('o3.coarse', 'osc', 'VCO 3 / LFO 3', 'Coarse', 22, both('2 octaves down to 2 octaves up. The middle is no change', PITCH)),
  mix('1', 'VCO 1', 18, 127), mix('2', 'VCO 2', 19), mix('3', 'VCO 3', 20), mix('noise', 'Noise', 21), mix('ext', 'External', 89),
  fx('x.12', 'osc', 'Audio Mod', 'VCO 1 to VCO 2', 77, { def: 0 }), audio('3', 'VCO 3 to VCO 1 / 2', 78, 'VCO 1', 'VCO 2'), audio('3f', 'VCO 3 to VCF 1 / 2', 79, 'VCF 1 (Steiner)', 'VCF 2 (Ladder)'), audio('n', 'Noise to VCO 1 / VCF 1', 80, 'VCO 1', 'VCF 1 (Steiner)'),
  fx('f.master', 'filter', 'Both filters', 'Master Cutoff', 27, { def: null, generator: false, help: 'Moves the cutoff of both filters together' }),
  ...vcf('s', 'Steiner filter (VCF 1)', [81, 82, 23, 24, 83, 7]), ...vcf('l', 'Ladder filter (VCF 2)', [85, 86, 25, 26, 87, 8]),
  ...env(1, 'Envelope 1 (filter)', [null, 102, 103, 28, 104], [94, 'How much the key velocity moves the filter']), ...env(2, 'Envelope 2 (amplifier)', [null, 105, 106, 29, 107], [95, 'How much the key velocity changes the volume']), ...env(3, 'Envelope 3', [108, 109, 110, 30, 111]),
  fx('l1.rate', 'mod', 'LFO 1', 'Rate', 91, { def: 64 }), fx('l1.phase', 'mod', 'LFO 1', 'Phase', 90, both('Where the wave starts. The middle is its beginning', { def: 64 })),
  fx('l2.rate', 'mod', 'LFO 2', 'Rate', 93, { def: 64 }), fx('l2.delay', 'mod', 'LFO 2', 'Delay', 92, { def: 0, help: 'Starts the LFO later and fades it in' }),
  fx('q.rate', 'mod', 'Sequencer', 'Rate', 116, { def: null, generator: false }), fx('q.swing', 'mod', 'Sequencer', 'Swing', 117, { def: null, generator: false }), fx('q.gate', 'mod', 'Sequencer', 'Gate', 118, { def: null, generator: false }),
  fx('p.glide', 'mod', 'Play', 'Glide', 5, { def: 0 }), fx('p.bend', 'mod', 'Play', 'Bend range', 119, { def: null, generator: false, help: 'Up to 1 octave. The middle is a fifth' }), fx('p.wheel', 'mod', 'Play', 'Modulation wheel', 1, { def: 0, generator: false }),
  fx('a.time', 'fx', 'Analog effects', 'Delay time', 112, { def: 64 }), fx('a.regen', 'fx', 'Analog effects', 'Regeneration', 113, { def: 0 }), fx('a.tone', 'fx', 'Analog effects', 'Tone / Rate', 114, { def: 64, help: 'Tone in the delay modes, LFO rate in Chorus and Flanger' }),
  fx('a.width', 'fx', 'Analog effects', 'Width / Depth', 115, { def: 64, help: 'Stereo width in the delays and Reverb, LFO depth in Chorus and Flanger' }), fx('a.mix', 'fx', 'Analog effects', 'Dry / Wet', 31, { def: 0 }),
  ...[[1, 11], [2, 2], [3, 4], [4, 3]].map(([n, cc]) => fx(`k.${n}`, 'fx', 'Macro knobs', `M${n}`, cc, { def: null, generator: false, ...(n > 2 ? { help: `Expression pedal ${n - 2} uses the same controller` } : {}) })),
];
const table = openTable(ROWS), WAVES = { saw: 'saw', pulse: 'square', triangle: 'tri' };
const base = analogTranslator({ id: ID, label: 'MatrixBrute', table, map: {
  osc: [1, 2].map((n) => ({ waves: Object.fromEntries(Object.entries(WAVES).map(([w, k]) => [w, `o${n}.${k}`])), level: `m.${n}`, pw: `o${n}.pw` })), noise: 'm.noise', xmod: 'x.12', signed: true, mode: 'mono',
  filter: { cutoff: 'l.cutoff', resonance: 'l.reso', amount: 'l.env', env: ['e1.a', 'e1.d', 'e1.s', 'e1.r'] }, amp: { env: ['e2.a', 'e2.d', 'e2.s', 'e2.r'] }, lfo: [{ rate: 'l1.rate' }, { rate: 'l2.rate' }], glide: { time: 'p.glide' } } });

/** The waves are mixed by level: for other instruments the loudest one counts. */
function toCommon(d) {
  const e = Uint8Array.from(d);
  for (const n of [1, 2]) { const keys = Object.values(WAVES).map((k) => `o${n}.${k}`), v = keys.map((k) => table.value(d, k) ?? 0), top = Math.max(...v); if (top) keys.forEach((k, i) => table.set(e, k, i === v.indexOf(top) ? 127 : 0)); }
  return { ...base.toCommon(e), extra: base.toCommon(d).extra };
}
/** Which filter an oscillator goes to is not on MIDI, so both filters get the same settings. */
function fromCommon(c, at) {
  const r = base.fromCommon(c, at);
  if (c.extra?.model !== ID) for (const k of ['cutoff', 'reso', 'env']) table.set(r.data, `s.${k}`, table.value(r.data, `l.${k}`));
  return r;
}

const presetName = (n) => String.fromCharCode(65 + (n >> 4)) + String((n & 15) + 1).padStart(2, '0');
const choose = { label: 'Select a preset...', title: 'Selects a stored preset. All settings are "?" then', run: async (api) => {
  const f = await api.form('Select a preset', [{ key: 'n', label: 'Preset', type: 'select', value: '0', options: Array.from({ length: 128 }, (_, n) => ({ value: String(n), label: presetName(n) })) }], 'Select', 'Changes that you have not saved on the unit are lost. Choose I01 to P16 on the unit: the manual gives no message for them.');
  if (!f) return;
  api.send([0xc0 | chan(api.ctx), Math.max(0, Math.min(127, Number(f.n) || 0))]); api.setData(table.init());
} };
const WHERE = 'Hold PRESET + SEQ + MOD, then choose it with the Sequencer < > buttons', need = 'everything.';

export default {
  coverage: 'Every controller of the MatrixBrute, live in both directions. Built from the maker\'s manual, which gives names but few scales, so most values show as 0-127. Not on MIDI, so not here: the modulation matrix, switches such as the filter modes, the sequences and the presets. The unit cannot be read: a setting is unknown ("?") until it is set or moved. Not checked with the unit\'s own program or on hardware.',
  fromDocs: true, deviceId: false, identity: false,
  credits: { text: 'The midi.guide project\'s list helped to settle one controller number. Thanks to its authors.', link: 'The list', href: 'https://github.com/pencilresearch/midi' },
  unitSetup: [
    { name: 'Ch.<-', value: 'the channel on this page', where: WHERE, need, required: true, more: 'This is the Input MIDI Channel. Omni works too.' },
    { name: 'CC.<-', value: 'On', where: WHERE, need, required: true, more: 'The unit then takes controllers.' },
    { name: 'CC.->', value: 'On', where: WHERE, need: 'pages that follow the front panel.' },
    { name: 'Pr.Ch', value: 'On', where: WHERE, need: '"Select a preset".' },
  ],
  recognise: () => false, isOwn: () => false, requests: [],
  simulate: () => table.simulate(),
  objects: [table.page({ key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', unit: 'MatrixBrute', note: 'Save the sound on the unit, or keep it in the Head Library. The modulation matrix and the switches are on the unit only.', sections: Object.entries(S).map(([key, label]) => ({ key, label })), actions: [choose], toCommon, fromCommon })],
  midiNotes: ['The knobs of the unit send the same controllers that it takes.', 'With 14-bit automation on, the unit sends a second, finer part of 30 controllers; the editor uses the first part.', 'The manual gives controller 10 for both the Sawtooth and the Metalizer of VCO 1. The editor uses 70 for the Metalizer, not checked on a unit.', 'This editor sends controllers and Program Change only: no SysEx, nothing that stores.'],
  _test: { table, presetName },
};
