// Korg volca beats: see korg-volca-cc.js.
import { smallVolca, BEATS, MIDI_GUIDE } from './korg-volca-cc.js';

export default smallVolca({ id: 'korg-volca-beats', name: 'volca beats', rows: BEATS, credits: MIDI_GUIDE, source: 'Built from an open list of its controllers.' });
