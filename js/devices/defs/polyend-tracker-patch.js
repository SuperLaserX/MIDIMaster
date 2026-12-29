// Polyend Tracker Mini and Tracker+: the .patch files of their three synthesizers. They are those of the Play+ (polyend-play-patch.js)
// without the engine DIRT; the drums of PERC are an octave higher, and five of its values have longer names. Compared with the units' own
// programs in tools/polyend/check_tracker_patch.mjs. docs/devices/polyend-tracker.md.
import { ENGINES } from './polyend-play-patch-data.js';
import { playCodec } from './polyend-play-patch.js';

const DRUMS = { 'Kick (C4)': 'Kick (C5)', 'Tom (C0-B3,C5+)': 'Tom (C1-B4,C6+)', 'Snare (D4)': 'Snare (D5)', 'Hihat (E4-G4)': 'Hihat (E5-G5)', 'Cymbal (A4)': 'Cymbal (A5)', 'Percussion (B4)': 'Percussion (B5)' };
const NAMES = { 'Sh Level': 'Waveshaper Level', Shaper: 'Waveshaper Type', 'EQ Low': 'EQ Low 80 Hz', 'EQ Mid': 'EQ Mid 2.5 kHz', 'EQ High': 'EQ High 12 kHz' };
const engines = ENGINES.filter((e) => e.name !== 'DIRT').map((e) => ({ ...e, params: e.params.map((p) => (e.name !== 'PERC' ? [...p] : p.map((x, i) => (i === 0 ? NAMES[x] ?? x : i === 7 ? DRUMS[x] ?? x : x)))) }));
export default playCodec(engines);
