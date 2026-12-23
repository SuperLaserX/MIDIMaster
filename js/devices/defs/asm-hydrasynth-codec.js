// ASM Hydrasynth: the SysEx messages of OS 2.2.0 and the places in a patch. docs/devices/asm-hydrasynth.md.
//
// F0 00 20 2B 00 6F <base64> F7; the text holds a CRC-32 (low byte first, no final inversion), the command (u16, low byte
// first) and its data. More than 128 bytes go as pieces (command 16), each acknowledged by 17.

import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { INIT } from './asm-hydrasynth-data.js';

export const PATCH = 2786; // bytes of a patch
export const BANKS = 8;
export const DELUXE_BANKS = 18; // A-H, then the Upper and the Lower sounds of its Multis (M1U-M5U, M1L-M5L)
export const SLOTS = 128;
export const PIECE = 128;
export const PIECES = Math.ceil((PATCH + 4) / PIECE); // a patch travels in 22
export const HEAD = [0xf0, 0x00, 0x20, 0x2b, 0x00, 0x6f];
/** Requests; the answer to each is the next odd number. */
export const CMD = { hello: 0x00, names: 0x02, read: 0x04, write: 0x06, rename: 0x08, load: 0x0a, select: 0x0c, store: 0x14, piece: 0x16, favourites: 0x1c, setFavourites: 0x1e, multi: 0x20, setMulti: 0x22, scale: 0x24, setScale: 0x26, version: 0x28 };
/** What `store` keeps: the bank written last, every bank with the settings and scales, or only those. */
export const KEEP = { bank: 0, all: 1, settings: 2 };

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export function crc(bytes) { let c = 0xffffffff; for (const b of bytes) c = TABLE[(c ^ b) & 255] ^ (c >>> 8); return c >>> 0; }

const text = (bytes) => Array.from(toBase64(Uint8Array.from(bytes)), (c) => c.charCodeAt(0));
function untext(codes) {
  const s = String.fromCharCode(...codes);
  if (!s || s.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) return null;
  try { return fromBase64(s); } catch { return null; }
}

/** One message holding `body` (command, 0, data). */
export function frame(body) {
  const c = crc(body);
  return Uint8Array.from([...HEAD, ...text([c & 255, (c >>> 8) & 255, (c >>> 16) & 255, c >>> 24, ...body]), 0xf7]);
}

/** {cmd, data} of a message, or null. */
export function parse(raw) {
  if (!raw || raw.length < 15 || raw[raw.length - 1] !== 0xf7 || HEAD.some((b, i) => raw[i] !== b)) return null;
  const b = untext(raw.slice(HEAD.length, -1));
  if (!b || b.length < 6) return null;
  const body = b.subarray(4);
  if ((b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0 !== crc(body)) return null;
  return { cmd: body[0] | (body[1] << 8), data: body.slice(2) };
}

/** `body` as the messages it goes out in. */
export function messages(body) {
  if (body.length <= PIECE) return [frame(body)];
  const n = Math.ceil(body.length / PIECE);
  return Array.from({ length: n }, (_, i) => frame([CMD.piece, 0, i, n, ...body.slice(i * PIECE, (i + 1) * PIECE)]));
}

/** {part, parts, bytes} of a piece, or null. */
export function pieceOf(m) { return m?.cmd === CMD.piece && m.data.length > 2 && m.data[0] < m.data[1] ? { part: m.data[0], parts: m.data[1], bytes: m.data.slice(2) } : null; }

/** Whole messages from a list: [{cmd, data, raws}]; pieces out of order or left over are given as they are. */
export function join(raws) {
  const out = [];
  let open = null;
  const flush = () => { if (open) out.push(...open.raws.map((raw) => ({ ...parse(raw), raws: [raw] }))); open = null; };
  for (const raw of raws) {
    const m = parse(raw);
    const p = pieceOf(m);
    if (!p) { flush(); out.push(m ? { ...m, raws: [raw] } : { cmd: null, data: null, raws: [raw] }); continue; }
    if (p.part === 0) { flush(); open = { parts: p.parts, raws: [], bytes: [] }; }
    if (!open || open.parts !== p.parts || p.part !== open.raws.length) { flush(); out.push({ ...m, raws: [raw] }); continue; }
    open.raws.push(raw); open.bytes.push(...p.bytes);
    if (open.raws.length === open.parts) { const [a, b, ...data] = open.bytes; out.push({ cmd: a | (b << 8), data: Uint8Array.from(data), raws: open.raws }); open = null; }
  }
  flush();
  return out;
}

const placeIn = (banks) => (bank, slot) => {
  // a place outside the banks is written all the same, over whatever is there
  if (!(Number.isInteger(bank) && bank >= 0 && bank < banks && Number.isInteger(slot) && slot >= 0 && slot < SLOTS)) throw new RangeError(`There is no patch ${bank}:${slot}.`);
  return [bank, slot];
};
const multiAt = placeIn(5);
const whole = (d) => { if (d.length !== PATCH) throw new RangeError('Not a Hydrasynth patch.'); return Array.from(d); };
const scaleAt = (n) => { if (!(Number.isInteger(n) && n >= 0 && n < 32)) throw new RangeError(`There is no user scale ${n + 1}.`); return n; };

/** The messages for a model with so many banks of patches and bytes of favourites. */
export const messagesFor = (banks = BANKS, favourites = 64, place = placeIn(banks)) => ({
  hello: () => frame([CMD.hello, 0]),
  version: () => frame([CMD.version, 0]),
  names: (bank) => frame([CMD.names, 0, place(bank, 0)[0]]),
  read: (bank, slot) => frame([CMD.read, 0, ...place(bank, slot)]),
  write: (bank, slot, d) => messages([CMD.write, 0, ...place(bank, slot), ...whole(d)]),
  load: (d) => messages([CMD.load, 0, ...whole(d)]),
  select: (bank, slot) => frame([CMD.select, 0, ...place(bank, slot)]),
  store: (what = KEEP.bank) => frame([CMD.store, 0, what]),
  got: (part, parts) => frame([CMD.piece + 1, 0, part, parts]),
  favourites: () => frame([CMD.favourites, 0]),
  setFavourites: (d) => { if (d.length !== favourites) throw new RangeError('Not a favourites list.'); return messages([CMD.setFavourites, 0, ...d]); },
  scale: (n) => frame([CMD.scale, 0, scaleAt(n)]),
  setScale: (n, d) => { if (d.length !== SCALE) throw new RangeError('Not a user scale.'); return messages([CMD.setScale, 0, scaleAt(n), ...d]); },
  // the Deluxe's Multis: banks 0-4; with 128 added, `names` gives theirs
  multiNames: (bank) => frame([CMD.names, 0, 128 + multiAt(bank, 0)[0]]),
  multi: (bank, slot) => frame([CMD.multi, 0, ...multiAt(bank, slot)]),
  setMulti: (bank, slot, d) => { if (d.length !== 128) throw new RangeError('Not a Multi.'); return messages([CMD.setMulti, 0, ...multiAt(bank, slot), ...d]); },
});
export const M = messagesFor();

/** The answer a piece from the unit waits for before the next one comes (none after the last). */
export function answer(raw) {
  const p = pieceOf(parse(raw));
  return p && p.part < p.parts - 1 ? M.got(p.part, p.parts) : null;
}

// ------------------------------------------------------------------ the unit's own Send Patch / Send All (System Setup)
const PANEL = [0xf0, 0x00, 0x20, 0x2b];
const ONE = [0x01, 0x03, 0x05, 0x07];
const ALL = [0x02, 0x04, 0x06, 0x08];
const END = [0x01, 0x02, 0x03, 0x04];
/** {number: null | the patch's number, data} of a patch sent from the unit's panel, {end: true} of the message closing them, or null. */
export function panelPatch(raw, banks = BANKS) {
  if (!raw || raw.length < 9 || PANEL.some((b, i) => raw[i] !== b)) return null;
  const is = (k) => k.every((b, i) => raw[4 + i] === b);
  if (is(END) && raw.length === 9) return { end: true };
  const all = is(ALL);
  if (!all && !is(ONE)) return null;
  const b = untext(raw.slice(8, -1));
  const at = all ? 2 : 0;
  if (!b || b.length !== at + PATCH + 4) return null;
  const data = b.slice(at, at + PATCH);
  const c = b.subarray(at + PATCH);
  if (((c[0] << 24) | (c[1] << 16) | (c[2] << 8) | c[3]) >>> 0 !== crc(data)) return null;
  const number = all ? (b[0] << 8) | b[1] : null;
  return number !== null && number >= banks * SLOTS ? null : { number, data };
}

// ------------------------------------------------------------------ a patch
/** Byte offset of parameter `i` (the OS's own numbering). */
export const at = (i) => 2 * (i < 799 ? i + 10 : i + 84);
export const word = (d, o) => { const v = d[o] | (d[o + 1] << 8); return v > 32767 ? v - 65536 : v; };
export const setWord = (d, o, v) => { d[o] = v & 255; d[o + 1] = (v >> 8) & 255; };
export const get = (d, i) => word(d, at(i));
export const set = (d, i, v) => setWord(d, at(i), v);

export const CATEGORY_AT = 4;
export const NAME_AT = 5;
export const NAME_LENGTH = 16;
export const COLOUR_AT = 22;
export const TEMPO_AT = 24; // the tempo again (parameter 392)
export const FLAGS_AT = 466; // Warm mode 1, Snap 2
export const VIBRATO_AT = 2458; // tenths of parameter 11
export const MACRO = { depth: at(535), target: at(599), button: at(663), module: at(727), value: at(791), list: 412, name: 1626 };
export const MATRIX = { depth: at(407), source: at(439), target: at(471), module: at(503) };
const MAGIC = [0x45, 0x54, 0x43, 0x44]; // 'ETCD': the part added by OS 2 is there; without it the unit fills that part again
const MAGIC_AT = 0x6e2;
const VERSION = 220;

/** The unit's Init patch; with a ribbon, the ribbon's own start values too. */
export function initPatch(ribbon = false) {
  const d = new Uint8Array(PATCH);
  for (const [w, n, v] of INIT) for (let i = 0; i < n; i++) setWord(d, 2 * (w + i), v);
  d.set(MAGIC, MAGIC_AT);
  if (ribbon) for (const [i, v] of [[207, 1], [208, 4], [212, 1], [213, 1], [214, 1]]) set(d, i, v);
  return d;
}

/**
 * Patch bytes from the unit or a file as OS 2.2.0 keeps them, or null: patches of older versions are converted as the OS
 * does when one is written to it.
 */
export function patchFrom(bytes, voices = 8) {
  if (bytes?.length !== PATCH || bytes[NAME_AT] < 32 || bytes[NAME_AT] > 126) return null;
  const d = Uint8Array.from(bytes);
  const v = word(d, 0);
  const old = v > 999;
  // before 1.5.0 two modules were numbered two lower and their parameters fourteen lower
  const early = old ? v < 0x3a99 : v < 150;
  if (early) {
    const shift = (target, module, n) => {
      for (let i = 0; i < n; i++) if ([30, 31].includes(word(d, module + 2 * i))) {
        setWord(d, module + 2 * i, word(d, module + 2 * i) + 2);
        setWord(d, target + 2 * i, word(d, target + 2 * i) + 14);
      }
    };
    shift(MATRIX.target, MATRIX.module, 32);
    shift(MACRO.target, MACRO.module, 64);
  }
  if (early || MAGIC.some((b, i) => d[MAGIC_AT + i] !== b)) {
    const init = initPatch();
    for (let i = 799; i <= 1144; i++) if (i < 1084 || (i - 1084) % 5 < 4 || i > 1108) if (i < 1122 || i > 1129) set(d, i, i >= 1109 && i <= 1113 ? -100 : get(init, i));
    if (voices === 16) for (let i = 1122; i < 1130; i++) set(d, i, 128);
    d.set(MAGIC, MAGIC_AT);
  }
  const sources = (f) => { for (let i = 0; i < 32; i++) setWord(d, MATRIX.source + 2 * i, f(word(d, MATRIX.source + 2 * i))); };
  let changed = false;
  if (old ? v <= 0x3b5f : v < 0x99) { sources((s) => (s < 20 || s > 159 ? s : s < 26 ? s + 1 : s < 31 ? s + 2 : s === 31 ? 20 : s + 3)); changed = true; }
  const second = old ? v < (voices === 16 ? 0x3e95 : 0x3e94) : v < 0xa1 || v === 0xaa;
  if (second) { for (let i = 1114; i < 1114 + voices; i++) set(d, i, 128); sources((s) => (s > 32 ? s + 2 : s)); }
  if (old ? v <= 0x3eac : second) { set(d, 1144, 32); changed = true; }
  if (v >= 0x3e94 && v <= 0x3e99) { const x = get(d, 11); set(d, 11, Math.trunc(x / 10)); setWord(d, VIBRATO_AT, x % 10); changed = true; }
  if (changed) setWord(d, 0, VERSION);
  if (word(d, COLOUR_AT) < 1 || word(d, COLOUR_AT) > 32) setWord(d, COLOUR_AT, 1);
  return d;
}

/** Bank label: A-H, M1U-M5U, M1L-M5L. */
export const bankName = (b) => (b < 8 ? 'ABCDEFGH'[b] : `M${((b - 8) % 5) + 1}${b < 13 ? 'U' : 'L'}`);
/** Slot label: A001-H128, M1U 001. */
export const slotName = (bank, slot) => `${bankName(bank)}${bank < 8 ? '' : ' '}${String(slot + 1).padStart(3, '0')}`;

// ------------------------------------------------------------------ user scales
export const SCALE = 17 + 4 * 128; // name, then per key (sounding note - its own note) x 10000 a semitone
export const readScale = (d, k) => new DataView(d.buffer, d.byteOffset, d.byteLength).getInt32(17 + 4 * k, true);
export const writeScale = (d, k, v) => new DataView(d.buffer, d.byteOffset, d.byteLength).setInt32(17 + 4 * k, v, true);
