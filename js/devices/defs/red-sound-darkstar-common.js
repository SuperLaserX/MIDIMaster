// Red Sound Darkstar and Darkstar XP2: one part of the playing program by the controllers that the panel sends and takes. The layout of
// their SysEx dumps is not published, so they cannot be read. See docs/devices/red-sound-darkstar.md.

import { openTable, fx } from './cc-unknown.js';
import { analogTranslator } from './cc-analog-translate.js';
import { CENTER } from './cc-live.js';

const SHAPES = 'The panel gives the order: ramp, triangle, square, sine, pulse, sample and hold, random. The manual gives no numbers for them';
const CLOCK = 'The order on the display: off, 1/8, 1/6, 1/4, 1/3, 1/2, 2/3, 3/4, 1, 2, 3 beats, 1, 1.5, 2, 3, 4 bars. The manual gives no numbers for them';
const osc = (n, d) => { const g = `Oscillator ${n}`, k = `o${n}`; return [
  fx(`${k}.wave`, 'osc', g, 'Waveform', 77 + n, { def: 0, help: 'From sawtooth at 0 to square at 127' }), fx(`${k}.pw`, 'osc', g, 'Pulse width', 73 + n, { def: 127, help: 'Equal halves at 127' }),
  fx(`${k}.pwm`, 'osc', g, 'Pulse width modulation', 75 + n, CENTER), fx(`${k}.pitch`, 'osc', g, 'Pitch modulation', 71 + n, CENTER),
  fx(`${k}.detune`, 'osc', g, 'Detune', 69 + n, { ...CENTER, def: d, help: '2 semitones down and up at the ends. The middle is no detune' })]; };
const env = (n, at, group) => [['a', 'Attack', 0], ['d', 'Decay', 70], ['s', 'Sustain', 100], ['r', 'Release', 25]].map(([k, t, def], i) => fx(`e${n}.${k}`, 'env', group, t, at + i, { def }));
const lfo = (n, at) => { const g = `LFO ${n}`, k = `l${n}`; return [fx(`${k}.rate`, 'mod', g, 'Speed', at, { def: 60 }), fx(`${k}.delay`, 'mod', g, 'Delay', at + 1, { def: 0 }), fx(`${k}.shape`, 'mod', g, 'Shape', at + 2, { def: null, generator: false, help: SHAPES }), fx(`${k}.clock`, 'mod', g, 'MIDI clock', at + 3, { def: 0, generator: false, help: CLOCK })]; };

export const ROWS = [
  ...osc(1, 64), ...osc(2, 68), fx('mix.osc', 'osc', 'Mixer', 'Oscillator 1 to 2', 30, { def: 64, help: '0 is oscillator 1 alone, 127 is oscillator 2 alone' }), fx('mix.ring', 'osc', 'Mixer', 'Ring modulation', 31, { def: 0 }),
  fx('f.freq', 'filter', 'Filter', 'Frequency', 35, { def: 100 }), fx('f.reso', 'filter', 'Filter', 'Resonance', 38, { def: 0 }), fx('f.env', 'filter', 'Filter', 'Envelope modulation', 37, CENTER), fx('f.lfo', 'filter', 'Filter', 'LFO modulation', 36, CENTER), fx('f.resomod', 'filter', 'Filter', 'Resonance modulation', 39, CENTER),
  ...env(1, 43, 'Envelope 1 (volume)'), ...env(2, 47, 'Envelope 2'), ...lfo(1, 51), ...lfo(2, 55),
  fx('out.level', 'out', 'Part', 'Volume', 7, { def: 100, generator: false }), fx('out.pan', 'out', 'Part', 'Panning', 10, CENTER), fx('out.trem', 'out', 'Part', 'Tremolo', 29, CENTER), fx('wheel', 'out', 'Part', 'Modulation wheel', 1, { def: 0, generator: false, help: 'The unit takes it but does not send it' }),
];
const WAVE = [[0, 'saw'], [64, 'square', 127]], MAP = {
  osc: [1, 2].map((n) => ({ wave: { key: `o${n}.wave`, list: WAVE }, pw: `o${n}.pw`, pwm: `o${n}.pwm` })), balance: 'mix.osc', ring: 'mix.ring', signed: true, slope: 12, mode: 'poly',
  filter: { cutoff: 'f.freq', resonance: 'f.reso', amount: 'f.env', lfo: 'f.lfo', env: ['e2.a', 'e2.d', 'e2.s', 'e2.r'] }, amp: { level: 'out.level', env: ['e1.a', 'e1.d', 'e1.s', 'e1.r'] }, lfo: [{ rate: 'l1.rate' }, { rate: 'l2.rate' }],
};
const SECTIONS = Object.entries({ osc: 'Oscillators', filter: 'Filter', env: 'Envelopes', mod: 'LFOs', out: 'Output' }).map(([key, label]) => ({ key, label }));

export function darkstar({ id, label, utility, source, channelMenu }) {
  const table = openTable(ROWS);
  return {
    coverage: `Every controller of one part, live in both directions. ${source} The list gives names, the ranges come from the text about each knob. The unit cannot be read: a setting is unknown ("?") until it is set or moved. The settings of its menus have no controller. Not checked with the unit's own program or on hardware.`,
    fromDocs: true, deviceId: false, identity: false,
    unitSetup: [
      { name: 'MIDI channel of the part', value: 'the channel on this page', where: 'MENU button MIDI, function 1', need: 'everything.', required: true, more: 'Each of the five parts has its own channel: choose another channel here to edit another part.' },
      ...(channelMenu ? [{ name: 'Master MIDI channel', value: '1 to 16, not OFF', where: channelMenu, need: 'Select a program.' }] : []),
      { name: 'Protect', value: 'ON to send a dump, OFF to take one back', where: utility.protect, need: 'dumps of programs.' },
    ],
    recognise: () => false, isOwn: () => false, requests: [], panelDump: { text: utility.dump, quiet: 4000, expect: 1 },
    simulate: () => table.simulate(),
    objects: [table.page({ key: 'part', page: 'Part', icon: '◆', label: 'Part', unit: label, sections: SECTIONS,
      note: 'The page edits the part that listens on this channel. Store the program on the unit, or save the part in the Head Library.',
      choose: { count: 64, channel: true, text: 'The unit takes this on its master channel.' }, ...analogTranslator({ id, label, table, map: MAP }) })],
    midiNotes: ['The knobs of the unit send the same controllers that it takes, on the channel of the part.', 'Program Change 0-63 on the master channel selects programs 1-64.'],
    _test: { table },
  };
}
