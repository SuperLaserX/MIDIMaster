// Alesis QS6 (1995, 61 keys), from its OS 2.00: fewer sounds and other presets than the later models.
// Everything is shared with the other models of the line (alesis-qs-common.js); docs/devices/alesis-qs.md.
import { qsDefinition } from './alesis-qs-common.js';
import { CARDS_CART, WORDS_LONG, setupItems, coverage } from './alesis-qs-models.js';

const def = qsDefinition({
  id: 'alesis-qs6', name: 'QS6', keyboard: true, set: 'QS6', aux: false, long: true, cards: CARDS_CART, global: WORDS_LONG,
  io: ['MIDI', 'PC 38.4 or MAC', 'PC 31.25 or MAC'], clock: false, reset: true,
  coverage: coverage('QS6', { keyboard: true, count: 'more than 700' }),
  unitSetup: setupItems({ long: true }),
});
export default def;
export const _test = def._test;
