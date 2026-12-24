// Alesis Strike MultiPad: the effects of a kit as the messages its own menus use, so a change is heard at once on the kit the unit
// plays. The unit keeps none of it: a kit is stored only in its file. docs/devices/alesis-strike-multipad.md.
//   F0 00 20 2B 00 05 00 <family> <slot> <engine> <variant> F7        an effect's type
//   F0 00 20 2B 00 05 01 <family> <slot> <parameter> <high> <low> F7  one value (7 bits each)
import * as F from './alesis-strike-multipad-files.js';
import * as X from './alesis-strike-multipad-fx.js';

const HEAD = [0xf0, 0x00, 0x20, 0x2b, 0x00, 0x05], OWN = (d, at) => F.u16(d, at + 4 + 2 * F.MARK_WORD) === F.MARK;
/** The six blocks: where each is in the kit, its place in the messages, and the row of its type. */
export const BLOCKS = {
  ...Object.fromEntries(F.FX_AT.map((at, n) => [`fx${n + 1}`, { to: [5, 1 + 3 * n], words: at + 2, row: (d) => (d[at] ? X.KIT_TYPES[d[at + 1]] : X.KIT_TYPES[0]) }])),
  mfx: { to: [5, 9], words: F.MFX_AT + 4, row: (d) => (d[F.MFX_AT] ? X.MASTER_TYPES[d[F.MFX_AT + 2]] : X.MASTER_TYPES[0]) },
  comp: { to: [3, 0], words: F.COMP_AT + 4, off: (d) => !d[F.COMP_AT], row: (d) => (d[F.COMP_AT] ? (OWN(d, F.COMP_AT) ? X.COMP_TYPES : X.COMP_OWN)[d[F.COMP_AT + 2] - 45] : X.COMP_OFF) },
  eq: { to: [2, 0], words: F.EQ_AT + 4, off: (d) => !d[F.EQ_AT], row: (d) => (d[F.EQ_AT] ? (OWN(d, F.EQ_AT) ? X.EQ_TYPES : X.EQ_OWN)[d[F.EQ_AT + 2] - 39] : X.EQ_OFF) },
};
export const blockOf = (key) => { const k = String(key).split('.')[0]; return Object.hasOwn(BLOCKS, k) ? k : null; };
const word = (d, b, s) => (s.startsWith('-w') ? 128 - F.u16(d, b.words + 2 * Number(s.slice(2))) : s[0] === 'w' ? F.u16(d, b.words + 2 * Number(s.slice(1))) : Number(s));
/** Everything a block needs to sound as it does in this kit. */
export function blockMessages(d, key) {
  const b = BLOCKS[key], row = b.row(d); if (!row) return [];
  const parts = row.split(' '), type = b.off?.(d) ? [] : [Uint8Array.from([...HEAD, 0, ...b.to, Number(parts.shift()), Number(parts.shift()), 0xf7])];
  return [...type, ...parts.map((x) => { const [p, s] = x.split('='), v = word(d, b, s) & 0x3fff; return Uint8Array.from([...HEAD, 1, ...b.to, Number(p), v >> 7, v & 127, 0xf7]); })];
}
export const allMessages = (d) => Object.keys(BLOCKS).flatMap((k) => blockMessages(d, k));

const sent = new WeakMap(); // kit in the editor -> what the unit was last told of each block
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
/** The messages a change needs: the whole block the first time and with a new type, then only the values that differ. */
export function changeMessages(d, key) {
  const k = blockOf(key); if (!k) return null;
  if (!sent.has(d)) sent.set(d, {});
  const seen = sent.get(d), now = blockMessages(d, k), old = seen[k]; seen[k] = now;
  const whole = !old || old.length !== now.length || (now[0]?.[6] === 0 && !same(old[0], now[0])), out = whole ? now : now.filter((m, i) => !same(old[i], m));
  if (out.length > 1) out.sendKey = null; // all of them must arrive: a later change sends only its own value
  return out.length ? out : null;
}
/** All six blocks, as after choosing another kit on the unit. */
export function resend(d) { sent.set(d, Object.fromEntries(Object.keys(BLOCKS).map((k) => [k, blockMessages(d, k)]))); return allMessages(d); }
