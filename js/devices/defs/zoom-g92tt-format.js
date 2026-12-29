// Zoom G9.2tt: the patch of 128 bytes, how the unit changes it, and its messages (docs/devices/zoom-g92tt.md).
import { MODULES, P, LISTS, NOTES } from './zoom-g92tt-data.js';

export { MODULES, P, LISTS, NOTES };
export const SIZE = 128, USERS = 100, PRESETS = 28, NAME = 8, UNIT = 'G9.2tt';
const range = (n) => Array.from({ length: n }, (_, i) => i), clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));

// ------------------------------------------------------------------ the patch
// Bytes 0-35: twelve modules of eight fields in a row of bits, the lowest bit first; the sizes in bits. Field 0 on, 1 type, 2-7 the parameters.
const BITS = [[0, 0, 0, 0, 0, 7, 0, 0], [1, 2, 6, 4, 4, 6, 0, 0], [1, 5, 7, 7, 6, 6, 0, 0], [1, 0, 7, 7, 7, 0, 0, 0], [1, 2, 4, 0, 0, 0, 0, 0], [1, 6, 7, 5, 7, 1, 0, 0], [1, 0, 5, 5, 5, 5, 5, 5], [1, 0, 1, 2, 2, 0, 0, 0], [1, 5, 11, 7, 7, 7, 0, 0], [1, 3, 13, 6, 4, 6, 0, 0], [1, 4, 12, 7, 6, 6, 0, 0]];
const AT = []; { let at = 0; for (const row of BITS) AT.push(row.map((n) => { const a = at; at += n; return a; })); }
/** Channel B of ZNR, PRE-AMP and EQ: a byte for each field. */
const B_AT = { 4: 36, 5: 44, 6: 52 };
export const OFF = { channel: 60, tempo: 61, fn: 62, name: 65, arrm: 74, pedal: 80 }, PEDALS = 12;
export const two = (n) => n >= 4 && n <= 6;
/** Where a field is: [byte, bit, size]. */
export const spot = (n, f, ch = 0) => (ch && two(n) ? [B_AT[n] + f, 0, 8] : [AT[n][f] >> 3, AT[n][f] & 7, BITS[n][f]]);
export function field(d, n, f, ch = 0) { if (ch && two(n)) return d[B_AT[n] + f]; let v = 0; const a = AT[n][f]; for (let i = 0; i < BITS[n][f]; i++) v |= (d[(a + i) >> 3] >> ((a + i) & 7) & 1) << i; return v; }
export function setField(d, n, f, v, ch = 0) { if (ch && two(n)) { d[B_AT[n] + f] = v; return d; } const a = AT[n][f]; for (let i = 0; i < BITS[n][f]; i++) { const at = a + i, bit = 1 << (at & 7); d[at >> 3] = v >> i & 1 ? d[at >> 3] | bit : d[at >> 3] & ~bit; } return d; }

export const moduleOf = (n) => MODULES[n - 1], typesOf = (n) => moduleOf(n).types;
export const typeOf = (d, n, ch = 0) => (typesOf(n).length > 1 ? Math.min(field(d, n, 1, ch), typesOf(n).length - 1) : 0), paramsOf = (d, n, ch = 0) => typesOf(n)[typeOf(d, n, ch)].params;
export const isOn = (d, n, ch = 0) => field(d, n, 0, ch) === 1, channelOf = (d) => (d[OFF.channel] === 1 ? 1 : 0);
/** How far a pedal or the ARRM moves a parameter: not into the note lengths. */
export const pedalMax = (kind) => (kind.sync !== undefined ? kind.sync : kind.list === 'note' ? 60 : kind.max);

/** What pedals and the ARRM can move, by number: 0 nothing, 1 the volume pedal, then every marked parameter, last the speed of the ARRM. The unit leaves out one, the feedback of Z-Delay. */
export const TARGETS = [{ label: 'Not used', max: 255 }, { label: 'Volume', max: 100 }];
for (const M of MODULES) M.types.forEach((T, t) => T.params.forEach((q, i) => { if (q.pedal && !(T.name === 'Z-Delay' && q.id === 'feedback')) TARGETS.push({ n: M.n, t, f: i + 2, max: pedalMax(P[q.id][1]), kind: P[q.id][1], label: `${M.name} ${T.name === 'ExtLoop' ? '' : `${T.name} `}${P[q.id][0]}`, short: P[q.id][0] }); }));
export const ARRM_SPEED = TARGETS.length; TARGETS.push({ label: 'ARRM speed', max: 250, speed: true });
/** Can this target do anything in the patch: its type is the one of the module (in one of the channels). */
export const reaches = (d, x) => { const T = TARGETS[x]; return !T?.n || typeOf(d, T.n) === T.t || (two(T.n) && typeOf(d, T.n, 1) === T.t); };

const slotAt = (i) => (i < 0 ? OFF.arrm : OFF.pedal + 4 * i);
/** Target of slot i (-1: the ARRM), as the unit sets it: the whole range. */
export function setTarget(d, i, x) { const a = slotAt(i); d[a] = clamp(x, 0, TARGETS.length - 1); if (d[a]) { d[a + 1] = 0; d[a + 2] = TARGETS[d[a]].max; } return d; }
export const targetOf = (d, i) => Math.min(d[slotAt(i)], TARGETS.length - 1);
/** A new type as the unit loads it: its first values, and the pedals of the module go to the first target of the new type. */
export function setType(d, n, t, ch = channelOf(d)) {
  const was = typeOf(d, n, ch); setField(d, n, 1, t, ch); typesOf(n)[t].params.forEach((q, i) => { setField(d, n, i + 2, q.init, ch); if (q.id === 'chain') setField(d, n, i + 2, q.init, 1 - ch); });
  const first = TARGETS.findIndex((T) => T.n === n && T.t === t); for (let i = -1; i < PEDALS; i++) { const T = TARGETS[d[slotAt(i)]]; if (first > 0 && T?.n === n && T.t !== t && (T.t === was || !two(n))) setTarget(d, i, first); } return d;
}
export const SIGNS = ' !"#$%&\'()*+,-./:;<>=?@[]^_`{}|', CHARS = `ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789${SIGNS}`;
const charOf = (c) => (c < 32 || c > 126 ? 32 : c);
export const nameOf = (d) => String.fromCharCode(...Array.from(d.slice(OFF.name, OFF.name + NAME), charOf)).trimEnd();
export const setName = (d, t) => { d.set(Array.from(String(t ?? '').padEnd(NAME).slice(0, NAME), (c) => charOf(c.charCodeAt(0))), OFF.name); return d; };
/** Every value inside the ranges of the unit. Returns a copy. */
export function fit(data) {
  const d = Uint8Array.from(data), level = field(d, 0, 5); if (level > 49) setField(d, 0, 5, 49);
  for (const M of MODULES) for (const ch of M.two ? [0, 1] : [0]) { if (ch && field(d, M.n, 0, 1) > 1) setField(d, M.n, 0, 1, 1); if (M.types.length > 1 && field(d, M.n, 1, ch) >= M.types.length) setField(d, M.n, 1, M.types.length - 1, ch); paramsOf(d, M.n, ch).forEach((q, i) => { const top = P[q.id][1].max; if (field(d, M.n, i + 2, ch) > top) setField(d, M.n, i + 2, top, ch); }); }
  setField(d, 5, 5, field(d, 5, 5), 1); if (d[OFF.channel] > 1) d[OFF.channel] = 0; if (d[OFF.tempo] > 210) d[OFF.tempo] = 210; for (const i of [0, 1]) if (d[OFF.fn + i] > 16) d[OFF.fn + i] = 16;
  setName(d, nameOf(d)); for (let i = -1; i < PEDALS; i++) { const a = slotAt(i); if (d[a] >= TARGETS.length) d[a] = 0; if (!d[a]) continue; const max = TARGETS[d[a]].max; d[a + 1] = Math.min(d[a + 1], max); d[a + 2] = Math.min(d[a + 2], max); if (i >= 0) d[a + 3] = Math.min(d[a + 3], 1); }
  if (d[OFF.arrm]) { d[OFF.arrm + 3] = Math.min(d[OFF.arrm + 3], 7); d[OFF.arrm + 4] = Math.min(d[OFF.arrm + 4], 20); } return d;
}
export function initPatch(name = 'Init') {
  const d = new Uint8Array(SIZE); setField(d, 0, 5, 39); for (const M of MODULES) for (const ch of M.two ? [0, 1] : [0]) { if (M.types.length > 1) setField(d, M.n, 1, 0, ch); M.types[0].params.forEach((q, i) => setField(d, M.n, i + 2, q.init, ch)); }
  for (const ch of [0, 1]) { for (const n of [4, 5, 6]) setField(d, n, 0, 1, ch); setField(d, 5, 1, ch ? 42 : 0, ch); } d[OFF.tempo] = 80; d[OFF.fn + 1] = 1; d[64] = 255; setName(d, name);
  d[OFF.arrm + 2] = 255; for (let i = 0; i < PEDALS; i++) d[OFF.pedal + 4 * i + 2] = 255; setTarget(d, 0, 1); d[OFF.pedal + 3] = 1; return d;
}

// ------------------------------------------------------------------ one change, by the numbers of the unit's messages
export const CH = 26, PAGE = { total: 11, name: 12, arrm: 13, pedal: 14 };
/** Module m, item p, value v applied to a patch as the unit does it; null: the unit ignores it. */
export function change(data, m, p, v) {
  const d = Uint8Array.from(data), ch = channelOf(d);
  if (m === 0) { if (p !== 5) return null; setField(d, 0, 5, clamp(v, 0, 49)); return d; }
  if (m <= 10) {
    if (p === 0) { if (v > 1) return null; setField(d, m, 0, v, ch); return d; }
    if (!isOn(d, m, ch)) return null; if (p === 1) { if (typesOf(m).length < 2 || v >= typesOf(m).length) return null; return v === typeOf(d, m, ch) ? d : setType(d, m, v, ch); }
    const q = paramsOf(d, m, ch)[p - 2]; if (!q) return null; const x = clamp(v, 0, P[q.id][1].max); setField(d, m, p, x, ch); if (m === 5 && p === 5) setField(d, 5, 5, x, 1 - ch); return d;
  }
  if (m === PAGE.total) { if (p > 2) return null; d[OFF.tempo + p] = clamp(v, 0, p ? 16 : 210); return d; }
  if (m === PAGE.name) { if (p >= NAME || v < 32 || v > 127) return null; d[OFF.name + p] = charOf(v); return d; }
  if (m === CH) { if (v > 1) return null; d[OFF.channel] = v; return d; }
  const i = m === PAGE.arrm ? -1 : m - PAGE.pedal, a = slotAt(i); if (i >= PEDALS || p > (i < 0 ? 4 : 3)) return null;
  if (p === 0) return setTarget(d, i, v); if (!d[a]) return null; d[a + p] = clamp(v, 0, p < 3 ? TARGETS[d[a]].max : i < 0 ? (p === 3 ? 7 : 20) : 1); return d;
}

// ------------------------------------------------------------------ messages: F0 52 00 42 <type> ... F7 (Zoom, always device 0, G9.2tt)
const HEAD = [0xf0, 0x52, 0x00, 0x42], TYPE = { ask: 0x11, start: 0x12, end: 0x1f, patch: 0x21, edit: 0x28, value: 0x31, open: 0x50, close: 0x51 };
export const msg = (...a) => Uint8Array.from([...HEAD, ...a, 0xf7]), IDENTITY = Uint8Array.from([0xf0, 0x7e, 0, 6, 1, 0xf7]);
export const OPEN = msg(TYPE.open), START = msg(TYPE.start), END = msg(TYPE.end), askPatch = (n) => msg(TYPE.ask, n), value = (m, p, v) => msg(TYPE.value, m, p, v & 127, v >> 7);
export function crc(d) { let c = 0xffffffff; for (const b of d) { c ^= b; for (let i = 0; i < 8; i++) c = c & 1 ? c >>> 1 ^ 0xedb88320 : c >>> 1; c >>>= 0; } return c >>> 0; }
/** Patch n (0-99) with its check: 128 bytes as two halves, then the CRC in groups of seven bits. */
export const patchMessage = (n, d) => { const c = crc(d); return msg(TYPE.patch, n, ...Array.from(d).flatMap((v) => [v >> 4, v & 15]), ...[0, 7, 14, 21, 28].map((s) => c >>> s & 127)); };
/** The patch that plays: seven bytes in eight, the high bits first. */
export const editMessage = (d) => msg(TYPE.edit, ...range(Math.ceil(SIZE / 7)).flatMap((k) => { const g = Array.from(d.slice(7 * k, 7 * k + 7)); return [g.reduce((a, v, i) => a | (v >> 7) << (6 - i), 0), ...g.map((v) => v & 127)]; }));
export const isOurs = (b) => b?.length > 5 && HEAD.every((v, i) => b[i] === v) && b[b.length - 1] === 0xf7;
/** {what: ask, start, end, patch, edit, value, open, close, broken, other; n, m, p, v, data}. */
export function parse(b) {
  if (!isOurs(b)) return null; const a = Array.from(b.slice(5, -1)), broken = { what: 'broken' }, plain = Object.keys(TYPE).find((k) => TYPE[k] === b[4]); if (!plain) return { what: 'other', op: b[4] }; if (a.some((v) => v > 127)) return broken;
  if (['start', 'end', 'open', 'close'].includes(plain)) return a.length ? broken : { what: plain }; if (plain === 'ask') return a.length === 1 ? { what: 'ask', n: a[0] } : broken; if (plain === 'value') return a.length === 4 ? { what: 'value', m: a[0], p: a[1], v: a[2] | a[3] << 7 } : broken;
  if (plain === 'edit') { if (a.length !== SIZE + Math.ceil(SIZE / 7)) return broken; const d = new Uint8Array(SIZE); for (let i = 0; i < SIZE; i++) { const k = Math.floor(i / 7); d[i] = a[8 * k + 1 + i % 7] | (a[8 * k] >> (6 - i % 7) & 1) << 7; } return { what: 'edit', data: d }; }
  if (a.length !== 1 + 2 * SIZE + 5 || a.slice(1, -5).some((v) => v > 15)) return broken; const d = Uint8Array.from(range(SIZE), (i) => a[1 + 2 * i] << 4 | a[2 + 2 * i]), c = range(5).reduce((x, i) => x + a[1 + 2 * SIZE + i] * 2 ** (7 * i), 0) % 2 ** 32; return c === crc(d) ? { what: 'patch', n: a[0], data: d } : broken;
}
