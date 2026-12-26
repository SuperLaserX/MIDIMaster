// The drumlogue and the Head Library: the sound translates as a drum kit (level and pan of its eleven parts).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, tidy } from './translate-helpers.js';
import { gmNoteOf } from '../generic/groove/model.js';
import * as D from './korg-drumlogue-data.js';

const FAMILY = 'korg-drumlogue', { PARTS, AT } = D, at = (p, k) => AT[`${p.key}_${k}`];
// the General MIDI drums that belong to each part
const LIKE = { bd: [35, 36], sd: [38, 40], lt: [41, 43, 45], ht: [47, 48, 50], ch: [42, 44], oh: [46], rs: [37], cp: [39], sp1: [], sp2: [], multi: [] };
export const toCommon = (d) => ({
  model: COMMON_MODEL, kind: 'rhythm', name: `${D.NAME} sound`,
  notes: PARTS.map((p) => ({ note: p.note, label: p.label, name: p.label, level: d[at(p, 'level')] / 127, pan: d[AT.mode] === D.EACH ? clamp((d[at(p, 'pan')] - 64) / 0.63, -100, 100) / 100 : 0 })),
  extra: { family: FAMILY, sound: toBase64(d), match: hashBytes(d) },
});
export function fromCommon(c, base) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.sound ? fromBase64(c.extra.sound) : null; if (D.isSound(mine)) { r.mapped.push('the whole sound'); return { data: mine, report: r, choices: [] }; }
  const d = Uint8Array.from(D.isSound(base) ? base : D.initSound()), free = new Set(PARTS), notes = (c?.notes ?? []).filter((x) => typeof x?.note === 'number'); let used = 0;
  const first = notes.map((n) => { const gm = gmNoteOf([n.name, n.label].filter(Boolean).join(' ')) ?? n.note, p = PARTS.find((x) => LIKE[x.key].includes(gm) && free.has(x)); if (p) free.delete(p); return p; });
  notes.forEach((n, i) => {
    let p = first[i]; if (!p) { p = PARTS.find((x) => free.has(x) && !LIKE[x.key].length); if (!p) return; free.delete(p); } used++;
    if (typeof n.level === 'number') d[at(p, 'level')] = clamp(n.level * 127, 0, 127); if (typeof n.pan === 'number' && d[AT.mode] === D.EACH) d[at(p, 'pan')] = clamp(64 + n.pan * 63, 0, 127);
  });
  if (used) r.approximated.push(`level${d[AT.mode] === D.EACH ? ' and pan' : ''} of ${used} drum${used === 1 ? '' : 's'}, one part each`);
  if (notes.length > used) r.dropped.push(`${notes.length - used} more drum${notes.length - used === 1 ? '' : 's'}`);
  r.dropped.push('the sounds: choose the kit and the samples on the drumlogue'); return { data: d, report: tidy(r), choices: [] };
}
