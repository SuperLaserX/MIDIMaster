// Alesis QS8 (1996, 88 weighted keys), from its OS 1.02.
// Everything is shared with the other models of the line (alesis-qs-common.js); docs/devices/alesis-qs.md.
import { qsDefinition } from './alesis-qs-common.js';
import { CARDS_CART, WORDS_LONG, setupItems, coverage } from './alesis-qs-models.js';

const def = qsDefinition({
  id: 'alesis-qs8', name: 'QS8', keyboard: true, set: 'QS8', long: true, cards: CARDS_CART, global: WORDS_LONG,
  io: ['MIDI', 'PC 38.4 or MAC', 'PC 31.25 or MAC'], clock: true, reset: true,
  coverage: coverage('QS8', { keyboard: true, count: 'more than 1000' }),
  unitSetup: setupItems({ where: { io: 'Global edit, page 15', out: 'Global edit, page 16' }, long: true }),
});
export default def;
export const _test = def._test;
