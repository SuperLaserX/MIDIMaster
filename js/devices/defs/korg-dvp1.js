// Korg DVP-1 (1985): a digital voice processor for the rack. Vocoder, harmonizer, stored voice waves and pitch shifter, five voices,
// 64 programs, numbers only. Its messages are the DW-8000's with another model byte, so the editor is korg-dw8000-def.js with this
// unit's own programs (korg-dvp1-params.js).
//
// What shapes it (its own program 850803 in an emulator, docs/devices/korg-dvp1.md):
//   the unit takes system exclusive messages only on its own MIDI channel, and only with parameter 84 (ENABLE) on 2;
//   it checks no value it is sent, so the editor sends only what the panel can set;
//   after a program change or a whole program it is busy for 0.1 s and more: it answers the next message when it is done;
//   parameters 81 to 88 (gate, MIDI) are not in a program and no message reaches them.
import { dwDevice } from './korg-dw8000-def.js';
import * as P from './korg-dvp1-params.js';
import { toCommon, fromCommon } from './korg-dvp1-translate.js';
import { dvpSim } from './korg-dvp1-sim.js';

export default dwDevice({
  id: 'korg-dvp1', name: 'DVP-1', P, toCommon, fromCommon, scanSeconds: 10, coverage: 'For the program 850803.',
  word: P.summary, listShows: 'the mode', groupInfo: {}, simulate: dvpSim,
  sendMemory: false, // a whole program reaches the edit buffer only: the 64 programs stay, and power off drops it (emulator test)
  layout: ['mode', 'formant', 'bypass', 'wave', 'harm', 'chord', 'shift', 'pitchEg', 'dcaEg', 'mg', 'bend', 'porta', 'chorus', 'unison'],
  // a change takes the unit about 40 ms, and it holds 32 of them; a whole program keeps it busy longer, and what comes meanwhile waits in it
  gapAfter: (raw) => ({ 0x41: 40, 0x40: 150, 0x11: 20 }[P.fnOf(raw)] ?? 0),
  protectHint: 'Is the WRITE switch of the DVP-1 on ENABLE?',
  unitSetup: [
    { name: 'ENABLE', value: '2', where: 'PARAMETER, 8, 4', required: true, need: 'everything but notes.', more: 'On 1 the unit takes notes only: no program changes, controllers or editing.' },
    { name: 'CHANNEL', value: 'the channel selected here', where: 'PARAMETER, 8, 3', required: true, need: 'every message.', more: 'OMNI does not help: the editing messages carry the channel.' },
    { name: 'WRITE switch', value: 'ENABLE', where: 'Front panel', required: true, need: 'Store.', when: 'only to store', more: 'On DISABLE the unit refuses every store. Editing works.' },
  ],
  midiNotes: [
    'Notes C1 to C6 (24 to 84) without velocity. Other notes sound in the nearest octave of that range.',
    'Pitch bend. Controllers 1 (MG Pitch), 2 (MG DCA), 7 volume, 65 portamento, 64 or 69 freeze (parameter 88), 123 all notes off, 124 and 125 omni.',
    'Program change 1-64 selects 11-88. Higher numbers start again at 11.',
    'Parameters 81 to 88 are set on the panel only: GATE 81 and 82, CHANNEL 83, ENABLE 84, OMNI 85, key window 86 and 87, FOOT SWITCH 88.',
    'The DVP-1 sends no program changes and no parameter changes. After a change on its panel, click Get from device.',
  ],
});
