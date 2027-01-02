// Many equal cards of a tab ("Modulation 1" to "Modulation 30", one for each pad or key) as a table: a row for each card, a
// column for each setting. Found by the names, as the tunings are (keytable.js); drawn by views/editor.js rowsCard.
//
//   findRowSets(cards) -> [{names, cols, title, head, note, rest}]
//     cards: [{name, labels, info, rows}] of one tab in their order; labels: the names of a card's settings without the card's own;
//     info: its groupInfo; rows: the rows of its layout; own: true for a card that has something a table cannot show
//   title: null where the card's own name makes none ("PGM", a note): the tab's name is better.
//   The names are the same but for their numbers (or are all notes), and so are the settings: 2 to 10, each name once in a card.
//   Or five cards or more of the twelve notes C to B (the harmonist scales of the GT series: a list for each note).
//
// A section (or an object without sections) with rowTable: false keeps its cards; so does groupInfo.<card>.rowTable: false. A
// section with rows: {match, title, head, note} says itself what its rows are. Switch rowTables in core/ux.js.

import { noteOf, splitNames } from './keytable.js';

export const LEAST_ROWS = 12;
export const LEAST_SCALES = 5;
const isScale = (labels) => labels.length === 12 && new Set(labels.map((l) => { const n = noteOf(l); return n && n.octave === null ? n.note : -1; })).size === 12 && labels.every((l) => noteOf(l)?.octave === null);
const MOST_COLUMNS = 10;

const shapeOf = (name) => (noteOf(name) ? 'note' : /\d/.test(name) ? String(name).replace(/\d+/g, '#') : null);
/** A word that ends in one s is most often a plural already ("Notes 1"): only "Bus" is not. */
const plural = (word) => (!/[a-z]{2}$/.test(word) ? null : /(ch|sh|ss|x|\bbus)$/i.test(word) ? `${word}es` : /s$/.test(word) ? word : /[^aeiou]y$/.test(word) ? `${word.slice(0, -1)}ies` : `${word}s`);
/** The words that every row ends with ("1 Play Loop", "2 Play Loop"). */
function commonEnd(rest) {
  const words = rest.map((r) => r.split(' ')), least = Math.min(...words.map((w) => w.length)) - 1;
  let n = 0;
  while (n < least && words.every((w) => w[w.length - 1 - n] === words[0][words[0].length - 1 - n])) n++;
  return n;
}

export function findRowSets(cards) {
  const sets = new Map();
  for (const c of cards) {
    const shape = shapeOf(c.name);
    if (!shape || c.own || c.rows?.length > 1 || c.rows?.some((r) => r.label && !/^\d+$/.test(String(r.label)))) continue;
    if (c.info && Object.keys(c.info).some((k) => !['wide', 'note', 'steps'].includes(k) || typeof c.info[k] === 'function' || (k === 'steps' && c.info[k]))) continue;
    if (!c.labels.length || new Set(c.labels).size !== c.labels.length) continue;
    if (!sets.has(shape)) sets.set(shape, []);
    sets.get(shape).push(c);
  }
  const out = [];
  for (const [shape, list] of sets) {
    const scales = list.every((c) => isScale(c.labels));
    if (list.length < (scales ? LEAST_SCALES : LEAST_ROWS)) continue;
    const all = new Set(list.flatMap((c) => c.labels));
    if (all.size < 2 || (all.size > MOST_COLUMNS && !scales) || list.filter((c) => c.labels.length === all.size).length * 2 < list.length) continue;
    const notes = new Set(list.map((c) => c.info?.note).filter(Boolean)); // (the same words for every card, or on one of them, stand once over the table)
    if (notes.size > 1) continue;
    const names = list.map((c) => c.name), { prefix, rest } = splitNames(names), end = shape === 'note' ? 0 : commonEnd(rest);
    const tail = end ? rest[0].split(' ').slice(-end).join(' ') : '', bare = prefix.replace(/ (number|no\.?|#)$/i, '');
    out.push({ names, scales, cols: [...list.reduce((a, b) => (b.labels.length > a.labels.length ? b : a)).labels, ...all].filter((x, i, l) => l.indexOf(x) === i), head: shape === 'note' ? 'Key' : prefix, rest: end ? rest.map((r) => r.split(' ').slice(0, -end).join(' ')) : rest, note: [...notes][0], title: plural(bare) && tail ? `${plural(bare)}: ${tail}` : plural(bare) });
  }
  return out;
}
