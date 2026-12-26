// The search of the front page: which devices fit the text typed, and which of them fits best. It takes a name with or
// without its hyphens and spaces ("rd8", "virus ti2", "sp404mkii"), as the search over everything does (core/ui/palette.js).
// When nothing fits, a word with one wrong, missing or swapped letter still finds its device ("yamha", "oberhiem").

import { plain, queryOf, score } from '../core/ui/palette.js';

/** True when `a` becomes `b`, or the start of `b`, with at most `most` letters changed, added, left out or swapped. */
export function nearly(a, b, most = 1) {
  if (a[0] !== b[0] && a[0] !== b[1] && a[1] !== b[0]) return false;
  let p2 = null, p = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(p[j] + 1, row[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (p2 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], p2[j - 2] + 1);
    }
    if (Math.min(...row) > most) return false;
    p2 = p; p = row;
  }
  return p[b.length] <= most || Math.min(...p.slice(Math.max(0, a.length - 1))) <= most;
}

/**
 * itemOf(d) -> {label, names, words}: what a device is found by (as an item of the palette). The finder:
 * find(devices, text) -> {rank: Map of device -> score, near}: rank null without a text; near: the names are only alike.
 */
export function deviceFinder(itemOf) {
  const items = new Map();
  const item = (d) => { if (!items.has(d)) items.set(d, itemOf(d)); return items.get(d); };
  return function find(devices, text) {
    const query = queryOf(text);
    if (!query.words.length) return { rank: null, near: false };
    const rank = new Map();
    for (const d of devices) { const s = score(item(d), query); if (s) rank.set(d, s); }
    // a model number that names begin with ("S-1"): not every device with these signs somewhere inside its words
    if (/\d/.test(text) && Math.max(0, ...rank.values()) >= 4) for (const [d, s] of rank) if (s < 3) rank.delete(d);
    if (rank.size || !query.words.some((w) => w.length > 3)) return { rank, near: false };
    for (const d of devices) {
      const it = item(d), words = it.near ??= [...new Set(plain(`${it.label} ${(it.names || []).join(' ')}`).split(' '))];
      if (query.words.every((w) => words.some((x) => (w.length > 3 && !/\d/.test(w) ? x.length > 2 && nearly(w, x, w.length > 7 ? 2 : 1) : x.startsWith(w))))) rank.set(d, 1);
    }
    return { rank, near: rank.size > 0 };
  };
}
