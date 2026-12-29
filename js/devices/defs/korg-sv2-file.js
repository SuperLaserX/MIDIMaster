// The SV-2's own backup file as MIDI File Dump (MIDI 1.0; SV-2 MIDI Implementation, section C). What is in the file is not in the
// document: it is kept and sent back byte for byte. F0 7E, to, 07, 01 header / 02 packet / 03 request; 7B ends the file.
const UNIT = 0x60, US = 0x00, TYPE = 'SV2 ', chars = (t) => Array.from(t, (c) => c.charCodeAt(0)), SAY = { 0x7c: 'wait', 0x7d: 'cancel', 0x7e: 'again', 0x7f: 'ok' };
/** What the document lists, one file for each: the settings with the user curves, the favorites of one bank. */
export const FILES = [['Settings and user curves', 'F3B0P0B1P0B4P6P7.SV2'], ...Array.from('ABCDEFGH', (c, i) => [`Favorites ${c}.1 to ${c}.8`, `F16B${6 + i}P0P1P2P3P4P5P6P7.SV2`])], RESTORE = 'BKP.SV2';
export const request = (name) => [0xf0, 0x7e, UNIT, 0x07, 0x03, US, ...chars(TYPE), ...chars(name), 0xf7];
const dump = (b, sub) => b?.[0] === 0xf0 && b[1] === 0x7e && b[3] === 0x07 && b[4] === sub && b.at(-1) === 0xf7;
export const isHeader = (b) => dump(b, 1) && b.length >= 15 && String.fromCharCode(...b.slice(6, 10)) === TYPE;
export const isRequest = (b) => dump(b, 3) && String.fromCharCode(...b.slice(6, 10)) === TYPE;
export const isPacket = (b) => dump(b, 2), isEnd = (b) => b?.length === 6 && b[0] === 0xf0 && b[1] === 0x7e && b[3] === 0x7b, isPart = (b) => isHeader(b) || isPacket(b) || isEnd(b);
export const handshake = (b) => (b?.length === 6 && b[0] === 0xf0 && b[1] === 0x7e ? SAY[b[3]] ?? null : null);
export const nameOf = (b) => String.fromCharCode(...b.slice(14, -1));
const lengthOf = (b) => b[10] | (b[11] << 7) | (b[12] << 14) | (b[13] << 21), sum = (b) => b.slice(1, -2).reduce((a, x) => a ^ x, 0) & 127;
/** Is a file whole? Its packets in order, their counts and sums right, as many bytes as the header says. */
export function check(msgs) {
  if (!isHeader(msgs[0]) || !isEnd(msgs.at(-1)) || msgs.length < 3) return 'the file is not whole'; let bytes = 0;
  for (const [i, b] of msgs.slice(1, -1).entries()) { if (!isPacket(b) || b[5] !== (i & 127) || b[6] + 1 !== b.length - 9) return `packet ${i + 1} is missing or cut`; if (sum(b) !== b.at(-2)) return `packet ${i + 1} is damaged`; const n = b[6] + 1; bytes += n - Math.ceil(n / 8); }
  return bytes < lengthOf(msgs[0]) ? 'the file is not whole' : null;
}
/** The file as the unit takes it back: to the SV-2, under the name that restores. */
export const restore = (msgs) => msgs.map((b) => (isHeader(b) ? Uint8Array.from([0xf0, 0x7e, UNIT, 7, 1, US, ...b.slice(6, 14), ...chars(RESTORE), 0xf7]) : isPacket(b) ? (() => { const o = Uint8Array.from(b); o[2] = UNIT; o[o.length - 2] = sum(o); return o; })() : Uint8Array.from([0xf0, 0x7e, UNIT, 0x7b, b[4], 0xf7])));
export const restores = (b) => isHeader(b) && b[2] === UNIT && nameOf(b) === RESTORE;
/** Bytes -> a file as the unit sends it (demo mode, tests). */
export function pack(bytes, name) {
  const out = [[0xf0, 0x7e, US, 7, 1, UNIT, ...chars(TYPE), bytes.length & 127, (bytes.length >> 7) & 127, (bytes.length >> 14) & 127, 0, ...chars(name), 0xf7]]; let n = 0;
  for (let at = 0; at < bytes.length; at += 112) { const data = []; for (let k = at; k < Math.min(at + 112, bytes.length); k += 7) { const seven = [...bytes.slice(k, Math.min(k + 7, at + 112))]; data.push(seven.reduce((a, x, i) => a | ((x >> 7) << (6 - i)), 0), ...seven.map((x) => x & 127)); } const b = [0xf0, 0x7e, US, 7, 2, n++ & 127, data.length - 1, ...data, 0, 0xf7]; b[b.length - 2] = sum(b); out.push(b); }
  return [...out, [0xf0, 0x7e, US, 0x7b, 0, 0xf7]].map((b) => Uint8Array.from(b));
}
