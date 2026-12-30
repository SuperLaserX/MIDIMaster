// ASM Leviasynth: this app's own file of sounds and Multis with their places (.mmlevia), and ASM's bank files (.Leviasynth).
//
// .mmlevia: "MMLEVIA1", then records: kind (1 sound, 2 Multi), bank, slot, length (4 bytes, little-endian), data.
import * as X from './asm-leviasynth-codec.js';

const MAGIC = [...'MMLEVIA1'].map((c) => c.charCodeAt(0));
export function pack(list) {
  const parts = [MAGIC, ...list.flatMap((p) => { const n = p.data.length; return [[p.multi !== undefined ? 2 : 1, p.multi ?? p.bank, p.slot, n & 255, (n >> 8) & 255, (n >> 16) & 255, 0], p.data]; })];
  const out = new Uint8Array(parts.reduce((a, x) => a + x.length, 0)); let o = 0; for (const x of parts) { out.set(x, o); o += x.length; } return out;
}
/** [{bank | multi, slot, data}], null for another kind of file; a damaged one throws. */
export function unpack(b) {
  if (!MAGIC.every((x, i) => b[i] === x)) return null;
  const out = []; let i = MAGIC.length;
  while (i < b.length) {
    const [kind, bank, slot] = b.slice(i, i + 3); const n = X.rd32(b, i + 3); const data = b.slice(i + 7, i + 7 + n);
    const good = i + 7 <= b.length && data.length === n && slot < X.SLOTS && (kind === 1 ? bank < X.BANKS && X.soundOk(data) : kind === 2 && bank < X.MULTI_BANKS && X.multiOk(data));
    if (!good) throw new Error('This file is damaged or cut short.');
    out.push(kind === 1 ? { bank, slot, data } : { multi: bank, slot, data }); i += 7 + n;
  }
  return out;
}
/** The places of a file of either kind; the sounds of ASM's bank files have a number and no bank. */
export function readAny(b) { const own = unpack(b); if (own) return own; const l = X.readBankFile(b); return l ? l.map(({ index, data }) => ({ bank: null, slot: index, data })) : null; }
