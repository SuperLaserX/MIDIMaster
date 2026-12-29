// Nord Modular G2: patches and performances as SysEx, over the MIDI sockets (read in OS 1.62 and tried in our emulator).
//
//   F0 33 id 0A type 0 slot 0, part (2 x 7 bits), parts (2 x 7), name (16, zeros behind), 0, length (2 x 7), data, checksum, F7
//   type 20 patch, 28 performance; slot 0-3, 4 when it was asked from the memory; checksum: everything before it, 7 bits
//   data: the bytes as one stream of 7-bit characters, 479 at most a message; all parts together are 0 and what a file holds
// A dump that arrives goes into the slot it names; only the USB link stores into the memory. The id 7F reaches every unit.
//   Requests: F0 33 id 0A, 30 slot 0 | 31 bank place | 38 0 0 | 39 bank place, F7. An empty place gives no answer.
import { crc16, split, patchOf, bytesOf, perfBytes, perfFrom, emptyPerf, globalFrom, emptyPatch, cleanName } from './clavia-g2-format.js';

export const TYPE = { patch: 0x20, perf: 0x28 }, ALL = 0x7f, STORED = 4;
const MOST = 479, HEAD = 31;
const to7 = (d) => { const o = []; let acc = 0, n = 0; for (const x of d) { acc = (acc << 8 | x) & 0xffff; n += 8; while (n >= 7) { n -= 7; o.push(acc >> n & 127); } } if (n) o.push(acc << (7 - n) & 127); return o; };
const from7 = (d) => { const o = []; let acc = 0, n = 0; for (const x of d) { acc = (acc << 7 | x) & 0xffff; n += 7; if (n >= 8) { n -= 8; o.push(acc >> n & 255); } } return o; };
export const isOurs = (m) => m[0] === 0xf0 && m[1] === 0x33 && m[3] === 0x0a, isDump = (m) => isOurs(m) && (m[4] === TYPE.patch || m[4] === TYPE.perf) && m.length > HEAD + 1;
const sum = (m) => m.reduce((s, x) => s + x, 0) & 127, two = (m, at) => m[at] << 7 | m[at + 1];
export const partOf = (m) => ({ type: m[4], slot: m[6], part: two(m, 8), parts: two(m, 10) }), isLast = (m) => { const p = partOf(m); return p.part + 1 >= p.parts; };
/** The messages for a body (what a file holds after its text head: 17, 0 or 1, the sections, CRC). */
export function dump({ type, slot = 0, name = '', body, id = ALL }) {
  const step = Math.floor(MOST * 7 / 8), all = [0, ...body], n = Math.ceil(all.length / step), chars = Array.from({ length: 16 }, (_, i) => cleanName(name).charCodeAt(i) || 0);
  return Array.from({ length: n }, (_, i) => { const d = to7(all.slice(i * step, (i + 1) * step)), m = [0xf0, 0x33, id, 0x0a, type, 0, slot, 0, i >> 7, i & 127, n >> 7, n & 127, ...chars, 0, d.length >> 7, d.length & 127, ...d]; return Uint8Array.from([...m, sum(m), 0xf7]); });
}
const closed = (type, d) => { const b = [0x17, type, ...d], c = crc16(b); return [...b, c >> 8, c & 255]; };
export const patchBody = (p) => closed(0, bytesOf(p)), perfBody = (q, patches) => closed(1, perfBytes(q, patches));
export const patchDump = (p, slot = 0, id = ALL) => dump({ type: TYPE.patch, slot, name: p.name, body: patchBody(p), id });
export const perfDump = (q, patches, id = ALL) => dump({ type: TYPE.perf, name: q.name, body: perfBody(q, patches), id });
export const request = { slot: (slot, id = ALL) => [0xf0, 0x33, id, 0x0a, 0x30, slot, 0, 0xf7], stored: (bank, place, id = ALL) => [0xf0, 0x33, id, 0x0a, 0x31, bank, place, 0xf7], perf: (id = ALL) => [0xf0, 0x33, id, 0x0a, 0x38, 0, 0, 0xf7], storedPerf: (bank, place, id = ALL) => [0xf0, 0x33, id, 0x0a, 0x39, bank, place, 0xf7], controls: (slot, id = ALL) => [0xf0, 0x33, id, 0x0a, 0x40, slot, 0, 0xf7] };
export const isRequest = (m) => isOurs(m) && [0x30, 0x31, 0x38, 0x39, 0x40].includes(m[4]);

/** A patch or performance from what a file or a dump holds: { patch } or { perf, patches }. */
export function fromBody(d, name = '') {
  const n = d.length - 2; if (n < 2 || crc16(d, 0, n) !== (d[n] << 8 | d[n + 1])) throw new Error('A part of the dump is missing or damaged.'); const list = split(d, 2, n);
  return d[1] === 1 ? perfOf(list, name) : { patch: patchOf(list, name) };
}
/** A performance from its sections. */
export function perfOf(list, name = '') {
  const perf = emptyPerf(name), groups = []; for (const [t, x] of list) if (t === 0x11) perfFrom(x, perf); else if (t === 0x5f) perf.knobs = globalFrom(x); else { if (t === 0x21) groups.push([]); groups.at(-1)?.push([t, x]); }
  const patches = groups.slice(0, 4).map((g, i) => patchOf(g, perf.slots[i].name)); while (patches.length < 4) patches.push(emptyPatch()); return { perf, patches };
}
/** The whole patches and performances in a row of messages: [{ type, slot, name, msgs, patch | perf, patches }]. Broken ones are left out. */
export function undump(list) {
  const out = []; let now = null;
  for (const m of list) {
    if (!isDump(m)) continue; const p = partOf(m); if (sum(Array.from(m).slice(0, -2)) !== m[m.length - 2]) { now = null; continue; }
    if (p.part === 0) now = { ...p, name: String.fromCharCode(...m.slice(12, 28)).replace(/\0.*$/s, ''), msgs: [], d: [] }; if (!now || p.part !== now.msgs.length || p.type !== now.type) { now = null; continue; }
    now.msgs.push(m); now.d.push(...from7(m.slice(HEAD, HEAD + two(m, 29))).slice(0, Math.floor(two(m, 29) * 7 / 8)));
    if (now.msgs.length === p.parts) { const { type, slot, name, msgs, d } = now; now = null; try { out.push({ type, slot, name, msgs, ...fromBody(d.slice(1), name) }); } catch { /* damaged */ } }
  }
  return out;
}
