// Buchla Music Easel with a 208MIDI card (every Easel Command has one): what the card takes, each setting on its own fixed channel.
// From Buchla's 208MIDI implementation, version 31.0. Nothing comes back, and no program was read. docs/devices/buchla-music-easel.md
import { openTable } from './cc-unknown.js';

const on = (n) => () => n - 1, row = (key, group, label, cc, ch, more) => ({ key, section: 'all', group, label, cc, ch: on(ch), ...more });
export const ROWS = [
  row('timbre', 'Complex oscillator', 'Timbre', 1, 2, { def: 0 }), row('mod', 'Complex oscillator', 'Modulation amount', 2, 2, { def: 0 }), row('port.c', 'Complex oscillator', 'Portamento', 5, 2, { def: 0, help: 'For notes on channel 2' }),
  row('port.m', 'Modulation oscillator', 'Portamento', 5, 3, { def: 0, help: 'For notes on channel 3' }),
  row('port.k', 'Keyboard', 'Portamento', 5, 1, { def: 0, help: 'For notes on channel 1' }),
  row('bend', 'Keyboard', 'Pitch bend range', 9, 1, { def: null, stepped: true, options: Array.from({ length: 12 }, (_, i) => [10 * (i + 1), `${i + 1} semitone${i ? 's' : ''}`]), help: 'For all channels. The Easel keeps it' }),
  row('press', 'Pressure', 'Pressure', 14, 1, { def: 0, help: 'The voltage at the purple pressure jacks' }), row('slew', 'Pressure', 'Slew', 3, 1, { def: null, help: 'Smooths the pressure voltage' }),
];
/** The lowest octave of channel 5 starts one part of the Easel per group of three keys. */
export const TRIGGERS = [['Sequencer', 0], ['Random voltage', 3], ['Envelope generator', 6], ['Pulser', 9]];
const table = openTable(ROWS, { programs: false }), HOLD = 60;
const trigger = ([name, note]) => ({ label: `Trigger: ${name.toLowerCase()}`, title: `Starts the ${name.toLowerCase()} once`, run: (api) => { api.send([0x94, note, 100]); setTimeout(() => api.send([0x84, note, 0]), HOLD); } });
export const RESET = [1, 2, 3, 6, 7, 8, 9].map((c) => [0xb0 | (c - 1), 121, 0]);
const reset = { label: 'Reset controls', title: 'Pressure and oscillator control back to 0 volts', run: (api) => { for (const m of RESET) api.send(m); const d = Uint8Array.from(api.data); for (const k of ['timbre', 'mod', 'press']) table.set(d, k, 0); api.setData(d); } };

export default {
  coverage: 'What the 208MIDI card of a Music Easel takes: timbre, modulation amount, portamento, pitch bend range, pressure and the triggers. The rest of the sound is on the panel. Built from Buchla\'s MIDI implementation, not checked on a unit.',
  fromDocs: true, deviceId: false, identity: false, recognise: () => false, isOwn: () => false, requests: [],
  unitSetup: [{ name: 'MIDI card', value: '208MIDI installed', where: '208 or 208C', need: 'everything.', required: true, more: 'Every Easel Command has the card. The channels are fixed: 1 keyboard, 2 complex oscillator, 3 modulation oscillator, 5 triggers.' }],
  simulate: () => table.simulate(),
  objects: [table.page({ key: 'controls', page: 'Controls', icon: '◆', label: 'Controls', unit: 'Easel', follows: false, mainlib: false, plainAction: false, generator: false, layout: table.live.groups.map((group) => ({ group })), actions: [...TRIGGERS.map(trigger), reset] })],
  midiNotes: ['Notes: channel 1 plays the keyboard voltage, 2 the complex oscillator, 3 the modulation oscillator. The oscillators start at note 24.', 'For the printed pitches, set the frequency and pitch faders of the Easel to their lowest position and tune by ear.'],
  _test: { table },
};
