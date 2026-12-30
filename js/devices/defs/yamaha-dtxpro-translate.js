// Yamaha DTX-PRO kits <-> the shared model (core/mainlib/common.js): what the pads play as rhythm notes with voice, level, pan and tuning.
// Everything else travels in `extra` for another DTX-PRO.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import * as MAP from './yamaha-dtxpro-map.js';
import { F, init, keep, nameOf, setName, voiceName, playsOf, layerAt, zoneAt, padAt, padOf, readValue, writeValue } from './yamaha-dtxpro-params.js';

const FAMILY = 'yamaha-dtxpro', num = (v) => typeof v === 'number' && Number.isFinite(v), TUNE = 240;
const LIST = MAP.VOICES.flatMap((l, cat) => l.map((name, no) => ({ name, cat, no })).filter((x) => x.no && x.name && !x.name.startsWith('---'))), NAMES = LIST.map((x) => x.name);
/** The zone that takes a General MIDI drum note, and the category of its voice. */
const GM = [[[36], 27, 0], [[35], 29, 0], [[38], 0, 2], [[40], 1, 2], [[37], 2, 2], [[48, 50], 3, 4], [[45, 47], 6, 4], [[41, 43], 9, 4], [[42], 23, 8], [[46], 21, 8], [[44], 25, 8], [[49], 15, 6], [[57], 18, 6], [[52, 55], 16, 6], [[51], 12, 6], [[59], 13, 6], [[53], 14, 6], [[39], 5, 11], [[54, 56], 8, 10]];
const placeOf = (note) => GM.find(([l]) => l.includes(note));
export function toCommon(d, ctx) {
  const notes = [];
  for (const [note, { texts, first: z }] of playsOf(d)) {
    const at = layerAt(z, 0), cat = d[at + 0x10], no = d[at + 0x11], tune = readValue(d, at + 0x14, 1) - TUNE; if (!no) continue;
    notes.push({ note, label: texts[0], name: voiceName(cat, no, ctx), level: d[at + 0x12] / 127 * d[padAt(padOf(z)) + 2] / 127, pan: (d[at + 0x13] - 64) / 63, coarse: Math.round(tune / 10), fine: 10 * (tune - 10 * Math.round(tune / 10)), ...(d[at + 0x19] ? { muteGroup: d[at + 0x19] } : {}) });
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
  // A note goes to the zone of its General MIDI drum; the others to the zones that are left.
  const taken = new Set(), left = [], put = [], over = [];
  for (const n of all) { const p = placeOf(n.note); if (p && !taken.has(p[1])) { taken.add(p[1]); put.push([n, p[1], p[2]]); } else left.push(n); }
  const spare = [30, 31, 32, 11, 5, 8, 29, 4, 7, 10, 26, 19, 17, 20].filter((z) => !taken.has(z)); for (const n of left) { const z = spare.shift(); if (z === undefined) over.push(n); else put.push([n, z, placeOf(n.note)?.[2] ?? 10]); }
  for (let z = 0; z < MAP.ZONES.length; z++) { d[zoneAt(z) + 0xa] = 1; for (let l = 0; l < 4; l++) { const at = layerAt(z, l); d[at + 0x10] = 0; d[at + 0x11] = 0; for (let k = 5; k < 9; k++) d[at + k] = 0; } }
  let named = 0;
  for (const [n, z, cat] of put) {
    const at = layerAt(z, 0), [v, exact] = voiceFor(n, cat); if (exact) named++;
    d[at] = 1; d[at + 0x10] = v.cat; d[at + 0x11] = v.no; d[at + 5] = clamp(n.note, 1, 127); d[padAt(padOf(z)) + 2] = 127;
    if (num(n.level)) d[at + 0x12] = clamp(n.level * 127, 0, 127);
    if (num(n.pan)) d[at + 0x13] = clamp(64 + n.pan * 63, 1, 127);
    writeValue(d, at + 0x14, 1, clamp(TUNE + 10 * (num(n.coarse) ? n.coarse : 0) + (num(n.fine) ? n.fine / 10 : 0), 0, 480));
    if (num(n.muteGroup)) d[at + 0x19] = clamp(n.muteGroup, 0, 96);
  }
  if (named) r.mapped.push(`${named} voice(s) by name`);
  if (put.length > named) r.approximated.push(`${put.length - named} voice(s) by the nearest name or by their note: listen and choose`);
  r.mapped.push('level, pan, tuning and alternate group'); r.dropped.push('filters and envelopes of single drums, effects');
  if (over.length) r.dropped.push(`${over.length} note(s) for which the DTX-PRO has no pad`);
  return { data: keep('kit', d), report: tidy(r) };
}
