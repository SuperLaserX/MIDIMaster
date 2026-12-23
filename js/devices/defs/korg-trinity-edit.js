// Korg Trinity series: a page's parameters and the unit's changes (41, 53), both ways.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { M, MODE } from './korg-trinity-codec.js';
import * as P from './korg-trinity-params.js';

const LIST = { program: P.PROGRAM_PARAMS, combi: P.COMBI_PARAMS };
const FIRST = { program: 1, combi: 60 }; // the unit's page number of change number 0
export const EDIT_MODE = { program: MODE.programEdit, combi: MODE.combiEdit };

/** [ID, SUB] of parameter p of a program or combination as d holds it, or null: it travels with the whole object. */
export function address(kind, p, d) {
  if (p.page !== undefined) return [p.page - FIRST[kind], p.item];
  const own = p.owner?.(d);
  if (p.pool !== undefined && !own) return null;
  const k = p.pool === undefined ? p.slot : own.k;
  if (p.config) return [p.pool === undefined ? 19 : 9 + own.t, P.CONFIG[p.config] + k];
  if (p.masterItem !== undefined) return [kind === 'program' ? 24 : 49, p.masterItem];
  if (!p.fx) return null;
  const item = p.item(d);
  if (item === null) return null;
  if (p.masterSlot !== undefined) return [(kind === 'program' ? 25 : 50) + p.masterSlot, item];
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
export function applyChange(kind, d, { id, sub, value }) {
  if (kind === 'combi' && id === 1 && sub % 4 < 2) {
    const a = P.partAt(P.LAYOUT.combi, sub >> 2);
    if (sub % 4) d[a] = value & 127; else d[a + 1] = value & 3;
    return true;
  }
  const p = LIST[kind].find((x) => !x.picks && (x.page === undefined || x.page - FIRST[kind] === id) && ((to) => to && to[0] === id && to[1] === sub)(address(kind, x, d)));
  if (!p) return false;
  writeParam(d, p, value);
  return true;
}
const KIT_AT = new Map(P.KIT_PARAMS.filter((p) => p.note !== undefined).map((p) => [`${p.note}:${p.item}`, p]));
export const kitParam = (note, item) => KIT_AT.get(`${note}:${item}`) ?? null;
