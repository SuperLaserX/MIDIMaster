// The generated rows of a Roland drum module (TD-15, HPD-20: [name in the program, place, bytes, lowest, highest, texts, stored values in the order of the
// display]) as parameters. LISTS: the texts by their number; get, put: how values stand in the bytes (roland-td15-files.js).
import { noteName } from '../../core/music.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export function rowsOf(LISTS, { get, put }) {
  const note = (n) => `${n} ${noteName(n)}`;
  /** What a row of the data holds as a parameter: a list, a switch or a number with the unit's own text. */
  function shape([name, , size, min, max, t, order], more = {}) {
    if (t === 'pan') return { min, max, format: (v) => (v ? `${v < 0 ? 'L' : 'R'}${Math.abs(v)}` : 'C') };
    if (t === 'note') return { options: upTo(128).map((n) => [n, note(n)]), control: 'list' };
    if (t === 'ms') return { min, max, format: (v) => `${v} ms` };
    if (t === 'balance') return { min, max, format: (v) => `D${100 - v}:${v}W` };
    if (!t) return { min, max };
    const list = LISTS[t - 1].split('|'), last = list.at(-1);
    if (last === 'ON' && list.length === 2) return { options: [[0, 'Off'], [1, 'On']], control: 'switch' };
    if (size === 2 && last === 'OFF' && list.length === 129) return { options: [...upTo(128).map((n) => [n, note(n)]), [128, 'Off']], control: 'list' };
    if (!more.list && !/Channel$/.test(name) && list.length > 12 && list.every((x) => /^[-+LRD]?\d/.test(x))) return { min, max, format: (v) => list[v - min] ?? String(v) };
    return { options: (order ?? list.map((_, i) => min + i)).map((v) => [v, list[v - min]]), control: 'list' };
  }
  /** A row as a parameter: base(d) = where its bytes start. */
  function plain(row, key, label, group, section, base = () => 0, more = {}) {
    const [, at, size, min] = row, signed = min < 0;
    return { key, label, group, section, offset: 0, ...shape(row, more), get: (d) => get(d, base(d) + at, size, signed), set: (d, v) => put(d, base(d) + at, v, size), ...more.param };
  }
  return { shape, plain, note };
}
