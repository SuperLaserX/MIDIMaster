// Alesis Strike kits <-> the shared model (core/mainlib/common.js): a kit is a rhythm set of its 24 pads by the notes they
// stand on. A drum of another unit is found by its name among the instruments of the card, else by the nearest name in the
// folders its name belongs to. Each pad has two instruments (layers); the first is the drum of the model.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import * as F from './alesis-strike-files.js';
import * as P from './alesis-strike-params.js';

const FAMILY = 'alesis-strike';
// the folders a drum's name belongs to: tried in order; the second list for electronic drums
const WORDS = [[/hat|\b(hh|ch|oh|ph|chh|ohh|phh)\b/i, ['HiHats'], ['Elec HiHats']], [/china|splash/i, ['Chinas&Splashes']], [/crash|cym|\bcc\b/i, ['Crashes'], ['Elec Cymbals']], [/ride|\brc\b/i, ['Rides'], ['Elec Cymbals']],
  [/clap/i, ['Claps']], [/snare|snr|\bsd\b|rim|stick/i, ['Snares'], ['Elec Snares']], [/tom|\b(lt|mt|ht)\b/i, ['Toms'], ['Elec Toms']], [/kick|kik|\bbd\b|bass ?dr/i, ['Kicks'], ['Elec Kicks']],
  [/tabla|djembe|udu|talking|doumbek|cajon/i, ['Perc Ethnic']], [/marimba|xylo|vib|tymp|timp|orch|glock/i, ['Perc Orchestral', 'Melodic']], [/conga|bongo|timb|cuica|shak|tamb|cowbell|agogo|clave|guiro|cabasa|marac|triang|block|perc|whistle|bell/i, ['Perc Latin', 'Perc'], ['Elec Perc', 'Perc Latin']], [/fx|noise|scratch|snap|voc|zap/i, ['SFX']]];
const ELECTRONIC = /808|909|elec|synth|analog|\btr\b|techno|house|rave|dance/i;
const poolOf = (t) => { const w = WORDS.find(([re]) => re.test(t)); return w ? (ELECTRONIC.test(t) && w[2]) || w[1] : null; };
// the note each pad stands on in General MIDI terms, then notes it also takes: the pads' own notes first
const WANT = [[36, 35], [35], [38, 40], [37, 39], [50, 48], [], [47, 45], [], [43, 41], [], [41, 58], [], [46], [42], [44], [49], [57], [55], [52], [], [], [53], [51], [59]];

export function kitToCommon(d) {
  const notes = [];
  F.PAD_LIST.forEach(([, label], p) => {
    const l = F.hasLayer(d, p, 0) ? 0 : 1, path = F.instrumentAt(d, p, l), a = F.layerAt(p, l), s = (o) => (d[a + o] << 24) >> 24;
    if (!path || !d[a + 2]) return;
    notes.push({ note: d[F.padAt(p) + 0x34], label, name: path.split('/').pop(), sound: path.replace('/', ' '), level: d[a + 2] / 99, pan: s(3) / 50, coarse: s(7), fine: s(8), muteGroup: d[F.padAt(p) + 0x31] });
  });
  const kit = Uint8Array.from(d); kit[0] = 0;
  return { model: COMMON_MODEL, kind: 'rhythm', name: F.kitName(d), notes, extra: { family: FAMILY, model: FAMILY, kit: toBase64(F.writeKit(d)), match: hashBytes(kit.subarray(F.AT)) } };
}

/** The instrument a name asks for: { path, exact }, or null. */
export function findInstrument(name, sound = '') {
  const t = String(name).trim().toLowerCase(), all = P.byFolder(), hits = all.flatMap(([f, l]) => l.filter(([, n]) => n.toLowerCase() === t).map(([, n]) => [f, n]));
  if (hits.length) { const [f, n] = hits.find(([x]) => String(sound).startsWith(`${x} `)) ?? hits[0]; return { path: `${f}/${n}`, exact: true }; }
  const folders = poolOf(`${name} ${sound}`), pool = all.filter(([f]) => !folders || folders.includes(f)).flatMap(([f, l]) => l.map(([, n]) => [f, n])), i = nearestName(name, pool.map(([, n]) => n));
  if (i >= 0) return { path: pool[i].join('/'), exact: false };
  return folders && pool.length ? { path: pool[0].join('/'), exact: false } : null;
}

export function kitFromCommon(c, base) {
  const r = emptyReport(), pad = base?.length === F.KIT ? base[0] : 0;
  if (c?.extra?.family === FAMILY && c.extra.kit) { const d = F.readKit(fromBase64(c.extra.kit), c.name || 'Kit'); d[0] = pad; r.mapped.push('the whole kit'); return { data: d, report: r }; }
  const d = F.makeKit(String(c?.name ?? 'Kit').replace(/[^ -~]/g, ' ')), used = new Set(), notes = (c?.notes ?? []).filter((x) => typeof x?.note === 'number');
  d[0] = pad;
  let exact = 0, near = 0, none = 0;
  const put = (p, x) => {
    used.add(x);
    const hit = findInstrument(String(x.name || x.sound || x.label || x.wave || '').replace(/^(rom|sample):/, ''), x.sound || '');
    if (!hit) { none++; return; }
    if (hit.exact) exact++; else near++;
    const a = F.layerAt(p, 0); F.setInstrument(d, p, 0, hit.path);
    if (typeof x.level === 'number') d[a + 2] = clamp(x.level * 99, 0, 99);
    if (typeof x.pan === 'number') d[a + 3] = clamp(x.pan * 50, -50, 50) & 255;
    const semis = (x.coarse || 0) + (x.fine || 0) / 100, whole = clamp(semis, -12, 12);
    if (Math.abs(semis) > 12.5) r.approximated.push('tunings beyond an octave');
    d[a + 7] = whole & 255; d[a + 8] = clamp((semis - whole) * 100, -50, 50) & 255;
    const g = x.muteGroup || 0;
    if (g > 9) r.dropped.push(`mute group ${g} (a kit has nine)`); else d[F.padAt(p) + 0x31] = g;
  };
  WANT.forEach((want, p) => { const x = want.map((n) => notes.find((y) => y.note === n && !used.has(y))).find(Boolean); if (x) put(p, x); });
  F.PAD_LIST.forEach(([, , n], p) => { if (F.hasLayer(d, p, 0)) return; const x = notes.find((y) => y.note === n && !used.has(y)); if (x) put(p, x); });
  if (exact) r.mapped.push(`${exact} instrument(s) by name`);
  if (near) r.approximated.push(`${near} instrument(s) by the nearest name or kind: listen and choose`);
  if (none) r.dropped.push(`${none} drum(s) with no instrument like it`);
  if (exact + near) r.mapped.push('level, pan, tuning and mute group of each pad');
  const left = notes.filter((x) => !used.has(x)).map((x) => x.note);
  if (left.length) r.dropped.push(`note(s) ${left.join(', ')}: no pad of the kit stands for them`);
  return { data: d, report: tidy(r) };
}
