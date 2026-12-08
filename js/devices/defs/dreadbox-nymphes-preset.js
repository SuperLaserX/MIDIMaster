// Dreadbox Nymphes preset: the SysEx frame and its protobuf body (firmware 2.1).
//
// Frame (Dreadbox, "Nymphes V2 Firmware Updates" 1.4; the sender FUN_0803a01c of the 2.1 image at 0x08014000):
//   F0 00 21 35 00 06 FF AA BB PP | CRC lo, CRC hi | payload as nibbles, low first | F7
//   FF: 00 load without saving, 01 write to memory (the unit sends 01); AA: 00 user, 01 factory; BB bank 1-7 (A-G);
//   PP preset 1-7. CRC: CRC-8, polynomial 0x31, init 0, over the payload bytes (the table at 0x080B3B88).
// Payload: the nanopb encoding of message `preset` (the schema in nymphes-osc's preset.proto, matched field for field
// by the firmware's own nanopb descriptors at 0x080AADEC-0x080AB078: 28 / 6 / 12+8 / 8+4 / 4 / 22 fields). Its size
// varies: 1048 bytes when the 16 optional fields (reverb depth of the four modulation sources) are absent.
//
// The editor keeps a preset as a fixed layout (MODEL_SIZE bytes): every float field as a float32, every integer
// field as an int32 (little-endian), then one presence byte per optional field, so a preset decodes and encodes
// back to the same bytes.

export const BASIC = ['wave', 'lvl', 'sub', 'noise', 'osc_lfo', 'cut', 'reson', 'cut_eg', 'a1', 'd1', 's1', 'r1', 'lfo_rate', 'lfo_wave',
  'pw', 'glide', 'dtune', 'chord', 'osc_eg', 'hpf', 'track', 'cut_lfo', 'a2', 'd2', 's2', 'r2', 'lfo_delay', 'lfo_fade'];
export const REVERB = ['size', 'decay', 'filter', 'mix'];
export const SOURCES = ['lfo_2', 'mod_w', 'velo', 'after']; // the four modulation sources (top fields 3-6)
const EXTRA_LFO2 = ['lfo_1_rate', 'lfo_1_wave', 'lfo_1_delay', 'lfo_1_fade', 'lfo_2_rate', 'lfo_2_wave', 'lfo_2_delay', 'lfo_2_fade',
  'reverb_size', 'reverb_decay', 'reverb_filter', 'reverb_mix'];
const EXTRA_MOD = ['lfo_2_rate', 'lfo_2_wave', 'lfo_2_delay', 'lfo_2_fade', 'reverb_size', 'reverb_decay', 'reverb_filter', 'reverb_mix'];
const LFO_SETTINGS = ['lfo_1_speed_mode', 'lfo_1_sync_mode', 'lfo_2_speed_mode', 'lfo_2_sync_mode'];
const CHORD = ['root', 'semi_1', 'semi_2', 'semi_3', 'semi_4', 'semi_5'];

// the message tree: [field number, name, kind, sub-fields | null, required count]
// kinds: 'msgf' (a message of floats), 'msgi' (a message of varints), 'f' (float), 'i' (varint)
const TOP = [
  [1, 'main', 'msgf', BASIC], [2, 'reverb', 'msgf', REVERB], [3, 'lfo_2', 'msgf', BASIC], [4, 'mod_w', 'msgf', BASIC],
  [5, 'velo', 'msgf', BASIC], [6, 'after', 'msgf', BASIC], [7, 'lfo_settings', 'msgi', LFO_SETTINGS], [8, 'legato', 'i'],
  [9, 'voice_mode', 'i'],
  ...Array.from({ length: 8 }, (_, k) => [10 + k, `chord_${k + 1}`, 'msgi', CHORD]),
  [18, 'extra_lfo_2', 'msgf', EXTRA_LFO2, 8], [19, 'extra_mod_w', 'msgf', EXTRA_MOD, 4], [20, 'extra_velo', 'msgf', EXTRA_MOD, 4],
  [21, 'extra_after', 'msgf', EXTRA_MOD, 4], [22, 'amp_level', 'f'],
];

// ------------------------------------------------------------------ the fixed layout
/** key ("main.cut", "voice_mode", "chord_3.semi_2") -> {offset, kind: 'f' | 'i'} */
export const FIELDS = new Map();
/** Presence byte offsets of the optional fields (key -> offset). */
export const PRESENT = new Map();
export const MODEL_SIZE = (() => {
  let o = 0;
  const add = (key, kind) => { FIELDS.set(key, { offset: o, kind }); o += 4; };
  for (const [, name, kind, subs] of TOP) {
    if (kind === 'msgf' || kind === 'msgi') for (const s of subs) add(`${name}.${s}`, kind === 'msgf' ? 'f' : 'i');
    else add(name, kind);
  }
  for (const [, name, , subs, req] of TOP) if (req != null) for (const s of subs.slice(req)) PRESENT.set(`${name}.${s}`, o++);
  return o;
})();

const view = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength);
export const getF = (d, key) => view(d).getFloat32(FIELDS.get(key).offset, true);
export const setF = (d, key, v) => { view(d).setFloat32(FIELDS.get(key).offset, v, true); const p = PRESENT.get(key); if (p != null) d[p] = 1; };
export const getI = (d, key) => view(d).getInt32(FIELDS.get(key).offset, true);
export const setI = (d, key, v) => view(d).setInt32(FIELDS.get(key).offset, v, true);

// ------------------------------------------------------------------ protobuf (the subset nanopb writes here)
function varint(out, v) {
  let x = BigInt.asUintN(64, BigInt(v)); // negative int32: ten bytes, as protobuf does
  do { let b = Number(x & 0x7fn); x >>= 7n; if (x) b |= 0x80; out.push(b); } while (x);
}
const tag = (out, field, wire) => varint(out, (field << 3) | wire);
function readVarint(b, st) {
  let x = 0n, s = 0n, c;
  do { if (st.i >= b.length) throw new Error('Nymphes preset: the data ends inside a number.'); c = b[st.i++]; x |= BigInt(c & 0x7f) << s; s += 7n; } while (c & 0x80);
  return x;
}

/** The protobuf payload (without CRC) of a preset in the fixed layout. */
export function encodePayload(d) {
  const out = [];
  const dv = view(d);
  const f32 = (key) => { const o = FIELDS.get(key).offset; out.push(d[o], d[o + 1], d[o + 2], d[o + 3]); };
  for (const [field, name, kind, subs, req] of TOP) {
    if (kind === 'f') { tag(out, field, 5); f32(name); continue; }
    if (kind === 'i') { tag(out, field, 0); varint(out, dv.getInt32(FIELDS.get(name).offset, true)); continue; }
    const inner = [];
    subs.forEach((s, k) => {
      const key = `${name}.${s}`;
      if (req != null && k >= req && !d[PRESENT.get(key)]) return; // an optional field left out
      const o = FIELDS.get(key).offset;
      if (kind === 'msgf') { tag(inner, k + 1, 5); inner.push(d[o], d[o + 1], d[o + 2], d[o + 3]); }
      else { tag(inner, k + 1, 0); varint(inner, dv.getInt32(o, true)); }
    });
    tag(out, field, 2);
    varint(out, inner.length);
    out.push(...inner);
  }
  return Uint8Array.from(out);
}

/** The fixed layout of a protobuf payload. Throws on data the Nymphes would refuse (a required field missing). */
export function decodePayload(b) {
  const d = new Uint8Array(MODEL_SIZE);
  const dv = view(d);
  const seen = new Set();
  const byField = new Map(TOP.map((t) => [t[0], t]));
  const st = { i: 0 };
  const need = (n) => { if (st.i + n > b.length) throw new Error('Nymphes preset: the data ends inside a field.'); };
  const skip = (wire) => { if (wire === 0) readVarint(b, st); else if (wire === 5) { need(4); st.i += 4; } else if (wire === 1) { need(8); st.i += 8; } else if (wire === 2) { const n = Number(readVarint(b, st)); need(n); st.i += n; } else throw new Error(`Nymphes preset: wire type ${wire}.`); };
  while (st.i < b.length) {
    const t = Number(readVarint(b, st));
    const field = t >> 3, wire = t & 7;
    const top = byField.get(field);
    if (!top) { skip(wire); continue; }
    const [, name, kind, subs] = top;
    if (kind === 'f' && wire === 5) { need(4); d.set(b.subarray(st.i, st.i + 4), FIELDS.get(name).offset); st.i += 4; seen.add(name); continue; }
    if (kind === 'i' && wire === 0) { dv.setInt32(FIELDS.get(name).offset, Number(BigInt.asIntN(32, readVarint(b, st))), true); seen.add(name); continue; }
    if (wire !== 2) { skip(wire); continue; }
    const len = Number(readVarint(b, st));
    need(len);
    const end = st.i + len;
    while (st.i < end) {
      const t2 = Number(readVarint(b, st));
      const k = (t2 >> 3) - 1, w2 = t2 & 7;
      const s = subs[k];
      if (s == null) { skip(w2); continue; }
      const key = `${name}.${s}`;
      const o = FIELDS.get(key).offset;
      if (kind === 'msgf' && w2 === 5) { need(4); d.set(b.subarray(st.i, st.i + 4), o); st.i += 4; }
      else if (kind === 'msgi' && w2 === 0) dv.setInt32(o, Number(BigInt.asIntN(32, readVarint(b, st))), true);
      else { skip(w2); continue; }
      seen.add(key);
      const p = PRESENT.get(key);
      if (p != null) d[p] = 1;
    }
    st.i = end;
  }
  for (const key of FIELDS.keys()) if (!PRESENT.has(key) && !seen.has(key)) throw new Error(`Nymphes preset: ${key} is missing.`);
  return d;
}

// ------------------------------------------------------------------ the SysEx frame
export const HEADER = [0xf0, 0x00, 0x21, 0x35, 0x00, 0x06];
const CRC_TABLE = Array.from({ length: 256 }, (_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 0x80 ? ((c << 1) ^ 0x31) & 0xff : (c << 1) & 0xff; return c; });
export const crc8 = (bytes) => bytes.reduce((c, x) => CRC_TABLE[c ^ x], 0);

export const isFrame = (raw) => raw?.length > 12 && HEADER.every((x, i) => raw[i] === x) && raw[raw.length - 1] === 0xf7;

/** A preset frame: {flag, page, bank (1-7), preset (1-7), data (fixed layout; null when the CRC fails, as the unit
 *  refuses it), crcOk, payload} or null when it is not a preset frame. */
export function decodeFrame(raw) {
  if (!isFrame(raw) || (raw.length - 13) % 2) return null;
  const n = (raw.length - 13) / 2;
  const payload = new Uint8Array(n);
  for (let k = 0; k < n; k++) payload[k] = (raw[12 + 2 * k] & 15) | ((raw[13 + 2 * k] & 15) << 4);
  const crc = (raw[10] & 15) | ((raw[11] & 15) << 4);
  const crcOk = crc === crc8(payload);
  return { flag: raw[6], page: raw[7], bank: raw[8], preset: raw[9], data: crcOk ? decodePayload(payload) : null, crcOk, payload };
}

/** The frame for preset data `d`: flag 0 loads it (not saved), 1 writes it to page / bank / preset. */
export function encodeFrame(d, { flag = 0, page = 0, bank = 1, preset = 1 } = {}) {
  const payload = encodePayload(d);
  const c = crc8(payload);
  const out = [...HEADER, flag, page, bank, preset, c & 15, c >> 4];
  for (const x of payload) out.push(x & 15, x >> 4);
  out.push(0xf7);
  return Uint8Array.from(out);
}
