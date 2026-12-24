// Alesis SamplePad Pro kits <-> the shared model (core/mainlib/common.js): a kit is a rhythm set of its 17 pads by the notes they
// stand on. A drum of another unit is found by its name among the open card's WAV files, then among the internal sounds.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import { SOUNDS } from './alesis-samplepad-pro-data.js';
import * as F from './alesis-samplepad-pro-files.js';
import * as P from './alesis-samplepad-pro-params.js';

const FAMILY = 'alesis-samplepad-pro';
/** Kinds of drums by name: [any unit's names, the first internal sound of the kind, all of them]. */
const KINDS = [
  [/open.*(hat|hh)|hh.*op|ohh/i, 91, /HHop/i], [/ped.*(hat|hh)|(hat|foot).*(ped|foot)|hhpd|foot/i, 92, /HHPd/], [/hat|\bhh\b|hhcl|chh/i, 90, /HHCl/], [/ride|(rd\d?$)/i, 78, /Rd/], [/splash/i, 87, /Splash/], [/crash|china|cym|cr\d$/i, 83, /Cr\d/],
  [/rim|stick/i, 13, /SnR/], [/snare|snr|\bsd\b|sn\d?$/i, 12, /Sn\d?$/], [/clap/i, 26, /Sn$/], [/tom|tm\d$/i, 32, /T(o)?m\d/], [/kick|kik|\bbd\b|bass ?dr|bd\d?$/i, 0, /Bd/],
  [/conga|bongo/i, 116, /Conga/], [/timb/i, 119, /Timb/], [/agogo/i, 126, /Agogo/], [/clave|block/i, 128, /Claves/], [/marac|shak|cabasa/i, 110, /Maracas/], [/tamb/i, 130, /Tambrn/], [/cowbell|cbell|bell/i, 111, /Bell|MetroBl|JingleBl/],
];

export function kitToCommon(d) {
  const notes = F.PAD_LIST.flatMap(([p, label]) => {
    const card = F.onCard(d, p), w = card && (F.layer(d, p, 0) ?? F.layer(d, p, 1)); if (card && !w) return [];
    const at = F.padAt(p), name = card ? w.name : SOUNDS[F.sound(d, p)] ?? '', s = (v) => (v > 127 ? v - 256 : v);
    return [{ note: d[at + F.NOTE], label, name, sound: card ? `${w.name}.WAV` : P.soundText(F.sound(d, p)), level: d[at + F.LEVEL] / 10, pan: s(d[at + F.PAN]) / 4, coarse: s(d[at + F.TUNE]), fine: 0, muteGroup: d[at + F.GROUP] }];
  });
  const f = F.writeKit(d);
  return { model: COMMON_MODEL, kind: 'rhythm', name: F.kitName(d), notes, extra: { family: FAMILY, model: FAMILY, kit: toBase64(f), match: hashBytes(f.subarray(0x80)) } };
}

/** What a name asks for: { wave } or { sound }, with exact; or null. */
export function findSound(name, sound = '') {
  const t = String(name).trim().toLowerCase(), waves = P.waveList().filter((w) => !w.missing);
  const wave = t && waves.find((w) => w.name.toLowerCase() === t); if (wave) return { wave, exact: true };
  const at = SOUNDS.findIndex((x) => x.toLowerCase() === t); if (at >= 0) return { sound: at, exact: true };
  const kind = KINDS.find(([re]) => re.test(`${name}`)) ?? KINDS.find(([re]) => re.test(`${sound}`)); if (!kind) return null;
  const pool = SOUNDS.map((x, i) => [x, i]).filter(([x]) => kind[2].test(x)), i = nearestName(name, pool.map(([x]) => x));
  return { sound: i >= 0 ? pool[i][1] : kind[1], exact: false };
}

export function kitFromCommon(c, base) {
  const r = emptyReport(), pad = base?.length === F.KIT ? base[F.PAD_AT] : 0;
  if (c?.extra?.family === FAMILY && c.extra.kit) { const d = F.readKit(fromBase64(c.extra.kit)); d[F.PAD_AT] = pad; r.mapped.push('the whole kit'); return { data: d, report: r }; }
  const d = F.makeKit(String(c?.name ?? 'KIT')), notes = (c?.notes ?? []).filter((x) => typeof x?.note === 'number'), used = new Set(), free = []; d[F.PAD_AT] = pad;
  let exact = 0, near = 0, tuned = 0; const missing = [];
  const place = (p, x) => {
    used.add(x); F.put(d, p, F.NOTE, x.note & 127); F.put(d, p, F.GROUP, 0);
    const hit = findSound(x.name || x.sound || x.label || '', x.sound || '');
    if (!hit) missing.push(x.name || x.label || `note ${x.note}`);
    else if (hit.wave) { F.setLayer(d, p, 0, hit.wave); d[F.padAt(p) + 7] = 1; } else F.setSound(d, p, hit.sound);
    if (hit?.exact) exact++; else if (hit) near++;
    F.put(d, p, F.LEVEL, hit ? (typeof x.level === 'number' ? clamp(x.level * 10, 0, 10) : 8) : 0);
    if (typeof x.pan === 'number') F.put(d, p, F.PAN, clamp(x.pan * 4, -4, 4));
    const semi = (x.coarse || 0) + (x.fine || 0) / 100; if (semi) { F.put(d, p, F.TUNE, clamp(semi, -4, 4)); tuned++; }
    const g = x.muteGroup || 0; if (g > 16) r.dropped.push(`mute group ${g} (a kit has sixteen)`); else F.put(d, p, F.GROUP, g);
  };
  for (const [p, , n] of F.PAD_LIST) { const x = notes.find((y) => y.note === n && !used.has(y)); if (x) place(p, x); else free.push(p); }
  for (const x of notes) if (!used.has(x) && free.length) place(free.shift(), x); // the rest, in order, on the pads still free
  for (const p of free) { F.put(d, p, F.LEVEL, 0); F.put(d, p, F.GROUP, 0); }
  if (exact) r.mapped.push(`${exact} sound(s) by name`);
  if (near) r.approximated.push(`${near} sound(s) by the nearest name or kind: listen and choose`);
  if (tuned) r.approximated.push('tuning (whole steps, 4 up or down)');
  if (missing.length) r.dropped.push(`${missing.length} drum(s) with no sound like it: their pads are silent`);
  if (exact + near) r.mapped.push('level, pan, note and mute group of each pad');
  const left = notes.filter((x) => !used.has(x)).map((x) => x.note); if (left.length) r.dropped.push(`note(s) ${left.join(', ')}: no pad left for them`);
  return { data: d, report: tidy(r) };
}
