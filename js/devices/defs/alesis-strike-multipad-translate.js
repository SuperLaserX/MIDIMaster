// Alesis Strike MultiPad kits <-> the shared model (core/mainlib/common.js): a kit is a rhythm set of its 19 pads by the notes they
// stand on. A drum of another unit is found by its name among the waves of the open drive. Wave A is the drum of the model.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import * as F from './alesis-strike-multipad-files.js';
import * as P from './alesis-strike-multipad-params.js';

const FAMILY = 'alesis-strike-multipad';
const KINDS = [/hat|\bhh\b/i, /crash|china|splash|cym/i, /ride/i, /clap/i, /snare|snr|\bsd\b|rim|stick/i, /tom/i, /kick|kik|\bbd\b|bass ?dr/i, /conga|bongo|timb|shak|tamb|cowbell|agogo|clave|guiro|cabasa|marac|triang|block|perc/i];

export function kitToCommon(d) {
  const notes = [];
  for (const [p, label] of F.PAD_LIST) {
    const w = F.u16(d, F.waveAt(p, 0)) !== F.NO_WAVE ? 0 : 1, a = F.waveAt(p, w), n = F.u16(d, a), at = F.padAt(p);
    if (n === F.NO_WAVE) continue;
    notes.push({ note: d[at + 0x29], label, name: P.waveName(n) || P.waveText(n), sound: P.waveText(n), level: d[a + 9] / 100, pan: (d[a + 13] - 15) / 15, coarse: 0, fine: 0, muteGroup: d[at + 0x11] === 0 ? d[at + 0x10] : 0 });
  }
  const f = F.writeKit(d);
  return { model: COMMON_MODEL, kind: 'rhythm', name: F.kitName(d), notes, extra: { family: FAMILY, model: FAMILY, kit: toBase64(f), match: hashBytes(f.subarray(0x10)) } };
}

/** The wave a name asks for: { n, exact }, or null. */
export function findWave(name, sound = '') {
  const t = String(name).trim().toLowerCase(), all = P.waveGroups(), flat = all.flatMap(([g, l]) => l.map(([n, x]) => [n, x, g]));
  const hit = t && flat.find(([, x]) => x.toLowerCase() === t); if (hit) return { n: hit[0], exact: true };
  const kind = KINDS.find((re) => re.test(`${name} ${sound}`)), pool = kind ? flat.filter(([, x, g]) => kind.test(`${x} ${g}`)) : flat, i = nearestName(name, pool.map(([, x]) => x));
  return i >= 0 ? { n: pool[i][0], exact: false } : kind && pool.length ? { n: pool[0][0], exact: false } : null;
}

export function kitFromCommon(c, base) {
  const r = emptyReport(), pad = base?.length === F.KIT ? base[F.PAD_AT] : 0;
  if (c?.extra?.family === FAMILY && c.extra.kit) { const d = F.readKit(fromBase64(c.extra.kit)); d[F.PAD_AT] = pad; r.mapped.push('the whole kit'); return { data: d, report: r }; }
  const d = F.makeKit(String(c?.name ?? 'Kit')), used = new Set(), notes = (c?.notes ?? []).filter((x) => typeof x?.note === 'number'); d[F.PAD_AT] = pad;
  let exact = 0, near = 0; const missing = [];
  const put = (p, x) => {
    used.add(x); const a = F.waveAt(p, 0), at = F.padAt(p), hit = findWave(x.name || x.sound || x.label || '', x.sound || '');
    d[at + 0x29] = x.note & 127;
    if (!hit) { missing.push(x.name || x.label || `note ${x.note}`); return; }
    if (hit.exact) exact++; else near++;
    F.put16(d, a, hit.n);
    if (typeof x.level === 'number') d[a + 9] = clamp(x.level * 100, 0, 100);
    if (typeof x.pan === 'number') d[a + 13] = clamp(15 + x.pan * 15, 0, 30);
    if (x.coarse || x.fine) r.dropped.push('tuning (the MultiPad has none)');
    const g = x.muteGroup || 0; if (g > 16) r.dropped.push(`mute group ${g} (a kit has sixteen)`); else d[at + 0x10] = g; // Sync Mode Mute
  };
  const free = [];
  for (const [p, , n] of F.PAD_LIST) { const x = notes.find((y) => y.note === n && !used.has(y)); if (x) put(p, x); else free.push(p); }
  for (const x of notes.filter((y) => !used.has(y))) if (free.length) put(free.shift(), x); // the rest, in order, on the pads still empty
  if (exact) r.mapped.push(`${exact} wave(s) by name`);
  if (near) r.approximated.push(`${near} wave(s) by the nearest name or kind: listen and choose`);
  if (missing.length) r.dropped.push(P.hasWaves() ? `${missing.length} drum(s) with no wave like it` : 'the waves: open the MultiPad\'s drive first, for its wave names');
  if (exact + near) r.mapped.push('level, pan, note and mute group of each pad');
  const left = notes.filter((x) => !used.has(x)).map((x) => x.note); if (left.length) r.dropped.push(`note(s) ${left.join(', ')}: no pad left for them`);
  return { data: d, report: tidy(r) };
}
