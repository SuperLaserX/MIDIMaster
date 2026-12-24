// Alpha Juno 1 / 2, HS-80 and MKS-50: settings, SysEx messages, memory records and the translator. From the units' own
// operating systems, run in an emulator (tools/roland/juno/board.mjs); docs/devices/roland-alphajuno.md.
//
// A tone here is the 46 bytes of its message: 36 settings in the order of their numbers, 10 characters. In the memory it is
// 31 bytes: three bytes of half-byte pairs, then 28 bytes of 7 (the last four 6) bits whose top bits hold the small settings.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy as tidyReport, adsr, hashBytes, clamp } from './translate-helpers.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const TONE = 46, PATCH = 23, CHORD = 6, NAME = 10;
export const LEVEL = { tone: 0x20, patch: 0x30, chord: 0x40 };
/** The characters of a name in the order of their codes. */
export const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 -';
export const SPACE = CHARS.indexOf(' ');
export const getName = (d, at) => [...d.slice(at, at + NAME)].map((c) => CHARS[c & 63]).join('').trimEnd();
export const setName = (d, at, text) => { const out = Uint8Array.from(d); for (let i = 0; i < NAME; i++) { const c = CHARS.indexOf(text[i] ?? ' '); out[at + i] = c < 0 ? SPACE : c; } return out; };

// ------------------------------------------------------------------ the settings of a tone
export const G = { dco: 'DCO', bend: 'DCO pitch', noise: 'Noise and HPF', vcf: 'VCF', vca: 'VCA', env: 'Envelope', lfo: 'LFO', chorus: 'Chorus' };
const ENVELOPE = [[0, 'Normal'], [1, 'Inverted'], [2, 'Normal, with velocity'], [3, 'Inverted, with velocity']];
const wave = (n) => upTo(n).map((v) => [v, String(v)]);
const PRINTED = 'The unit shows this number only; the shape it stands for is drawn on the panel of the unit and of the PG-300.';
/** [number, key, label (as the unit writes it), group, more]; fader: a slider 0-127; s16: 0-15, sent as 8 times that. */
const ROWS = [
  [0, 'dcoEnvMode', 'DCO ENV mode', G.bend, { options: ENVELOPE, help: 'How the envelope moves the pitch. On the display: a rising or falling envelope, D for velocity.' }],
  [1, 'vcfEnvMode', 'VCF ENV mode', G.vcf, { options: [...ENVELOPE.slice(0, 3), [3, 'Velocity only (dyn)']] }],
  [2, 'vcaEnvMode', 'VCA ENV mode', G.vca, { options: [[0, 'Envelope'], [1, 'Gate (GT)'], [2, 'Envelope, with velocity'], [3, 'Gate, with velocity (DGT)']] }],
  [3, 'pulse', 'PULSE', G.dco, { options: wave(4), help: PRINTED }],
  [4, 'saw', 'SAWTOOTH', G.dco, { options: wave(6), help: PRINTED }],
  [5, 'sub', 'SUB', G.dco, { options: wave(6), help: PRINTED }],
  [6, 'range', 'DCO RNG', G.dco, { options: [[0, "4'"], [1, "8'"], [2, "16'"], [3, "32'"]] }],
  [7, 'subLevel', 'SUB LEVL', G.dco, { max: 3 }],
  [8, 'noise', 'NOIS LVL', G.noise, { max: 3 }],
  [9, 'hpf', 'HPF FREQ', G.noise, { max: 3 }],
  [10, 'chorus', 'CHORUS', G.chorus, { options: [[0, 'OFF'], [1, 'ON']] }],
  [11, 'dcoLfo', 'DCO LFO', G.bend], [12, 'dcoEnv', 'DCO ENV', G.bend], [13, 'dcoAftr', 'DCO AFTR', G.bend, { s16: true }],
  [14, 'pw', 'PW / PWM', G.dco, { help: 'The width, or the depth of the modulation while PWM RATE is above 0.' }], [15, 'pwmRate', 'PWM RATE', G.dco],
  [16, 'cutoff', 'VCF FREQ', G.vcf], [17, 'reso', 'VCF RESO', G.vcf], [18, 'vcfLfo', 'VCF LFO', G.vcf], [19, 'vcfEnv', 'VCF ENV', G.vcf],
  [20, 'vcfKybd', 'VCF KYBD', G.vcf, { s16: true }], [21, 'vcfAftr', 'VCF AFTR', G.vcf, { s16: true }],
  [22, 'level', 'VCA LEVL', G.vca], [23, 'vcaAftr', 'VCA AFTR', G.vca, { s16: true }],
  [24, 'lfoRate', 'LFO RATE', G.lfo], [25, 'lfoDelay', 'LFO DELY', G.lfo],
  [26, 't1', 'ENV T1', G.env], [27, 'l1', 'ENV L1', G.env], [28, 't2', 'ENV T2', G.env], [29, 'l2', 'ENV L2', G.env],
  [30, 't3', 'ENV T3', G.env], [31, 'l3', 'ENV L3', G.env], [32, 't4', 'ENV T4', G.env], [33, 'envKybd', 'ENV KYBD', G.env, { s16: true }],
  [34, 'chorusRate', 'CRS RATE', G.chorus],
  [35, 'bend', 'DCO BEND', G.bend, { max: 12, help: 'How far the bender moves the pitch, in semitones.' }],
];
export const PARAMS = ROWS.map(([number, key, label, group, m = {}]) => {
  const { s16, options, max, ...more } = m;
  return { number, key, label, group, offset: number, size: 1, ...(options ? { options } : { control: 'fader', min: 0, max: s16 ? 15 : max ?? 127, ...(s16 ? { shift: 3, bits: 4 } : {}) }), ...more };
});
const MAX = PARAMS.map((p) => (p.options ? p.options.length - 1 : p.shift ? 127 : p.max));
/** The 46 bytes with nothing the unit could not hold. */
export const tidyTone = (d) => Uint8Array.from(upTo(TONE), (i) => {
  const v = (d[i] ?? 0) & 127;
  return i >= 36 ? v & 63 : PARAMS[i].shift ? v & 0x78 : MAX[i] === 127 ? v : MAX[i] === 12 ? Math.min(12, v & 15) : Math.min(MAX[i], v & [3, 3, 3, 3, 7, 7, 3, 3, 3, 3, 1][i]);
});
export const makeTone = (o = {}, name = 'INIT TONE') => {
  const base = { pulse: 0, saw: 1, sub: 0, range: 1, pw: 0, cutoff: 90, vcfKybd: 8, level: 100, l1: 127, l2: 100, l3: 100, t4: 20, lfoRate: 60, bend: 2, chorusRate: 40, ...o };
  const d = new Uint8Array(TONE);
  for (const p of PARAMS) d[p.offset] = (base[p.key] ?? 0) << (p.shift ?? 0);
  return setName(d, 36, name);
};
export const initTone = () => makeTone();

// ------------------------------------------------------------------ the memory record of a tone (31 bytes)
const PAIRS = [[13, 20], [21, 23], [33, 35]]; // upper and lower half byte
const PLAIN = [11, 12, 14, 15, 16, 17, 19, 18, 22, 24, 25, 26, 27, 28, 29, 30, 31, 32];
/** The four bytes of small settings: [number, lowest bit]. */
const SMALL = [[[0, 4], [1, 2], [2, 0], [10, 6]], [[3, 0], [4, 2], [5, 5]], [[6, 4], [7, 2], [8, 0], [9, 6]], [[34, 0]]];
const width = (n) => ({ 4: 7, 5: 7, 10: 1, 34: 127 }[n] ?? 3);
export function packTone(d) {
  const out = new Uint8Array(31), small = SMALL.map((list) => list.reduce((s, [n, b]) => s | (d[n] & width(n)) << b, 0));
  PAIRS.forEach(([hi, lo], i) => { const at = (n) => (n === 35 ? d[n] & 15 : d[n] >> 3 & 15); out[i] = at(hi) << 4 | at(lo); });
  const seven = [...PLAIN.map((n) => d[n]), ...upTo(NAME).map((i) => d[36 + i])];
  for (let i = 0; i < 24; i++) out[3 + i] = seven[i] & 127 | (small[i >> 3] >> (7 - (i & 7)) & 1) << 7;
  for (let i = 0; i < 4; i++) out[27 + i] = seven[24 + i] & 63 | (small[3] >> 2 * i & 3) << 6;
  return out;
}
export function unpackTone(r) {
  const d = new Uint8Array(TONE), small = [0, 0, 0, 0];
  PAIRS.forEach(([hi, lo], i) => { d[hi] = (r[i] >> 4) << 3; d[lo] = lo === 35 ? r[i] & 15 : (r[i] & 15) << 3; });
  for (let i = 0; i < 24; i++) small[i >> 3] = small[i >> 3] << 1 | r[3 + i] >> 7;
  for (let i = 0; i < 4; i++) small[3] |= r[27 + i] >> 6 << 2 * i;
  PLAIN.forEach((n, i) => { d[n] = r[3 + i] & 127; });
  for (let i = 0; i < NAME; i++) d[36 + i] = r[21 + i] & 63;
  SMALL.forEach((list, k) => list.forEach(([n, b]) => { d[n] = small[k] >> b & width(n); }));
  return tidyTone(d);
}

// ------------------------------------------------------------------ the MKS-50's patches (13 settings, 10 characters) and chords
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 1}`; // the display's octaves: 60 is C 4
const signed = (v) => (v > 63 ? v - 128 : v);
const plus = (v) => (v > 0 ? `+${v}` : String(v));
export const PG = { tone: 'Tone', range: 'Key range and pitch', play: 'Playing', midi: 'MIDI messages taken' };
export const number = (i) => `${(i >> 3 & 7) + 1}${(i & 7) + 1}`;
export const mksTone = (i) => `${i < 64 ? 'a' : 'b'}${number(i)}`;
export const mksPatch = (i) => `${i < 64 ? 'A' : 'B'}${number(i)}`;
const FUNCTIONS = [['AFTER', 6], ['BENDER', 5], ['EXCL', 4], ['HOLD', 3], ['MOD', 2], ['VOLUME', 1], ['PORTA', 0]];
export const patchParams = (toneNames) => [
  { key: 'tone', label: 'Tone', group: PG.tone, offset: 0, size: 1, options: upTo(128).map((v) => [v, mksTone(v)]), dynamic: (_d, ctx) => ({ options: upTo(128).map((v) => [v, `${mksTone(v)} ${toneNames(ctx, v)}`.trimEnd()]) }) },
  { key: 'volume', label: 'Volume', group: PG.tone, offset: 7, size: 1, min: 0, max: 127, control: 'fader' },
  { key: 'low', label: 'Key Range Lo', group: PG.range, offset: 1, size: 1, options: upTo(97).map((i) => [12 + i, noteName(12 + i)]) },
  { key: 'high', label: 'Key Range Hi', group: PG.range, offset: 2, size: 1, options: upTo(97).map((i) => [13 + i, noteName(12 + i)]) }, // stored one above the last key
  { key: 'shift', label: 'Key Shift', group: PG.range, offset: 6, size: 1, options: upTo(25).map((i) => [(i - 12) & 127, plus(i - 12)]) },
  { key: 'detune', label: 'Detune', group: PG.range, offset: 8, size: 1, options: upTo(127).map((i) => [(i - 63) & 127, plus(i - 63)]), control: 'knob' },
  { key: 'assign', label: 'Assign Mode', group: PG.play, offset: 12, size: 1, options: [[0, 'poly'], [0x40, 'c.m. (chord memory)'], [0x60, 'mono']] },
  { key: 'chord', label: 'Chord Mem', group: PG.play, offset: 11, size: 1, options: upTo(16).map((v) => [v, String(v + 1).padStart(2, '0')]) },
  { key: 'monoBend', label: 'Mono Bend', group: PG.play, offset: 10, size: 1, min: 0, max: 12, control: 'fader', help: 'The bender range in mono mode, in semitones.' },
  { key: 'porta', label: 'Portamento', group: PG.play, offset: 4, size: 1, options: [[0, 'OFF'], [127, 'ON']] },
  { key: 'portaTime', label: 'Porta. Time', group: PG.play, offset: 3, size: 1, min: 0, max: 127, control: 'fader' },
  { key: 'mod', label: 'MOD. Sense', group: PG.play, offset: 5, size: 1, min: 0, max: 127, control: 'fader', help: 'How much the modulation wheel does.' },
  ...FUNCTIONS.map(([f, bit]) => ({
    key: `midi${f}`, label: `MIDI ${f}`, group: PG.midi, offset: 9, shift: bit, bits: 1, options: [[0, 'ON'], [1, 'OFF']],
    ...(f === 'EXCL' ? { help: 'OFF: the MKS-50 stops taking edits from here while this patch plays. Switch it on again on its panel.' } : {}),
  })),
];
export const initPatch = () => setName(Uint8Array.from([0, 12, 109, 20, 0, 32, 0, 127, 0, 0, 12, 0, 0, ...Array(NAME).fill(SPACE)]), 13, 'INIT PATCH');
export function tidyPatch(d) {
  const v = Uint8Array.from(upTo(PATCH), (i) => (d[i] ?? 0) & 127);
  v[1] = clamp(v[1], 12, 108); v[2] = clamp(v[2], 13, 109); v[4] = v[4] ? 127 : 0;
  if (v[6] > 12 && v[6] < 116) v[6] = 12;
  if (v[8] === 64) v[8] = 63;
  v[10] = Math.min(12, v[10]); v[11] &= 15; v[12] &= 0x60; if (v[12] === 0x20) v[12] = 0;
  for (let i = 13; i < PATCH; i++) v[i] &= 63;
  return v;
}
/** 21 bytes in the memory: eight settings (keys four higher), bender range and chord in half bytes, the MIDI switches, bits, name. */
export function packPatch(p) {
  const d = tidyPatch(p);
  return Uint8Array.from([d[0], d[1] + 4, d[2] + 4, d[3], d[5], signed(d[6]) & 255, d[7], signed(d[8]) & 255, d[10] << 4 | d[11], d[9], (d[4] ? 0x10 : 0) | d[12], ...d.slice(13)]);
}
export const unpackPatch = (r) => tidyPatch([r[0], r[1] - 4, r[2] - 4, r[3], r[10] & 0x10 ? 127 : 0, r[4], r[5] & 127, r[6], r[7] & 127, r[9] & 127, r[8] >> 4, r[8] & 15, r[10] & 0x60, ...r.slice(11, 21)]);

export const OFF = 127;
export const CHORD_PARAMS = upTo(CHORD).map((i) => ({ key: `note${i}`, label: `Note ${i + 1}`, group: 'Chord', offset: i, size: 1, options: [[OFF, 'off'], ...upTo(49).map((k) => [36 + k, `${plus(k - 24)} (${noteName(36 + k)})`])], help: 'From the key played (C4 here), in semitones.' }));
export const initChord = () => Uint8Array.from([60, OFF, OFF, OFF, OFF, OFF]);
export const tidyChord = (d) => Uint8Array.from(upTo(CHORD), (i) => { const v = (d[i] ?? OFF) & 127; return v === OFF ? OFF : clamp(v, 36, 84); });
export const packChord = (d) => Uint8Array.from(d, (v) => (v === OFF ? 255 : (v - 60) & 127));
export const unpackChord = (r) => tidyChord(Array.from(r, (v) => (v & 128 ? OFF : (60 + signed(v & 127)))));
export const chordWord = (d) => [...d].filter((v) => v !== OFF).map((v) => plus(v - 60)).join(' ') || 'off';

// ------------------------------------------------------------------ messages
/** kind -> its size in the memory, its place in a dump message, its count in one dump. */
export const KIND = {
  tone: { level: 0x20, bytes: 31, room: 32, group: 64, size: TONE, tail: [0], pack: packTone, unpack: unpackTone, tidy: tidyTone },
  patch: { level: 0x30, bytes: 21, room: 32, group: 64, size: PATCH, tail: [...Array(10).fill(0), 0x10], pack: packPatch, unpack: unpackPatch, tidy: tidyPatch },
  chord: { level: 0x40, bytes: 6, room: 6, group: 16, size: CHORD, tail: [], pack: packChord, unpack: unpackChord, tidy: tidyChord },
};
const kindAt = (level) => Object.keys(KIND).find((k) => KIND[k].level === level);
const head = (op, ch, kind) => [0xf0, 0x41, op, ch & 15, 0x23, KIND[kind].level, 1];
/** One setting of the sound being played. */
export const iprMsg = (ch, kind, n, v) => [...head(0x36, ch, kind), n, v & 127, 0xf7];
/** The whole sound being played. */
export const aprMsg = (ch, kind, d) => [...head(0x35, ch, kind), ...KIND[kind].tidy(d), 0xf7];
/** Into the memory, from place `first` of the group on: only while the unit is in its one-way Bulk Load. */
export const bulkMsg = (ch, kind, first, items) => [...head(0x37, ch, kind), 0, first, ...items.flatMap((d) => [...KIND[kind].pack(d), ...KIND[kind].tail].flatMap((b) => [b & 15, b >> 4])), 0xf7];
/** A place past the last: the unit ends its Bulk Load. */
export const endMsg = (ch, kind) => [...head(0x37, ch, kind), 0, 0x40, 0xf7];
export const isOwn = (m) => m[0] === 0xf0 && m[1] === 0x41 && m[4] === 0x23 && m[m.length - 1] === 0xf7 && ((m[2] >= 0x35 && m[2] <= 0x37) || (m[2] >= 0x40 && m[2] <= 0x4f));
/** What a message says: {op: 'ipr', kind, changes} | {op: 'apr', kind, data} | {op: 'bulk', kind, first, items, end?}, else null. */
export function parse(m) {
  if (!isOwn(m) || m[2] > 0x37 || m[6] !== 1) return null;
  const kind = kindAt(m[5]), K = KIND[kind];
  if (!K) return null;
  const body = Array.from(m.slice(7, -1));
  if (body.some((b) => b > 127)) return null;
  if (m[2] === 0x36) return body.length && body.length % 2 === 0 ? { op: 'ipr', kind, changes: upTo(body.length / 2).map((i) => [body[2 * i], body[2 * i + 1]]) } : null;
  if (m[2] === 0x35) return body.length === K.size ? { op: 'apr', kind, data: K.tidy(body) } : null;
  const nib = body.slice(2), step = 2 * K.room;
  if (body[0] !== 0 || nib.length % step || nib.some((b) => b > 15)) return null;
  if (!nib.length) return { op: 'bulk', kind, first: body[1], items: [], end: true };
  if (body[1] + nib.length / step > K.group) return null;
  return { op: 'bulk', kind, first: body[1], items: upTo(nib.length / step).map((i) => K.unpack(upTo(K.bytes).map((b) => nib[i * step + 2 * b] | nib[i * step + 2 * b + 1] << 4))) };
}
/** A whole group as the unit sends it: four to a message, the chords in one. */
export const bulkOf = (ch, kind, items) => { const n = kind === 'chord' ? 16 : 4; return upTo(Math.ceil(items.length / n)).map((i) => bulkMsg(ch, kind, i * n, items.slice(i * n, i * n + n))); };

// ------------------------------------------------------------------ the presets in the Alpha Junos' own EPROM
export const PRESETS = 64;
/** 64 records in a 16 KB program EPROM (all versions hold them at 3800h), known by their names. */
export function findPresets(image) {
  const at = 0x3800, size = PRESETS * 31;
  if (image.length !== 0x4000) return null;
  const r = image.slice(at, at + size), names = upTo(PRESETS).map((i) => getName(unpackTone(r.subarray(31 * i, 31 * i + 31)), 36));
  const good = names.filter((n) => /^[A-Za-z0-9][A-Za-z0-9 -]*$/.test(n) && n.length > 2).length;
  return good >= 60 && new Set(names).size > 50 ? r : null;
}

// ------------------------------------------------------------------ translator
const FAMILY = 'roland-alphajuno';
const io = (d, k) => { const p = PARAMS.find((x) => x.key === k), v = d[p.offset] >> (p.shift ?? 0) & (p.shift ? 15 : 127); return v; };
export function toCommon(d) {
  const u = (k, m = 127) => io(d, k) / m, inv = (mode) => (io(d, mode) === 1 || io(d, mode) === 3 ? -1 : 1), octave = 12 * (1 - io(d, 'range'));
  const osc = [], pwm = io(d, 'pwmRate') > 0;
  if (io(d, 'saw')) osc.push({ wave: 'saw', coarse: octave, level: 1 });
  if (io(d, 'pulse')) osc.push({ wave: 'square', coarse: octave, level: 1, ...(io(d, 'pulse') === 3 ? { pulseWidth: 0.5 - 0.45 * u('pw'), pwmDepth: pwm ? u('pw') : 0 } : {}) });
  if (io(d, 'subLevel')) osc.push({ wave: 'square', coarse: octave - (io(d, 'sub') > 3 ? 24 : 12), level: u('subLevel', 3) });
  if (io(d, 'noise')) osc.push({ wave: 'noise', level: u('noise', 3) });
  // four times and three levels as attack, decay, sustain, release
  const l1 = u('l1'), l2 = u('l2'), l3 = u('l3'), env = adsr(u('t1'), Math.max(l1 === l2 ? 0 : u('t2'), l2 === l3 ? 0 : u('t3')), l3, u('t4')), gate = io(d, 'vcaEnvMode') & 1;
  return {
    model: COMMON_MODEL, kind: 'patch', name: getName(d, 36), voice: { mode: 'poly', bendUp: io(d, 'bend'), bendDown: io(d, 'bend') }, osc,
    pitch: { lfo1: u('dcoLfo'), envDepth: inv('dcoEnvMode') * u('dcoEnv'), env: { attack: env.attack, decay: env.decay } },
    filter: { type: 'lpf', slope: 24, cutoff: u('cutoff'), resonance: u('reso'), keyTrack: u('vcfKybd', 15), envDepth: inv('vcfEnvMode') * u('vcfEnv'), lfo1: u('vcfLfo'), env },
    amp: { level: u('level'), env: gate ? adsr(0, 0, 1, 0) : env },
    lfo: [{ wave: 'triangle', rate: u('lfoRate'), fade: u('lfoDelay') }],
    velocity: { on: [0, 1, 2].some((n) => d[n] > 1), depths: { 'amp level': io(d, 'vcaEnvMode') > 1 ? 0.5 : 0, 'filter envelope': io(d, 'vcfEnvMode') > 1 ? 0.5 : 0 } },
    controller: { depths: { cutoff: u('vcfAftr', 15), level: u('vcaAftr', 15) } },
    effects: { modulation: { type: 'Chorus', level: io(d, 'chorus') ? 1 : 0, rate: u('chorusRate') } },
    extra: { family: FAMILY, model: FAMILY, tone: toBase64(d), match: hashBytes(d) },
  };
}
export function fromCommon(c, base) {
  const r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.tone ? fromBase64(c.extra.tone) : null;
  if (mine?.length === TONE) { r.mapped.push('the whole tone (the Alpha Junos, the HS-80 and the MKS-50 share them)'); return { data: tidyTone(mine), report: r }; }
  let d = base?.length === TONE ? tidyTone(base) : initTone();
  const { set } = paramIO(PARAMS, r), num = (v) => Number.isFinite(v), u = (k, v, what, m = 127) => { if (num(v)) set(d, k, clamp(Math.round(m * v), 0, m), what); };
  const oscs = (c.osc || []).filter((o) => o?.wave && o.level !== 0), noise = oscs.find((o) => o.wave === 'noise'), tones = oscs.filter((o) => o.wave !== 'noise');
  const at = (o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0);
  if (oscs.length) {
    // one oscillator with a saw, a pulse and a sub: the first sets the octave, one an octave or two lower is the sub
    const first = tones[0], pitch = first ? at(first) : 0, oct = clamp(Math.round(pitch / 12), -2, 1);
    for (const k of ['pulse', 'saw', 'subLevel']) set(d, k, 0);
    if (first) { set(d, 'range', 1 - oct, 'the octave'); if (pitch !== 12 * oct) r.approximated.push('oscillator pitch to the octave'); }
    for (const o of tones) {
      const below = pitch - at(o), square = /square|pulse|triangle|sine/.test(o.wave);
      if (o !== first && below >= 12) { if (io(d, 'subLevel')) { r.dropped.push('a second sub-oscillator'); continue; } set(d, 'sub', below >= 24 ? 4 : 0); set(d, 'subLevel', clamp(Math.round(3 * (o.level ?? 0.7)), 1, 3), 'sub-oscillator'); if (!square) r.approximated.push(`${o.wave} as the square of the sub`); continue; }
      if (o !== first && below) { r.dropped.push('a second oscillator at another pitch'); continue; }
      if (o !== first && o.fine) r.dropped.push('detune between oscillators (try the chorus)');
      const k = square ? 'pulse' : 'saw';
      if (!/^(square|pulse|saw)$/.test(o.wave)) r.approximated.push(`waveform ${o.wave} as a ${square ? 'pulse' : 'sawtooth'}`);
      if (io(d, k)) { r.dropped.push(`a second ${square ? 'pulse' : 'sawtooth'}`); continue; }
      const w = num(o.pulseWidth) ? Math.min(o.pulseWidth, 1 - o.pulseWidth) : 0.5, moves = Math.abs(o.pwmDepth || 0);
      if (k === 'saw') set(d, 'saw', 1, 'sawtooth');
      else if (moves || Math.abs(w - 0.5) > 0.03) { set(d, 'pulse', 3, 'pulse'); u('pw', moves || (0.5 - w) / 0.45, 'pulse width'); set(d, 'pwmRate', moves ? 60 : 0); } else set(d, 'pulse', 1, 'square wave');
      if (o.sync) r.dropped.push('oscillator sync');
    }
    u('noise', noise ? Math.max(0.34, noise.level ?? 0.5) : 0, noise && 'noise', 3);
  }
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('ring and cross modulation');
  const f = c.filter, a = c.amp?.env, fe = f?.env, e = a ?? fe;
  if (f) {
    u('cutoff', f.cutoff, 'filter cutoff'); u('reso', f.resonance, 'resonance'); u('vcfKybd', f.keyTrack, 'filter key follow', 15); u('vcfLfo', Math.abs(f.lfo1 || 0), 'LFO to the filter');
    if (num(f.envDepth)) { u('vcfEnv', Math.abs(f.envDepth), 'filter envelope depth'); set(d, 'vcfEnvMode', f.envDepth < 0 ? 1 : 0); }
    if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
  }
  const p = c.pitch;
  if (p) { u('dcoLfo', Math.abs(p.lfo1 || 0), p.lfo1 && 'LFO to the pitch'); u('dcoEnv', Math.abs(p.envDepth || 0), p.envDepth && 'pitch envelope'); set(d, 'dcoEnvMode', p.envDepth < 0 ? 1 : 0); }
  if (e) {
    u('t1', e.attack, 'envelope'); set(d, 'l1', 127); u('t2', e.decay); u('l2', e.sustain); set(d, 't3', 0); u('l3', e.sustain); u('t4', e.release); set(d, 'envKybd', 0);
    if (a && fe && ['attack', 'decay', 'sustain', 'release'].some((k) => Math.abs((a[k] || 0) - (fe[k] || 0)) > 0.05)) r.approximated.push('two envelopes as one: the amplifier\'s');
  }
  u('level', c.amp?.level, 'level');
  const l = c.lfo?.[0];
  if (l) { u('lfoRate', l.rate, 'LFO speed'); u('lfoDelay', l.fade); if (l.wave && l.wave !== 'triangle') r.approximated.push(`LFO ${l.wave} as its own wave`); }
  if (c.lfo?.[1] && [c.pitch, f, c.amp].some((x) => x?.lfo2)) r.dropped.push('the second LFO');
  if (c.velocity) {
    const v = c.velocity.on === false ? {} : c.velocity.depths || {}, find = (re) => Object.entries(v).some(([k, x]) => re.test(k) && x);
    set(d, 'vcaEnvMode', find(/amp|level|volume/i) ? 2 : 0, 'velocity'); if (find(/filter|cutoff/i) && io(d, 'vcfEnvMode') === 0) set(d, 'vcfEnvMode', 2);
  }
  if (num(c.voice?.bendUp)) { set(d, 'bend', clamp(Math.round(c.voice.bendUp), 0, 12), 'bender range'); }
  for (const [k, x] of Object.entries(c.effects || {})) {
    if (!x?.level) { if (k === 'modulation' && x) set(d, 'chorus', 0); continue; }
    if (k === 'modulation' && /chorus|ensemble/i.test(x.type || '')) { set(d, 'chorus', 1, 'chorus'); u('chorusRate', x.rate); } else r.dropped.push(x.type ? `${k}: ${x.type}` : k);
  }
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('mono or unison');
  if (c.voice?.portamento?.on) r.dropped.push('portamento');
  if (c.name != null) { const text = [...String(c.name)].filter((x) => CHARS.includes(x)).join('').slice(0, NAME); d = setName(d, 36, text); r.mapped.push('name'); }
  return { data: tidyTone(d), report: tidyReport(r) };
}
/** Patches and chords only go back into an MKS-50. */
export const native = (kind, init, words) => ({
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'performance', name: kind === 'patch' ? getName(d, 13) : '', extra: { family: `${FAMILY}-${kind}`, model: 'roland-mks50', data: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => {
    const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-${kind}` && c.extra.data ? fromBase64(c.extra.data) : null;
    if (d?.length === KIND[kind].size) { r.mapped.push(words); return { data: KIND[kind].tidy(d), report: r }; }
    r.dropped.push('performances of another model: move their sounds one by one');
    return { data: Uint8Array.from(base?.length === KIND[kind].size ? base : init()), report: r };
  },
});
