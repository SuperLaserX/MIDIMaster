// Ensoniq DP/4 and DP/2: where an algorithm starts in the editor, and the demo unit's presets. Values of our own (neutral
// ones, by what a parameter is called), not a factory preset's: those are read from the unit.
import { neutralIndex, varied } from './neutral-values.js';

/** The end of a unit block every algorithm shares: both modulators off, volume 99 and mix 99. */
const TAIL = [0, 1, 0, 0x7f, 0, 2, 0, 0x7f, 0x7f, 0x7f];
/** An empty unit (No Effect): 34 bytes. */
export const emptyUnit = () => Uint8Array.from([...new Array(24).fill(0), ...TAIL]);

/** Algorithm a's block with neutral settings. list: its parameters ({t, o, a}), label(n): its page's text, rangeOf and
 *  textOf as the editor draws them; seed: a little away from neutral, for the demo unit. */
export function startUnit({ a, list, label, rangeOf, textOf, isMeter, isWord, seed = null }) {
  const d = emptyUnit();
  d[0] = a;
  list.forEach((pd, n) => {
    if (!n || isMeter(pd) || pd.o >= 24) return;
    const r = rangeOf(pd), step = Math.max(1, Math.ceil((r.max - r.min) / 200));
    const values = [];
    for (let v = r.min; v <= r.max; v += step) values.push(v);
    const texts = values.map((v) => textOf(pd, v & (isWord(pd) ? 0xffff : 0xff)));
    // a list of words (a mode, a shape) starts at its first entry
    let i = texts.some((t) => /\d/.test(t)) ? neutralIndex(label(n), texts) : 0;
    if (seed !== null) i = varied(i, values.length - 1, seed + n);
    const v = values[i];
    if (isWord(pd)) { d[pd.o] = (v >> 8) & 0xff; d[pd.o + 1] = v & 0xff; } else d[pd.o] = v & 0xff;
  });
  return d;
}
