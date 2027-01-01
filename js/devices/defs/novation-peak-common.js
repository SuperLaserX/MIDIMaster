// Novation Peak and Summit: messages, parameters and the pages that both editors share. From their operating systems (Peak 2.0,
// Summit 2.3.2), run in an emulator (tools/novation/m3/peak_emu.py). Notes: docs/devices/novation-peak.md, novation-summit.md.
//
// F0 00 20 29 01 <10 00 7E | 11 01 33> <type> 00 00 <flag> <bank 1-4> <0-127> [data] F7. Flag 0: the bank in the message counts.
//   00 [512] a patch, played at once   01 [512] a patch into memory   02 / 03 [1024] the same for a multi (Summit)
//   04 [512] the settings, kept at once   06 [wave, part, 514] a part of a user wave   07 [wave, 7] its name   49 keep a user wave
//   40 41 42 43 44 46 47 ask for them. Tuning tables: MIDI Tuning Standard, bulk dump, device 0.
// Never sent: 7x (update of the system and of the FPGA), 01 11 70 (test functions of the Summit).

import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { programList } from '../generic/program-list.js';
import { startTransfer } from '../generic/dumpjob.js';
import { splitSysex } from '../../core/ui/dom.js';
import { ALNUM } from '../generic/namefield.js';
import { TUNING_PARAMS, TUNING_LAYOUT, TUNING_PRESETS, TUNING_SIZE, tuningInit, tuningFrame, isTuning as isBulk, decodeTuning, keyPitch, setKeyPitch, tuningName, setTuningName, tuningToCommon, tuningFromCommon } from './oberheim-ob6-tuning.js';
import { rowsOf, globalsOf, MULTI_ROWS, HELD, SIZE_OF_REVERB, CATEGORIES, GENRES, PSIZE, MSIZE, GSIZE, range, hex } from './novation-peak-data.js';
import { peakTranslator, categoryOf, setCategoryOf } from './novation-peak-translate.js';

export const DATA = 14;
const HEADS = { peak: [0xf0, 0x00, 0x20, 0x29, 0x01, 0x10, 0x00, 0x7e], summit: [0xf0, 0x00, 0x20, 0x29, 0x01, 0x11, 0x01, 0x33] };
const SIZES = { 0x00: PSIZE, 0x01: PSIZE, 0x02: MSIZE, 0x03: MSIZE, 0x04: GSIZE, 0x40: 0, 0x41: 0, 0x42: 0, 0x43: 0, 0x44: 0, 0x46: 0, 0x47: 0, 0x49: 0, 0x4a: 0, 0x4b: 0 };
const MULTI_TYPES = new Set([2, 3, 0x42, 0x43, 0x4b]);
const NAME_AT = 2, MULTI_NAME_AT = 0x18d, REVTYPE = 0xda, REVSIZE = 0xde;
const CHANNEL = 0x11, CHANNEL_OF_PART = [0x2b, 0x2c], PROTECT = 0x0b;
const WAVES = 10, PARTS = 5, WAVE_DATA = 514, WAVE_NAME = 7;
const BANKS = ['A', 'B', 'C', 'D'];
const RESERVED = 'Reserved';
export const slotName = (bank, i) => `${BANKS[bank - 1] ?? '?'}${String(i).padStart(3, '0')}`;
const u7 = (d) => Array.from(d, (x) => x & 0x7f);
const nrpn = (ch, a, b, v) => [[0xb0 | ch, 99, a], [0xb0 | ch, 98, b], [0xb0 | ch, 6, v]];

// ------------------------------------------------------------------ names
const nameBytes = (t, n = 16) => range(n).map((i) => { const c = String(t).charCodeAt(i); return c >= 32 && c <= 126 ? c : 32; });
const text = (d) => String.fromCharCode(...d).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
const nameAt = (at) => ({ get: (d) => text(d.subarray(at, at + 16)), set: (d, t) => { const o = Uint8Array.from(d); o.set(nameBytes(t), at); return o; } });
const NAME_HELP = 'Letters, digits, spaces and the usual punctuation';
export const patchName = nameAt(NAME_AT).get, putName = nameAt(NAME_AT).set;
export const multiName = nameAt(MULTI_NAME_AT).get;

// ------------------------------------------------------------------ parameters
/** The unit compares the seven bits of a control change with the lowest value of the pair: it refuses the lower ones (Fine under -72), so these go with the whole sound too. */
/** Sounds whose low bits were changed here: a control change carries only the upper seven bits, so the whole sound goes out. */
const lows = new WeakMap();
const noteLow = (d) => lows.set(d, true);
const takeLow = (d) => lows.delete(d);

/** A row of the tables as a parameter. at: where the patch starts in the data; whole(d): the message with all of it; channel(ctx, part). */
function toParam([byte, unitName, section, group, label, type, address, help, row], { at = 0, part, prefix = 'p', whole, channel }) {
  const { fine, ...spec } = type, o = at + byte;
  const p = { key: `${prefix}${hex(byte)}`, offset: o, section: part === undefined ? section : `${prefix}_${section}`, group, label, unitName, ...(help ? { help } : {}), ...(row ? { row } : {}), ...spec };
  if (fine) {
    p.get = (d) => (d[o] << 1) | ((d[o + 1] >> 6) & 1);
    p.set = (d, v) => { const low = (v & 1) << 6; if ((d[o + 1] & 0x40) !== low) noteLow(d); d[o] = v >> 1; d[o + 1] = low; };
  }
  const all = (d, ctx) => { takeLow(d); return Object.assign(whole(d, ctx), { sendKey: `whole:${whole.key}` }); };
  const kind = address?.[0], n = address?.slice(1);
  if (!address) p.send = (_v, ctx, d) => all(d, ctx);
  else if (kind === 'n') { const [a, b] = n.split('.').map(Number); p.send = (_v, ctx, d) => nrpn(channel(ctx, part), a, b, d[o]); }
  else p.send = (_v, ctx, d) => (fine && (lows.has(d) || d[o] < (spec.min ?? 0)) ? all(d, ctx) : [[0xb0 | channel(ctx, part), Number(n), d[o]]]);
  if (byte === REVTYPE) Object.assign(p, { set: (d, v) => { d[o] = v; d[at + REVSIZE] = SIZE_OF_REVERB[v]; }, get: (d) => d[o], relayout: true });
  return p;
}
const SECTIONS = [['osc', 'Oscillators'], ['mix', 'Mixer and filter'], ['env', 'Envelopes'], ['lfo', 'LFOs'], ['mod', 'Modulation'], ['voice', 'Voice and arpeggiator'], ['fx', 'Effects']];

/** What a single value of the unit changes: 'c14' / 'n3.5' -> {byte} (low: the lowest bit of a pair). */
function controllerMap(rows) {
  const m = new Map();
  for (const [byte, , , , , , address] of rows) {
    if (!address) continue;
    if (address[0] === 'w') { const n = Number(address.slice(1)); m.set(`c${n}`, { byte }); m.set(`c${n + 32}`, { byte: byte + 1, low: true }); } else m.set(address, { byte });
  }
  return m;
}
/** A reader of CC and NRPN: (raw) -> ['c14', value] or null. */
function listener() {
  let a = -1, b = -1;
  return (raw) => {
    if ((raw[0] & 0xf0) !== 0xb0) return null;
    const [, c, v] = raw;
    if (c === 99) { a = v; return null; }
    if (c === 98) { b = v; return null; }
    if (c === 6) return a < 0 || b < 0 ? null : [`n${a}.${b}`, v];
    return [`c${c}`, v];
  };
}

// ------------------------------------------------------------------ waves: 128 harmonics a part <-> 256 samples
const FULL = 32768, SIN = range(256).map((i) => Math.sin((2 * Math.PI * i) / 256));
const s14 = (hi, lo) => { const v = (hi << 7) | lo; return v > 8191 ? v - 16384 : v; };
const word = (v) => { const x = Math.max(-8192, Math.min(8191, Math.round(v))) & 0x3fff; return [x >> 7, x & 0x7f]; };
/** The 514 bytes of a part (the mean, then cosine and sine of harmonic 1 to 128) as 256 samples; the unit fills them from the end. */
export function partToFrame(d) {
  const f = new Float64Array(256).fill((s14(d[0], d[1]) * 4) / FULL);
  for (let h = 1; h <= 128; h++) {
    const k = 4 * h - 2, a = (s14(d[k], d[k + 1]) * 4) / FULL, b = (s14(d[k + 2], d[k + 3]) * 4) / FULL;
    if (a || b) for (let i = 0; i < 256; i++) f[255 - i] += a * SIN[(h * i + 64) & 255] + b * SIN[(h * i) & 255];
  }
  return Float32Array.from(f);
}
export function frameToPart(f) {
  const out = [], unit = FULL / 4;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += f[i];
  out.push(...word((sum / 256) * unit));
  for (let h = 1; h <= 128; h++) {
    let a = 0, b = 0;
    for (let i = 0; i < 256; i++) { const x = f[255 - i]; a += x * SIN[(h * i + 64) & 255]; b += x * SIN[(h * i) & 255]; }
    const scale = (h === 128 ? 1 : 2) / 256;
    out.push(...word(a * scale * unit), ...word(h === 128 ? 0 : b * scale * unit));
  }
  return out;
}
const WAVE_CHARS = `${ALNUM}._-*+#&/()!`;

// ------------------------------------------------------------------ a Peak patch in a Summit and the other way round
/** The same patch for the other instrument, as each system converts it, but the values that both have now are kept. */
export function convertPatch(data, toSummit) {
  const d = Uint8Array.from(data), lost = [];
  if (toSummit) {
    [0x99, 0xa2, 0xaa].forEach((b, i) => { d[0x177 + i] = d[b] ? 1 : 0; d[b] = d[b] || 1; });
    [[0x15e, 0x175], [0x161, 0x176]].forEach(([b, on]) => { d[on] = d[b] ? 1 : 0; if (d[b]) d[b]--; });
    d[0xf8] = 0; d.fill(0, 0x165, 0x175); d[0x166] = 64;
    d.set([64, 127, 0, 60, 0], 0x19d); d.set(d.subarray(NAME_AT, NAME_AT + 16), MULTI_NAME_AT);
    return { data: d, lost };
  }
  [0x99, 0xa2, 0xaa].forEach((b, i) => { if (!d[0x177 + i]) d[b] = 0; });
  [[0x15e, 0x175], [0x161, 0x176]].forEach(([b, on]) => { d[b] = d[on] ? d[b] + 1 : 0; });
  if (d[0x80] === 3) { d[0x80] = [0, 0, 2, 0, 0, 2, 0, 1, 2][d[0x165]] ?? 0; lost.push('Dual filter → its first shape'); }
  if (d[0xf2] > 5) { d[0xf2] = 5; lost.push('Arpeggiator octaves → 6'); }
  if ([0x169, 0x16a, 0x16b, 0x16d, 0x16e, 0x16f, 0x171, 0x172, 0x173].some((b) => d[b])) lost.push('FM settings (the Peak has FM only in the modulation matrix)');
  if (d[0x167]) lost.push('Audio input');
  if (range(16).some((i) => d[0xff + 4 * i] === 37 && d[0xfe + 4 * i] !== 64)) lost.push('Modulation of the frequency separation');
  d.fill(0, 0x165, 0x17a); d[0x166] = 64; d[0xf8] = 0; d.set([64, 127, 0, 60, 0], 0x19d);
  return { data: d, lost };
}

/** The whole definition, and what the tests look at. model: 'peak' or 'summit'. */
export function makeDef(model, { id: ID, name: N, version }) {
  const SUMMIT = model === 'summit', HEAD = HEADS[model];
  const starts = (raw) => !!raw && raw.length > 9 && HEAD.every((b, i) => raw[i] === b);
  /** The type of a whole message of this unit, or null. */
  const kindOf = (raw) => {
    if (!starts(raw) || raw[raw.length - 1] !== 0xf7) return null;
    const t = raw[8];
    if (t === 6) return raw.length === DATA + 2 + WAVE_DATA + 1 ? t : null;
    if (t === 7) return raw.length === DATA + 1 + WAVE_NAME + 1 ? t : null;
    return SIZES[t] !== undefined && raw.length === DATA + SIZES[t] + 1 && (SUMMIT || !MULTI_TYPES.has(t)) ? t : null;
  };
  const msg = (type, { flag = 0, bank = 0, slot = 0, data = [] } = {}) => [...HEAD, type, 0, 0, flag, bank, slot, ...u7(data), 0xf7];
  const clean = (d) => { const o = Uint8Array.from(d); for (const at of o.length === MSIZE ? [NAME_AT, MULTI_NAME_AT, PSIZE + NAME_AT] : [NAME_AT]) o.set(nameBytes(String.fromCharCode(...o.subarray(at, at + 16))), at); return o; };
  const M = {
    patch: (d) => msg(0, { data: clean(d) }), store: (bank, slot, d) => msg(1, { bank, slot, data: clean(d) }), multi: (d) => msg(2, { data: clean(d) }), storeMulti: (bank, slot, d) => msg(3, { bank, slot, data: clean(d) }), global: (d) => msg(4, { data: d }),
    wave: (n, part, d) => msg(6, { data: [n, part, ...d] }), waveName: (n, t) => msg(7, { data: [n, ...nameBytes(t, WAVE_NAME)] }), keepWave: (n) => msg(0x49, { flag: n }),
    askPatch: () => msg(0x40), askStored: (bank, slot) => msg(0x41, { bank, slot }), askMulti: () => msg(0x42), askStoredMulti: (bank, slot) => msg(0x43, { bank, slot }), askGlobal: () => msg(0x44), askWave: (n, part) => msg(0x46, { flag: n, bank: part }), askWaveName: (n) => msg(0x47, { flag: 0x40 + n }),
    askTuning: (n) => [0xf0, 0x7e, 0x00, 0x08, 0x00, n, 0xf7],
  };
  const patchOf = (raw) => Uint8Array.from(raw.slice(DATA, DATA + PSIZE)), multiOf = (raw) => Uint8Array.from(raw.slice(DATA, DATA + MSIZE)), globalOf = (raw) => Uint8Array.from(raw.slice(DATA, DATA + GSIZE));

  // ---------------------------------------------------------------- channels
  const settingsOf = (ctx) => (ctx?.data?.global && ctx.loaded?.has?.('global') ? ctx.data.global : null);
  const channelOf = (ctx) => (settingsOf(ctx) ? settingsOf(ctx)[CHANNEL] & 15 : ctx?.channel ?? 0);
  const partChannel = (ctx, part) => (settingsOf(ctx) ? settingsOf(ctx)[CHANNEL_OF_PART[part]] & 15 : part + 1);
  const select = (ch, bank, i) => [[0xb0 | ch, 32, bank], [0xc0 | ch, i]];

  // ---------------------------------------------------------------- the patch
  const ROWS = rowsOf(SUMMIT), CONTROLS = controllerMap(ROWS);
  const held = (prefix, at, extra = new Set()) => {
    const known = new Set([...ROWS.map((r) => r[0]), ...ROWS.filter((r) => r[5].fine).map((r) => r[0] + 1), ...range(16, NAME_AT), ...extra]);
    return range(PSIZE).filter((b) => !known.has(b)).map((b) => ({ key: `${prefix}r${hex(b)}`, offset: at + b, group: RESERVED, label: HELD[b] ?? `Byte ${hex(b).toUpperCase()}`, min: 0, max: 127, readOnly: true, hidden: true, generator: false, send: () => null }));
  };
  /** The unit sets the size of the reverb from its type each time it takes a whole sound: the size follows as a single value. */
  const sizeOf = (d, at, channel) => (d[at + REVSIZE] === SIZE_OF_REVERB[d[at + REVTYPE]] ? [] : nrpn(channel, 0, 104, d[at + REVSIZE]));
  const wholePatch = Object.assign((d, ctx) => [M.patch(d), ...sizeOf(d, 0, channelOf(ctx))], { key: 'patch' });
  const PARAMS = [...ROWS.map((r) => toParam(r, { whole: wholePatch, channel: channelOf })), ...held('', 0).map((p) => ({ ...p, section: 'voice' }))];
  function initPatch() {
    const d = new Uint8Array(PSIZE), put = (o) => { for (const [b, v] of Object.entries(o)) d[b] = v; };
    for (const [byte, , , , , type] of ROWS) {
      const mid = type.fine ? 128 : 64, zero = type.format && type.min <= mid && type.max >= mid && /^[+-]?0(\.0)?( st| ct)?$|^Off$/.test(type.format(mid));
      const v = zero ? mid : type.options ? type.options[0][0] : type.min;
      if (type.fine) { d[byte] = v >> 1; d[byte + 1] = (v & 1) << 6; } else d[byte] = v;
    }
    for (const b of [0x30, 0x45, 0x5a]) put({ [b]: 64, [b + 8]: 2, [b + 16]: 64, [b + 18]: 76 });
    put({ 0x22: 3, 0x24: 25, 0x27: 60, 0x2d: 127, 0x6f: 127, 0x70: 64, 0x79: 64, 0x7a: 127, 0x7b: 127, 0x7c: 127, 0x7f: 1, 0x81: 127, 0x83: 127, 0x84: 64, 0x88: 1 });
    [0x92, 0x9b, 0xa3].forEach((b, i) => put({ [b]: 2, [b + 1]: 80, [b + 2]: i ? 40 : 127, [b + 3]: 40, [b + 5]: 1 }));
    put({ 0xac: 64, 0xae: 16, 0xb4: 1, 0xba: 64, 0xbc: 16, 0xc2: 1, 0xcd: 64, 0xcf: 127, 0xd1: 7, 0xd2: 64, 0xd3: 85, 0xd5: 32, 0xda: 1, 0xdb: 90, 0xdc: 50, 0xde: 64, 0xdf: 64, 0xe0: 4, 0xe1: 74, 0xe3: 40, 0xe6: 1, 0xe7: 20, 0xe8: 64, 0xea: 90, 0xed: 60, 0xee: 0, 0xef: 3, 0xf3: 64, 0xf4: 50 });
    put({ 0x15d: 64, 0x15e: 16, 0x160: 64, 0x161: 16, 0x166: 64, 0x17d: 100, 0x19d: 64, 0x19e: 127, 0x1a0: 60 });
    if (SUMMIT) put({ 0x14: 1, 0x99: 127, 0xa2: 127, 0xaa: 127 }); else put({ 0x15e: 0, 0x161: 0 });
    d.set(nameBytes('Init'), NAME_AT); d.set(nameBytes('Init'), MULTI_NAME_AT);
    return d;
  }
  /** A single value from the panel, as the unit puts it into its sound. */
  const applyControl = (d, [what, v], at = 0) => {
    const x = CONTROLS.get(what);
    if (!x) return false;
    d[at + x.byte] = x.low ? v & 0x40 : v;
    if (x.byte === REVTYPE) d[at + REVSIZE] = SIZE_OF_REVERB[v] ?? d[at + REVSIZE];
    return true;
  };

  // ---------------------------------------------------------------- the settings
  const GROWS = globalsOf(SUMMIT);
  const wholeGlobal = Object.assign((d) => M.global(d), { key: 'global' });
  const START = { 6: 'patch', ...(SUMMIT ? { 4: 'multi' } : {}) };
  const gKnown = new Set([...GROWS.map((r) => r[0]), ...Object.keys(START).flatMap((b) => [Number(b), Number(b) + 1])]);
  /** A stored value that no menu text of the systems we read belongs to: shown as it is, and Store settings keeps it. */
  const unknownIn = (options, v) => (v === undefined || options.some(([x]) => x === v) ? {} : { options: [...options, [v, `Unknown (${v})`]] });
  const G_PARAMS = [
    ...GROWS.map(([byte, unitName, group, label, spec, help]) => ({ key: `g${hex(byte)}`, offset: byte, group, label, unitName, ...(help ? { help } : {}), ...(spec.options ? { control: 'list' } : {}), ...spec, ...(unitName === 'MidiLocal' ? { dynamic: (d) => unknownIn(spec.options, d[byte]) } : {}), send: () => null })),
    ...Object.entries(START).map(([b, object]) => {
      const at = Number(b);
      return { key: `start_${object}`, offset: at, size: 2, group: 'At power on', label: object === 'patch' ? 'Patch' : 'Multi', ...programList({ object, count: 512, label: (v) => slotName((v >> 7) + 1, v & 127), slot: (v) => [(v >> 7) + 1, v & 127] }), get: (d) => ((d[at] - 1) & 3) * 128 + d[at + 1], set: (d, v) => { d[at] = (v >> 7) + 1; d[at + 1] = v & 0x7f; }, send: () => null };
    }),
    ...range(GSIZE).filter((b) => !gKnown.has(b)).map((b) => ({ key: `gr${hex(b)}`, offset: b, group: RESERVED, label: `Byte ${hex(b).toUpperCase()}`, min: 0, max: 127, readOnly: true, hidden: true, send: () => null })),
  ];
  function initGlobal() {
    const d = new Uint8Array(GSIZE);
    for (const [b, v] of Object.entries({ 6: 1, 0x0c: 0, 0x0d: 64, 0x0e: 64, 0x0f: 64, 0x10: 64, 0x12: 1, 0x13: 1, 0x14: 3, 0x15: 3, 0x1a: 64, 0x1e: 1, 0x1f: 2, ...(SUMMIT ? { 4: 1, 0x1c: 64, 0x21: 1, 0x24: 1, 0x25: 1, 0x26: 1, 0x27: 5, 0x28: 2, 0x29: 127, 0x2a: 127, 0x2b: 1, 0x2c: 2 } : {}) })) d[b] = v;
    return d;
  }

  // ---------------------------------------------------------------- the multi (Summit)
  // the unit puts the mode and the part of its buttons back over single values (NRPN 25.51) and takes them only with a whole multi
  const wholeMulti = Object.assign((d, ctx) => [M.multi(d), ...[0, 1].flatMap((part) => sizeOf(d, PSIZE * part, partChannel(ctx, part)))], { key: 'multi' });
  const MULTI_PARAMS = !SUMMIT ? [] : [
    ...MULTI_ROWS.flatMap(([byte, unitName, group, label, type, address, only]) => (only === 0 ? [0] : [0, 1]).map((part) => ({ ...toParam([byte, unitName, 'multi', group === 'Part' ? `Part ${'AB'[part]}` : group, label, type, address], { at: PSIZE * part, whole: wholeMulti, channel: (ctx) => partChannel(ctx, part), prefix: 'ab'[part] }), ...(byte === 0x19f || byte === 0x1a1 ? { send: (_v, ctx, d) => wholeSend(wholeMulti, d, ctx) } : {}) }))),
    ...[0, 1].flatMap((part) => [...ROWS.map((r) => toParam(r, { at: PSIZE * part, part, prefix: 'ab'[part], whole: wholeMulti, channel: partChannel })),
      ...held('ab'[part], PSIZE * part, new Set([...MULTI_ROWS.filter((r) => r[6] !== 0 || !part).map((r) => r[0]), ...(part ? [] : range(16, MULTI_NAME_AT))])).map((p) => ({ ...p, section: 'multi' }))]),
  ];
  const initMulti = () => { const d = new Uint8Array(MSIZE), p = initPatch(); d.set(p); d.set(p, PSIZE); d.set(nameBytes('Init'), MULTI_NAME_AT); return d; };
  const partIn = (d, part) => d.slice(PSIZE * part, PSIZE * (part + 1));
  /** The multi with a patch in one part; what belongs to the multi stays. */
  const putPart = (d, part, patch) => { const o = Uint8Array.from(d), at = PSIZE * part, keep = o.slice(at + MULTI_NAME_AT, at + 0x1a2); o.set(patch, at); o.set(keep, at + MULTI_NAME_AT); return o; };

  // ---------------------------------------------------------------- user waves
  const waveFrom = (parts, name) => ({ name: name || 'User wave', frameLength: 256, frames: parts.map(partToFrame) });
  const waveMsgs = (table, n) => [...table.frames.map((f, part) => M.wave(n, part, frameToPart(f))), M.waveName(n, table.name), M.keepWave(n)];
  async function readWave(api, n) {
    const parts = [];
    for (let p = 0; p < PARTS; p++) parts.push(await api.request(M.askWave(n, p), (raw) => kindOf(raw) === 6 && raw[DATA] === n && raw[DATA + 1] === p, (raw) => Array.from(raw.slice(DATA + 2, DATA + 2 + WAVE_DATA))));
    const name = await api.request(M.askWaveName(n), (raw) => kindOf(raw) === 7 && (raw[DATA] & 0x3f) === n, (raw) => text(raw.slice(DATA + 1, DATA + 1 + WAVE_NAME)));
    return { parts, name };
  }
  const asker = (g) => ({ request: async (bytes, match, take) => { const r = await g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => match(raw), timeout: 3000 }); return take(Uint8Array.from(r.raw ?? r)); } });
  /** The complete user waves in a list of messages. */
  function wavesIn(msgs) {
    const at = new Map();
    for (const m of msgs) {
      const k = kindOf(m);
      if (k !== 6 && k !== 7) continue;
      const n = m[DATA] & 0x3f, w = at.get(n) ?? { n, parts: [], name: '' };
      if (k === 6 && m[DATA + 1] < PARTS) w.parts[m[DATA + 1]] = Array.from(m.slice(DATA + 2, DATA + 2 + WAVE_DATA)); else if (k === 7) w.name = text(m.slice(DATA + 1, DATA + 1 + WAVE_NAME));
      at.set(n, w);
    }
    return [...at.values()].filter((w) => w.n < WAVES && range(PARTS).every((p) => w.parts[p]));
  }
  const wavetables = {
    page: 'User waves', frameLength: 256, frames: PARTS, depth: 16, float: false, rate: null, names: { length: WAVE_NAME, chars: WAVE_CHARS }, needs: 'sysex',
    note: 'The 10 user waves of the oscillators (More waves: User 1-10). Shape goes through the five parts. Send keeps the wave in the unit.',
    slots: (g) => range(WAVES).map((n) => { const t = g?.slotNames?.userwave?.get(`0:${n}`); return { id: n, label: t ? `User ${n + 1}: ${t}` : `User ${n + 1}` }; }),
    toDevice: (table, { slot = 0 } = {}) => waveMsgs(table, Number(slot)),
    fromDevice: (msgs) => { const [w] = wavesIn(msgs); return w ? waveFrom(w.parts, w.name) : null; },
    async read(g, slot = 0) { const w = await readWave(asker(g), Number(slot)); g.setSlotName?.('userwave', 0, Number(slot), w.name); return waveFrom(w.parts, w.name); },
    async send(g, table, slot = 0) { for (const m of waveMsgs(table, Number(slot))) await g.client.send(Uint8Array.from(m)); g.setSlotName?.('userwave', 0, Number(slot), table.name); },
    files: [{
      ext: '.syx', label: `${N} user wave (SysEx)`,
      read(buf) { const list = wavesIn(splitSysex(buf instanceof Uint8Array ? buf : new Uint8Array(buf))); if (!list.length) throw new Error(`No ${N} user wave in this file.`); return list.map((w) => waveFrom(w.parts, w.name)); },
      write: (table, { slot = 0 } = {}) => Uint8Array.from(waveMsgs(table, Number(slot) || 0).flat()),
    }],
  };

  // ---------------------------------------------------------------- tuning tables
  const isTable = (raw) => isBulk(raw) && raw[2] === 0 && raw[5] >= 1 && raw[5] <= 16;
  const tableMsg = (d) => { const o = Uint8Array.from(d); if (o[0] < 1 || o[0] > 16) o[0] = 1; return tuningFrame(o); };
  /** One key: MIDI Tuning Standard, single note change. The unit takes one key a message, and eight bits below a semitone. */
  const keyMsg = (d, k) => { const v = Math.min(keyPitch(d, k), 0x1fffc0); return [0xf0, 0x7f, 0x00, 0x08, 0x02, d[0], 1, k, v >> 14, (v >> 7) & 0x7f, v & 0x40, 0xf7]; };
  const held8 = (d) => { const o = Uint8Array.from(d); for (let k = 0; k < 128; k++) setKeyPitch(o, k, keyPitch(o, k) & ~0x3f); return o; };
  const OB = 'oberheim-ob6';
  const readTable = (api, n) => api.request(M.askTuning(n), (raw) => isTable(raw) && raw[5] === n, (raw) => decodeTuning(raw).data);
  const tuningObj = {
    key: 'tuning', page: 'Tuning', icon: '♯', label: 'Tuning table', size: TUNING_SIZE, init: tuningInit, needs: 'sysex', cols: 4, name: tuningName,
    nameField: { length: 16, help: 'The name goes with the tuning when it is saved here. The unit does not keep it', get: tuningName, set: (d, t) => setTuningName(Uint8Array.from(d), t) },
    params: [{ ...TUNING_PARAMS[0], label: 'Table', group: 'Table', options: range(16, 1).map((i) => [i, `Table ${i}`]), send: () => null, help: 'The table of the unit that the keys below go to' }, ...TUNING_PARAMS.slice(1).map((p, k) => ({ ...p, send: (_v, _ctx, d) => [keyMsg(d, k)] }))],
    layout: [{ group: 'Table' }, ...TUNING_LAYOUT.slice(1)],
    note: 'A patch uses a table with Tuning table on its Oscillators tab. The unit loses changes at power off: press Save on a tuning page of its Settings menu to keep them.',
    request: (ctx) => { const n = ctx?.data?.tuning?.[0]; return M.askTuning(n >= 1 && n <= 16 ? n : 1); }, match: isTable, decode: (raw) => decodeTuning(raw).data,
    sendAll: { label: 'Send the table', title: 'Sends all 128 keys into the table chosen above. Lost at power off', memory: true, needs: 'sysex', build: (d) => tableMsg(d) },
    toSyx: (d) => tableMsg(d), fromSyx: (msgs) => { const m = msgs.find(isBulk); return m ? decodeTuning(m).data : null; },
    actions: TUNING_PRESETS.map(([label, title, make]) => ({ label, title, run: (api) => { const slot = api.data[0], d = make(api.data); d[0] = slot; api.setData(d); } })),
    slots: {
      label: 'Tables', banks: [[1, 'Tables']], count: () => 16, slotLabel: (_b, i) => `Table ${i + 1}`, name: tuningName, note: 'Store puts the table into the unit until power off.',
      fetch: (api, _b, i) => readTable(api, i + 1),
      store: (_b, i, _ctx, d) => { const o = Uint8Array.from(d); o[0] = i + 1; return tableMsg(o); },
      stored: async (api, _b, i, d) => { const a = held8(await readTable(api, i + 1)), b = held8(d); return range(128).every((k) => keyPitch(a, k) === keyPitch(b, k)); },
    },
    patchKinds: ['tuning', 'microtuning', 'microtune-oct', 'microtune-full', 'temperament'],
    toCommon: (d) => { const c = tuningToCommon(d); return { ...c, extra: { ...c.extra, family: 'novation-peak', model: ID } }; },
    fromCommon: (c, base) => tuningFromCommon(c?.extra?.family === 'novation-peak' && c.extra.tuning ? { ...c, extra: { ...c.extra, family: OB } } : c, base || tuningInit()),
  };

  // ---------------------------------------------------------------- demo mode: a unit in memory
  function simulator() {
    const names = ['Round lead', 'Wide strings', 'Deep bass', 'Glass keys', 'Slow sweep', 'Noise wind', 'Pulse pad', 'Bright pluck'];
    const make = (i) => {
      const d = initPatch();
      Object.assign(d, { 0x38: i % 4, 0x4d: (i * 3) % 4, 0x71: (i * 37) % 128, 0x73: (i * 11) % 100, 0x83: 40 + ((i * 29) % 88), 0x82: (i * 17) % 90, 0x8a: 64 + ((i * 13) % 60), 0x92: (i * 5) % 70, 0x95: 20 + ((i * 7) % 90), 0xc7: (i * 3) % 30, 0xd9: (i * 19) % 90, 0xe5: (i * 23) % 80, 0x12: i % 15, 0x13: i % 10 });
      return putName(d, `${names[i % 8]} ${i + 1}`);
    };
    const mem = range(512).map(make);
    const makeMulti = (i) => { const d = initMulti(); d.set(putPart(putPart(d, 0, mem[i]), 1, mem[(i * 7 + 3) % 512])); d[0x19f] = i % 3; d.set(nameBytes(`${names[(i + 3) % 8]} split ${i + 1}`), MULTI_NAME_AT); return d; };
    const wave = (n) => range(PARTS).map((p) => frameToPart(Float32Array.from({ length: 256 }, (_, i) => 0.6 * SIN[i] + (0.05 * (p + 1)) * SIN[((n + 2) * i) & 255])));
    const st = { bank: 1, mem, edit: make(0), multis: SUMMIT ? range(512).map(makeMulti) : [], multi: SUMMIT ? makeMulti(0) : null, global: initGlobal(), waves: range(WAVES).map((n) => ({ parts: wave(n), name: `Wave ${n + 1}` })), tables: range(17).map((i) => { const d = tuningInit(); d[0] = i; return setTuningName(d, `Peak Table ${String(i).padStart(2, '0')}`); }), kept: [] };
    const hear = [listener(), listener(), listener()], at = (m) => (m[12] - 1) * 128 + m[13];
    return {
      state: st,
      handle(m) {
        const s = m[0] & 0xf0, ch = m[0] & 15;
        if (s === 0xb0 || s === 0xc0) {
          const where = [st.global[CHANNEL], ...(SUMMIT ? CHANNEL_OF_PART.map((b) => st.global[b]) : [])].indexOf(ch);
          if (where < 0) return [];
          if (s === 0xc0) { const p = st.mem[(st.bank - 1) * 128 + m[1]]; if (!where) st.edit = Uint8Array.from(p); else st.multi = putPart(st.multi, where - 1, p); return []; }
          if (m[1] === 32) { if (m[2] >= 1 && m[2] <= 4) st.bank = m[2]; return []; }
          const x = hear[where](m);
          if (!x) return [];
          if (where) { const own = MULTI_ROWS.find((r) => r[5] === x[0]); if (own) st.multi[PSIZE * (where - 1) + own[0]] = x[1]; else applyControl(st.multi, x, PSIZE * (where - 1)); } else applyControl(st.edit, x);
          return [];
        }
        if (m[0] === 0xf0 && m[1] === 0x7e && m[3] === 0x08 && m[4] === 0x00) return m[2] === 0 && m[5] < 17 ? [tuningFrame(st.tables[m[5]])] : [];
        if (isBulk(m) && m[2] === 0 && m[5] < 17) { st.tables[m[5]] = held8(decodeTuning(m).data); return []; }
        if (m[0] === 0xf0 && m[1] === 0x7f && m[2] === 0 && m[3] === 0x08 && m[4] === 0x02 && m[5] < 17 && m[6] === 1) { setKeyPitch(st.tables[m[5]], m[7], ((m[8] << 14) | (m[9] << 7) | m[10]) & ~0x3f); return []; }
        if (!starts(m)) return m[0] === 0xf0 && m[1] !== 0x7e ? null : [];
        const k = kindOf(m), ok = m[12] >= 1 && m[12] <= 4;
        if (k === 0x40) return [M.patch(st.edit)];
        if (k === 0x42) return [M.multi(st.multi)];
        if (k === 0x44) return [M.global(st.global)];
        if (k === 0x41) return ok ? [msg(1, { bank: m[12], slot: m[13], data: st.mem[at(m)] })] : [];
        if (k === 0x43) return ok ? [msg(3, { bank: m[12], slot: m[13], data: st.multis[at(m)] })] : [];
        if (k === 0x46) return m[11] < WAVES && m[12] < PARTS ? [M.wave(m[11], m[12], st.waves[m[11]].parts[m[12]])] : [];
        if (k === 0x47) { const n = m[11] - 0x40; return n >= 0 && n < WAVES ? [msg(7, { data: [m[11], ...nameBytes(st.waves[n].name, WAVE_NAME)] })] : []; }
        if (k === 0x00) st.edit = patchOf(m);
        if (k === 0x02) st.multi = multiOf(m);
        if (k === 0x04) st.global = globalOf(m);
        if (k === 0x06 && m[14] < WAVES && m[15] < PARTS) st.waves[m[14]].parts[m[15]] = Array.from(m.slice(16, 16 + WAVE_DATA));
        if (k === 0x07 && m[14] < WAVES) st.waves[m[14]].name = text(m.slice(15, 15 + WAVE_NAME));
        if (k === 0x49) st.kept.push(m[11]);
        if (st.global[PROTECT]) return [];
        if (k === 0x01 && ok) st.mem[at(m)] = patchOf(m);
        if (k === 0x03 && ok) st.multis[at(m)] = multiOf(m);
        return [];
      },
    };
  }

  // ---------------------------------------------------------------- storing: a copy first, a check after
  const readStored = (api, bank, i) => api.request(M.askStored(bank, i), (raw) => kindOf(raw) === 1 && raw[12] === bank && raw[13] === i, patchOf);
  const readMulti = (api, bank, i) => api.request(M.askStoredMulti(bank, i), (raw) => kindOf(raw) === 3 && raw[12] === bank && raw[13] === i, multiOf);
  const kept = { saved: new Set(), last: null };
  /** What a message replaces in the memory: {key, what, read(api) -> messages}. */
  function target(m) {
    const k = kindOf(m), bank = m[12], i = m[13];
    if (k === 1) return { key: `p${bank}.${i}`, what: `patch ${slotName(bank, i)}`, read: async (api) => [M.store(bank, i, await readStored(api, bank, i))] };
    if (k === 3) return { key: `m${bank}.${i}`, what: `multi ${slotName(bank, i)}`, read: async (api) => [M.storeMulti(bank, i, await readMulti(api, bank, i))] };
    if (k === 4) return { key: 'settings', what: 'the settings', read: async (api) => [M.global(await api.request(M.askGlobal(), (raw) => kindOf(raw) === 4, globalOf))] };
    if ((k === 6 || k === 7) && m[DATA] < WAVES) { const n = m[DATA]; return { key: `w${n}`, what: `user wave ${n + 1}`, read: async (api) => { const w = await readWave(api, n); return [...w.parts.map((d, p) => M.wave(n, p, d)), M.waveName(n, w.name), M.keepWave(n)]; } }; }
    return null;
  }
  /** def.beforeWrite: what these messages replace goes into the Branch Library first. */
  async function beforeWrite(api, msgs, { dumpAsked } = {}) {
    const at = [...new Map(msgs.map(target).filter(Boolean).map((t) => [t.key, t])).values()];
    if (!at.length) return true;
    if (settingsOf(api.ctx)?.[PROTECT] && at.some((t) => /^[pm]/.test(t.key))) { api.toast(`Protect of the ${N} is on, so it stores nothing. Switch it off on the Settings page and store the settings.`, 'bad', 10000); return false; }
    const old = [];
    try {
      if (at.length < 4) for (const t of at) old.push({ ...t, msgs: await t.read(api) });
      else {
        const got = await startTransfer(api.g, { title: `Copying ${at.length} memories first`, direction: 'read', done: () => null, stopped: 'Stopped. Nothing was stored.', run: async (io) => {
          const ask = { request: async (bytes, match, take) => { for (let n = 0; n < 3; n++) { const w = io.waitFor(match, 3000); io.send(bytes); const raw = await w; if (raw) return take(raw); } throw new Error('No answer.'); } };
          for (const [k, t] of at.entries()) { if (io.signal?.aborted) return false; io.progress(k, at.length, t.what); old.push({ ...t, msgs: await t.read(ask) }); }
          return true;
        } });
        if (!got) return false;
      }
    } catch (err) {
      if (err?.cancelled) throw err;
      if (!(await api.confirm('Store without a copy?', `The editor could not read what this replaces: ${err?.message || err} What is there will be lost.`, 'Store without a copy', true))) return false;
    }
    kept.last = old.length ? old.flatMap((x) => x.msgs) : null;
    const fresh = dumpAsked ? [] : old.filter((x) => !kept.saved.has(x.key));
    if (fresh.length && api.g?.host?.library?.put) {
      const what = fresh.length > 1 ? `${fresh.length} memories` : fresh[0].what;
      try {
        await api.g.host.library.put({ device: api.g.entry.id, name: `Backup of ${what} before a store`, bytes: Uint8Array.from(fresh.flatMap((x) => x.msgs).flat()), kind: 'sysex', notes: `${N}, ${new Date().toLocaleString()}: what the unit held before it was replaced.` });
        for (const x of fresh) kept.saved.add(x.key);
        api.g.emit?.('library');
      } catch (err) { api.g.error?.(err, 'Keeping a copy in the Branch Library'); }
    }
    return true;
  }
  const putBack = {
    label: 'Put back', title: 'Stores again what the last store replaced', available: () => !!kept.last,
    run: async (api) => {
      const back = kept.last;
      if (!back || !(await api.confirm('Put back', 'Store again what the last store replaced?', 'Put back'))) return false;
      for (const m of back) await api.g.client.send(m);
      kept.last = null;
      api.toast('What was there before the last store is back.', 'good');
      api.g.emit?.('refresh');
      return false;
    },
  };

  // ---------------------------------------------------------------- the pages
  const TR = peakTranslator(PARAMS, { id: ID, summit: SUMMIT, initPatch, patchName, putName, convertPatch });
  const labelOf = (raw) => ({ 0: () => 'Patch that plays', 1: () => (raw[12] ? `Patch ${slotName(raw[12], raw[13])}` : 'Patch'), 2: () => 'Multi that plays', 3: () => (raw[12] ? `Multi ${slotName(raw[12], raw[13])}` : 'Multi'), 4: () => 'Settings', 6: () => `User wave ${raw[DATA] + 1}, part ${raw[DATA + 1] + 1}`, 7: () => `Name of user wave ${(raw[DATA] & 0x3f) + 1}` }[kindOf(raw)]?.() ?? null);
  const isPatch = (raw) => [0, 1].includes(kindOf(raw)), isMulti = (raw) => [2, 3].includes(kindOf(raw));
  const groupsOf = (ps) => [...new Set(ps.map((p) => p.group))].filter((g) => g !== RESERVED);
  const MATRICES = ['Modulation matrix', 'Effects matrix'];
  const layoutOf = (ps) => [...groupsOf(ps).map((group) => {
    if (!MATRICES.includes(group)) return { group };
    const own = ps.filter((p) => p.group === group);
    return { group, wide: true, rows: range(group === MATRICES[0] ? 16 : 4).map((i) => ({ label: `Slot ${i + 1}`, keys: own.filter((p) => p.row === String(i + 1)).map((p) => p.key) })) };
  }), { group: RESERVED }];
  const MATRIX_NOTE = { note: 'Source A times source B times Depth is added to the destination.' };
  const groupInfo = { [MATRICES[0]]: MATRIX_NOTE, [MATRICES[1]]: MATRIX_NOTE, 'Panel knobs': { note: 'What some knobs of the panel set. No effect on the sound.' }, Animate: { envelope: false } };
  const hearPatch = listener(), hearMulti = [listener(), listener()];
  const slotsFor = (what, { fetch, store, recall, read, name }) => ({
    label: `${what[0].toUpperCase()}${what.slice(1)}`, banks: BANKS.map((b, i) => [i + 1, `Bank ${b}`]), count: () => 128, slotLabel: slotName, note: 'Store needs Protect off.', name, recall, fetch, store,
    fetchName: async (api, bank, i) => name(await read(api, bank, i)), // fetch also plays what it read
    stored: async (api, bank, i, d) => { const now = await read(api, bank, i), want = clean(d); return now.every((x, k) => x === (want[k] & 0x7f)); },
  });
  const patchObj = {
    key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: PSIZE, autoLoad: true, init: initPatch, params: PARAMS, cols: 3, name: patchName,
    nameField: { length: 16, get: patchName, set: putName, send: (d, ctx) => wholeSend(wholePatch, d, ctx), help: NAME_HELP },
    sections: SECTIONS.map(([key, label]) => ({ key, label })), layout: layoutOf(PARAMS), groupInfo,
    note: SUMMIT ? 'The patch of Single mode. Changes are heard at once and are not stored: use Store on a patch to keep them.' : 'Changes are heard at once and are not stored: use Store on a patch to keep them.',
    request: () => M.askPatch(), match: (raw) => kindOf(raw) === 0, decode: patchOf,
    sendAll: { label: `Send to the ${N}`, title: 'Send the whole patch to the edit buffer (heard at once, not stored)', memory: false, build: (d, ctx) => wholePatch(d, ctx) },
    toSyx: (d) => M.patch(d), fromSyx: (msgs) => { const m = msgs.find(isPatch); return m ? patchOf(m) : null; },
    receive: (raw, d, ctx) => {
      if (kindOf(raw) === 0) return patchOf(raw);
      if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== channelOf(ctx)) return null;
      const x = hearPatch(raw), o = Uint8Array.from(d);
      return x && applyControl(o, x) ? o : null;
    },
    actions: [{ label: 'Init', title: 'Start from a basic sound (not sent until you change something or press Send)', run: (api) => api.setData(initPatch()) }, putBack],
    slots: { ...slotsFor('patches', { name: patchName, read: readStored, recall: (bank, i, ctx) => select(channelOf(ctx), bank, i), fetch: async (api, bank, i) => { const d = await readStored(api, bank, i); api.send(wholePatch(d, api.ctx)); return d; }, store: (bank, i, _ctx, d) => M.store(bank, i, d) }) },
    generator: true, category: categoryOf, setCategory: setCategoryOf,
    toCommon: (d) => TR.toCommon(d), fromCommon: (c, base) => TR.fromCommon(c, base),
  };
  function wholeSend(whole, d, ctx) { takeLow(d); return Object.assign(whole(d, ctx), { sendKey: `whole:${whole.key}` }); }
  const MULTI_SECTIONS = [{ key: 'multi', label: 'Multi' }, ...['a', 'b'].flatMap((x) => SECTIONS.map(([key, label]) => ({ key: `${x}_${key}`, label: `${x.toUpperCase()}: ${label}` })))];
  const nameBox = (label, at) => ({ label, length: 16, ...nameAt(at), send: (d, ctx) => wholeSend(wholeMulti, d, ctx), help: NAME_HELP });
  const multiObj = {
    key: 'multi', page: 'Multi', icon: '▤', label: 'Multi', size: MSIZE, init: initMulti, params: MULTI_PARAMS, cols: 3, name: multiName,
    nameField: [nameBox('Name', MULTI_NAME_AT), nameBox('Part A', NAME_AT), nameBox('Part B', PSIZE + NAME_AT)],
    sections: MULTI_SECTIONS, groupInfo: { ...groupInfo, Multi: { note: 'Layer: both parts play. Split: part A plays below the split point, part B from there up. Dual: the part that the panel has selected plays.' } },
    layout: [...groupsOf(MULTI_PARAMS.filter((p) => p.section === 'multi')).map((group) => ({ group })), ...layoutOf(MULTI_PARAMS.filter((p) => p.section !== 'multi'))].filter((x, i, all) => all.findIndex((y) => y.group === x.group) === i),
    note: 'Heard while the unit is in Multi mode (Multi button). Changes are not stored: use Store on a multi to keep them. A multi holds its own copy of both patches.',
    request: () => M.askMulti(), match: (raw) => kindOf(raw) === 2, decode: multiOf,
    sendAll: { label: `Send to the ${N}`, title: 'Send the whole multi to its edit buffer (not stored)', memory: false, build: (d, ctx) => wholeMulti(d, ctx) },
    toSyx: (d) => M.multi(d), fromSyx: (msgs) => { const m = msgs.find(isMulti); return m ? multiOf(m) : null; },
    receive: (raw, d, ctx) => {
      if (kindOf(raw) === 2) return multiOf(raw);
      if ((raw[0] & 0xf0) !== 0xb0) return null;
      const part = [0, 1].find((p) => partChannel(ctx, p) === (raw[0] & 15));
      if (part === undefined) return null;
      const x = hearMulti[part](raw), o = Uint8Array.from(d);
      if (!x) return null;
      const own = MULTI_ROWS.find((r) => r[5] === x[0]);
      if (own) o[(own[6] === 0 ? 0 : PSIZE * part) + own[0]] = x[1]; else if (!applyControl(o, x, PSIZE * part)) return null;
      return o;
    },
    actions: [
      ...[0, 1].map((part) => ({ label: `Patch to part ${'AB'[part]}`, title: `The patch of the Patch page becomes part ${'AB'[part]} of this multi. Nothing is stored`, sends: true, run: async (api) => { const p = api.ctx?.data?.patch; if (!p) return false; const d = putPart(api.data, part, p); api.setData(d); await api.send(wholeMulti(d, api.ctx)); return true; } })),
      { label: 'Init', title: 'Start from two basic sounds (not sent until you change something or press Send)', run: (api) => api.setData(initMulti()) }, putBack,
    ],
    slots: { ...slotsFor('multis', { name: multiName, read: readMulti, fetch: async (api, bank, i) => { const d = await readMulti(api, bank, i); api.send(wholeMulti(d, api.ctx)); return d; }, store: (bank, i, _ctx, d) => M.storeMulti(bank, i, d) }) },
    category: (d) => categoryOf(d), setCategory: (d, id) => setCategoryOf(d, id),
    toCommon: (d) => {
      const parts = [0, 1].map((p) => TR.toCommon(partIn(d, p)));
      return { ...parts[0], name: multiName(d), extra: { family: 'novation-summit-multi', model: ID, program: toBase64(d.slice(0, MSIZE)), match: parts[0].extra.match } };
    },
    fromCommon: (c, base) => {
      if (c?.extra?.family === 'novation-summit-multi' && c.extra.program) return { data: Uint8Array.from(fromBase64(c.extra.program)), report: { mapped: ['the whole multi (the same instrument)'], approximated: [], dropped: [] } };
      const r = TR.fromCommon(c, partIn(base ?? initMulti(), 0)), d = putPart(base ?? initMulti(), 0, r.data);
      d.set(nameBytes(c?.name || patchName(r.data)), MULTI_NAME_AT);
      r.report.approximated.push('one sound → part A; part B stays as it is');
      return { ...r, data: d };
    },
  };
  const globalObj = {
    key: 'global', mainlib: false, page: 'Settings', icon: '⚙', label: 'Settings', size: GSIZE, autoLoad: true, init: initGlobal, cols: 3, namesFrom: ['patch', ...(SUMMIT ? ['multi'] : [])], params: G_PARAMS,
    layout: [...groupsOf(G_PARAMS), RESERVED].map((group) => ({ group })),
    note: 'Changes here go to the unit with Store settings, all together. The unit uses and keeps them at once.',
    request: () => M.askGlobal(), match: (raw) => kindOf(raw) === 4, decode: globalOf,
    sendAll: { label: 'Store settings', title: 'Write all settings into the memory of the unit', memory: true, build: (d) => M.global(d) },
    toSyx: (d) => M.global(d), fromSyx: (msgs) => { const m = msgs.find((r) => kindOf(r) === 4); return m ? globalOf(m) : null; },
    receive: (raw) => (kindOf(raw) === 4 ? globalOf(raw) : null),
  };

  // ---------------------------------------------------------------- the definition
  const answer = (type, b, i) => (raw) => kindOf(raw) === type && raw[12] === b && raw[13] === i;
  const banksOf = (what, ask, type) => [1, 2, 3, 4].flatMap((b) => range(128).map((i) => ({ label: `${what} ${slotName(b, i)}`, entry: `${SUMMIT ? `${what} bank` : 'Bank'} ${BANKS[b - 1]}`, group: `${what} bank ${BANKS[b - 1]}`, bytes: () => ask(b, i), expect: 1, timeout: 3000, seconds: type === 3 ? 0.4 : 0.2, accept: answer(type, b, i) })));
  const def = {
    coverage: `Edits every value of a ${N} patch${SUMMIT ? ', the multis' : ''}, the settings, the user waves and the tuning tables, for OS ${version}. Checked with its own OS in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x00, 0x20, 0x29], model: 0x01, deviceIdDefault: 0 },
    unitSetup: [
      { name: 'CC/NRPN', value: 'Rec+Tran', where: 'Settings menu. The Settings page here sets it too', need: 'changes of single values, both ways.' },
      { name: 'Protect', value: 'Off', where: 'Settings menu. The Settings page here sets it too', need: `storing patches${SUMMIT ? ' and multis' : ''}.` },
      { name: SUMMIT ? 'Globl Chan' : 'MidiChan', value: '1', where: 'Settings menu', need: 'changes of single values: the channel set here must be the same.' },
    ],
    minGap: 20,
    // into memory: pages of the serial flash are written before the unit reads the next message
    gapAfter: (m) => ({ 0: 60, 1: 120, 2: 80, 3: 200, 4: 120, 6: 40, 0x49: 700 }[kindOf(m)] ?? (isBulk(m) ? 60 : 0)),
    recognise: (raw) => kindOf(raw) !== null, isOwn: starts, isRequest: (raw) => { const k = kindOf(raw) ?? 0; return k >= 0x40 && k !== 0x49; },
    describe: (raw) => {
      const k = kindOf(raw);
      if (k === null) return isTable(raw) ? `${N} tuning table ${raw[5]}` : null;
      if (k < 0x40) return `${N} ${labelOf(raw)}`;
      if (k === 0x49) return `${N}: keep user wave ${raw[11] + 1}`;
      const where = slotName(raw[12], raw[13]);
      return `${N} request: ${{ 0x40: 'patch that plays', 0x41: `patch ${where}`, 0x42: 'multi that plays', 0x43: `multi ${where}`, 0x44: 'settings', 0x46: `user wave ${raw[11] + 1}, part ${raw[12] + 1}`, 0x47: 'name of a wave', 0x4a: 'bank of patches', 0x4b: 'bank of multis' }[k]}`;
    },
    skipOnSend: (raw) => {
      if (!starts(raw)) return raw?.[0] === 0xf0 && raw[1] === 0 && raw[2] === 0x20 && raw[3] === 0x29 && ((raw[4] === 0 && raw[5] >= 0x70) || (raw[4] === 1 && raw[5] === 0x11 && raw[6] === 0x70)) ? 'it belongs to an update or a test of the unit' : null;
      if (raw[8] === 6 && (kindOf(raw) === null || raw[DATA] >= WAVES || raw[DATA + 1] >= PARTS)) return 'the unit has no such user wave';
      if (raw[8] === 7 && (kindOf(raw) === null || (raw[DATA] & 0x3f) >= WAVES)) return 'the unit has no such user wave';
      if (raw[8] === 0x49 && raw[11] >= WAVES) return 'the unit has no such user wave';
      return null;
    },
    // a dump from anywhere: safe names, the bank in the message counts, and a wave name as the unit takes it (it answers with 40h + number)
    rewriteOnSend: (raw) => {
      const k = kindOf(raw), o = Array.from(raw);
      if (k === 0 || k === 1 || k === 2 || k === 3) { o.splice(DATA, SIZES[k], ...clean(raw.slice(DATA, DATA + SIZES[k]))); if (k & 1 && raw[12] >= 1 && raw[12] <= 4) o[11] = 0; }
      if (k === 7) o[DATA] = raw[DATA] & 0x3f;
      return o.some((x, i) => x !== raw[i]) ? [o] : null;
    },
    simulate: simulator, beforeWrite, wavetables,
    libraryItems: (msgs) => {
      const items = msgs.flatMap((m, i) => {
        const k = kindOf(m), base = { key: String(i), label: labelOf(m), msgs: [Array.from(m)] };
        if (isPatch(m)) { const data = patchOf(m); return [{ ...base, name: patchName(data), object: 'patch', data }]; }
        if (isMulti(m)) { const data = multiOf(m); return [{ ...base, name: multiName(data), object: 'multi', data }]; }
        if (k === 4) return [{ ...base, name: '', object: 'global', data: globalOf(m) }];
        if (isTable(m)) { const { data } = decodeTuning(m); return [{ ...base, label: `Tuning table ${m[5]}`, name: tuningName(data), object: 'tuning', data }]; }
        return [];
      });
      for (const w of wavesIn(msgs)) items.push({ key: `w${w.n}`, label: `User wave ${w.n + 1}`, name: w.name, msgs: [...w.parts.map((d, p) => M.wave(w.n, p, d)), M.waveName(w.n, w.name), M.keepWave(w.n)] });
      return items;
    },
    objects: [patchObj, ...(SUMMIT ? [multiObj] : []), globalObj, tuningObj],
    requests: [{ label: 'Patch that plays', bytes: () => M.askPatch() }, ...(SUMMIT ? [{ label: 'Multi that plays', bytes: () => M.askMulti() }] : []), { label: 'Settings', bytes: () => M.askGlobal() }],
    fullDump: [
      ...banksOf('Patch', M.askStored, 1), ...(SUMMIT ? banksOf('Multi', M.askStoredMulti, 3) : []),
      ...range(WAVES).flatMap((n) => [
        ...range(PARTS).map((p) => ({ label: `User wave ${n + 1}, part ${p + 1}`, entry: 'User waves', group: 'User waves', bytes: () => M.askWave(n, p), expect: 1, timeout: 3000, seconds: 0.2, accept: (raw) => kindOf(raw) === 6 && raw[DATA] === n && raw[DATA + 1] === p })),
        { label: `Name of user wave ${n + 1}`, entry: 'User waves', group: 'User waves', bytes: () => M.askWaveName(n), expect: 1, timeout: 3000, seconds: 0.1, accept: (raw) => kindOf(raw) === 7 && (raw[DATA] & 0x3f) === n },
      ]),
      ...range(16, 1).map((n) => ({ label: `Tuning table ${n}`, entry: 'Tuning tables', group: 'Tuning tables', bytes: () => M.askTuning(n), expect: 1, timeout: 3000, seconds: 0.2, accept: (raw) => isTable(raw) && raw[5] === n })),
      { request: 'Settings', expect: 1, accept: (raw) => kindOf(raw) === 4 },
    ],
    // saved as it can be sent back: a wave name with the number the unit takes, then the message that keeps the wave
    afterFullDump: async ({ results }) => {
      for (const r of results) r.messages = (r.messages || []).flatMap((m) => { if (kindOf(m) !== 7) return [m]; const o = Uint8Array.from(m); o[DATA] &= 0x3f; return [o, Uint8Array.from(M.keepWave(o[DATA]))]; });
    },
    midiNotes: [SUMMIT ? 'Single mode: Globl Chan. Multi mode: PartA Chan and PartB Chan.' : 'One channel for everything (MidiChan).', 'Patches: CC 32 with 1 to 4 for bank A to D, then a program change.'],
  };
  return { def, internals: { M, kindOf, PARAMS, MULTI_PARAMS, G_PARAMS, ROWS, GROWS, initPatch, initMulti, initGlobal, applyControl, patchOf, multiOf, globalOf, wavesIn, waveMsgs, waveFrom, putPart, partIn, CATEGORIES, GENRES, keyMsg, tableMsg, isTable } };
}
