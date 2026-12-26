// One copy of the texts of the definitions. A definition is written part by part, so the wave list of a synthesizer is
// made again for each of its parts, tones and drums: all definitions together held 22 million list entries
// ([value, text]), nearly all of them copies, more than half of their 3.7 GB (2026-12-25; the Head Library and several
// tests load many definitions). shareLists(def) runs once when a definition is loaded (registry.js loadDef):
//   the entries of a list are replaced, in place, by those of the first list that says the same, whoever else holds the
//   list; and p.options points to that first list.
// So an option list and its entries belong to everybody once the definition is loaded: make a new list to change one.

const LISTS = new Map(); // a few values of a list -> the lists that have them
const done = new WeakSet();

const sameList = (a, b) => {
  for (let i = 0; i < a.length; i++) { const x = a[i], y = b[i]; if (x !== y && (x?.length !== 2 || x[0] !== y[0] || x[1] !== y[1])) return false; }
  return true;
};
const isList = (l) => Array.isArray(l) && l.length > 1 && l.every((x) => Array.isArray(x) && x.length === 2);

/** The first list that says the same as `list` (itself when it is the first). */
export function sharedList(list) {
  const n = list.length, a = list[0], b = list[n >> 1], c = list[n - 1], key = `${n}|${a[0]}|${a[1]}|${b[1]}|${c[0]}|${c[1]}`;
  let same = LISTS.get(key);
  if (!same) LISTS.set(key, same = []);
  const first = same.find((x) => x === list || sameList(list, x));
  if (!first) { same.push(list); return list; }
  if (first !== list && !Object.isFrozen(list)) for (let i = 0; i < n; i++) list[i] = first[i];
  return first;
}

export function shareLists(def) {
  if (!def || done.has(def)) return def;
  done.add(def);
  const seen = new Map();
  for (const o of def.objects ?? []) {
    const own = o && Object.getOwnPropertyDescriptor(o, 'params');
    if (!own || !Array.isArray(own.value)) continue; // (a page that builds its settings when it is opened)
    for (const p of own.value) {
      const d = p && Object.getOwnPropertyDescriptor(p, 'options'), l = d?.value;
      if (!l) continue;
      let to = seen.get(l);
      if (!to) seen.set(l, to = isList(l) ? sharedList(l) : l);
      if (to !== l && d.writable) p.options = to;
    }
  }
  return def;
}
