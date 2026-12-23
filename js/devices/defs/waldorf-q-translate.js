// Waldorf Q and Q+ sounds, multis and drum maps <-> the shared synth model, by way of the Micro Q's translator
// (waldorf-microq-translate.js): the three have the same synthesis. A sound comes back exactly from `extra`; Micro Q sounds are taken
// as the Q itself takes them (waldorf-q-convert.js), and the Micro Q takes these.

import { emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes } from './translate-helpers.js';
import * as microQ from './waldorf-microq-translate.js';
import { Q_FAMILY as FAMILY } from './waldorf-microq-translate.js';
import { AT, cleanSound, cleanMulti, cleanDrum, initSound, initMulti, initDrum } from './waldorf-q-codec.js';
import { soundToQ, soundToMicroQ, multiToQ, multiToMicroQ, drumToQ, drumToMicroQ } from './waldorf-q-convert.js';

const own = (key, d, match) => ({ family: FAMILY, model: FAMILY, [key]: toBase64(Uint8Array.from(d)), match: hashBytes(match) });
/** A translator pair: data of the Q goes through the Micro Q's data and its translator. */
function pair({ key, what = key, clean, init, toQ, toMicroQ, match, to, from, more = () => {} }) {
  return [
    (d) => ({ ...to(toMicroQ(d).data), extra: own(key, d, match(d)) }),
    (c, base) => {
      const r = emptyReport();
      if (c?.extra?.family === FAMILY && c.extra[key]) { r.mapped.push(`the whole ${what} (the same instrument)`); return { data: clean(fromBase64(c.extra[key])), report: r }; }
      const b = base?.length === init().length ? base : init();
      if (c?.extra?.family === microQ.FAMILY && c.extra[key]) { r.mapped.push(`the whole ${what} (a Micro Q's, as the unit takes it)`); return { data: toQ(fromBase64(c.extra[key]), b), report: r }; }
      const { data, report } = from(c, toMicroQ(b).data);
      const d = toQ(data, b);
      more(d, c, b);
      return { data: clean(d), report };
    },
  ];
}
export const [soundToCommon, soundFromCommon] = pair({
  key: 'sound', clean: cleanSound, init: initSound, toQ: soundToQ, toMicroQ: soundToMicroQ, match: (d) => d.slice(0, AT.name), to: microQ.soundToCommon, from: microQ.soundFromCommon,
  more: (d, c, base) => { if (!c?.effects) d.set(base.slice(128, 160), 128); }, // effects the Micro Q does not have stay
});
export const [multiToCommon, multiFromCommon] = pair({ key: 'multi', clean: cleanMulti, init: initMulti, toQ: multiToQ, toMicroQ: multiToMicroQ, match: (d) => [...d.slice(0, 16), ...d.slice(32)], to: microQ.multiToCommon, from: microQ.multiFromCommon });
export const [drumToCommon, drumFromCommon] = pair({ key: 'drum', what: 'drum map', clean: cleanDrum, init: initDrum, toQ: drumToQ, toMicroQ: drumToMicroQ, match: (d) => d.slice(0, 368), to: microQ.drumToCommon, from: microQ.drumFromCommon });
