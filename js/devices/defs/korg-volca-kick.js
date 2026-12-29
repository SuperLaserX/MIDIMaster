// Korg volca kick: see korg-volca-cc.js.
import { smallVolca, KICK } from './korg-volca-cc.js';

export default smallVolca({ id: 'korg-volca-kick', name: 'volca kick', rows: KICK, source: "Built from Korg's MIDI implementation chart 1.00, which gives no scales.", wave: 'sine',
  setup: [{ name: 'MIDI RX ShortMessage', value: 'On', need: 'the knobs and notes.', required: true }],
  map: { osc: [{}], mode: 'mono', amp: { env: ['attack', 'decay'] } } });
