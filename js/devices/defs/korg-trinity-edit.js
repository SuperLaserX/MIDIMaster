// Korg Trinity series: a page's parameters and the unit's changes (41, 53), both ways.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { M, MODE } from './korg-trinity-codec.js';
import * as P from './korg-trinity-params.js';
import { VOICES } from './korg-trinity-voice.js';

/** The parameters of each kind for a unit (P.series). */
export const listsOf = (S) => ({ program: S.PROGRAM_PARAMS, combi: S.COMBI_PARAMS, solo: VOICES.solo.params, moss: VOICES.moss.params });
const TR = listsOf(P.TR);
const FIRST = { program: 1, solo: 1, moss: 1, combi: 60 }; // the unit's page number of change number 0
export const EDIT_MODE = { program: MODE.programEdit, solo: MODE.programEdit, moss: MODE.programEdit, combi: MODE.combiEdit };
// the pages of the insert slots' settings and of the master effects; a Solo or MOSS program has three slots and no chain switch
const SLOT_PAGE = { program: 19, solo: 0x38, moss: 0x5c };
const MASTER_PAGE = { program: 24, solo: 0x39, moss: 0x5d, combi: 49 };
const CONFIG3 = { size: 0, on: 3, type: 6, pan: 9, width: 12, send1: 15, send2: 18 };

/** [ID, SUB] of parameter p of a program or combination as d holds it, or null: it travels with the whole object. */
export function address(kind, p, d) {
  if (p.page !== undefined) return [p.page - FIRST[kind], p.item];
  const own = p.owner?.(d);
  if (p.pool !== undefined && !own) return null;
  const k = p.pool === undefined ? p.slot : own.k;
  if (p.config) return p.pool === undefined ? [SLOT_PAGE[kind], (kind === 'program' ? P.CONFIG : CONFIG3)[p.config] + k] : [9 + own.t, P.CONFIG[p.config] + k];
  if (p.masterItem !== undefined) return [MASTER_PAGE[kind], p.masterItem];
  if (!p.fx) return null;
  const item = p.item(d);
  if (item === null) return null;
  if (p.masterSlot !== undefined) return [(kind === 'combi' ? 50 : 25) + p.masterSlot, item];
  return [p.pool === undefined ? 20 + k : 17 + 4 * own.t + k, item];
}
/** The change messages for p, or null. */
export function changes(kind, p, d, ch) {
  const mode = EDIT_MODE[kind];
  if (p.picks) return [M.param(ch, mode, 1, 4 * p.part, d[p.offset + 1]), M.param(ch, mode, 1, 4 * p.part + 1, d[p.offset])];
  const to = address(kind, p, d);
  return to && [M.param(ch, mode, to[0], to[1], readParam(d, p))];
}
/** A change message put into d (in place); false when it is not a parameter of this page. */
export function applyChange(kind, d, { id, sub, value }, lists = TR) {
  const same = VOICES[kind]?.alias[`${id}.${sub}`];
  if (same) [id, sub] = same;
  if (kind === 'combi' && id === 1 && sub % 4 < 2) {
    const a = P.partAt(P.LAYOUT.combi, sub >> 2);
    if (sub % 4) d[a] = value & 127; else d[a + 1] = value & 7;
    return true;
  }
  const p = lists[kind].find((x) => !x.picks && (x.page === undefined || x.page - FIRST[kind] === id) && ((to) => to && to[0] === id && to[1] === sub)(address(kind, x, d)));
  if (!p) return false;
  writeParam(d, p, value);
  return true;
}
const KIT_AT = new Map(P.KIT_PARAMS.filter((p) => p.note !== undefined).map((p) => [`${p.note}:${p.item}`, p]));
export const kitParam = (note, item) => KIT_AT.get(`${note}:${item}`) ?? null;
