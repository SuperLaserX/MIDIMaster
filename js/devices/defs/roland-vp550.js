// Roland VP-550 (2006): the controllers of its parts on their fixed channels, live in both directions, from the MIDI Implementation in the owner's manual.
// Its sounds are chosen with buttons and it has no message with settings. No program was read. docs/devices/roland-vp550.md
import { openTable } from './cc-unknown.js';

const PARTS = ['Vocal Designer', 'Ensemble', 'Bass & Percussion'];
const row = (part, key, label, cc, more) => ({ key: `${'ve'[part]}.${key}`, section: 'all', group: PARTS[part], label, cc, ch: () => part, def: 0, ...more }), HOLD = { onoff: true, options: [[0, 'Off'], [127, 'On']], control: 'switch' };
const both = (part) => [
  row(part, 'mod', 'Vibrato', 1), row(part, 'expr', 'Expression', 11, { def: 127, help: 'As the D Beam button EXPRESSION: lower values fade the part out' }),
  row(part, 'filter', 'Filter', 16, { def: null, help: 'As the D Beam button FILTER: changes the tone' }), row(part, 'pitch', 'Pitch down', 17, { help: 'As the D Beam button PITCH' }), row(part, 'hold', 'Hold', 64, HOLD),
];
export const ROWS = [...both(0), ...both(1), row(1, 'breath', 'Voice expression', 2, { def: null, help: 'As the loudness of the voice: volume and tone' }), row(1, 'foot', 'Expression pedal', 4, { def: null, help: 'Volume and tone' })];
const table = openTable(ROWS, { programs: false });
const number = (n, f = (i) => String(i + 1)) => Array.from({ length: n }, (_, i) => ({ value: String(i), label: f(i) }));
const choose = { label: 'Select a sound...', title: 'Selects the sound of a part by its program number', run: async (api) => {
  const f = await api.form('Select a sound', [{ key: 'part', label: 'Part', type: 'select', value: '0', options: number(3, (i) => PARTS[i]) }, { key: 'n', label: 'Program number', type: 'select', value: '0', options: number(128) }], 'Select', 'The manual does not say which number is which sound.');
  if (f) api.send([0xc0 | Math.max(0, Math.min(2, Number(f.part) || 0)), Math.max(0, Math.min(127, Number(f.n) || 0))]);
} };
const REPLY = [0x18, 0x02];

export default {
  coverage: 'The controllers of the VP-550\'s Vocal Designer and Ensemble parts, live in both directions. Its sounds and levels are on the panel. Built from the MIDI Implementation in the owner\'s manual, not checked on a unit.',
  fromDocs: true, sysex: { manufacturer: [0x41], deviceIdDefault: 0x10 }, deviceId: false, identity: { family: REPLY, model: [0, 0] }, recognise: () => false, isOwn: () => false, requests: [],
  simulate: () => { const s = table.simulate(); return { state: s.state, handle: (m) => (m[0] === 0xf0 && m[1] === 0x7e && m[3] === 6 && m[4] === 1 ? [[0xf0, 0x7e, 0x10, 6, 2, 0x41, ...REPLY, 0, 0, 0, 1, 0, 0, 0xf7]] : s.handle(m)) }; },
  objects: [table.page({ key: 'controls', page: 'Controls', icon: '◆', label: 'Controls', unit: 'VP-550', mainlib: false, plainAction: false, generator: false, layout: table.live.groups.map((group) => ({ group })), actions: [choose] })],
  midiNotes: ['The channels are fixed: 1 Vocal Designer, 2 Ensemble, 3 Bass & Percussion.', 'The bend range is fixed at 2 semitones.'],
  _test: { table },
};
