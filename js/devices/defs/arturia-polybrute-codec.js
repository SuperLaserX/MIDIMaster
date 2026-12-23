// Arturia PolyBrute OS 3.1.1: messages, presets as bytes and the texts of its display. docs/devices/arturia-polybrute.md.
//
// A preset here is 5404 bytes: header (64), body (3466: 16-bit words of Sound A, the recorded motion, Sound B, the matrix and
// effects, the keyboard, the sequencer), then its sequence (1874), each as the unit's memory holds it.

import * as T from './arturia-polybrute-data.js';
import { frame, parse, pack, unpack, joined, readBlocks, writeAcked, whose } from './arturia-microfreak-codec.js';

export { frame, parse, pack, unpack, joined, readBlocks, writeAcked, whose };

export const HEADER = 64;
export const BODY = 0xd8a;
export const SEQ = 0x752;
export const SEQ_AT = HEADER + BODY;
export const SIZE = SEQ_AT + SEQ;
export const PRESETS = 768;
export const BANK = 96;
export const PLAYING = -1; // the sound playing
export const AT = { slot: 4, category: 6, version: 8, name: 9, designer: 30, by: 61, flags: 62 };
export const NAME = 20;
export const DESIGNER = 31;
export const STEPS = 64;
export const STEP = 28;
export const ARP = SEQ_AT + 0x700; // the matrix arp's 16 steps of 4 bytes
export const TAIL = SEQ_AT + 0x740; // three track destinations, three references, gate, length, play mode, matrix arp length, -, mark
const PARTS = [[0, HEADER], [HEADER, BODY], [SEQ_AT, SEQ]];
export const BLOCKS = PARTS.map(([, n]) => Math.ceil(n / 28)); // 3, 124, 67

// ------------------------------------------------------------------ parameters
// Five groups of 16-bit words; a parameter's number on the wire (NRPN) is group + place.
export const GROUPS = { A: [0, 0, 235], B: [0x400, 1259, 235], C: [0x1000, 1494, 176], K: [0xc00, 1670, 48], Z: [0x1400, 1718, 15] };
export const MOTION = [HEADER + 2 * 235, 1024]; // the recorded motion: signed words
/** Where word i of a group is in the 5404 bytes. */
export const at = (group, i) => HEADER + 2 * (GROUPS[group][1] + i);
export const nrpnOf = (group, i) => GROUPS[group][0] + i;
/** {group, i} of an NRPN number, null when the unit has no such parameter. */
export function paramOf(n) {
  for (const [g, [base, , count]] of Object.entries(GROUPS)) if (n >= base && n < base + count) return { group: g, i: n - base };
  return null;
}
export const word = (d, o) => ((d[o] | (d[o + 1] << 8)) << 16) >> 16;
export const put = (d, o, v) => { d[o] = v & 255; d[o + 1] = (v >> 8) & 255; };
export const valueOf = (d, g, i) => word(d, at(g, i));
export const putValue = (d, g, i, v) => put(d, at(g, i), v);

/** A value of Sound A / B in the size of the menus, which is twice the stored one (08032A14). */
export const menuValue = (v) => (v > 0x3fff ? 0x7fff : v > -0x4000 ? 2 * v + ((v >> 13) & 1) : -0x7ffe);
/** The step (0 to n-1) of a value of 0-32767. */
export const binOf = (v, n) => Math.max(0, Math.min(n - 1, (v * n) >> 15));

// ------------------------------------------------------------------ messages
const slotBytes = (n) => (n === PLAYING ? [127, 127] : [Math.floor(n / BANK), n % BANK]);
const slotOf = (d) => (d[0] === 127 ? PLAYING : d[0] * BANK + d[1]);
/** A live change: four messages; the unit keeps 14 bits, so the last two bits of the value are lost. */
export function nrpn(ch, number, v) {
  const x = (v >= 0x3fff && number < 0x800 ? 0x4000 : v) >> 2; // Sound A / B: 16384 is taken as the full 16383
  const s = 0xb0 | ch;
  return [[s, 99, number >> 7], [s, 98, number & 127], [s, 38, x & 127], [s, 6, (x >> 7) & 127]];
}
/** Collects the four messages of a change (st: what came so far); {number, value} with the last one. */
export function nrpnIn(st, raw) {
  const [, cc, v] = raw;
  if ((raw[0] & 0xf0) !== 0xb0) return null;
  if (cc === 99) st.hi = v; else if (cc === 98) st.lo = v; else if (cc === 38) st.fine = v; else if (cc === 6 && st.hi !== undefined && st.lo !== undefined) return { number: (st.hi << 7) | st.lo, value: (((v << 9) | ((st.fine ?? 0) << 2)) << 16) >> 16 };
  return null;
}
/** The value a live change leaves in the unit. */
export const liveValue = (group, v) => (v >= 0x3fff && 'AB'.includes(group) ? 0x4000 : v & ~3);

/** The preset as a write must carry it: its place, and the two marks without which the unit loads its Init or an empty sequence. */
export function written(d, n) {
  const x = Uint8Array.from(d);
  const s = n === PLAYING ? 0xffff : n;
  x[AT.slot] = s & 255; x[AT.slot + 1] = s >> 8;
  x[AT.flags] &= ~2;
  if (x[SIZE - 1] !== 0xa5 && x[SIZE - 1] !== 0xaa) x[SIZE - 1] = 0xaa;
  return x;
}
function blocks(bytes, seq) {
  const n = Math.ceil(bytes.length / 28);
  const full = new Uint8Array(28 * n); full.set(bytes); // the last block must be full too
  return Array.from({ length: n }, (_, i) => frame(i === n - 1 ? 0x17 : 0x16, pack(full.subarray(28 * i, 28 * i + 28)), seq + i, 0x7f));
}
export const M = {
  open: (n, kind) => frame(0x19, [...slotBytes(n), kind], 1, 0x7f),
  next: (seq = 0) => frame(0x18, [], seq, 0x7f),
  /** Everything that writes a preset: header, body, sequence; each message is answered (18). */
  store: (n, d) => { const x = written(d, n); return PARTS.flatMap(([o, len], kind) => [frame(0x52, [...slotBytes(n), kind], 1, 0x7f), frame(0x15, [], 2, 0x7f), ...blocks(x.subarray(o, o + len), 3)]); },
  setting: (i, v) => frame(0x42, [i, v], 0, 0x7f),
  settingReq: (i) => frame(0x43, [i], 0, 0x7f),
};
/** Messages of one stored preset: what M.store gives. */
export const STORE_MESSAGES = 6 + BLOCKS.reduce((a, b) => a + b);

// ------------------------------------------------------------------ the unit's starting preset
const START = (() => {
  const d = new Uint8Array(SIZE);
  d.set(T.INIT_HEAD);
  for (const [o, list] of T.INIT_BODY) list.forEach((v, i) => put(d, HEADER + 2 * (o + i), v));
  for (let s = 0; s < STEPS; s++) { d.set(T.INIT_STEP, SEQ_AT + STEP * s); if (s > 15) d[SEQ_AT + STEP * s + 24] = 0; }
  d.set(T.INIT_TAIL, SEQ_AT + 0x700);
  d[AT.flags] = 0; d[SIZE - 1] = 0xaa;
  return d;
})();
export const initPreset = () => Uint8Array.from(START);
/** An empty place: its body reads FF everywhere. */
export const isEmpty = (body) => body.subarray(0, 64).every((x) => x === 0xff);
/** A preset from what a read gives; null when the place is empty or something is missing. */
export function assemble(header, body, seq) {
  if (header.length < HEADER || body.length < BODY || isEmpty(body)) return null;
  const d = initPreset();
  d.set(header.subarray(0, HEADER)); d.set(body.subarray(0, BODY), HEADER);
  if (seq?.length >= SEQ && (seq[SEQ - 1] === 0xa5 || seq[SEQ - 1] === 0xaa)) d.set(seq.subarray(0, SEQ), SEQ_AT);
  return d;
}
/** Preset n (or the sound playing) from the unit; null: an empty place. */
export async function readPreset(g, n) {
  const parts = [];
  for (let k = 0; k < 3; k++) { parts.push(await readBlocks(g, M.open(n, k), BLOCKS[k])); if (k === 1 && isEmpty(parts[1])) return null; }
  return assemble(...parts);
}

// ------------------------------------------------------------------ the unit's texts
const int = Math.trunc;
/** Percent of a value of -32767..32767. */
export const percent = (m) => `${int(m / 327)}%`;
export const hertz = (v) => {
  const x = 16.3516 * 2 ** ((menuValue(v) * 128) / 12 / 32768);
  if (x < 1000) return `${int(x)}Hz`;
  const part = int(x / 10) % 100;
  return `${int(x / 1000)}${part ? `.${String(part).padStart(2, '0')}` : ''}KHz`;
};
const table = (list, m) => { let t = list[0][1]; for (const [v, s] of list) if (m >= v) t = s; return t; };
export const glideDiv = (m) => table(T.GLIDE_DIV, m);
const SUFFIX = ['', 'T', '.']; // Binary, Triplet, Dotted
export const lfoDiv = (m, kind) => table(T.LFO_DIV, m) + SUFFIX[kind];
/** The whole semitones the display shows for a tune knob of +/-12 or +/-24. */
export const semitones = (m, range) => int((m < 0 ? m - 1 : m) / (range === 24 ? 1364 : 2728));
export const MOTION_RATE = ['8/1', '4/1', '2/1', '1/1', '1/2', '1/4', '1/8'];
export const motionRate = (v) => MOTION_RATE[Math.max(0, Math.min(6, int(((int(v / 2) + 0x3fff) * 7) / 32767)))];
export const tempo = (v) => (30 + (210 * v) / 32767).toFixed(2);
export const gate = (v) => 5 + ((v * 191) >> 15);
export const slotName = (n) => `${Math.floor(n / BANK) + 1}.${'ABCDEFGHIJKL'[Math.floor((n % BANK) / 8)]}${(n % 8) + 1}`;

/** What a parameter is called on the display, from its NRPN number. */
export function targetName(n) {
  const p = paramOf(n);
  if (!p) return `Parameter ${n}`;
  const { group, i } = p;
  if (group === 'A' || group === 'B') return T.NAMES_A[i] ?? (i === 210 ? 'Vibrato Speed' : `Sound ${group} ${i}`);
  if (group === 'C') return { 136: 'Vca', 137: 'Lfo1 Amp', 138: 'Lfo2 Amp', 139: 'Lfo3 Amp', 140: 'Pitch Global', 141: 'Pitch Vco1', 142: 'Pitch Vco2', 143: 'Pitch Reach', 144: 'Pitch Vco1 Linear', 145: 'Pitch Vco2 Linear', 146: 'Voice Pan', 147: 'Global Pan', 170: 'Vibrato Depth', 173: 'Mod Env Amp' }[i] ?? T.NAMES_C[i] ?? `Parameter C${i}`;
  return `Parameter ${group}${i}`;
}

// ------------------------------------------------------------------ transfers in a list of messages
/** [{number, data, msgs}]: the presets that a list of messages writes or a dump holds (written form: 52 ..., 15, 16..., 17). */
export function presetsIn(msgs) {
  const out = [];
  let cur = null; let part = null;
  for (const raw of msgs) {
    const m = parse(raw);
    if (!m) continue;
    if (m.cmd === 0x52 && m.data.length === 3) {
      const n = slotOf(m.data); const kind = m.data[2];
      if (!cur || cur.number !== n || kind === 0) { cur = { number: n, parts: [], msgs: [] }; out.push(cur); }
      part = cur.parts[kind] = []; cur.msgs.push(raw);
    } else if (part && (m.cmd === 0x15 || m.cmd === 0x16 || m.cmd === 0x17)) {
      cur.msgs.push(raw);
      if (m.cmd !== 0x15) part.push(unpack(m.data));
      if (m.cmd === 0x17) part = null;
    }
  }
  return out.map((p) => ({ number: p.number, msgs: p.msgs, data: p.parts[0] && p.parts[1] ? assemble(...[0, 1, 2].map((k) => (p.parts[k] ? joined(p.parts[k]) : new Uint8Array(0)))) : null })).filter((p) => p.data);
}
/** The three parts of a read's answers (each starts with 15), as M.store counts them; null when a block is missing. */
export function readParts(msgs) {
  const runs = [];
  for (const raw of msgs) { const m = parse(raw); if (m?.cmd === 0x15) runs.push([]); else if (m?.cmd === 0x16 || m?.cmd === 0x17) runs.at(-1)?.push(unpack(m.data)); }
  return runs.length === 3 && runs.every((r, k) => r.length >= BLOCKS[k]) ? runs.map(joined) : null;
}
