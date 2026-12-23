// The SysEx container shared by the Alesis Ion (model 22), the Alesis Micron and the Akai Miniak (model 26):
//   F0 00 00 0E <22|26> <op> <3 bytes> [7-in-8 packed: 56 bytes of header, then the data] F7
// The header holds "Q01SYNTH", a checksum that makes the sum of the data's 32-bit words zero, and the length of the data.
// A request is the same message without a content. Checked by the units' own OS (docs/devices/alesis-ion.md).
const START = [0xf0, 0x00, 0x00, 0x0e], HEAD = 56, MARK = 'Q01SYNTH';
export const ION = 0x22, MICRON = 0x26;

/** 7 bytes in 8: the first holds the high bits, the first byte's in bit 6. */
export function pack(d) {
  const out = [];
  for (let i = 0; i < d.length; i += 7) { let h = 0; for (let k = 0; k < 7 && i + k < d.length; k++) if (d[i + k] & 0x80) h |= 0x40 >> k; out.push(h); for (let k = 0; k < 7 && i + k < d.length; k++) out.push(d[i + k] & 0x7f); }
  return out;
}
export function unpack(b) {
  const out = [];
  for (let i = 0; i < b.length; i += 8) for (let k = 1; k < 8 && i + k < b.length; k++) out.push(b[i + k] | (((b[i] >> (7 - k)) & 1) << 7));
  return Uint8Array.from(out);
}
const word = (d, i) => ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3]) >>> 0;
const put = (d, i, v) => { d[i] = v >>> 24; d[i + 1] = (v >>> 16) & 255; d[i + 2] = (v >>> 8) & 255; d[i + 3] = v & 255; };
function sum(d) { let s = 0; for (let i = 0; i + 4 <= d.length; i += 4) s = (s + word(d, i)) >>> 0; return (-s) >>> 0; }

export const isUnit = (raw, model) => raw?.length >= 10 && START.every((v, i) => raw[i] === v) && (model ? raw[4] === model : raw[4] === ION || raw[4] === MICRON) && raw[raw.length - 1] === 0xf7;
export const request = (model, op, a) => [...START, model, op, ...a, 0xf7];
export function dump(model, op, a, data) {
  const all = new Uint8Array(HEAD + data.length);
  for (let i = 0; i < 8; i++) all[i] = MARK.charCodeAt(i);
  put(all, 8, sum(data)); put(all, 0x2c, data.length); all.set(data, HEAD);
  return [...START, model, op, ...a, ...pack(all), 0xf7];
}
/** The data of a dump, or null when it is none or is damaged. */
export function content(raw) {
  if (!isUnit(raw) || raw.length < 80) return null;
  const all = unpack(raw.slice(9, -1));
  if (String.fromCharCode(...all.subarray(0, 8)) !== MARK) return null;
  const size = word(all, 0x2c), d = all.slice(HEAD, HEAD + size);
  return d.length === size && sum(d) === word(all, 8) ? d : null;
}
export { word, put };

// ---------------------------------------------------------------- names
export const NAME_LENGTH = 14;
export const nameAt = (d, at, n = 15) => { let s = ''; for (let i = 0; i < n && d[at + i]; i++) s += d[at + i] < 127 && d[at + i] > 31 ? String.fromCharCode(d[at + i]) : ' '; return s.trimEnd(); };
/** Writes a name: its characters, then zeros up to `room`. */
export function putName(d, at, text, room = 15) { const t = String(text).slice(0, NAME_LENGTH); for (let i = 0; i < room; i++) { const c = t.charCodeAt(i); d[at + i] = i < t.length ? (c > 31 && c < 127 ? c : 32) : 0; } return d; }

// ---------------------------------------------------------------- live changes
/** One value by NRPN, both bytes: a change for the program on this MIDI channel. */
export const nrpn = (channel, number, value) => { const s = 0xb0 | (channel & 15), v = value & 0x3fff; return [[s, 99, (number >> 7) & 127], [s, 98, number & 127], [s, 6, v >> 7], [s, 38, v & 127]]; };
/** Reads the NRPNs a unit sends for its knobs: returns { channel, number, value } once a value is complete. */
export function nrpnReader() {
  const at = Array.from({ length: 16 }, () => ({ hi: 127, lo: 127, msb: null }));
  return (raw) => {
    if ((raw[0] & 0xf0) !== 0xb0) return null;
    const c = raw[0] & 15, s = at[c], v = raw[2];
    if (raw[1] === 99) s.hi = v; else if (raw[1] === 98) s.lo = v; else if (raw[1] === 6) s.msb = v;
    else if (raw[1] === 38 && s.msb !== null && (s.hi < 127 || s.lo < 127)) { const x = (s.msb << 7) | v; return { channel: c, number: (s.hi << 7) | s.lo, value: x & 0x2000 ? x - 0x4000 : x }; }
    return null;
  };
}
/**
 * Puts what is turned on the unit into the open object: take(g, raw) returns the key of the object it changed, or null.
 * The page is drawn a few times a second. Called from def.status, as that runs when a connection opens.
 */
export function followPanel(take) {
  const st = { g: null, off: null };
  return (g) => {
    if (st.g === g) return;
    st.off?.(); st.g = g; st.off = null;
    if (!g?.transport?.on) return;
    let timer = null; const changed = new Set();
    const off = g.transport.on('midi', (raw) => { const key = take(g, raw); if (!key) return; changed.add(key); timer ??= setTimeout(() => { timer = null; for (const k of changed) g.emit?.('object', k); changed.clear(); }, 80); });
    st.off = () => { off?.(); clearTimeout(timer); };
  };
}
