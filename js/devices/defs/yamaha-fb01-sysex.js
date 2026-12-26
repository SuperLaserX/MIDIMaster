// Yamaha FB-01 System Exclusive, from its ROM (parser states at 263Dh, handlers at 1BD2h; "rel. M002.00.009") and run in
// its own OS (tools/yamaha/fb01_emu.mjs, tools/yamaha/check_fb01.mjs). s = system channel 0-15, i = instrument 0-7:
//   F0 43 75 0s 10 pp vv F7             system / configuration parameter
//   F0 43 75 0s 18+i pp vv F7           instrument parameter 00-17h; pp 40h + n: voice byte n as two nibbles, low first
//   F0 43 75 0s 20 tt nn F7             requests: 00 bank nn (0-6), 01 current configuration, 02 configuration nn (0-19),
//                                       03 the 16 user configurations, 04 identity text, 05 version text
//   F0 43 75 0s 20 40 nn F7             keep the current configuration as nn (0-15)
//   F0 43 75 0s 28+i 00 00 F7           request instrument i's voice;  28+i 40 nn: keep it as user voice nn (0-95)
//   F0 43 75 0s 00 tt nn <packets> F7   dumps of the same types;  08+i 00 00: an instrument's voice
//   F0 43 0s 0C <packets> F7            user bank 1 (request F0 43 2s 0C F7)
//   F0 43 75 70 1n kk ff vv F7          a note on MIDI channel n with ff/128 half step above key kk;
//                                       0n: the same note's end. (2n with a length in two more bytes: the length runs on MIDI clock)
//   F0 43 6s cc F7                      its answer to a dump or a store: 2 done, 3 checksum wrong, 4 refused
// A packet: two count bytes (7 bits each, high first), the data, a checksum. Voices travel as nibbles, low first (the
// count is of nibbles); configurations as 7-bit bytes.

import { checksum } from './yamaha-dx-sysex.js';

export const VOICE_SIZE = 64;
export const CONFIG_SIZE = 160;
export const VOICES = 48;
const HEAD = 32; // a bank's own header: its name (8 characters), then 24 bytes that are 0

const wrap = (s, body) => [0xf0, 0x43, 0x75, s & 15, ...body, 0xf7];
export const nibbles = (d) => Array.from(d).flatMap((b) => [b & 15, b >> 4]);
const unnibble = (n) => Uint8Array.from({ length: n.length >> 1 }, (_, i) => (n[2 * i] & 15) | ((n[2 * i + 1] & 15) << 4));
const packet = (data) => [data.length >> 7, data.length & 0x7f, ...data, checksum(data)];

export const systemParam = (s, p, v) => wrap(s, [0x10, p, v & 0x7f]);
export const instParam = (s, i, p, v) => wrap(s, [0x18 | i, p, v & 0x7f]);
export const voiceByte = (s, i, n, v) => wrap(s, [0x18 | i, 0x40 | n, v & 15, (v >> 4) & 15]);

/** A note between the keys: channel 0-15, key, cents 0-99 above it; velocity 0 ends it. */
export const microNote = (channel, key, cents, velocity) => [0xf0, 0x43, 0x75, 0x70, (velocity ? 0x10 : 0) | channel, key, Math.min(127, Math.round(cents * 1.28)), velocity, 0xf7];

export const requestBank = (s, b) => wrap(s, [0x20, 0, b]);
export const requestCurrent = (s) => wrap(s, [0x20, 1, 0]);
export const requestConfig = (s, n) => wrap(s, [0x20, 2, n]);
export const requestConfigs = (s) => wrap(s, [0x20, 3, 0]);
export const requestVoice = (s, i) => wrap(s, [0x28 | i, 0, 0]);
export const storeCurrent = (s, n) => wrap(s, [0x20, 0x40, n]);
export const storeVoice = (s, i, n) => wrap(s, [0x28 | i, 0x40, n]);

const bankPackets = (name, voices) => [...packet(nibbles([...name, ...new Array(HEAD - 8).fill(0)])), ...voices.flatMap((v) => packet(nibbles(v)))];
export const bankDump = (s, b, { name, voices }) => wrap(s, [0, 0, b, ...bankPackets(name, voices)]);
export const currentDump = (s, d) => wrap(s, [0, 1, 0, ...packet(Array.from(d))]);
export const configDump = (s, n, d) => wrap(s, [0, 2, n, ...packet(Array.from(d))]);
export const configsDump = (s, list) => wrap(s, [0, 3, 0, ...list.flatMap((d) => packet(Array.from(d)))]);
export const voiceDump = (s, i, d) => wrap(s, [0x08 | i, 0, 0, ...packet(nibbles(d))]);
export const textDump = (s, t, text) => wrap(s, [0, t, 0, ...packet([...text].map((c) => c.charCodeAt(0)))]);
export const answer = (s, code) => [0xf0, 0x43, 0x60 | s, code, 0xf7];

/** The packets of `raw` from byte `at` to its F7: their data, or null when one is cut or its checksum is wrong. */
function packets(raw, at) {
  const out = [];
  const end = raw.length - 1;
  while (at < end) {
    const n = (raw[at] << 7) | raw[at + 1];
    const data = Array.from(raw.slice(at + 2, at + 2 + n));
    if (data.length !== n || at + 2 + n >= end || checksum(data) !== raw[at + 2 + n]) return null;
    out.push(data);
    at += n + 3;
  }
  return out;
}

function bank(raw, at) {
  const p = packets(raw, at);
  if (!p || p.length !== VOICES + 1 || p[0].length !== 2 * HEAD || p.slice(1).some((x) => x.length !== 2 * VOICE_SIZE)) return null;
  return { name: unnibble(p[0]).slice(0, 8), voices: p.slice(1).map(unnibble) };
}

/**
 * A message as {kind, s, ...}: bank {b, name, voices}, current / config {n, data}, configs {list}, voice {i, data},
 * text {t, text}, answer {code}, request, param; {kind: 'bad'} for a damaged dump; null when it is not the FB-01's.
 */
export function parse(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x43 || raw[raw.length - 1] !== 0xf7) return null;
  if ((raw[2] & 0xf0) === 0x60 && raw.length === 5) return { kind: 'answer', s: raw[2] & 15, code: raw[3] };
  if (raw[2] < 0x10 && raw[3] === 0x0c) { const x = bank(raw, 4); return x ? { kind: 'bank', s: raw[2], b: 0, ...x } : { kind: 'bad', s: raw[2] }; }
  if ((raw[2] & 0xf0) === 0x20 && raw[3] === 0x0c && raw.length === 5) return { kind: 'request', s: raw[2] & 15, what: 'bank', n: 0 };
  if (raw[2] !== 0x75 || raw[3] > 15) return null;
  const s = raw[3];
  const [t, a, n] = [raw[4], raw[5], raw[6]];
  if (t === 0x10) return { kind: 'param', s, system: true, p: a, v: n };
  if (t >= 0x18 && t < 0x20) return { kind: 'param', s, i: t & 7, p: a, v: a >= 0x40 ? (n & 15) | ((raw[7] & 15) << 4) : n };
  if (t === 0x20) return a === 0x40 ? { kind: 'store', s, what: 'config', n } : { kind: 'request', s, what: ['bank', 'current', 'config', 'configs', 'identity', 'version'][a], n };
  if (t >= 0x28 && t < 0x30) return a === 0x40 ? { kind: 'store', s, what: 'voice', i: t & 7, n } : { kind: 'request', s, what: 'voice', i: t & 7 };
  if (t === 0 && a === 0) { const x = bank(raw, 7); return x ? { kind: 'bank', s, b: n, ...x } : { kind: 'bad', s }; }
  const p = t === 0 || (t >= 8 && t < 16) ? packets(raw, 7) : null;
  if (!p) return t < 16 ? { kind: 'bad', s } : null;
  const whole = (x) => x?.length === CONFIG_SIZE;
  if (t >= 8) return p.length === 1 && p[0].length === 2 * VOICE_SIZE ? { kind: 'voice', s, i: t & 7, data: unnibble(p[0]) } : { kind: 'bad', s };
  if ((a === 1 || a === 2) && p.length === 1 && whole(p[0])) return { kind: a === 1 ? 'current' : 'config', s, n, data: Uint8Array.from(p[0]) };
  if (a === 3 && p.length === 16 && p.every(whole)) return { kind: 'configs', s, list: p.map((x) => Uint8Array.from(x)) };
  if ((a === 4 || a === 5) && p.length === 1) return { kind: 'text', s, t: a, text: String.fromCharCode(...p[0]).replace(/\0/g, '') };
  return { kind: 'bad', s };
}
