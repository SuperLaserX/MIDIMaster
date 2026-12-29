// MFB Dominion Club: every controller of its chart. Its knobs send and take pairs of controllers (value and FINE). The layout of its preset
// dump is not published, so the unit cannot be read. See docs/devices/mfb-dominion-club.md.

import { openTable, fx } from './cc-unknown.js';
import { analogTranslator } from './cc-analog-translate.js';

const ID = 'mfb-dominion-club', FINE = { format: (v) => (v / 128).toFixed(1), parse: (t) => { const m = /(\d+(?:[.,]\d+)?)/.exec(t); return m ? Math.min(16383, Math.round(Number(m[1].replace(',', '.')) * 128)) : null; } };
const BOTH = { def: 8192, format: (v) => `${v > 8192 ? '+' : ''}${((v - 8192) / 128).toFixed(1).replace(/^-0\.0$/, '0.0')}`, parse: (t) => { const m = /([+-]?\d+(?:[.,]\d+)?)/.exec(t); return m ? Math.max(0, Math.min(16383, 8192 + Math.round(Number(m[1].replace(',', '.')) * 128))) : null; } };
const knob = (key, section, group, label, hi, lo, more) => ({ key, section, group, label, cc2: [hi, lo], ...FINE, ...more });
const NO = 'The manual gives no numbers for them', pick = (text) => ({ def: null, generator: false, help: `${text}. ${NO}` });
const OCT = pick('-1, 0 or +1 octave'), MODSEL = (sub) => pick(`What envelope 1 moves: pitch, sound, ${sub ? 'sub oscillator level, ' : ''}oscillator level`), WAVE = { help: 'Triangle, sawtooth, square, then a narrower and narrower pulse' }, DEST = pick('The order on the display: pitch, wave, sub level, level of the oscillators, cutoff, resonance, filter type'), MODE = pick('The order on the display: free, reset, one shot, sync');
const lfo = (n, [rate, wave, amt, rateF, waveF, amtF, mode, dest]) => { const g = `LFO ${n}`, k = `l${n}`; return [knob(`${k}.rate`, 'mod', g, 'Rate', rate, rateF, { def: 6400 }), knob(`${k}.wave`, 'mod', g, 'Wave', wave, waveF, { def: 0, help: 'Sine, falling sawtooth, triangle, rising sawtooth, square with its width, then sample and hold' }), amtF ? knob(`${k}.amt`, 'mod', g, 'Amount', amt, amtF, { def: 0 }) : fx(`${k}.amt`, 'mod', g, 'Amount', amt, { def: 0 }), fx(`${k}.mode`, 'mod', g, 'Mode', mode, MODE), fx(`${k}.dest`, 'mod', g, 'Goes to', dest, DEST)]; };
const env = (n, at, fine, mode) => { const g = n === 1 ? 'Envelope 1 (filter)' : 'Envelope 2 (volume)'; return [...[['a', 'Attack', 0], ['d', 'Decay', 8000], ['s', 'Sustain', 12800], ['r', 'Release', 2600]].map(([k, t, def], i) => knob(`e${n}.${k}`, 'env', g, t, at + i, fine + i, { def })), fx(`e${n}.mode`, 'env', g, 'Retrigger', mode, pick('Trigger or loop'))]; };

export const ROWS = [
  fx('transpose', 'osc', 'Tuning', 'Transpose', 64, { ...pick('-12 to +12 semitones on the unit') }), fx('tune', 'osc', 'Tuning', 'Tune', 0, pick('-50 to +50 on the unit')), fx('glide', 'osc', 'Tuning', 'Glide', 65, { def: 0 }),
  fx('v1.oct', 'osc', 'VCO 1', 'Octave', 66, OCT), fx('v1.wave', 'osc', 'VCO 1', 'Wave', 67, { def: 40, ...WAVE }), knob('v1.mod', 'osc', 'VCO 1', 'Modulation amount', 2, 34, BOTH), fx('v1.sel', 'osc', 'VCO 1', 'Modulation goes to', 68, MODSEL(true)), fx('v1.sub', 'osc', 'VCO 1', 'Sub or noise', 69, pick('Sub oscillator or noise')),
  fx('v2.oct', 'osc', 'VCO 2', 'Octave', 70, OCT), fx('v2.int', 'osc', 'VCO 2', 'Interval', 71, pick('-12 to +12 semitones on the unit')), fx('v2.det', 'osc', 'VCO 2', 'Detune', 3, pick('-50 to +50 on the unit')), fx('v2.wave', 'osc', 'VCO 2', 'Wave', 72, { def: 40, ...WAVE }), knob('v2.mod', 'osc', 'VCO 2', 'Modulation amount', 4, 36, BOTH), fx('v2.sel', 'osc', 'VCO 2', 'Modulation goes to', 73, MODSEL(true)), fx('v2.xor', 'osc', 'VCO 2', 'Sub or XOR', 74, pick('Off: sub oscillator. On: VCO 1 and 2 as a ring modulator')),
  fx('d.oct', 'osc', 'Digital', 'Octave', 77, OCT), fx('d.int', 'osc', 'Digital', 'Interval', 78, pick('-12 to +12 semitones on the unit')), fx('d.det', 'osc', 'Digital', 'Detune', 5, pick('-50 to +50 on the unit')), fx('d.alg', 'osc', 'Digital', 'Algorithm', 76, pick('0 to 11 on the unit. 11 is noise')), knob('d.wave', 'osc', 'Digital', 'Wave', 8, 40, { def: 0, help: 'The depth of the frequency modulation' }), knob('d.mod', 'osc', 'Digital', 'Modulation amount', 6, 38, BOTH), fx('d.sel', 'osc', 'Digital', 'Modulation goes to', 75, MODSEL(false)), fx('d.bits', 'osc', 'Digital', 'Bit reduction', 79, pick('12 to 100 on the unit. Lower is rougher')),
  fx('m.1', 'filter', 'Mixer', 'VCO 1', 80, { def: 100 }), fx('m.2', 'filter', 'Mixer', 'VCO 2', 81, { def: 0 }), fx('m.d', 'filter', 'Mixer', 'Digital', 82, { def: 0 }), fx('m.s1', 'filter', 'Mixer', 'Sub 1 / noise', 83, { def: 0 }), fx('m.s2', 'filter', 'Mixer', 'Sub 2 / XOR', 84, { def: 0 }),
  knob('f.morph', 'filter', 'Filter', 'Morph', 15, 47, { def: 0, help: 'Between low pass, notch and high pass' }), knob('f.cutoff', 'filter', 'Filter', 'Cutoff', 16, 48, { def: 12000 }), knob('f.reso', 'filter', 'Filter', 'Resonance', 17, 49, { def: 0 }), knob('f.contour', 'filter', 'Filter', 'Contour', 18, 50, BOTH), fx('f.key', 'filter', 'Filter', 'Key follow', 89, { def: 0 }),
  ...env(1, 19, 51, 90), ...env(2, 23, 55, 91), ...lfo(1, [9, 10, 11, 41, 42, null, 85, 86]), ...lfo(2, [12, 13, 14, 44, 45, 46, 87, 88]), fx('wheel', 'mod', 'Modulation wheel', 'Position', 1, { def: 0, generator: false }),
];
const MAP = { osc: [{ level: 'm.1' }, { level: 'm.2' }, { level: 'm.d' }], signed: true, mode: 'mono', filter: { cutoff: 'f.cutoff', resonance: 'f.reso', keyTrack: 'f.key', amount: 'f.contour', env: ['e1.a', 'e1.d', 'e1.s', 'e1.r'] }, amp: { env: ['e2.a', 'e2.d', 'e2.s', 'e2.r'] }, lfo: [{ rate: 'l1.rate' }, { rate: 'l2.rate' }], glide: { time: 'glide' } };
const SECTIONS = Object.entries({ osc: 'Oscillators', filter: 'Mixer and filter', env: 'Envelopes', mod: 'LFOs' }).map(([key, label]) => ({ key, label }));
const table = openTable(ROWS);

export default {
  coverage: 'Every controller of the Dominion Club, live in both directions, and its presets by Program Change. Built from the controller chart of the maker\'s manual. The chart gives names but no ranges: choices without printed values show as numbers. The unit cannot be read: a setting is unknown ("?") until it is set or moved. Not checked with the unit\'s own program or on hardware.',
  fromDocs: true, deviceId: false, identity: false,
  unitSetup: [{ name: 'nCH', value: 'the channel on this page', where: 'SEL 7 MIDI', need: 'everything.', required: true }, { name: 'tCC', value: 'on', where: 'SEL 7 MIDI, then SHIFT', need: 'a page that follows the knobs of the unit.' }],
  recognise: () => false, isOwn: () => false, requests: [], panelDump: { text: 'SEL 8 DUMP: set VALUE to on, then press LOAD. Stop the arpeggiator and the sequencer before', quiet: 4000, expect: 1 },
  simulate: () => table.simulate(),
  objects: [table.page({ key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', unit: 'Dominion Club', sections: SECTIONS, note: 'Store the preset on the unit, or save the sound in the Head Library.', choose: { count: 100, first: 0, pad: 2, prefix: 'P', word: 'preset', text: 'P00 plays what the knobs show.' }, ...analogTranslator({ id: ID, label: 'Dominion Club', table, map: MAP }) })],
  midiNotes: ['The manual uses controller 64 twice: as Sustain and as Transpose. Try a sustain pedal with care.', 'Program Change 0-99 selects presets P00-P99.'],
  _test: { table },
};
