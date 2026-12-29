// Yamaha DTX900 kits <-> the shared model (core/mainlib/common.js): the keys of a kit as rhythm notes with voice, level, pan, tuning, sends and alternate group.
// Everything else travels in `extra` for another DTX900.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import * as MAP from './yamaha-dtx900-map.js';
import { F, KEYS, keyAt, noteOf, init, keep, voiceName, FIRST_NOTE, playsOf } from './yamaha-dtx900-params.js';

const FAMILY = 'yamaha-dtx900', num = (v) => typeof v === 'number' && Number.isFinite(v), GROUP = 0x15;
const LIST = Array.from({ length: 13 }, (_, c) => MAP.VOICES[`124.${c}`].map((name, no) => ({ name, bank: [124, c], no })).slice(1)).flat(), NAMES = LIST.map((x) => x.name);
const GM = [[[35, 36], 0], [[37, 38, 39, 40], 2], [[41, 43, 45], 6], [[47, 48, 50], 5], [[42, 44, 46], 8], [[49, 51, 52, 53, 55, 57, 59], 7]]; // note of General MIDI drums -> category
export const voiceForNote = (note) => LIST.find((x) => x.bank[1] === (GM.find(([n]) => n.includes(note))?.[1] ?? 9));
const used = (d, k) => { const at = keyAt(k); return d[at] !== 124 && d[at] !== 120 ? true : d[at + 2] > 0; };
export function toCommon(d) {
  const plays = playsOf(d), notes = Array.from({ length: KEYS }, (_, k) => k).filter((k) => used(d, k)).map((k) => {
    const at = keyAt(k), note = noteOf(k), group = d[at + GROUP];
    return { note, label: plays.get(note)?.[0] ?? '', name: voiceName(d[at], d[at + 1], d[at + 2]), level: d[at + 3] / 127, pan: (d[at + 4] - 64) / 63, coarse: Math.round(((d[at + 10] << 7 | d[at + 11]) - 2400) / 100), fine: (d[at + 10] << 7 | d[at + 11]) - 2400 - 100 * Math.round(((d[at + 10] << 7 | d[at + 11]) - 2400) / 100), sends: { reverb: d[at + 5] / 127, chorus: d[at + 6] / 127 }, ...(group ? { muteGroup: group } : {}) };
  });
  return { model: COMMON_MODEL, kind: 'rhythm', name: F.nameOf('kit')(d), notes, extra: { family: FAMILY, model: FAMILY, what: 'kit', data: toBase64(d), match: hashBytes(d) } };
}
function voiceFor(n) {
  const name = String(n.name || n.sound || n.wave || n.label || '').replace(/^(rom|sample):/, '').replace(/\s+/g, ' ').trim(); if (!name) return [voiceForNote(n.note), false];
  const k = NAMES.findIndex((x) => x.toLowerCase() === name.toLowerCase()); if (k >= 0) return [LIST[k], true];
  const near = nearestName(name, NAMES); return [near >= 0 ? LIST[near] : voiceForNote(n.note), false];
}
export function fromCommon(c, base) {
  const r = emptyReport(), size = F.KIND.kit.size, mine = c?.extra?.family === FAMILY && c.extra.what === 'kit' ? fromBase64(c.extra.data) : null;
  if (mine?.length === size) { r.mapped.push('the whole kit'); return { data: keep('kit', Uint8Array.from(mine)), report: r }; }
  const d = Uint8Array.from(base?.length === size ? base : init('kit')), all = (c?.notes ?? []).filter((n) => num(n?.note)), notes = all.filter((n) => n.note >= FIRST_NOTE && n.note < FIRST_NOTE + KEYS);
  if (c?.name) F.setName('kit')(d, c.name);
  if (!notes.length) { r.dropped.push('no drum notes in the source sound'); return { data: d, report: tidy(r) }; }
  for (let k = 0; k < KEYS; k++) d.set([124, 0, 0], keyAt(k));
  let named = 0;
  for (const n of notes) {
    const at = keyAt(n.note - FIRST_NOTE), [v, exact] = voiceFor(n); if (exact) named++;
    d.set([...v.bank, v.no], at);
    if (num(n.level)) d[at + 3] = clamp(n.level * 127, 0, 127);
    if (num(n.pan)) d[at + 4] = clamp(64 + n.pan * 63, 1, 127);
    const tune = clamp(2400 + 100 * (num(n.coarse) ? n.coarse : 0) + (num(n.fine) ? n.fine : 0), 0, 4800); d[at + 10] = tune >> 7; d[at + 11] = tune & 127;
    if (num(n.sends?.reverb)) d[at + 5] = clamp(n.sends.reverb * 127, 0, 127);
    if (num(n.sends?.chorus)) d[at + 6] = clamp(n.sends.chorus * 127, 0, 127);
    if (num(n.muteGroup)) d[at + GROUP] = clamp(n.muteGroup, 0, 126);
  }
  if (named) r.mapped.push(`${named} voice(s) by name`);
  if (notes.length > named) r.approximated.push(`${notes.length - named} voice(s) by the nearest name or by their note: listen and choose`);
  r.mapped.push('level, pan, tuning, sends and alternate group'); r.dropped.push('filters and envelopes of single drums, effects');
  if (all.length > notes.length) r.dropped.push(`${all.length - notes.length} note(s) outside C#-1 to A#5`);
  return { data: keep('kit', d), report: tidy(r) };
}
