// Roland TD-10 kits and percussion groups <-> the shared model: roland-td-early-translate.js with the places of this unit.
import { clamp } from './translate-helpers.js';
import { tdTranslate } from './roland-td-early-translate.js';
import { upTo } from './roland-td-early-model.js';
import * as P from './roland-td10-model.js';

const { SOUNDS, I, OFF } = P;
const panOf = (v) => (v - 15) / 15, panTo = (v) => clamp(15 + v * 15, 0, 30), midi = (v) => clamp(v * 127, 0, 127), instOf = (n) => (n >= OFF ? null : n);

export const kit = tdTranslate({
  id: 'roland-td-10', what: 'kit', size: P.M.objects.kit.size, first: P.firstKit, names: I.names, forNote: P.forNote, nameOf: P.name.get, setName: P.name.put,
  places: SOUNDS.map((s) => ({ label: s.label, note: (d) => d[s.at + 10] })), byNote: { ...Object.fromEntries(P.PAD_NOTES.map((n, i) => [n, i])), 37: 3, 42: 12, 59: 19 }, spare: [20, 22, 21, 23, 3, 5, 7, 9, 11, 13, 15, 17, 19],
  get: (d, i) => { const s = SOUNDS[i]; return { inst: instOf(P.wide(d, s.at)), level: d[s.at + 9] / 127, pan: panOf(d[P.padAt(s.pad) + 0x1e]), send: d[s.at + 11] / 127 }; },
  set: (d, i, x) => {
    const s = SOUNDS[i], home = P.homeOf(x.inst);
    // an electronic instrument sounds only on the head of its own input; elsewhere the plain one for the note
    P.soundParam(i, '0').set(d, home === null || (home === s.pad && !s.rim) ? x.inst : P.forNote(x.note)); d[s.at + 10] = x.note;
    if (x.level !== undefined) d[s.at + 9] = midi(x.level);
    if (x.pan !== undefined) d[P.padAt(s.pad) + 0x1e] = panTo(x.pan);
    if (x.send !== undefined) d[s.at + 11] = midi(x.send);
  },
  off: (d, i) => P.putWide(d, SOUNDS[i].at, OFF), reverb: (d) => (d[0x17] ? d[0x12] / 127 : null),
});
const NOTES = upTo(P.HIGH - P.LOW + 1).map((i) => P.LOW + i);
export const perc = tdTranslate({
  id: 'roland-td-10', what: 'percussion group', size: P.M.objects.perc.size, first: P.firstPerc, names: I.names, forNote: P.forNote, nameOf: () => 'Percussion group',
  places: NOTES.map((n) => ({ label: `Note ${n}`, note: () => n })), byNote: Object.fromEntries(NOTES.map((n, i) => [n, i])), spare: [],
  get: (d, i) => { const at = i * P.PERC; return { inst: instOf(P.wide(d, at)), level: d[at + 8] / 127, pan: panOf(d[at + 9]), send: d[at + 11] / 127 }; },
  set: (d, i, x) => {
    const at = i * P.PERC; P.putWide(d, at, P.homeOf(x.inst) === null ? x.inst : P.forNote(x.note));
    if (x.level !== undefined) d[at + 8] = midi(x.level);
    if (x.pan !== undefined) d[at + 9] = panTo(x.pan);
    if (x.send !== undefined) d[at + 11] = midi(x.send);
  },
  off: (d, i) => P.putWide(d, i * P.PERC, OFF),
});
