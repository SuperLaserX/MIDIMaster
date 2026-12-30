// Sonicware SmplTrek: its drum kit files (.stk), as its own system 3.2 writes and reads them (docs/devices/sonicware-smpltrek.md).
//   16 bytes  "VDK0", size, 0, number of parts
//   "KTDT"    16 + 1074h bytes: 15 pads of 118h bytes (100h of them the path of the sample), then the settings of the kit
//   "ISDT"    one for each pad with a sound: 16 bytes ("ISDT", size, pad, 1), then the whole WAV file, filled up to 4 bytes
// In the editor a kit is the 1074h bytes, then for each pad the number of its sound in the store below, the pad shown, and the name.
export const PADS = 15, PAD = 0x118, PATH = 0x100, KIT = 0x1074, IDS = KIT, SHOWN = KIT + 4 * PADS, NAME_AT = SHOWN + 1, NAME_LENGTH = 24, SIZE = NAME_AT + NAME_LENGTH;
export const POOL_AUDIO = 'SmplTrek/Pool/Audio';
/** The longest sound of a pad: 5.4 seconds, 2.7 in stereo (its manual), at 48 kHz. */
export const LONGEST = 5.4;

// the sounds of the open kits: one WAV file each, found by the number in the kit
const sounds = new Map(); let last = 0;
export const keepSound = (bytes) => { for (const [n, b] of sounds) if (b.length === bytes.length && b.every((x, i) => x === bytes[i])) return n; sounds.set(++last, Uint8Array.from(bytes)); return last; };
const view = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength);
const tag = (b, at) => String.fromCharCode(...b.subarray(at, at + 4));
export const idOf = (d, p) => view(d).getUint32(IDS + 4 * p, true);
export const soundOf = (d, p) => sounds.get(idOf(d, p)) ?? null;
export const setSound = (d, p, bytes) => { view(d).setUint32(IDS + 4 * p, bytes ? keepSound(bytes) : 0, true); return d; };

const text = (b, at, most) => { let s = ''; for (let i = at; i < at + most && b[i]; i++) s += String.fromCharCode(b[i]); return s; };
const put = (b, at, most, s) => { b.fill(0, at, at + most); [...String(s)].slice(0, most - 1).forEach((c, i) => { b[at + i] = c.charCodeAt(0) & 255; }); };
export const pathOf = (d, p) => text(d, p * PAD, PATH), setPath = (d, p, s) => { put(d, p * PAD, PATH, s); return d; };
export const stem = (s) => String(s).replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '');
/** Letters a file name on the card can have. */
export const cleanName = (s) => [...String(s ?? '')].filter((c) => c >= ' ' && c <= '~' && !/["*/:<>?\\|]/.test(c)).join('').trim().slice(0, NAME_LENGTH - 1).replace(/[. ]+$/, '');
export const kitName = (d) => text(d, NAME_AT, NAME_LENGTH), setKitName = (d, s) => { put(d, NAME_AT, NAME_LENGTH, cleanName(s)); return d; };

// ---------------------------------------------------------------- values: [place, kind, lowest, highest]
const FIELDS = { level: [0x100, 'u', 0, 127], pan: [0x101, 's', -63, 63], slope: [0x102, 's', -63, 63], pitch: [0x104, 'l', -1200, 1200], send: [0x110, 'u', 0, 127], choke: [0x111, 'u', 0, 6], color: [0x112, 'u', 0, 29] };
export function value(d, p, key) {
  if (key === 'reverse') return (view(d).getUint16(0x106a, true) >> p) & 1;
  const [at, kind] = FIELDS[key], a = p * PAD + at; return kind === 'l' ? view(d).getInt32(a, true) : kind === 's' ? view(d).getInt8(a) : d[a];
}
export function setValue(d, p, key, v) {
  if (key === 'reverse') { const x = view(d), was = x.getUint16(0x106a, true); x.setUint16(0x106a, v ? was | (1 << p) : was & ~(1 << p), true); return d; }
  const [at, kind, lo, hi] = FIELDS[key], a = p * PAD + at, n = Math.max(lo, Math.min(hi, Math.round(v))); if (kind === 'l') view(d).setInt32(a, n, true); else if (kind === 's') view(d).setInt8(a, n); else d[a] = n; return d;
}
export const kitLevel = (d) => d[0x1070], setKitLevel = (d, v) => { d[0x1070] = Math.max(0, Math.min(127, v)); return d; };
export const lofi = (d) => view(d).getUint16(0x1068, true) & 1, setLofi = (d, v) => { view(d).setUint16(0x1068, v ? 1 : 0, true); return d; };
/** An empty kit with the values that the unit gives a new one. */
export function makeKit(name = 'New kit') {
  const d = new Uint8Array(SIZE); for (let p = 0; p < PADS; p++) { d[p * PAD + 0x100] = 100; d[p * PAD + 0x103] = 127; d[p * PAD + 0x112] = p; } d[0x1070] = 100; return setKitName(d, name);
}
export const clearPad = (d, p) => { setPath(d, p, ''); return setSound(d, p, null); };

// ---------------------------------------------------------------- the file
const wrong = (why) => new Error(`This is not a complete SmplTrek kit: ${why}.`);
/** The parts of a file: [{ tag, at, size, a, b }]. */
function partsOf(b) {
  if (b.length < 32 || tag(b, 0) !== 'VDK0') throw wrong('it does not start with VDK0'); const v = view(b), count = v.getUint32(12, true), out = []; let at = 16;
  for (let i = 0; i < count; i++) {
    if (at + 16 > b.length) throw wrong('it ends too early'); const size = v.getUint32(at + 4, true); if (size < 16 || at + size > b.length) throw wrong('it ends too early');
    out.push({ tag: tag(b, at), at: at + 16, size: size - 16, a: v.getUint32(at + 8, true), b: v.getUint32(at + 12, true) }); at += size;
  }
  return out;
}
export function readKit(bytes, name = 'Kit') {
  const b = Uint8Array.from(bytes), parts = partsOf(b), kit = parts.find((x) => x.tag === 'KTDT'); if (!kit || kit.size !== KIT) throw wrong('the settings are not there');
  const d = new Uint8Array(SIZE); d.set(b.subarray(kit.at, kit.at + KIT));
  for (const x of parts) if (x.tag === 'ISDT' && x.a < PADS && x.size) setSound(d, x.a, wavOf(b.subarray(x.at, x.at + x.size)));
  return setKitName(d, stem(name));
}
/** Without the bytes that fill the part up to 4. */
function wavOf(b) { if (b.length < 12 || tag(b, 0) !== 'RIFF') return b; const n = view(b).getUint32(4, true) + 8; return n <= b.length && b.length - n < 4 ? b.subarray(0, n) : b; }
export const isKitFile = (b) => { try { return partsOf(b).some((x) => x.tag === 'KTDT' && x.size === KIT); } catch { return false; } };
/** The pads that name a sound which is not here: they cannot be saved. */
export const missing = (d) => Array.from({ length: PADS }, (_, p) => p).filter((p) => pathOf(d, p) && !soundOf(d, p));
/** The file as the unit makes it for its pool: the sounds are inside. */
export function writeKit(d) {
  const pads = Array.from({ length: PADS }, (_, p) => p).filter((p) => pathOf(d, p) && soundOf(d, p)), up = (n) => (n + 3) & ~3, size = 16 + 16 + KIT + pads.reduce((n, p) => n + 16 + up(soundOf(d, p).length), 0);
  const b = new Uint8Array(size), v = view(b), head = (at, t, ...n) => { [...t].forEach((c, i) => { b[at + i] = c.charCodeAt(0); }); n.forEach((x, i) => v.setUint32(at + 4 + 4 * i, x, true)); };
  head(0, 'VDK0', size, 0, 1 + pads.length); head(16, 'KTDT', 16 + KIT, 0, 1); b.set(d.subarray(0, KIT), 32); let at = 32 + KIT;
  for (const p of pads) { const w = soundOf(d, p); head(at, 'ISDT', 16 + up(w.length), p, 1); b.set(w, at + 16); at += 16 + up(w.length); }
  return b;
}
