// Dave Smith Instruments Tempest: the sound codec shared by the sound, beat and project objects (dsi-tempest.js,
// dsi-tempest-beat.js), from its own Main OS 1.5.0.2 (docs/devices/dsi-tempest.md).
//
// A sound is 127 parameters and a 20-character name, kept by the editor as 147 bytes (byte = parameter). The Tempest
// sends it as a bit-stream: parameters 0-126 at the widths of its parameter table, least significant bit first, then
// from byte 110 the name as 7-bit fields; 128 bytes inside a beat, 133 (the rest zero) in the 60 message. Its MIDI
// bytes are 8-byte groups: a byte holding the next seven bytes' top bits (bit k = byte k), then their low 7 bits.
import { DSI } from './dsi-common.js';
import { SOUND, NAME_DEFAULT } from './dsi-tempest-data.js';

export const ID = 0x28;
const STORED = SOUND.length; // parameters 0-126
const NAME_AT = STORED;
export const NAME_LENGTH = 20;
export const SOUND_SIZE = NAME_AT + NAME_LENGTH; // 147: the editor's sound, one byte per parameter
export const STREAM_SIZE = 133; // the 60 message's unpacked bytes
export const BEAT_SOUND_BYTES = 128; // a sound inside a beat message
const NAME_BIT = 8 * 110;
export const SOUND_CMD = 0x60;

// ------------------------------------------------------------------ the 7-bit groups
/** 8-byte groups (a byte of the next 7 bytes' top bits, bit k = byte k, then their low 7 bits); a short last group. */
export function pack7(s) {
  const out = [];
  for (let g = 0; g < s.length; g += 7) {
    const n = Math.min(7, s.length - g);
    let ms = 0;
    for (let k = 0; k < n; k++) ms |= ((s[g + k] >> 7) & 1) << k;
    out.push(ms);
    for (let k = 0; k < n; k++) out.push(s[g + k] & 0x7f);
  }
  return out;
}
/** The bytes of 8-byte groups, the top bits where the standard packing puts them (bit k = byte k). */
export function unpack7(body) {
  const out = [];
  for (let i = 0; i < body.length; i += 8) {
    const ms = body[i];
    for (let k = 0; k < 7 && i + 1 + k < body.length; k++) out.push((body[i + 1 + k] & 0x7f) | (((ms >> k) & 1) << 7));
  }
  return Uint8Array.from(out);
}
/**
 * The Tempest's exports end with an oddly padded group: its flush (0x9D0434F0) counts a byte it does not write, so
 * with c bytes (1-6) in the last group the top-bit byte is shifted k = ceil((7 - c) / 2) more times: byte j's top bit
 * is at bit 7 - c - k + j, not j. `s` = the unpacked bytes, `length` = the bytes the message holds (from its own
 * counts); the fix applies only when the message carries that last group whole (8 bytes: the OS always sends one),
 * so a message packed the standard way with a short last group reads as it is.
 */
export function fixLastGroup(s, body, length) {
  const c = length % 7;
  if (!c) return s;
  const g = Math.floor(length / 7);
  if (body.length < 8 * g + 8) return s;
  const ms = body[8 * g], k = Math.ceil((7 - c) / 2);
  const out = Uint8Array.from(s);
  for (let j = 0; j < c; j++) out[7 * g + j] = (out[7 * g + j] & 0x7f) | (((ms >> (7 - c - k + j)) & 1) << 7);
  return out;
}

// ------------------------------------------------------------------ the sound bit-stream
/** The bytes the Tempest packs for a sound: parameters 0-126 at their widths (LSB first), the name from byte 110. */
export function encodeStream(d, size = STREAM_SIZE) {
  const out = new Uint8Array(size);
  let bit = 0;
  const put = (v, n) => { for (let k = 0; k < n; k++, bit++) if ((v >> k) & 1) out[bit >> 3] |= 1 << (bit & 7); };
  for (const [p, n] of SOUND) put(d[p], n);
  bit = NAME_BIT;
  for (let i = 0; i < NAME_LENGTH; i++) put(d[NAME_AT + i], 7);
  return out;
}
/** The editor's sound from the bit-stream, as the Tempest's import reads it (values kept as sent). */
export function decodeStream(b) {
  const d = new Uint8Array(SOUND_SIZE);
  let bit = 0;
  const get = (n) => { let v = 0; for (let k = 0; k < n; k++, bit++) v |= (((b[bit >> 3] ?? 0) >> (bit & 7)) & 1) << k; return v; };
  for (const [p, n] of SOUND) d[p] = get(n);
  bit = NAME_BIT;
  for (let i = 0; i < NAME_LENGTH; i++) d[NAME_AT + i] = get(7);
  return d;
}
/** 19 groups: a byte of the 7 bytes' top bits (bit k = byte k), then the 7 bytes' low 7 bits. */
export const packStream = (s) => pack7(Array.from(s).slice(0, STREAM_SIZE));
/**
 * The 133 bytes from the 152 sent. The Tempest's own export pads its last group oddly (see fixLastGroup): there
 * bytes 126 and 127's top bits come as bits 2 and 3, not 0 and 1. Both places are read, so a sound exported by the
 * unit keeps its 20th name character (the Tempest's own import loses it when its bit 2 is set).
 */
export function unpackStream(body) {
  const s = new Uint8Array(STREAM_SIZE);
  for (let g = 0, i = 0; g < STREAM_SIZE; g += 7, i += 8) {
    const ms = body[i] ?? 0;
    for (let k = 0; k < 7; k++) s[g + k] = ((body[i + 1 + k] ?? 0) & 0x7f) | (((ms >> k) & 1) << 7);
  }
  const last = body[8 * 18] ?? 0;
  s[126] |= ((last >> 2) & 1) << 7;
  s[127] |= ((last >> 3) & 1) << 7;
  return s;
}

// ------------------------------------------------------------------ messages
export const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID && raw[raw.length - 1] === 0xf7;
export const isSound = (raw) => ours(raw) && raw[3] === SOUND_CMD && raw.length === 4 + 152 + 1;
export const soundFrame = (d) => [0xf0, DSI, ID, SOUND_CMD, ...packStream(encodeStream(d)), 0xf7];
export function decodeSound(raw) {
  if (!isSound(raw)) throw new Error('Not a Tempest sound message.');
  return decodeStream(unpackStream(raw.slice(4, -1)));
}
export const KINDS = { 0x5c: 'beat (to a pad)', 0x5e: 'project (to RAM)', 0x5f: 'beat (to RAM)', 0x60: 'sound (to RAM)', 0x61: 'project file', 0x62: 'beat file', 0x63: 'sound file',
  0x70: 'sample bank', 0x71: 'Main OS', 0x72: 'Voice OS', 0x73: 'Panel OS', 0x74: 'SAM OS' };

// ------------------------------------------------------------------ names
const char = (c) => (c >= 32 && c < 127 ? c : 32);
export const nameOf = (d) => String.fromCharCode(...Array.from(d.subarray(NAME_AT, NAME_AT + NAME_LENGTH), char)).trimEnd();
export function setName(d, text) {
  const t = String(text).padEnd(NAME_LENGTH).slice(0, NAME_LENGTH);
  for (let i = 0; i < NAME_LENGTH; i++) d[NAME_AT + i] = char(t.charCodeAt(i));
  return d;
}

/** The OS's init sound ("Basic"): every parameter's default from its table. */
export function initSound() {
  const d = new Uint8Array(SOUND_SIZE);
  for (const [p, , , , def] of SOUND) d[p] = def;
  setName(d, NAME_DEFAULT);
  return d;
}
