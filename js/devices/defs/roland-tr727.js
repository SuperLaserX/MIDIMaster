// Roland TR-727 Rhythm Composer (1985): the TR-707 with Latin percussion. Its own program is the TR-707's with other key
// numbers; docs/devices/roland-tr707.md. The editor is roland-tr707-def.js.
import { trDef } from './roland-tr707-def.js';

const T = {
  name: 'TR-727', family: 'roland-tr727',
  names: ['Hi Bongo', 'Low Bongo', 'Mute Hi Conga', 'Open Hi Conga', 'Low Conga', 'Hi Timbale', 'Low Timbale', 'Hi Agogo', 'Low Agogo', 'Cabasa', 'Maracas', 'Short Whistle', 'Short Whistle', 'Long Whistle', 'Quijada', 'Star Chime'],
  notes: [60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 71, 72, 73, 74],
  keyText: '60 to 70 the voices of Main Keys 1 to 11, 71 Short Whistle, 72 Long Whistle, 73 Quijada, 74 Star Chime',
  flamNames: 'Open Hi Conga, Low Conga and the timbales',
  demo: (beat) => [
    beat([[1, 0, 3, 8, 11], [2, 6, 14], [4, 4, 12], [5, 7, 15], [11, 0, 2, 4, 6, 8, 10, 12, 14]], { accents: { 0: 2, 8: 1 } }),
    beat([[6, 0, 6, 10], [7, 12, 14], [8, 0, 4, 10], [9, 2, 7, 12]], { flam: 2, flams: [6] }),
    beat([[4, 0, 6, 12], [5, 3, 10], [10, 0, 2, 4, 6, 8, 10, 12, 14], [15, 0]], { shuffle: 2, chain: true }),
    beat([[4, 0, 4], [5, 2, 6], [12, 0, 2], [14, 4]], { last: 8 }),
    beat([[3, 0, 6], [4, 3, 9], [11, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], [16, 0]], { last: 12, scale: 2 }),
  ],
};
export default trDef(T);
