// Korg volca bass: see korg-volca-cc.js.
import { smallVolca, BASS, MIDI_GUIDE } from './korg-volca-cc.js';

export default smallVolca({ id: 'korg-volca-bass', name: 'volca bass', rows: BASS, credits: MIDI_GUIDE, source: 'Built from an open list of its controllers, which gives no scales.',
  map: { osc: [{}], glide: { time: 'slide' }, mode: 'mono', filter: { amount: 'cutoff.eg', env: ['attack', 'decay'], lfo: 'lfo.int' }, amp: { env: ['attack', 'decay'] }, lfo: [{ rate: 'lfo.rate' }] } });
