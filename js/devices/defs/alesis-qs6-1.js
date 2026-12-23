// Alesis QS6.1 (1998, 61 keys), from its OS 1.01.
// Everything is shared with the other models of the line (alesis-qs-common.js); docs/devices/alesis-qs.md.
import { qsDefinition } from './alesis-qs-common.js';
import { CARDS_61, WORDS_SHORT, setupItems, coverage } from './alesis-qs-models.js';
import { DIFF_QS61 } from './alesis-qs-data.js';

const def = qsDefinition({
  id: 'alesis-qs6-1', name: 'QS6.1', keyboard: true, set: 'QS8', later: true, aux: false, cards: CARDS_61, global: WORDS_SHORT,
  io: ['MIDI', 'PC 38.4 or MAC', 'PC 31.25 or MAC'], clock: false, reset: true, names: DIFF_QS61,
  coverage: coverage('QS6.1', { keyboard: true, count: 'more than 1000' }),
  unitSetup: setupItems({}),
});
export default def;
export const _test = def._test;
