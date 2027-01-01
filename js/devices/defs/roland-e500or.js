// Roland E-500 OR Intelligent Keyboard: the E-500 with oriental tones and drum sets. roland-e500.js, docs/devices/roland-e500.md.
import { e500Family } from './roland-e500.js';
import { OR_TONES } from './roland-e500-data.js';

const { def, _test } = e500Family({
  id: 'roland-e500or', name: 'E-500 OR', allTones: OR_TONES, source: 'its MIDI Implementation and the manual of the E-500',
  midiNotes: ['The manual gives the number of the oriental tones as 115 and as 74H, which is 116. The list uses 116. If they do not sound, try 115 with Tone by number.'],
});
export { _test };
export default def;
