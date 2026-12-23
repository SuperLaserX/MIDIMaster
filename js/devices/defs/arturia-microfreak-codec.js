// Arturia MicroFreak OS 5.0.0: messages, presets as bytes and the texts of its display. docs/devices/arturia-microfreak.md.
//
// A preset here is 4096 bytes: the 32-byte header of the unit's memory (flags, number, category, version, name), then the 4064
// bytes of the preset in the layout OS 5.0.0 writes. A preset of an older version is brought into that layout when it is read,
// as the unit does when it loads one: starting values, then every parameter by its name.

import * as T from './arturia-microfreak-data.js';

export const HEADER = 32;
export const BODY = 4064;
export const SIZE = HEADER + BODY;
export const PATTERNS = 0x7bc; // in the body: two patterns of PATTERN bytes
export const PATTERN = 0x412;
export const STEPS = 64;
export const VERSION = 0x33;
export const AT = { flags: 0, number: 4, category: 6, version: 7, name: 8 };
export const NAME = 14;
export const PRESETS = 512;
export const WAVE_BYTES = 16384; // a user wavetable: 32 cycles of 256 samples, 16 bits, in four parts
export const PART_BYTES = 4096;
const EMPTY = 0x80000000;

// ------------------------------------------------------------------ messages
const HEAD = [0xf0, 0x00, 0x20, 0x6b, 0x07];
export const frame = (cmd, data = [], seq = 0, dev = 1) => [...HEAD, dev, seq & 127, data.length, cmd, ...data, 0xf7];

/** {cmd, data, seq, dev} of a MicroFreak message, else null. */
export function parse(raw) {
  if (!raw || raw.length < 10 || raw[raw.length - 1] !== 0xf7 || HEAD.some((b, i) => raw[i] !== b)) return null;
  return { dev: raw[5], seq: raw[6], cmd: raw[8], data: Uint8Array.from(raw.slice(9, -1)) };
}

/** Groups of seven bytes with their top bits in a byte before them. */
export function pack(d) {
  const out = [];
  for (let i = 0; i < d.length; i += 7) {
    const c = Array.from(d.slice(i, i + 7));
    out.push(c.reduce((h, x, k) => h | ((x >> 7) << k), 0), ...c.map((x) => x & 127));
  }
  return out;
}
export function unpack(d) {
  const out = [];
  for (let i = 0; i < d.length; i += 8) for (let k = 1; k < 8 && i + k < d.length; k++) out.push(d[i + k] | (((d[i] >> (k - 1)) & 1) << 7));
  return Uint8Array.from(out);
}

const at = (n) => [n >> 7, n & 127];
/** `bytes` as numbered blocks of 28 bytes: 146 of them, the last one 17. */
export function blocks(bytes) {
  const full = new Uint8Array(Math.ceil(bytes.length / 28) * 28); full.set(bytes);
  const n = full.length / 28;
  return Array.from({ length: n }, (_, i) => frame(i === n - 1 ? 0x17 : 0x16, pack(full.subarray(28 * i, 28 * i + 28)), i + 2));
}
const headerData = (n, d, last) => [...at(n), last, ...pack(Uint8Array.from([...d.slice(0, 4), n & 255, n >> 8, d[AT.category]])), d[AT.version], ...d.slice(8, HEADER - 1).map((x) => x & 127)];
/** The bytes a write puts into memory: the header with its place, "empty" cleared. */
const written = (d) => { const h = Uint8Array.from(d.slice(0, HEADER)); h[3] &= 0x7f; h[AT.version] = VERSION; return h; };

export const M = {
  header: (n) => frame(0x19, [...at(n), 0], 1),
  /** A unit's answer to it: the header as it is in the memory. */
  headerIs: (n, h) => frame(0x52, headerData(n, h, 0), 1),
  open: (n) => frame(0x19, [...at(n), 1], 1),
  next: (seq = 0) => frame(0x18, [], seq),
  /** Everything that writes a preset into memory n: the data (the unit writes its flash on the last block), then header and name. */
  store: (n, d) => { const h = written(d); return [frame(0x52, headerData(n, h, 1), 1), frame(0x15, [], 2), ...blocks(d.subarray(HEADER)), frame(0x52, headerData(n, h, 0), 3)]; },
  set: (id, v) => frame(0x40, [0, id >> 8, id & 127, (v >> 8) & 127, v & 127]),
  get: (id) => frame(0x41, [0, id >> 8, id & 127]),
  setting: (i, v) => frame(0x42, [i, v]),
  settingReq: (i) => frame(0x43, [i]),
  sample: (i) => frame(0x5b, [i]),
  waveOpen: (t, part) => frame(0x55, [t, part], 1),
  waveName: (t) => frame(0x57, [t], 1),
  waveStore: (t, bytes, name) => [
    ...Array.from({ length: 4 }, (_, p) => [frame(0x54, [t, p], 1), frame(0x15, [], 2), ...blocks(bytes.subarray(p * PART_BYTES, (p + 1) * PART_BYTES))]).flat(),
    frame(0x56, [t], 1), frame(0x15, [], 2), ...blocks(waveHeader(t, name)),
  ],
};
/** A wavetable's 32-byte header: its number, two marks and the name. */
export function waveHeader(t, name) {
  const h = new Uint8Array(32); h[0] = t; h[8] = t; h[10] = 1; h[11] = 1;
  [...String(name ?? '').slice(0, 15)].forEach((c, i) => { h[12 + i] = c.charCodeAt(0) & 127; });
  return h;
}
const zeroText = (d) => { const n = d.findIndex((c) => c < 32 || c > 126); return String.fromCharCode(...(n < 0 ? d : d.slice(0, n))).trim(); };
export const waveNameOf = (h) => zeroText(h.slice(12, 28));
/** A sample's header (24 bytes): {name, mark} (the mark is how a preset finds its sample), null for an empty place. */
export const sampleOf = (h) => (h[23] === 0xff ? null : { name: zeroText(h.slice(10, 23)), mark: h[8] | (h[9] << 8) });

/** The number a live change carries: the unit takes seven bits of each byte, so the nearest number without bit 7. */
export const liveValue = (v) => { const x = Math.max(0, Math.min(0x7fff, v)); return x & 0x80 ? ((x & 0x40) && (x >> 8) < 127 ? (x & 0x7f00) + 0x100 : (x & 0x7f00) | 0x7f) : x; };
/** A parameter answer (40): {id, value}, the value signed. */
export function readValue(m) {
  if (m?.cmd !== 0x40 || m.data.length < 5) return null;
  const [h, ih, il, vh, vl] = m.data;
  const v = ((vh | (h & 0x10 ? 0x80 : 0)) << 8) | vl | (h & 8 ? 0x80 : 0);
  return { id: ((ih | (h & 0x40 ? 0x80 : 0)) << 8) | il | (h & 0x20 ? 0x80 : 0), value: (v << 16) >> 16 };
}
/** A preset header answer (52) or a header being written: {number, last, header}. */
export function readHeader(m) {
  if (m?.cmd !== 0x52 || m.data.length < 12) return null;
  const d = m.data;
  const h = new Uint8Array(HEADER); h.set(unpack(d.slice(3, 11)), 0); h[AT.version] = d[11]; h.set(d.slice(12, 12 + HEADER - 8), 8);
  return { number: (d[0] << 7) | d[1], last: d[2], header: h };
}

// ------------------------------------------------------------------ presets
const wordAt = (d, o) => d[o] | (d[o + 1] << 8);
const setWord = (d, o, v) => { d[o] = v & 255; d[o + 1] = (v >> 8) & 255; };
/** The parameters: id, name, group, type byte, starting value and where the value is in the 4096 bytes. */
export const PARAMS = [];
const START = (() => {
  const d = new Uint8Array(SIZE).fill(0xff, HEADER, HEADER + PATTERNS);
  let o = HEADER;
  const text = (tag, s) => { d[o++] = tag | s.length; for (const c of s) d[o++] = c.charCodeAt(0); };
  for (const [group, high, list] of T.LAYOUT) {
    text(0x20, group);
    for (const [name, low, type, value] of list) {
      text(0x40, name); d[o++] = 0x63; d[o++] = type;
      PARAMS.push({ id: (high << 8) | low, key: `${group}.${name}`, group, name, type, value, offset: o });
      setWord(d, o, value); o += 2;
    }
    d[o++] = 0x40;
  }
  d[o++] = 0x20;
  for (let p = 0; p < 2; p++) {
    const b = HEADER + PATTERNS + p * PATTERN;
    for (let s = 0; s < STEPS; s++) { d.fill(0xff, b + 16 * s, b + 16 * s + 4); d.fill(100, b + 16 * s + 4, b + 16 * s + 8); }
    d.fill(0xff, b + 0x400, b + 0x408); d.set([10, 4, p, 1 - p, 0, 0, 0, 0, 0xff, 0], b + 0x408);
  }
  d[AT.category] = 10; d[AT.version] = VERSION;
  [...'Init'].forEach((c, i) => { d[AT.name + i] = c.charCodeAt(0); });
  return d;
})();
export const initPreset = () => Uint8Array.from(START);
export const PARAM = new Map(PARAMS.map((p) => [p.id, p]));
const BY_NAME = new Map(PARAMS.map((p) => [p.key, p]));
export const patternAt = (p) => HEADER + PATTERNS + p * PATTERN;
export const valueOf = (d, id) => { const p = PARAM.get(id); return p ? wordAt(d, p.offset) : 0; };
export const putValue = (d, id, v) => { const p = PARAM.get(id); if (p) setWord(d, p.offset, v & 0xffff); };

// older versions knew fewer oscillator types
const OLD_TYPES = { 0x10: 12, 0x11: 13, 0x30: 14, 0x31: 17, 0x32: 18 };
/** A preset in the layout above from its header and data; null when the data is not a preset. */
export function normalise(header, body) {
  const d = initPreset();
  d.set(header.slice(0, HEADER));
  let o = 0; let group = '';
  let seen = 0;
  const end = Math.min(PATTERNS, body.length);
  while (o < end) {
    const t = body[o++];
    if (t === 0x20) break;
    if (t === 0x40) continue;
    const text = String.fromCharCode(...body.slice(o, o + (t & 31))); o += t & 31;
    if ((t & 0xe0) === 0x20) { group = text; continue; }
    if ((t & 0xe0) !== 0x40 || body[o] !== 0x63) return seen ? d : null;
    const p = BY_NAME.get(`${group}.${text}`);
    if (p) { let v = wordAt(body, o + 2); const n = p.id === 0 && OLD_TYPES[header[AT.version]]; if (n) v = rawOf(stepOf(v, n), 22); setWord(d, p.offset, v); }
    seen++; o += 4;
  }
  if (!seen) return null;
  if (body.length >= PATTERNS + 2 * PATTERN) d.set(body.slice(PATTERNS, PATTERNS + 2 * PATTERN), HEADER + PATTERNS);
  d[AT.version] = VERSION;
  return d;
}
export const isEmpty = (header) => ((header[3] << 24) >>> 0) >= EMPTY;

// ------------------------------------------------------------------ the unit's scales and texts
/** The step (0-n) of a stored value and back, for a type byte of 1-127 (0800E644). */
export const stepOf = (v, n) => Math.max(0, Math.min(n, ((n + 1) * (v & 0x7fff)) >> 15));
export const rawOf = (i, n) => Math.trunc((i * 0x7fff + (n >> 1)) / n);

const f32 = Math.fround;
const int = Math.trunc;
const pct = (v) => `${(((v >> 8) + 1) * 25) >> 5}%`;
const tenth = (v) => {
  const x = v / 327.67 + (v > 0 ? 0.05 : v < 0 ? -0.05 : 0);
  if (Math.abs(x) >= 100) return String(int(x));
  const t = int(x * 10); const w = int(x); const r = Math.abs(t % 10);
  return `${x < 0 && !w && r ? '-' : ''}${w}${r ? `.${r}` : ''}`;
};
const ms = (x) => (x >= 1000 ? `${int(x / 1000)}.${int(x / 100) % 10}s` : `${int(x + 0.5)}ms`);
const cube = (v) => { const x = v / 32767; return x * x * x * 10000; };
const table = (v, list) => {
  const x = v / 3640; const i = int(x);
  if (i >= 9) return `${list[9] / 1000}.0s`;
  const r = int(x * 100) % 100;
  return ms(((100 - r) * list[i] + r * list[i + 1]) / 100);
};
const glide = (v, mode) => {
  if (!v) return 'Off';
  if (mode === 1) return T.GLIDE_DIV[Math.min(10, int(v / 3276.6))];
  const x = cube(v);
  return `${x >= 1000 ? `${int(x / 1000)}.${String(int(x / 10) % 100).padStart(2, '0')}s` : `${int(x + 0.5)}ms`}${mode === 2 ? '/octave' : ''}`;
};
const hertz = (v) => {
  const x = 16.3516 * 2 ** (v / 3072);
  return x > 1000 ? `${int(x / 1000)}.${int(x / 100) % 10}KHz` : `${int(x)}Hz`;
};
const lfoRate = (v) => {
  const i = v >> 8; const a = T.LFO_RATES[i];
  const x = (a + Math.floor(((v & 255) * (T.LFO_RATES[i + 1] - a)) / 255)) / 1349126.4;
  return x >= 100 ? '100.00Hz' : `${int(x)}.${String(int(x * 100) % 100).padStart(2, '0')}Hz`;
};
const tempo = (v) => { const t = v >= 0x7b0c ? 24000 : Math.floor((2 * v) / 3) + 3000; return `${int(t / 100)}.${int(t / 10) % 10}bpm`; };
const scan = (v) => {
  const x = v < 0x4000 ? v / 32768 : v < 0x6000 ? ((v - 0x4000) / 8192) * 0.5 + 0.5 : v < 0x6080 ? 1 : ((v - 0x6080) * 4) / 8064 + f32(1.01);
  return `x${(Math.floor(Math.min(5, x) * 100) / 100).toFixed(2)}`;
};
const OSC_TEXT = {
  '1.3': (v) => String(50 + int((v * 45) / 32767 + 0.5)),
  '2.1': (v) => T.SUPERWAVE[stepOf(v, 3)], '3.1': (v) => T.TABLES[stepOf(v, 15)], '18.1': (v) => T.TABLES[stepOf(v, 15)], '10.1': (v) => T.CHORDS[stepOf(v, 10)],
  '14.1': (v) => vocoder(v), '19.3': (v) => tenth((v - 0x4000) * 2), '19.5': (v) => (v < 0x80 ? 'Off' : tenth(((v - 0x80) * 0x807f) >> 15)), '20.1': scan,
};
const vocoder = (v) => (v <= 3276 ? 'Saw' : v > 29491 ? 'Noise' : `PW${50 + ((int(((v - 3276) * 0x7fff) / 26215) * 3) >> 11)}%`);
/** What the unit shows for value `v` of oscillator knob `id` (1, 3, 5) with oscillator `type`. */
export const oscText = (type, id, v) => (OSC_TEXT[`${type}.${id}`] ?? tenth)(v);

const FORMAT = {
  0x101: hertz, 0x102: pct, 0x201: (v) => ms(cube(v)), 0x202: pct, 0x203: (v) => ms(cube(v)), 0x204: (v, get) => (stepOf(get(0x200), 2) ? table(v, T.HOLD_MS) : pct(v)), 0x205: pct, 0x206: pct,
  0x406: (v) => String(v >> 8), 0x407: (v) => String(v >> 8),
  0x300: (v, get) => glide(v, stepOf(get(0x304), 2)), 0x403: tempo, 0x502: lfoRate, 0x601: (v) => table(v, T.ATTACK_MS), 0x602: (v) => table(v, T.DECAY_MS), 0x603: pct, 0x605: pct,
};
/** What the unit shows for value `v` of a continuous parameter; get(id): the other values of the preset. */
export function textOf(id, v, get = () => 0) {
  if (id < 6) return oscText(stepOf(get(0), 22), id, v);
  if (id >= 0xa00 && id < 0x1100) return tenth((v << 16) >> 16);
  return FORMAT[id] ? FORMAT[id](v, get) : tenth(v);
}

/** Whose messages these are: the PolyBrute uses the same frame, with a shorter preset message and no wavetables; null when they do not tell. */
export function whose(msgs) {
  let settings = null;
  for (const raw of msgs) {
    const m = parse(raw);
    if (!m) continue;
    if (m.cmd === 0x52) return m.data.length === 3 ? 'polybrute' : 'microfreak';
    if (m.cmd === 0x40 || (m.cmd >= 0x54 && m.cmd <= 0x5b)) return 'microfreak';
    if (m.cmd === 0x42) settings = m.dev === 0x7f ? 'polybrute' : 'microfreak'; // as each editor writes them
  }
  return settings;
}

// ------------------------------------------------------------------ transfers
/**
 * Read a block transfer: the message that opens it, then each block asked for when the one before is in; limit: only the
 * first blocks (the unit takes the next command all the same). A block that does not come: the whole read again, twice at most.
 */
export async function readBlocks(g, open, limit = Infinity, tries = 3) {
  const parts = [];
  let done = false; let seq = 1;
  const next = () => g.client.sendNow(Uint8Array.from(M.next(++seq)));
  try {
    await g.client.request(Uint8Array.from(open), {
      timeout: 1500, quiet: 1500, complete: () => done,
      collect: (_m, raw) => {
        const m = parse(raw);
        if (m?.cmd === 0x15) { if (!parts.length) next(); return true; }
        if (m?.cmd !== 0x16 && m?.cmd !== 0x17) return false;
        parts.push(unpack(m.data));
        if (m.cmd === 0x17 || parts.length >= limit) done = true; else next();
        return true;
      },
    });
  } catch (err) { if (tries > 1 && !err.cancelled && !g.client.hold) return readBlocks(g, open, limit, tries - 1); throw err; }
  return joined(parts);
}
/**
 * Write a list of messages the unit answers one by one (18): each goes out when the one before is answered, in one piece of
 * the queue. A lost block is not noticed by the unit, so an answer that does not come starts the write again, twice at most.
 */
export async function writeAcked(g, msgs, tries = 3) {
  let i = 0;
  try {
    await g.client.request(Uint8Array.from(msgs[0]), {
      timeout: 3000, quiet: 3000, complete: () => i >= msgs.length,
      collect: (_m, raw) => {
        if (parse(raw)?.cmd !== 0x18) return false;
        i++;
        if (i < msgs.length) g.client.sendNow(Uint8Array.from(msgs[i]));
        return true;
      },
    });
  } catch (err) { if (tries > 1 && !err.cancelled && !g.client.hold) return writeAcked(g, msgs, tries - 1); throw err; }
  return true;
}
export function joined(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/**
 * The transfers in a list of messages: {kind: 'preset', number, header, body}, {kind: 'wave', table, part, body}, {kind: 'waveName', table, body},
 * each with its messages; what belongs to no transfer is left out. Both what the editor writes and what the unit answers.
 */
export function transfers(msgs) {
  const out = [];
  let cur = null; let blocksNow = null;
  const close = () => { if (cur && (cur.body || cur.kind === 'preset')) out.push(cur); cur = null; blocksNow = null; };
  for (const raw of msgs) {
    const m = parse(raw);
    if (!m) continue;
    const h = readHeader(m);
    if (h) {
      if (cur?.kind === 'preset' && cur.number === h.number && cur.body && !h.last) { cur.header = h.header; cur.msgs.push(raw); close(); continue; }
      close(); cur = { kind: 'preset', number: h.number, header: h.header, body: null, msgs: [raw] };
    } else if (m.cmd === 0x54) { close(); cur = { kind: 'wave', table: m.data[0], part: m.data[1], body: null, msgs: [raw] }; }
    else if (m.cmd === 0x56) { close(); cur = { kind: 'waveName', table: m.data[0], body: null, msgs: [raw] }; }
    else if (cur && m.cmd === 0x15) { cur.msgs.push(raw); blocksNow = []; }
    else if (cur && (m.cmd === 0x16 || m.cmd === 0x17)) {
      cur.msgs.push(raw); (blocksNow ??= []).push(unpack(m.data));
      if (m.cmd === 0x17) { cur.body = joined(blocksNow); blocksNow = null; if (cur.kind !== 'preset') close(); }
    }
  }
  close();
  return out;
}
/** The presets of a list of messages: [{number, data, msgs}]. */
export const presetsIn = (msgs) => transfers(msgs).filter((t) => t.kind === 'preset' && t.body?.length >= BODY).map((t) => ({ number: t.number, data: normalise(t.header, t.body), msgs: t.msgs })).filter((t) => t.data);
/** The wavetables: [{table, bytes, name, msgs}], complete ones only. */
export function wavesIn(msgs) {
  const all = new Map();
  for (const t of transfers(msgs)) {
    if (t.kind === 'preset') continue;
    if (!all.has(t.table)) all.set(t.table, { table: t.table, bytes: new Uint8Array(WAVE_BYTES), parts: 0, name: '', msgs: [] });
    const w = all.get(t.table); w.msgs.push(...t.msgs);
    if (t.kind === 'waveName') w.name = waveNameOf(t.body); else if (t.part < 4) { w.bytes.set(t.body.subarray(0, PART_BYTES), t.part * PART_BYTES); w.parts |= 1 << t.part; }
  }
  return [...all.values()].filter((w) => w.parts === 15);
}
