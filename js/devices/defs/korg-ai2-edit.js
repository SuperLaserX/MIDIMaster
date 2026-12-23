// Korg X5 family: a page's parameters and the unit's changes (41, 53), both ways.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { M, MODE } from './korg-ai2-codec.js';

/** The mode in which the unit takes changes of each kind. */
export const EDIT_MODE = { program: MODE.programEdit, combi: MODE.combiEdit, multi: MODE.multi, kit: MODE.global };

/** The change message of p, or null: it travels with the whole object. M: the unit's messages. */
export function change(kind, p, d, ch, kit = 0, make = M) {
  if (p.whole) return null;
  const v = readParam(d, p);
  const value = p.message ? p.message(v, d) : v;
  if (p.item !== undefined) return make.kitParam(ch, 60 * kit + p.index, p.item, value);
  return p.no === undefined ? null : make.param(ch, p.no, value);
}
const back = (p, v, d) => (p.received ? p.received(v, d) : !p.message ? v : p.item !== undefined ? (v < 0 ? 31 : v) : v ? 102 - v : 0);

/** A change message put into d (in place); false when it is not a parameter of these pages. */
export function applyChange(kind, params, d, m, kit = 0) {
  const p = m.item !== undefined ? (Math.floor(m.index / 60) === kit ? params.find((x) => x.index === m.index % 60 && x.item === m.item) : null) : params.find((x) => x.no === m.no && !x.dynamic?.(d)?.hidden);
  if (!p) return false;
  writeParam(d, p, back(p, m.value, d));
  return true;
}
