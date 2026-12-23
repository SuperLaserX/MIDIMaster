// Alesis D4 (1991 rack drum module: 501 voices, 21 drum sets, 12 trigger inputs), from its OS v1.04.
// alesis-drum-module.js holds the protocol and the drum set format; docs/devices/alesis-d4.md the details.
import { drumModule } from './alesis-drum-module.js';
import { charRange, LCD_A00 } from '../generic/namefield.js';
import * as data from './alesis-d4-data.js';

const def = drumModule({
  id: 'alesis-d4', name: 'D4', model: 0x06, version: [1, 4], data,
  voiceNumber: (v) => String(v + 1).padStart(2, '0'), voiceSep: ': ', // the display counts voices from 01
  noteNames: ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'],
  displayLength: 32, sendingText: ' SENDING SYSEX   DATA OUT MIDI..', map: LCD_A00, chars: charRange(32, 127, LCD_A00),
  unassigned: 'UNASGNED',
  text: {
    mode: 'Mode', modes: ['MULTI', 'SINGLE', 'GROUP1', 'GROUP2'], outputs: ['MAIN', 'AUX'], off: 'OFF', on: 'ON', omni: 'OMNI',
    foot: ['HI HAT PEDAL', 'DRUMSET ADVANCE'],
    pchg: 'Prog change', ctrl: 'Controllers', thruHelp: 'Pass what comes in on to MIDI Out', dot: ' (the dot on the display)',
  },
  coverage: 'Edits the D4\'s drum sets (61 notes, each with one of its 501 voices by name, volume, pan, pitch, output and mode; root, trigger and footswitch notes), its trigger setup, program change table and MIDI settings. Reads, loads and stores its 21 sets. Every value was checked against the D4\'s own OS v1.04.',
  midiNotes: [
    'Notes: the set\'s 61 notes from its root note, with velocity.',
    'Program change 0-127 loads the drum set its program change table gives (Prog change ON).',
    'With Controllers ON: CC 7 is the volume; NRPN 0-50 opens a page of the panel, CC 6, 96 and 97 change the value there.',
  ],
});
export default def;
export const _test = def._test;
