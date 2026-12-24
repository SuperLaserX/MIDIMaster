// Alesis Strike: its kit files (.skt) and the trigger setup it sends as SysEx. The OS (1.50) copies a kit's header and pads
// byte for byte into its memory, so every place here is the one its own pages change (docs/devices/alesis-strike.md).
//
//   .skt   "KIT " 2Ch bytes, 24 times "inst" 48h bytes, "str " (the instruments' paths under Instruments, each ending in 0);
//          the file is filled up to 4 bytes. Lengths are 32-bit, low byte first.
//   header 02 level, 08 reverb, 0C and 18 the effects 1 and 2, 24 compressor, 27 equalizer
//   pad    00 its trigger (4 letters), 04 and 18 the layers A and B (14h bytes: the path's number, -1 none, then the values),
//          2C sends, 30 playing, 33 what it sends over MIDI
//
// The editor's kit: the pad shown, the kit's name (the file's name), header and pads as in the file, then the path of each of
// the 48 layers.
export const PADS = 24, HEADER = 0x2c, PAD_BYTES = 0x48, LAYER_BYTES = 0x14, PATH = 128, NAME = 62;
export const FILE_PART = HEADER + PADS * PAD_BYTES, AT = 64, PATHS = AT + FILE_PART, KIT = PATHS + 2 * PADS * PATH;
/** The pads in the order of the maker's kits: file code, the unit's word, the note it stands on. */
export const PAD_LIST = [['K1H ', 'Kick1 Head', 36], ['K2H ', 'Kick2 Head', 37], ['S1H ', 'Snare Head', 38], ['S1R ', 'Snare Rim', 40], ['T1H ', 'Tom1 Head', 50], ['T1R ', 'Tom1 Rim', 82], ['T2H ', 'Tom2 Head', 47], ['T2R ', 'Tom2 Rim', 80],
  ['T3H ', 'Tom3 Head', 43], ['T3R ', 'Tom3 Rim', 75], ['T4H ', 'Tom4 Head', 41], ['T4R ', 'Tom4 Rim', 73], ['H1B ', 'HiHat Bow', 8], ['H1E ', 'HiHat Edge', 7], ['H1F ', 'HiHat Foot', 22], ['C1B ', 'Crash1 Bow', 48], ['C1E ', 'Crash1 Edge', 49],
  ['C2B ', 'Crash2 Bow', 60], ['C2E ', 'Crash2 Edge', 57], ['C3B ', 'Crash3 Bow', 28], ['C3E ', 'Crash3 Edge', 55], ['R1D ', 'Ride1 Bell', 53], ['R1B ', 'Ride1 Bow', 51], ['R1E ', 'Ride1 Edge', 59]];
const ORDER = new Map(PAD_LIST.map(([c], i) => [c, i]));
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const tag = (b, o) => String.fromCharCode(...b.subarray(o, o + 4));
export const padAt = (p) => AT + HEADER + p * PAD_BYTES;
export const layerAt = (p, l) => padAt(p) + 4 + l * LAYER_BYTES;
const textAt = (d, o, n) => { let e = o; while (e < o + n && d[e]) e++; return new TextDecoder('latin1').decode(d.subarray(o, e)); };
const putText = (d, o, n, t) => { d.fill(0, o, o + n); for (let i = 0; i < Math.min(t.length, n - 1); i++) d[o + i] = t.charCodeAt(i) & 255; };
const pathPlace = (p, l) => PATHS + (2 * p + l) * PATH;
export const kitName = (d) => textAt(d, 1, NAME + 1);
export const setKitName = (d, t) => { putText(d, 1, NAME + 1, String(t).trim()); return d; };
/** The instrument of a layer: its path without .sin ("Kicks/808 Kick"), '' for none. */
export const instrumentAt = (d, p, l) => textAt(d, pathPlace(p, l), PATH);
export const hasLayer = (d, p, l) => !!d[pathPlace(p, l)];
const LONG = PATH - 1;
/** What a layer plays with when it had no instrument: as the maker's instruments bring it. */
const PLAIN = [75, 0, 99, 0, 0, 0, 0, 99, 0, 0, 0, 0, 83, 0, 127, 0, 0, 0];
export function setInstrument(d, p, l, path) {
  const had = hasLayer(d, p, l), o = layerAt(p, l);
  putText(d, pathPlace(p, l), PATH, path);
  if (path && !had) d.set(PLAIN, o + 2);
  if (!path) d.set([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 127, 0, 0, 0], o + 2);
  d[o] = d[o + 1] = path ? 0 : 255;
}

export const isKitFile = (b) => b?.length >= 8 + HEADER && tag(b, 0) === 'KIT ' && u32(b, 4) === HEADER;
export function readKit(b, name = 'Kit') {
  if (!isKitFile(b)) throw new Error('This is not a Strike kit (.skt).');
  if (b[8]) throw new Error('This kit is of a later version than the editor knows.');
  const d = new Uint8Array(KIT), pads = []; let strings = [], at = 8 + HEADER, named = false;
  d.set(b.subarray(8, 8 + HEADER), AT); setKitName(d, name.replace(/\.skt$/i, ''));
  while (at + 8 <= b.length) {
    const t = tag(b, at), n = u32(b, at + 4), x = b.subarray(at + 8, at + 8 + n);
    if (x.length < n) throw new Error('This kit file is damaged: it ends too early.');
    if (t === 'inst') { if (n !== PAD_BYTES) throw new Error('This kit file is damaged (a pad of another size).'); pads.push(x); }
    if (t === 'str ') { strings = new TextDecoder('latin1').decode(x).split('\0'); named = true; }
    at += 8 + n;
  }
  if (!named) throw new Error('This kit file is damaged: its list of instruments is missing.');
  const seen = new Set();
  for (const x of pads) {
    const p = ORDER.get(tag(x, 0));
    if (p === undefined || seen.has(p)) throw new Error('This kit file has a pad the Strike does not know.');
    seen.add(p); d.set(x, padAt(p));
    for (const l of [0, 1]) {
      const o = 4 + l * LAYER_BYTES, i = ((x[o] | (x[o + 1] << 8)) << 16) >> 16, s = i < 0 ? '' : strings[i];
      if (s === undefined) throw new Error('This kit file is damaged: an instrument has no name.');
      const path = s.replace(/\.sin$/i, '');
      if (path.length > LONG) throw new Error(`The instrument's path is too long for the editor: ${path}`);
      putText(d, pathPlace(p, l), PATH, path); d[layerAt(p, l)] = d[layerAt(p, l) + 1] = path ? 0 : 255;
    }
  }
  for (let p = 0; p < PADS; p++) if (!seen.has(p)) plainPad(d, p);
  return d;
}
export function writeKit(d) {
  const strings = [], out = [], u = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24], put = (t, x) => out.push(...Array.from(t, (c) => c.charCodeAt(0)), ...u(x.length), ...x);
  put('KIT ', d.subarray(AT, AT + HEADER));
  for (let p = 0; p < PADS; p++) {
    const x = Uint8Array.from(d.subarray(padAt(p), padAt(p) + PAD_BYTES));
    for (const l of [0, 1]) {
      const path = instrumentAt(d, p, l), o = 4 + l * LAYER_BYTES; let i = -1;
      if (path) { const s = `${path}.sin`; i = strings.indexOf(s); if (i < 0) i = strings.push(s) - 1; }
      x[o] = i & 255; x[o + 1] = (i >> 8) & 255;
    }
    put('inst', x);
  }
  const s = Array.from(strings.map((t) => `${t}\0`).join(''), (c) => c.charCodeAt(0));
  put('str ', s); while (out.length % 4) out.push(0);
  return Uint8Array.from(out);
}
function plainPad(d, p) {
  const o = padAt(p); d.fill(0, o, o + PAD_BYTES);
  d.set(Array.from(PAD_LIST[p][0], (c) => c.charCodeAt(0)), o);
  for (const l of [0, 1]) setInstrument(d, p, l, '');
  d.set([20, 0, 0, 0, 0, 0, 0, 0, PAD_LIST[p][2], 102, 1], o + 0x2c); d.fill(255, o + 0x38, o + 0x3d);
}
/** A kit of the editor's own. picks: { pad: [path, level, pan, semitones] }. */
export function makeKit(name, picks = {}) {
  const d = new Uint8Array(KIT); setKitName(d, name);
  d.set([99], AT + 2); d[AT + 8] = d[AT + 0x0c] = d[AT + 0x18] = d[AT + 0x24] = d[AT + 0x2b] = 255; d[AT + 0x28] = 15; d[AT + 0x2a] = 60;
  for (let p = 0; p < PADS; p++) {
    plainPad(d, p);
    const x = picks[PAD_LIST[p][1]]; if (!x) continue;
    const o = layerAt(p, 0); setInstrument(d, p, 0, x[0]);
    if (x[1] !== undefined) d[o + 2] = x[1]; if (x[2]) d[o + 3] = x[2] & 255; if (x[3]) d[o + 7] = x[3] & 255;
  }
  return d;
}

// ---------------------------------------------------------------- the trigger setup
export const TRIGGERS = 200, HEAD = [0xf0, 0x00, 0x00, 0x0e, 0x48], SETUP_OP = 0x0d;
export const isUnit = (r) => HEAD.every((b, i) => r?.[i] === b);
export const isSetup = (r) => isUnit(r) && r[5] === SETUP_OP && r.length === 6 + 229 + 1 && r[6 + 1] === 0 && !(r[6] & 0x40);
/** Seven bytes at a time, their top bits first in a byte of their own (the first in bit 6). */
export function pack(d) { const out = []; for (let i = 0; i < d.length; i += 7) { const x = Array.from(d.subarray(i, i + 7)); out.push(x.reduce((a, b, k) => a | ((b >> 7) << (6 - k)), 0), ...x.map((b) => b & 127)); } return out; }
export function unpack(b) { const out = []; for (let i = 0; i < b.length; i += 8) for (let k = 1; k < 8 && i + k < b.length; k++) out.push(b[i + k] | (((b[i] >> (7 - k)) & 1) << 7)); return Uint8Array.from(out); }
export const setupMessage = (d) => Uint8Array.from([...HEAD, SETUP_OP, ...pack(d), 0xf7]);
export const setupOf = (r) => unpack(r.slice(6, -1)).slice(0, TRIGGERS);
