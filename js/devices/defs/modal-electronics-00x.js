// Modal Electronics 001 (two voices, digital oscillators) and 008 (eight voices, analogue): the controllers of the charts in their manuals.
// Both send and take the same ones. Nothing can be read: patches travel over the network page of the unit. fromDocs. See docs/devices/modal-electronics-00x.md.

import { openTable, fx, sw } from './cc-unknown.js';
import { names } from './cc-live.js';
import { analogTranslator } from './cc-analog-translate.js';

const S = { osc: 'Oscillators', filter: 'Filter', env: 'Envelopes', lfo: 'LFOs', mod: 'Modulation', play: 'Keyboard and arpeggiator' };
/** Counted from n, as the chart's "OFFSET". */
const from = (n, more) => ({ def: n, format: (v) => (v > n ? `+${v - n}` : String(v - n)), parse: (t) => { const m = /^\s*([+-]?\d+)\s*$/.exec(t); return m ? Number(m[1]) + n : null; }, ...more });
const note = (more) => from(24, { max: 48, unit: ' semitones', ...more }), side = (more) => from(63, more);
const pick = (...t) => ({ options: names(...t) }), LFO = pick('Sine', 'Sawtooth', 'Square', 'Sample & hold');
const env = (k, title, at) => [['a', 'Attack', 0], ['d', 'Decay', 64], ['s', 'Sustain', 100], ['r', 'Release', 20]].map(([x, t, def], i) => fx(`${k}.${x}`, 'env', title, t, at + i, { def, control: 'fader' }));
const FEG = 'Filter envelope', AEG = 'Amplifier envelope';
const play = (modes) => [
  fx('k.mode', 'play', 'Keyboard', 'Key mode', 100, pick(...modes)), fx('k.size', 'play', 'Keyboard', 'Size', 101, { max: 12, def: null, help: 'Voices for one note, in Unison and Stack' }), fx('k.spread', 'play', 'Keyboard', 'Spread', 113, { max: 63, def: 0, help: 'Detune between those voices' }), fx('k.glide', 'play', 'Keyboard', 'Glide', 5, { def: 0 }),
  fx('k.octave', 'play', 'Keyboard', 'Octave', 114, { ...from(2), max: 4 }), fx('k.transpose', 'play', 'Keyboard', 'Transpose', 106, from(48, { min: 24, max: 84, unit: ' semitones', generator: false })),
  fx('a.mode', 'play', 'Arpeggiator', 'Mode', 95, { max: 11, def: null, control: 'number', help: 'The unit shows its name: fwd1, bck1, pen1, fwd2 and so on' }), fx('a.length', 'play', 'Arpeggiator', 'Note length', 96, { max: 96, def: null, control: 'number' }), sw1('a.anim', 'play', 'Animator', 'Animator', 102, { generator: false }),
];
/** A switch of 0 and 1. */
function sw1(key, section, group, label, cc, more) { return fx(key, section, group, label, cc, { options: [[0, 'Off'], [1, 'On']], control: 'switch', def: 0, ...more }); }
const mixer = (a) => [fx('m.1', 'osc', 'Mixer', `${a} 1`, 14, { def: 127 }), fx('m.s1', 'osc', 'Mixer', 'Sub 1', 15, { def: 0 }), fx('m.2', 'osc', 'Mixer', `${a} 2`, 16, { def: 0 }), fx('m.s2', 'osc', 'Mixer', 'Sub 2', 17, { def: 0 }), fx('m.ext', 'osc', 'Mixer', 'External input', 18, { def: 0, generator: false })];

const WAVE = { max: 63, def: null, help: 'Wave 0 to 55. With pulse width on: the width, 63 is a square wave' };
/** The switches of a modulation source: depth, then its targets; k: the short key. */
const matrix = (k, title, depth, targets) => [...(depth ? [fx(`${k}.depth`, 'mod', title, 'Depth', depth, side())] : []), ...targets.map(([t, cc]) => sw(`${k}.${t}`, 'mod', title, { o1: 'Oscillator 1', o2: 'Oscillator 2', w1: 'Wave 1', w2: 'Wave 2', slope: 'Slope', cut: 'Cutoff', reso: 'Resonance', drive: 'Drive', vca: 'VCA' }[t], cc, { def: 0 }))];
const seq = (at, ...t) => t.map((x, i) => [x, at + i]);
const JOY = from(63, { min: 3, max: 123, def: null });
export const ROWS_001 = [
  fx('o1.wave', 'osc', 'Oscillator 1', 'Wave / pulse width', 2, WAVE), sw('o1.pw', 'osc', 'Oscillator 1', 'Pulse width on', 3, { def: 0 }), fx('o1.note', 'osc', 'Oscillator 1', 'Note', 4, note()),
  fx('o2.wave', 'osc', 'Oscillator 2', 'Wave / pulse width', 103, WAVE), sw('o2.pw', 'osc', 'Oscillator 2', 'Pulse width on', 9, { def: 0 }), fx('o2.note', 'osc', 'Oscillator 2', 'Note', 30, note()), fx('o2.detune', 'osc', 'Oscillator 2', 'Detune', 8, { def: 0, help: '127 is about a semitone' }),
  sw('o.sync', 'osc', 'Both oscillators', 'Sync', 10, { def: 0 }), sw('o.subwav', 'osc', 'Both oscillators', 'SubWav', 11, { def: 0, help: 'The sub oscillators take the wave of their oscillator' }), sw('o.derez', 'osc', 'Both oscillators', 'DeRez', 12, { def: 0, help: 'More high harmonics' }), ...mixer('Oscillator'),
  fx('f.cutoff', 'filter', 'Filter', 'Cutoff', 74, { def: 127 }), fx('f.reso', 'filter', 'Filter', 'Resonance', 19, { def: 0 }), fx('f.slope', 'filter', 'Filter', 'Slope', 94, { def: 0, help: '0 four pole low pass, 63 band pass, 127 one pole low pass' }), fx('f.drive', 'filter', 'Filter', 'Drive', 13, { def: 0 }),
  fx('f.eg', 'filter', 'Filter', 'Envelope', 21, side()), fx('f.lfo2', 'filter', 'Filter', 'LFO 2', 112, side()), fx('f.velo', 'filter', 'Filter', 'Velocity', 20, side()), fx('f.note', 'filter', 'Filter', 'Note', 31, side({ help: 'Key tracking' })),
  ...env('fe', FEG, 22), fx('fe.shape', 'env', FEG, 'Shape', 109, pick('Linear', 'Exponential')), fx('ae.amount', 'env', AEG, 'Amount', 7, { def: 127 }), ...env('ae', AEG, 26), fx('ae.shape', 'env', AEG, 'Shape', 108, pick('Linear', 'Exponential')),
  fx('l1.wave', 'lfo', 'LFO 1', 'Wave', 104, LFO), fx('l1.rate', 'lfo', 'LFO 1', 'Rate', 36, { def: 64 }), fx('l2.wave', 'lfo', 'LFO 2', 'Wave', 50, LFO), fx('l2.rate', 'lfo', 'LFO 2', 'Rate', 47, { def: 64 }), fx('l2.delay', 'lfo', 'LFO 2', 'Delay', 107, { def: 0 }), fx('l2.note', 'lfo', 'LFO 2', 'Note', 49, side({ min: 13, max: 113, help: 'Higher notes make the LFO faster' })), sw('l2.single', 'lfo', 'LFO 2', 'Single', 59, { def: 0 }),
  ...matrix('m1', 'From LFO 1', 37, seq(39, 'o1', 'o2', 'w1', 'w2', 'slope', 'cut', 'drive', 'vca')), ...matrix('m2', 'From LFO 2', 48, seq(51, 'o1', 'o2', 'w1', 'w2', 'slope', 'reso', 'drive', 'vca')),
  ...matrix('mv', 'From velocity', 33, [...seq(60, 'o1', 'o2', 'w1', 'w2'), ['slope', 105], ...seq(65, 'reso', 'drive', 'vca')]), ...matrix('mn', 'From the note', 34, [...seq(68, 'o1', 'o2', 'w1'), ...seq(72, 'w2', 'slope'), ...seq(75, 'reso', 'drive', 'vca')]),
  ...matrix('mw', 'From the modulation wheel', 35, seq(78, 'o1', 'o2', 'w1', 'w2', 'slope', 'cut', 'drive', 'vca')), ...matrix('ma', 'From aftertouch', null, seq(86, 'o1', 'o2', 'w1', 'w2', 'slope', 'cut', 'drive', 'vca')),
  ...[['x', 'X+ (right)', 71], ['nx', 'X- (left)', 111], ['y', 'Y+ (up)', 110], ['ny', 'Y- (down)', 117]].map(([k, t, cc]) => fx(`j.${k}`, 'mod', 'Joystick depths', t, cc, JOY)),
  ...play(['Poly', 'Mono', 'Unison', 'Stack']),
];
export const ROWS_008 = [
  sw('o1.square', 'osc', 'Oscillator 1', 'Square', 3, { def: 0, help: 'The chart names 3 and 9 both "VCO1 - Square"' }), sw('o1.square2', 'osc', 'Oscillator 1', 'Square (controller 9)', 9, { def: null, generator: false, help: 'Printed as "VCO1 - Square"; it may be the one of oscillator 2' }), fx('o1.pw', 'osc', 'Oscillator 1', 'Pulse width', 2, { def: 64 }), fx('o1.note', 'osc', 'Oscillator 1', 'Note', 4, note()), fx('o1.fine', 'osc', 'Oscillator 1', 'Fine', 31, side()),
  fx('o2.pw', 'osc', 'Oscillator 2', 'Pulse width', 103, { def: 64 }), fx('o2.note', 'osc', 'Oscillator 2', 'Note', 30, note()), fx('o2.fine', 'osc', 'Oscillator 2', 'Fine', 8, side()), sw('o.sync', 'osc', 'Oscillator 2', 'Sync', 10, { def: 0 }), ...mixer('Oscillator'),
  fx('f.cutoff', 'filter', 'Filter', 'Cutoff', 74, { def: 127 }), fx('f.reso', 'filter', 'Filter', 'Resonance', 19, { def: 0 }), fx('f.mode', 'filter', 'Filter', 'Mode', 94, { max: 15, def: null, control: 'number', help: '15 modes, 1LP to 3HP+LP. The unit shows the name' }), fx('f.eg', 'filter', 'Filter', 'Envelope', 21, side()),
  ...env('fe', FEG, 22), fx('ae.amount', 'env', AEG, 'Amount', 7, { def: 127 }), sw('ae.drive', 'env', AEG, 'Drive', 13, { def: 0 }), ...env('ae', AEG, 26),
  fx('l1.wave', 'lfo', 'LFO 1', 'Wave', 104, LFO), fx('l1.rate', 'lfo', 'LFO 1', 'Rate', 36, { def: 64 }), fx('l1.depth', 'lfo', 'LFO 1', 'Depth', 37, side()), fx('l2.wave', 'lfo', 'LFO 2', 'Wave', 50, LFO), fx('l2.rate', 'lfo', 'LFO 2', 'Rate', 47, { def: 64 }), fx('l2.depth', 'lfo', 'LFO 2', 'Depth', 48, side()), fx('l2.delay', 'lfo', 'LFO 2', 'Delay', 107, { def: 0 }), sw('l2.single', 'lfo', 'LFO 2', 'Single', 59, { def: 0 }),
  ...play(['Poly', 'Mono', 'Unison', 'Stack']),
];

const LWAVES = [[0, 'sine'], [1, 'saw'], [2, 'square'], [3, 'sample-hold']];
const MAP = { filter: { cutoff: 'f.cutoff', resonance: 'f.reso', amount: 'f.eg', env: ['fe.a', 'fe.d', 'fe.s', 'fe.r'] }, amp: { env: ['ae.a', 'ae.d', 'ae.s', 'ae.r'] }, lfo: [1, 2].map((n) => ({ rate: `l${n}.rate`, wave: { key: `l${n}.wave`, list: LWAVES } })), glide: { time: 'k.glide' }, signed: true, mode: 'poly' };
const osc = (n, more) => ({ level: `m.${n}`, ...(n === 2 ? { sync: 'o.sync' } : {}), ...more });
const UNITS = {
  'modal-electronics-001': { label: '001', rows: ROWS_001, map: { ...MAP, osc: [osc(1), osc(2)] }, misses: 'Its sequencer, animator, joystick targets and CV sockets have no controller.',
    setup: [{ name: 'In Channel', value: 'the channel on this page', where: 'Settings (sixth menu button), MIDI', need: 'everything.', more: 'MPE mode must be off.', required: true }, { name: 'MIDI In: Control', value: 'ON', where: 'Settings (sixth menu button), MIDI', need: 'everything.', required: true }] },
  'modal-electronics-008': { label: '008', rows: ROWS_008, map: { ...MAP, osc: [osc(1, { waves: { square: 'o1.square' }, pw: 'o1.pw' }), osc(2, { pw: 'o2.pw' })] }, misses: 'Its modulation matrix, triangle, sawtooth and noise switches, sequencer and joystick targets have no controller in the chart.',
    setup: [{ name: 'Channel', value: 'the channel on this page', where: 'Settings (sixth menu button), MIDI', need: 'everything.', required: true }, { name: 'MIDI In: Control', value: 'ON', where: 'Settings (sixth menu button), MIDI', need: 'everything.', required: true }] },
};

export function unitDef(id) {
  const u = UNITS[id], table = openTable(u.rows), sections = Object.entries(S).filter(([k]) => u.rows.some((r) => r.section === k)).map(([key, label]) => ({ key, label }));
  return {
    coverage: `Every controller of the ${u.label}'s MIDI chart, live in both directions. ${u.misses} The unit cannot be read: a setting is unknown ("?") until it is set or moved. Built from the maker's manual, not checked on hardware.`,
    fromDocs: true, deviceId: false, identity: false, unitSetup: u.setup, recognise: () => false, isOwn: () => false, requests: [], simulate: () => table.simulate(),
    objects: [table.page({ key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', unit: u.label, note: 'Save the patch on the unit, or here in the Head Library.', sections, choose: { count: 100, first: 0, pad: 2, word: 'patch', text: 'In the bank that is selected on the unit.' }, ...analogTranslator({ id, label: u.label, table, map: u.map }) })],
    midiNotes: ['Program Change selects a patch 00 to 99 of the bank.', `Patches are saved to a file on the web page of the ${u.label} (Cloud), not over MIDI.`],
    _test: { table },
  };
}
