// Alesis DM5 (1996 rack drum module: 548 voices, 21 drum sets, 12 trigger inputs), from its OS v1.02.
// alesis-drum-module.js holds the protocol and the drum set format; docs/devices/alesis-dm5.md the details.
import { drumModule } from './alesis-drum-module.js';
import { charRange } from '../generic/namefield.js';
import * as data from './alesis-dm5-data.js';

const def = drumModule({
  id: 'alesis-dm5', name: 'DM5', model: 0x13, version: [1, 2], data,
  voiceNumber: (v) => String(v).padStart(3, '0'), voiceSep: ' ', // the display counts voices from 000
  noteNames: ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'],
  displayLength: 16, sendingText: 'Sending SysEx...', map: {}, chars: charRange(32, 126),
  unassigned: '',
  alsoTriggers: 0x06,
  text: {
    mode: 'Group', modes: ['Multi', 'Single', 'Group1', 'Group2'], outputs: ['Main', 'Aux'], off: 'OFF', on: 'On', omni: '00 (every channel)',
    foot: ['HAt (hi-hat pedal)', 'Adu (next drum set)'],
    pchg: 'PChg', ctrl: 'Ctrl', thruHelp: 'Pass what comes in on to MIDI Out. The panel\'s third choice, FLo, cannot be read or set over MIDI', dot: '',
  },
  coverage: 'Edits the DM5\'s drum sets (61 notes, each with one of its 548 voices by name, volume, pan, pitch, output and group; root, trigger and footswitch notes), its trigger setup, program change table and MIDI settings. Reads, loads and stores its 21 sets. Every value was checked against the DM5\'s own OS v1.02 running in an emulator, not yet on a real DM5.',
  midiNotes: [
    'Notes: the set\'s 61 notes from its root note, with velocity.',
    'Program change 0-127 loads the drum set its program change table gives (PChg On).',
    'With Ctrl On: CC 7 is the volume; NRPNs open a page of the panel, CC 6, 96 and 97 change the value there.',
  ],
});
export default def;
export const _test = def._test;
