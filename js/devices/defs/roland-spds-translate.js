// Roland SPD-S patches <-> the shared model (core/mainlib/common.js). A patch is its pads as rhythm notes: note, level, pan. The waves are numbers in the
// unit's own memory, so only another SPD-S with the same waves plays the same sounds: every byte travels in `extra`. From another unit the pads
// take the notes, levels and pans; their waves stay as they were.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, tidy } from './translate-helpers.js';
import { PATCH, PADS, D, TYPE_AT, padAt, nameOf, putName, firstPatch, waveText } from './roland-spds-model.js';

const FAMILY = 'roland-spds';
const num = (v) => typeof v === 'number' && Number.isFinite(v), s8 = (v) => (v << 24) >> 24;
const KINDS = { reverb: [0, 1], delay: [2, 3, 4], chorus: [5], phaser: [6], flanger: [7, 8] };

export function toCommon(d) {
  const notes = PADS.flatMap((label, p) => {
    const o = padAt(p), note = s8(d[o + 14]), wave = (d[o] << 8) | d[o + 1], pan = s8(d[o + 3]);
    return note < 0 || !wave ? [] : [{ note, label, name: `Wave ${waveText(wave)}`, level: d[o + 2] / 127, pan: pan > 15 ? 0 : pan / 15 }];
  });
  const kind = PADS.some((_, p) => d[padAt(p) + 11]) && Object.keys(KINDS).find((k) => KINDS[k].includes(d[TYPE_AT]));
  return { model: COMMON_MODEL, kind: 'rhythm', name: nameOf(d), notes, effects: kind ? { [kind]: { type: D.EFFECT_NAMES[d[TYPE_AT]] } } : {}, extra: { family: FAMILY, model: FAMILY, what: 'patch', data: toBase64(d), match: hashBytes(d) } };
}

/** Where the notes of a General MIDI drum kit go: hi-hat, crash and ride on top, toms and snare in the middle, the kick below; the rest in turn. */
const PLACE = { 42: 0, 46: 1, 49: 2, 51: 3, 38: 4, 48: 5, 45: 6, 36: 7, 41: 8, 37: 9, 39: 10 };
export function fromCommon(c, base) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.what === 'patch' ? fromBase64(c.extra.data) : null;
  if (mine?.length === PATCH) { r.mapped.push('the whole patch: it plays the waves with the same numbers'); return { data: mine, report: r }; }
  const d = Uint8Array.from(base?.length === PATCH ? base : firstPatch()), notes = (c?.notes ?? []).filter((n) => num(n?.note) && n.note >= 0 && n.note < 128);
  if (c?.name) putName(d, c.name);
  const taken = new Map(), rest = [];
  for (const n of notes) { const p = PLACE[n.note]; if (p !== undefined && !taken.has(p)) taken.set(p, n); else rest.push(n); }
  for (let p = 0; p < PADS.length && rest.length; p++) if (!taken.has(p)) taken.set(p, rest.shift());
  for (const [p, n] of taken) {
    const o = padAt(p);
    d[o + 14] = n.note;
    if (num(n.level)) d[o + 2] = clamp(n.level * 127, 0, 127);
    if (num(n.pan)) d[o + 3] = clamp(n.pan * 15, -15, 15) & 255;
  }
  if (taken.size) { r.mapped.push(`note, level and pan of ${taken.size} pad(s)`); r.dropped.push('the drum sounds: the SPD-S plays waves of its own memory. Choose one for each pad'); } else r.dropped.push('no drum notes in the source sound');
  if (rest.length) r.dropped.push(`${rest.length} more drum note(s): a patch has ${PADS.length} pads`);
  return { data: d, report: tidy(r) };
}
