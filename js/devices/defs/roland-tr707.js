// Roland TR-707 Rhythm Composer (1985): drum machine with 15 sampled voices, 64 patterns of 16 steps, 4 tracks. From its own
// program (27128, HD6303X), run in an emulator (tools/roland/tr/tr707_board.mjs); docs/devices/roland-tr707.md. The editor is
// roland-tr707-def.js, shared with the TR-727.
import { trDef } from './roland-tr707-def.js';

const T = {
  name: 'TR-707', family: 'roland-tr707',
  names: ['Bass Drum 1', 'Bass Drum 2', 'Snare Drum 1', 'Snare Drum 2', 'Low Tom', 'Mid Tom', 'Hi Tom', 'Rim Shot', 'Cowbell', 'Hand Clap', 'Tambourine', 'Closed Hi-Hat', 'Closed Hi-Hat', 'Open Hi-Hat', 'Crash Cymbal', 'Ride Cymbal'],
  notes: [35, 36, 38, 40, 41, 45, 48, 37, 56, 39, 54, 42, 42, 46, 49, 51],
  keyText: '35 and 36 Bass Drum 1, 2, 38 and 40 Snare Drum 1, 2, 41 45 48 toms, 37 Rim Shot, 56 Cowbell, 39 Hand Clap, 54 Tambourine, 42 and 46 Hi-Hat, 49 and 51 Cymbals',
  flamNames: 'Snare Drum 2 and the toms',
  demo: (beat) => [
    beat([[1, 0, 6, 8], [3, 4, 12], [12, 0, 2, 4, 6, 8, 10, 12], [14, 14]], { accents: { 4: 1, 12: 2 } }),
    beat([[1, 0, 8], [4, 4, 12, 15], [5, 13], [7, 10], [16, 0, 4, 8, 12]], { flam: 2, flams: [4, 5] }),
    beat([[2, 0, 5, 10], [10, 4, 12], [9, 2, 6, 14], [12, 0, 3, 7, 11], [15, 0]], { shuffle: 2, chain: true }),
    beat([[2, 0, 4], [10, 4], [11, 0, 2, 4, 6]], { last: 8 }),
    beat([[1, 0, 6], [8, 3, 9], [16, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]], { last: 12, scale: 2 }),
  ],
};
export default trDef(T);
