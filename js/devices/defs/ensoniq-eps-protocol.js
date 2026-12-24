// The SysEx of Ensoniq's disk samplers (EPS, EPS-16 PLUS, ASR-10), as the ASR-10's OS 3.53 handles it.
//   F0 0F 03 <base channel> <command> <words> F7      a word: 12 bits as two bytes of 6
//   F0 0F 03 <base channel> <data> F7                 the data after a header: 16-bit words as three bytes (4 + 6 + 6 bits)
// A request is answered by "taken" (01, word 0) and a header; the unit waits for our "taken" before it sends the data. The other way
// round: header, its "taken", data, its "taken". The parameter command (11h) answers only when it refuses.
const HEAD = [0xf0, 0x0f, 3];
export const CMD = { answer: 0x01, getInstrument: 3, getLayer: 4, getWave: 5, getTable: 7, getParam: 8, putInstrument: 0x0c, putLayer: 0x0d, putWave: 0x0e, putTable: 0x10, param: 0x11, effect: 0x1e, putEffect: 0x30, getEffect: 0x31 };
export const PAGE = { track: 0, env: 1, pitch: 4, filter: 5, amp: 6, lfo: 7, wave: 8, layer: 9, instrument: 10, seq: 11, system: 13 };
const word = (v) => [(v >> 6) & 63, v & 63];
export const command = (ch, c, ...words) => Uint8Array.from([...HEAD, ch & 15, c, ...words.flatMap(word), 0xf7]);
/** The data after a header. */
export function dataMessage(ch, d) {
  const o = [...HEAD, ch & 15];
  for (let i = 0; i < d.length; i += 2) { const w = (d[i] << 8) | (d[i + 1] ?? 0); o.push(w >> 12, (w >> 6) & 63, w & 63); }
  return Uint8Array.from([...o, 0xf7]);
}
function dataOf(raw) {
  const o = new Uint8Array(((raw.length - 5) / 3) * 2);
  for (let i = 4, k = 0; i + 2 < raw.length; i += 3) { const w = (raw[i] << 12) | (raw[i + 1] << 6) | raw[i + 2]; o[k++] = w >> 8; o[k++] = w; }
  return o;
}
export const isEps = (b) => b[0] === 0xf0 && b[1] === 0x0f && b[2] === 3 && b.length > 5 && b[b.length - 1] === 0xf7;
export const taken = (ch) => command(ch, CMD.answer, 0);
/** A parameter: v signed or not, up to 24 bits. */
export const param = (ch, i, l, w, page, n, v) => command(ch, CMD.param, i, l, w, (page << 8) | n, (v >> 12) & 0xfff, v & 0xfff);
export const askParam = (ch, i, l, w, page, n) => command(ch, CMD.getParam, i, l, w, (page << 8) | n);
/** What a message is: { data } for the data after a header (anything longer than every command), else { cmd, words }. */
export function parse(b) {
  if (!isEps(b)) return null;
  if (b.length > 60) return (b.length - 5) % 3 ? null : { ch: b[3], data: dataOf(b) };
  const words = []; for (let i = 5; i + 1 < b.length - 1; i += 2) words.push((b[i] << 6) | b[i + 1]);
  return { ch: b[3], cmd: b[4], words };
}
export const isHeader = (p) => !!p && [CMD.putInstrument, CMD.putLayer, CMD.putWave, CMD.putTable, CMD.effect].includes(p.cmd);
/** An answer to a parameter request; lists come as the choice in the upper bits (listed: true). */
export function paramValue(p, listed = false) {
  if (p?.cmd !== CMD.param || p.words.length < 6) return null;
  const v = p.words[4] * 4096 + p.words[5];
  return listed ? v >> 15 : v & 0xffff;
}
export const ERRORS = { 3: 'no such parameter', 4: 'value refused', 5: 'no such instrument', 6: 'no such layer', 8: 'no such wavesample', 0x13: 'busy', 0x14: 'busy', 0x17: 'busy: leave the command page on the unit' };
/** 0 taken, an error number, or null when it is not an answer. */
export const answer = (p) => (p?.cmd === CMD.answer ? p.words[0] : null);
