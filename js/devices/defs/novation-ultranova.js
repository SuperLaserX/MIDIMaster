// Novation UltraNova, operating system 2.0.00. From the system itself, run in an emulator (tools/novation/h8/un_board.mjs).
// Notes for every byte and message: docs/devices/novation-ultranova.md.
//
// F0 00 20 29 03 01 <7F, or the channel of the unit> <type> <control> 10 00 <bank 1-4> <0-127> [data] F7
//   00 [512] a patch, played at once    01 [512] a patch into memory: control 1, else the unit takes its own bank
//   04 [240] the settings, kept at once   21 [19] name, category, genre of the patch that plays
//   40 / 41 / 44 ask for them; 41 has the control of 01, and so has its answer
// Single values: CC, and NRPN from 80h up; settings: NRPN 2000h + byte - 2, not kept. It answers over USB always, on MIDI OUT
// only with MidiOut on. Never sent: types 7C-7F (update of the system).

import { programList } from '../generic/program-list.js';
import { startTransfer } from '../generic/dumpjob.js';
import { ROWS, GLOBALS, CTL, BYTE, FX, CATEGORIES, GENRES, TWEAKS, SLOTS, PSIZE, GSIZE, range, plus } from './novation-ultranova-data.js';
import { ultranovaTranslator, categoryOf, setCategoryOf } from './novation-ultranova-translate.js';

const N = 'UltraNova', ID = 'novation-ultranova';
const HEAD = [0xf0, 0x00, 0x20, 0x29, 0x03, 0x01], DATA = 13;
const SIZES = { 0x00: PSIZE, 0x01: PSIZE, 0x04: GSIZE, 0x21: 19, 0x40: 0, 0x41: 0, 0x44: 0, 0x4a: 0 };
const NAME_AT = 2, TEMPO = 0x1b2, TARGET = 0x1b4, FROZEN = 0x1c6, CHORD = 0x1e6, TWEAK_AT = 0x1f0, CHANNEL = 6, PROTECT = 2, VERSION = [9, 7];
const BANKS = ['A', 'B', 'C', 'D'];
export const slotName = (bank, i) => `${BANKS[bank - 1]}${String(i).padStart(3, '0')}`;

/** The type of a whole message of the unit, or null. Update messages (7C-7F) are null too: skipOnSend takes them. */
export function kindOf(raw) {
  if (!raw || raw.length < 14 || !HEAD.every((b, i) => raw[i] === b) || raw[raw.length - 1] !== 0xf7) return null;
  return SIZES[raw[7]] !== undefined && raw.length === DATA + SIZES[raw[7]] + 1 && raw[8] < 2 ? raw[7] : null;
}
const starts = (raw) => !!raw && raw.length > 7 && HEAD.every((b, i) => raw[i] === b);
const u7 = (d) => Array.from(d, (x) => x & 0x7f);
const msg = (type, control, bank, i, data = []) => [...HEAD, 0x7f, type, control, 0x10, 0, bank, i, ...u7(data), 0xf7];
/** A name with only characters of the display: 11h or 12h in a name stops the unit, also when such a patch is selected later. */
const cleanName = (d) => { const o = Uint8Array.from(d); for (let i = NAME_AT; i < NAME_AT + 16; i++) if (o[i] < 32 || o[i] > 126) o[i] = 32; return o; };
export const M = {
  patch: (d) => msg(0, 0, 0, 0, cleanName(d)), store: (bank, i, d) => msg(1, 1, bank, i, cleanName(d)), global: (d) => msg(4, 0, 0, 0, d), name: (d) => msg(0x21, 0, 0, 0, cleanName(d).slice(2, 21)),
  askPatch: () => msg(0x40, 0, 0, 0), askStored: (bank, i) => msg(0x41, 1, bank, i), askGlobal: () => msg(0x44, 0, 0, 0),
};

/** A patch of an older system as this one converts it when it arrives (6FD0). */
export function convert(data) {
  const d = cleanName(data), v = d[0] * 256 + d[1];
  if (v < 0x21) {
    if (d[0x12]) d[0x12]++;
    if (!d[TEMPO] && !d[TEMPO + 1]) d[TEMPO + 1] = 0x78;
    if (d[0x47] < 0x34 || d[0x47] > 0x4c) d[0x47] = 0x40;
    d[0x48] = 0x40; d[0xfe] ^= 0x7f; d[0x104] ^= 0x7f;
  }
  if (v < 0x22) d[0x48] = Math.min(2 * d[0x48], 0x7f);
  if (!d[0x141]) d[0x141] = 0x40;
  if (v < 0x2a) d[0x142] = d[0x14] & 1;
  if (v < 0x907) {
    const x = d[0x12b];
    d[0x13a] = 2 * (x <= 0x3f ? x : x ^ 0x7f); d[0x13b] = 2 * Math.max(0, 0x40 - x); d[0x13c] = 2 * Math.max(0, x - 0x40);
    d[0x13d] = 0x14; d[0x13e] = 0x40; d[0x140] = 0x50; d[0x13f] = 0x24;
    [d[0], d[1]] = VERSION;
  }
  return d;
}
export const decodePatch = (raw) => convert(raw.slice(DATA, DATA + PSIZE));
export const decodeGlobal = (raw) => Uint8Array.from(raw.slice(DATA, DATA + GSIZE));
/** A dump of a stored patch as it can be sent back: with the control byte that makes the unit take the bank in the message, and a safe name. */
export const sendable = (raw) => {
  const o = Array.from(raw), k = kindOf(raw);
  if (k === 0 || k === 1) o.splice(DATA, PSIZE, ...cleanName(raw.slice(DATA, DATA + PSIZE)));
  else if (k === 0x21) o.splice(DATA, 16, ...cleanName([0, 0, ...raw.slice(DATA, DATA + 16)]).slice(2));
  if (kindOf(raw) === 1 && raw[11] >= 1 && raw[11] <= 4) o[8] = 1;
  return o;
};

// ------------------------------------------------------------------ single values
const heard = new WeakMap(); // settings whose channel was changed here: the channel the unit listened on before
const settingsOf = (ctx) => (ctx?.data?.global && ctx.loaded?.has?.('global') ? ctx.data.global : null);
export const channelOf = (ctx) => (settingsOf(ctx) ? settingsOf(ctx)[CHANNEL] & 15 : ctx?.channel ?? 0);
const nrpn = (ch, n, v) => [[0xb0 | ch, 99, n >> 7], [0xb0 | ch, 98, n & 0x7f], [0xb0 | ch, 6, v]];
const control = (ch, c, v) => (c < 0x80 ? [[0xb0 | ch, c, v]] : nrpn(ch, c - 0x80, v));
const two = (ch, c, v) => [...control(ch, c, v >> 7), [0xb0 | ch, 38, v & 0x7f]];
export const select = (ch, bank, i) => [[0xb0 | ch, 32, bank], [0xc0 | ch, i]];

// ------------------------------------------------------------------ patch parameters
const pair = (at) => ({ offset: at, get: (d) => d[at] * 128 + d[at + 1], set: (d, v) => { d[at] = v >> 7; d[at + 1] = v & 0x7f; } });
const hex = (b) => b.toString(16).padStart(3, '0');
/** The row of the table a controller belongs to: "Oscillator 1: Wave". */
const LABELS = new Map(ROWS.filter((r) => r[5].sw === undefined && r[5].step === undefined && CTL.has(r[0])).map((r) => [CTL.get(r[0]), `${r[3] === 'Modulation matrix' ? `Slot ${r[7]}` : r[3]}: ${r[4]}`]));
const TWEAK_OPTIONS = TWEAKS.map((c, i) => [i, c === null ? 'Reserved' : c ? LABELS.get(c) + (TWEAKS.indexOf(c) < i ? ' (again)' : '') : 'Nothing']);
const TARGET_OPTIONS = [[0, 'Nothing'], ...[...LABELS].map(([c, x]) => [c, x])];
const TYPED = new Set(FX.slice(1, -1)); // the cards of an effect type: shown while a slot holds it
export const slotTypes = (d) => new Set(range(5).map((i) => FX[d[0xd7 + i]]));

function toParam([byte, unitName, section, group, label, type, help, row]) {
  const { sw, two: fade, step, chord, link, both, octave, pair: tempo, ...spec } = type;
  const p = { key: `p${hex(byte)}${spec.shift !== undefined ? `.${spec.shift}` : ''}`, offset: byte, section, group, label, unitName, ...(help ? { help } : {}), ...(row ? { row } : {}), ...spec };
  if (sw !== undefined) Object.assign(p, { bits: 1, control: 'list', send: (v, ctx) => nrpn(channelOf(ctx), 0x7a, 2 * sw + v) });
  else if (fade !== undefined) p.send = (v, ctx) => nrpn(channelOf(ctx), 0x7b, 4 * fade + v);
  else if (step !== undefined) p.send = (v, ctx) => nrpn(channelOf(ctx), 0x280 + step, v);
  else if (byte >= CHORD && byte < TWEAK_AT) p.send = (v, ctx) => nrpn(channelOf(ctx), 0x390 + byte - CHORD, v);
  else if (tempo) Object.assign(p, pair(TEMPO), { send: (v, ctx) => two(channelOf(ctx), 0x1bf, v) });
  else p.send = (_v, ctx, d) => control(channelOf(ctx), CTL.get(byte), d[byte]);
  if (octave) Object.assign(p, { min: -4, max: 4, format: plus, get: (d) => { const v = d[byte] > 63 ? d[byte] - 128 : d[byte]; return Math.max(-4, Math.min(4, v)); }, set: (d, v) => { d[byte] = v & 0x7f; } });
  if (link) p.dynamic = (d) => (d[0x4b] & 1 ? { label: 'Frequency from filter 1', format: (v) => plus(v - 64) } : {});
  if (both) p.dynamic = (d) => (d[0x4b] & 2 ? { label: 'Resonance (of filter 1)', help: 'Resonance link is on: filter 2 takes the resonance of filter 1' } : {});
  if (chord) p.dynamic = (d) => ({ hidden: d[CHORD] <= chord });
  if (TYPED.has(group)) p.dynamic = (d) => ({ hidden: !slotTypes(d).has(group) });
  return p;
}
const KNOBS = 'Tweak knobs', RESERVED = 'Reserved', TOUCHED = 'Large knob';
export const PARAMS = (() => {
  const list = [
    ...ROWS.map(toParam),
    { key: 'category', offset: 0x12, section: 'voice', group: 'Patch', label: 'Category', options: CATEGORIES.map((x, i) => [i, x]), send: (v, ctx) => control(channelOf(ctx), 0x1c0, v) },
    { key: 'genre', offset: 0x13, section: 'voice', group: 'Patch', label: 'Genre', options: GENRES.map((x, i) => [i, x]), send: (v, ctx) => control(channelOf(ctx), 0x1c1, v) },
    ...range(8).map((i) => ({ key: `tweak${i + 1}`, section: 'knobs', group: KNOBS, label: `Knob ${i + 1}`, ...pair(TWEAK_AT + 2 * i), options: TWEAK_OPTIONS, unitName: 'Tweaks', help: 'What this knob turns in Tweak mode', send: (v, ctx) => two(channelOf(ctx), 0x280 + i, v) })),
    { key: 'target', section: 'knobs', group: TOUCHED, label: 'It turns', ...pair(TARGET), options: TARGET_OPTIONS, help: 'Used when Touch / Filter knob on the Global page is "Set by the patch"', send: (_v, _ctx, d) => M.patch(d) },
  ];
  const held = new Uint8Array(PSIZE);
  held.fill(0x7f, NAME_AT, NAME_AT + 16);
  for (const p of list) { if (p.get) { held[p.offset] = 0x7f; if (p.options || p.key.startsWith('p1b2')) held[p.offset + 1] = 0x7f; } else held[p.offset] |= (p.bits ? (1 << p.bits) - 1 : 0x7f) << (p.shift ?? 0); }
  const rest = [];
  held.forEach((mask, b) => {
    if (mask === 0x7f) return;
    for (let s = 0; s < 7; s++) {
      if (mask & (1 << s)) continue;
      let bits = 1;
      while (s + bits < 7 && !(mask & (1 << (s + bits)))) bits++;
      rest.push({ key: `r${hex(b)}.${s}`, offset: b, shift: s, bits, section: 'knobs', group: RESERVED, label: `${b >= FROZEN && b < CHORD ? 'Frozen vocoder' : 'Byte'} ${hex(b).toUpperCase()}${mask ? `, bit ${s}` : ''}`, min: 0, max: (1 << bits) - 1, readOnly: true, hidden: true, generator: false, send: () => null });
      s += bits;
    }
  });
  return [...list, ...rest];
})();

const putText = (d, t) => { const o = Uint8Array.from(d); for (let i = 0; i < 16; i++) { const c = String(t).charCodeAt(i); o[NAME_AT + i] = c >= 32 && c <= 126 ? c : 32; } return o; };
export const patchName = (d) => String.fromCharCode(...d.subarray(NAME_AT, NAME_AT + 16)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();

/** A basic sound of our own: one sawtooth, open filter. Every other byte at the value that does nothing. */
export function initPatch() {
  let d = new Uint8Array(PSIZE);
  const set = (o) => { for (const [b, v] of Object.entries(o)) d[b] = v; };
  for (const p of ROWS) if (p[5].format && p[5].min === 0 && p[5].max === 127 && p[5].format(64) === '0') d[p[0]] = 64;
  set({ 0: VERSION[0], 1: VERSION[1], 0x15: 2, 0x17: 64, 0x1b: 25, 0x1c: 65, 0x46: 64, 0x47: 64, 0x48: 127, 0x3f: 127, 0x49: 1, 0x4e: 3, 0x4f: 127, 0x52: 64, 0x56: 3, 0x57: 127, 0x5a: 64, 0x5d: 40, 0x63: 0x3f, 0x64: 60 });
  for (const n of [0, 1, 2]) { const b = 0x21 + 10 * n; set({ [b]: 2, [b + 1]: 127, [b + 4]: 127, [b + 7]: 64, [b + 8]: 64, [b + 9]: 76 }); }
  for (let n = 0; n < 6; n++) { const b = 0x66 + 14 * n; set({ [b]: n < 2 ? 64 : 0, [b + 1]: 2, [b + 2]: 90, [b + 3]: n ? 64 : 127, [b + 4]: 40, [b + 6]: 127, [b + 12]: 127 }); }
  for (const n of [0, 1, 2]) set({ [0xc0 + 9 * n]: 68 });
  for (const i of range(5)) d[0xdc + i] = 64;
  set({ 0xe1: 64, 0xe3: 64, 0xe5: 64, 0xe7: 10, 0xe8: 44, 0xea: 64, 0xeb: 32, 0xec: 0, 0xed: 10, 0xee: 44, 0xf0: 64, 0xf1: 32, 0xf2: 0, 0xf4: 100, 0xf5: 64, 0xf7: 100, 0xf8: 64 });
  for (const b of [0xf9, 0xff]) set({ [b]: 64, [b + 2]: 64, [b + 3]: 127 });
  set({ 0x105: 4, 0x106: 90, 0x108: 4, 0x109: 90 });
  for (const n of range(4)) { const b = 0x10b + 6 * n; set({ [b]: 1, [b + 1]: 20, [b + 3]: 74, [b + 4]: 64, [b + 5]: 64 }); }
  set({ 0x124: 7, 0x126: 127, 0x128: 64, 0x12b: 67, 0x12c: 127, 0x12d: 40, 0x131: 0, 0x132: 3, 0x133: 64, 0x137: 64, 0x13a: 120, 0x13b: 0, 0x13c: 6, 0x13d: 20, 0x13e: 64, 0x13f: 36, 0x140: 80, 0x141: 64, [CHORD]: 0, [TEMPO + 1]: 120 });
  for (const i of range(16)) d[0x1b6 + i] = i % 2 ? 0 : 7;
  d = putText(d, 'Init');
  return d;
}

// ------------------------------------------------------------------ the settings
const GCTL = (byte) => 0x2000 + byte - 2;
function globalParams() {
  const shown = GLOBALS.map(([byte, unitName, group, label, spec, help]) => ({
    key: `g${byte}`, offset: byte, group, label, unitName, ...(help ? { help } : {}), ...(spec.options ? { control: 'list' } : {}), ...spec,
    ...(byte === CHANNEL ? { set: (d, v) => { if (!heard.has(d)) heard.set(d, d[CHANNEL]); d[CHANNEL] = v; } } : {}),
    send: (v, ctx, d) => {
      if (spec.readOnly) return null;
      const ch = byte === CHANNEL ? heard.get(d) ?? v : channelOf(ctx);
      if (byte === CHANNEL) heard.delete(d);
      return nrpn(ch & 15, GCTL(byte), v);
    },
  }));
  const known = new Set([...GLOBALS.map((r) => r[0]), 4, 5]);
  return [...shown,
    { key: 'start', offset: 4, size: 2, group: 'Start', label: 'Patch at power on', ...programList({ object: 'patch', count: 512, label: (v) => slotName((v >> 7) + 1, v & 127), slot: (v) => [(v >> 7) + 1, v & 127] }),
      get: (d) => ((d[4] - 1) & 3) * 128 + d[5], set: (d, v) => { d[4] = (v >> 7) + 1; d[5] = v & 0x7f; }, send: () => null, help: 'Taken with Store settings' },
    ...range(GSIZE).filter((b) => !known.has(b)).map((b) => ({ key: `r${hex(b)}`, offset: b, group: RESERVED, label: `Byte ${hex(b).toUpperCase()}`, min: 0, max: 127, readOnly: true, hidden: true, send: () => null })),
  ];
}
export function initGlobal() {
  const d = new Uint8Array(GSIZE);
  for (const [b, v] of Object.entries({ 4: 1, 8: 64, 9: 64, 0xa: 3, 0xb: 1, 0x12: 1, 0x13: 1, 0x14: 1, 0x16: 1, 0x1e: 21, 0x1f: 21, 0x23: 127, 0x28: 127, 0x29: 127, 0x2a: 127, 0x2b: 64, 0x2c: 1, 0x2d: 127, 0x2e: 64 })) d[b] = v;
  return d;
}

// ------------------------------------------------------------------ what the unit's own knobs send
/** One reader of CC and NRPN per page: (raw, channel) -> {c, v, low} or null. low: the second half of a value of two bytes. */
function listener() {
  let msb = 0, lsb = -1, last = null;
  return (raw, ch) => {
    if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== ch) return null;
    const [, c, v] = raw;
    if (c === 99) { msb = v; return null; }
    if (c === 98) { lsb = v; return null; }
    if (c === 38) return last === null ? null : { c: last, v, low: true };
    if (c !== 6) return { c, v };
    if (lsb < 0) return null;
    last = 0x80 + msb * 128 + lsb;
    msb = 0;
    return { c: last, v };
  };
}
/** A single value as the unit puts it into the patch that plays (71AC). -> did it take it */
export function applyControl(d, { c, v, low }) {
  const bits = (b, shift, n, x) => { d[b] = (d[b] & ~(((1 << n) - 1) << shift)) | (x << shift); return true; };
  if (c === 0x1bf || (c >= 0x280 && c < 0x288)) { const at = c === 0x1bf ? TEMPO : TWEAK_AT + 2 * (c - 0x280); d[at + (low ? 1 : 0)] = v; return true; }
  if (low) return false;
  if (c === 0xfa) { const r = ROWS.find((x) => x[5].sw === v >> 1); return r ? bits(r[0], r[5].shift, 1, v & 1) : false; }
  if (c === 0xfb) return v < 12 ? bits(0xc2 + 9 * (v >> 2), 4, 2, v & 3) : false;
  if (c >= 0x300 && c < 0x320) return v < 8 ? bits(0x1b6 + ((c - 0x300) >> 1), 3 * (c & 1), 3, v) : false;
  if (c >= 0x410 && c < 0x41a) { d[CHORD + c - 0x410] = v; return true; }
  if (!BYTE.has(c)) return false;
  d[BYTE.get(c)] = v;
  return true;
}

// ------------------------------------------------------------------ demo mode: a unit in memory
function simulator() {
  const names = ['Glass bell', 'Slow strings', 'Round bass', 'Wide pad', 'Pulse lead', 'Soft keys', 'Noise wind', 'Wavetable run'];
  const make = (i) => {
    let d = initPatch();
    d[0x4f] = 50 + ((i * 23) % 78); d[0x51] = (i * 31) % 100; d[0x21] = (i * 7) % 72; d[0x2b] = (i * 11) % 34; d[0x40] = (i * 13) % 127; d[0x33] = 64 + (i % 24); d[0x53] = 64 + ((i * 17) % 60); d[0x67] = (i * 5) % 70; d[0x6a] = 20 + ((i * 9) % 80);
    d[0xd7] = i % 15; d[0xd8] = (i * 3) % 15; d[0x12] = i % 15; d[0x13] = i % 10;
    d = putText(d, `${names[i % 8]} ${i + 1}`);
    return d;
  };
  const st = { mem: range(512).map(make), bank: 1, edit: make(0), global: initGlobal() };
  const hear = listener();
  return {
    state: st,
    handle(m) {
      const s = m[0] & 0xf0;
      if (s === 0xb0 || s === 0xc0) {
        if ((m[0] & 15) !== st.global[CHANNEL]) return [];
        if (s === 0xc0) { st.edit = Uint8Array.from(st.mem[(st.bank - 1) * 128 + m[1]]); return []; }
        if (m[1] === 32) { if (m[2] >= 1 && m[2] <= 4) st.bank = m[2]; return []; }
        const x = hear(m, st.global[CHANNEL]);
        if (!x) return [];
        if (x.c >= 0x2080 && x.c < 0x2080 + GSIZE - 2) st.global[x.c - 0x2080 + 2] = x.v; else applyControl(st.edit, x);
        return [];
      }
      if (!starts(m)) return m[0] === 0xf0 && m[1] !== 0x7e ? null : [];
      const k = kindOf(m), bank = m[8] ? m[11] : st.bank, i = m[12], ok = bank >= 1 && bank <= 4;
      if (m[6] !== 0x7f && m[6] !== st.global[CHANNEL]) return [];
      if (k === 0x40) return [M.patch(st.edit)];
      if (k === 0x41) return ok ? [msg(1, m[8], bank, i, st.mem[(bank - 1) * 128 + i])] : [];
      if (k === 0x44) return [M.global(st.global)];
      if (k === 0x00) st.edit = decodePatch(m);
      if (k === 0x21) st.edit.set(m.slice(DATA, DATA + 19), 2);
      if (st.global[PROTECT]) return [];
      if (k === 0x01 && ok) st.mem[(bank - 1) * 128 + i] = decodePatch(m);
      if (k === 0x04) st.global = decodeGlobal(m);
      return [];
    },
  };
}

// ------------------------------------------------------------------ storing: a copy first, a check after
const readStored = (api, bank, i) => api.request(M.askStored(bank, i), (raw) => kindOf(raw) === 1 && raw[11] === bank && raw[12] === i, decodePatch);
const kept = { saved: new Set(), last: null };
const isStore = (m) => kindOf(m) === 1 && m[8] === 1;
/** def.beforeWrite: the patches (or settings) that these messages replace go into the Branch Library first. */
async function beforeWrite(api, msgs, { dumpAsked } = {}) {
  const at = [...new Map(msgs.filter(isStore).map((m) => [slotName(m[11], m[12]), [m[11], m[12]]])).values()], settings = msgs.some((m) => kindOf(m) === 4);
  if (!at.length && !settings) return true;
  if (settingsOf(api.ctx)?.[PROTECT]) { api.toast(`Memory protect of the ${N} is on, so it stores nothing. Switch it off on the Global page.`, 'bad', 10000); return false; }
  const old = [];
  const read = async (progress = () => {}) => {
    for (const [k, [bank, i]] of at.entries()) { progress(k, at.length, slotName(bank, i)); old.push({ key: slotName(bank, i), m: M.store(bank, i, await readStored(api, bank, i)) }); }
    if (settings) old.push({ key: 'settings', m: M.global(await api.request(M.askGlobal(), (raw) => kindOf(raw) === 4, decodeGlobal)) });
  };
  try {
    if (at.length < 4) await read();
    else {
      const got = await startTransfer(api.g, { title: `Copying ${at.length} patches first`, direction: 'read', done: () => null, stopped: 'Stopped. Nothing was stored.', run: async (io) => {
        for (const [k, [bank, i]] of at.entries()) {
          if (io.signal?.aborted) return false;
          io.progress(k, at.length, slotName(bank, i));
          let raw = null;
          for (let t = 0; t < 3 && !raw; t++) { const w = io.waitFor((r) => kindOf(r) === 1 && r[11] === bank && r[12] === i, 2000); io.send(M.askStored(bank, i)); raw = await w; }
          if (!raw) throw new Error(`No answer for patch ${slotName(bank, i)}.`);
          old.push({ key: slotName(bank, i), m: M.store(bank, i, decodePatch(raw)) });
        }
        return true;
      } });
      if (!got) return false;
      if (settings) old.push({ key: 'settings', m: M.global(await api.request(M.askGlobal(), (raw) => kindOf(raw) === 4, decodeGlobal)) });
    }
  } catch (err) {
    if (err?.cancelled) throw err;
    if (!(await api.confirm('Store without a copy?', `The editor could not read what this replaces: ${err?.message || err} What is there will be lost.`, 'Store without a copy', true))) return false;
  }
  kept.last = old.length ? old.map((x) => x.m) : null;
  const fresh = dumpAsked ? [] : old.filter((x) => !kept.saved.has(x.key));
  if (fresh.length && api.g?.host?.library?.put) {
    const what = fresh.length > 1 ? `${fresh.length} memories` : fresh[0].key === 'settings' ? 'the settings' : `patch ${fresh[0].key}`;
    try {
      await api.g.host.library.put({ device: api.g.entry.id, name: `Backup of ${what} before a store`, bytes: Uint8Array.from(fresh.flatMap((x) => x.m)), kind: 'sysex', notes: `${N}, ${new Date().toLocaleString()}: what the unit held before it was replaced.` });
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
    if (!back || !(await api.confirm('Put back', `Store again what the last store replaced (${back.length === 1 ? 'one memory' : `${back.length} memories`})?`, 'Put back'))) return false;
    for (const m of back) await api.g.client.send(m);
    kept.last = null;
    api.toast('What was there before the last store is back.', 'good');
    api.g.emit?.('refresh');
    return false;
  },
};

// ------------------------------------------------------------------ the definition
const TR = ultranovaTranslator(PARAMS, { initPatch, patchName, putText });
const MATRIX = 'Modulation matrix';
const labelOf = (raw) => ({ 0: () => 'Patch that plays', 1: () => (raw[8] || raw[11] ? `Patch ${slotName(Math.min(4, Math.max(1, raw[11])), raw[12])}` : 'Patch'), 4: () => 'Settings', 0x21: () => 'Name' }[kindOf(raw)]?.() ?? null);
const isPatch = (raw) => [0, 1].includes(kindOf(raw));
const hearPatch = listener(), hearGlobal = listener();
const groupsOf = (ps) => [...new Set(ps.map((p) => p.group))].filter((g) => g !== RESERVED);
const gParams = globalParams();
const AUDIO = `The unit uses a change here after its volume or monitor knob is turned, or after power on.`;

const def = {
  coverage: `Edits every value of an ${N} patch and the settings, reads and stores the 512 patches, for OS 2.0. Checked with its own OS in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x00, 0x20, 0x29], model: 0x01, deviceIdDefault: 0x7f },
  unitSetup: [
    { name: 'Protect', value: 'Off', where: 'GLOBAL menu, first page. The Global page here switches it too', need: 'storing patches and settings.' },
    { name: 'MidiOut', value: 'On', where: 'GLOBAL menu, first page. The Global page here switches it too', need: 'reading over the MIDI sockets.', when: 'on the MIDI sockets', more: 'Over USB the unit answers with every setting.' },
    { name: 'MidiChan', value: '1', where: 'GLOBAL menu, first page', need: 'changes of single values: the channel set here must be the same.' },
  ],
  minGap: 20,
  // into memory: two pages of the serial flash are erased and written; then the unit reads the next message
  gapAfter: (m) => ({ 0: 40, 1: 120, 4: 120 }[kindOf(m)] ?? 0),
  recognise: (raw) => starts(raw) && kindOf(raw) !== null,
  isOwn: starts,
  isRequest: (raw) => (kindOf(raw) ?? 0) >= 0x40,
  describe: (raw) => {
    const k = kindOf(raw);
    if (k === null) return null;
    if (k < 0x40) return `${N} ${labelOf(raw)}`;
    return `${N} request: ${{ 0x40: 'patch that plays', 0x41: `patch ${slotName(Math.min(4, Math.max(1, raw[11])), raw[12])}`, 0x44: 'settings', 0x4a: `bank ${BANKS[raw[11] - 1] ?? '?'}` }[k]}`;
  },
  skipOnSend: (raw) => (starts(raw) && raw[7] >= 0x7c ? 'it belongs to an update of the operating system' : null),
  // a dump from anywhere: safe names, and the bank in the message counts
  rewriteOnSend: (raw) => { const o = [0, 1, 0x21].includes(kindOf(raw)) ? sendable(raw) : null; return o?.some((x, i) => x !== raw[i]) ? [o] : null; },
  simulate: simulator, beforeWrite,
  libraryItems: (msgs) => msgs.filter((m) => [0, 1, 4].includes(kindOf(m))).map((m, i) => {
    const k = kindOf(m), base = { key: String(i), label: labelOf(m), msgs: [sendable(m)] };
    if (k === 4) return { ...base, name: '', object: 'global' };
    const data = decodePatch(m);
    return { ...base, name: patchName(data), object: 'patch', data };
  }),
  objects: [
    {
      key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: PSIZE, autoLoad: true, init: initPatch, params: PARAMS, cols: 3, name: patchName,
      nameField: { length: 16, get: patchName, set: putText, send: (d) => M.name(d), help: 'Letters, digits, spaces and the usual punctuation' },
      sections: [{ key: 'osc', label: 'Oscillators' }, { key: 'mix', label: 'Mixer and filters' }, { key: 'env', label: 'Envelopes' }, { key: 'lfo', label: 'LFOs' }, { key: 'mod', label: 'Modulation' }, { key: 'voice', label: 'Voice and arpeggiator' },
        { key: 'fx', label: 'Effects' }, { key: 'gate', label: 'Gator' }, { key: 'voc', label: 'Vocoder' }, { key: 'knobs', label: 'Knobs' }],
      layout: [...groupsOf(PARAMS).map((group) => {
        const ps = PARAMS.filter((p) => p.group === group);
        if (group === MATRIX) return { group, wide: true, rows: range(SLOTS).map((i) => ({ label: `Slot ${i + 1}`, keys: ps.filter((p) => p.row === String(i + 1)).map((p) => p.key) })) };
        if (group === 'Slots') return { group, rows: range(5).map((i) => ({ label: `Slot ${i + 1}`, keys: [ps[2 * i].key, ps[2 * i + 1].key] })) };
        return group === 'Gator pattern' ? { group, wide: true } : { group };
      }), { group: RESERVED }],
      groupInfo: {
        [MATRIX]: { note: 'Source 1 times source 2 times Depth is added to the destination.' },
        'Gator pattern': { note: 'The level of each step: 0 is silent, 7 the loudest. Steps 1-16 are pattern A, steps 17-32 pattern B; Mode sets how they are combined.', steps: { lanes: { '': 'Level' } } },
        [KNOBS]: { note: 'What the eight knobs above the display turn in Tweak mode.' },
        'All envelopes': { envelope: false }, 'Compressor 1': { envelope: false }, 'Compressor 2': { envelope: false },
      },
      note: 'Changes are heard at once and are not stored: use Store on a patch to keep them. An effect has its card while a slot holds it.',
      request: () => M.askPatch(), match: (raw) => kindOf(raw) === 0, decode: decodePatch,
      sendAll: { label: `Send to the ${N}`, title: 'Send the whole patch to the edit buffer (heard at once, not stored)', memory: false, build: (d) => M.patch(d) },
      toSyx: (d) => M.patch(d),
      fromSyx: (msgs) => { const m = msgs.find(isPatch); return m ? decodePatch(m) : null; },
      receive: (raw, d, ctx) => {
        if (kindOf(raw) === 0) return decodePatch(raw);
        const x = hearPatch(raw, channelOf(ctx)), o = Uint8Array.from(d);
        return x && applyControl(o, x) ? o : null;
      },
      actions: [{ label: 'Init', title: 'Start from a basic sound (not sent until you change something or press Send)', run: (api) => api.setData(initPatch()) }, putBack],
      slots: {
        label: 'Patches', banks: BANKS.map((b, i) => [i + 1, `Bank ${b}`]), count: () => 128, slotLabel: slotName, name: patchName, note: 'Store needs Protect off.',
        recall: (bank, i, ctx) => select(channelOf(ctx), bank, i),
        fetch: async (api, bank, i) => { const d = await readStored(api, bank, i); api.send(M.patch(d)); return d; },
        fetchName: async (api, bank, i) => patchName(await readStored(api, bank, i)), // fetch also plays what it read
        store: (bank, i, _ctx, d) => M.store(bank, i, d),
        stored: async (api, bank, i, d) => { const held = await readStored(api, bank, i), want = convert(d); return held.every((x, k) => x === (want[k] & 0x7f)); },
      },
      generator: true, category: categoryOf, setCategory: setCategoryOf,
      toCommon: (d) => TR.toCommon(d), fromCommon: (c, base) => TR.fromCommon(c, base),
    },
    {
      key: 'global', mainlib: false, page: 'Global', icon: '⚙', label: 'Settings', size: GSIZE, autoLoad: true, init: initGlobal, cols: 3, namesFrom: ['patch'],
      params: gParams,
      layout: [...groupsOf(gParams), RESERVED].map((group) => ({ group })),
      groupInfo: Object.fromEntries(['Audio inputs', 'Outputs 1+2', 'Outputs 3+4', 'Headphones and digital'].map((g) => [g, { note: AUDIO }])),
      note: 'Changes work at once and are lost at power off. Store settings keeps them: it needs Protect off.',
      request: () => M.askGlobal(), match: (raw) => kindOf(raw) === 4, decode: decodeGlobal,
      sendAll: { label: 'Store settings', title: 'Write all settings into the memory of the unit', memory: true, build: (d) => M.global(d) },
      toSyx: (d) => M.global(d),
      fromSyx: (msgs) => { const m = msgs.find((r) => kindOf(r) === 4); return m ? decodeGlobal(m) : null; },
      receive: (raw, d, ctx) => {
        if (kindOf(raw) === 4) return decodeGlobal(raw);
        const x = hearGlobal(raw, channelOf(ctx));
        if (!x || x.low || x.c < 0x2080 || x.c >= 0x2080 + GSIZE - 2) return null;
        const o = Uint8Array.from(d);
        o[x.c - 0x2080 + 2] = x.v;
        return o;
      },
      actions: [
        { label: 'Keyboard off', title: 'Local Off: the keyboard, wheels and knobs of the unit do not play its sound. Lost at power off', run: (api) => { api.send([0xb0 | channelOf(api.ctx), 122, 33]); } },
        { label: 'Keyboard on', title: 'Local On: the keyboard, wheels and knobs of the unit play its sound', run: (api) => { api.send([0xb0 | channelOf(api.ctx), 122, 99]); } },
      ],
    },
  ],
  requests: [{ label: 'Patch that plays', bytes: () => M.askPatch() }, { label: 'Settings', bytes: () => M.askGlobal() }],
  fullDump: [
    ...[1, 2, 3, 4].flatMap((b) => range(128).map((i) => ({
      label: `Patch ${slotName(b, i)}`, entry: `Bank ${BANKS[b - 1]}`, group: `Bank ${BANKS[b - 1]}`, bytes: () => M.askStored(b, i), expect: 1, timeout: 3000, seconds: 0.2, accept: (raw) => kindOf(raw) === 1 && raw[11] === b && raw[12] === i,
    }))),
    { request: 'Settings', expect: 1, accept: (raw) => kindOf(raw) === 4 },
  ],
  // saved as they can be sent back (see sendable)
  afterFullDump: async ({ results }) => { for (const r of results) r.messages = (r.messages || []).map((m) => Uint8Array.from(sendable(m))); },
  midiNotes: ['One channel for everything (Global, MidiChan).', 'Patches: CC 32 with 1 to 4 for bank A to D, then a program change.'],
};
export default def;
