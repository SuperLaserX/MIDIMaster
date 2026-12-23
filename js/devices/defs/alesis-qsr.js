// Alesis QSR (1997, rack module), from its OS 1.02.
// Everything is shared with the other models of the line (alesis-qs-common.js); docs/devices/alesis-qs.md.
import { qsDefinition } from './alesis-qs-common.js';
import { CARDS_CART, WORDS_SHORT, setupItems, coverage } from './alesis-qs-models.js';

const def = qsDefinition({
  id: 'alesis-qsr', name: 'QSR', keyboard: false, set: 'QS8', later: true, cards: CARDS_CART, global: WORDS_SHORT,
  io: ['MIDI', 'MAC 1MHz', 'PC 38.4', 'PC 31.25'], clock: true, reset: false,
  coverage: coverage('QSR', { keyboard: false, count: 'more than 1000' }),
  unitSetup: setupItems({ where: { io: 'Global edit, page 11', out: 'Global edit, page 12' } }),
});
export default def;
export const _test = def._test;
