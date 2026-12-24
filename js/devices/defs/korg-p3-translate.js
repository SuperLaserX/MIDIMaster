// The P3's MULTI setup to and from the common format: a performance of eight parts. The sounds are the unit's own (two built in,
// eight on a card), so another instrument's parts keep the sounds the setup had.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy as tidyReport, hashBytes, clamp } from './translate-helpers.js';
import { BY_KEY, SIZE, TIMBRES, KEY_LOW, KEY_HIGH, tidy, at, soundName, summary } from './korg-p3-params.js';

export const FAMILY = 'korg-p3';
const num = (x) => Number.isFinite(x);

export function toCommon(d) {
  const { get } = paramIO([...BY_KEY.values()]);
  const parts = Array.from({ length: TIMBRES }, (_, t) => {
    const v = (k) => get(d, `${k}${t}`);
    return { on: !!d[at(t)], channel: v('channel'), bank: 'internal', sound: soundName(d[at(t) + 1]), level: v('level') / 99, low: v('keyLow'), high: v('keyHigh'), transpose: 12 * v('octave'), tune: Math.round(v('detune') * 3) };
  });
  return { model: COMMON_MODEL, kind: 'performance', name: summary(d), keyMode: 'multi', parts, extra: { family: FAMILY, model: FAMILY, setup: toBase64(d), match: hashBytes(d) } };
}

export function fromCommon(c, base) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.setup ? fromBase64(c.extra.setup) : null;
  if (mine?.length === SIZE) { r.mapped.push('the whole setup (the same kind of instrument)'); return { data: tidy(mine), report: r }; }
  const d = Uint8Array.from(base), { set } = paramIO([...BY_KEY.values()], r), parts = (c?.parts || []).filter((x) => x && x.on !== false), used = parts.slice(0, TIMBRES);
  for (let t = 0; t < TIMBRES; t++) d[at(t)] = t < used.length ? 1 : 0;
  if (used.length) r.mapped.push('the parts');
  if (parts.length > TIMBRES) r.dropped.push(`${parts.length - TIMBRES} more part${parts.length - TIMBRES > 1 ? 's' : ''}`);
  used.forEach((x, t) => {
    if (Number.isInteger(x.channel)) set(d, `channel${t}`, x.channel & 15, 'the channels');
    if (num(x.level)) set(d, `level${t}`, clamp(99 * x.level, 0, 99), 'levels');
    if (num(x.low)) set(d, `keyLow${t}`, clamp(x.low, KEY_LOW, KEY_HIGH), 'key ranges');
    if (num(x.high)) set(d, `keyHigh${t}`, clamp(x.high, KEY_LOW, KEY_HIGH));
    if (num(x.transpose)) { const o = clamp(Math.round(x.transpose / 12), -3, 3); set(d, `octave${t}`, o, 'transposition'); if (o * 12 !== x.transpose) r.approximated.push('transposition in whole octaves'); }
  });
  if (used.length) r.approximated.push('Sounds left to choose (the P3 plays its own two sounds and a card)');
  return { data: tidy(d), report: tidyReport(r) };
}
