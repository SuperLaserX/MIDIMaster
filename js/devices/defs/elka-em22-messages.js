// The Elka EM-22's SysEx (its OS CD8F-CEC7): F0 2F <command><channel> 06 <number> [data, sum] F7. Commands: 2 a program, 3 asks for one, 4 a
// preset, 5 asks for one, 6 chooses a program. The sum is that of the data, 7 bits; the unit sends it right and does not check it.
import { PRESET, PROGRAM } from './elka-em22-data.js';

const CMD = { program: 2, preset: 4 }, SIZE = { program: PROGRAM, preset: PRESET }, COUNT = { program: 16, preset: 96 };
const head = (cmd, n, ctx) => [0xf0, 0x2f, (cmd << 4) | ((ctx?.channel ?? 0) & 15), 6, n];
const sum = (d) => d.reduce((a, x) => a + x, 0) & 127;
export const programText = (n) => `PR ${(n & 15) + 1}`;
export const askFor = (kind, n, ctx) => [...head(CMD[kind] + 1, n, ctx), 0xf7];
export function message(kind, n, data, ctx) {
  // more or fewer bytes would leave the unit waiting, a higher number writes elsewhere
  if (data.length !== SIZE[kind] || n < 0 || n >= COUNT[kind]) throw new Error(`Not an EM-22 ${kind}.`);
  const d = Array.from(data, (x) => x & 127);
  return Uint8Array.from([...head(CMD[kind], n, ctx), ...d, sum(d), 0xf7]);
}
/** What a message says: {cmd, kind, number, ask, data}; data null when it is cut short. Null: not one of its messages. */
export function what(raw) {
  if (raw[0] !== 0xf0 || raw[1] !== 0x2f || raw[3] !== 6 || raw.at(-1) !== 0xf7 || raw.length < 6) return null;
  const cmd = raw[2] >> 4, number = raw[4];
  if (cmd === 6) return raw.length === 6 ? { cmd, number } : null;
  if (cmd < 2 || cmd > 5) return null;
  const kind = cmd < 4 ? 'program' : 'preset', ask = !!(cmd & 1);
  if (number >= COUNT[kind]) return null;
  if (ask) return raw.length === 6 ? { cmd, kind, number, ask } : null;
  const data = raw.slice(5, 5 + SIZE[kind]);
  return { cmd, kind, number, data: raw.length === SIZE[kind] + 7 && sum(data) === raw[raw.length - 2] ? data : null };
}
/** A complete preset or program, else null. */
export const parse = (raw) => { const m = what(raw); return m?.data ? m : null; };
