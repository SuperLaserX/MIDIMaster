// The edit state of one editor object (UX stage 3, U3): its undo and redo steps, the sound as it was read or loaded,
// and what is known about the unit holding it. One per object on the device context (g.edits[key]), so it lives on
// while other pages are shown. Steps are whole copies of the object's bytes (history.js).
//
// A step comes from what the data is, not from who changed it: look() compares the data with the last look and makes a
// step when it differs. So a control of the page, a mapped controller, an action of the definition and a dial turned
// on the unit all give steps, and nothing has to tell this module first. A change that names its control (key) and
// follows the same control within history.js PAUSE joins that control's step.
//
//   editState(g, obj, data, {fresh}) -> E | null   the state of obj (made at the first call); null: no history
//   look(E, data, key, now) -> bool                 true: the data changed since the last look (a step was made)
//   noteChange(E, data, key, sent, now) -> bool     look(), and what it means for the unit (sent: it was told)
//   noteTold(E, from, to, told)                     an undo / redo / compare step went to the unit ('params' | 'whole'),
//                                                   in part ('part': no message carries the rest) or not at all (false)
//   noteSent(E, data)                               the whole of data was sent;  noteLost(E): a send failed
//   noteLoad(g, key, next, how)                     GenericContext.setObjectData: a whole new sound is an undo step and
//                                                   the new "as read". how: {fromUnit} read from the unit, {unsent}
//                                                   known not to be on the unit (a file), {edit, key, sent} a change
//                                                   made through setObjectData, not a load (a typed name), {kept:
//                                                   {at}} the version kept when the device was left (kept.js)
//   noteDiscard(g, key, init)                       the kept version is given up and nothing is read in its place:
//                                                   default values, and the kept version as the step before
//   noteEdit(g, key, param)                         a parameter set and sent away from the page (GenericContext.setParam)
//   stepBack(E, data) / stepOn(E, data)             the data of the step before / after, or null
//   isChanged(E, data), isUnsent(E, data), chip(E, data, {loaded, readable, tracked}) -> {kind, text}   for the state line
//   chipFor({compare, fromUnit, kept, stored, changed, unsent, loaded, readable}) -> {kind, text}   the same from plain
//                                                   facts (a page that keeps its steps itself: obj.panel)
//   waits(obj), knowsSends(obj)                     changes always wait for a send; the page knows when they went
//
// E: { H (history.js), cur (the data at the last look), base (as read or loaded), fromUnit (the base was read from the
//      unit), unit (the data the unit is known to hold, or null), behind (without `unit`: something was not sent),
//      stored ({label, data} after a Store, until the next change), compare ({edited} while the sound as read is
//      shown), fresh (default values that nobody changed: the first load replaces them without a step), kept ({at}:
//      the sound is the version kept when the device was left, kept.js; until a read, a load or a whole send) }
//
// An object opts out with history: false (its data is not one block of bytes, or its sends have side effects). A
// page of the definition's own (obj.panel) keeps none here: it may keep its own and give the state line its facts
// (panel.state, views/editor.js). An object whose changes wait for a send (notLive) keeps steps as any other: undo,
// redo and compare then change the editor only, and the state line says "not sent" until a send that the page knows
// of (knowsSends).

import { history } from './history.js';

const MAX_BYTES = 1 << 20; // a larger object keeps no steps
const BUDGET = 4 << 20; // bytes of steps kept for one object (8 to 100 steps)

const copy = (d) => Uint8Array.from(d);
const clock = () => (typeof performance !== 'undefined' ? performance.now() : 0);

/** True when a and b hold the same bytes. */
export function sameBytes(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** True when changes of `obj` always wait for a send: notLive as a plain value. (A getter says it by the unit's
 *  state: live changes on or off.) */
export const waits = (obj) => !!obj?.notLive && !Object.getOwnPropertyDescriptor(obj, 'notLive')?.get;

// an action that sends, by its label
const SENDS = /^(Send|Write|Store|Transmit|Upload|Save to (the )?(card|drive)|Save as a file on|Replace (everything|all)|Add to the unit|Put in(to)? )/;
/**
 * Does the page know when the unit got an object whose changes wait for a send? It does for the whole send
 * (sendAll), a slot's Store and an action that says so (action.sends: true, and its run() gives true when it sent).
 * An action that sends by its label and does not say so (no `sends`) makes it unknown: the state line then says
 * "Changed" and never "not sent", because it could not take that back.
 */
export function knowsSends(obj) {
  if (!waits(obj)) return true;
  const acts = obj.actions || [];
  if (acts.some((a) => a.sends === undefined && SENDS.test(a.label || ''))) return false;
  return !!obj.sendAll || !!obj.slots?.store || acts.some((a) => a.sends === true);
}

/** True when the page of `obj` keeps undo steps. */
export const keepsHistory = (obj) => !!obj && obj.history !== false && !obj.panel && !obj.readOnly && !!obj.params?.length;

/** The edit state of `obj` on device context g; made from `data` at the first call. null: this object keeps none. */
export function editState(g, obj, data, { fresh = false } = {}) {
  if (!keepsHistory(obj)) return null;
  const all = (g.edits ??= {});
  if (all[obj.key]) return all[obj.key];
  if (!data || data.length > MAX_BYTES) return null;
  const H = history(Math.max(8, Math.min(100, Math.floor(BUDGET / Math.max(1, data.length)))));
  H.reset(data);
  const fromUnit = !!g.unitHolds?.has(obj.key);
  const kept = (!fromUnit && g.kept?.[obj.key]) || null; // (kept.js: the unit was not told of it in this session)
  all[obj.key] = { H, cur: copy(data), base: copy(data), fromUnit, unit: fromUnit ? copy(data) : null, behind: !!kept, stored: null, compare: null, fresh, kept };
  return all[obj.key];
}

// Compare shows the sound as read; a change or a load made meanwhile goes on from there, and the edited version
// becomes a step of its own (Undo brings it back)
function endCompare(E) {
  if (!E.compare) return;
  E.H.mark(E.compare.edited);
  E.compare = null;
}

/** The data now: a step when it differs from the last look. key: the control that changed it (null: unknown). */
export function look(E, data, key = null, now = clock()) {
  if (sameBytes(E.cur, data)) return false;
  endCompare(E);
  E.H.mark(E.cur, key, now);
  E.cur = copy(data);
  E.stored = null;
  E.fresh = false;
  return true;
}

/** A change made now (look), and the unit: `sent` says that it was told this change. False: nothing changed. */
export function noteChange(E, data, key, sent, now = clock()) {
  const inStep = !!E.unit && sameBytes(E.cur, E.unit); // the unit held what the editor showed before the change
  if (!look(E, data, key, now)) return false;
  if (sent && inStep) E.unit = copy(data);
  else if (!sent && !E.unit) E.behind = true;
  return true;
}

/** A step of undo, redo or compare from `from` to `to`: told 'params' | 'whole' | 'part' | false (not sent). */
export function noteTold(E, from, to, told) {
  if (told === 'whole') { E.unit = copy(to); E.behind = false; return; }
  if (told === 'part') { noteLost(E); return; } // (the unit holds neither the one nor the other now)
  if (told) { if (E.unit && sameBytes(from, E.unit)) E.unit = copy(to); return; }
  if (!E.unit) E.behind = true;
}

/** The whole of `data` went to the unit. */
export function noteSent(E, data) { E.unit = copy(data); E.behind = false; E.kept = null; }
/** A send failed: what the unit holds is not known any more, and something is missing there. */
export function noteLost(E) { E.unit = null; E.behind = true; }

/** GenericContext.setObjectData: `next` replaces the data of `key`. how: {fromUnit} | {unsent} | {edit, key, sent}. */
export function noteLoad(g, key, next, how = null) {
  const edit = !!how?.edit;
  if (how?.fromUnit) (g.unitHolds ??= new Set()).add(key);
  else if (!edit) g.unitHolds?.delete(key);
  if (!edit) { if (how?.kept) (g.kept ??= {})[key] = how.kept; else if (g.kept) delete g.kept[key]; }
  const E = g.edits?.[key];
  if (!E) return;
  const now = clock();
  const before = g.objectData?.[key];
  if (before) look(E, before, null, now); // what was changed in place before this: a step of its own
  if (edit) { noteChange(E, next, how.key || 'edit', !!how.sent, now); return; }
  if (E.fresh) { // default values that nobody changed: nothing to go back to
    if (!E.H.canUndo && !E.H.canRedo) E.H.reset(next); // (steps: a kept version that was discarded stays one, noteDiscard)
    E.cur = copy(next);
  } else if (!sameBytes(E.cur, next)) {
    endCompare(E);
    E.H.mark(E.cur, null, now);
    E.cur = copy(next);
  } else endCompare(E);
  E.stored = null;
  E.fresh = false;
  E.base = copy(next);
  E.fromUnit = !!how?.fromUnit;
  E.kept = (!how?.fromUnit && how?.kept) || null;
  if (how?.fromUnit) { E.unit = copy(next); E.behind = false; } else if (how?.kept) { E.unit = null; E.behind = true; } else if (how?.unsent) { if (!E.unit) E.behind = true; } else { E.unit = null; E.behind = false; } // (else: not known, nothing is said)
}

/**
 * The kept version of `key` is given up (the page's "Discard") where nothing is read in its place: the editor shows
 * default values (`init`) as on a page that was opened first, and the kept version is the step before, so Undo
 * brings it back while the device is open. The caller puts `init` into the editor and takes the key out of the
 * loaded ones.
 */
export function noteDiscard(g, key, init) {
  if (g.kept) delete g.kept[key];
  g.unitHolds?.delete(key);
  const E = g.edits?.[key];
  if (!E) return;
  const before = g.objectData?.[key];
  if (before) look(E, before);
  endCompare(E);
  if (!sameBytes(E.cur, init)) E.H.mark(E.cur);
  E.cur = copy(init);
  E.base = copy(init);
  E.fromUnit = false; E.unit = null; E.behind = false; E.stored = null; E.kept = null;
  E.fresh = true; // (the first read replaces the default values without a step of their own)
}

/** A parameter of `key` was set, and sent, away from its page (a mapped controller, a gallery): a step of that control. */
export function noteEdit(g, key, param, sent = true) {
  const E = g.edits?.[key];
  const d = g.objectData?.[key];
  if (E && d) noteChange(E, d, param, sent);
}

/** The data of the step before (undo), or null. The caller puts it into the editor (and calls noteTold). */
export function stepBack(E, data) {
  look(E, data);
  const x = E.compare ? null : E.H.undo(data);
  if (x) { E.cur = copy(x); E.stored = null; E.fresh = false; }
  return x;
}
/** The data of the step after (redo), or null. */
export function stepOn(E, data) {
  if (look(E, data) || E.compare) return null; // (a change made since then left nothing to do again)
  const x = E.H.redo(data);
  if (x) { E.cur = copy(x); E.stored = null; E.fresh = false; }
  return x;
}

/** True when the sound differs from the one read or loaded (while Compare shows that one: the edited version does). */
export const isChanged = (E, data) => !sameBytes(E.compare ? E.compare.edited : data, E.base);
/** True when the unit is known not to hold `data`. */
export const isUnsent = (E, data) => (E.unit ? !sameBytes(data, E.unit) : E.behind);

/**
 * What the state line says, from plain facts. compare: the sound as read is shown; fromUnit: that sound was read
 * from the unit; stored: the label of the slot it was stored in just now; changed: it differs from the sound as
 * read; unsent: the unit is known not to hold it; loaded: the object was read or loaded in this session; readable:
 * it can be read from the unit; kept: that sound is the version kept when the device was left (kept.js).
 * kind: 'compare' | 'stored' | 'default' | 'read' | 'loaded' | 'kept' | 'unsent' | 'changed'.
 */
export function chipFor({ compare = false, fromUnit = false, kept = false, stored = null, changed = false, unsent = false, loaded = true, readable = true } = {}) {
  if (compare) return { kind: 'compare', text: fromUnit ? 'Compare: as read' : kept ? 'Compare: as kept' : 'Compare: as loaded' };
  if (stored) return { kind: 'stored', text: `Stored in ${stored}` };
  if (changed) return unsent ? { kind: 'unsent', text: 'Changed, not sent' } : { kind: 'changed', text: 'Changed' };
  if (!loaded) return { kind: 'default', text: readable ? 'Not read: default values' : 'Default values' };
  if (kept && !fromUnit) return { kind: 'kept', text: unsent ? 'Kept, not sent' : 'Kept', unsent };
  if (unsent) return { kind: 'unsent', text: fromUnit ? 'As read, not sent' : 'Loaded, not sent' };
  return fromUnit ? { kind: 'read', text: 'As read' } : { kind: 'loaded', text: 'As loaded' };
}
/** What the state line says for edit state E. tracked false: the page does not know when the unit gets this object
 *  (knowsSends), so "not sent" is never said. */
export function chip(E, data, { loaded = true, readable = true, tracked = true } = {}) {
  return chipFor({ compare: !!E.compare, fromUnit: E.fromUnit, kept: !!E.kept, stored: E.stored && sameBytes(E.stored.data, data) ? E.stored.label : null,
    changed: !sameBytes(data, E.base), unsent: tracked && isUnsent(E, data), loaded, readable });
}
