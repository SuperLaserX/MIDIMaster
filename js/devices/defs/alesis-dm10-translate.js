// Alesis DM10 kits <-> the shared model (core/mainlib/common.js): a kit is a rhythm set of its 56 drum pads by the notes they
// answer to. A drum of another unit is found by its name among the 1080 instruments, else by the nearest name in the category
// its name belongs to. Each pad has two instruments (layers); the first is the drum of the model.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import { INSTRUMENTS, INSTRUMENT_CATEGORY, CATEGORIES, PADS, PAD_NOTES } from './alesis-dm10-data.js';
import * as P from './alesis-dm10-params.js';
import { KIT_FILE, NAME } from './alesis-dm10-memory.js';

const FAMILY = 'alesis-dm10', DRUMS = P.ACCOMP;
const CAT = Array.from(INSTRUMENT_CATEGORY, (c) => c.charCodeAt(0) - 65);
const cat = (name) => CATEGORIES.indexOf(name);
// the category a drum's name belongs to: tried in order
const WORDS = [['HI-HATS', /hat|\b(hh|ch|oh|ph|chh|ohh|phh)\b/i], ['CHINA', /china/i], ['CRASH', /crash|splash|cym|\bcc\b/i], ['RIDE', /ride|\brc\b/i], ['SNARES', /snare|snr|\bsd\b|rim|stick/i], ['TOMS', /tom|\b(lt|mt|ht)\b/i], ['KICKS', /kick|kik|\bbd\b|bass ?dr/i],
  ['ELECTRC PERC', /clap|808|909|zap/i], ['ORCH PERC', /marimba|xylo|vib|tymp|timp|orch/i], ['ETHNIC PERC', /tabla|djembe|udu|talking|doumbek/i], ['LATIN PERC', /conga|bongo|timb|cuica|shak|tamb|cowbell|agogo|clave|guiro|cabasa|marac|triang|block|perc|whistle|bell/i], ['FX/OTHER', /fx|noise|scratch|snap|voc/i]];
const ELECTRONIC = /808|909|elec|synth|analog|\btr\b|techno|house|rave|dance/i;
const SAME = { KICKS: 'ELECTRC KICK', SNARES: 'ELECTRC SNR', TOMS: 'ELECTRC TOMS' };
const poolOf = (name) => { const w = WORDS.find(([, re]) => re.test(name))?.[0]; return w === undefined ? null : cat(SAME[w] && ELECTRONIC.test(name) ? SAME[w] : w); };
// General MIDI notes that a pad takes when nothing has its own note
const ALSO = { 0: [36, 35], 1: [35], 2: [38, 40], 3: [37], 4: [50, 48], 6: [47, 45], 8: [43, 41], 10: [46, 42, 44], 11: [49, 57, 55, 52], 12: [51, 53], 13: [39, 54], 15: [56, 60], 17: [62, 63], 19: [57, 49, 55] };

export function kitToCommon(d) {
  const notes = [];
  for (let p = 0; p < DRUMS; p++) {
    const a = P.layerAt(p, 0), b = P.layerAt(p, 1), i = P.instrumentAt(d, a), j = P.instrumentAt(d, b), at = i >= 0 ? a : b, k = i >= 0 ? i : j;
    if (k < 0 || !d[at + 2]) continue;
    const s = (o) => (d[at + o] << 24) >> 24;
    notes.push({ note: PAD_NOTES[p], label: PADS[p], name: INSTRUMENTS[k], sound: `${CATEGORIES[CAT[k]]} ${INSTRUMENTS[k]}`, level: d[at + 2] / 99, pan: s(3) / 50, coarse: s(7), fine: s(8), muteGroup: d[P.padAt(p) + 0x25] });
  }
  const file = P.kitFile(d);
  return { model: COMMON_MODEL, kind: 'rhythm', name: P.kitName(d), notes, extra: { family: FAMILY, model: FAMILY, kit: toBase64(file), match: hashBytes(file.subarray(1 + NAME)) } };
}

/** The instrument a name asks for: { i, exact }, or null. */
export function findInstrument(name, sound = '') {
  const t = String(name).trim().toLowerCase(), same = INSTRUMENTS.map((x, i) => [x.toLowerCase(), i]).filter(([x]) => x === t).map(([, i]) => i);
  if (same.length) { const c = CATEGORIES.findIndex((x) => String(sound).startsWith(`${x} `)); return { i: same.find((i) => CAT[i] === c) ?? same[0], exact: true }; }
  const c = poolOf(`${name} ${sound}`), pool = INSTRUMENTS.map((x, i) => i).filter((i) => c === null || CAT[i] === c);
  const n = nearestName(name, pool.map((i) => INSTRUMENTS[i]));
  if (n >= 0) return { i: pool[n], exact: false };
  return c === null ? null : { i: pool[0], exact: false };
}

export function kitFromCommon(c, base) {
  const r = emptyReport(), slot = base?.length === P.KIT_OBJ ? base[P.SLOT] : P.NONE, pad = base?.length === P.KIT_OBJ ? base[P.PAD] : 0;
  if (c?.extra?.family === FAMILY && c.extra.kit) { const f = fromBase64(c.extra.kit); if (f.length === KIT_FILE) { r.mapped.push('the whole kit'); return { data: P.kitObject(f, slot, pad), report: r }; } }
  const d = P.kitObject(P.makeKit(String(c?.name ?? 'Kit'), {}), slot, pad);
  const notes = (c?.notes ?? []).filter((x) => typeof x?.note === 'number'), used = new Set();
  let exact = 0, near = 0, none = 0;
  const put = (p, x) => {
    used.add(x);
    const hit = findInstrument(String(x.name || x.sound || x.label || x.wave || '').replace(/^(rom|sample):/, ''), x.sound || '');
    if (!hit) { none++; return; }
    if (hit.exact) exact++; else near++;
    const a = P.layerAt(p, 0);
    P.loadInstrument(d, a, hit.i);
    if (typeof x.level === 'number') d[a + 2] = clamp(x.level * 99, 0, 99);
    if (typeof x.pan === 'number') d[a + 3] = clamp(x.pan * 50, -50, 50) & 255;
    const semis = (x.coarse || 0) + (x.fine || 0) / 100, whole = clamp(semis, -12, 12);
    if (Math.abs(semis) > 12.5) r.approximated.push('tunings beyond an octave');
    d[a + 7] = whole & 255; d[a + 8] = clamp((semis - whole) * 100, -50, 50) & 255;
    const g = x.muteGroup || 0;
    if (g > 9) r.dropped.push(`mute group ${g} (a kit has nine)`); else d[P.padAt(p) + 0x25] = g;
  };
  // the pads the unit is played with first, then every note a pad of its own
  for (let p = 0; p < DRUMS; p++) { const x = notes.find((y) => y.note === PAD_NOTES[p] && !used.has(y)); if (x) put(p, x); }
  for (const [p, want] of Object.entries(ALSO)) { if (P.instrumentAt(d, P.layerAt(Number(p), 0)) >= 0) continue; const x = want.map((n) => notes.find((y) => y.note === n)).find(Boolean); if (x) put(Number(p), x); }
  if (exact) r.mapped.push(`${exact} instrument(s) by name`);
  if (near) r.approximated.push(`${near} instrument(s) by the nearest name or kind: listen and choose`);
  if (none) r.dropped.push(`${none} drum(s) with no instrument like it`);
  if (exact + near) r.mapped.push('level, pan, tuning and mute group of each pad');
  const left = notes.filter((x) => !used.has(x)).map((x) => x.note);
  if (left.length) r.dropped.push(`note(s) ${left.join(', ')}: no pad of the DM10 answers to them`);
  return { data: d, report: tidy(r) };
}
