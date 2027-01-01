// Clavia Nord Piano 4: control changes, and its program files (.np4p). All of it is in clavia-nordpiano-def.js.
import { nordPiano } from './clavia-nordpiano-def.js';
import { PIANO4 } from './clavia-nordpiano-data.js';

export default nordPiano({ id: 'clavia-nordpiano4', NAME: 'Nord Piano 4', U: PIANO4, eq: 'Equalizer', os: '2.6x', where: 'SHIFT + MIDI (Program 3)' });
