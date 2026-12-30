// Sonicware SmplTrek kits <-> the shared model (core/mainlib/common.js): a kit is a rhythm set of its 15 pads. A drum of another unit
// is found by its name among the WAV files of the open card. The sounds of a kit are not part of the entry: its paths are.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import * as F from './sonicware-smpltrek-files.js';
import { waveList } from './sonicware-smpltrek-card.js';
import { PAD_NAMES, padOf } from './sonicware-smpltrek-params.js';

const FAMILY = 'sonicware-smpltrek', FIRST = 36;
const KINDS = [/open.*(hat|hh)|(hat|hh).*op|ohh/i, /hat|\bhh\b|chh/i, /ride|crash|cym|splash/i, /rim|stick/i, /snare|snr|\bsd\b/i, /clap/i, /tom/i, /kick|kik|\bbd\b|bass ?dr/i, /conga|bongo/i, /shak|marac|cabasa/i, /tamb/i, /bell/i];
export function toCommon(d) {
  const notes = PAD_NAMES.flatMap((label, p) => { const path = F.pathOf(d, p), v = (k) => F.value(d, p, k); return path ? [{ note: FIRST + p, label, name: F.stem(path), sound: path, level: v('level') / 127, pan: v('pan') / 63, coarse: Math.trunc(v('pitch') / 100), fine: v('pitch') % 100, muteGroup: v('choke') }] : []; });
  const kit = d.subarray(0, F.KIT); return { model: COMMON_MODEL, kind: 'rhythm', name: F.kitName(d), notes, extra: { family: FAMILY, model: FAMILY, kit: toBase64(kit), match: hashBytes(kit) } };
}
export function findWave(name, sound = '') {
  const list = waveList(), names = list.map(F.stem), t = String(name).trim().toLowerCase(), at = names.findIndex((x) => x.toLowerCase() === t); if (t && at >= 0) return { path: list[at], exact: true };
  const kind = KINDS.find((re) => re.test(name)) ?? KINDS.find((re) => re.test(sound)); if (!kind) return null; const pool = list.filter((x) => KINDS.find((re) => re.test(F.stem(x))) === kind); if (!pool.length) return null;
  const i = nearestName(name, pool.map(F.stem)); return { path: pool[Math.max(0, i)], exact: false };
}
export function fromCommon(c, base) {
  const r = emptyReport(), shown = base?.length === F.SIZE ? padOf(base) : 0, name = String(c?.name ?? 'Kit');
  if (c?.extra?.family === FAMILY && c.extra.kit) {
    const d = F.makeKit(name); d.set(fromBase64(c.extra.kit).subarray(0, F.KIT)); for (let p = 0; p < F.PADS; p++) { const path = F.pathOf(d, p); if (path && base?.length === F.SIZE) for (let q = 0; q < F.PADS; q++) if (F.pathOf(base, q) === path && F.soundOf(base, q)) F.setSound(d, p, F.soundOf(base, q)); }
    d[F.SHOWN] = shown; r.mapped.push('every setting of the kit'); if (F.missing(d).length) r.approximated.push('the samples: by their place on the card'); return { data: d, report: r };
  }
  const d = F.makeKit(name), notes = (c?.notes ?? []).filter((x) => typeof x?.note === 'number'), used = new Set(), free = [], lost = []; d[F.SHOWN] = shown; let exact = 0, near = 0;
  const place = (p, x) => {
    used.add(x); const hit = findWave(x.name || x.sound || x.label || '', x.sound || ''); if (!hit) { lost.push(x.name || x.label || `note ${x.note}`); return; } if (hit.exact) exact++; else near++;
    F.setPath(d, p, hit.path); if (typeof x.level === 'number') F.setValue(d, p, 'level', clamp(x.level * 127, 0, 127)); if (typeof x.pan === 'number') F.setValue(d, p, 'pan', clamp(x.pan * 63, -63, 63));
    F.setValue(d, p, 'pitch', clamp((x.coarse || 0) * 100 + (x.fine || 0), -1200, 1200)); if (x.muteGroup > 6) r.dropped.push(`mute group ${x.muteGroup} (a kit has six)`); else if (x.muteGroup) F.setValue(d, p, 'choke', x.muteGroup);
  };
  for (let p = 0; p < F.PADS; p++) { const x = notes.find((y) => y.note === FIRST + p && !used.has(y)); if (x) place(p, x); else free.push(p); }
  for (const x of notes) if (!used.has(x) && free.length) place(free.shift(), x);
  if (exact) r.mapped.push(`${exact} sound(s) by name`); if (near) r.approximated.push(`${near} sound(s) by the nearest name or kind: listen and choose`); if (exact + near) r.mapped.push('level, pan, pitch and choke of each pad');
  if (lost.length) r.dropped.push(`${lost.length} drum(s) with no sound like it on the open card`); const left = notes.filter((x) => !used.has(x)).map((x) => x.note); if (left.length) r.dropped.push(`note(s) ${left.join(', ')}: no pad left for them`);
  return { data: d, report: tidy(r) };
}
