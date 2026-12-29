// Behringer PRO-800: from the published notes of its owners (github.com/samstaton/pro800, with the additions for OS 1.4.6).
// Facts only, no code of them is used; no maker's document describes the messages and its program is not here: fromDocs.
//
// F0 00 20 32 00 01 24 00 <data> F7
//   08 00                version?       09 00 x y z     the answer
//   77 lo hi             patch 0-399 or 510 (the system settings)?     78 lo hi <8-bit bytes, 7 in 8>   the answer, or store a patch
//   0A, 0B (system update) and 38 (sent while it tunes) are never sent, nor are system settings: no source says that it takes them.
// The unit does not send the sound that plays, only stored patches; changes go as controllers. A patch of OS 1.3.6 and later
// has 173 bytes (version 6F). Older ones (6D, 6E) end with a name of any length: read here, always written as 6F.

import { startTransfer } from '../generic/dumpjob.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes } from './translate-helpers.js';
import { chan } from './cc-live.js';
import gligli, { BY_KEY as GK, initPreset as gligliInit } from './sequential-prophet-600-gligli.js';

const ID = 'behringer-pro-800', MAKER = [0xf0, 0x00, 0x20, 0x32, 0x00, 0x01, 0x24], HEAD = [...MAKER, 0];
export const PSIZE = 173, SSIZE = 40;
const NAME_AT = 150, NAME = 16, PATCHES = 400, SYSTEM = 510, MAGIC = [0xa5, 0x16, 0x61, 0x00], VERSION = 0x6f, OS = [1, 3, 6];
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from), wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** 7 bytes as their low 7 bits after a byte with their top bits, the first one in bit 0. */
export const pack = (b) => { const out = []; for (let i = 0; i < b.length; i += 7) { const g = Array.from(b.slice(i, i + 7)); out.push(g.reduce((a, x, k) => a | ((x >> 7) << k), 0), ...g.map((x) => x & 127)); } return out; };
export const unpack = (b) => { const out = []; for (let i = 0; i < b.length; i += 8) for (let k = 1; k < 8 && i + k < b.length; k++) out.push(b[i + k] | (((b[i] >> (k - 1)) & 1) << 7)); return Uint8Array.from(out); };
const M = {
  ask: (n) => [...HEAD, 0x77, n & 127, n >> 7, 0xf7], store: (n, d) => [...HEAD, 0x78, n & 127, n >> 7, ...pack(d), 0xf7], askVersion: () => [...HEAD, 0x08, 0x00, 0xf7],
};
const starts = (raw) => !!raw && raw.length > 9 && MAKER.every((b, i) => raw[i] === b);
/** A message of the unit: { kind: 'patch' | 'system' | 'ask' | 'askVersion' | 'version', n, bytes }, or null. */
export function read(raw) {
  if (!starts(raw) || raw.at(-1) !== 0xf7) return null;
  const c = raw[8], n = raw.length > 11 ? raw[9] | (raw[10] << 7) : -1;
  if (c === 0x08) return raw.length === 11 && raw[9] === 0 ? { kind: 'askVersion' } : null;
  if (c === 0x09) return raw.length === 14 ? { kind: 'version', os: Array.from(raw.slice(10, 13)) } : null;
  if (c === 0x77) return raw.length === 12 && (n < PATCHES || n === SYSTEM) ? { kind: 'ask', n } : null;
  if (c !== 0x78 || (n >= PATCHES && n !== SYSTEM)) return null;
  const bytes = unpack(raw.slice(11, -1));
  if (!MAGIC.every((b, i) => bytes[i] === b)) return null;
  if (n === SYSTEM) return bytes.length === SSIZE ? { kind: 'system', n, bytes } : null;
  return bytes.length > NAME_AT && bytes.length <= PSIZE + 7 ? { kind: 'patch', n, bytes } : null;
}
const text = (d) => { let s = ''; for (let i = NAME_AT; i < NAME_AT + NAME && d[i]; i++) s += d[i] >= 32 && d[i] < 127 ? String.fromCharCode(d[i]) : ' '; return s.trimEnd(); };
const putText = (d, t) => { const o = Uint8Array.from(d); o.fill(0, NAME_AT, NAME_AT + NAME); [...String(t).slice(0, NAME)].forEach((c, i) => { const x = c.charCodeAt(0); o[NAME_AT + i] = x >= 32 && x < 127 ? x : 32; }); return o; };
/** Any patch as the 173 bytes of version 6F. */
export function modern(b) {
  if (b[4] >= VERSION) { const o = new Uint8Array(PSIZE); o.set(b.subarray(0, PSIZE)); return o; }
  let o = new Uint8Array(PSIZE); o.set(b.subarray(0, NAME_AT)); o[4] = VERSION;
  const end = b.indexOf(0, NAME_AT), stop = end < 0 ? b.length : end;
  o = putText(o, String.fromCharCode(...b.subarray(NAME_AT, stop)));
  if (b[4] === 0x6e && end >= 0 && b.length >= end + 3) { o[166] = b[end + 1]; o[167] = b[end + 2]; }
  o[169] = 1; o[172] = 0x60;
  return o;
}
const patchOf = (raw) => modern(read(raw).bytes);

// ------------------------------------------------------------------ the parameters
const u16 = (d, a) => d[a] | (d[a + 1] << 8), step = (opts, from = 0) => opts.map((x, i) => [i + from, x]), ONOFF = { options: [[0, 'Off'], [1, 'On']], control: 'switch' };
/** A knob: 16 bits, shown as 0-999; two controllers, the high 7 bits then the next 7. */
const low = (cc) => (cc < 24 ? cc + 72 : cc < 36 ? cc + 76 : cc < 38 ? cc + 76 : cc + 75);
const knob = (offset, cc, group, label, help) => ({ key: `p${offset}`, offset, size: 2, littleEndian: true, group, label, min: 0, max: 65535, control: 'knob', where: { cc }, ...(help ? { help } : {}),
  format: (v) => String(Math.round((v * 999) / 65535)), parse: (t) => { const m = /^\s*(\d+)/.exec(t); return m ? Math.min(65535, Math.round((Number(m[1]) * 65535) / 999)) : NaN; } });
/** A choice: one controller; at: the value to send for each option. */
const pick = (offset, cc, group, label, x, at) => ({ key: `p${offset}`, offset, group, label, ...x, where: { cc, at: at || [0, 64] } });
const PART = 'From OS 1.3.6', STORE = 'No controller sets it: it reaches the unit with Store';
const LFO_AT = [0, 22, 44, 66, 88, 110], FOUR = [0, 32, 64, 96], MODE = { options: step(['Free', 'Semitones', 'Octaves', 'Fixed']) };
const bit = (i, cc, label) => ({ key: `p66.${i}`, offset: 66, shift: i, bits: 1, group: 'LFO', label, ...ONOFF, where: { cc, at: [0, 64] } });
const CENTS = range(12).map((n) => ({
  key: `t${n}`, offset: 94 + 4 * n, size: 4, group: 'Tuning of each note', label: ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][n], min: -1000, max: 1000, control: 'number', where: {}, generator: false,
  format: (v) => (v / 1000).toFixed(3), parse: (t) => { const v = Number(String(t).replace(',', '.')); return Number.isFinite(v) && String(t).trim() ? Math.round(v * 1000) : NaN; },
  get: (d) => { const v = new DataView(Uint8Array.from(d.slice(94 + 4 * n, 98 + 4 * n)).buffer).getFloat32(0, true); return Number.isFinite(v) ? Math.round(v * 1000) : 0; },
  set: (d, v) => { const b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, v / 1000, true); d.set(b, 94 + 4 * n); },
}));
export const PARAMS = [
  knob(5, 8, 'Oscillator A', 'Frequency'), knob(9, 10, 'Oscillator A', 'Pulse width'), pick(55, 48, 'Oscillator A', 'Saw', ONOFF), pick(56, 49, 'Oscillator A', 'Triangle', ONOFF), pick(57, 50, 'Oscillator A', 'Square', ONOFF), pick(61, 54, 'Oscillator A', 'Sync', ONOFF), pick(74, 68, 'Oscillator A', 'Frequency mode', MODE, FOUR),
  knob(11, 11, 'Oscillator B', 'Frequency'), knob(17, 14, 'Oscillator B', 'Fine'), knob(15, 13, 'Oscillator B', 'Pulse width'), pick(58, 51, 'Oscillator B', 'Saw', ONOFF), pick(59, 52, 'Oscillator B', 'Triangle', ONOFF), pick(60, 53, 'Oscillator B', 'Square', ONOFF), pick(75, 69, 'Oscillator B', 'Frequency mode', MODE, FOUR),
  knob(7, 9, 'Mixer', 'Oscillator A'), knob(13, 12, 'Mixer', 'Oscillator B'), knob(142, 37, 'Mixer', 'Noise'),
  knob(19, 15, 'Filter', 'Frequency'), knob(21, 16, 'Filter', 'Resonance'), knob(23, 17, 'Filter', 'Envelope amount', 'The middle is none; lower turns the envelope over'), pick(67, 60, 'Filter', 'Keyboard', { options: step(['Off', 'Half', 'Full']) }, [0, 43, 86]), pick(169, 78, 'Filter', 'Keyboard reference', { options: step(['C1', 'C2', 'C3', 'C4']), help: PART }, FOUR),
  knob(31, 21, 'Filter envelope', 'Attack'), knob(29, 20, 'Filter envelope', 'Decay'), knob(27, 19, 'Filter envelope', 'Sustain'), knob(25, 18, 'Filter envelope', 'Release'), pick(68, 61, 'Filter envelope', 'Shape', { options: step(['Linear', 'Exponential']) }), pick(69, 62, 'Filter envelope', 'Speed', { options: step(['Fast', 'Slow']) }),
  knob(39, 25, 'Amp envelope', 'Attack'), knob(37, 24, 'Amp envelope', 'Decay'), knob(35, 23, 'Amp envelope', 'Sustain'), knob(33, 22, 'Amp envelope', 'Release'), pick(70, 63, 'Amp envelope', 'Shape', { options: step(['Linear', 'Exponential']) }), pick(148, 72, 'Amp envelope', 'Speed', { options: step(['Fast', 'Slow']) }),
  knob(41, 26, 'Poly mod', 'Filter envelope', 'The middle is none'), knob(43, 27, 'Poly mod', 'Oscillator B'), pick(62, 55, 'Poly mod', 'To frequency A', ONOFF), pick(63, 56, 'Poly mod', 'To filter', ONOFF),
  knob(45, 28, 'LFO', 'Frequency'), knob(47, 29, 'LFO', 'Amount'), pick(64, 57, 'LFO', 'Shape', { options: step(['Pulse', 'Triangle', 'Random', 'Sine', 'Noise', 'Saw']) }, LFO_AT), pick(65, 58, 'LFO', 'Range', { options: step(['Slow', 'Fast']) }),
  bit(0, 74, 'To frequency'), bit(1, 75, 'To filter'), bit(2, 76, 'To pulse width'), { key: 'p66.3', offset: 66, shift: 3, bits: 3, group: 'LFO', label: 'Reaches', options: [[0, 'A and B'], [1, 'A'], [2, 'B'], [4, 'VCA']], where: { cc: 59, at: [0, 33, 66, 99] } },
  knob(78, 34, 'Vibrato', 'Speed'), knob(80, 35, 'Vibrato', 'Amount'), knob(76, 33, 'Vibrato', 'Delay'),
  knob(51, 31, 'Velocity and touch', 'Velocity to VCA'), knob(53, 32, 'Velocity and touch', 'Velocity to filter'), knob(144, 39, 'Velocity and touch', 'Aftertouch to VCA'), knob(146, 40, 'Velocity and touch', 'Aftertouch to filter'), knob(166, 41, 'Velocity and touch', 'Aftertouch to LFO'),
  pick(72, 66, 'Wheels', 'Bender target', { options: step(['Off', 'VCO', 'VCF', 'Volume']) }, FOUR), { key: 'p171', offset: 171, group: 'Wheels', label: 'Bender semitones', min: 0, max: 31, control: 'number', where: { bend: 42 }, help: PART, get: (d) => u16(d, 171) >> 11, set: (d, v) => { d[171] = 0; d[172] = v << 3; } },
  pick(84, 70, 'Wheels', 'Mod wheel target', { options: step(['LFO', 'Vibrato']) }), pick(73, 67, 'Wheels', 'Mod wheel amount', { options: step(['Min', 'Low', 'High', 'Full']) }, FOUR),
  pick(71, 65, 'Voices', 'Unison', ONOFF), knob(82, 36, 'Voices', 'Unison detune'), knob(49, 30, 'Voices', 'Glide'), pick(170, 79, 'Voices', 'Glide mode', { options: step(['Time', 'Speed']), help: PART }), pick(168, 77, 'Voices', 'Voice spread', { options: step(['0', '1']), help: `${PART}. The sources disagree which of the two is on` }),
  pick(149, 73, 'Voices', 'Arpeggiator', { options: step(['Off', 'Up', 'Down', 'UpDown', 'Up+Down', 'Random', 'Assign']), help: 'One source has Random and Assign the other way round' }, [0, 19, 37, 55, 74, 92, 110]),
  ...range(8).map((i) => ({ key: `c${i}`, offset: 86 + i, group: 'Unison chord', label: `Note ${i + 1}`, min: 0, max: 255, control: 'number', where: {}, generator: false, format: (v) => (v === 255 ? 'None' : v ? `+${v}` : '0'), parse: (t) => (/^\s*(none|-)/i.test(t) ? 255 : Number.parseInt(t, 10)), help: STORE })),
  ...CENTS,
];
const HIDDEN = [...range(5), 85].map((offset) => ({ key: `r${offset}`, offset, group: 'Reserved', label: `Byte ${offset}`, min: 0, max: 255, readOnly: true, hidden: true, generator: false, where: {}, send: () => null }));
/** The controllers that set p to what the patch holds; none for what only a stored patch carries. */
function controllers(p, d, ch) {
  const w = p.where, st = 0xb0 | ch;
  if (w.cc === undefined && w.bend === undefined) return [];
  const cc = w.cc ?? w.bend;
  if (p.size === 2 || w.bend) { const v = u16(d, p.offset); return [[st, cc, v >> 9], [st, low(cc), (v >> 2) & 127]]; }
  const i = p.options.findIndex(([v]) => v === readParam(d, p));
  return i < 0 ? [] : [[st, cc, w.at[i]]];
}
const everything = (d, ch) => PARAMS.flatMap((p) => controllers(p, d, ch));
/** What the unit's controllers do to a patch: (raw, d, ctx) -> a changed copy or null. */
function follower() {
  const top = new Map(), under = new Map(), one = new Map();
  let last = null;
  for (const p of PARAMS) { const cc = p.where.cc ?? p.where.bend; if (cc === undefined) continue; if (p.where.at) one.set(cc, p); else { top.set(cc, p); under.set(low(cc), cc); } }
  return (raw, d, ctx) => {
    if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== chan(ctx)) return null;
    const [, c, v] = raw, o = Uint8Array.from(d), before = last;
    last = null;
    if (one.has(c)) { const p = one.get(c); writeParam(o, p, p.options[p.where.at.reduce((b, x, i) => (v >= x ? i : b), 0)][0]); return o; }
    // the low half counts only right after its high half: the unit sends controller 80 for its clock divider too
    if (under.has(c) && before?.cc !== under.get(c)) return null;
    const cc = under.has(c) ? under.get(c) : c, p = top.get(cc);
    if (!p) return null;
    const x14 = under.has(c) ? (before.v << 7) | v : v << 7, x = x14 === 16383 ? 65535 : x14 << 2;
    if (!under.has(c)) last = { cc: c, v };
    o[p.offset] = x & 255; o[p.offset + 1] = x >> 8;
    return o;
  };
}
export function initPatch() {
  const d = new Uint8Array(PSIZE), put = (at, v) => { d[at] = v & 255; d[at + 1] = v >> 8; };
  d.set(MAGIC); d[4] = VERSION;
  for (const [at, v] of [[7, 0x8000], [9, 0x8000], [15, 0x8000], [17, 0x8000], [19, 0xffff], [23, 0x8000], [35, 0xffff], [41, 0x8000], [45, 0x8000], [78, 0x8000]]) put(at, v);
  d[55] = 1; d[68] = 1; d[70] = 1; d[72] = 1; d[73] = 2; d[74] = 2; d[75] = 2; d[169] = 1; d[172] = 0x60;
  d.fill(255, 87, 94);
  return putText(d, 'Init');
}

// ------------------------------------------------------------------ stores: a copy first, only in a form that the unit's OS knows
const slotName = (n) => `${'ABCD'[Math.floor(n / 100)]}-${String(n % 100).padStart(2, '0')}`;
const isPatch = (n) => (raw) => { const x = read(raw); return x?.kind === 'patch' && x.n === n; };
const kept = { saved: new Set(), last: null };
async function beforeWrite(api, msgs, { dumpAsked } = {}) {
  const at = [...new Map(msgs.map((m) => read(m)).filter((x) => x?.kind === 'patch').map((x) => [x.n, x])).values()];
  if (!at.length) return true;
  if (at.some((x) => x.bytes[4] >= VERSION)) {
    let os = null;
    try { os = await api.request(M.askVersion(), (raw) => read(raw)?.kind === 'version', (raw) => read(raw).os); } catch (err) { if (err?.cancelled) throw err; }
    if (!os) { api.toast('Not stored: the unit did not tell its OS version.', 'warn'); return false; }
    const k = os.findIndex((x, i) => x !== OS[i]);
    if (k >= 0 && os[k] < OS[k]) { api.toast(`Not stored: OS ${os.join('.')} keeps patches in an older form. Update the unit to OS 1.3.6 or later.`, 'warn'); return false; }
  }
  const old = [];
  try {
    if (at.length < 4) for (const { n } of at) old.push({ n, m: await api.request(M.ask(n), isPatch(n), (raw) => Array.from(raw)) });
    else if (!(await startTransfer(api.g, { title: `Copying ${at.length} patches first`, direction: 'read', done: () => null, stopped: 'Stopped. Nothing was stored.', run: async (io) => {
      for (const { n } of at) {
        if (io.signal?.aborted) return false;
        io.progress(old.length, at.length, slotName(n));
        let raw = null;
        for (let t = 0; t < 3 && !raw; t++) { const w = io.waitFor(isPatch(n), 2000); io.send(M.ask(n)); raw = await w; }
        if (!raw) throw new Error(`No answer for ${slotName(n)}.`);
        old.push({ n, m: Array.from(raw) });
      }
      return true;
    } }))) return false;
  } catch (err) {
    if (err?.cancelled) throw err;
    if (!(await api.confirm('Store without a copy?', `The editor could not read what this replaces: ${err?.message || err} What is there will be lost.`, 'Store without a copy', true))) return false;
  }
  kept.last = old.length ? old.map((x) => x.m) : null;
  const fresh = dumpAsked ? [] : old.filter((x) => !kept.saved.has(x.n));
  if (fresh.length && api.g?.host?.library?.put) {
    try {
      await api.g.host.library.put({ device: api.g.entry.id, name: `Backup of ${fresh.length > 1 ? `${fresh.length} patches` : slotName(fresh[0].n)} before a store`, bytes: Uint8Array.from(fresh.flatMap((x) => x.m)), kind: 'sysex', notes: `Behringer PRO-800, ${new Date().toLocaleString()}: what the unit held before it was replaced.` });
      for (const x of fresh) kept.saved.add(x.n);
      api.g.emit?.('library');
    } catch (err) { api.g.error?.(err, 'Keeping a copy in the Branch Library'); }
  }
  return true;
}
const putBack = { label: 'Put back', title: 'Stores again what the last store replaced', available: () => !!kept.last, run: async (api) => {
  const back = kept.last;
  if (!back || !(await api.confirm('Put back', `Store again what the last store replaced (${back.length === 1 ? 'one patch' : `${back.length} patches`})?`, 'Put back'))) return false;
  for (const m of back) await api.g.client.send(m);
  kept.last = null;
  api.toast('What was there before the last store is back.', 'good');
  api.g.emit?.('refresh');
  return false;
} };

// ------------------------------------------------------------------ translator: through the Prophet-600 preset of the firmware this synth grew from
const KNOBS = { freqA: 5, volA: 7, aPW: 9, freqB: 11, volB: 13, bPW: 15, freqBFine: 17, cutoff: 19, resonance: 21, filEnvAmt: 23, filRel: 25, filSus: 27, filDec: 29, filAtt: 31, ampRel: 33, ampSus: 35, ampDec: 37, ampAtt: 39, pmodFilEnv: 41, pmodOscB: 43, lfoFreq: 45, lfoAmt: 47, glide: 49, ampVelocity: 51, filVelocity: 53, modDelay: 76, vibFreq: 78, vibAmt: 80, unisonDetune: 82 };
const BYTES = { aSaw: 55, aTri: 56, aSqr: 57, bSaw: 58, bTri: 59, bSqr: 60, sync: 61, pmodFA: 62, pmodFil: 63, lfoShape: 64, lfoShift: 65, unison: 71, bendTarget: 72, modTarget: 84 };
const WHEEL = [5, 3, 1, 0], BITS = { lfoToFreq: 0, lfoToFil: 1, lfoToPW: 2 }, SOUND = gligli.objects.find((o) => o.toCommon);
const gget = (d, k) => readParam(d, GK.get(k)), gset = (d, k, v) => writeParam(d, GK.get(k), v);
const toGligli = (d) => {
  const o = gligliInit();
  for (const [k, at] of Object.entries(KNOBS)) gset(o, k, u16(d, at));
  for (const [k, at] of Object.entries(BYTES)) gset(o, k, d[at]);
  for (const [k, b] of Object.entries(BITS)) gset(o, k, (d[66] >> b) & 1);
  gset(o, 'filShape', (d[69] ? 2 : 0) | (d[68] ? 0 : 1)); gset(o, 'ampShape', (d[148] ? 2 : 0) | (d[70] ? 0 : 1)); gset(o, 'modRange', WHEEL[d[73]] ?? 0);
  gset(o, 'trackHalf', d[67] === 1 ? 1 : 0); gset(o, 'trackFull', d[67] === 2 ? 1 : 0);
  return o;
};
const fromGligli = (o, base) => {
  const d = Uint8Array.from(base);
  for (const [k, at] of Object.entries(KNOBS)) { const v = gget(o, k); d[at] = v & 255; d[at + 1] = v >> 8; }
  for (const [k, at] of Object.entries(BYTES)) d[at] = gget(o, k);
  const fs = gget(o, 'filShape'), as = gget(o, 'ampShape'), w = WHEEL.indexOf(gget(o, 'modRange'));
  d[68] = fs & 1 ? 0 : 1; d[69] = fs >> 1; d[70] = as & 1 ? 0 : 1; d[148] = as >> 1; if (w >= 0) d[73] = w;
  d[66] = (d[66] & 0x38) | Object.entries(BITS).reduce((a, [k, b]) => a | (gget(o, k) << b), 0);
  d[67] = gget(o, 'trackFull') ? 2 : gget(o, 'trackHalf') ? 1 : 0;
  return d;
};
function toCommon(d) {
  const c = SOUND.toCommon(toGligli(d)), noise = u16(d, 142), bend = u16(d, 171) >> 11;
  if (noise) c.osc = [...c.osc, { wave: 'noise', level: Math.round((noise / 65535) * 1000) / 1000 }];
  if (d[72] === 1) { c.voice.bendUp = bend; c.voice.bendDown = bend; }
  return { ...c, name: text(d), extra: { family: ID, model: ID, patch: toBase64(d.slice(0, PSIZE)), match: hashBytes(d.slice(0, PSIZE)) } };
}
function fromCommon(c, base) {
  if (c.extra?.family === ID && c.extra.patch) { const r = emptyReport(); r.mapped.push('the whole patch (the same synth)'); return { data: Uint8Array.from(fromBase64(c.extra.patch)).slice(0, PSIZE), report: r }; }
  const noise = (c.osc || []).find((x) => x?.wave === 'noise' && x.on !== false), sent = { ...c, osc: (c.osc || []).filter((x) => x?.wave !== 'noise') }, start = initPatch();
  const res = SOUND.fromCommon(sent, toGligli(start)), d = putText(fromGligli(res.data, start), c.name || text(base) || 'Patch'), report = res.report;
  if (noise) { const v = Math.round(Math.max(0, Math.min(1, noise.level ?? 1)) * 65535); d[142] = v & 255; d[143] = v >> 8; report.mapped.push('noise'); }
  if (Number.isFinite(c.voice?.bendUp)) d[172] = Math.max(0, Math.min(31, Math.round(Math.abs(c.voice.bendUp)))) << 3;
  for (const k of ['mapped', 'approximated', 'dropped']) report[k] = report[k].map((x) => x.replace('the Prophet-600 has none', 'this synth has none'));
  return { ...res, data: d, report };
}

// ------------------------------------------------------------------ the pages
const readSystem = (api) => api.request(M.ask(SYSTEM), (raw) => read(raw)?.kind === 'system', (raw) => read(raw).bytes);
const SECTION = { 'Oscillator A': 'osc', 'Oscillator B': 'osc', Mixer: 'osc', 'Poly mod': 'osc', Filter: 'filter', 'Filter envelope': 'filter', 'Amp envelope': 'filter', LFO: 'mod', Vibrato: 'mod', 'Velocity and touch': 'mod', Wheels: 'mod', Voices: 'voice', 'Unison chord': 'voice', 'Tuning of each note': 'voice', Reserved: 'voice' };
const patch = {
  key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: PSIZE, autoLoad: true, init: initPatch, cols: 3, name: text,
  params: [...PARAMS.map(({ where, ...p }) => ({ ...p, section: SECTION[p.group], send: (_v, ctx, d) => { const out = controllers({ ...p, where }, d, chan(ctx)); return out.length ? out : null; } })), ...HIDDEN.map((p) => ({ ...p, section: 'voice' }))],
  nameField: { length: NAME, get: text, set: putText, help: 'Stored with the patch' },
  sections: [{ key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Filter and envelopes' }, { key: 'mod', label: 'Modulation' }, { key: 'voice', label: 'Voices' }],
  layout: [...new Set(PARAMS.map((p) => p.group)), 'Reserved'].map((group) => ({ group })),
  groupInfo: { 'Unison chord': { note: `Semitones above the root. ${STORE}.` }, 'Tuning of each note': { note: `0 is equal tuning; 0.1 is about 10 cents. ${STORE}. OS 1.4.6 is said to use only C.` } },
  note: 'The unit sends only stored patches: "Get from device" reads the one it has selected, without changes made on the panel. Changes here are heard at once; use Store to keep them.',
  fetch: async (api) => { const s = await readSystem(api), n = s[5] | (s[6] << 8); if (n >= PATCHES) throw new Error('The unit gave no patch number.'); return api.request(M.ask(n), isPatch(n), patchOf); },
  match: (raw) => read(raw)?.kind === 'patch', decode: patchOf,
  sendAll: { label: 'Send', title: 'Send every setting that has a controller (heard at once, not stored). The chord and the tuning go with Store only', memory: false, build: (d, ctx) => everything(d, chan(ctx)) },
  toSyx: (d) => M.store(0, d), fromSyx: (msgs) => { const x = msgs.map(read).find((y) => y?.kind === 'patch'); return x ? modern(x.bytes) : null; },
  actions: [{ label: 'Init', title: 'Start from a plain sawtooth (not sent until you change something or press Send)', run: (api) => api.setData(initPatch()) }, putBack],
  slots: {
    label: 'Patches', banks: [...'ABCD'].map((x, i) => [i, `Bank ${x}`]), count: () => 100, slotLabel: (b, i) => slotName(100 * b + i), name: text,
    recall: (b, i, ctx) => [[0xb0 | chan(ctx), 0, b], [0xc0 | chan(ctx), i]],
    fetch: (api, b, i) => api.request(M.ask(100 * b + i), isPatch(100 * b + i), patchOf),
    store: (b, i, _ctx, d) => M.store(100 * b + i, d),
    stored: async (api, b, i, d) => { await wait(150); const got = await api.request(M.ask(100 * b + i), isPatch(100 * b + i), patchOf); return got.every((x, k) => k === 85 || x === d[k]); },
  },
  generator: true, toCommon, fromCommon,
};
{ const follow = follower(); patch.receive = (raw, d, ctx) => (raw[0] === 0xf0 ? null : follow(raw, d, ctx)); }

const TXRX = { options: step(['Off', 'Send', 'Receive', 'Send and receive']) }, CHANNEL = (first) => ({ options: [[0, first], [1, 'Switches on the unit'], ...range(16, 1).map((i) => [i + 1, String(i)])] }), POLARITY = { options: step(['High', 'Low']) };
const SYS = [
  [8, 'MIDI', 'Input channel', CHANNEL('All')], [10, 'MIDI', 'Output channel', CHANNEL('Thru')], [18, 'MIDI', 'Controllers', TXRX], [19, 'MIDI', 'Program change', TXRX], [37, 'MIDI', 'Transpose', { signed: true, min: -35, max: 35 }], [38, 'MIDI', 'Soft thru', ONOFF], [39, 'MIDI', 'Local', ONOFF],
  [11, 'Clock', 'Source', { options: step(['Internal', 'MIDI', 'USB', 'External']) }], [13, 'Clock', 'Tempo', { size: 2, littleEndian: true, min: 500, max: 4000, format: (v) => `${(v / 10).toFixed(1)} BPM` }], [25, 'Clock', 'Divider', { options: step(['1/4', '1/4 triplet', '1/8', '1/8 triplet', '1/16', '1/16 triplet', '1/32', '1/32 triplet']) }],
  [34, 'Clock', 'Swing', { max: 95 }], [33, 'Clock', 'Note length', { max: 100 }], [32, 'Clock', 'Pulses', { options: step(['1 a step', '1 a quarter', 'Korg', '4 a quarter', '24 a quarter', '48 a quarter']) }], [28, 'Clock', 'Input edge', { options: step(['Rise', 'Fall', 'Both']) }], [31, 'Clock', 'Start and stop', ONOFF], [21, 'Clock', 'Forward', ONOFF],
  [7, 'Unit', 'Patch', { options: step(['Manual', 'Loaded', 'Edited']) }], [16, 'Unit', 'Brightness', { max: 16 }], [17, 'Unit', 'Parameter time', { max: 100 }], [27, 'Unit', 'Show names', ONOFF], [30, 'Unit', 'Tuning precision', { options: step(['0.5 cents', '1 cent', '1.5 cents', '2 cents']) }], [26, 'Unit', 'Voice priority', { options: step(['Last', 'Low', 'High']) }], [35, 'Unit', 'Aftertouch VCA', POLARITY], [36, 'Unit', 'Aftertouch VCF', POLARITY],
];
const initSystem = () => { const d = new Uint8Array(SSIZE); d.set([...MAGIC, VERSION, 0, 0, 1, 1, 255, 1, 0, 0, 0xb0, 4, 0, 16, 7, 3, 3, 1, 1, 0, 0, 12, 2, 0, 1, 0, 1, 1, 0, 4, 50, 50, 0, 0, 0, 0, 1]); return d; };
const system = {
  key: 'system', mainlib: false, page: 'Settings', icon: '⚙', label: 'Settings of the unit', size: SSIZE, init: initSystem, cols: 3, name: () => '', generator: false,
  params: SYS.map(([offset, group, label, x]) => ({ ...(x.options ? {} : { min: 0 }), ...x, key: `s${offset}`, offset, group, label, readOnly: true, send: () => null })),
  layout: ['MIDI', 'Clock', 'Unit'].map((group) => ({ group })),
  note: 'Read only: change these on the unit. Sequences 1 and 2 cannot be read over MIDI.',
  request: () => M.ask(SYSTEM), match: (raw) => read(raw)?.kind === 'system', decode: (raw) => read(raw).bytes, receive: (raw) => (read(raw)?.kind === 'system' ? read(raw).bytes : null),
};

// ------------------------------------------------------------------ demo mode: a unit in memory
function simulate() {
  const words = ['Round brass', 'Soft poly', 'Sync lead', 'Wide strings', 'Short bass', 'Noise wind', 'Poly mod bell', 'Slow filter'];
  const make = (n) => {
    const d = initPatch(), i = n % 100, put = (at, v) => { d[at] = v & 255; d[at + 1] = v >> 8; };
    d[55] = i % 2 ? 0 : 1; d[57] = i % 2; d[58] = i % 3 ? 1 : 0; put(13, 0x1000 * (i % 8)); put(17, 0x8000 + 0x200 * (i % 5)); put(19, 0x3800 + 0x1400 * (i % 8)); put(21, 0x1800 * (i % 5)); put(29, 0x6000 + 0x1000 * (i % 7)); put(39, i % 4 === 3 ? 0x6000 : 0); put(33, 0x3000 + 0x1000 * (i % 6)); if (i % 8 === 5) put(142, 0x9000);
    return putText(d, `${words[i % 8]} ${i}`);
  };
  const st = { mem: range(PATCHES).map((n) => M.store(n, make(n))), edit: make(0), n: 0, bank: 0, system: initSystem(), os: [1, 4, 6], channel: 0 }, follow = follower();
  return { state: st, handle(m) {
    if ((m[0] & 15) === st.channel && (m[0] & 0xf0) === 0xb0) { if (m[1] === 0) st.bank = m[2] & 3; st.edit = follow(m, st.edit, { channel: st.channel }) ?? st.edit; return []; }
    if ((m[0] & 15) === st.channel && (m[0] & 0xf0) === 0xc0) { if (m[1] < 100) { st.n = 100 * st.bank + m[1]; st.edit = patchOf(st.mem[st.n]); st.system[5] = st.n & 255; st.system[6] = st.n >> 8; } return []; }
    if (m[0] !== 0xf0) return [];
    const x = read(m);
    if (x?.kind === 'askVersion') return [[...HEAD, 0x09, 0x00, ...st.os, 0xf7]];
    if (x?.kind === 'ask') return [x.n === SYSTEM ? M.store(SYSTEM, st.system) : st.mem[x.n]];
    if (x?.kind === 'patch') { st.mem[x.n] = Array.from(m); return []; }
    return x || starts(m) || m[1] === 0x7e || m[1] === 0x7f ? [] : null;
  } };
}

const label = (x) => ({ patch: () => `patch ${slotName(x.n)}`, system: () => 'settings of the unit', ask: () => 'request', askVersion: () => 'request: OS version', version: () => `OS ${x.os.join('.')}` }[x.kind]());
export default {
  coverage: 'Edits every setting of the 400 patches, with name, chord and tuning, and stores them; shows the settings of the unit. Built from notes that owners of the synth published, not checked with the unit\'s own program or on hardware. The unit sends only stored patches, not the sound that plays. Sequences and the settings of the unit are not written.',
  fromDocs: true, deviceId: false, identity: false,
  sysex: { manufacturer: [0x00, 0x20, 0x32], model: 0x24 },
  credits: { text: 'Sam Staton found and published the format of the messages, with additions by Defros, Sebo Synths and others. Thanks to all.', link: 'The notes', href: 'https://github.com/samstaton/pro800' },
  unitSetup: [
    { name: 'MIDI CC', value: 'send and receive (TxRx)', need: 'changes of single settings in both directions.', more: 'Without it only stored patches can be read and written.' },
    { name: 'MIDI PC', value: 'receive (Rx or TxRx)', need: 'selecting patches from the editor.' },
    { name: 'MIDI input channel', value: 'the channel on this page', need: 'everything but reading and storing.' },
  ],
  minGap: 2,
  gapAfter: (m) => (read(m)?.kind === 'patch' ? 120 : (m[0] & 0xf0) === 0xc0 ? 40 : 0),
  recognise: (raw) => read(raw) !== null, isOwn: starts, isRequest: (raw) => /^ask/.test(read(raw)?.kind || ''),
  describe: (raw) => { const x = read(raw); return x ? `PRO-800 ${label(x)}` : null; },
  skipOnSend: (raw) => { if (!starts(raw)) return null; const k = read(raw)?.kind; return k === 'patch' || /^ask/.test(k || '') ? null : k === 'system' ? 'the settings of the unit are not written' : 'it is no patch and no request'; },
  simulate, beforeWrite,
  libraryItems: (msgs) => msgs.map((m, i) => { const x = read(m); return x?.kind === 'patch' ? { key: String(i), label: label(x), msgs: [m], name: text(modern(x.bytes)), object: 'patch', data: modern(x.bytes) } : x?.kind === 'system' ? { key: String(i), label: label(x), msgs: [m], name: label(x), object: 'system', data: x.bytes } : null; }).filter(Boolean),
  objects: [patch, system],
  requests: [{ label: 'Settings of the unit', bytes: () => M.ask(SYSTEM) }, { label: 'OS version', bytes: () => M.askVersion() }, { label: 'Patch A-00', bytes: () => M.ask(0) }],
  fullDump: [
    { label: 'Settings of the unit', bytes: () => M.ask(SYSTEM), expect: 1, accept: (raw) => read(raw)?.kind === 'system' },
    ...range(PATCHES).map((n) => ({ label: `Patch ${slotName(n)}`, entry: `Patches, bank ${'ABCD'[Math.floor(n / 100)]}`, group: `Patches, bank ${'ABCD'[Math.floor(n / 100)]}`, bytes: () => M.ask(n), expect: 1, timeout: 3000, seconds: 0.12, accept: isPatch(n) })),
  ],
  midiNotes: ['Bank Select 0-3 (A-D), then Program Change 0-99, selects a patch.', 'Knobs are two controllers: 8-42 the high half, then 80-117 the low half.', 'The unit sends controller 80 for its clock divider too, but takes it as the low half of the frequency of oscillator A.'],
  _test: { M, controllers, low, everything },
};
