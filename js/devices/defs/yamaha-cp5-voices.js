// The voice numbers of the Yamaha CP5 and CP50. Their Data List names the voices but not the bank and program each one has. It also says which
// voices the 120 preset performances play, so the numbers come out of the user's own unit: a preset read from it gives the number of each voice in it.
// The voices of a category that keep one distance to the list are then known too (docs/devices/yamaha-cp5.md).
import { loadList, saveList } from '../generic/namecache.js';
import { codeOf } from './yamaha-cp5-params.js';

/** id: the unit; list: [[category, [names]]]; presets: 3 x 40 [name, 'voice|voice']. */
export function voiceNumbers({ id, list, presets }) {
  const place = new Map(list.flatMap(([cat, names], c) => names.map((n, i) => [n, { cat, c, i }])));
  let seen = null, all = null, options = null; // seen: numbers read from the unit; all: with the rest of the categories
  const start = () => { if (!seen) { seen = loadList(id, 0, 'voices'); work(); } };
  function work() {
    const by = new Map(); // category -> [[place in the list, number]]
    for (const [code, name] of seen) { const p = place.get(name); if (p) by.set(p.cat, [...(by.get(p.cat) ?? []), [p.i, code]]); }
    all = new Map(seen);
    for (const [cat, rows] of by) {
      const from = rows[0][1] - rows[0][0], names = list.find(([c]) => c === cat)[1];
      if (rows.length < 2 || (from & 127) + names.length > 128 || rows.some(([i, code]) => code - i !== from)) continue;
      names.forEach((n, i) => { if (!all.has(from + i)) all.set(from + i, n); });
    }
    options = [...all].filter(([, n]) => place.has(n)).sort(([, a], [, b]) => { const x = place.get(a), y = place.get(b); return x.c - y.c || x.i - y.i; }).map(([code, n]) => [code, `${place.get(n).cat}: ${n}`]);
  }
  return {
    /** The name of a voice number, or undefined. */
    name: (code) => { start(); return all.get(code); }, options: () => { start(); return options; }, known: () => { start(); return seen.size; },
    /** A preset performance as the unit sent it. bank 0 to 2, i 0 to 39, codes: the numbers of its parts. True when it told something new. */
    learn(bank, i, name, codes) {
      start();
      const row = presets[bank]?.[i];
      if (!row || row[0].trim() !== name.trim()) return false; // another version of the list: nothing to learn
      let news = false;
      row[1].split('|').forEach((voice, p) => { if (seen.get(codes[p]) !== voice) { seen.set(codes[p], voice); news = true; } });
      if (news) { work(); saveList(id, 0, 'voices', seen); }
      return news;
    },
    forget() { seen = new Map(); work(); },
  };
}
export const codesOf = (F, d) => F.KIND.performance.blocks.filter((b) => b.base === '310000').map((b) => codeOf(d[b.at], d[b.at + 1], d[b.at + 2]));
