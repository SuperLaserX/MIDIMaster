// The voices of the Yamaha CP5 and CP50: bank MSB 0, bank LSB the category, the program the place in the list of the Data List. Read from the tables of
// their programs in the emulator, as the pre-amplifier that each voice brings (docs/devices/yamaha-cp5.md).
import { PRE_TYPES, PRE_THRU } from './yamaha-cp5-starts.js';

export const codeOf = (msb, lsb, program) => (msb << 14) | (lsb << 7) | program;
export const codesOf = (F, d) => F.KIND.performance.blocks.filter((b) => b.base === '310000').map((b) => codeOf(d[b.at], d[b.at + 1], d[b.at + 2]));
/** list: [[category, [names]]]. */
export function voiceNumbers(list) {
  const rows = list.flatMap(([cat, names], c) => names.map((n, i) => [codeOf(0, c, i), n, cat])), byCode = new Map(rows.map((r) => [r[0], r])), byName = new Map(rows.map((r) => [r[1], r[0]])), options = rows.map(([code, n, cat]) => [code, `${cat}: ${n}`]);
  return { options: () => options, name: (code) => byCode.get(code)?.[1], category: (code) => byCode.get(code)?.[2], code: (name) => byName.get(name), last: (bank) => list[bank][1].length - 1 };
}
const PRE = new Map(PRE_TYPES.flatMap(([type, values, names]) => names.map((n) => [n, [type, values]])));
/** What the unit does at a new voice: the pre-amplifier takes the type and the start values of that voice. at: its block. */
export function loadPreAmp(d, at, name) {
  const [type, values] = PRE.get(name) ?? [0, PRE_THRU], l = values.split(' ').map(Number);
  d[at] = type >> 8; d[at + 1] = type & 127;
  for (let i = 0; i < 16; i++) { d[at + 4 + 2 * i] = 0; d[at + 5 + 2 * i] = l[i] ?? 0; }
  return d;
}
