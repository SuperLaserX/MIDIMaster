// Yamaha SY35 voice and multi <-> the shared synth model (core/mainlib/common.js). A voice is built as the TG33's, so
// the voice part is the TG33's translator (yamaha-tg33-translate.js: what it reads and what it leaves out) with the
// SY35's own places. A multi is eight parts with a receive channel, a key range, a volume, a detune and a note shift.
// Both keep the whole data in `extra`: an SY35 sound comes back byte for byte.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { tg33Translator } from './yamaha-tg33-translate.js';
import { AWM_WAVES, FM_WAVES } from './yamaha-sy35-fw.js';
import { readVector, vectorWrites } from './yamaha-sy35-vector.js';

const FAMILY = 'yamaha-sy35';
const number = (label) => Number(/[-+]?\d+/.exec(String(label))?.[0] ?? NaN);

/** VOICE, MULTI: the parameters of yamaha-sy35.js. */
export function sy35Translator(VOICE, MULTI) {
  const V = tg33Translator(VOICE, MULTI, {
    unit: 'SY35', family: FAMILY, awm: AWM_WAVES, fm: FM_WAVES,
    four: (d) => (d[0x0a] & 0x80) !== 0,
    unnamed: (d) => Uint8Array.from([...d.subarray(0, 2), ...d.subarray(0x0a, 0x1ab)]), // without its name and check byte
    steps: (d) => readVector(d, 'level').steps,
    setVector: (d, kind, steps) => { for (const [o, v] of vectorWrites(d, kind, steps, false)) d[o] = v; },
    effect: (d, get) => [get('Depth') / 7, get('Depth')],
    setEffect: (level, set) => set('Depth', level === null ? 0 : clamp(level * 7, 1, 7)),
  });
  const find = (part, label) => { const p = MULTI.find((x) => x.part === part && x.label === label); if (!p) throw new Error(`SY35: no parameter ${label} ${part}`); return p; };
  const M = (label, part) => find(part, label);
  const shown = (d, p) => { const v = readParam(d, p); return number(p.options.find(([x]) => x === v)?.[1]); };
  const putShown = (d, p, target) => {
    const best = p.options.reduce((a, o) => (Math.abs(number(o[1]) - target) < Math.abs(number(a[1]) - target) ? o : a));
    writeParam(d, p, best[0]);
  };

  function multiToCommon(d) {
    const get = (label, n) => readParam(d, M(label, n));
    return {
      model: COMMON_MODEL, kind: 'performance', keyMode: 'multi',
      parts: Array.from({ length: 8 }, (_, n) => ({
        on: get('Receive Channel', n) < 16, ...(get('Receive Channel', n) < 16 ? { channel: get('Receive Channel', n) } : {}),
        program: get('Voice', n), bank: ['preset', 'internal', 'card'][get('Bank', n)] || 'internal',
        level: shown(d, M('Volume', n)) / 99, transpose: shown(d, M('Note Shift', n)), fine: shown(d, M('Detune', n)),
        low: get('Low Note', n), high: get('High Note', n),
      })),
      effects: V.effectOf(readParam(d, M('Effect Type')), readParam(d, M('Depth')) / 7, readParam(d, M('Depth'))),
      extra: { family: FAMILY, model: FAMILY, multi: toBase64(d), match: hashBytes(Uint8Array.from([...d.subarray(0, 2), ...d.subarray(0x0a, 0x43)])) },
    };
  }

  function multiFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.multi) {
      d.set(fromBase64(c.extra.multi).subarray(0, d.length));
      r.mapped.push(`all ${d.length} multi bytes (same family)`);
      return { data: d, report: r };
    }
    const parts = (c.parts || []).filter((p) => p && p.on !== false);
    if (parts.length > 8) r.dropped.push(`${parts.length - 8} part(s) beyond the SY35's 8`);
    for (let n = 0; n < 8; n++) {
      const p = parts[n], put = (label, v) => writeParam(d, M(label, n), v);
      put('Receive Channel', p ? (Number.isInteger(p.channel) && p.channel >= 0 && p.channel < 16 ? p.channel : n) : 16);
      if (!p) continue;
      if (p.level !== undefined) putShown(d, M('Volume', n), 99 * p.level);
      if (typeof p.transpose === 'number') putShown(d, M('Note Shift', n), clamp(p.transpose, -24, 24));
      if (typeof p.fine === 'number') putShown(d, M('Detune', n), clamp(p.fine, -50, 50));
      put('Low Note', clamp(p.low ?? 0, 0, 127));
      put('High Note', clamp(p.high ?? 127, 0, 127));
    }
    if (parts.length) {
      r.mapped.push('Parts: receive channel, volume, note shift, detune, key range');
      r.approximated.push('Part voices left to choose (another instrument\'s program numbers do not apply to the SY35)');
      if (parts.some((p) => typeof p.pan === 'number' && Math.abs(p.pan) > 0.01)) r.dropped.push('Part pan (it is in each voice\'s elements)');
    }
    const fx = V.effectFor(c.effects, r);
    if (fx) { writeParam(d, M('Effect Type'), fx.type); writeParam(d, M('Depth'), clamp(fx.level * 7, 1, 7)); } else writeParam(d, M('Depth'), 0);
    if (c.tempo) r.dropped.push('Tempo and arpeggio');
    return { data: d, report: tidy(r) };
  }
  return { voiceToCommon: V.voiceToCommon, voiceFromCommon: V.voiceFromCommon, multiToCommon, multiFromCommon };
}
