// Alesis QS6.2 (61 keys), from its OS 1.0: the QS6.1 without a serial port.
// Everything is shared with the other models of the line (alesis-qs-common.js); docs/devices/alesis-qs.md.
import { qsDefinition } from './alesis-qs-common.js';
import { CARDS_62, WORDS_SHORT, setupItems, coverage } from './alesis-qs-models.js';
import { DIFF_QS61 } from './alesis-qs-data.js';

const def = qsDefinition({
  id: 'alesis-qs6-2', name: 'QS6.2', keyboard: true, set: 'QS8', later: true, aux: false, cards: CARDS_62, global: WORDS_SHORT,
  io: null, clock: false, reset: false, names: DIFF_QS61,
  coverage: coverage('QS6.2', { keyboard: true, count: 'more than 1000' }),
  unitSetup: setupItems({ io: false }),
});
export default def;
export const _test = def._test;
