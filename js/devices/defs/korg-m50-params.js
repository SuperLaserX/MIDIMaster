// Korg M50 family: the parameters of every object, built from the tables read from the OS (korg-m50-data.js), with the
// value texts the unit shows and the group and index of each one's change message (41, 53, 54).
// docs/devices/korg-m50.md.
//
// Every builder takes a model T (korg-m50.js): the tables, the names in its ROM, the places and sizes.

import { withLimits } from './korg-m50-limits.js';
import { tempoBit } from './korg-m50-tempobit.js';
import { layoutOf, banksOf, bankLabel, BANKS } from './korg-m50-layout.js';
export { bankLabel, BANKS };
import { cprintf } from './korg-microx-params.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { fromBase64 } from '../../core/mainlib/format.js';

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 1}`;
export const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
export const pad = (n, w = 3) => String(n).padStart(w, '0');

/** An object as the OS makes it (korg-m50-init.js: literal runs, and repeats from further back). */
export function unpackInit([size, text]) {
  const b = fromBase64(text), out = new Uint8Array(size);
  let at = 0;
  for (let i = 0; i < b.length;) {
    const c = b[i++];
    if (c < 128) { out.set(b.subarray(i, i + c + 1), at); i += c + 1; at += c + 1; continue; }
    const n = ((c & 127) << 8 | b[i]) + 4, back = b[i + 1] << 8 | b[i + 2];
    i += 3;
    for (let k = 0; k < n; k++, at++) out[at] = out[at - back];
  }
  return out;
}

// ------------------------------------------------------------------ names
export const NAME = 24;
export const text = (d, at = 0, n = NAME) => String.fromCharCode(...d.subarray(at, at + n)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
export function putText(d, at, s, n = NAME) { for (let i = 0; i < n; i++) d[at + i] = i < s.length ? s.charCodeAt(i) : 32; return d; }
export const nameBox = (at, label, send, more = {}) => ({ length: NAME, label, help: 'Letters, digits, spaces and signs', get: (d) => text(d, at), set: (d, s) => putText(Uint8Array.from(d), at, s), send, ...more });

// ------------------------------------------------------------------ value texts
/** The texts of one table entry from the value `min` up: strings, runs of numbers [first, step, how many, format], values of their own [value, text]. */
export function textsOf(rows, min, max) {
  const out = new Map();
  let v = min, words = 0;
  for (const r of rows) {
    if (Array.isArray(r) && r.length === 4) { const [a, step, n, f] = r; for (let i = 0; i < n && v <= max; i++, v++) out.set(v, cprintf(f, a + i * step)); } else if (Array.isArray(r)) { out.set(r[0], r[1]); words++; } else { out.set(v++, r); words++; }
  }
  return { map: out, words, runs: rows.length - words };
}
const seen = new Map();
/** How a row's value is shown: {options} for a choice, {format} for an amount. */
export function shown(T, t, min, max) {
  if (t === null || t === undefined) return {};
  if (typeof t === 'string') return { format: (v) => cprintf(t, v) };
  const key = `${T.id}:${t}:${min}:${max}`;
  if (!seen.has(key)) {
    const x = textsOf(T.TEXTS[t], min, max);
    const own = [...x.map].some(([v], i) => v !== min + i); // choices at values of their own
    const choice = own || x.words > 4 || (x.words && max - min < 24) || (!x.words && max - min < 4);
    seen.set(key, choice ? { options: [...x.map].filter(([v]) => v >= min && v <= max) } : { format: (v) => x.map.get(v) ?? String(v) });
  }
  return seen.get(key);
}

// ------------------------------------------------------------------ lists of the model
const stored = (ctx, object, bank, i) => String(ctx?.names?.[object]?.get?.(`${bank}:${i}`) ?? '').trim();
const GM = 6, GD = 16; // korg-m50-layout.js
/** A program as the parts have it: bank * 128 + number. The GM programs count from 1. */
export const programLabel = (T, v) => { const b = v >> 7, n = v & 127; return `${bankLabel(T, 'program', b)}${pad(b >= GM && b <= GD ? n + 1 : n)}`; };
const gmOptions = (T) => (T.gmList ??= Object.entries(T.GM_PROGRAMS).map(([k, name]) => {
  const [, b, n] = /^(GM|g\((?:\d|d)\))(\d+)$/.exec(k);
  const bank = b === 'GM' ? GM : b === 'g(d)' ? GD : GM + Number(b[2]);
  return [bank * 128 + Number(n) - 1, `${k} ${name}`];
}).sort((a, b) => a[0] - b[0]));
export function programOptions(T, ctx) {
  const out = [];
  for (const { id: b } of banksOf(T, 'program')) for (let i = 0; i < 128; i++) out.push([b * 128 + i, `${programLabel(T, b * 128 + i)} ${stored(ctx, 'program', b, i)}`.trim()]);
  return [...out, ...gmOptions(T)];
}
export const ARP_PRESETS = ['UP', 'DOWN', 'ALT1', 'ALT2', 'RANDOM'];
export const patternLabel = (n) => `U${pad(n, 4)}`;
const arpOptions = (T, ctx) => [...ARP_PRESETS.map((n, i) => [i, `P${i} ${n}`]), ...list(T.patterns, (n) => [n + 5, `${patternLabel(n)} ${stored(ctx, 'pattern', 0, n)}`.trim()])];
export const kitLabel = (T, n) => (n >= T.kits ? `${n} (GM)` : pad(n, T.kits > 100 ? 3 : 2));
export const kitOptions = (T, ctx) => list(T.kits + 9, (n) => [n, `${kitLabel(T, n)} ${n >= T.kits ? T.GM_KITS[n] : stored(ctx, 'kit', 0, n)}`.trim()]);
const samples = (names) => names.map((n, i) => [i, `${pad(i, 4)} ${n}`]);
const sampleList = (T, which, bank) => { const b = bank < T[which].length ? bank : 0; return cached(T, `${which}${b}`, () => samples(T[which][b])); };
const cached = (T, k, make) => ((T.lists ??= {})[k] ??= make());
/** Category names: 18 of the programs or combinations, 8 sub-categories each, from the global settings (else the OS's own). */
export function categories(T, ctx, kind, cat = null) {
  const g = ctx?.data?.global?.length >= T.size.global ? ctx.data.global : cached(T, 'init', () => unpackInit(T.INIT.global));
  const [, a, b] = layoutOf(T).global.names[kind];
  return cat === null ? list(18, (i) => text(g, a + 24 * i)) : list(8, (i) => text(g, b + 24 * (8 * Math.min(17, cat) + i)));
}
const numbered = (names) => names.map((n, i) => [i, `${pad(i, 2)} ${n}`]);
const CC = (n) => `CC#${pad(n, 2)}`;
export const KNOB = ['Off', 'Knob Mod. 1 (CC#17)', 'Knob Mod. 2 (CC#19)', 'Knob Mod. 3 (CC#20)', 'Knob Mod. 4 (CC#21)', 'Master Volume', 'Portamento Time (CC#05)', 'Volume (CC#07)', 'Post IFX Pan (CC#08)', 'Pan (CC#10)', 'Expression (CC#11)', 'FX Control 1 (CC#12)', 'FX Control 2 (CC#13)',
  'Cutoff (CC#74)', 'Resonance (CC#71)', 'Filter EG Int. (CC#79)', 'F/A Attack (CC#73)', 'F/A Decay (CC#75)', 'F/A Sustain (CC#70)', 'F/A Release (CC#72)', 'Pitch LFO1 Speed (CC#76)', 'Pitch LFO1 Depth (CC#77)', 'Pitch LFO1 Delay (CC#78)', 'SW 1 Mod. (CC#80)', 'SW 2 Mod. (CC#81)', 'Foot Switch (CC#82)', 'MIDI CC#83', 'MFX Send 1 (CC#93)', 'MFX Send 2 (CC#91)',
  ...list(96, (n) => `MIDI ${CC(n)}`), ...list(18, (n) => `MIDI CC#${102 + n}`)];
const NOTE_CC = [[-1, 'Off'], ...list(128, (n) => [n, noteName(n)]), ...list(120, (n) => [128 + n, `CC#${pad(n)}`])];
const CHANNELS = list(16, (n) => [n, pad(n + 1, 2)]);
/** What a number in the Drum Track field is: a preset, or a user pattern. */
const trackPatterns = (T, user) => cached(T, user ? 'dtUser' : 'dt', () => (user ? list(1000, (n) => [n, `U${pad(n)}`]) : samples(T.DRUM_TRACKS)));
export const effectOptions = (T, max) => cached(T, `fx${max}`, () => T.EFFECTS.slice(0, max + 1).map((e, i) => [i, `${pad(i)} ${e[0]}`]));

/** The parts of a parameter whose list belongs to the model: '*name' in the tables. */
function modelList(T, name, p, o) {
  const at = p.offset;
  const live = (make) => ({ options: make(null), dynamic: (_d, ctx) => ({ options: make(ctx) }) });
  switch (name) {
    case 'pcat': return { ...live((ctx) => numbered(categories(T, ctx, 'program'))), relayout: true };
    case 'ccat': return { ...live((ctx) => numbered(categories(T, ctx, 'combi'))), relayout: true };
    case 'psub': case 'csub': {
      const make = (d, ctx) => numbered(categories(T, ctx, name === 'psub' ? 'program' : 'combi', d ? d[at] & 31 : 0));
      return { max: 7, options: make(), dynamic: (d, ctx) => ({ options: make(d, ctx) }) };
    }
    case 'knob': return { options: (T.knobs ?? KNOB).map((n, i) => [i, n]) };
    case 'arp': return live((ctx) => arpOptions(T, ctx));
    case 'program': return {
      ...live((ctx) => programOptions(T, ctx)), whole: true, get: (d) => (d[at + 1] << 7) | (d[at] & 127), set: (d, v) => { d[at] = v & 127; d[at + 1] = v >> 7; },
      dynamic: (d, ctx) => { const v = (d[at + 1] << 7) | (d[at] & 127), options = programOptions(T, ctx); return { options: options.some(([x]) => x === v) ? options : [...options, [v, programLabel(T, v)]] }; },
    };
    case 'dt': return { options: trackPatterns(T, false), dynamic: (d) => { const user = d[at + 2] & 1, options = trackPatterns(T, user), v = (d[at] << 8) | d[at + 1]; return { options: options.some(([x]) => x === v) ? options : [...options, [v, `[${v}]`]] }; } };
    case 'ms': return { whole: true, max: 4095, options: undefined, dynamic: (d, ctx) => {
      if (o.kitAt === at && isDrums(d[T.at.mode] & 7)) return { label: 'Drum Kit', options: kitOptions(T, ctx), min: 0, max: T.kits + 8 };
      return known(sampleList(T, 'samples', d[at - 1]), ((d[at] << 8) | d[at + 1]) & 0xfff);
    } };
    case 'ds': return { max: 65535, options: undefined, dynamic: (d) => known(sampleList(T, 'drumSamples', d[at - 1]), (d[at] << 8) | d[at + 1]) };
    case 'fxpan': return { format: (v) => (v === 0 ? 'RND' : v < 64 ? `L${pad(v)}` : v === 64 ? 'C064' : `R${pad(v)}`) };
    case 'ch': return { options: p.max === 16 ? [...CHANNELS, [16, 'Gch']] : CHANNELS };
    case 'dtch': return { options: [...CHANNELS, [16, o.object === 'song' ? 'Tch' : 'Gch']] };
    case 'notecc': return { options: NOTE_CC };
    case 'notex': return { options: [[-1, 'Off'], ...list(128, (n) => [n, noteName(n)])] };
    default: { const own = T.modelLists?.[name]?.(T, p, o); if (!own) throw new Error(`list ${name}`); return own; }
  }
}
const known = (options, v) => (v < options.length ? { options, min: 0, max: options.length - 1 } : { options: [...options, [v, `[${v}]`]], min: 0, max: v });

// ------------------------------------------------------------------ parameters from the tables
/** 'u8.3.2' -> the field: width 2 from bit 3. */
export function field(kind) {
  const [, s, wide, , sh, w] = /^([us])(8|16)(\.(\d+)\.(\d+))?$/.exec(kind);
  return { ...(wide === '16' ? { size: 2 } : {}), ...(s === 's' ? { signed: true } : {}), ...(w ? { shift: Number(sh), bits: Number(w) } : {}) };
}
/** Lists of plain numbers that name a thing. */
const PICKED = /Channel$|Prog MIDI Ch$|^Control Surface (Timbre|Track)$|^Formant Motion$/;
/** rows [page, card, label, offset, kind, min, max, text, group, index] -> parameters.
 *  o: { T, prefix, object, base (offset), group (added to the group), section(page, card), card(name), kitAt } */
export function fromRows(rows, o) {
  const { T } = o;
  return rows.map((r, i) => {
    const [page, card, label, at, kind, min, max, t, g, index] = r;
    const p = { key: `${o.prefix}${i}`, label, group: o.card ? o.card(card) : card, section: o.section(page, card), offset: at + (o.base ?? 0), min, max, ...field(kind), ...(g ? { g: g + (o.group ?? 0), i: index } : {}) };
    if (o.object === 'global' && min === -1) { p.wire = (v) => v + 1; p.dynamic = (d) => (readParam(d, p) === max ? { whole: true } : {}); } // in a change message the first choice is 0; the OS cuts the last one off
    if (typeof t === 'string' && t[0] === '*') {
      if (t === '*fx') return { ...p, fxType: true };
      return { ...p, ...modelList(T, t.slice(1), p, o) };
    }
    Object.assign(p, shown(T, t, min, max));
    if (PICKED.test(label) && !p.options) { const f = p.format ?? String; p.options = list(max - min + 1, (k) => [min + k, f(min + k)]); delete p.format; }
    if (/^Bank Select/.test(label)) p.input = 'number';
    // the OS has these rules (08450DD8, 084BED4C); the names of the samples' start points are in its wave ROM, not in its program
    if (/^(Timbre|Track)$/.test(page) && label === 'Bus Select') p.help = 'DKit: the buses of the drum kit. Only for drum programs: with another program the unit sets L/R.';
    if (o.object === 'kit' && label === 'Start Offset') p.help = 'A sample has 0 to 8 start points. The unit limits a change to the points the sample has: read the kit again to see it.';
    // stored as the number of the effect it goes to; the list and the change message count from the first one possible
    // a timbre's status is 0, 1, 3, 4 in the data (2 is a song track's BTH)
    if (page === 'Timbre' && label === 'Status') { const o = p.offset; p.get = (d) => { const v = d[o] >> 5; return Math.min(3, v > 1 ? v - 1 : v); }; p.set = (d, v) => { d[o] = (d[o] & 31) | ((v > 1 ? v + 1 : v) << 5); }; }
    // two values that the unit does not take from a change message: it reads DKit as L/R already, and it leaves out a song's Gch (M3)
    const alone = card === 'Drum Track Program' && label === 'Bus Select' ? 1 : T.karma && o.object === 'song' && /^IFX\d$/.test(card) && label === 'Control Channel' ? 16 : null;
    if (alone !== null) { const was = p.dynamic; p.dynamic = (d, ctx) => ({ ...was?.(d, ctx), ...(readParam(d, p) === alone ? { whole: true } : {}) }); }
    if (label === 'Chain to') { const first = Number(card.at(-1)) + 1, o = p.offset; p.get = (d) => (d[o] & 15) - first; p.set = (d, v) => { d[o] = (d[o] & 0xf0) | (v + first); }; }
    return p;
  });
}

// ------------------------------------------------------------------ effects
/** The effect blocks of a program, combination and song: type byte, its 64 bytes of settings before it, the highest type. */
export const BLOCKS = [
  ...list(5, (n) => ({ key: `IFX${n + 1}`, type: 0x58 + 0x4c * n, next: n < 4 ? 0x58 + 0x4c * (n + 1) : null, before: n ? 0x58 + 0x4c * (n - 1) : null, group: 0x45 + n, chain: true })),
  { key: 'MFX1', type: 0x1d4, next: 0x218, before: null, group: 0x4b }, { key: 'MFX2', type: 0x218, next: null, before: 0x1d4, group: 0x4c }, { key: 'TFX', type: 0x260, next: null, before: null, group: 0x4e },
];
export const DATA = 0x40;
export const fxGroup = (T, object, b) => b.group + layoutOf(T).groups.effects[object];
export const settingsOf = (T, type) => T.EFFECTS[type]?.[2] ?? [];
export function readSetting(d, base, r) {
  const at = base + r[1];
  const raw = (d[at] | (d[at + 1] << 8) | (d[at + 2] << 16) | (d[at + 3] << 24)) >>> 0;
  const v = Math.floor(raw / 2 ** r[2]) % 2 ** r[3];
  return r[4] && v >= 2 ** (r[3] - 1) ? v - 2 ** r[3] : v;
}
export function writeSetting(d, base, r, v) {
  for (let k = 0; k < r[3]; k++) { const b = r[2] + k, at = base + r[1] + (b >> 3), m = 1 << (b & 7); if (Math.floor(v / 2 ** k) & 1) d[at] |= m; else d[at] &= ~m; }
}
/** A new type starts with its own first values, as on the unit. */
export function loadEffect(T, d, b, type) {
  d[b.type] = type;
  d.fill(0, b.type - DATA, b.type);
  for (const r of settingsOf(T, type)) writeSetting(d, b.type - DATA, r, r[7]);
}
// the effects from T.double on need two effects' power: the next one is not used
const isDouble = (T, d, at) => at !== null && at !== undefined && d[at] >= T.double;
/** Whether the block before takes this block's power. */
export const taken = (T, d, b) => isDouble(T, d, b.before);
function typeParam(T, p, b) {
  const DOUBLE = T.double, top = b.next ? T.EFFECTS.length - 1 : DOUBLE - 1;
  return {
    ...p, label: 'Type', max: top, options: effectOptions(T, top), relayout: true, whole: true, get: (d) => d[b.type], set: (d, v) => { if (v !== d[b.type]) loadEffect(T, d, b, v); },
    dynamic: (d) => (taken(T, d, b) ? { help: `Not used: ${BLOCKS[BLOCKS.indexOf(b) - 1].key} needs the power of two effects`, ...(d[b.type] < DOUBLE ? { options: effectOptions(T, DOUBLE - 1), max: DOUBLE - 1 } : {}) }
      : b.next && isDouble(T, d, b.next) && d[b.type] < DOUBLE ? { options: effectOptions(T, DOUBLE - 1), max: DOUBLE - 1 } : {}),
  };
}
/** The settings of a block: parameter k is the k-th setting of the type in it now. */
export function effectParams(T, object, b, { prefix, section }) {
  // Auto Reverse: with Rec Mode Multi the unit takes no longer time than this
  const top = (d, r) => (r[0] === 'Reverse Time [msec]' && readSetting(d, base, row(d, 0)) ? 222 : r[6]);
  const row = (d, k) => settingsOf(T, d[b.type])[k];
  const base = b.type - DATA, slots = Math.max(...T.EFFECTS.map((e) => e[2].length));
  return list(slots, (k) => {
    return {
      key: `${prefix}${b.key}_${k}`, label: `Setting ${k + 1}`, group: b.key, section: section(b), offset: base, size: 1, min: -32768, max: 32767, fx: b.key, g: fxGroup(T, object, b), generator: true,
      index: (d) => row(d, k)?.[9],
      get: (d) => { const r = row(d, k); return r ? readSetting(d, base, r) : 0; },
      set: (d, v) => {
        const r = row(d, k);
        if (!r) return;
        writeSetting(d, base, r, Math.max(r[5], Math.min(top(d, r), v)));
        tempoBit(T, d[b.type], settingsOf(T, d[b.type]), r, (x) => readSetting(d, base, x), (at, m, on) => { if (on) d[base + at] |= m; else d[base + at] &= ~m; });
      },
      dynamic: (d) => {
        const r = row(d, k);
        if (!r) return { hidden: true };
        return { label: r[0], min: r[5], max: Math.max(top(d, r), readSetting(d, base, r)), options: null, format: null, ...shown(T, r[8], r[5], r[6]), ...(r[10] ? { readOnly: true } : {}) };
      },
    };
  });
}
const FX_ROW = new Map([['IFX1', 0], ['IFX2', 1], ['IFX3', 2], ['IFX4', 3], ['IFX5', 4], ['MFX1', 5], ['MFX2', 6], ['TFX', 7]]);
const withTypes = (T, params) => params.map((p) => (p.fxType ? typeParam(T, p, BLOCKS[FX_ROW.get(p.group)]) : p));

// ------------------------------------------------------------------ Tone Adjust
const OSC_TA = ['Tune', 'Transpose', 'MS/DKit Select', 'MS Bank', 'MS/DKit Min #', 'MS/DKit Max #', 'Start Offset', 'Drive', 'Low Boost', 'Pitch Slope', 'LFO1 Waveform', 'LFO2 Waveform', 'Amp LFO1 Int', 'Amp LFO2 Int', 'Filter LFO1 Int A', 'Filter LFO1 Int B', 'Filter LFO2 Int A', 'Filter LFO2 Int B', 'Pitch LFO1 AMS Int', 'Pitch LFO2 AMS Int'];
const EG = ['Attack Time', 'Decay Time', 'Sustain Level', 'Release Time'];
const LFO_TA = ['Speed', 'Fade', 'Delay', 'Stop'];
export const TONE_ADJUST = ['Off', 'Filter Cutoff', 'Filter Resonance', 'Filter EG Intensity', 'Amp Velocity Intensity', ...['F/A EG', 'Filter EG', 'Amp EG', 'Pitch EG'].flatMap((n) => EG.map((e) => `${n} ${e}`)),
  'Pitch LFO1 Intensity', ...[1, 2].flatMap((n) => LFO_TA.map((l) => `LFO${n} ${l}`)), 'Common LFO Speed', 'Unison', 'Number of Voices', 'Detune', 'Thickness', '[OSC1&2] Pitch Stretch', 'Hold', 'Reverse',
  ...[1, 2].flatMap((n) => OSC_TA.map((l) => `[OSC${n}] ${l}`))];
/** The byte that stands for a list position, and back. */
export const taByte = (n) => (n < 35 ? n : n < 58 ? n + 13 : (n - 7) | 0x80);
export const taIndex = (b) => { const n = b < 35 ? b : b >= 48 && b <= 70 ? b - 13 : b >= 0xb3 && b <= 0xc6 ? (b & 0x7f) + 7 : 0; return n; };
const PROG = new Set([25, 29, 31, 36, 37, 40, 41, 60, 61]);
function taRange(T, n) {
  const one = { 0: [0, 0], 19: [0, 0], 25: [-1, 1], 29: [-1, 1], 31: [0, 1], 32: [2, 6], 34: [0, 9], 33: [0, 99], 35: [-12, 12], 36: [0, 1], 37: [-1, 1] };
  if (one[n]) return one[n];
  const o = n >= 58 ? n - 20 : n;
  const osc = { 38: [-1200, 1200], 39: [-60, 60], 40: [-1, 4095], 41: [0, T.samples.length - 1], 42: [0, 4095], 43: [0, 4095], 44: [0, 8], 45: [0, 99], 46: [0, 99], 47: [-10, 20], 48: [0, 17], 49: [0, 17], 56: [-115, 115], 57: [-115, 115] };
  return osc[o] ?? [-99, 99];
}
function taShown(T, n) {
  const [min, max] = taRange(T, n), o = n >= 58 ? n - 20 : n;
  if (n === 25 || n === 29 || n === 37) return { min, max, options: [[-1, 'PROG'], [0, 'Off'], [1, 'On']], format: null };
  if (n === 31 || n === 36) return { min, max, options: [[0, 'Off'], [1, 'On']], format: null };
  if (o === 41) return { min, max, options: T.bankWords.map((x, i) => [i, x]), format: null };
  if (o === 48 || o === 49) return { min, max, format: null, ...shown(T, T.lfoWaves, min, max) };
  if (o === 40) return { min, max, options: null, format: (v) => (v < 0 ? 'PROG' : pad(v, 4)) };
  return { min, max, options: null, format: (v) => (min < 0 ? cprintf('%+d', v) : String(v)) };
}
const setS16 = (d, at, v) => { d[at] = (v >> 8) & 255; d[at + 1] = v & 255; };
/** The unit's own answer to 74: slider values 0, switches off (08433ED0). */
const TA_HELP = 'When the page reads the sound being edited, the unit gives 0 and Off here. A program of the memory comes as it is stored.';
/** 8 sliders and 8 switches: a destination and its value. at: the sliders' place (the switches 32 bytes on), g: the group. */
export function toneAdjust(T, { at, g, prefix, section, help, part }) {
  // the M3's RADIAS programs have a list of their own: T.adjustOf(d, part, the EDS list) -> [{ name, byte, min, max, options | format }], or null
  const own = (d) => T.adjustOf?.(d, part, COMMON_TA(T)) ?? null, place = (l, d, a) => Math.max(0, l.findIndex((x) => x.byte === d[a]));
  const slot = (n, sw) => {
    const a = at + (sw ? 0x20 : 0) + 4 * n, first = sw ? 3 * n : 24 + 2 * n, name = `${sw ? 'Switch' : 'Slider'} ${n + 1}`, key = `${prefix}${sw ? 'w' : 's'}${n}`;
    const base = { section, group: `Tone Adjust ${sw ? 'Switches' : 'Sliders'}`, g };
    return [
      { ...base, key: `${key}d`, label: name, offset: a, min: 0, max: TONE_ADJUST.length - 1, options: TONE_ADJUST.map((x, i) => [i, x]), i: first, whole: true, relayout: true, get: (d) => { const l = own(d); return l ? place(l, d, a) : taIndex(d[a]); },
        set: (d, v) => { const l = own(d); if (l) { const x = l[v]; if (!x || d[a] === x.byte) return; d[a] = x.byte; setS16(d, a + 2, Math.max(x.min, Math.min(x.max, 0))); return; } if (taIndex(d[a]) === v) return; d[a] = taByte(v); const [lo, hi] = taRange(T, v); setS16(d, a + 2, PROG.has(v) && lo < 0 ? -1 : Math.max(lo, Math.min(hi, 0))); },
        ...(T.adjustOf ? { dynamic: (d) => { const l = own(d); return l ? { max: l.length - 1, options: l.map((x, i) => [i, x.name]) } : {}; } } : {}) },
      ...(sw ? [{ ...base, key: `${key}o`, label: `${name} On`, offset: a + 1, shift: 0, bits: 1, min: 0, max: 1, options: [[0, 'Off'], [1, 'On']], i: first + 1, help }] : []),
      { ...base, key: `${key}v`, label: `${name} Value`, offset: a + 2, size: 2, signed: true, min: -1200, max: 4095, i: first + (sw ? 2 : 1), help: sw ? undefined : help, dynamic: (d) => {
        const l = own(d), n1 = l ? place(l, d, a) : taIndex(d[a]);
        if (n1 === 0 || (!l && n1 === 19)) return { hidden: true };
        return l ? { min: l[n1].min, max: l[n1].max, options: l[n1].options ?? null, format: l[n1].format ?? null } : { ...taShown(T, n1), whole: [40, 41, 42, 43].includes(n1 >= 58 ? n1 - 20 : n1) };
      } },
    ];
  };
  return [...list(8, (n) => slot(n, false)), ...list(8, (n) => slot(n, true))].flat();
}
/** The EDS list in the same form. */
const COMMON_TA = (T) => cached(T, 'taCommon', () => TONE_ADJUST.map((name, n) => ({ name, ...taShown(T, n) })));

// Bytes that no parameter covers (program 59h, 13Eh, 27Bh and so on) are kept as read and sent with the whole object. No page: neither
// program of the family has a table or code address of them, and in the factory sounds they do not depend on the sound. docs/devices/korg-m50.md.

// ------------------------------------------------------------------ program
export const PROGRAM_SECTIONS = ['Play', 'Basic', 'OSC1', 'Filter1', 'Amp1', 'LFO1', 'OSC2', 'Filter2', 'Amp2', 'LFO2', 'Common', 'Arp/Drum', 'Tone Adjust', 'Insert FX', 'Master FX'].map((k) => ({ key: k, label: k }));
const COMMON_PAGE = { 'Osc/Pitch': 'Common', 'AMS Mixer': 'Common', LFO: 'Common' };
const OSC_PAGE = { 'Osc/Pitch': 'OSC', LFO: 'LFO', Filter: 'Filter', Amp: 'Amp', 'AMS Mixer': 'LFO' };
/** Oscillator Mode: 0 Single, 1 Double, 2 Drums, 5 Double Drums (the KROME); 3 and 4 have no name. Double has oscillator 2; Drums only the kit in multisample 1. */
export const isDrums = (m) => m === 2 || m === 5, hasOsc2 = (m) => m === 1 || m === 5;
const withMode = (T, p, hide) => ({ ...p, dynamic: (d, ctx) => (hide(d[T.at.mode] & 7) ? { hidden: true } : p.dynamic?.(d, ctx) ?? {}) });
export function programParams(T) {
  const L = layoutOf(T);
  const common = withTypes(T, fromRows(T.PROGRAM, { T, prefix: 'p', object: 'program', section: (page) => COMMON_PAGE[page] ?? page }))
    .map((p) => (p.label === 'Oscillator Mode' ? { ...p, whole: true, relayout: true, options: p.options.filter(([v, t]) => t !== String(v)) } : /^OSC2 /.test(p.label) ? withMode(T, p, (m) => !hasOsc2(m)) : p));
  const kitAt = T.OSCILLATOR.find((r) => r[2] === 'Multisample')[3];
  const osc = [1, 2].flatMap((n) => fromRows(T.OSCILLATOR, { T, prefix: `o${n}_`, object: 'program', base: n === 2 ? T.osc2 : 0, group: n === 2 ? 0x10 : 0, kitAt: kitAt + (n === 2 ? T.osc2 : 0), section: (page) => `${OSC_PAGE[page]}${n}`, card: (c) => `${/^AMS Mixer|^LFO/.test(c) ? `OSC${n} ` : ''}${c}${/^(Multisample|Oscillator|Pitch|Portamento|Filter|Amp|Pan)/.test(c) ? ` (OSC${n})` : ''}` })
    .map((p) => {
      const ms = /^Multisample (\d)/.exec(p.group)?.[1];
      if (ms && p.label === 'Bank') p = { ...p, whole: true, relayout: true };
      const notKit = ms && !(ms === '1' && p.label === 'Multisample');
      return ms || n === 2 ? withMode(T, p, (m) => (n === 2 && !hasOsc2(m)) || (notKit && isDrums(m))) : p;
    }));
  const fx = BLOCKS.flatMap((b) => effectParams(T, 'program', b, { prefix: 'f', section: (x) => (x.chain ? 'Insert FX' : 'Master FX') }));
  const all = [...common, ...osc, ...toneAdjust(T, { at: L.adjustAt, g: L.groups.adjust.program, prefix: 'ta', section: 'Tone Adjust', help: TA_HELP }), ...fx];
  return withLimits(all);
}
// ------------------------------------------------------------------ combination and song
export const PART = 0x70, PARTS = 16;
export const partOffset = (T, t) => layoutOf(T).partsAt + PART * t;
const PART_WORD = { combi: 'Timbre', song: 'Track' };
export const SOUND_SECTIONS = ['Common', 'Arp/Drum', 'Insert FX', 'Master FX'].map((k) => ({ key: k, label: k }));
export const partSections = (object) => list(PARTS, (t) => ({ key: `t${t}`, label: `${PART_WORD[object]} ${t + 1}` }));
function soundParams(T, object) {
  const [rows, part] = object === 'combi' ? [T.COMBI, T.TIMBRE] : [T.SONG, T.TRACK], ta = layoutOf(T).groups.adjust[object];
  const fxSection = (card) => (/^IFX/.test(card) ? 'Insert FX' : 'Master FX');
  const common = withTypes(T, fromRows(rows, { T, prefix: object[0], object, section: (page, card) => (page === 'Effects' ? fxSection(card) : page) }));
  const fx = BLOCKS.flatMap((b) => effectParams(T, object, b, { prefix: `${object[0]}f`, section: (x) => fxSection(x.key) }));
  const parts = list(PARTS, (t) => [
    ...fromRows(part, { T, prefix: `${object[0]}t${t}_`, object, base: partOffset(T, t), group: t, section: () => `t${t}`, card: (c) => c }),
    ...toneAdjust(T, { at: partOffset(T, t) + 0x30, g: ta + t, prefix: `${object[0]}a${t}_`, section: `t${t}`, part: t }),
  ].map((p) => ({ ...p, part: t }))).flat();
  return [...common, ...fx, ...parts];
}
export function combiParams(T) {
  const all = soundParams(T, 'combi');
  return withLimits(all);
}

// ------------------------------------------------------------------ song
// After the bytes that a combination has too (the M50: 0xA44): control (RPPR, meter, tempo), 16 track names, 100 user patterns, RPPR.
const SONG_AT = { playTempo: 0x318, rppr: 0xa44, meter: 0xa46, tempo: 0xa48, tracks: 0xa54, trackStep: 0x24, patterns: 0x1094, patternStep: 0x20, keys: 0x1d14, keyStep: 8 };
/** Where the parts of a song are; the KROME has 54h bytes more before the tracks. */
export const songAt = (T) => { const x = T.size.song - 8468, s = layoutOf(T).songShift; return { ...SONG_AT, rppr: SONG_AT.rppr + s, meter: SONG_AT.meter + s, tempo: SONG_AT.tempo + s, tracks: SONG_AT.tracks + x, patterns: SONG_AT.patterns + x, keys: SONG_AT.keys + x }; };
export const PATTERNS = 100, RPPR_KEYS = [37, 108];
const METER_NOTE = [2, 4, 8, 16];
export const meterText = (v) => (v === 0 ? '--' : `${(v & 15) + 1}/${METER_NOTE[(v >> 4) & 3] ?? '?'}`);
const METERS = METER_NOTE.flatMap((_, k) => list(16, (n) => [(k << 4) | n, meterText((k << 4) | n)]));
const meters = (v) => (METERS.some(([x]) => x === v) ? METERS : [...METERS, [v, `[${v}]`]]);
const meterParam = (p) => ({ min: 0, max: 255, ...p, options: METERS, dynamic: (d) => ({ options: meters(d[p.offset]) }) });
/** An RPPR key's pattern: 0-99 the song's, 1000 on the presets, 2000 on the user Drum Track patterns. */
const rpprGet = (d, a) => { const hi = d[a + 4], lo = d[a]; return hi < 0x80 ? (hi << 8) | lo : hi < 0xc0 ? 1000 + ((hi - 0x80) << 8) + lo : 2000 + ((hi - 0xc0) << 8) + lo; };
function rpprSet(d, a, v) { const [base, hi] = v >= 2000 ? [2000, 0xc0] : v >= 1000 ? [1000, 0x80] : [0, 0]; d[a] = (v - base) & 255; d[a + 4] = hi + ((v - base) >> 8); }
/** The KROME's Track View page: 54h bytes at A4C, from its settings table (group E7) and the word lists of its Setup window. A row shows a
 *  track (0-15) or the master track (16). No parameter message reaches them: they go with the song's details. */
const VIEW = 0xa4c, VIEW_ROWS = 17;
const CC_USES = { 1: 'JS+Y', 2: 'JS-Y', 4: 'Pedal', 5: 'Portamento Time', 7: 'Volume', 8: 'PostIFXPan', 10: 'Pan', 11: 'Expression', 12: 'FX Ctrl 1', 13: 'FX Ctrl 2', 14: 'ARP On/Off', 16: 'Ribbon', 17: 'Knob Mod. 1', 18: 'Value Slider', 19: 'Knob Mod. 2', 20: 'Knob Mod. 3', 21: 'Knob Mod. 4', 22: 'ARP Gate', 23: 'ARP Velocity', 24: 'ARP Swing', 25: 'ARP Step', 64: 'Damper', 65: 'Portamento SW', 66: 'Sostenuto', 67: 'Soft', 70: 'F/A Sustain', 71: 'Resonance', 72: 'F/A Release', 73: 'F/A Attack', 74: 'Cutoff', 75: 'F/A Decay', 76: 'Pitch LFO1 Speed', 77: 'Pitch LFO1 Depth', 78: 'Pitch LFO1 Delay', 79: 'Filter EG-Int.', 80: 'SW1 Mod.', 81: 'SW2 Mod.', 82: 'Foot Switch', 83: 'MIDI #83', 91: 'MFX Send 2', 92: 'IFX SW', 93: 'MFX Send 1', 94: 'MFX SW', 95: 'TFX SW' };
const VIEW_SHOWS = ['none', 'PolyAfter', ...list(120, (n) => `CC#${pad(n, 3)}${CC_USES[n] ? ` (${CC_USES[n]})` : ''}`), 'Program', 'AfterT', 'Bend', 'Exclusive'];
const VIEW_NOTES = ['oct.Layer', 'All Notes', ...list(10, (n) => `C${n - 1}~`), 'G#8~', 'Auto'];
function trackView() {
  const named = (names) => names.map((n, i) => [i, n]), base = { section: 'Track View', whole: true, generator: false }, onOff = named(['Off', 'On']);
  const bit = (key, label, group, offset, shift, options = onOff) => ({ ...base, key, label, group, offset, shift, bits: 1, min: 0, max: 1, options });
  return [
    { ...bit('sv_t', 'Time Scale', 'Track View', VIEW, 6, named(['Close', 'Wide'])), help: 'On the unit\'s Track View screen. Close: 4 or 5 bars of 4/4. Wide: 8 or 9. The unit resets this page\'s settings at power off.' }, { ...bit('sv_p', 'Play Scroll', 'Track View', VIEW, 5, named(['Sweep', 'Crawl'])), help: 'Sweep: the location bar moves to the end, then the next bars appear. Crawl: the location bar stays, the tracks move bar by bar.' },
    ...list(VIEW_ROWS, (r) => { const group = `Row ${pad(r + 1, 2)}`, at = VIEW + 0x14 + 4 * r; return [
      { ...base, key: `sv${r}t`, label: 'Track', group, offset: VIEW + 1 + r, min: 0, max: 16, options: list(17, (t) => [t, t < 16 ? `Track ${pad(t + 1, 2)}` : 'Master Track']) },
      ...(r < 16 ? [
        { ...base, key: `sv${r}n`, label: 'Note Display', group, offset: at, shift: 0, bits: 4, min: 0, max: 13, options: named(VIEW_NOTES) },
        bit(`sv${r}d`, 'Dr', group, VIEW + 0x12 + (r < 8 ? 1 : 0), r & 7), bit(`sv${r}a`, 'Names', group, at, 4), bit(`sv${r}v`, 'Velocity', group, at, 5),
        { ...base, key: `sv${r}c`, label: 'Shows', group, offset: at + 1, min: 0, max: 125, options: named(VIEW_SHOWS) },
      ] : [bit('sv16a', 'Names', group, VIEW, 4)]),
    ]; }).flat(),
  ];
}
export function songParams(T) {
  const all = soundParams(T, 'song');
  const S = songAt(T), whole = { whole: true };
  const control = [
    ...(T.karma ? [] : [{ key: 'so_t', label: 'Tempo', section: 'Song', group: 'Song', offset: S.playTempo, size: 2, min: 4000, max: 30000, format: (v) => (v / 100).toFixed(2), g: 124, i: 0 }]),
    { key: 'so_u', label: 'Tempo at the start', section: 'Song', group: 'Song', offset: S.tempo, size: 2, min: 4000, max: 30000, format: (v) => (v / 100).toFixed(2), ...whole },
    meterParam({ key: 'so_m', label: 'Meter', section: 'Song', group: 'Song', offset: S.meter, ...whole }),
    { key: 'so_r', label: 'RPPR', section: 'Song', group: 'Song', offset: S.rppr, shift: 7, bits: 1, min: 0, max: 1, options: [[0, 'Off'], [1, 'On']], ...whole },
  ];
  const patterns = list(PATTERNS, (k) => { const at = S.patterns + S.patternStep * k, card = `Pattern U${pad(k, 2)}`; return [
    { key: `sp${k}l`, label: 'Length', section: 'Patterns', group: card, offset: at + 24, min: 0, max: 255, format: (v) => `${v}`, input: 'number', readOnly: true, help: 'In measures. The notes are in the unit: change it there.' },
    { ...meterParam({ key: `sp${k}m`, label: 'Meter', section: 'Patterns', group: card, offset: at + 25 }), readOnly: true },
  ]; }).flat();
  const presets = cached(T, 'rppr', () => T.DRUM_TRACKS.slice(1).map((n, i) => [1001 + i, `P${pad(i + 1)} ${n}`]));
  const patternOptions = (d) => [...list(PATTERNS, (k) => [k, `U${pad(k, 2)} ${d ? text(d, S.patterns + S.patternStep * k) : ''}`.trim()]), ...presets];
  const keys = list(RPPR_KEYS[1] - RPPR_KEYS[0] + 1, (j) => {
    const n = RPPR_KEYS[0] + j, at = S.keys + S.keyStep * n, group = noteName(n), base = { section: 'RPPR', group, ...whole };
    return [
      { ...base, key: `sr${n}a`, label: 'Assign', offset: at + 2, shift: 4, bits: 1, min: 0, max: 1, options: [[0, 'Off'], [1, 'On']] },
      { ...base, key: `sr${n}p`, label: 'Pattern', offset: at, min: 0, max: 2999, options: patternOptions(null), get: (d) => rpprGet(d, at), set: (d, v) => rpprSet(d, at, v), dynamic: (d) => { const o = patternOptions(d), v = rpprGet(d, at); return { options: o.some(([x]) => x === v) ? o : [...o, [v, v >= 2000 ? `Drum Track user ${v - 2000}` : `[${v}]`]] }; } },
      { ...base, key: `sr${n}t`, label: 'Track', offset: at + 1, shift: 0, bits: 4, min: 0, max: 15, options: list(16, (k) => [k, pad(k + 1, 2)]) },
      { ...base, key: `sr${n}s`, label: 'Shift', offset: at + 3, signed: true, min: -12, max: 12, format: (v) => cprintf('%+03d', v) },
      { ...base, key: `sr${n}m`, label: 'Mode', offset: at + 2, shift: 0, bits: 2, min: 0, max: 2, options: [[0, 'Once'], [1, 'Manual'], [2, 'Endless']] },
      { ...base, key: `sr${n}y`, label: 'Sync', offset: at + 1, shift: 4, bits: 2, min: 0, max: 3, options: [[0, 'Off'], [1, 'Beat'], [2, 'Measure'], [3, 'SEQ']] },
    ];
  }).flat();
  const every = [...all, ...control, ...patterns, ...keys, ...(T.trackView ? trackView() : [])];
  return withLimits(every);
}

// ------------------------------------------------------------------ global
export const GLOBAL_SECTIONS = ['Basic', 'MIDI', 'Controllers', 'User Scale', 'Categories', 'External'].map((k) => ({ key: k, label: k }));
const GLOBAL_PAGE = { Basic: 'Basic', 'Arpeggiator / Drum Track': 'Basic', System: 'Basic', 'Memory Protect': 'Basic', 'MIDI Basic': 'MIDI', 'MIDI Routing': 'MIDI', 'MIDI Filter': 'MIDI' };
/** The unit keeps its own values of these bytes when it receives the global settings. */
export const setupState = { n: 0 };
export const SETUPS = 128;
export function globalParams(T) {
  const G = layoutOf(T).global, KEPT = G.kept, { at: SETUP_AT, size: SETUP, used: USED } = G.setups, setupOptions = (d) => list(SETUPS, (i) => [i, `${pad(i)} ${text(d, SETUP_AT + SETUP * i)}`]);
  const rows = fromRows(T.GLOBAL, { T, prefix: 'g', object: 'global', section: (_p, card) => T.globalPages?.[card] ?? GLOBAL_PAGE[card] ?? 'Controllers' })
    .map((p) => (KEPT.includes(p.offset) ? { ...p, readOnly: true, generator: false, help: 'Set it on the unit: it keeps its own value when it receives the global settings.' } : p))
    .map((p) => (/^(Velocity|After Touch) Curve/.test(p.label) ? { ...p, options: list(p.max + 1, (v) => [v, `Curve ${v + 1}`]) } : p))
    .map((p) => (T.globalSendOnly(p.g) ? { ...p, whole: true } : p)); // (the OS counts no settings in these groups for a change message: it ignores one)
  const cents = { signed: true, min: -99, max: 99, format: (v) => cprintf('%+03d', v), section: 'User Scale' };
  const scales = [...list(16, (s) => NOTES.map((n, k) => ({ ...cents, key: `go${s}_${k}`, label: n, group: `Octave Scale ${pad(s, 2)}`, offset: G.scale(s, k) }))).flat(),
    ...list(128, (n) => ({ ...cents, key: `ga${n}`, label: noteName(n), group: 'All Notes Scale', offset: G.note(n) }))];
  // the external setup in view: its 72 bytes at SETUP_AT + 72 n
  const inSetup = (at, more) => ({ section: 'External', offset: USED, size: 1, ...more, get: (d) => { const v = d[SETUP_AT + SETUP * setupState.n + at]; return more.signed && v > 127 ? v - 256 : v; }, set: (d, v) => { d[SETUP_AT + SETUP * setupState.n + at] = v & 255; } });
  const channel = { min: 0, max: 16, options: [...CHANNELS, [16, 'Gch']] };
  const external = [
    { key: 'gen', label: 'Setup in use', section: 'External', group: 'External', offset: USED, min: 0, max: 127, options: list(SETUPS, (i) => [i, pad(i)]), dynamic: (d) => ({ options: setupOptions(d) }) },
    { key: 'gev', label: 'Setup on this page', section: 'External', group: 'External', offset: USED, min: 0, max: 127, options: list(SETUPS, (i) => [i, pad(i)]), generator: false, relayout: true, get: () => setupState.n, set: (_d, v) => { setupState.n = v; }, dynamic: (d) => ({ options: setupOptions(d) }) },
    ...G.setups.controls.flatMap(([word, count, first, kind], c) => list(count, (k) => { const group = word(k), at = first + 4 * k, id = kind === 'note' ? `gp${k}` : c ? `gk${c}_${k}` : `gk${k}`; return kind === 'cc' ? [inSetup(at, { key: `${id}c`, label: 'MIDI Channel', group, ...channel }), inSetup(at + 1, { key: `${id}a`, label: 'CC Assign', group, signed: true, min: -1, max: 119, options: [[-1, 'Off'], ...list(120, (n) => [n, `CC#${pad(n)}`])] })] : [
      inSetup(at, { key: `${id}c`, label: 'MIDI Channel', group, ...channel }),
      { key: `${id}n`, label: 'Assign', section: 'External', group, offset: USED, min: -1, max: 247, options: NOTE_CC, get: (d) => { const a = SETUP_AT + SETUP * setupState.n + at + 2, v = (d[a] << 8) | d[a + 1]; return v > 32767 ? v - 65536 : v; }, set: (d, v) => setS16(d, SETUP_AT + SETUP * setupState.n + at + 2, v) },
      inSetup(at + 1, { key: `${id}v`, label: 'Velocity', group, min: 1, max: 127, format: (v) => pad(v) }),
    ]; }).flat()),
  ];
  return [...rows, ...scales, ...external];
}
/** The names on the global page: the categories and sub-categories, and the external setup in view. */
export function globalNames(T) {
  const out = [], G = layoutOf(T).global;
  for (const [word, a, b] of Object.values(G.names)) {
    out.push(...list(18, (i) => nameBox(a + 24 * i, pad(i, 2), null, { section: 'Categories', card: `${word} categories` })));
    out.push(...list(18 * 8, (i) => nameBox(b + 24 * i, String(i & 7), null, { section: 'Categories', card: `${word} ${pad(i >> 3, 2)}` })));
  }
  const setup = nameBox(0, 'Setup name', null, { section: 'External', card: 'External' });
  const at = () => G.setups.at + G.setups.size * setupState.n;
  out.push({ ...setup, get: (d) => text(d, at()), set: (d, s) => putText(Uint8Array.from(d), at(), s) });
  return out;
}

// ------------------------------------------------------------------ drum kit
export const KEYS = 128;
export const keyOffset = (T, n) => NAME + T.kitKey * n;
export function kitParams(T) {
  const rows = list(KEYS, (n) => fromRows(T.KITKEY, { T, prefix: `k${n}_`, object: 'kit', base: keyOffset(T, n), section: () => 'Keys', card: (c) => `${noteName(n)} ${c}` })
    .map((p) => { const ds = /Drumsample (\d)$/.exec(p.group)?.[1]; return { ...p, note: n, column: ds ? `${ds}: ${p.label}` : p.label, label: ds ? `${ds}: ${p.label}` : p.label, ...(p.label === 'Bank' ? { relayout: true } : {}) }; })).flat();
  return rows;
}

// ------------------------------------------------------------------ arpeggio pattern
export const ARP_AT = { head: 24, tones: 28, steps: 40, step: 8 }, STEPS = 48, TONES = 12;
export function patternParams(T) {
  const head = fromRows(T.ARPPAT, { T, prefix: 'a', object: 'pattern', base: ARP_AT.head, section: () => 'Pattern', card: () => 'Setup' });
  const tones = list(TONES, (t) => ({ key: `at${t}`, label: `Tone ${t}`, section: 'Pattern', group: 'Fixed Notes', offset: ARP_AT.tones + t, min: 0, max: 127, options: list(128, (n) => [n, noteName(n)]), g: 0x74, i: 5, tone: t }));
  const LANES = [['Pitch Offset', 0, { signed: true, min: -48, max: 48, format: (v) => cprintf('%+03d', v) }, 6], ['Gate', 1, { min: 0, max: 101, format: (v) => (v === 101 ? 'Legato' : v ? `${pad(v)}%` : 'Off') }, 7],
    ['Velocity', 2, { min: 1, max: 128, format: (v) => (v === 128 ? 'Key' : pad(v)) }, 8], ['Flam', 3, { signed: true, min: -99, max: 99, format: (v) => cprintf('%+03d', v) }, 9]];
  const steps = list(STEPS, (s) => {
    const at = ARP_AT.steps + ARP_AT.step * s, base = { section: 'Pattern', group: 'Steps', step: s, g: 0x74 };
    return [...LANES.map(([lane, o, more, i]) => ({ ...base, key: `as${s}_${o}`, label: `Step ${s + 1} ${lane}`, lane, offset: at + o, i, ...more })),
      ...list(TONES, (t) => ({ ...base, key: `as${s}_t${t}`, label: `Step ${s + 1} Tone ${t}`, lane: `Tone ${t}`, offset: at + 4, size: 2, shift: t, bits: 1, min: 0, max: 1, options: [[0, 'Off'], [1, 'On']], i: 10 + t }))];
  }).flat();
  return [...head, ...tones, ...steps];
}
export { readParam, writeParam };
