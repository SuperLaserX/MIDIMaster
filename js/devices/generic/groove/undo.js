// Undo and Redo of a groove page (Pattern, Song): the steps of history.js over the page's model in place of bytes.
// The model is never changed in place (every edit makes a new one that shares what did not change), so a step is a
// reference, not a copy; a long song keeps fewer steps.
//
//   const U = modelUndo({ keep, id, same, get, put, size, busy })
//     keep   an object of the session that holds the steps while other pages are shown
//     id()   the slot shown; same(a, b): the same model?; get(): the model shown
//     put(model)   show this model (a step of undo or redo): kept or marked not sent as an edit is
//     size(model)  how many events it holds;  busy(): no undo now (a recording runs)
//   U.el           the two buttons;  U.paint() after the page changed
//   U.open(fresh)  a slot was opened: its steps are kept when it still holds what the last step left
//   U.mark(group)  before an edit. group: edits of one group are one step (a drag, a take); null: a step of its own
//   U.turn()       the group of the press or key that is going on
//
// watchUndo: for a page whose data other code changes too; stateUndo: for a page beside the shared Pattern and Song pages.

import { h } from '../../../core/ui/dom.js';
import { icon } from '../../../core/ui/icons.js';
import { history } from '../history.js';

const EVENTS = 400000; // the events all steps of a slot may name together
const SLOTS = 8; // slots whose steps are kept
const MAC = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform || '');
const WHEEL = 700; // ms: a longer pause makes the next turn of the wheel a step of its own

export const stepsFor = (events) => Math.max(5, Math.min(100, Math.floor(EVENTS / Math.max(1, events))));

export function modelUndo({ keep, id, same, get, put, size, busy = () => false }) {
  const slots = (keep.undo ??= new Map()); // id -> { H, last }
  let S = null;
  const mod = MAC ? 'Cmd' : 'Ctrl';
  const undoBtn = h('button.btn.small.ghost', { type: 'button', title: `Take the last change back (${mod}+Z)`, onclick: () => go('undo') }, icon('rotate-right', { cls: 'flip-x' }), 'Undo');
  const redoBtn = h('button.btn.small.ghost', { type: 'button', title: `Make the change again (${mod}+Y)`, onclick: () => go('redo') }, icon('rotate-right'), 'Redo');
  const el = h('div.groove-undo', { role: 'group', 'aria-label': 'Undo and redo' }, undoBtn, redoBtn);

  function paint() {
    const at = globalThis.document?.activeElement;
    undoBtn.disabled = !S?.H.canUndo; redoBtn.disabled = !S?.H.canRedo;
    // the button pressed went dark: the other one takes the focus
    if ((at === undoBtn || at === redoBtn) && at.disabled) [undoBtn, redoBtn].find((b) => !b.disabled)?.focus?.({ preventScroll: true });
  }
  function open(model) {
    const k = id();
    S = slots.get(k) ?? null;
    const last = S?.last;
    if (!S || !same(last, model)) S = { H: history((m) => stepsFor(size(m)), (m) => m), last: model };
    S.last = model;
    slots.delete(k); slots.set(k, S); // (the newest last)
    while (slots.size > SLOTS) slots.delete(slots.keys().next().value);
    paint();
    return S.H.canUndo || S.H.canRedo ? last : null; // (the model its steps were left with)
  }
  function go(which) {
    if (!S || busy()) return;
    const x = S.H[which](get()), at = globalThis.document?.activeElement, had = at && (at === undoBtn || at === redoBtn) ? at : null;
    if (x) { put(x); S.last = x; }
    paint();
    // a page that is drawn again takes the focus off the button
    if (had && globalThis.document.activeElement !== had) [had, undoBtn, redoBtn].find((b) => !b.disabled)?.focus?.({ preventScroll: true });
  }

  // one press of the pointer (with its drag and its click), one key (with its repeats) or one turn of the wheel is one step
  let turn = 0, pressed = false, wheelAt = -Infinity;
  const doc = globalThis.document;
  const press = () => { turn++; pressed = true; };
  const click = () => { if (!pressed) turn++; pressed = false; }; // (a click without a press: a key or a screen reader)
  const wheel = (e) => { const t = e.timeStamp ?? 0; if (t - wheelAt > WHEEL) turn++; wheelAt = t; };
  const stroke = (e) => { if (!e.repeat) turn++; }; // (before the editor under the focus takes the key)
  function key(e) {
    const k = String(e.key || '').toLowerCase();
    if (!(e.ctrlKey || e.metaKey) || e.altKey || (k !== 'z' && k !== 'y') || e.defaultPrevented) return;
    const t = e.target;
    const textBox = t?.isContentEditable || /^textarea$/i.test(t?.tagName || '') || (/^input$/i.test(t?.tagName || '') && !/^(range|checkbox|radio|button)$/i.test(t.type || ''));
    if (textBox || doc.querySelector?.('wa-dialog[open], dialog[open]')) return;
    e.preventDefault?.();
    go(k === 'z' && !e.shiftKey ? 'undo' : 'redo');
  }
  const heard = [['pointerdown', press, true], ['click', click, true], ['wheel', wheel, { capture: true, passive: true }], ['keydown', stroke, true], ['keydown', key, false]];
  for (const [name, f, opts] of heard) doc?.addEventListener?.(name, f, opts);
  paint();
  return {
    el, open, paint, undo: () => go('undo'), redo: () => go('redo'), turn: () => `turn ${turn}`,
    mark(group = null) { if (!S) return; S.H.mark(get(), group, 0); },
    /** After the edit: the model as it is now. */
    done(model) { if (S) S.last = model; paint(); },
    get canUndo() { return !!S?.H.canUndo; }, get canRedo() { return !!S?.H.canRedo; },
    destroy() { for (const [name, f, opts] of heard) doc?.removeEventListener?.(name, f, opts); },
  };
}

/** The same bytes (null: nothing there). */
export const sameBytes = (a, b) => a === b || (!!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]));

/**
 * Undo of data that is looked at after each change, in place of a call before it. read(): the data as it is now, a copy or
 * something that is never changed in place; write(data): an undo or redo puts it back. The page calls changed() after every
 * change, whoever made it: its own edits, a read from the unit, a file. carry(last, now): a slot is opened again with its
 * steps: what the model as it was left knew besides its data.
 */
export function watchUndo({ keep, id, read, write, same, size, busy, carry }) {
  let now = null;
  const U = modelUndo({ keep, id, same, size, busy, get: () => now, put: (x) => { const was = now; now = x; write(x, was); } });
  return {
    el: U.el, undo: U.undo, redo: U.redo, destroy: U.destroy,
    open() { now = read(); const last = U.open(now); if (last && now) carry?.(last, now); },
    changed() { const next = read(); if (same(now, next)) return; U.mark(U.turn()); now = next; U.done(now); },
    get canUndo() { return U.canUndo; }, get canRedo() { return U.canRedo; },
  };
}

/**
 * Undo of a set that a page holds in S until it is saved as a file (the samples of a card file). keys: the fields of S that
 * are the set: every edit gives them a new value, never a change in place. S.changed: the set is not as saved.
 * show(): draws the page after an undo; it calls changed(), as after every edit. bytes(set): what a step may hold.
 */
export function setUndo(S, { keys, bytes, busy, show }) {
  const read = () => Object.fromEntries(keys.map((k) => [k, S[k]])), same = (a, b) => !!a && !!b && keys.every((k) => a[k] === b[k]);
  if (S.saved === undefined) S.saved = S.changed ? null : read();
  const U = watchUndo({ keep: S, id: () => 0, read, same, busy, size: (x) => bytes(x) / 2000, write: (x) => { Object.assign(S, x); S.changed = !same(x, S.saved); show(); } });
  U.open();
  return {
    el: U.el, undo: U.undo, redo: U.redo, destroy: U.destroy, changed: U.changed,
    /** The set is in a file now. */
    saved() { S.saved = read(); S.changed = false; },
    /** Another set is open: no way back to the one before (it can be large). file: as it is in a file. */
    fresh(file) { S.undo.clear(); S.saved = file ? read() : null; S.changed = !file; U.open(); },
    get used() { return U.canUndo || U.canRedo; },
  };
}

/**
 * Undo for a page of a device's own that edits the pattern or the song of the shared pages (g.grooveState.pattern /
 * .song): with their id and same() the steps go on from page to page. state[key]: the model; state.sent: as read or sent.
 */
export function stateUndo(state, key, { id, same, size, show }) {
  const hold = (x) => { state[key] = x; state.dirty = x !== state.sent; };
  const U = modelUndo({ keep: state, id, same, size, get: () => state[key], put: (x) => { const was = state[key]; hold(x); show(x, was); } });
  if (!state.dirty) state.sent = state[key];
  U.open(state[key]);
  return {
    el: U.el, destroy: U.destroy, undo: U.undo, redo: U.redo,
    /** An edit: one press or key is one step. */
    edit(x) { U.mark(U.turn()); hold(x); U.done(x); },
    /** What belongs to the last edit and came later: no step of its own. */
    amend(x) { hold(x); U.done(x); },
    /** Read from the unit: a step when it replaces edits. */
    read(x) { const over = state.dirty || U.canUndo; if (over) U.mark(); state[key] = state.sent = x; state.dirty = false; if (over) U.done(x); else U.open(x); },
    /** Another slot is open. */
    open(x) { state[key] = state.sent = x; state.dirty = false; U.open(x); },
    /** The unit has `x` now (the model may have changed while it was sent). */
    sent(x) { state.sent = x; state.dirty = state[key] !== x; },
    get canUndo() { return U.canUndo; }, get canRedo() { return U.canRedo; },
  };
}
