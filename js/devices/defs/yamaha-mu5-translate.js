// Yamaha MU5: Head Library translator (intdocs/HEAD_LIBRARY.md): the 16 parts as a multi-part performance.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import * as M from './yamaha-mu5-common.js';

const FAMILY = 'yamaha-mu5';
const num = (v) => typeof v === 'number' && !Number.isNaN(v);
const fine = (d, o) => d[o + 10] * 16 + d[o + 11] - 128;

export function partsToCommon(d) {
  const parts = Array.from({ length: M.PARTS }, (_, p) => {
    const o = p * M.PART_SIZE, g = (a) => d[o + a];
    return {
      label: M.partLabel(p), on: g(2) < M.OFF, channel: g(2) < M.OFF ? g(2) : null, name: M.voiceName(g(0), g(1)), program: { bank: g(0), number: g(1) },
      level: g(5) / 127, pan: (g(6) - 64) / 63, transpose: g(7) - 64, fine: fine(d, o), low: g(8), high: g(9), rhythm: g(0) === M.DRUM_BANK,
      modify: { attack: (g(14) - 64) / 7, release: (g(15) - 64) / 7 },
    };
  });
  return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', parts, extra: { family: FAMILY, model: FAMILY, parts: toBase64(d), match: hashBytes(d) } };
}

export function partsFromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.parts) {
    d.set(fromBase64(c.extra.parts).subarray(0, d.length));
    r.mapped.push(`all ${d.length} part bytes (same model)`);
    return { data: d, report: r };
  }
  const parts = (c.parts || []).filter(Boolean);
  const rhythm = parts.find((p) => p.rhythm);
  // a rhythm part goes to part 10, the first others to the free parts in order
  const free = Array.from({ length: M.PARTS }, (_, i) => i).filter((i) => !(rhythm && i === 9));
  const place = rhythm ? [[9, rhythm]] : [];
  parts.filter((p) => p !== rhythm).forEach((p, i) => { if (free[i] === undefined) r.dropped.push(`Part ${parts.indexOf(p) + 1} (${M.PARTS} parts at most)`); else place.push([free[i], p]); });
  for (const [i, p] of place) {
    const o = i * M.PART_SIZE, name = M.partLabel(i);
    const set = (a, v, lo = 0, hi = 127, what = null) => { if (!num(v)) return; d[o + a] = clamp(v, lo, hi); if (what) r.mapped.push(`${name} ${what}`); };
    if (num(p.channel)) set(2, p.channel & 15, 0, 15, 'channel');
    if (p.on === false) set(2, M.OFF, 0, M.OFF, 'off');
    if (num(p.level)) set(5, p.level * 127, 0, 127, 'level');
    if (num(p.pan)) set(6, 64 + p.pan * 63, 0, 127, 'pan');
    if (num(p.transpose)) { set(7, 64 + p.transpose, 0x28, 0x58, 'note shift'); if (Math.abs(p.transpose) > 24) r.approximated.push(`${name} transpose ${p.transpose} → ±24 (the note shift's range)`); }
    if (num(p.fine)) { const v = clamp(128 + p.fine, 0x1c, 0xe4); d[o + 10] = v >> 4; d[o + 11] = v & 15; }
    set(8, p.low, 0, 127, 'note limits');
    set(9, p.high);
    if (num(p.modify?.attack)) set(14, 64 + p.modify.attack * 7, 0x39, 0x47);
    if (num(p.modify?.release)) set(15, 64 + p.modify.release * 7, 0x39, 0x47);
    if (p.sends) r.dropped.push(`${name} effect sends (the MU5 has no effects)`);
  }
  if (place.length) r.approximated.push('Part voices left as they were (another model\'s program numbers do not apply to the MU5)');
  if (c.arpeggio?.on) r.dropped.push('Arpeggio (the MU5 has none)');
  return { data: d, report: tidy(r) };
}
