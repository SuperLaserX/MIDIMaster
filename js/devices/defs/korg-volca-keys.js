// Korg volca keys: see korg-volca-cc.js.
import { smallVolca, KEYS, MIDI_GUIDE } from './korg-volca-cc.js';

export default smallVolca({ id: 'korg-volca-keys', name: 'volca keys', rows: KEYS, credits: MIDI_GUIDE, source: 'Built from an open list of its controllers, which gives the ranges of Voice and Octave.',
  map: { osc: [{}], glide: { time: 'porta' }, mode: 'poly', filter: { cutoff: 'cutoff', amount: 'vcf.eg', env: ['attack', 'decay', 'sustain'], lfo: 'lfo.cutoff' }, amp: { env: ['attack', 'decay', 'sustain'] }, lfo: [{ rate: 'lfo.rate' }] } });
