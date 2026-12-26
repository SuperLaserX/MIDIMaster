// Yamaha A3000 (version 2), A4000 and A5000: their messages and the records in them. Read from their OS (2.00, 1.50) and checked by running it in
// an emulator (tools/yamaha/a3000_emu.mjs, a5000_emu.mjs and the tests). docs/devices/yamaha-a3000.md, yamaha-a4000.md. No DOM.
//
//   F0 43 0n 7A <blocks> F7          an object. A block: length (two 7-bit bytes, high first), up to 4096 bytes, their XOR.
//                                    The bytes: "LM  0278" + type (WD, SP, SB, SQ, PG, SY), 16 letters of name, then the record, four bits a byte
//                                    (0474 A4000, 0475 A5000: these send a wave in packets, see bulks)
//   F0 43 2n 7A "LM  0278xx" name F7 asks for one; OL is the list of all objects (blocks without a length)
//   F0 43 1n 58 00 name type F7      chooses the object that 58 01 means
//   F0 43 1n 58 01 a0-a5 value F7    one setting of it (3n without a value asks); 58 02: a setting of the unit
//   F0 43 1n 58 04 name type name type 1/0 F7   puts a sample into a program or a sample bank, or takes it out (3n asks)
//   F0 43 1n 58 03 key 0 0 0 0 0 value F7       a key or knob of the panel
// n is the device number less one. Records name each other by name: a program its samples, a sample its waves. What belongs together goes out in
// one run: 250 ticks without a message and the unit looks the names up.
import { each } from './yamaha-aseries-models.js';

export const make = each((M) => {
const YAMAHA = 0x43, ID = M.code, BLOCK = 0x1000, NAME = 16;
const WD = 0x02, SP = 0x10, SB = 0x11, SQ = 0x13, PG = 0x14, SY = 100, OL = 101;
const TAGS = { WD, SP, SB, SQ, PG, SY, OL };
const TAG_OF = Object.fromEntries(Object.entries(TAGS).map(([k, v]) => [v, k]));
const SIZE = M.size;
const PROGRAMS = 128, MAX_LINKS = 999, MAX_MEMBERS = 127;

// ---- bytes ----------------------------------------------------------------------------------------------------------
const u16 = (b, o) => (b[o] << 8) | b[o + 1], p16 = (b, o, v) => { b[o] = (v >> 8) & 255; b[o + 1] = v & 255; };
const u32 = (b, o) => b[o] * 0x1000000 + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]), p32 = (b, o, v) => { p16(b, o, Math.floor(v / 65536)); p16(b, o + 2, v & 0xffff); };
const s8 = (v) => (v > 127 ? v - 256 : v);
/** The letters its display has: ASCII, its own signs left out. */
const clean = (s) => String(s ?? '').replace(/[^\x20-\x7e]/g, '').replace(/"/g, "'");
const text = (b, o, n = NAME) => { let s = ''; for (let i = 0; i < n; i++) { const c = b[o + i]; if (!c) break; s += c > 31 && c < 127 ? String.fromCharCode(c) : ' '; } return s.trimEnd(); };
const putText = (b, o, s, n = NAME) => { const t = clean(s).slice(0, n).padEnd(n); for (let i = 0; i < n; i++) b[o + i] = t.charCodeAt(i); return b; };
const letters = (s) => [...s].map((c) => c.charCodeAt(0) & 127);
const nibbles = (v, n) => { const o = []; for (let i = n - 1; i >= 0; i--) { const b = Math.floor((v < 0 ? v + 256 ** n : v) / 256 ** i) & 255; o.push(b >> 4, b & 15); } return o; };

// ---- objects --------------------------------------------------------------------------------------------------------
const typeOf = (d) => d[0], nameOf = (d) => text(d, 2);
const setName = (d, s) => putText(d, 2, s);
/** An object as a message. The name of the system record is always the same. */
function bulk(tag, name, data, ch = 0, no = null) {
  if (no !== null) { const p = new Uint8Array(data.length + 2); p16(p, 0, no); p.set(data, 2); data = p; }
  const all = new Uint8Array(26 + data.length * 2); all.set(letters(`LM  ${ID}${tag}`)); all.set(letters(clean(name).slice(0, NAME).padEnd(NAME)), 10);
  for (let i = 0; i < data.length; i++) { all[26 + 2 * i] = data[i] >> 4; all[27 + 2 * i] = data[i] & 15; }
  const count = Math.ceil(all.length / BLOCK), o = new Uint8Array(5 + all.length + 3 * count); o.set([0xf0, YAMAHA, ch & 15, 0x7a]); let p = 4;
  for (let i = 0; i < all.length; i += BLOCK) { const s = all.subarray(i, i + BLOCK); let x = 0; for (const v of s) x ^= v; o[p++] = s.length >> 7; o[p++] = s.length & 127; o.set(s, p); p += s.length; o[p++] = x; }
  o[p] = 0xf7; return o;
}
/** An object as messages: the A4000 and A5000 take a wave in packets. Each begins with its number (two bytes); the first has the head of the wave and 980
 *  words, the others 1016. */
const FIRST_WORDS = 980, MORE_WORDS = 1016;
function bulks(tag, name, data, ch = 0) {
  if (tag !== 'WD' || !M.later) return [bulk(tag, name, data, ch)];
  const out = []; for (let at = 0, no = 0; at < data.length; no++) { const n = Math.min(data.length - at, no ? 2 * MORE_WORDS : SIZE.WD + 2 * FIRST_WORDS); out.push(bulk(tag, name, data.subarray(at, at + n), ch, no)); at += n; }
  return out;
}
/** Puts the packets of waves together again: feed it with what parse() gives; -> the whole object, or null: more to come. */
function joiner() {
  let w = null; return (p) => {
    if (!p || p.no === undefined) return p ?? null; if (p.no === 0) w = { name: p.name, next: 0, at: 0, data: new Uint8Array(p.data.length < SIZE.WD ? 0 : SIZE.WD + 2 * Math.min(u32(p.data, 0x14), 0x4000000)) };
    if (!w || p.name !== w.name || p.no !== w.next || w.at + p.data.length > w.data.length) { w = null; return null; } w.data.set(p.data, w.at); w.at += p.data.length; w.next++;
    if (w.at < w.data.length) return null; const done = { tag: 'WD', name: w.name, data: w.data }; w = null; return done;
  };
}
/** The objects in a run of messages. */
const parseAll = (msgs) => { const join = joiner(); return msgs.map((m) => join(parse(m))).filter(Boolean); };
const isBulk = (m) => m?.[0] === 0xf0 && m[1] === YAMAHA && (m[2] & 0xf0) === 0 && m[3] === 0x7a && m.at(-1) === 0xf7;
/** A message with an object -> { tag, name, data }, or null; no: the number of a packet of a wave (joiner). The object list comes without lengths: { tag: 'OL', list }. */
function parse(m) {
  if (!isBulk(m)) return null;
  const bare = M.codes.some((c) => String.fromCharCode(...m.slice(4, 14)) === `LM  ${c}OL`), end = m.length - 1, out = []; let p = 4;
  while (p < end) {
    let n; if (bare) n = Math.min(BLOCK, end - 1 - p); else { n = (m[p] << 7) | m[p + 1]; p += 2; }
    if (n < 1 || p + n >= end) return null; let x = 0; for (let i = 0; i < n; i++) x ^= m[p + i]; if (x !== m[p + n]) return null;
    out.push(m.slice(p, p + n)); p += n + 1;
  }
  const all = new Uint8Array(out.reduce((a, b) => a + b.length, 0)); let q = 0; for (const s of out) { all.set(s, q); q += s.length; }
  if (all.length < 26 || !ours(String.fromCharCode(...all.subarray(0, 8)))) return null;
  const tag = String.fromCharCode(all[8], all[9]); if (!(tag in TAGS)) return null;
  const data = new Uint8Array((all.length - 26) >> 1); for (let i = 0; i < data.length; i++) data[i] = (all[26 + 2 * i] << 4) | all[27 + 2 * i];
  const code = M.later ? { code: String.fromCharCode(...all.subarray(4, 8)) } : {}; // (which of the two units made it)
  if (tag === 'WD' && M.later) return { tag, name: text(all, 10), no: u16(data, 0), data: data.subarray(2), ...code }; if (tag !== 'OL') return { tag, name: text(all, 10), data, ...code };
  const list = []; for (let i = 0; i + 17 <= data.length; i += 17) list.push({ type: data[i], name: text(data, i + 1) }); return { tag, list };
}
const ours = (s) => M.codes.some((c) => s === `LM  ${c}`);
const ask = (tag, name = '', ch = 0) => Uint8Array.from([0xf0, YAMAHA, 0x20 | (ch & 15), 0x7a, ...letters(`LM  ${ID}${tag}`), ...letters(clean(name).slice(0, NAME).padEnd(NAME)), 0xf7]);
const asked = (m) => (m?.[0] === 0xf0 && m[1] === YAMAHA && (m[2] & 0xf0) === 0x20 && m[3] === 0x7a && m.length === 31 && ours(String.fromCharCode(...m.slice(4, 12))) ? { tag: String.fromCharCode(m[12], m[13]), name: text(m, 14) } : null);
/** Length a record must have: the unit throws others away without a word. */
function goodSize(tag, d) {
  if (tag === 'SP' || tag === 'SY') return d.length === SIZE[tag];
  if (tag === 'PG') return d.length === SIZE.PG + SIZE.LINK * Math.max(8, linkCount(d));
  if (tag === 'SB') return d.length === SIZE.SB + SIZE.MEMBER * Math.max(8, memberCount(d));
  if (tag === 'WD') return d.length >= SIZE.WD && d.length - SIZE.WD >= 2 * u32(d, 0x14);
  return tag === 'SQ' && d.length === u32(d, 0x14);
}

// ---- single settings ------------------------------------------------------------------------------------------------
const remote = (ch, code, ...b) => Uint8Array.from([0xf0, YAMAHA, 0x10 | (ch & 15), 0x58, code, ...b, 0xf7]);
const six = (a) => [...a, 0, 0, 0, 0, 0, 0].slice(0, 6);
const nameType = (name, type) => [...letters(clean(name).slice(0, NAME).padEnd(NAME)), type];
const pick = (name, type, ch = 0) => remote(ch, 0, ...nameType(name, type));
const setObject = (addr, v, bytes = 1, ch = 0) => remote(ch, 1, ...six(addr), ...nibbles(v, bytes));
const setText = (addr, s, n, ch = 0) => remote(ch, 1, ...six(addr), ...letters(clean(s).slice(0, n).padEnd(n)).flatMap((c) => [c >> 4, c & 15]));
const setUnit = (addr, v, bytes = 1, ch = 0) => remote(ch, 2, ...six(addr), ...nibbles(v, bytes));
const link = (from, fromType, to, toType, on, ch = 0) => remote(ch, 4, ...nameType(from, fromType), ...nameType(to, toType), on ? 1 : 0);
/** A key of the panel, down or up; a knob: how far it turns. */
const key = (n, down, ch = 0) => remote(ch, 3, n, 0, 0, 0, 0, 0, down ? 0x7f : 0);
const knob = (n, by, ch = 0) => remote(ch, 3, 0x7a + n, 0, 0, 0, 0, 0, 0x40 + Math.max(-63, Math.min(63, by)));
/** Bulk Protect is on after every start; the unit still takes this message then. */
const protect = (on, ch = 0) => setUnit(M.protect, on ? 1 : 0, 1, ch);
function parseSetting(m) {
  if (m?.[0] !== 0xf0 || m[1] !== YAMAHA || (m[2] & 0xf0) !== 0x10 || m[3] !== 0x58 || m.at(-1) !== 0xf7) return null;
  if (m[4] === 0 && m.length === 23) return { kind: 'pick', name: text(m, 5), type: m[21] };
  if ((m[4] === 1 || m[4] === 2) && m.length >= 14 && !(m.length & 1)) { let v = 0; const n = (m.length - 12) >> 1; for (let i = 11; i < m.length - 1; i += 2) v = v * 256 + ((m[i] << 4) | m[i + 1]); return { kind: m[4] === 1 ? 'object' : 'unit', addr: [...m.slice(5, 11)], value: v, bytes: n }; }
  if (m[4] === 4 && m.length === 41) return { kind: 'link', from: text(m, 5), fromType: m[21], to: text(m, 22), toType: m[38], on: !!m[39] };
  if (m[4] === 3 && m.length === 13) return { kind: 'panel', key: m[5], value: m[11] };
  return { kind: 'other' };
}

// ---- programs and sample banks: the samples in them -----------------------------------------------------------------
const linkCount = (d) => u16(d, 0x5e), linkAt = (i) => SIZE.PG + i * SIZE.LINK, memberCount = (d) => d[M.count], memberAt = (i) => SIZE.SB + i * SIZE.MEMBER;
const links = (d) => Array.from({ length: linkCount(d) }, (_, i) => ({ name: text(d, linkAt(i)), type: d[linkAt(i) + 0x14] }));
const members = (d) => Array.from({ length: memberCount(d) }, (_, i) => text(d, memberAt(i)));
const sizedProgram = (d, n) => { const o = new Uint8Array(SIZE.PG + SIZE.LINK * Math.max(8, n)); for (let i = 0; i < Math.max(8, n); i++) o.set(emptyLink(), linkAt(i)); o.set(d.subarray(0, SIZE.PG + SIZE.LINK * Math.min(n, linkCount(d)))); p16(o, 0x5e, n); return o; };
/** A new place of a program: nothing changed against the sample. */
function emptyLink(name = '', type = 0) { const b = new Uint8Array(SIZE.LINK); if (M.later) b[0x1d] = b[0x28] = 0xff; if (name) putText(b, 0, name); b[0x14] = type; b[0x15] = 0xff; b[0x1e] = 0x7f; b[0x21] = 0x7f; b[0x23] = b[0x24] = 0xff; b[0x2d] = b[0x30] = 0xff; b[0x33] = 1; return b; }
function addLink(d, name, type) { const n = linkCount(d), o = sizedProgram(d, n + 1); o.set(emptyLink(name, type), linkAt(n)); return o; }
function dropLink(d, i) { const n = linkCount(d), o = sizedProgram(d, n - 1); for (let k = i; k < n - 1; k++) o.set(d.subarray(linkAt(k + 1), linkAt(k + 2)), linkAt(k)); return o; }
const sizedBank = (d, n) => { const o = new Uint8Array(SIZE.SB + SIZE.MEMBER * Math.max(8, n)); o.set(d.subarray(0, SIZE.SB + SIZE.MEMBER * Math.min(n, memberCount(d)))); o[M.count] = n; return o; };
function addMember(d, name) { const n = memberCount(d), o = sizedBank(d, n + 1); putText(o, memberAt(n), name); return o; }
function dropMember(d, i) { const n = memberCount(d), o = sizedBank(d, n - 1); for (let k = i; k < n - 1; k++) o.set(d.subarray(memberAt(k + 1), memberAt(k + 2)), memberAt(k)); return o; }

return { bulks, joiner, parseAll, BLOCK, ID, MAX_LINKS, MAX_MEMBERS, NAME, OL, PG, PROGRAMS, SB, SIZE, SP, SQ, SY, TAGS, TAG_OF, WD, YAMAHA, addLink, addMember, ask, asked, bulk, clean, dropLink, dropMember, emptyLink, goodSize, key, knob, link, linkAt, linkCount, links, memberAt, memberCount, members, nameOf, p16, p32, parse, parseSetting, pick, protect, putText, s8, setName, setObject, setText, setUnit, sizedProgram, text, typeOf, u16, u32 };
});
