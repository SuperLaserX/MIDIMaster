// Clavia Nord Grand: control changes, and its program files (.ngp). All of it is in clavia-nordpiano-def.js.
import { nordPiano } from './clavia-nordpiano-def.js';
import { GRAND } from './clavia-nordpiano-data.js';

export default nordPiano({ id: 'clavia-nordgrand', NAME: 'Nord Grand', U: GRAND, eq: 'Timbre', os: '1.6x', where: 'SHIFT + MIDI (Program 3)' });
