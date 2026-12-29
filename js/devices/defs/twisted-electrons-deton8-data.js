// Twisted Electrons Deton8: the packets of its USB serial port (patterns, song, settings), its kit of seven samples and the files
// of this app. From the unit's own program R11 (docs/devices/twisted-electrons-deton8.md); tests/twisted-electrons-deton8-emu.test.js runs it.
export const VENDOR = 0x16d0, PRODUCT = 0x0e6f, NAME = 'Deton8', upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const VOICES = ['Kick', 'Snare', 'Metal', 'Clap', 'Can', 'Tom', 'Nut', 'Synth'], PATTERNS = 16, STEPS = 16; // (the names on its panel)

// ---------------------------------------------------------------- packets: "D8", two letters, 1, data, sum of all before it (8 bits)
const SIZE = { PT: 25, CH: 23, SE: 9, ST: 8 }, sum = (b, n) => { let s = 0; for (let i = 0; i < n; i++) s += b[i]; return s & 255; }, code = (t) => [...t].map((c) => c.charCodeAt(0));
export function packet(tag, data) { const b = [...code(`D8${tag}`), 1, ...data]; return Uint8Array.from([...b, sum(b, b.length)]); }
/** The questions and orders. A pattern: 16 bytes, one a step, bit = voice. A song: length, 16 places. Settings: channel 1-16, sync, clock. */
export const ASK = { pattern: (n) => Uint8Array.of(0x70, n), song: () => Uint8Array.of(0x71), settings: () => Uint8Array.of(0x72) };
export const SAY = {
  pattern: (n, d) => Uint8Array.from([0x50, ...packet('PT', [n, STEPS, VOICES.length, ...d.subarray(0, STEPS)])]), song: (s) => Uint8Array.from([0x54, ...packet('CH', s)]), settings: (s) => Uint8Array.from([0x55, ...packet('SE', s)]),
  select: (n) => Uint8Array.of(0x51, n), store: () => Uint8Array.of(0x53),
};
const good = (b, tag) => b.length === SIZE[tag] && code(`D8${tag}`).every((v, i) => b[i] === v) && b[4] === 1 && b.at(-1) === sum(b, b.length - 1)
  && (tag === 'PT' ? b[5] < PATTERNS && b[6] === STEPS && b[7] === VOICES.length : tag === 'CH' ? b[5] >= 1 && b[5] <= PATTERNS && b.subarray(6, 22).every((v) => v < PATTERNS) : tag === 'SE' ? b[5] >= 1 && b[5] <= 16 && b[6] < 2 && b[7] < 2 : b[5] < PATTERNS && b[6] < STEPS);
/** Why bytes may not go out, or ''. The kit is not among them: its order goes only through sendKit() of the session. */
export function refused(b) {
  const [c, n] = b, one = b.length === 1, rest = b.subarray(1);
  if ((one && [0x71, 0x72, 0x53].includes(c)) || (c === 0x72 && b.every((v) => v === 0x72)) || (b.length === 2 && ((c === 0x70 && (n < PATTERNS || n === 255)) || (c === 0x51 && n < PATTERNS)))) return '';
  return (c === 0x50 && good(rest, 'PT')) || (c === 0x54 && good(rest, 'CH')) || (c === 0x55 && good(rest, 'SE')) ? '' : 'not a message the editor knows';
}
/** Packets out of the bytes that come: hear({ tag, data }) for a good one, other(byte) for a byte outside a packet, bad(text). */
export class Frames {
  constructor(hear, other = () => {}, bad = () => {}) { Object.assign(this, { hear, other, bad }); this.clear(); }
  clear() { this.buf = []; }
  feed(bytes) {
    const b = this.buf; for (const v of bytes) {
      b.push(v); if ((b.length === 1 && v !== 0x44) || (b.length === 2 && v !== 0x38)) { for (const x of b.splice(0)) this.other(x); continue; }
      const n = b.length > 3 ? SIZE[String.fromCharCode(b[2], b[3])] : 25; if (!n) { b.length = 0; this.bad('a broken answer'); continue; } if (b.length < n) continue;
      const m = Uint8Array.from(b.splice(0)), tag = String.fromCharCode(m[2], m[3]); if (good(m, tag)) this.hear({ tag, data: m.slice(5, -1) }); else this.bad('a damaged answer');
    }
  }
}

// ---------------------------------------------------------------- the pages' data
export const PLACE = STEPS, OBJECT_SIZE = STEPS + 1, SETUP = 20, SONG = 17; // a pattern and its place; the song (17), then the settings (3)
export const hit = (d, voice, i) => d[i] >> voice & 1;
export function setHit(d, voice, i, on) { d[i] = (d[i] & ~(1 << voice)) | (on ? 1 << voice : 0); }
export const initPattern = (place = 0) => { const d = new Uint8Array(OBJECT_SIZE); d[PLACE] = place; return d; };
export const initSetup = () => { const d = new Uint8Array(SETUP); d[0] = 1; d[SONG] = 10; return d; };

// ---------------------------------------------------------------- the kit: 28,672 bytes of 8 bits, 80h is silence; seven sounds from start to end
export const KIT_VOICES = 7, KIT_BYTES = 0x7000, BLOCK = 0x400, BLOCKS = KIT_BYTES / BLOCK, INFO = 28, HALF = KIT_BYTES / 2, ROOM = KIT_BYTES - KIT_VOICES;
/** The unit moves 17/16 of a byte each 42 us at the middle pitch: what a sample needs to sound as it was recorded. */
export const RATE = Math.round(1e6 / 42 * 17 / 16);
/** sounds: seven of { data } or null -> { image, info } as the unit stores them. A byte of silence stands at the end of each sound,
 *  as the unit stays on that byte while the sound fades. Of a pair of bytes the first is from the lower half of the memory. */
export function kitImage(sounds) {
  const line = new Uint8Array(KIT_BYTES).fill(0x80), at = []; let n = 0;
  for (const i of upTo(KIT_VOICES)) { const d = sounds[i]?.data ?? []; if (n + d.length + 1 > KIT_BYTES) throw new Error('The sounds are too long for the kit.'); line.set(d, n); at.push([n, n + d.length]); n += d.length + 1; }
  const image = new Uint8Array(KIT_BYTES), info = new Uint8Array(INFO), word = (o, v) => { info[o] = v >> 8; info[o + 1] = v & 255; };
  for (let i = 0; i < HALF; i++) { image[i * 2] = line[i]; image[i * 2 + 1] = line[i + HALF]; } at.forEach(([a, b], i) => { word(i * 2, a * 2); word((i + KIT_VOICES) * 2, b * 2); });
  return { image, info };
}
export const kitLength = (sounds) => sounds.reduce((n, s) => n + (s?.data.length ?? 0), 0);
/** 7 bytes as 8 of 7 bits: first the top bits, bit 0 for the first byte. */
export function pack7(d) { const out = []; for (let i = 0; i < d.length; i += 7) { const g = [...d.subarray(i, i + 7)]; out.push(g.reduce((s, v, k) => s | (v >> 7) << k, 0), ...g.map((v) => v & 127)); } return out; }
const sysex = (d) => { const b = [0x7d, 0x44, 0x38, 1, ...d]; return Uint8Array.from([0xf0, ...b, b.reduce((s, v) => s + v, 0) & 127, 0xf7]); }, PIECE = 64;
/** The kit as MIDI messages: start, 28 blocks of 16 pieces, the seven places. Each: { bytes, block: a whole one is written after it }. */
export function* kitMessages({ image, info }) {
  yield { bytes: sysex([0x53]) }; for (const b of upTo(BLOCKS)) for (const p of upTo(16)) { const o = b * BLOCK + p * PIECE; yield { bytes: sysex([0x44, b, p, PIECE, ...pack7(image.subarray(o, o + PIECE))]), block: p === 15 }; } yield { bytes: sysex([0x4d, INFO, ...pack7(info)]), block: true };
}
export const isKit = (b) => b?.[0] === 0xf0 && b[1] === 0x7d && b[2] === 0x44 && b[3] === 0x38 && b[4] === 1;

// ---------------------------------------------------------------- files of this app
const MAGIC = code('DETON8P1'), KIT_MAGIC = code('DETON8K1'), starts = (b, m) => m.every((v, i) => b[i] === v);
/** x: { patterns: [17 bytes], setup: 20 bytes or null } <-> records: kind (1 pattern, 2 song and settings), place, data */
export const pack = ({ patterns = [], setup = null }) => Uint8Array.from([...MAGIC, ...patterns.flatMap((d) => [1, d[PLACE], ...d.subarray(0, STEPS)]), ...(setup ? [2, 0, ...setup] : [])]);
export function unpack(b) {
  if (!starts(b, MAGIC)) return null; const out = { patterns: [], setup: null }, broken = () => new Error('This file is damaged.');
  for (let i = MAGIC.length; i < b.length;) { const n = { 1: STEPS, 2: SETUP }[b[i]], d = b.slice(i + 2, i + 2 + n); if (!n || d.length !== n || b[i + 1] >= PATTERNS) throw broken(); if (b[i] === 1) out.patterns.push(Uint8Array.from([...d, b[i + 1]])); else if (refused(SAY.song(d.subarray(0, SONG))) || refused(SAY.settings(d.subarray(SONG)))) throw broken(); else out.setup = d; i += 2 + n; }
  return out;
}
/** A kit: seven of name length, name, length (2, high byte first), bytes. */
export function packKit(sounds) { const out = [...KIT_MAGIC]; for (const i of upTo(KIT_VOICES)) { const s = sounds[i], n = new TextEncoder().encode(s?.name ?? '').subarray(0, 60), d = s?.data ?? []; out.push(n.length, ...n, d.length >> 8, d.length & 255, ...d); } return Uint8Array.from(out); }
export function unpackKit(b) {
  if (!starts(b, KIT_MAGIC)) return null; const out = []; let i = KIT_MAGIC.length;
  for (const _ of upTo(KIT_VOICES)) { const n = b[i], name = new TextDecoder().decode(b.subarray(i + 1, i + 1 + n)); i += 1 + n; const l = b[i] << 8 | b[i + 1], data = b.slice(i + 2, i + 2 + l); i += 2 + l; if (!(i <= b.length) || data.length !== l) throw new Error('This file is damaged.'); out.push(l ? { name, data } : null); }
  if (kitLength(out) > ROOM) throw new Error('This file is damaged.'); return out;
}
