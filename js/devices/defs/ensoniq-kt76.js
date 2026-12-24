// Ensoniq KT-76 (1994): the SQ-1 family's messages (ensoniq-sq.js) about sounds of its own (ensoniq-kt76-params.js).
// Read from its OS 1.62, run in an emulator (tools/ensoniq/kt76/); see docs/devices/ensoniq-kt76.md. No unit was connected.
// What differs from the family: product code 08; the SysEx ID is a setting of its own, apart from the Base Channel; a sound is
// chosen by bank select (CC 32: 0 internal, 1 ROM) and program change.
import { sqDevice } from './ensoniq-sq.js';
import * as P from './ensoniq-kt76-params.js';
import { STANDARD_INIT, DRUM_INIT } from './ensoniq-kt76-fw.js';

const PRESSURE = 0xba; // what an event of the sequencer records
const CONTROL_CC = { 0xb1: 1, 0xb3: 2, 0xb4: 4, 0xb5: 7, 0xb6: 64, 0xb7: 66, 0xb8: 71, 0xb9: 72 };
export const MODEL = {
  id: 'ensoniq-kt76', name: 'KT-76', product: 8, version: [1, 0x62], checked: '1.62', P, places: 100, sources: 'kt76', effects: 'kt76',
  starts: [STANDARD_INIT, DRUM_INIT], track: 0x90, centre: 0, midiProgram: 0, tail: 22, mark: 0xffffea7a,
  programPause: 250, // ms: it was ready after 10 in the emulator
  demoWave: (n) => { const c = n % 6; return (c << 7) | (n % 4); },
  choose: (ctx, bank, n) => [[0xb0 | (ctx?.channel ?? 0), 32, bank], [0xc0 | (ctx?.channel ?? 0), n]],
  setup: [
    { name: 'SysEx', value: 'ON', where: 'System button, the page with SysEx, ID and Prog Change', need: 'everything: the unit takes no SysEx otherwise.', required: true, more: 'It is OFF when the unit is reset, and cannot be set over MIDI.' },
    { name: 'ID', value: '01', where: 'On the page with SysEx', need: 'everything: the unit answers to its own ID only.', required: true, more: 'For another ID set the SysEx device ID here to one less. It is not the MIDI channel: sounds are selected on the Base Channel.' },
    { name: 'General MIDI', value: 'off', where: 'GM button', need: 'everything: in GM mode the unit ignores the editor.', required: true, more: 'A "GM on" message from a sequencer or MIDI file switches it on too.' },
    { name: 'Prog Change', value: 'ON', where: 'On the page with SysEx', need: 'selecting sounds from the editor.', more: 'ON when the unit is reset.' },
  ],
  midiNotes: [
    'The SysEx device ID is the unit\'s own ID setting less one; the Base Channel is another setting.',
    'A sound: bank select (CC 32: 0 internal, 1 ROM, 2 and 3 cards), then program change 1-100.',
  ],
  sequences: (SQ) => ({
    ...SQ, Q: { ...SQ.Q, PRESSURE, CONTROL_CC }, volume: { max: 127, show: (v) => v, value: (v) => v },
    save: SQ.saveFor(8 << 8),
  }),
};
export default sqDevice(MODEL);
