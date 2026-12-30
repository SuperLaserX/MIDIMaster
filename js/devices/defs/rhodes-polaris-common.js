// Rhodes Chroma Polaris: its SysEx (a small command language in ASCII, F0 08 0c <command> F7), the 44 bytes of a program, the unit's
// settings in its memory, and the sequences. Read from the MIDI and interface manuals and checked with the unit's own program
// (revisions 9, 10 and 11) in tools/kawai/polaris.mjs; where a manual and the program differ, the program wins. docs/devices/rhodes-chroma-polaris.md

const two = (n) => (n & 255).toString(16).toUpperCase().padStart(2, '0'), four = (n) => two(n >> 8) + two(n), HEX = /^([0-9A-Fa-f]{2})*$/;
const bytesOf = (s) => (HEX.test(s) ? s.match(/../g)?.map((x) => parseInt(x, 16)) ?? [] : null);

// ------------------------------------------------------------------ messages
/** c: MIDI channel 0-15 of the unit (its basic channel). */
export const text = (c, s) => [0xf0, 0x08, c & 15, ...[...s].map((x) => x.charCodeAt(0)), 0xf7];
export const identify = (c) => text(c, 'I');
export const open = (c, object, write = false) => text(c, `O${four(object)}${write ? '01' : '00'}`);
export const readBytes = (c, n, at = 0) => text(c, `R${two(n)}${four(at)}`);
export const writeBytes = (c, at, data) => text(c, `W${two(data.length)}${four(at)}${Array.from(data, two).join('')}`);
export const create = (c, object, size) => text(c, `C${four(object)}${four(size)}00`);
/** A message into one of the unit's own streams. Only the three streams below: any other one stops the unit's computer. */
const stream = (c, s, inst, msg, v) => text(c, `S${two(s)}${two(inst)}${two(msg)}${two(v)}`);
export const press = (c, key) => stream(c, 0x16, 0, 0x0c, key);
export const slider = (c, v) => stream(c, 0x17, 0, 0x80, v);
export const play = (c, inst, msg, v) => stream(c, 0x1e, inst, msg, v);
export const setParam = (c, inst, n, v) => play(c, inst, 0x80 + n, v);
export const storeInto = (c, inst, program) => play(c, inst, 0x7e, program);
export const recreate = (c, inst) => play(c, inst, 0x7f, 0);
export const select = (c, inst, program) => play(c, inst, 0x7f, program);
export const remove = (c, inst) => play(c, inst, 0x7f, 0xff);
export const squelch = (c, inst) => play(c, inst, 0x7e, 0xff);

export const PROGRAM = 44, PROGRAMS = 132, INSTRUMENTS = 8, SEQUENCES = 12, INSTRUMENT = 0x85, SEQUENCE = 0x94, RAM = 0;
export const programLabel = (n) => `${'ABCDEFGHIJK'[Math.floor((n - 1) / 12)]}${((n - 1) % 12) + 1}`;

/** One message of the Polaris, or null. The unit sends its own program as three messages with one F7 at the end: splitParts() first. */
export function parse(raw) {
  if (!raw || raw[0] !== 0xf0 || raw[1] !== 0x08 || raw.length < 5 || raw[raw.length - 1] !== 0xf7 || raw[2] > 15) return null;
  const s = String.fromCharCode(...raw.slice(3, -1)), rest = s.slice(1), channel = raw[2]; let b;
  switch (s[0]) {
    case 'I': return rest ? null : { kind: 'identify', channel };
    case '=': { const m = /^([0-9A-F]{2})([0-9A-F]{2})"([^"]*)"$/.exec(rest); if (m) return { kind: 'identity', channel, revision: parseInt(m[2], 16), name: m[3] }; b = bytesOf(rest); return b?.length ? { kind: 'answer', channel, bytes: b } : null; }
    case 'O': b = bytesOf(rest); return b?.length === 3 ? { kind: 'open', channel, object: b[0] << 8 | b[1], write: !!(b[2] & 1) } : null;
    case 'C': b = bytesOf(rest); return b?.length === 5 ? { kind: 'create', channel, object: b[0] << 8 | b[1], size: b[2] << 8 | b[3] } : null;
    case 'R': b = bytesOf(rest); return b?.length === 3 ? { kind: 'read', channel, count: b[0] || 256, at: b[1] << 8 | b[2] } : null;
    case 'W': b = bytesOf(rest); return b?.length > 3 && b.length === 3 + (b[0] || 256) ? { kind: 'write', channel, at: b[1] << 8 | b[2], data: Uint8Array.from(b.slice(3)) } : null;
    case 'S': b = bytesOf(rest); return b?.length === 4 ? { kind: 'stream', channel, stream: b[0], inst: b[1], msg: b[2], value: b[3] } : null;
    case 'L': b = bytesOf(rest); return b?.length === 1 ? { kind: 'led', channel, led: b[0] } : null;
    case 'D': return rest ? null : { kind: 'delete', channel };
    default: return null;
  }
}
/** The single messages in one that holds more than one F0 (the unit's own "send program", LOWER FUNCTION, C, 12). */
export function splitParts(raw) {
  const out = []; let part = null;
  for (const b of raw) { if (b === 0xf0) { if (part) out.push([...part, 0xf7]); part = [b]; } else if (part) { part.push(b); if (b === 0xf7) { out.push(part); part = null; } } }
  return out;
}
export const onChannel = (raw, c) => { const m = Uint8Array.from(raw); if (m[0] === 0xf0 && m[1] === 8) m[2] = c & 15; return Array.from(m); };

/** A program as the messages that put it into memory place n (1-132). The first one fills an empty place with the sound that plays: revision 5
 *  cannot create a program over MIDI, and a program can be written only into a place that is there (found by David Clarke). */
export const programMsgs = (c, n, d) => [storeInto(c, 0, n), open(c, n, true), writeBytes(c, 0, d)];
/** A program into an instrument, and heard. An instrument other than the main one is made first. */
export const instrumentMsgs = (c, inst, d) => [...(inst ? [select(c, inst, INSTRUMENT)] : []), open(c, INSTRUMENT + inst, true), writeBytes(c, 0, d), recreate(c, inst)];

/** The objects that a list of messages writes: [{object, data, msgs}], a piece written in parts put together. */
export function writes(list) {
  const out = []; let now = null, lead = [];
  for (const raw of list.flatMap((m) => (m[0] === 0xf0 ? splitParts(m) : []))) {
    const m = parse(raw);
    if (!m) { now = null; lead = []; continue; }
    if (m.kind === 'open') { now = m.write ? { object: m.object, data: [], msgs: [...lead, raw] } : null; lead = []; if (now) out.push(now); }
    else if (m.kind === 'write' && now) { m.data.forEach((v, i) => { now.data[m.at + i] = v; }); now.msgs.push(raw); }
    else if (m.kind === 'stream' && m.stream === 0x1e && m.msg === 0x7f && m.value === 0 && now) now.msgs.push(raw);
    else if (m.kind === 'create' || (m.kind === 'stream' && m.stream === 0x1e && m.msg === 0x7e && m.value !== 0xff)) lead = [raw];
  }
  return out.map((x) => ({ ...x, data: Uint8Array.from(x.data, (v) => v ?? 0) })).filter((x) => x.data.length);
}

// ------------------------------------------------------------------ the 44 bytes of a program
// [number of the parameter, first bit, bits, signed]: the number is also the MIDI controller less 2 (from 30 on: less 66)
const FIELDS = {
  volume: [0, 0, 8], glide: [1, 8, 6], rate: [2, 14, 7], ratePedal: [3, 21, 7, 1], shape: [4, 28, 1], delay: [5, 29, 6], modRange: [6, 35, 4], vibPedal: [7, 39, 4], bendRange: [8, 43, 5, 1], pitchPedal: [9, 48, 5, 1],
  envTouch: [10, 53, 1], attack: [11, 54, 6], decay: [12, 60, 6], sustain: [13, 66, 6], sustainDecay: [14, 72, 6], release: [15, 78, 6], volTouch: [16, 84, 1], volAttack: [17, 85, 6], volDecay: [18, 91, 6], volRelease: [19, 97, 6],
  transpose1: [20, 103, 6], transpose2: [21, 109, 6], vibrato1: [22, 115, 7, 1], vibrato2: [23, 122, 7, 1], env2: [24, 129, 7, 1], detune: [25, 136, 7, 1], ring: [26, 143, 1], sync: [27, 144, 1], wave1: [28, 145, 1], wave2: [29, 146, 1],
  width1: [30, 147, 7, 1], width2: [31, 154, 7, 1], source1: [32, 161, 1], source2: [33, 162, 1], pwm1: [34, 163, 7, 1], pwm2: [35, 170, 7, 1], noise: [36, 177, 1], cutoff: [37, 178, 7], resonance: [38, 185, 3], sweep: [39, 188, 7, 1], envDepth: [40, 195, 7, 1], track: [41, 202, 7, 1],
  cutoffPedal: [42, 209, 7, 1], volumePedal: [43, 216, 6], pedal: [44, 304, 8], slider: [45, 320, 8], linkMode: [46, 328, 8], linkProgram: [47, 336, 8], split: [48, 344, 8], range: [49, 312, 8],
};
export const FIELD = Object.fromEntries(Object.entries(FIELDS).map(([k, [n, at, bits, signed]]) => [k, { n, at, bits, signed: !!signed }]));
export function get(d, k) {
  const f = FIELD[k]; let v = 0; for (let i = 0; i < f.bits; i++) v |= (d[(f.at + i) >> 3] >> ((f.at + i) & 7) & 1) << i;
  return f.signed && v >> (f.bits - 1) ? v - (1 << f.bits) : v;
}
export function set(d, k, v) { const f = FIELD[k]; for (let i = 0; i < f.bits; i++) { const p = f.at + i, m = 1 << (p & 7); if (v >> i & 1) d[p >> 3] |= m; else d[p >> 3] &= ~m; } }
export const limits = (k) => {
  const f = FIELD[k], own = { transpose1: [0, 60], transpose2: [0, 60], slider: [0, 13], linkMode: [0, 3], linkProgram: [1, PROGRAMS], split: [0, 60], range: [0, 1] }[k];
  return own ?? (f.signed ? [-(1 << (f.bits - 1)), (1 << (f.bits - 1)) - 1] : [0, (1 << f.bits) - 1]);
};
/** The parameter key of a controller, or null. */
export const keyOfController = (cc) => { const n = cc >= 2 && cc <= 31 ? cc - 2 : cc >= 96 && cc <= 115 ? cc - 66 : -1; return Object.keys(FIELD).find((k) => FIELD[k].n === n) ?? null; };
/** The value a controller sets: 7 bits, two's complement; the two 8-bit values are sent halved. */
export function controllerValue(k, v) { const [low, high] = limits(k); let x = k === 'volume' || k === 'pedal' ? v * 2 : low < 0 && v > 63 ? v - 128 : v; if (x < low || x > high) x = null; return x; }

/** Our own start sound: both oscillators as saws, one a little sharp, a slow filter. */
export function initProgram() {
  const d = new Uint8Array(PROGRAM), put = (o) => { for (const k in o) set(d, k, o[k]); };
  put({ volume: 192, rate: 80, modRange: 3, bendRange: 6, sustain: 63, sustainDecay: 63, decay: 63, volDecay: 63, volRelease: 6, release: 6, transpose1: 12, transpose2: 12, vibrato2: -64, detune: -6, width1: -64, width2: -64, cutoff: 100, slider: 6, linkProgram: 1, split: 24 });
  return d;
}
/** Values the unit takes: what is out of range goes to the nearest one, and the ten unused bytes are cleared. */
export function tidyProgram(src) {
  const d = Uint8Array.from({ length: PROGRAM }, (_, i) => src?.[i] ?? 0); d.fill(0, 28, 38); d[27] &= 0x3f;
  for (const k in FIELD) { const [a, b] = limits(k), v = get(d, k); if (v < a || v > b) set(d, k, Math.max(a, Math.min(b, v))); }
  return d;
}

// ------------------------------------------------------------------ the settings (LOWER FUNCTION pages), as the unit's memory holds them in revisions 9 to 11
// Read from there; changed by the switches of the panel, as a hand would do it.
export const SETTINGS_REVISIONS = [9, 10, 11];
/** [first byte in memory, count]: the pieces the page reads, one after the other. */
export const PIECES = [[0x47d, 1], [0xd56, 0x29], [0xf73, 5], [0x1050, 1], [0x10f7, 3], [0x14a8, 1]];
export const SETTINGS = PIECES.reduce((n, p) => n + p[1], 0);
export const settingAt = (address) => { let at = 0; for (const [from, n] of PIECES) { if (address >= from && address < from + n) return at + address - from; at += n; } return -1; };
/** The lamps: steady and flashing ones. */
export const LAMPS = { address: 0x1688, count: 8, lower: [6, 4], upper: [7, 0x20] };
export const METRONOME = 0x47b; // not 0: it runs
export const lamp = (c, n) => text(c, `L${two(n)}`); // 1 STOP, 2 RECORD, 3 PLAY: answers 1 when lit
export const KEY = { stop: 1, record: 2, play: 3, lower: 4, link: 5, upper: 0x24, letter: (l) => 0x25 + 'ABCDEFGHIJK'.indexOf(l), number: (n) => 0x2f + n };

// ------------------------------------------------------------------ sequences: 7 bytes, then events of three (ticks since the last one, message, value)
export const TICKS = 48, TEMPO = 2621.44 / 120; // the tempo word: 65536ths of a tick at 2400 a second
const START = 7;
export const isSequence = (d) => d?.length >= START + 9 && d[0] === 0x0b && d[1] === 0 && (d.length - START) % 3 === 0;
export function decodeSequence(d) {
  const events = []; let tick = 0;
  for (let i = START; i + 2 < d.length; i += 3) { tick += d[i]; if (d[i + 1] || d[i + 2]) events.push({ tick, msg: d[i + 1], value: d[i + 2] }); }
  const word = d[2] | d[3] << 8;
  return { tempo: word ? word / TEMPO : 0, program: d[4], chain: d[5], cue: !!(d[6] & 1), events, ticks: tick };
}
/** Notes of a sequence: {note, start, end, velocity}. The unit counts a note number four higher than MIDI. */
export function sequenceNotes(s) {
  const open = new Map(), out = [];
  for (const e of s.events) {
    if (e.msg < 13 || e.msg > 0x7c) continue; const note = e.msg - 4, was = open.get(note), on = e.value < 0x40 || e.value >= 0xc0;
    if (was) { was.end = Math.max(was.start + 1, e.tick); open.delete(note); }
    if (on) { const n = { note, start: e.tick, end: s.ticks, velocity: Math.min(127, (e.value & 63) * 2 + 1) }; out.push(n); open.set(note, n); }
  }
  return out;
}
export function encodeSequence({ tempo = 0, program = 1, chain = 0, cue = false, events, ticks }) {
  const word = tempo ? Math.max(0x28f, Math.min(0x1eb9, Math.round(tempo * TEMPO))) : 0, out = [0x0b, 0, word & 255, word >> 8, program, chain, cue ? 1 : 0]; let at = 0;
  const wait = (to) => { let dt = to - at; at = to; while (dt > 255) { out.push(255, 0, 0); dt -= 255; } return dt; };
  for (const e of [...events].sort((a, b) => a.tick - b.tick)) out.push(wait(e.tick), e.msg, e.value);
  out.push(wait(Math.max(ticks ?? 0, at)), 0x0c, 0x01, 0, 0, 0, 0, 0, 0); return Uint8Array.from(out);
}
/** Header changes keep every event. */
export function withHeader(d, h) { const r = Uint8Array.from(d); if (h.tempo !== undefined) { const w = h.tempo ? Math.max(0x28f, Math.min(0x1eb9, Math.round(h.tempo * TEMPO))) : 0; r[2] = w & 255; r[3] = w >> 8; } if (h.program) r[4] = h.program; if (h.chain !== undefined) r[5] = h.chain; if (h.cue !== undefined) r[6] = h.cue ? 1 : 0; return r; }
export function sequenceMsgs(c, n, d) {
  const out = [create(c, SEQUENCE + n - 1, d.length), open(c, SEQUENCE + n - 1, true)];
  for (let at = 0; at < d.length; at += 128) out.push(writeBytes(c, at, d.subarray(at, at + 128)));
  return out;
}
