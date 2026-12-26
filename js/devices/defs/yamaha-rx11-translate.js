// Yamaha RX11 setup and chain <-> the shared model (core/mainlib/common.js). A setup is a kit of 16 fixed drums: another kit gives its notes,
// levels and pans to the pads that play the same kind of drum.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes } from './translate-helpers.js';
import * as F from './yamaha-rx11-format.js';

const FAMILY = 'yamaha-rx11', each = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const NAMES = ['Snare', 'Tom 1', 'Tom 2', 'Bass Drum', 'Open Hi-Hat', 'Ride', 'Cowbell', 'Shaker', 'Snare 2', 'Tom 3', 'Tom 4', 'Bass Drum 2', 'Closed Hi-Hat', 'Crash', 'Rimshot', 'Claps'];
/** Words of drum names, the narrow ones first -> the pads that play them. */
const KIND = [[/rim|stick/i, [14]], [/clap/i, [15]], [/cow/i, [6]], [/shak|cabasa|marac/i, [7]], [/open.*(hat|hh)|(hat|hh).*op|\b(ohh|hho)/i, [4]], [/hat|hh/i, [12]], [/ride/i, [5]], [/crash|crsh|cymbal|splash/i, [13]], [/tom/i, [1, 2, 9, 10]], [/snare|snr|\bsd ?\d?\b/i, [0, 8]], [/kick|kik|bass ?drum|\bbd ?\d?\b/i, [3, 11]]];
const words = (x) => String(x?.name || x?.sound || x?.label || '');
const soundOf = (d, p) => { const i = F.CHOICES.findIndex(([pad]) => pad === p); return i < 0 ? '' : F.CHOICES[i][1][d[0x50 + i]] ?? ''; };
const extra = (kind, d) => ({ family: `${FAMILY}-${kind}`, model: FAMILY, [kind]: toBase64(d), match: hashBytes(d) });
const own = (kind, c, r) => { if (c?.extra?.family !== `${FAMILY}-${kind}` || !c.extra[kind]) return null; r.mapped.push(`the whole ${kind}`); return fromBase64(c.extra[kind]); };

export const setupToCommon = (d) => ({
  model: COMMON_MODEL, kind: 'rhythm', name: 'RX11 setup',
  notes: each(16, (p) => ({ note: d[0x10 + p], label: F.PADS[p], name: [NAMES[p], soundOf(d, p)].filter(Boolean).join(' '), level: d[0x20 + p] / 31, pan: (d[0x40 + p] - 8) / 7 })),
  extra: extra('setup', d),
});
export function setupFromCommon(c, base) {
  const r = emptyReport(), whole = own('setup', c, r);
  if (whole) return { data: whole, report: r };
  const d = Uint8Array.from(base), free = new Set(each(16, (p) => p));
  for (const x of c?.notes ?? []) {
    const pads = typeof x?.note === 'number' && KIND.find(([re]) => re.test(words(x)))?.[1], p = pads ? pads.find((k) => free.has(k)) : undefined;
    if (p === undefined) { r.dropped.push(words(x) || `note ${x?.note}`); continue; }
    free.delete(p); if (x.note >= 36 && x.note < 100) d[0x10 + p] = x.note;
    if (typeof x.level === 'number') d[0x20 + p] = clamp(x.level * 31, 0, 31);
    if (typeof x.pan === 'number') d[0x40 + p] = clamp(8 + x.pan * 7, 1, 15);
    r.approximated.push(`${words(x)} → ${F.PADS[p]}`);
  }
  if (r.dropped.length > 12) r.dropped.splice(12, Infinity, `${r.dropped.length - 12} more sounds: the pads are fixed drums`);
  return { data: d, report: r };
}
export const chainToCommon = (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: 'RX11 song chain', extra: extra('chain', d) });
export function chainFromCommon(c, base) {
  const r = emptyReport(), whole = own('chain', c, r);
  if (whole) return { data: whole, report: r };
  r.dropped.push('a chain of another model (it does not translate)');
  return { data: Uint8Array.from(base), report: r };
}
