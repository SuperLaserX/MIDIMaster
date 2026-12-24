// Undo, redo and "as read" of an editor object's data: whole copies of its bytes (objects of a few kilobytes).
//
//   const H = history();
//   H.reset(data)            read from the unit (or another place chosen): the new starting point
//   H.mark(data, key, now)   before a change: keeps a copy, unless the same control is still being moved
//   H.undo(data) / H.redo(data) -> the data to go to, or null;  H.original(): the data as read, or null
export const PAUSE = 700; // ms: a longer pause makes the next move of the same control a step of its own

export function history(limit = 100) {
  let back = []; let forward = []; let first = null; let key = null; let at = 0;
  const copy = (d) => Uint8Array.from(d);
  const step = (from, to) => (d) => { const x = from().pop(); if (!x) return null; to().push(copy(d)); key = null; return x; };
  return {
    reset(d) { back = []; forward = []; first = copy(d); key = null; },
    mark(d, k = null, now = 0) {
      forward = [];
      if (k === null || k !== key || now - at > PAUSE) { back.push(copy(d)); if (back.length > limit) back.shift(); }
      key = k; at = now;
    },
    undo: step(() => back, () => forward), redo: step(() => forward, () => back),
    original: () => first,
    get canUndo() { return back.length > 0; }, get canRedo() { return forward.length > 0; },
  };
}
