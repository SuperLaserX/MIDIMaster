// Roland SPD-SX kits <-> the shared model (core/mainlib/common.js): a kit is a rhythm set of its 15 pads and inputs by their MIDI notes. A drum of another
// unit is found by its name among the waves of the open drive. The main wave is the drum of the model.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import { PAD } from './roland-spdsx-data.js';
import * as F from './roland-spdsx-files.js';
import * as P from './roland-spdsx-params.js';

const FAMILY = 'roland-spdsx', at = (p, tag) => F.padAt(p) + F.indexOf(PAD, tag), num = (v) => typeof v === 'number' && Number.isFinite(v);
const KINDS = [/hat|\bhh\b/i, /crash|china|splash|cym/i, /ride/i, /clap/i, /snare|snr|\bsd\b|rim|stick/i, /tom/i, /kick|kik|\bbd\b|bass ?dr/i, /conga|bongo|timb|shak|tamb|cowbell|agogo|clave|guiro|cabasa|marac|triang|block|perc/i];

export function toCommon(d) {
  const notes = F.PLACES.flatMap((label, p) => {
    const v = (t) => F.get(d, at(p, t)), main = v('Wv') >= 0, n = main ? v('Wv') : v('SubWv'), note = v('NoteNum');
    return n < 0 || note < 0 ? [] : [{ note, label, name: P.waveName(n) || P.waveText(n), sound: P.waveText(n), level: v(main ? 'WvLevel' : 'SubWvLevel') / 100, pan: (v(main ? 'WvPan' : 'SubWvPan') - 15) / 15, coarse: 0, fine: 0, muteGroup: v('MuteGrp') }];
  });
  const f = Uint8Array.from(d); f[F.KIT - 1] = 0;
  return { model: COMMON_MODEL, kind: 'rhythm', name: F.kitName(d), notes, extra: { family: FAMILY, model: FAMILY, kit: toBase64(f), match: hashBytes(f.subarray(2 * (F.kitAt('SubNm15') + 1))) } };
}
/** The wave a name asks for: { n, exact }, or null. */
export function findWave(name, sound = '') {
  const t = String(name).trim().toLowerCase(), list = P.waveList(), hit = t && list.find(([, x]) => x.toLowerCase() === t); if (hit) return { n: hit[0], exact: true };
  const kind = KINDS.find((re) => re.test(`${name} ${sound}`)), pool = kind ? list.filter(([, x]) => kind.test(x)) : list, i = nearestName(name, pool.map(([, x]) => x));
  return i >= 0 ? { n: pool[i][0], exact: false } : kind && pool.length ? { n: pool[0][0], exact: false } : null;
}
/** Where the notes of a General MIDI drum kit go; the rest in turn. */
const PLACE = { 42: 0, 46: 1, 49: 2, 51: 3, 38: 4, 48: 5, 45: 6, 36: 7, 41: 8, 37: 9, 39: 10 };
export function fromCommon(c, base) {
  const r = emptyReport(), view = base?.length === F.KIT ? base[F.KIT - 1] : 0;
  if (c?.extra?.family === FAMILY && c.extra.kit) { const d = fromBase64(c.extra.kit); if (d.length === F.KIT) { d[F.KIT - 1] = view; r.mapped.push('the whole kit: it plays the waves with the same numbers'); return { data: d, report: r }; } }
  const d = F.makeKit(String(c?.name ?? 'Kit')), notes = (c?.notes ?? []).filter((n) => num(n?.note) && n.note >= 0 && n.note < 128), taken = new Map(), rest = [], missing = []; d[F.KIT - 1] = view;
  for (const n of notes) { const p = PLACE[n.note]; if (p !== undefined && !taken.has(p)) taken.set(p, n); else rest.push(n); }
  for (let p = 0; p < F.PADS && rest.length; p++) if (!taken.has(p)) taken.set(p, rest.shift());
  let exact = 0, near = 0;
  for (const [p, x] of taken) {
    const hit = findWave(x.name || x.sound || x.label || '', x.sound || ''), put = (t, v) => F.put(d, at(p, t), v);
    put('NoteNum', x.note);
    if (num(x.level)) put('WvLevel', clamp(x.level * 100, 0, 100));
    if (num(x.pan)) put('WvPan', clamp(15 + x.pan * 15, 0, 30));
    if (x.coarse || x.fine) r.dropped.push('tuning (the SPD-SX has none)');
    if (x.muteGroup > 9) r.dropped.push(`mute group ${x.muteGroup} (a kit has nine)`); else put('MuteGrp', x.muteGroup || 0);
    if (!hit) { missing.push(x); continue; }
    if (hit.exact) exact++; else near++;
    put('Wv', hit.n);
  }
  if (exact) r.mapped.push(`${exact} wave(s) by name`);
  if (near) r.approximated.push(`${near} wave(s) by the nearest name or kind: listen and choose`);
  if (missing.length) r.dropped.push(P.hasWaves() ? `${missing.length} drum(s) with no wave like it` : 'the waves: open the SPD-SX\'s drive first, for its wave names');
  if (taken.size) r.mapped.push(`note, level, pan and mute group of ${taken.size} pad(s)`);
  if (rest.length) r.dropped.push(`${rest.length} more drum note(s): a kit has ${F.PADS} pads`);
  return { data: d, report: tidy(r) };
}
