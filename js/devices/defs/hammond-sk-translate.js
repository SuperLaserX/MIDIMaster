// Hammond SK1 / SK2 and SKX: their patches in the shared synth model, and plain starting points of our own.
import { organTranslate } from './hammond-organ-translate.js';
import * as MEM from './hammond-sk-memory.js';
import * as VALUES from './hammond-sk-params.js';

const EV = { 'EV.5': 127, 'EV.8': 100, 'EV.9': 2, 'EV.10': 1 }, eqOf = (two) => ({ 'ME.3': 7, 'ME.5': 3, ...(two ? { 'ME.0': 9, 'ME.1': 9, 'ME.2': 9, 'ME.4': 7, 'DV.1': 1 } : {}) });
const make = (M, P, name, family, two) => organTranslate({
  M, P, name, family,
  patch: { '00.22': 127, '09.20': 9, ...EV, ...(two ? { '00.23': 1, '01.12': 1, '09.21': 100, '19.21': 100, '07.14': 9, '07.15': 1, 'X2.5': 127, 'X2.8': 64, 'X2.9': 2 } : {}) },
  settings: { 'DV.0': 1, ...eqOf(two), ...Object.fromEntries(P.loads.map((id) => [id, 1])), ...Object.fromEntries(M.upTo(two ? 100 : 10).map((i) => [`0D.${i}`, i])), ...(two ? { '1F.7': 1, '1F.8': 1, '1F.9': 1 } : {}) },
});
export const SK = make(MEM.SK, VALUES.SK, 'SK1 / SK2', 'hammond-sk', false);
export const SKX = make(MEM.SKX, VALUES.SKX, 'SKX', 'hammond-skx', true);
