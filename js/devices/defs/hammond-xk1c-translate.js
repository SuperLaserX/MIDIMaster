// Hammond XK-1c: its patches in the shared synth model, and plain starting points of our own.
import { organTranslate } from './hammond-organ-translate.js';
import { M } from './hammond-xk1c-memory.js';
import { P } from './hammond-xk1c-params.js';

export const T = organTranslate({
  M, P, name: 'XK-1c', family: 'hammond-xk1c', full: true, patch: { '09.20': 9, '09.21': 100 },
  settings: { ...Object.fromEntries(M.upTo(8).flatMap((i) => [[`0D.${i}`, i], [`0E.${i}`, 1]])), '10.6': 7, '10.7': 3, '10.8': 9, '10.9': 9, '10.10': 9, '10.11': 7 },
});
