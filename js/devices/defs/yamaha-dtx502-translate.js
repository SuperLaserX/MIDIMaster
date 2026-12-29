// Yamaha DTX502 kits <-> the shared model (core/mainlib/common.js): what the pads play as rhythm notes with voice, level, pan and tuning.
// Everything else travels in `extra` for another DTX502.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import * as MAP from './yamaha-dtx502-map.js';
import { F, init, keep, nameOf, setName, voiceName, playsOf, layerAt, sourceAt, inputAt, readValue, writeValue } from './yamaha-dtx502-params.js';
import { SOURCES, inputOf } from './yamaha-dtx502-labels.js';

const FAMILY = 'yamaha-dtx502', num = (v) => typeof v === 'number' && Number.isFinite(v), TUNE = 240;
const LIST = MAP.VOICES.flatMap((l, cat) => l.map((name, no) => ({ name, cat, no })).slice(1)), NAMES = LIST.map((x) => x.name);
/** The pad (source) that takes a General MIDI drum note, and the category of its voice. */
const GM = [[[36], 15, 0], [[35], 28, 0], [[38], 0, 1], [[40], 1, 1], [[37], 2, 1], [[48, 50], 6, 2], [[45, 47], 7, 2], [[41, 43], 8, 2], [[42], 20, 4], [[46], 17, 4], [[44], 23, 4], [[49], 12, 3], [[57], 13, 3], [[52, 55], 14, 3], [[51], 9, 3], [[59], 10, 3], [[53], 11, 3], [[39], 25, 6], [[54, 56], 26, 5]];
const placeOf = (note) => GM.find(([l]) => l.includes(note));
export function toCommon(d, ctx) {
  const notes = [];
  for (const [note, { texts, first: [s, l] }] of playsOf(d)) {
    const at = layerAt(s, l), cat = d[at], tune = readValue(d, at + 4, 1) - TUNE; if (!d[at + 1]) continue;
    notes.push({ note, label: texts[0], name: voiceName(cat, d[at + 1], ctx), level: d[at + 2] / 127 * d[inputAt(inputOf(s)) + 2] / 127, pan: (d[at + 3] - 64) / 63, coarse: Math.round(tune / 10), fine: 10 * (tune - 10 * Math.round(tune / 10)), sends: { reverb: d[sourceAt(s) + 3] / 127 }, ...(d[sourceAt(s) + 4] ? { muteGroup: d[sourceAt(s) + 4] } : {}) });
  }
  return { model: COMMON_MODEL, kind: 'rhythm', name: nameOf('kit')(d), notes, extra: { family: FAMILY, model: FAMILY, what: 'kit', data: toBase64(d), match: hashBytes(d) } };
}
function voiceFor(n, cat) {
  const name = String(n.name || n.sound || n.wave || n.label || '').replace(/^(rom|sample):/, '').replace(/\s+/g, ' ').trim(), plain = LIST.find((x) => x.cat === cat); if (!name) return [plain, false];
  const k = NAMES.findIndex((x) => x.toLowerCase() === name.toLowerCase()); if (k >= 0) return [LIST[k], true];
  const near = nearestName(name, NAMES); return [near >= 0 ? LIST[near] : plain, false];
}
export function fromCommon(c, base) {
  const r = emptyReport(), size = F.KIND.kit.size, mine = c?.extra?.family === FAMILY && c.extra.what === 'kit' ? fromBase64(c.extra.data) : null;
  if (mine?.length === size) { r.mapped.push('the whole kit'); return { data: keep('kit', Uint8Array.from(mine)), report: r }; }
  const d = Uint8Array.from(base?.length === size ? base : init('kit')), all = (c?.notes ?? []).filter((n) => num(n?.note));
  if (c?.name) setName('kit')(d, c.name);
  if (!all.length) { r.dropped.push('no drum notes in the source sound'); return { data: d, report: tidy(r) }; }
  // A note goes to the pad of its General MIDI drum; the others to the pads that are left.
  const taken = new Set(), left = [], put = [], over = [];
  for (const n of all) { const p = placeOf(n.note); if (p && !taken.has(p[1])) { taken.add(p[1]); put.push([n, p[1], p[2]]); } else left.push(n); }
  const spare = [16, 25, 26, 27, 24, 28, 18, 21].filter((s) => !taken.has(s)); for (const n of left) { const s = spare.shift(); if (s === undefined) over.push(n); else put.push([n, s, placeOf(n.note)?.[2] ?? 5]); }
  for (let s = 0; s < SOURCES.length; s++) { d[sourceAt(s)] = 0; for (const l of [0, 1]) { d[layerAt(s, l)] = 0; d[layerAt(s, l) + 1] = 0; } }
  let named = 0;
  for (const [n, s, cat] of put) {
    const at = layerAt(s, 0), [v, exact] = voiceFor(n, cat); if (exact) named++;
    d[sourceAt(s)] = 1; d[at] = v.cat; d[at + 1] = v.no; d[at + 9] = clamp(n.note, 0, 127); d[inputAt(inputOf(s)) + 2] = 127;
    if (num(n.level)) d[at + 2] = clamp(n.level * 127, 0, 127);
    if (num(n.pan)) d[at + 3] = clamp(64 + n.pan * 63, 0, 127);
    writeValue(d, at + 4, 1, clamp(TUNE + 10 * (num(n.coarse) ? n.coarse : 0) + (num(n.fine) ? n.fine / 10 : 0), 0, 480));
    if (num(n.sends?.reverb)) d[sourceAt(s) + 3] = clamp(n.sends.reverb * 127, 0, 127);
    if (num(n.muteGroup)) d[sourceAt(s) + 4] = clamp(n.muteGroup, 0, 11);
  }
  if (named) r.mapped.push(`${named} voice(s) by name`);
  if (put.length > named) r.approximated.push(`${put.length - named} voice(s) by the nearest name or by their note: listen and choose`);
  r.mapped.push('level, pan, tuning, reverb send and alternate group'); r.dropped.push('filters and envelopes of single drums, effects');
  if (over.length) r.dropped.push(`${over.length} note(s) for which the DTX502 has no pad`);
  return { data: keep('kit', d), report: tidy(r) };
}
