// Undo and Redo of the Drumtraks's and the TOM's Patterns and Songs pages: the program memory as a whole, so a step holds
// what a change moved, wherever it is, and both pages have the same steps (generic/groove/undo.js).
import { toast } from '../../core/ui/dom.js';
import { watchUndo, sameBytes } from '../generic/groove/undo.js';

const WHAT = { patterns: 'Pattern', songs: 'Song' };
/** Where two memories differ: { patterns: [number], songs: [number] }. */
export function changedIn(a, b) {
  return Object.fromEntries(Object.keys(WHAT).map((k) => [k, a[k].flatMap((x, i) => (sameBytes(x.bytes, b[k][i].bytes) ? [] : [i]))]));
}

/** kind: 'patterns' or 'songs', the page; st: its state (n: the number shown, sel: the note picked). mem: { get, set, parse }. */
export function bankUndo(g, kind, st, { get, set, parse }) {
  const U = watchUndo({
    keep: (g.memoryUndo ??= {}), id: () => 'memory', read: get, same: sameBytes, size: (m) => m.length / 2,
    write(m, was) {
      const at = changedIn(parse(was), parse(m)), other = kind === 'patterns' ? 'songs' : 'patterns';
      if (at[kind].length && !at[kind].includes(st.n)) st.n = at[kind][0]; // the change comes into view
      else if (!at[kind].length && at[other].length) toast(`${WHAT[other]} ${String(at[other][0]).padStart(2, '0')} changed. It is on the ${WHAT[other]}s page.`, 'info', 3000);
      if ('sel' in st) st.sel = null;
      set(m);
    },
  });
  U.open();
  return U;
}
