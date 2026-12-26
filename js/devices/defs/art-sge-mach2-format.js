// ART SGE Mach II: presets, settings and messages as its firmware 1.24 keeps them (docs/devices/art-sge-mach2.md).
//
// The edit buffer, 100 bytes (80B8-811B, the 05 message):
//   0      DRY/MIX ASSIGN: 0 INPUT, 1 POST DYN EFX        1   analog effects in use, bit k = type 22 + k
//   2      configuration 0-35                             3   digital effects in use, bit k = the k-th of the chain
//   4-22   the six analog effects, each with its parameters (2, 4, 4, 4, 4, 1)
//   23-34  the configuration's digital effects in chain order
//   35-50  title                                          51  PERFORMANCE MIDI assignments in use, bit k = #k+1
//   52+6k  #k+1: controller (0-120 MC n, 121-127 note / pressure / bend, 128 OFF), scale (128 = 0), the parameter
//          (1-31 = bytes 4-34, 0 none), and three bytes of the unit: the parameter's value as recalled, a shift that
//          follows the parameter's range, a controller value not yet applied (FFh none)
// Stored presets are packed: bytes 0-3, the bytes of the effects in use, the title in 7 bits a character, byte 51 and
// three bytes for each assignment in use: 19-74 bytes.
import { TYPES, CONFIGS, TEXTS, DEFAULTS } from './art-sge-mach2-fw.js';

export const SIZE = 100, N_PRESETS = 200, N_FACTORY = 110, TITLE_LEN = 16;
export const E = { dry: 0, analog: 1, config: 2, present: 3, an: 4, fx: 23, title: 35, pmUsed: 51, pm: 52 };
export const ANALOG = [22, 23, 24, 25, 26, 27];
export const PM_EMPTY = [0x80, 0xb2, 0, 0, 5, 0xff];

export const sizeOf = (t) => TYPES[t].params.length;
export const cfgOf = (d) => Math.min(CONFIGS.length - 1, d[E.config]);
export const textsOf = (t, i) => TEXTS[t][i];
export const valueText = (t, i, v) => TEXTS[t][i][v - TYPES[t].params[i].min] ?? String(v);
/** Parameters 1-31 of a configuration, as PERFORMANCE MIDI numbers them: {n, t, i, offset}. */
export function paramList(cfg) {
  const out = [];
  for (const t of [...ANALOG, ...CONFIGS[cfg]]) TYPES[t].params.forEach((_, i) => out.push({ n: out.length + 1, t, i, offset: E.an + out.length }));
  return out;
}
/** Byte of parameter i of effect type t in configuration cfg, -1 when its chain has no such effect. */
export const offsetOf = (cfg, t, i = 0) => paramList(cfg).find((p) => p.t === t && p.i === i)?.offset ?? -1;
export function inUse(d, t) {
  if (t >= 22) return !!((d[E.analog] >> (t - 22)) & 1);
  const k = CONFIGS[cfgOf(d)].indexOf(t);
  return k >= 0 && !!((d[E.present] >> k) & 1);
}
export const used = (d) => [...ANALOG, ...CONFIGS[cfgOf(d)]].filter((t) => inUse(d, t));
/** The analog effects in the order the signal runs (2A03): EQUALIZER and HAR-EXCITER stand before or after the
 *  compressor and the distortion, as their POSN says. */
export function analogOrder(d) {
  const eqPost = !d[E.an + 2], excPost = !d[E.an];
  return (excPost && eqPost ? [24, 25, 22, 23] : excPost ? [23, 24, 25, 22] : eqPost ? [22, 24, 25, 23] : [22, 23, 24, 25]).concat(26, 27);
}
export const orderText = (d) => [...analogOrder(d), ...CONFIGS[cfgOf(d)]].filter((t) => inUse(d, t)).map((t) => TYPES[t].name).join(' > ') || 'No effects';
export const summary = (d) => { const l = used(d); return l.length ? `${l.length} ${l.map((t) => TYPES[t].abbr).join('+')}` : 'no effects'; };

// ---------------------------------------------------------------- edit buffer
export function initEdit(cfg = 0) {
  const d = new Uint8Array(SIZE);
  d[E.dry] = 1; d[E.config] = cfg;
  for (const { t, i, offset } of paramList(cfg)) d[offset] = TYPES[t].params[i].def;
  d.fill(0x20, E.title, E.title + TITLE_LEN);
  for (let k = 0; k < 8; k++) d.set(PM_EMPTY, E.pm + 6 * k);
  return d;
}
export const titleOf = (d) => String.fromCharCode(...Array.from(d.slice(E.title, E.title + TITLE_LEN), (c) => (c >= 0x20 && c < 0x7f ? c : 0x20)));
export const isEmpty = (d) => !d[E.analog] && !d[E.present] && !titleOf(d).trim();
export const nameOf = (d) => titleOf(d).trim() || (isEmpty(d) ? '' : '<blank title>');
export function setName(d, name) {
  const s = String(name ?? '').replace(/[^\x20-\x7e]/g, ' ').slice(0, TITLE_LEN).padEnd(TITLE_LEN, ' ');
  for (let i = 0; i < TITLE_LEN; i++) d[E.title + i] = s.charCodeAt(i);
}
/** The samplers' STATE (REC-RDY, RECRDNG, IDLE, PLAY) is the unit's own: it puts it back to 0 when it takes a preset. */
export const isState = (t, i) => t >= 19 && t <= 21 && i === 0;
/** Keep every value in its range (the unit does not check the header, the title and the assignments). Returns how many changed. */
export function fit(d) {
  let n = 0;
  const lim = (o, lo, hi) => { const v = Math.max(lo, Math.min(hi, d[o])); if (v !== d[o]) { d[o] = v; n++; } };
  lim(E.dry, 0, 1); lim(E.analog, 0, 63); lim(E.config, 0, CONFIGS.length - 1); lim(E.present, 0, (1 << CONFIGS[d[E.config]].length) - 1);
  const list = paramList(d[E.config]);
  for (const { t, i, offset } of list) if (inUse(d, t)) lim(offset, TYPES[t].params[i].min, isState(t, i) ? 0 : TYPES[t].params[i].max);
  for (let k = 0; k < TITLE_LEN; k++) if (d[E.title + k] < 0x20 || d[E.title + k] > 0x7e) { d[E.title + k] = 0x20; n++; }
  for (let k = 0; k < 8; k++) { lim(E.pm + 6 * k, 0, 128); lim(E.pm + 6 * k + 2, 0, list.length); }
  return n;
}
/** The edit buffer as sent, which is also what the unit keeps once it has taken it (1437): values in their ranges, each
 *  parameter of an effect not in use at the value its record names, 0 after the chain, and the three bytes the unit
 *  fills in for each assignment (0AA8: STORE writes the recalled value back into the preset). */
export function prepare(data) {
  const d = Uint8Array.from(data.slice(0, SIZE));
  fit(d);
  const list = paramList(cfgOf(d));
  for (const { t, i, offset } of list) if (!inUse(d, t)) d[offset] = TYPES[t].params[i].unused;
  for (let o = E.an + list.length; o < E.title; o++) d[o] = 0;
  for (let k = 0; k < 8; k++) {
    const o = E.pm + 6 * k;
    if (!((d[E.pmUsed] >> k) & 1)) { d.set(PM_EMPTY, o); continue; }
    const p = list[d[o + 2] - 1];
    d[o + 3] = p ? d[p.offset] : 0;
    d[o + 4] = p ? shiftOf(TYPES[p.t].params[p.i].max) : 5;
    d[o + 5] = 0xff;
  }
  return d;
}
/** 0ABB: how far a controller's product is shifted down for a parameter with this maximum. */
export const shiftOf = (max) => 5 + [0x11, 0x21, 0x41].filter((x) => max >= x).length;

// ---------------------------------------------------------------- packed presets
/** The offsets of the values a packed preset holds, from its first four bytes. */
const kept = (h) => paramList(Math.min(CONFIGS.length - 1, h[2])).filter((p) => inUse(h, p.t)).map((p) => p.offset);
export function pack(d) {
  const out = [...d.slice(0, 4), ...kept(d).map((o) => d[o])];
  let acc = 0, bits = 0;
  for (let i = 0; i < TITLE_LEN; i++) {
    acc = (acc << 7) | (d[E.title + i] & 0x7f); bits += 7;
    if (bits >= 8) { bits -= 8; out.push((acc >> bits) & 0xff); }
    acc &= (1 << bits) - 1;
  }
  out.push(d[E.pmUsed]);
  for (let k = 0; k < 8; k++) if ((d[E.pmUsed] >> k) & 1) out.push(...d.slice(E.pm + 6 * k, E.pm + 6 * k + 3));
  return Uint8Array.from(out);
}
export function unpack(p) {
  const d = initEdit(Math.min(CONFIGS.length - 1, p[2]));
  d.set(p.slice(0, 4), 0); d[E.config] = cfgOf(d);
  let at = 4;
  for (const o of kept(d)) d[o] = p[at++] ?? 0;
  let acc = 0, bits = 0, n = 0;
  for (const b of p.slice(at, at + 14)) {
    acc = (acc << 8) | b; bits += 8;
    while (bits >= 7) { bits -= 7; d[E.title + n++] = (acc >> bits) & 0x7f; }
    acc &= (1 << bits) - 1;
  }
  at += 14;
  d[E.pmUsed] = p[at++] ?? 0;
  for (let k = 0; k < 8; k++) if ((d[E.pmUsed] >> k) & 1) { d.set(p.slice(at, at + 3), E.pm + 6 * k); at += 3; }
  return prepare(d);
}
export const packedLength = (p) => { const n = 4 + kept(p).length + 14; return n + 1 + 3 * [0, 1, 2, 3, 4, 5, 6, 7].filter((k) => (p[n] >> k) & 1).length; };
/** The empty preset (6429): nothing in use, a blank title. */
export const emptyEdit = () => prepare(initEdit(0));

// ---------------------------------------------------------------- messages
export const isMach = (raw) => raw?.[0] === 0xf0 && raw.length >= 6 && raw[1] === 0x1a && raw[2] < 16 && raw[3] === 0x0c && raw[raw.length - 1] === 0xf7;
export const idOf = (raw) => raw[4];
const head = (ctx) => [0xf0, 0x1a, (ctx?.channel ?? 0) & 15, 0x0c];
const make = (ctx, ...b) => [...head(ctx), ...b, 0xf7];
export const pair = (n) => [n & 0x7f, (n >> 7) & 1];
export const pairs = (b) => Array.from(b).flatMap(pair);
export const num = (raw, at) => ((raw[at] ?? 0) & 0x7f) | (((raw[at + 1] ?? 0) & 1) << 7);
const unpair = (raw, at, n) => Uint8Array.from({ length: n }, (_, i) => num(raw, at + 2 * i));

// MERGER (on when the unit leaves the factory) sends every message back that comes in: the editor's own edit buffers
// must not come back as the unit's
const sent = [];
export const isEcho = (raw) => sent.includes(String(Array.from(raw)));
export const msg = {
  hello: (ctx) => make(ctx, 0x41),
  getSetting: (s, ctx) => make(ctx, 0x43, s & 0x7f),
  setting: (s, v, ctx) => (s === 0x40 ? make(ctx, 3, s, ...pair(v)) : make(ctx, 3, s & 0x7f, v & 0x7f)),
  getEdit: (ctx) => make(ctx, 0x45),
  edit: (d, ctx) => { const m = make(ctx, 5, ...Array.from(d.slice(0, E.pmUsed), (v) => v & 0x7f), ...pairs(d.slice(E.pmUsed, SIZE))); sent.push(String(m)); if (sent.length > 24) sent.shift(); return m; },
  getPreset: (n, ctx) => make(ctx, 0x46, ...pair(n)),
  preset: (n, packed, ctx) => make(ctx, 6, ...pair(n), packed.length, ...pairs(packed)),
  /** Preset n is as it left the factory: 1-110 the factory preset, 111-200 empty. */
  presetRom: (n, ctx) => make(ctx, 6, ...pair(n), 2, ...pair(n)),
  getMapEntry: (c, ctx) => make(ctx, 0x48, c & 0x7f),
  mapEntry: (c, n, ctx) => make(ctx, 8, c & 0x7f, ...pair(n)),
  recall: (n, ctx) => make(ctx, 9, ...pair(n)),
  /** Factory preset n into the edit buffer; no stored preset changes. */
  recallFactory: (n, ctx) => make(ctx, 9, n & 0x7f, 0x40),
  /** Stores the edit buffer; it does not fit: nothing changes and the status says so. */
  store: (n, ctx) => make(ctx, 0x0a, ...pair(n)),
  getAll: (ctx) => make(ctx, 0x4b),
  all: (list, ctx) => make(ctx, 0x0b, ...list.flatMap((p, n) => (p ? [p.length, ...pairs(p)] : [2, ...pair(n)]))),
  getMap: (ctx) => make(ctx, 0x4c),
  map: (m, ctx) => make(ctx, 0x0c, ...pairs(Array.from(m).slice(0, 128))),
  getStatus: (ctx) => make(ctx, 0x4d),
};
export const isEdit = (raw) => isMach(raw) && idOf(raw) === 5 && raw.length === 6 + E.pmUsed + 2 * (SIZE - E.pmUsed);
export const editFrom = (raw) => Uint8Array.from([...raw.slice(5, 5 + E.pmUsed), ...unpair(raw, 5 + E.pmUsed, SIZE - E.pmUsed)]);
/** A single preset (06): {n, packed} or {n, rom: true}. */
export const presetFrom = (raw) => (raw[7] === 2 ? { n: num(raw, 5), rom: true } : { n: num(raw, 5), packed: unpair(raw, 8, raw[7]) });
/** The 200 entries of all presets (0B): {packed} or {rom: true}. */
export function presetsFrom(raw) {
  const out = [];
  for (let at = 5; out.length < N_PRESETS && at < raw.length - 1;) {
    const n = raw[at++];
    if (n < 2) break;
    if (n === 2) { out.push({ rom: true }); at += 2; } else { out.push({ packed: unpair(raw, at, n) }); at += 2 * n; }
  }
  return out;
}
/** What must never go to the unit: 0D DE AD / AF unlocks its memory, 0E writes into it (a wrong address stops the unit),
 *  4E reads it; and every message with the product number 08 (the older SGE): from then on the unit reads each edit
 *  buffer in the older form until it is switched off. A preset as 06: when it does not fit, the unit writes over the first
 *  512 bytes of its preset memory (4F15): the editor stores with 05 and 0A, which the unit checks. */
export function harmful(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x1a || raw[2] > 15) return '';
  if (raw[3] === 0x08) return 'This is a message of the older SGE. The Mach II would then misread every edit buffer until it is switched off';
  if (raw[3] === 0x0c && [0x0d, 0x0e, 0x4e].includes(raw[4])) return 'This message opens the memory of the unit. It can stop the unit';
  return raw[3] === 0x0c && raw[4] === 6 ? 'With a full memory this message damages the first presets. Use Store' : '';
}

// ---------------------------------------------------------------- settings (03 s v) and program table
export const S = { bypass: 0, extSwitch: 1, lcdAngle: 2, lock: 3, same: 4, channel: 0x20, omni: 0x21, mptPage: 0x22, merge: 0x23, pm: 0x24, prog: 0x25 };
export const SYS = { current: 0x40, version: 0x41, status: 0x43, map: 0x50, size: 0xd0 };
/** RAM address of each setting. */
export const ADDR = { [S.bypass]: 0x80ad, [S.extSwitch]: 0x80ac, [S.lcdAngle]: 0x80af, [S.lock]: 0x80a7, [S.same]: 0x813c, [S.channel]: 0x80a8, [S.omni]: 0x80aa, [S.mptPage]: 0x80ab, [S.merge]: 0x80a9, [S.pm]: 0x80b1, [S.prog]: 0x80b0 };
export const SETTINGS = Object.keys(ADDR).map(Number).sort((a, b) => a - b);
export function initSystem() {
  const s = new Uint8Array(SYS.size);
  for (const k of SETTINGS) s[k] = k === S.same ? 1 : DEFAULTS[ADDR[k] - 0x80a5];
  s[SYS.version] = 0x18; s[SYS.version + 1] = 1; s[SYS.status] = 1;
  for (let c = 0; c < 128; c++) s[SYS.map + c] = c;
  return s;
}
/** Take a 03 / 08 / 0C / 0D message into the settings s; true when it was one. */
export function applySystem(s, raw) {
  if (!isMach(raw)) return false;
  const k = idOf(raw), sub = raw[5];
  if (k === 3) {
    if (sub === 0x40) s[SYS.current] = num(raw, 6); else if (sub === 0x41) { s[SYS.version] = raw[6]; s[SYS.version + 1] = raw[7]; } else if (sub < 0x40) s[sub] = raw[6];
  } else if (k === 8) s[SYS.map + sub] = num(raw, 6);
  else if (k === 0x0c) s.set(unpair(raw, 5, 128), SYS.map);
  else if (k === 0x0d && raw.length === 8) s[SYS.status] = num(raw, 5);
  else return false;
  return true;
}
export const systemMessages = (s, ctx) => [...SETTINGS.filter((k) => k !== S.same).map((k) => msg.setting(k, s[k], ctx)), msg.map(s.slice(SYS.map), ctx)];
