// Waldorf Protein (firmware 1.03 b3): eight-voice wavetable synthesizer with the Microwave 1 wavetables, four layers
// to a sound, two effects, an arpeggiator and a 32-step sequencer, 360 preset slots. USB-C MIDI and TRS MIDI.
//
// Everything here comes from the 1.03b3 firmware (PROTEIN.UF2: an ESP32-S3 image, ESP-IDF 5.5.1; read with headless
// Ghidra in re/waldorf/protein) and was checked on the unit over USB; docs/devices/waldorf-protein.md has the details,
// the differences between firmware 1.00, 1.01, 1.02 and 1.03b3, and USB against TRS.
//
// - SysEx: F0 3E 2F <dev> <msg> <ref> ... <sum of the bytes after F0, & 7F> F7. dev: the unit's Device ID (Settings,
//   0-126) or 7F, which every Protein takes. 32-bit values travel as five 7-bit bytes, bits 28-31 first.
// - A sound is 561 float values, each sent with its 4-character tag, 98 to a message (six messages). Message 10h is
//   the edit buffer, both ways (the panel's Send, the editor's changes); 13h stores into a slot. The first message also
//   carries the format version (8), the category and the 24-byte name (the unit keeps 23 characters). Message 1 of a
//   sound starts it again from the defaults, so a sound is always sent whole.
// - Requests: 11h edit buffer, 12h preset, 14h delete, 20h names (21h), 30h screen (31h), 40h firmware version (41h).
//   Each message of a sound the unit takes is acknowledged (0Fh: code 0 OK, 1 empty slot, 2 bad slot, 3 checksum,
//   4 unexpected ref, 5 unexpected sequence number); a reply goes back to the port the request came in on.
// - No message sets one value, and no message reads or writes the settings (MIDI channels, Device ID, the CC map,
//   MPE, SysEx Out...): a change in the editor sends the whole sound to the edit buffer; settings are set on the unit.
// - Firmware before 1.03 takes sounds (10h) but answers no request (no reads, no slots).
// - Values are shown as the unit shows them: the parameter table's own texts and formats (FUN_42019024); the envelope
//   page shows its stages as 0-100, the Arp / Seq page Swing and Gate as 0-100, the step page the velocity in percent.

import { LAYER_PARAMS, SOUND_PARAMS, OPTIONS, WAVETABLE_NAMES, CATEGORIES } from './waldorf-protein-data.js';
import { proteinTranslator } from './waldorf-protein-translate.js';
import { dialog, h } from '../../core/ui/dom.js';

export { LAYER_PARAMS, SOUND_PARAMS, OPTIONS, WAVETABLE_NAMES, CATEGORIES };

// ------------------------------------------------------------------ the sound's layout in the editor
export const LAYERS = 4;
export const PER_LAYER = LAYER_PARAMS.length; // 84
export const COUNT = LAYERS * PER_LAYER + SOUND_PARAMS.length; // 561
export const HEADER = 26; // version, category, name (24)
export const SIZE = HEADER + COUNT * 4; // the floats, little-endian
export const NAME_LEN = 23; // the 24th byte is always 0
export const SLOTS = 360;
export const PER_MESSAGE = 98;
export const MESSAGES = Math.ceil(COUNT / PER_MESSAGE); // 6
export const FORMAT = 8;
export const NAME_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_!()[]=.#+*?% ';
export const MSG = { response: 0x0f, sound: 0x10, editRequest: 0x11, presetRequest: 0x12, store: 0x13, del: 0x14, namesRequest: 0x20, names: 0x21, screenRequest: 0x30, screen: 0x31, versionRequest: 0x40, version: 0x41 };
export const RESPONSES = ['OK', 'empty slot', 'wrong slot', 'wrong checksum', 'unexpected ref id', 'unexpected sequence number'];
const LAYER_LETTERS = 'ABCD';

/** Every value of a sound in the unit's order: {i, tag, id, label, steps, def, bipolar, fmt, opts, layer, base}. */
export const TABLE = [
  ...Array.from({ length: LAYERS }, (_, L) => LAYER_PARAMS.map((r) => ({ base: r[0], tag: `${r[0]}${L + 1}`, layer: L, row: r }))).flat(),
  ...SOUND_PARAMS.map((r) => ({ base: r[0], tag: r[0], layer: null, row: r })),
].map((x, i) => {
  const [, id, label, steps, def, bipolar, fmt, opts] = x.row;
  return { i, tag: x.tag, base: x.base, layer: x.layer, id, label, steps, def: Math.fround(Number(def)), bipolar: !!bipolar, fmt, opts: opts ? OPTIONS[opts] : null };
});
export const BY_TAG = new Map(TABLE.map((t) => [t.tag, t]));
export const indexOf = (tag) => BY_TAG.get(tag)?.i ?? -1;

// ------------------------------------------------------------------ data access
const dv = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength);
export const getF = (d, i) => dv(d).getFloat32(HEADER + 4 * i, true);
export const setF = (d, i, v) => dv(d).setFloat32(HEADER + 4 * i, v, true);
const getBits = (d, i) => dv(d).getUint32(HEADER + 4 * i, true);
const setBits = (d, i, v) => dv(d).setUint32(HEADER + 4 * i, v >>> 0, true);

export function nameOf(d) {
  let s = '';
  for (let i = 0; i < 24; i++) { const c = d[2 + i]; if (!c) break; s += String.fromCharCode(c); }
  return s.replace(/\s+$/, '');
}
export function setName(d, text) {
  const out = Uint8Array.from(d);
  const s = String(text ?? '').slice(0, NAME_LEN);
  for (let i = 0; i < 24; i++) out[2 + i] = i < s.length ? s.charCodeAt(i) & 0x7f : 0;
  return out;
}

/** The unit's Init sound (FUN_4202944c): every default, "Init", no category, layer A active. */
export function initSound() {
  const d = new Uint8Array(SIZE);
  d[0] = FORMAT;
  for (const t of TABLE) setF(d, t.i, t.def);
  setF(d, indexOf('act1'), 1);
  return setName(d, 'Init');
}

// ------------------------------------------------------------------ messages
export const pack32 = (v) => [(v >>> 28) & 0x0f, (v >>> 21) & 0x7f, (v >>> 14) & 0x7f, (v >>> 7) & 0x7f, v & 0x7f];
export const unpack32 = (b, o) => ((((b[o] & 0x0f) << 28) | (b[o + 1] << 21) | (b[o + 2] << 14) | (b[o + 3] << 7) | b[o + 4]) >>> 0);
const tagWord = (tag) => (((tag.charCodeAt(0) << 24) | (tag.charCodeAt(1) << 16) | (tag.charCodeAt(2) << 8) | tag.charCodeAt(3)) >>> 0);
const tagText = (w) => String.fromCharCode((w >>> 24) & 0xff, (w >>> 16) & 0xff, (w >>> 8) & 0xff, w & 0xff);

/** A whole message from the bytes after F0 up to the payload's end: the checksum and F7 added. */
export function frame(body) {
  let sum = 0;
  for (const b of body) sum += b;
  return [0xf0, ...body, sum & 0x7f, 0xf7];
}
export const isProtein = (raw) => !!raw && raw.length >= 8 && raw[0] === 0xf0 && raw[1] === 0x3e && raw[2] === 0x2f && raw[raw.length - 1] === 0xf7;
export function checksumOk(raw) {
  let sum = 0;
  for (let i = 1; i < raw.length - 2; i++) sum += raw[i];
  return (sum & 0x7f) === raw[raw.length - 2];
}
export const msgOf = (raw) => (isProtein(raw) ? raw[4] : -1);
const devOf = (ctx) => (ctx?.deviceId ?? 0x7f) & 0x7f;
let refCounter = 0;
/** The next ref id (1-127): the unit checks that a sound's messages share theirs. */
export const nextRef = () => (refCounter = (refCounter % 127) + 1);

export const request = (msg, payload = [], ctx = null, ref = nextRef()) => frame([0x3e, 0x2f, devOf(ctx), msg, ref, ...payload]);
export const editRequest = (ctx, ref) => request(MSG.editRequest, [], ctx, ref);
export const presetRequest = (slot, ctx, ref) => request(MSG.presetRequest, [slot >> 7, slot & 0x7f], ctx, ref);
export const deleteRequest = (slot, ctx, ref) => request(MSG.del, [slot >> 7, slot & 0x7f], ctx, ref);
export const namesRequest = (first, count, ctx, ref) => request(MSG.namesRequest, [first >> 7, first & 0x7f, count >> 7, count & 0x7f], ctx, ref);
export const screenRequest = (ctx, ref) => request(MSG.screenRequest, [], ctx, ref);
export const versionRequest = (ctx, ref) => request(MSG.versionRequest, [], ctx, ref);
/** The unit's answer to request `req` (its ref): a response (0Fh) with the same ref. */
const answers = (req) => (raw) => isResponse(raw) && raw[5] === req[5];

/** A sound as its six messages: the edit buffer (10h), or a store into `slot` (13h). */
export function encodeSound(data, { slot = null, ctx = null, ref = nextRef() } = {}) {
  const out = [];
  for (let s = 0; s < MESSAGES; s++) {
    const body = [0x3e, 0x2f, devOf(ctx), slot == null ? MSG.sound : MSG.store, ref & 0x7f];
    if (slot != null) body.push(slot >> 7, slot & 0x7f);
    body.push(MESSAGES, s + 1);
    if (s === 0) for (let i = 0; i < HEADER; i++) body.push(data[i] & 0x7f);
    for (let i = s * PER_MESSAGE; i < Math.min(COUNT, (s + 1) * PER_MESSAGE); i++) body.push(...pack32(tagWord(TABLE[i].tag)), ...pack32(getBits(data, i)));
    out.push(frame(body));
  }
  return out;
}

/** The parts of a sound message: {msg, dev, ref, slot, total, seq, header, values: [[tag, bits]]}, or null. */
export function soundPart(raw) {
  const m = msgOf(raw);
  if (m !== MSG.sound && m !== MSG.store) return null;
  let o = 5;
  const ref = raw[o++];
  const slot = m === MSG.store ? (raw[o++] << 7) | raw[o++] : null;
  const total = raw[o++];
  const seq = raw[o++];
  const end = raw.length - 2;
  if (o > end) return null;
  let header = null;
  if (seq === 1) { header = Array.from(raw.slice(o, o + HEADER)); o += HEADER; }
  const values = [];
  for (; o + 10 <= end; o += 10) values.push([tagText(unpack32(raw, o)), unpack32(raw, o + 5)]);
  return { msg: m, dev: raw[3], ref, slot, total, seq, header, values, ok: checksumOk(raw) };
}

/** One sound from its messages (the unit's way: the defaults first, then each tag it knows), or null. */
export function decodeSound(msgs) {
  const parts = msgs.map((m) => soundPart(m)).filter(Boolean);
  const first = parts.findIndex((p) => p.seq === 1);
  if (first < 0) return null;
  const head = parts[first];
  const d = initSound();
  for (let i = 0; i < HEADER; i++) d[i] = head.header[i] ?? 0;
  d[2 + 23] = 0;
  const unknown = [];
  let seen = 0;
  for (const p of parts.slice(first)) {
    if (p.seq < 1 || p.ref !== head.ref || p.msg !== head.msg || p.seq !== seen + 1) break;
    seen = p.seq;
    for (const [tag, bits] of p.values) {
      const t = BY_TAG.get(tag);
      if (t) setBits(d, t.i, bits); else unknown.push(tag);
    }
    if (p.seq === p.total) break;
  }
  return { data: d, slot: head.slot, ref: head.ref, msg: head.msg, total: head.total, complete: seen === head.total, unknown, checksums: parts.every((p) => p.ok) };
}

/** Sounds in a list of messages: [{data, slot, msgs, complete}]. */
export function splitSounds(msgs) {
  const out = [];
  let cur = null;
  for (const m of msgs) {
    const p = soundPart(m);
    if (!p) continue;
    if (p.seq === 1 || !cur || p.ref !== cur.ref || p.msg !== cur.msg) { cur = { ref: p.ref, msg: p.msg, msgs: [] }; out.push(cur); }
    cur.msgs.push(m);
  }
  return out.map((s) => ({ ...decodeSound(s.msgs), msgs: s.msgs })).filter((s) => s.data);
}

/** The response (0Fh): {ref, code, value, text}. */
export function decodeResponse(raw) {
  if (msgOf(raw) !== MSG.response || raw.length < 15) return null;
  const code = (raw[6] << 7) | raw[7];
  return { ref: raw[5], code, value: unpack32(raw, 8), text: RESPONSES[code] ?? `code ${code}` };
}

/** Names (21h): [{slot, name, category, empty}]. */
export function decodeNames(raw) {
  if (msgOf(raw) !== MSG.names) return null;
  const first = (raw[8] << 7) | raw[9];
  const out = [];
  for (let o = 10, k = 0; o + 32 <= raw.length - 2; o += 32, k++) {
    const e = raw.slice(o, o + 32);
    let name = '';
    for (let i = 0; i < 24 && e[i]; i++) name += String.fromCharCode(e[i]);
    out.push({ slot: first + k, name: name.replace(/\s+$/, ''), category: e[24], empty: !e.some((x) => x) });
  }
  return { total: raw[6], seq: raw[7], first, entries: out };
}

export function decodeVersion(raw) {
  if (msgOf(raw) !== MSG.version) return null;
  let s = '';
  for (let i = 6; i < raw.length - 2 && raw[i]; i++) s += String.fromCharCode(raw[i]);
  return s;
}

/** The screen (two 31h messages): 128 x 64 pixels, column after column, two 32-bit words a column (bit 0 at the top). */
export function decodeScreen(msgs) {
  const parts = msgs.filter((m) => msgOf(m) === MSG.screen).sort((a, b) => a[7] - b[7]);
  const words = [];
  for (const m of parts) for (let o = 8; o + 5 <= m.length - 2; o += 5) words.push(unpack32(m, o));
  if (words.length < 256) return null;
  return (x, y) => (words[2 * x + (y >> 5)] >>> (y & 31)) & 1;
}

const soundDone = (list) => {
  const raws = list.map((m) => m.raw ?? m);
  const parts = raws.map((r) => soundPart(r)).filter(Boolean);
  return parts.length > 0 && parts[parts.length - 1].seq === parts[parts.length - 1].total;
};
const isResponse = (raw) => msgOf(raw) === MSG.response;

// ------------------------------------------------------------------ values as the unit shows them
// The unit works its texts out in single precision and prints them with printf, which rounds a tie to the even
// digit (newlib): the same here (f = Math.fround), so a value reads as the unit shows it.
const f = Math.fround;
const trunc = (x) => (Number.isFinite(x) ? Math.trunc(x) : 0);
const clampInt = (n, lo, hi) => Math.max(lo, Math.min(hi, n)) || 0;
/** printf's rounding: to the nearest, a tie to the even number. */
const rhe = (x) => { const r = Math.round(x); return r - x === 0.5 && r % 2 !== 0 ? r - 1 : r; };
const signed = (n, digits, div) => `${n < 0 ? '-' : '+'}${(Math.abs(n) / div).toFixed(digits)}`;
const LOOKAHEAD = f(f(87) / 44100);
const delaySeconds = (v) => f(f(1 / 44100) + f(f(v * v) * 2));
export function delayText(v) {
  const t = delaySeconds(v);
  return t >= 0.1 ? `${t.toFixed(3)} s` : `${(t * 1000).toFixed(3)} ms`;
}
function delayParse(text) {
  const m = /([\d.]+)\s*(ms|s)?/i.exec(text);
  if (!m) return null;
  const t = Number(m[1]) / (/ms/i.test(m[2] || '') || Number(m[1]) > 2 ? 1000 : 1);
  return Math.round(Math.sqrt(Math.max(0, t - 1 / 44100) / 2) * 1000);
}
/** The smallest float that `get` reads as n (the unit truncates). */
function exactly(n, toFloat, get) {
  let x = f(toFloat(n));
  for (let k = 0; k < 4 && get(x) < n; k++) x = f(x + Math.abs(x) * 2 ** -23 + 2 ** -149);
  return x;
}

// [min, max, float -> shown number, shown number -> float, text, truncated?, parse?]: the shown number is the text's
// digits as an integer ("+0.25" is 25, "-12.5 dB" is -125)
const SCALES = {
  plain: [0, 100, (x) => rhe(x * 100), (n) => n / 100, (n) => (n / 100).toFixed(2)], // "%.2f"
  bipolar: [-100, 100, (x) => rhe(f(f(x - 0.5) * 2) * 100), (n) => 0.5 + n / 200, (n) => signed(n, 2, 100)], // "%+.2f" of (v - 0.5) * 2
  percent: [0, 100, (x) => rhe(f(x * 100)), (n) => n / 100, (n) => `${n}%`], // "%.0f%%" of v * 100
  bpm: [20, 400, (x) => rhe(f(20 + f(x * 380))), (n) => (n - 20) / 380, (n) => `${n}`], // "%.0f" of 20 + v * 380
  driveGain: [-200, 200, (x) => rhe(f(-20 + f(x * 40)) * 10), (n) => (n / 10 + 20) / 40, (n) => `${signed(n, 1, 10)} dB`],
  compRatio: [10, 1000, (x) => rhe(f(1 + f(f(f(x * x) * x) * 99)) * 10), (n) => Math.cbrt(Math.max(0, n / 10 - 1) / 99), (n) => `1 : ${(n / 10).toFixed(1)}`, false,
    (text) => { const m = /([\d.]+)\s*$/.exec(text); return m ? Math.round(Number(m[1]) * 10) : null; }],
  compThreshold: [-500, 0, (x) => rhe(f(f(1 - x) * -50) * 10), (n) => 1 + n / 500, (n) => `-${(Math.abs(n) / 10).toFixed(1)} dB`],
  compGain: [-300, 300, (x) => rhe(f(-30 + f(x * 60)) * 10), (n) => (n / 10 + 30) / 60, (n) => `${signed(n, 1, 10)} dB`],
  compAttack: [0, 200, (x) => rhe(f(x * 200)), (n) => n / 200, (n) => `${n} ms`],
  compRelease: [0, 2000, (x) => rhe(f(x * 2000)), (n) => n / 2000, (n) => `${n} ms`],
  compLookahead: [0, 20, (x) => rhe(f(f(x * LOOKAHEAD) * 1000) * 10), (n) => Math.min(1, n / 10000 / LOOKAHEAD), (n) => `${(n / 10).toFixed(1)} ms`],
  // "%.3f s" / "%.3f ms" of 1/44100 + 2 v^2 s: a knob in thousandths of the travel; the text of the value held is
  // worked out from the value itself (dynamic, below)
  delayTime: [0, 1000, (x) => rhe(x * 1000), (n) => n / 1000, (n) => delayText(n / 1000), false, delayParse],
  // the envelope page: "%d" of (int)(v * 100 + 0.05) (FUN_4201f204)
  envelope: [0, 100, (x) => trunc(f(x * 100) + 0.05), (n) => n / 100, (n) => `${n}`, true],
  // the Arp / Seq page: "Sw %d" / "Gt %d" of (int)(v * 100) (FUN_4202223c)
  hundred: [0, 100, (x) => trunc(f(x * 100)), (n) => n / 100, (n) => `${n}`, true],
};
const ENVELOPE_STAGES = new Set(['wea', 'wed', 'wes', 'wer', 'fea', 'fed', 'fes', 'fer', 'aea', 'aed', 'aes', 'aer']);
const scaleOf = (t) => {
  if (ENVELOPE_STAGES.has(t.base)) return 'envelope';
  if (t.base === 'rhsw' || t.base === 'rhrg') return 'hundred';
  if (/^Sv\d\d$/.test(t.tag)) return 'percent'; // the step page: "%.0f%%"
  if (t.fmt && SCALES[t.fmt]) return t.fmt;
  return t.bipolar ? 'bipolar' : 'plain';
};

/** Stepped values: the option or number the unit shows for (int)(v + e), at most the last step. */
const stepEps = (t) => (t.fmt === 'wavetable' || t.base === 'w1p' || t.base === 'w2p' ? 1e-4 : t.fmt === 'octaves' ? 0.05 : 1e-6);
export const wavetableName = (k) => (WAVETABLE_NAMES[k < 32 ? k : k + 24] || '').trim();
function stepText(t) {
  switch (t.fmt) {
    case 'wavetable': return (n) => `${n + 1} ${wavetableName(n)}`;
    case 'octaves': return (n) => `${n + 1} Oct`;
    case 'plus1': return (n) => `${n + 1}`;
    case 'pitch48': return (n) => `${n >= 48 ? '+' : ''}${n - 48}`;
    default: return (n) => `${n}`;
  }
}

// ------------------------------------------------------------------ where each value goes in the editor
const LAYER_GROUP = {
  o1s: 'Osc 1', o1d: 'Osc 1', o1k: 'Osc 1', o1v: 'Osc 1', w1t: 'Osc 1', w1p: 'Osc 1', w1l: 'Osc 1', w1e: 'Osc 1', w1v: 'Osc 1',
  o2s: 'Osc 2', o2d: 'Osc 2', o2k: 'Osc 2', o2v: 'Osc 2', w2t: 'Osc 2', w2p: 'Osc 2', w2l: 'Osc 2', w2e: 'Osc 2', w2v: 'Osc 2',
  dty: 'Dirt', nsv: 'Dirt', gli: 'Glide', glm: 'Glide', pbr: 'Glide',
  wea: 'Wave Env', wed: 'Wave Env', wes: 'Wave Env', wer: 'Wave Env',
  fcu: 'Filter', fre: 'Filter', fty: 'Filter', fkt: 'Filter', drt: 'Filter', fce: 'Filter', fve: 'Filter',
  fea: 'Filter Env', fed: 'Filter Env', fes: 'Filter Env', fer: 'Filter Env',
  aea: 'Amp Env', aed: 'Amp Env', aes: 'Amp Env', aer: 'Amp Env',
  ave: 'Amp', lap: 'Amp', lrp: 'Amp', lav: 'Amp',
  l1p: 'LFO 1', l1r: 'LFO 1', l1c: 'LFO 1', l1h: 'LFO 1', l1y: 'LFO 1', l2p: 'LFO 2', l2r: 'LFO 2', l2c: 'LFO 2', l2h: 'LFO 2', l2y: 'LFO 2',
  lds: 'Layer', plm: 'Layer', mnp: 'Layer', act: 'Layer',
};
const FX_GROUP = { ch: 'Chorus', fl: 'Flanger', ph: 'Phaser', tr: 'Tremolo', dr: 'Drive', cp: 'Compr', eq: 'EQ', dl: 'Delay', rv: 'Reverb' };
function placeOf(t) {
  if (t.layer != null) return { section: `layer${t.layer}`, group: /^m[sda]\d$/.test(t.base) ? 'Mod Matrix' : LAYER_GROUP[t.base] };
  const b = t.base;
  if (b === 'fxt1' || b === 'fxt2') return { section: 'fx', group: 'Effects' };
  if (b === 'bydm') return { section: 'fx', group: 'Bypass' };
  if (FX_GROUP[b.slice(0, 2)] && !['chmd', 'chty', 'chsc'].includes(b)) return { section: 'fx', group: FX_GROUP[b.slice(0, 2)] };
  if (['asmd', 'tbpm', 'rhsl', 'rhrg', 'rhsw', 'rhpt'].includes(b)) return { section: 'arp', group: 'Arp / Seq' };
  if (['aral', 'aroc', 'arre'].includes(b)) return { section: 'arp', group: 'Arpeggiator' };
  if (/^sq/.test(b)) return { section: 'arp', group: 'Sequencer' };
  if (/^S[pvab]\d\d$/.test(b)) return { section: 'steps', group: 'Steps' };
  if (b === 'lymd' || b === 'lyal') return { section: 'common', group: 'Layers' };
  if (['chmd', 'chty', 'chsc', 'scty'].includes(b)) return { section: 'common', group: 'Chord' };
  return { section: 'common', group: 'Controls' }; // flav, mdwl
}

// labels: the unit's own, except where the panel's word keeps two values of one layer apart (the MIDI channels page
// finds a layer's values by label): the oscillator and noise Volume are the panel's Level, the layer's Position its Pan
const LABEL = { o1v: 'Level', o2v: 'Level', nsv: 'Level', lap: 'Pan', drt: 'Drive Type', fxt1: 'FX 1', fxt2: 'FX 2' };
const labelOf = (t) => LABEL[t.base] || t.label.replace(/[:.]$/, '');

const HELP = {
  o1s: 'Semitones.', o2s: 'Semitones.', o1d: 'Fine tune, -1 to +1 semitone.', o2d: 'Fine tune, -1 to +1 semitone.',
  w1t: 'One of the Microwave 1 wavetables (33-64: the second set).', w2t: 'One of the Microwave 1 wavetables (33-64: the second set).',
  w1p: 'The start wave in the table; 61-63 are triangle, square and sawtooth.', w2p: 'The start wave in the table; 61-63 are triangle, square and sawtooth.',
  w1l: 'Limit Waves: the table\'s own waves only, not the three basic ones at its end.', w2l: 'Limit Waves: the table\'s own waves only, not the three basic ones at its end.',
  o1v: 'Oscillator level (the screen says Volume).', o2v: 'Oscillator level (the screen says Volume).',
  w1e: 'How much the wave envelope moves the wave position.', w2e: 'How much the wave envelope moves the wave position.',
  w1v: 'Wave envelope amount scaled by velocity.', w2v: 'Wave envelope amount scaled by velocity.',
  nsv: 'Noise level (the screen says Volume).', dty: 'The Dirt noise generator.',
  pbr: 'Pitch bend range in semitones (0: no per-note bend in MPE).',
  fty: 'Drive turns Cutoff into the drive Amount and shows the Drive Type.', drt: 'The filter section\'s drive (Type Drive).',
  fkt: 'Cutoff key tracking around C3.', ave: 'Velocity on the volume.', lap: 'Pan (the screen says Position).',
  lrp: 'Fix, or a random pan on each note (Rand 1-5).', lav: 'The layer\'s volume.',
  lds: 'Where the layer goes: FX 1 (then FX 2), FX 2 only, or Out (dry).', plm: 'Voice mode.', mnp: 'How many voices the layer may use.',
  act: 'In Multi mode: whether the layer plays.',
  fxt1: 'Each effect type can be used once.', fxt2: 'Each effect type can be used once.', bydm: 'The Bypass effect\'s only value: the unit shows "-" and it does nothing.',
  asmd: 'Off, arpeggiator or sequencer.', tbpm: 'Tempo (with Sync Source Extern the MIDI clock leads).', rhrg: 'Note length (Gt).', rhsw: 'Swing: 50 plays straight (Sw).',
  rhpt: 'One of the 16 rhythm patterns.', arre: 'Notes before the arpeggio starts again.', sqln: 'Steps that play.',
  lymd: 'Solo A-D: one layer plays (the Multi button off); Multi: the layers play together as Alloc says.',
  lyal: 'Multi mode: Layered, in turn, at random, or Midi Split (layer A on the Receive Chan, B on the next channel...).',
  chmd: 'Off, Free (one chord), or a scale: chords of the scale\'s notes.', chty: 'The chord (Mode Free).', chsc: 'The chord\'s notes in the scale (a scale Mode).',
  scty: 'The chord scale.', flav: 'The FLAVOUR dial.', mdwl: 'The mod wheel position kept with the sound (CC 1 sets it).',
};

const OFF_ON_FX = OPTIONS.FXType;
const fxTypes = (d) => [Math.min(9, trunc(getF(d, indexOf('fxt1')) + 1e-6)), Math.min(9, trunc(getF(d, indexOf('fxt2')) + 1e-6))];
const stepped = (d, tag, n) => clampInt(trunc(getF(d, indexOf(tag)) + 1e-6), 0, n - 1);

function makeParam(t) {
  const { section, group } = placeOf(t);
  const p = { key: t.tag, label: labelOf(t), group, section, offset: HEADER + 4 * t.i, size: 4, index: t.i, tag: t.tag, layer: t.layer };
  const help = HELP[t.base];
  if (help) p.help = help;
  const dyn = []; // what the unit's pages change with other values
  if (t.steps > 0) {
    const n = t.steps;
    const eps = stepEps(t);
    const get = (d) => clampInt(trunc(getF(d, t.i) + eps), 0, n - 1);
    Object.assign(p, { min: 0, max: n - 1, get, set: (d, v) => { if (get(d) !== v) setF(d, t.i, Math.fround(v)); } });
    if (t.opts) p.options = t.opts.slice(0, n).map((o, k) => [k, o]);
    else { const text = stepText(t); p.format = text; if (t.fmt === 'wavetable') p.options = Array.from({ length: n }, (_, k) => [k, text(k)]); }
  } else {
    const kind = scaleOf(t);
    const [min, max, toN, toF, text, truncated, parse] = SCALES[kind];
    const get = (d) => clampInt(toN(getF(d, t.i)), min, max);
    const set = (d, v) => {
      if (get(d) === v) return;
      setF(d, t.i, truncated ? exactly(v, toF, (x) => toN(x)) : f(Math.max(0, Math.min(1, toF(v)))));
    };
    Object.assign(p, { min, max, get, set, format: text });
    if (parse) p.parse = parse;
    if (kind === 'delayTime') dyn.push((d) => { const held = get(d); return { format: (n) => (n === held ? delayText(getF(d, t.i)) : text(n)) }; });
  }
  p.sendKey = 'live'; // one live send for every change: the whole sound
  // the unit's pages
  if (t.base === 'fcu' || t.base === 'fre' || t.base === 'drt') {
    const ft = indexOf(`fty${t.layer + 1}`);
    dyn.push((d) => {
      const drive = clampInt(trunc(getF(d, ft) + 1e-6), 0, 5) === 4;
      if (t.base === 'fcu') return drive ? { label: 'Amount' } : {};
      if (t.base === 'fre') return drive ? { hidden: true } : {};
      return drive ? {} : { hidden: true };
    });
  }
  if (t.base === 'fxt1' || t.base === 'fxt2') {
    const other = indexOf(t.base === 'fxt1' ? 'fxt2' : 'fxt1');
    dyn.push((d) => {
      const o = Math.min(9, trunc(getF(d, other) + 1e-6));
      const own = Math.min(9, trunc(getF(d, t.i) + 1e-6));
      return { options: OFF_ON_FX.map((x, k) => [k, x]).filter(([k]) => k === 0 || k !== o || k === own) };
    });
  }
  if (section === 'fx' && group !== 'Effects') {
    const want = group === 'Bypass' ? 0 : OFF_ON_FX.indexOf(group);
    dyn.push((d) => (fxTypes(d).includes(want) ? {} : { hidden: true }));
  }
  if (t.base === 'chty') dyn.push((d) => (stepped(d, 'chmd', 14) === 1 ? {} : { hidden: true }));
  if (t.base === 'chsc' || t.base === 'scty') dyn.push((d) => (stepped(d, 'chmd', 14) >= 2 ? {} : { hidden: true }));
  if (dyn.length) p.dynamic = (d, ctx) => Object.assign({}, ...dyn.map((fn) => fn(d, ctx)));
  if (/^S[pvab]\d\d$/.test(t.tag)) { p.step = Number(t.tag.slice(2)); p.lane = { p: 'Pitch', v: 'Velo', a: 'Param 1', b: 'Param 2' }[t.tag[1]]; p.label = `Step ${p.step + 1} ${p.lane}`; }
  return p;
}

const CATEGORY = {
  key: 'category', label: 'Category', group: 'Preset', section: 'common', offset: 1, size: 1, min: 0, max: 127,
  options: CATEGORIES.map((c, k) => [k, c]),
  dynamic: (d) => (d[1] < CATEGORIES.length ? {} : { options: [...CATEGORIES.map((c, k) => [k, c]), [d[1], `${d[1]} (none shown)`]] }),
  help: 'For the preset list\'s category filter (Save page).',
};
const VERSION = {
  key: 'format', label: 'Format', group: 'Preset', section: 'common', offset: 0, size: 1, min: 0, max: 127, readOnly: true,
  help: 'The sound format the unit wrote (8 in firmware 1.03b3); kept as read.',
};
export const PARAMS = [...TABLE.map(makeParam), CATEGORY, VERSION];
export const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));

const SECTIONS = [
  ...Array.from({ length: LAYERS }, (_, L) => ({ key: `layer${L}`, label: `Layer ${LAYER_LETTERS[L]}` })),
  { key: 'fx', label: 'Effects' }, { key: 'arp', label: 'Arp / Seq' }, { key: 'steps', label: 'Steps' }, { key: 'common', label: 'Sound' },
];

// cards in the panel's order; rows where the panel has them
const lk = (bases) => Array.from({ length: LAYERS }, (_, L) => bases.map((b) => `${b}${L + 1}`)).flat();
const LAYOUT = [
  { group: 'Osc 1', rows: [{ label: 'Wave', keys: lk(['w1t', 'w1p', 'w1l', 'o1v']) }, { label: 'Pitch', keys: lk(['o1s', 'o1d', 'o1k']) }, { label: 'Env', keys: lk(['w1e', 'w1v']) }] },
  { group: 'Osc 2', rows: [{ label: 'Wave', keys: lk(['w2t', 'w2p', 'w2l', 'o2v']) }, { label: 'Pitch', keys: lk(['o2s', 'o2d', 'o2k']) }, { label: 'Env', keys: lk(['w2e', 'w2v']) }] },
  { group: 'Wave Env' }, { group: 'Dirt' }, { group: 'Glide' },
  { group: 'Filter', rows: [{ label: '', keys: lk(['fty', 'fcu', 'fre', 'drt']) }, { label: '', keys: lk(['fkt', 'fce', 'fve']) }] },
  { group: 'Filter Env' }, { group: 'Amp Env' },
  { group: 'Amp', rows: [{ label: '', keys: lk(['lav', 'ave']) }, { label: '', keys: lk(['lap', 'lrp']) }] },
  { group: 'LFO 1' }, { group: 'LFO 2' },
  { group: 'Mod Matrix', wide: true, rows: Array.from({ length: 8 }, (_, k) => ({ label: `${k + 1}`, keys: lk([`ms${k + 1}`, `md${k + 1}`, `ma${k + 1}`]) })) },
  { group: 'Layer' },
  { group: 'Effects' }, { group: 'Bypass' }, ...['Chorus', 'Flanger', 'Phaser', 'Tremolo', 'Drive', 'Compr', 'EQ', 'Delay', 'Reverb'].map((group) => ({ group })),
  { group: 'Arp / Seq' }, { group: 'Arpeggiator' }, { group: 'Sequencer' },
  { group: 'Steps', wide: true },
  { group: 'Layers' }, { group: 'Chord' }, { group: 'Controls' }, { group: 'Preset' },
];

const STEP_PARAMS = (lane) => PARAMS.filter((p) => p.lane === lane).sort((a, b) => a.step - b.step);
const stepsPattern = ({ data }) => ({
  length: 32, end: clampInt(trunc(getF(data, indexOf('sqln')) + 1e-6), 0, 31) + 1,
  lanes: [
    { label: 'Pitch', kind: 'bar', steps: STEP_PARAMS('Pitch'), min: 0, max: 96, zero: 48, offset: -48, hint: 'Semitones from the note played, -48 to +48' },
    { label: 'Velo', kind: 'bar', steps: STEP_PARAMS('Velo'), min: 0, max: 100, zero: 0, hint: 'Velocity in percent' },
    { label: 'Param 1', kind: 'bar', steps: STEP_PARAMS('Param 1'), min: 0, max: 100, zero: 0, height: 40 },
    { label: 'Param 2', kind: 'bar', steps: STEP_PARAMS('Param 2'), min: 0, max: 100, zero: 0, height: 40 },
  ],
});

const GROUP_INFO = {
  'Wave Env': { note: 'Moves the wave position of both oscillators (Env Amnt on each). Stages 0-100 as the envelope page shows them.' },
  'Filter Env': { note: 'Stages 0-100 as the envelope page shows them.' },
  'Amp Env': { note: 'Stages 0-100 as the envelope page shows them.' },
  Filter: { note: 'Low-pass, high-pass, Drive or Bypass. With Drive, Cutoff is the drive Amount and the Resonance dial picks the Drive Type.' },
  'Mod Matrix': { note: 'Eight slots: source, target, amount.' },
  Layer: { note: 'The layer page: FX routing, voice mode, voices; Active counts in Multi mode.' },
  Effects: { note: 'Two effects in series. Only the effects in use are shown, as on the unit; the others keep their settings.' },
  Steps: { wide: true, note: 'The sequencer\'s 32 steps: pitch (from the note played), velocity, and two values the 1.03b3 step page does not show. Steps past Length are dimmed.', pattern: stepsPattern },
  Layers: { note: 'Single mode (the Multi button off) plays the layer chosen with Solo A-D.' },
  Preset: { note: 'Kept with the sound: the category the Save page sets, and the format the unit wrote.' },
};

// ------------------------------------------------------------------ the unit
/** The firmware version (41h), kept on g; null when nothing answers (firmware before 1.03). */
export async function readVersion(g) {
  try {
    const r = await g.client.request(Uint8Array.from(versionRequest(g.ctx)), { match: (_m, raw) => msgOf(raw) === MSG.version, timeout: 1500 });
    g.proteinVersion = decodeVersion(r.raw ?? r) || '?';
  } catch { g.proteinVersion = g.proteinVersion || null; }
  g.renderStatus?.();
  return g.proteinVersion;
}
const NO_REPLY = 'The Protein did not answer. Check the MIDI ports on the Connect page; firmware before 1.03 answers no request (update it on the unit; sounds sent from the editor still play).';
async function ensureVersion(api) {
  const g = api.g;
  if (g.proteinVersion) return;
  if (!(await readVersion(g))) throw new Error(NO_REPLY);
}

/** One sound read with a request (11h, 12h): its data, or null when the slot is empty. */
async function readSound(api, bytes, what) {
  // a response with another ref (an acknowledgement of a sound just sent) is not this request's answer
  const own = answers(bytes);
  const res = await api.g.client.request(Uint8Array.from(bytes), {
    collect: (_m, raw) => msgOf(raw) === MSG.sound || own(raw),
    complete: (list) => list.some((m) => own(m.raw ?? m)) || soundDone(list),
    timeout: 4000, quiet: 2000,
  });
  const raws = (res.messages || []).map((m) => m.raw ?? m);
  const resp = raws.filter(own).map(decodeResponse).find(Boolean);
  if (resp) {
    if (resp.code === 1) return null;
    throw new Error(`The Protein answered ${resp.text} for ${what}.`);
  }
  const s = decodeSound(raws.filter((r) => msgOf(r) === MSG.sound));
  if (!s?.complete) throw new Error(`The Protein sent ${what} only in part.`);
  return s.data;
}

export async function fetchEdit(api) {
  await ensureVersion(api);
  return readSound(api, editRequest(api.ctx), 'the edit buffer');
}

export async function fetchPreset(api, slot) {
  await ensureVersion(api);
  const d = await readSound(api, presetRequest(slot, api.ctx), `preset ${slotLabel(slot)}`);
  if (!d) throw new Error(`Preset ${slotLabel(slot)} is empty.`);
  return d;
}

/** Every name (20h for all 360: twelve 21h messages). */
export async function readNames(api, onName) {
  await ensureVersion(api);
  const req = namesRequest(0, SLOTS, api.ctx);
  const res = await api.g.client.request(Uint8Array.from(req), {
    collect: (_m, raw) => msgOf(raw) === MSG.names || answers(req)(raw),
    complete: (list) => { const n = list.map((m) => decodeNames(m.raw ?? m)).filter(Boolean); return n.length > 0 && n[n.length - 1].seq === n[n.length - 1].total; },
    timeout: 4000, quiet: 2000,
  });
  for (const m of res.messages || []) for (const e of decodeNames(m.raw ?? m)?.entries || []) if (e.slot < SLOTS) onName(e.slot, e.empty ? '[empty]' : e.name, e);
}

export const slotLabel = (i) => String(i + 1).padStart(3, '0');
const recall = (_bank, i, ctx) => {
  const ch = (ctx?.channel ?? 0) & 15;
  return [[0xb0 | ch, 0x20, i >> 7], [0xc0 | ch, i & 0x7f]];
};

const PRESET_SLOTS = {
  label: 'Presets',
  banks: [[0, 'Presets 001-360']],
  count: SLOTS,
  slotLabel: (_bank, i) => slotLabel(i),
  needs: 'reply',
  namesOnOpen: true,
  scanBank: (api, _bank, onName) => readNames(api, (i, name) => onName(i, name)),
  fetch: async (api, _bank, i) => {
    const d = await fetchPreset(api, i);
    api.send(liveSend(d, api.ctx), 'sound:live'); // heard at once: the edit buffer, nothing saved
    return d;
  },
  recall,
  recallNeeds: 'pc',
  store: (_bank, i, ctx, data) => encodeSound(data, { slot: i, ctx }),
  storeNeeds: 'sysex',
  writable: () => true,
  name: (d) => nameOf(d),
  note: () => 'Play selects the preset (Bank Select LSB and Program Change on the editor\'s channel). Edit reads it into the editor and the edit buffer. Store writes the editor\'s sound into the slot; Delete preset (above) empties one. Right after several sounds were sent, the Protein can take a few seconds over a Play or miss it: press Play again.',
};

async function deletePreset(api) {
  const f = await api.form('Delete preset', [{ key: 'n', label: 'Preset (001-360)', type: 'number', value: '360', min: 1, max: SLOTS }], 'Next');
  if (!f) return;
  const i = Math.round(Number(f.n)) - 1;
  if (!(i >= 0 && i < SLOTS)) return;
  const name = api.g.slotNames?.sound?.get?.(`0:${i}`);
  if (!(await api.confirm('Delete preset', `Delete preset ${slotLabel(i)}${name ? ` (${name})` : ''} on the Protein? This cannot be undone.`, 'Delete', true))) return;
  const req = deleteRequest(i, api.ctx);
  const r = await api.g.client.request(Uint8Array.from(req), { match: (_m, raw) => answers(req)(raw), timeout: 2000 });
  const resp = decodeResponse(r.raw ?? r);
  api.g.setSlotName?.('sound', 0, i, '[empty]');
  api.toast(resp?.code === 1 ? `Preset ${slotLabel(i)} was already empty.` : `Preset ${slotLabel(i)} deleted.`, 'good', 2000);
}

async function showScreen(api) {
  const r = await api.g.client.request(Uint8Array.from(screenRequest(api.ctx)), {
    collect: (_m, raw) => msgOf(raw) === MSG.screen, complete: (list) => list.length >= 2, timeout: 2000, quiet: 1000,
  });
  const px = decodeScreen((r.messages || []).map((m) => m.raw ?? m));
  if (!px) throw new Error('The Protein sent no screen.');
  const S = 3;
  const canvas = h('canvas', { width: 128 * S, height: 64 * S, style: 'image-rendering: pixelated; background: #000' });
  const c = canvas.getContext?.('2d');
  if (c) {
    c.fillStyle = '#000'; c.fillRect(0, 0, 128 * S, 64 * S); c.fillStyle = '#e8f4ff';
    for (let x = 0; x < 128; x++) for (let y = 0; y < 64; y++) if (px(x, y)) c.fillRect(x * S, y * S, S, S);
  }
  await dialog('Protein screen', h('div', canvas), [{ label: 'Close', value: true, primary: true }]);
}

// ------------------------------------------------------------------ the sound object's messages
// a change sends the whole sound to the edit buffer; every change shares one group, so a knob turned fast sends the
// latest sound only (sendOut keys it `sound:live`)
const liveSend = (data, ctx) => encodeSound(data, { ctx });

/** The unit's panel Send (six 10h messages): the sound once its last message is in. */
const incoming = { msgs: [] };
function receive(raw) {
  const p = soundPart(raw);
  if (!p || p.msg !== MSG.sound) return null;
  if (p.seq === 1) incoming.msgs = [];
  incoming.msgs.push(Uint8Array.from(raw));
  if (p.seq !== p.total) return null;
  const s = decodeSound(incoming.msgs);
  incoming.msgs = [];
  return s?.complete ? s.data : null;
}

/** Which layers play: Solo X plays X; Multi plays the active ones. */
const layerOn = (i, d) => {
  const mode = stepped(d, 'lymd', 5);
  return mode === 4 ? stepped(d, `act${i + 1}`, 2) === 1 : mode === i;
};

const MULTI = {
  page: 'MIDI channels', label: 'Layers', count: LAYERS, section: (i) => `layer${i}`, partLabel: (i) => `Layer ${LAYER_LETTERS[i]}`,
  columns: [
    { label: 'Active', params: ['Active'], role: 'on' },
    { label: 'Voices', params: ['Voices'] }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'FX', params: ['Dest'] },
  ],
  on: (i, d) => layerOn(i, d),
  mode: { param: 'Mode', value: 4, note: 'The layers play together only in Multi mode.', button: 'Set Mode to Multi' },
  note: (ctx) => {
    const d = ctx?.data?.sound;
    const ch = (ctx?.channel ?? 0) + 1;
    const split = d ? stepped(d, 'lyal', 4) === 3 : false;
    return split ? `Midi Split: layer A plays on the Receive Chan (here ${ch}), B on ${ch + 1}, C on ${ch + 2}, D on ${ch + 3} (Omni Off; the Receive Chan is in the unit's Settings).`
      : `Alloc decides how the layers share the notes. With Alloc Midi Split (Sound page) each layer has its own channel: A on the Receive Chan, B on the next one, and so on.`;
  },
};

// ------------------------------------------------------------------ library and monitor
const soundLabel = (s) => (s.slot != null ? `Preset ${slotLabel(s.slot)}` : 'Edit buffer');
function libraryItems(msgs) {
  const out = [];
  const sounds = splitSounds(msgs);
  const used = new Set(sounds.flatMap((s) => s.msgs));
  for (const s of sounds) {
    const name = nameOf(s.data);
    out.push(s.complete && s.checksums
      ? { key: String(out.length), label: soundLabel(s), name, object: 'sound', data: s.data, msgs: s.msgs }
      : { key: String(out.length), label: `${soundLabel(s)} (incomplete)`, name, msgs: s.msgs });
  }
  const names = msgs.filter((m) => msgOf(m) === MSG.names);
  if (names.length) out.push({ key: String(out.length), label: 'Preset names', name: '', kind: 'data', msgs: names });
  for (const m of msgs) {
    if (used.has(m) || names.includes(m)) continue;
    out.push({ key: String(out.length), label: describe(m) || `Message ${out.length + 1}`, name: '', msgs: [m] });
  }
  return out;
}

function describe(raw) {
  if (!isProtein(raw)) return null;
  const m = raw[4];
  const bad = checksumOk(raw) ? '' : ' (bad checksum)';
  const p = soundPart(raw);
  if (p) return `Protein ${p.slot != null ? `store preset ${slotLabel(p.slot)}` : 'sound'} ${p.seq}/${p.total}${p.header ? ` "${String.fromCharCode(...p.header.slice(2).filter((c) => c)).trim()}"` : ''}${bad}`;
  const slot = raw.length > 7 ? (raw[6] << 7) | raw[7] : 0;
  if (m === MSG.editRequest) return 'Protein request: edit buffer';
  if (m === MSG.presetRequest) return `Protein request: preset ${slotLabel(slot)}`;
  if (m === MSG.del) return `Protein delete preset ${slotLabel(slot)}`;
  if (m === MSG.namesRequest) return `Protein request: names from ${slotLabel(slot)} (${(raw[8] << 7) | raw[9]})`;
  if (m === MSG.screenRequest) return 'Protein request: screen';
  if (m === MSG.versionRequest) return 'Protein request: firmware version';
  if (m === MSG.response) { const r = decodeResponse(raw); return `Protein response: ${r?.text ?? '?'}${bad}`; }
  if (m === MSG.names) { const n = decodeNames(raw); return `Protein names ${slotLabel(n.first)}-${slotLabel(n.first + n.entries.length - 1)} (${n.seq}/${n.total})${bad}`; }
  if (m === MSG.screen) return `Protein screen ${raw[7]}/${raw[6]}${bad}`;
  if (m === MSG.version) return `Protein firmware ${decodeVersion(raw)}${bad}`;
  return `Protein message ${m.toString(16).padStart(2, '0')}h${bad}`;
}

const REQUEST_MSGS = new Set([MSG.editRequest, MSG.presetRequest, MSG.del, MSG.namesRequest, MSG.screenRequest, MSG.versionRequest]);

// ------------------------------------------------------------------ connection
// USB-C and TRS both carry everything (notes, CC, program change, clock, SysEx both ways): a reply goes back to the
// port its request came in on. Only the panel's Send / Send Range follow the SysEx Out setting (USB by default).
const LINK_CAN = ['sysex', 'reply', 'cc', 'pc', 'notes', 'clock'];
const isUsb = (name) => /protein/i.test(name || '');
function link({ output = '', input = '' } = {}) {
  // The output decides the pace (gapAfter). A request is answered only on the connection it came in on (checked
  // 2026-12-21 both ways), so with the output on one and the input on the other nothing can be read.
  const mixed = !!output && !!input && isUsb(output) !== isUsb(input);
  const can = mixed ? LINK_CAN.filter((c) => c !== 'reply') : LINK_CAN;
  const usb = output ? isUsb(output) : isUsb(input);
  const mixNote = mixed ? ' The input is on the other connection, and the Protein answers on the one a request came in on: choose USB or TRS for both to read.' : '';
  if (usb) {
    return { key: 'usb', label: 'USB (Protein)', short: 'USB', can, note: `USB: every message both ways. The panel's Send goes here with SysEx Out set to USB (the default).${mixNote}` };
  }
  return { key: 'trs', label: `MIDI ("${output || input}")`, short: 'TRS', can, note: `TRS MIDI: every message both ways; replies come back on TRS. A sound takes about 2 s here (USB: 0.3 s). The panel's Send comes here only with SysEx Out set to DIN (Settings).${mixNote}` };
}

// Over TRS the Protein loses a sound whose messages follow each other with no pause: checked 2026-12-21, six 10h
// messages back to back at 31 250 baud got one acknowledgement (code 4) and changed nothing; with 20 ms or more after
// each message's own time on the wire all six were taken. USB takes them back to back. The client starts the next
// message this long after the start of the last one: its time on the wire (10 bits a byte) plus a pause.
export const TRS_PAUSE_MS = 40;
export function gapAfter(bytes, ctx) {
  if (ctx?.link?.key !== 'trs' || !bytes?.length || bytes[0] !== 0xf0) return 0;
  return Math.ceil((bytes.length * 10 * 1000) / 31250) + TRS_PAUSE_MS;
}

// ------------------------------------------------------------------ demo mode: a Protein in memory
function simulate() {
  const demo = (i) => {
    const d = initSound();
    setF(d, indexOf('w1t1'), (i * 7) % 64);
    setF(d, indexOf('w2t1'), (i * 11 + 3) % 64);
    setF(d, indexOf('fcu1'), Math.fround(((i * 37) % 100) / 100));
    setF(d, indexOf('fxt1'), 1 + (i % 4));
    setF(d, indexOf('fxt2'), 9);
    d[1] = 1 + (i % 18);
    return setName(d, `Demo ${slotLabel(i)}`);
  };
  const st = { slots: Array.from({ length: SLOTS }, (_, i) => (i < 300 ? demo(i) : null)), edit: demo(0), version: '1.03 b3', bank: 0, ref: 0 };
  let inbound = [];
  const ref = () => (st.ref = (st.ref % 127) + 1);
  // As on the unit: data replies carry the unit's own counter (only 0x0F responses echo the ref), requests are
  // answered even with a wrong checksum, and anything else (the Universal Identity Request too) gets no reply.
  const reply = (raw, msg, payload) => frame([0x3e, 0x2f, 0, msg, ref(), ...payload]);
  const response = (r, code) => frame([0x3e, 0x2f, 0, MSG.response, r, code >> 7, code & 0x7f, ...pack32(0)]);
  return {
    state: st,
    handle(b) {
      if ((b[0] & 0xf0) === 0xb0 && b[1] === 0x20) { st.bank = b[2]; return null; }
      if ((b[0] & 0xf0) === 0xc0) { const s = st.bank * 128 + b[1]; if (s < SLOTS && st.slots[s]) st.edit = Uint8Array.from(st.slots[s]); return null; }
      if (b[0] !== 0xf0) return null;
      if (!isProtein(b) || (b[3] !== 0x7f && b[3] !== 0x00)) return [];
      const m = b[4];
      if ((m === MSG.sound || m === MSG.store) && !checksumOk(b)) return [response(b[5], 3)];
      if (m === MSG.versionRequest) return [reply(b, MSG.version, [...[...st.version].map((c) => c.charCodeAt(0)), ...new Array(12 - st.version.length).fill(0)])];
      if (m === MSG.editRequest) return encodeSound(st.edit, { ref: ref() });
      if (m === MSG.presetRequest || m === MSG.del) {
        const s = (b[6] << 7) | b[7];
        if (s >= SLOTS) return [response(b[5], 2)];
        if (!st.slots[s]) return [response(b[5], 1)];
        if (m === MSG.del) { st.slots[s] = null; return [response(b[5], 0)]; }
        return encodeSound(st.slots[s], { ref: ref() });
      }
      if (m === MSG.namesRequest) {
        const first = (b[6] << 7) | b[7];
        const count = Math.min((b[8] << 7) | b[9], SLOTS - first);
        const total = Math.ceil(count / 31);
        return Array.from({ length: total }, (_, k) => {
          const from = first + k * 31;
          const entries = [];
          for (let s = from; s < Math.min(first + count, from + 31); s++) {
            const d = st.slots[s];
            const e = new Array(32).fill(0);
            if (d) { for (let c = 0; c < 24; c++) e[c] = d[2 + c]; e[24] = d[1]; }
            entries.push(...e);
          }
          return reply(b, MSG.names, [total, k + 1, from >> 7, from & 0x7f, ...entries]);
        });
      }
      if (m === MSG.screenRequest) return [1, 2].map((seq) => reply(b, MSG.screen, [2, seq, ...new Array(640).fill(0)]));
      if (m === MSG.sound || m === MSG.store) {
        const p = soundPart(b);
        if (p.seq === 1) inbound = [];
        inbound.push(b);
        if (p.seq === p.total) {
          const s = decodeSound(inbound);
          if (s?.complete) { if (m === MSG.store) st.slots[p.slot] = s.data; else st.edit = s.data; }
          inbound = [];
        }
        return [response(p.ref, 0)];
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ complete dump: every preset, then the edit buffer
const presetStep = (i) => {
  let req = [];
  return {
    label: `Preset ${slotLabel(i)}`, slot: i, entry: 'Presets', silentOk: true, needs: 'reply',
    bytes: (ctx) => (req = presetRequest(i, ctx)), accept: (raw) => msgOf(raw) === MSG.sound, end: (raw) => answers(req)(raw),
    expect: (got) => soundDone(got), timeout: 3000, quiet: 1500, seconds: 0.12,
  };
};
const FULL_DUMP = [
  ...Array.from({ length: SLOTS }, (_, i) => presetStep(i)),
  { request: 'Edit buffer', expect: (got) => soundDone(got), accept: (raw) => msgOf(raw) === MSG.sound, timeout: 3000, seconds: 0.2 },
];
/** The presets come as edit-buffer messages: kept as stores into their slots, so sending the dump back restores them. */
function afterFullDump({ results }) {
  for (const r of results) {
    if (r.step?.slot == null || !r.count) continue;
    const s = decodeSound(r.messages);
    if (!s?.complete) continue;
    r.messages = encodeSound(s.data, { slot: r.step.slot, ref: s.ref }).map((m) => Uint8Array.from(m));
    r.count = r.messages.length;
    r.bytes = r.messages.reduce((n, m) => n + m.length, 0);
  }
}

const TR = proteinTranslator({ PARAMS, BY_KEY, initSound, getF, setF, indexOf, nameOf, setName });

export const SOUND = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: SIZE, needs: 'reply',
  init: initSound, params: PARAMS, sections: SECTIONS, layout: LAYOUT, groupInfo: GROUP_INFO, cols: 4,
  name: nameOf,
  nameField: {
    length: NAME_LEN, get: nameOf, set: setName, chars: NAME_CHARS,
    send: (d, ctx) => liveSend(d, ctx),
    help: 'Up to 23 characters: letters, digits, space and - _ ! ( ) [ ] = . # + * ? % (the Save page\'s characters).',
  },
  fetch: fetchEdit,
  sendParam: (_p, _v, data, ctx) => liveSend(data, ctx),
  sendAll: { label: 'Send to the Protein', title: 'Send the sound into the Protein\'s edit buffer (nothing is saved)', needs: 'sysex', build: (data, ctx) => liveSend(data, ctx) },
  receive: (raw) => receive(raw),
  toSyx: (data, ctx) => encodeSound(data, { ctx, ref: 1 }),
  fromSyx: (msgs) => { const s = splitSounds(msgs).find((x) => x.complete); return s ? s.data : null; },
  slots: PRESET_SLOTS,
  multi: MULTI,
  note: 'Each change sends the whole sound to the edit buffer (the Protein has no message for one value). Save on the unit or Store here to keep it.',
  actions: [
    { label: 'Delete preset...', title: 'Empty one preset slot on the Protein', needs: 'reply', run: (api) => deletePreset(api).catch((err) => api.g.error?.(err, 'Delete preset')) },
    { label: 'Screen', title: 'Show what the Protein\'s display shows now', needs: 'reply', run: (api) => showScreen(api).catch((err) => api.g.error?.(err, 'Screen')) },
  ],
  generator: { send: 'all' },
  toCommon: (d) => TR.toCommon(d),
  fromCommon: (c, base) => TR.fromCommon(c, base),
};

export default {
  simulate,
  unitSetup: [
    { name: 'SysEx Out', value: 'DIN', where: 'Settings button, then turn Select to SysEx Out', need: 'Send on the Protein\'s own panel, over its MIDI socket.', when: 'on the MIDI socket', more: 'USB, as it comes, sends over USB only.' },
  ],
  coverage: 'Edits every value of a Protein sound (the four layers, the effects, arpeggiator and sequencer with its 32 steps, chords, name and category), reads and sends the edit buffer, reads, stores and deletes the 360 presets with their names, keeps them in the Branch Library, and shows the unit\'s screen. Settings are set on the unit (no MIDI message carries them).',
  sysex: { manufacturer: [0x3e], deviceIdDefault: 0x7f },
  minGap: 2,
  gapAfter,
  link,
  linkNeeds: { reply: 'a connection with both MIDI in and out', sysex: 'SysEx', pc: 'program change' },
  connectTasks: [{ label: 'Reading the firmware version', needs: 'reply', run: async (api) => { if (!(await readVersion(api.g))) throw new Error('no reply'); } }],
  status: (g) => (g.proteinVersion === undefined ? [] : [
    { label: 'Firmware', value: g.proteinVersion || 'no reply', warn: !g.proteinVersion, title: g.proteinVersion ? 'The firmware version the Protein reports' : NO_REPLY },
    { icon: '↻', title: 'Read the firmware version again', run: (g2) => { readVersion(g2); } },
  ]),
  recognise: (raw) => isProtein(raw) && checksumOk(raw) && !REQUEST_MSGS.has(raw[4]),
  isOwn: (raw) => isProtein(raw),
  isRequest: (raw) => isProtein(raw) && REQUEST_MSGS.has(raw[4]),
  deviceIds: ['waldorf-protein'],
  describe,
  libraryItems,
  objects: [SOUND],
  requests: [
    { label: 'Edit buffer', bytes: (ctx) => editRequest(ctx), needs: 'reply' },
    { label: 'Preset names', bytes: (ctx) => namesRequest(0, SLOTS, ctx), needs: 'reply' },
    { label: 'Firmware version', bytes: (ctx) => versionRequest(ctx), needs: 'reply' },
  ],
  fullDump: FULL_DUMP,
  afterFullDump,
  speedTest: { target: { object: 'sound', label: 'Sound edit buffer', whole: true, params: (p) => p.key === 'category' || p.key === 'mdwl' } },
};

export const _test = { link, simulate, receive, layerOn, MULTI, SECTIONS, LAYOUT, GROUP_INFO, SCALES, scaleOf, stepsPattern, afterFullDump, presetStep, libraryItems, describe };
