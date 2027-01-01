// Sonicware Liven XFM: its SysEx data transfer and the bytes of a sound, a sound bank and a pattern, from its own system 3.0.46 run in
// an emulator (docs/devices/sonicware-liven-xfm.md).
//
// A transfer is several messages, F0 00 48 04 00 00 03 60 cc ... F7: cc 01 start (kind, size), 02 data, 03 end (CRC-32 of a word that
// belongs to the kind, and the data). The same header with 7F in place of 60 carries a system update: this editor never makes one.
export const HEAD = [0xf0, 0x00, 0x48, 0x04, 0x00, 0x00, 0x03];
const DATA = 0x60, START = 1, BODY = 2, END = 3, STEP = 210;
export const KIND = { sound: 0, bank: 1, pattern: 2, all: 3 };
export const MAGIC = [0x8643ed99, 0xc2d60843, 0x64e7a994, 0x5fd60e07];

const u32 = (b, at) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;
const word = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24];
const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; return c >>> 0; });
export function crc32(...parts) { let c = 0xffffffff; for (const p of parts) for (const x of p) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; }

/** Seven bytes in eight: the top bits first, bit 6 for the first byte. */
export function pack(d) { const o = []; for (let i = 0; i < d.length; i += 7) { let t = 0; const at = o.push(0) - 1; for (let k = 0; k < 7 && i + k < d.length; k++) { const x = d[i + k]; if (x & 128) t |= 64 >> k; o.push(x & 127); } o[at] = t; } return o; }
export function unpack(m) { const o = []; for (let i = 0; i < m.length; i += 8) for (let k = 1; k < 8 && i + k < m.length; k++) o.push(m[i + k] | ((m[i] << k) & 128)); return Uint8Array.from(o); }

export const isOwn = (m) => m[0] === 0xf0 && HEAD.every((x, i) => m[i] === x);
export const isUpdate = (m) => isOwn(m) && m[7] !== DATA;
export const isTransfer = (m) => isOwn(m) && m[7] === DATA && m[8] >= START && m[8] <= END;
const message = (cc, d) => Uint8Array.from([...HEAD, DATA, cc, ...pack(d), 0xf7]);
export function frames(kind, d) {
  const out = [message(START, [...word(kind), ...word(d.length)])];
  for (let i = 0; i < d.length; i += STEP) out.push(message(BODY, d.subarray(i, i + STEP)));
  return [...out, message(END, word(crc32(word(MAGIC[kind]), d)))];
}
/** Takes messages one by one: null while a transfer goes on, else { kind, data, msgs }, or { error } for a damaged one. */
export function collector() {
  let now = null;
  const take = (m) => {
    if (!isTransfer(m)) return null; const b = unpack(m.subarray ? m.subarray(9, m.length - 1) : m.slice(9, -1));
    if (m[8] === START) { now = { kind: u32(b, 0), size: u32(b, 4), parts: [], got: 0, msgs: [m] }; return null; }
    if (!now) return null; now.msgs.push(m);
    if (m[8] === BODY) { now.parts.push(b); now.got += b.length; return null; }
    const { kind, size, parts, got, msgs } = now; now = null; const data = new Uint8Array(got); let at = 0; for (const p of parts) { data.set(p, at); at += p.length; }
    return got !== size || !(kind in MAGIC) || crc32(word(MAGIC[kind]), data) !== u32(b, 0) ? { error: 'The transfer arrived damaged.', kind, msgs } : { kind, data, msgs };
  };
  return { take, get busy() { return !!now; }, reset() { now = null; } };
}
/** Every whole transfer in a list of messages. */
export function transfers(msgs) { const c = collector(); return msgs.map((m) => c.take(m)).filter((x) => x && !x.error); }

// ---------------------------------------------------------------- pieces: name, size with its 16 bytes of header, 0, count
const text = (s) => Array.from(s, (c) => c.charCodeAt(0) & 127);
function piece(tag, count, body) { const o = new Uint8Array(16 + body.length); o.set(text(tag)); o.set(word(o.length), 4); o.set(word(count), 12); o.set(body, 16); return o; }
const join = (...l) => { const o = new Uint8Array(l.reduce((a, x) => a + x.length, 0)); let at = 0; for (const x of l) { o.set(x, at); at += x.length; } return o; };
const namePiece = (s) => { const b = new Uint8Array((s.length + 3) & ~3); b.set(text(s)); return piece('FMNM', s.length, b); };
function pieces(d, from = 0, to = d.length) {
  const out = []; for (let at = from; at + 16 <= to;) { const size = u32(d, at + 4); if (size < 16 || at + size > to) throw new Error('This is not a sound of the Liven XFM.'); out.push({ tag: String.fromCharCode(...d.subarray(at, at + 4)), count: u32(d, at + 12), from: at + 16, to: at + size }); at += size; }
  return out;
}

// ---------------------------------------------------------------- a sound here: its 136 bytes as on the unit, then its name
export const PARAMS = 0x88, NAME = 8, SOUND = PARAMS + NAME, SOUNDS = 16;
/** Four places on the display with a dot, or none, between them: capital letters, numbers and spaces, as the unit offers them. */
export function fitName(s) { let cells = 0, o = '', dot = true; for (const c of String(s).toUpperCase()) { if (c === '.') { if (dot || cells === 4) continue; o += c; dot = true; } else if (/[A-Z0-9 ]/.test(c)) { if (cells === 4) break; cells++; o += c; dot = false; } } return o; }
export const cleanName = (s) => fitName(s).replace(/ +$/, '');
const readName = (d, at) => { let s = ''; for (let i = 0; i < NAME && d[at + i]; i++) s += String.fromCharCode(d[at + i]); return s; };
const writeName = (d, at, s) => { d.fill(0, at, at + NAME); d.set(text(s.slice(0, NAME)), at); return d; };
export const soundName = (d) => readName(d, PARAMS), setSoundName = (d, s) => writeName(d, PARAMS, cleanName(s));

/** OP1..OP4 as the unit starts a sound: OP1 alone, a sine at the pitch of the key. */
export function initSound() {
  const d = new Uint8Array(SOUND);
  for (let i = 0; i < 4; i++) { d.set(word(0x113000), 4 + 4 * i); d[0x14 + 4 * i] = 100; d[0x16 + 4 * i] = 63; d.fill(127, 0x28 + 8 * i, 0x2b + 8 * i); d[0x4f + 4 * i] = 3; }
  d[0x6c] = 127; return setSoundName(d, 'INIT');
}
const soundPiece = (s) => piece('FMTC', 2, join(namePiece(soundName(s)), piece('TPDT', 1, s.subarray(0, PARAMS))));
function readSound(d, p) {
  const inner = pieces(d, p.from, p.to), data = inner.find((x) => x.tag === 'TPDT'), nm = inner.find((x) => x.tag === 'FMNM'); if (!data || data.to - data.from < PARAMS) throw new Error('This is not a sound of the Liven XFM.');
  const s = new Uint8Array(SOUND); s.set(d.subarray(data.from, data.from + PARAMS)); return nm ? writeName(s, PARAMS, String.fromCharCode(...d.subarray(nm.from, Math.min(nm.to, nm.from + nm.count)))) : s;
}
export const encodeSound = (s) => soundPiece(s);
export const decodeSound = (d) => readSound(d, pieces(d)[0]);

// ---------------------------------------------------------------- a bank here: its name, then the 16 sounds
export const PLACE = NAME + SOUNDS * SOUND, BANK = PLACE + 1; // (the last byte: the place that the page shows)
export const bankName = (d) => readName(d, 0), setBankName = (d, s) => writeName(d, 0, cleanName(s));
export const soundOf = (d, i) => d.slice(NAME + i * SOUND, NAME + (i + 1) * SOUND), putSound = (d, i, s) => { d.set(s.subarray(0, SOUND), NAME + i * SOUND); return d; };
export function initBank() { const d = new Uint8Array(BANK); setBankName(d, 'BANK'); for (let i = 0; i < SOUNDS; i++) putSound(d, i, setSoundName(initSound(), `TP${String(i + 1).padStart(2, '0')}`)); return d; }
export const encodeBank = (d) => piece('FMBC', 2, join(namePiece(bankName(d)), piece('BKDT', SOUNDS, join(...Array.from({ length: SOUNDS }, (_, i) => soundPiece(soundOf(d, i)))))));
export function decodeBank(d) {
  const top = pieces(d)[0]; if (top.tag !== 'FMBC') throw new Error('This is not a sound bank of the Liven XFM.'); const o = initBank();
  for (const p of pieces(d, top.from, top.to)) { if (p.tag === 'FMNM') writeName(o, 0, String.fromCharCode(...d.subarray(p.from, Math.min(p.to, p.from + p.count)))); else if (p.tag === 'BKDT') pieces(d, p.from, p.to).slice(0, SOUNDS).forEach((x, i) => putSound(o, i, readSound(d, x))); }
  return o;
}

// ---------------------------------------------------------------- a pattern: the unit's own block, kept whole
export const PATTERN = 0x3510, TRACKS = 4, VIEW = 2, SHOWN = PATTERN; // (VIEW: two bytes after it here, the track and the steps that the page shows)
/** What the unit's own program was seen to write there; everything else of the block is kept as it is. */
export const AT = { name: 0x20, tempo: 0x38, level: 0x3a, fx: 0x3b, speed: 0x3c, amount: 0x3d, lineIn: 0x3e, mode: 0x3f, tracks: 0x50, trackSize: 28, play: 0xd0, playSize: 12, steps: 0x110 };
const PATTERN_NAME = 8;
export const patternName = (d) => readName(d, AT.name).slice(0, PATTERN_NAME);
export function setPatternName(d, s) { const t = cleanName(s); writeName(d, AT.name, t); d.set(word(t.length), 0x1c); return d; }
const tagAt = (d, at) => String.fromCharCode(...d.subarray(at, at + 4)), REST = 0x28; // (where the settings start here: after a name of 8 bytes)
export const isPattern = (d) => d.length > 0x20 && tagAt(d, 0) === 'LMTR' && tagAt(d, 16) === 'SEQN' && u32(d, 4) === d.length && d.length - 0x10 - u32(d, 0x14) === PATTERN - REST && tagAt(d, 0x10 + u32(d, 0x14)) === 'SQPS';
/** The unit gives the name as many bytes as it needs, 0, 4 or 8. Here it always has 8, so that every setting stays at its place. */
export function decodePattern(d) {
  const o = new Uint8Array(PATTERN + VIEW), size = u32(d, 0x14) - 16; if (!isPattern(d) || size > NAME) throw new Error('This is not a pattern of the Liven XFM.');
  o.set(d.subarray(0, 0x20)); o.set(word(PATTERN), 4); o.set(word(0x18), 0x14); writeName(o, AT.name, String.fromCharCode(...d.subarray(0x20, 0x20 + Math.min(size, u32(d, 0x1c))))); o.set(d.subarray(0x20 + size), REST); return o;
}
export function encodePattern(d) {
  const n = patternName(d).length, size = (n + 3) & ~3, o = new Uint8Array(PATTERN - NAME + size); o.set(d.subarray(0, 0x20)); o.set(word(o.length), 4); o.set(word(16 + size), 0x14); o.set(word(n), 0x1c);
  o.set(d.subarray(AT.name, AT.name + n), 0x20); o.set(d.subarray(REST, PATTERN), 0x20 + size); return o;
}
