// Creamware Minimax ASB: every controller of its table. It has a program for the computer that moves whole presets, but their format is not
// published, so the unit cannot be read here. See docs/devices/creamware-asb-minimax.md.

import { openTable, fx, sw } from './cc-unknown.js';
import { analogTranslator } from './cc-analog-translate.js';
import { CENTER } from './cc-live.js';

const ID = 'creamware-asb-minimax', unknown = { def: null, generator: false }, NOVALUE = 'The manual gives no numbers for them';
const RANGE = `The order on the panel: LO, 32', 16', 8', 4', 2'. ${NOVALUE}`, WAVE = (n) => `The order in the manual: triangle, ${n === 3 ? 'falling sawtooth' : 'sawtooth with triangle'}, sawtooth, square, wide pulse, narrow pulse. ${NOVALUE}`;
const NOTES = `The order in the manual: 1/1, 1/2P, 1/2, 1/4P, 1/4, 1/4T, 1/8P, 1/8, 1/8T, 1/16P ... 1/64T. ${NOVALUE}`;
const delay = (side, time, note, fb, damp, level, bpm) => { const g = `Delay ${side}`, k = `d${side[0]}`; return [fx(`${k}.time`, 'fx', g, 'Time', time, { def: 60 }), fx(`${k}.note`, 'fx', g, 'Note', note, { ...unknown, help: NOTES }), fx(`${k}.fb`, 'fx', g, 'Feedback', fb, { def: 40 }), fx(`${k}.damp`, 'fx', g, 'Damp', damp, { def: 40 }), fx(`${k}.level`, 'fx', g, 'Level', level, { def: 80 }), sw(`${k}.bpm`, 'fx', g, 'BPM', bpm, { def: 0, help: 'The delay follows the tempo and the note' })]; };

export const ROWS = [
  fx('tune', 'osc', 'Controllers', 'Tune', 21, { ...CENTER, generator: false, help: '2.5 semitones down and up at the ends' }), fx('glide.time', 'osc', 'Controllers', 'Glide', 5, { def: 0 }), sw('glide.on', 'osc', 'Controllers', 'Glide on', 65, { def: 0 }),
  fx('mod.mix', 'osc', 'Controllers', 'Modulation mix', 58, { def: 0, help: 'From oscillator 3 to noise' }), sw('mod.osc', 'osc', 'Controllers', 'Oscillator modulation', 22, { def: 0 }),
  fx('o1.range', 'osc', 'Oscillator 1', 'Range', 12, { ...unknown, help: RANGE }), fx('o1.wave', 'osc', 'Oscillator 1', 'Waveform', 13, { ...unknown, help: WAVE(1) }),
  ...[[2, 14], [3, 17]].flatMap(([n, at]) => [fx(`o${n}.range`, 'osc', `Oscillator ${n}`, 'Range', at, { ...unknown, help: RANGE }), fx(`o${n}.freq`, 'osc', `Oscillator ${n}`, 'Frequency', at + 1, { ...CENTER, help: '9 semitones down and up at the ends of the scale' }), fx(`o${n}.wave`, 'osc', `Oscillator ${n}`, 'Waveform', at + 2, { ...unknown, help: WAVE(n) })]),
  sw('o3.keys', 'osc', 'Oscillator 3', 'Keyboard control', 20, { def: 127, help: 'Off: a fixed pitch, for use as an LFO' }),
  ...[1, 2, 3].flatMap((n) => [fx(`m.${n}`, 'mix', 'Mixer', `Oscillator ${n}`, 24 + n, { def: n === 1 ? 110 : 0 }), sw(`m.${n}on`, 'mix', 'Mixer', `Oscillator ${n} on`, 27 + n, { def: n === 1 ? 127 : 0 })]),
  fx('m.noise', 'mix', 'Mixer', 'Noise', 33, { def: 0 }), sw('m.noiseon', 'mix', 'Mixer', 'Noise on', 34, { def: 0 }), fx('m.noisetype', 'mix', 'Mixer', 'Noise type', 35, { ...unknown, help: 'White or pink. The manual does not say which value is which' }),
  fx('m.ext', 'mix', 'Mixer', 'External input', 36, { def: 0, generator: false }), sw('m.exton', 'mix', 'Mixer', 'External input on', 37, { def: 0, generator: false }), sw('m.fb', 'mix', 'Mixer', 'Feedback', 38, { def: 0, help: 'The output goes into the external input: it can get loud' }),
  fx('f.cutoff', 'filter', 'Filter', 'Cutoff', 40, { def: 90 }), fx('f.emphasis', 'filter', 'Filter', 'Emphasis', 41, { def: 0 }), fx('f.contour', 'filter', 'Filter', 'Amount of contour', 42, { def: 30 }), sw('f.mod', 'filter', 'Filter', 'Filter modulation', 47, { def: 0 }),
  sw('f.key1', 'filter', 'Filter', 'Keyboard control 1', 48, { def: 0, help: '1/3 of an octave for each octave' }), sw('f.key2', 'filter', 'Filter', 'Keyboard control 2', 49, { def: 0, help: '2/3 of an octave for each octave. Both on: the filter follows the keys' }), fx('f.vel', 'filter', 'Filter', 'Velocity', 46, { def: 0 }), fx('f.at', 'filter', 'Filter', 'Aftertouch', 50, { def: 0 }),
  ...[['f', 'Filter contour', 43], ['a', 'Loudness contour', 52]].flatMap(([k, g, at]) => [['a', 'Attack', 0], ['d', 'Decay', 60], ['s', 'Sustain', 100]].map(([x, t, def], i) => fx(`${k}e.${x}`, 'filter', g, t, at + i, { def }))),
  fx('a.vel', 'filter', 'Loudness contour', 'Velocity', 55, { def: 0 }), fx('a.at', 'filter', 'Loudness contour', 'Aftertouch', 51, { def: 0 }), sw('env.decay', 'filter', 'Loudness contour', 'Decay on release', 59, { def: 127, help: 'On: a released note fades with the decay time' }),
  fx('vol.7', 'play', 'Volume', 'Controller 7', 7, { def: null, generator: false, help: 'The table has two volumes. The manual does not say which one is stored with a preset' }), fx('vol.11', 'play', 'Volume', 'Controller 11', 11, { def: null, generator: false }),
  fx('wheel', 'play', 'Modulation wheel', 'Position', 1, { def: 0, generator: false }), fx('w.int', 'play', 'Modulation wheel', 'Intensity', 56, { def: 64 }), fx('w.off', 'play', 'Modulation wheel', 'Offset', 57, { def: 0 }),
  fx('bend', 'play', 'Keys', 'Bend range', 24, { ...unknown, help: 'In semitones on the unit' }), fx('p.at', 'play', 'Keys', 'Pitch aftertouch', 23, { def: 0 }), sw('low', 'play', 'Keys', 'Low note priority', 61, { def: 0, help: 'Off: the last note counts' }), sw('retrig', 'play', 'Keys', 'Retrigger', 60, { def: 0 }), sw('single', 'play', 'Keys', 'Single voice', 68, { def: 0 }),
  sw('fx.bypass', 'fx', 'Effects', 'Bypass', 98, { def: 0 }), fx('fx.program', 'fx', 'Effects', 'Program', 99, { ...unknown, help: `The order in the manual: chorus, delay time, delay BPM, chorus with delay time, chorus with delay BPM. ${NOVALUE}` }), fx('fx.bpm', 'fx', 'Effects', 'Tempo', 107, { ...unknown, help: '72 to 192 BPM on the unit. The manual gives no numbers for them' }),
  fx('c.type', 'fx', 'Chorus / flanger', 'Chorus or flanger', 100, { ...unknown, help: 'The manual does not say which value is which' }), fx('c.rate', 'fx', 'Chorus / flanger', 'Rate', 71, { def: 30 }), fx('c.depth', 'fx', 'Chorus / flanger', 'Depth', 73, { def: 40 }), fx('c.phase', 'fx', 'Chorus / flanger', 'Phase', 72, { def: 0 }), fx('c.fb', 'fx', 'Chorus / flanger', 'Feedback', 74, { ...CENTER, help: '-5 to +5 on the unit' }), fx('c.mix', 'fx', 'Chorus / flanger', 'Dry / wet', 70, { def: 0 }),
  fx('d.mix', 'fx', 'Delay', 'Dry / wet', 80, { def: 0 }), fx('d.cross', 'fx', 'Delay', 'Cross', 90, { def: 0 }), ...delay('left', 81, 82, 83, 84, 85, 86), ...delay('right', 91, 92, 93, 94, 95, 96),
];
const MAP = { osc: [1, 2, 3].map((n) => ({ level: `m.${n}`, on: `m.${n}on` })), noise: 'm.noise', slope: 24, mode: 'poly', filter: { cutoff: 'f.cutoff', resonance: 'f.emphasis', amount: 'f.contour', env: ['fe.a', 'fe.d', 'fe.s'] }, amp: { env: ['ae.a', 'ae.d', 'ae.s'] }, glide: { time: 'glide.time', on: 'glide.on' } };
const SECTIONS = Object.entries({ osc: 'Oscillators', mix: 'Mixer', filter: 'Filter', play: 'Play', fx: 'Effects' }).map(([key, label]) => ({ key, label }));
const table = openTable(ROWS);

export default {
  coverage: 'Every sound controller of the Minimax ASB, live in both directions. Built from the controller table of the maker\'s manual. The table gives names but no ranges: lists without printed values show as numbers. The unit cannot be read: a setting is unknown ("?") until it is set or moved. Not checked with the unit\'s own program or on hardware.',
  fromDocs: true, deviceId: false, identity: false,
  unitSetup: [{ name: 'MIDI channel', value: 'the channel on this page', where: 'CHANNEL button, then DOWN / UP', need: 'everything.', required: true, more: 'A line under the number means that the unit takes all channels.' }],
  recognise: () => false, isOwn: () => false, requests: [], simulate: () => table.simulate(),
  objects: [table.page({ key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', unit: 'Minimax', sections: SECTIONS, note: 'Store the sound on the unit with STORE, or save it in the Head Library.', ...analogTranslator({ id: ID, label: 'Minimax', table, map: MAP }) })],
  midiNotes: ['The table also has Channel (controller 112) and Overload (101). The editor does not send them: 112 would move the unit to another channel, and 101 is not explained.'],
  _test: { table },
};
