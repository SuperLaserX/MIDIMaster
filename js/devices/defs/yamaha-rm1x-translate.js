// Yamaha RM1x: Head Library translators, the shared XG ones (yamaha-xg-translate.js). Voices and kits are found by their names; part n is
// always on channel n.

import * as X from './yamaha-rm1x-xg.js';
import { xgTranslator } from './yamaha-xg-translate.js';

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const BY_NAME = new Map();
for (const [bank] of X.BANK_OPTIONS) for (const [pgm, label] of X.voiceOptions(bank >> 7, bank & 127)) {
  const key = `${bank >= 126 * 128 ? 'kit' : 'voice'} ${norm(label.slice(4))}`;
  if (!BY_NAME.has(key) && norm(label.slice(4)) !== 'silence') BY_NAME.set(key, { msb: bank >> 7, lsb: bank & 127, pgm });
}
const voiceFor = (p) => BY_NAME.get(`${p.rhythm ? 'kit' : 'voice'} ${norm(p.name)}`) ?? (p.rhythm ? { msb: 127, lsb: 0, pgm: 0 } : null);

const TR = xgTranslator({ X, family: 'yamaha-rm1x', name: 'RM1x', voiceFor, fixedChannels: true });
export const { partsToCommon, effectsToCommon, effectsFromCommon } = TR;
export function partsFromCommon(c, base) {
  const { data: d, report } = TR.partsFromCommon(c, base);
  for (let p = 0; p < X.PARTS; p++) {
    const o = p * X.PART_SIZE;
    if (d[o + 4] === 127) { d[o + 0x0b] = 0; report.approximated.push(`${X.partLabel(p)} off: volume 0`); } else if (d[o + 4] !== p) report.approximated.push(`${X.partLabel(p)} plays on channel ${p + 1}, not ${d[o + 4] + 1}`);
    d[o + 4] = p;
  }
  report.mapped = report.mapped.filter((t) => !/ (channel|off)$/.test(t));
  return { data: d, report };
}
