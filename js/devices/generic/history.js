// Undo, redo and "as read" of an editor object's data: whole copies of its bytes (objects of a few kilobytes).
// history(limit, copy): limit is a number, or (data) -> number; copy(data): another kind of data (groove/undo.js: a
// pattern model that is never changed in place is its own copy).
//
//   const H = history();
//   H.reset(data)            read from the unit (or another place chosen): the new starting point
//   H.mark(data, key, now)   before a change: keeps a copy, unless the same control is still being moved
//   H.hold(on)               the pointer is down (a handle, a dial): all changes until it is up are one step, however
//                            long it takes and whatever settings they are
//   H.undo(data) / H.redo(data) -> the data to go to, or null;  H.original(): the data as read, or null
export const PAUSE = 700; // ms: a longer pause makes the next move of the same control a step of its own

export function history(limit = 100, copy = (d) => Uint8Array.from(d)) {
  let back = []; let forward = []; let first = null; let key = null; let at = 0; let held = false; let begun = false;
  const most = (d) => (typeof limit === 'function' ? limit(d) : limit);
  const step = (from, to) => (d) => { const x = from().pop(); if (!x) return null; to().push(copy(d)); key = null; begun = false; return x; };
  return {
    reset(d) { back = []; forward = []; first = copy(d); key = null; },
    mark(d, k = null, now = 0) {
      forward = [];
      if (held ? !begun : k === null || k !== key || now - at > PAUSE) { back.push(copy(d)); const n = most(d); while (back.length > n) back.shift(); }
      key = held ? null : k; at = now; begun = held;
    },
    hold(on) { held = !!on; begun = false; key = null; },
    undo: step(() => back, () => forward), redo: step(() => forward, () => back),
    original: () => first,
    get canUndo() { return back.length > 0; }, get canRedo() { return forward.length > 0; },
  };
}
