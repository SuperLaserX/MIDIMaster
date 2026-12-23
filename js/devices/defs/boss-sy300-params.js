// Boss SY-300: parameters of the patch, system and play pages, built from the unit's own tables (boss-sy300-data.js).
// An object's data is its SysEx blocks one after the other, as they travel: one byte per value up to 127, wider values as
// nibbles, high first. docs/devices/boss-sy300.md has the address map and what the OS does with each write.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { dt1, intToAddr } from '../../core/midi/roland.js';
import { programChoices } from '../generic/program-list.js';
import * as D from './boss-sy300-data.js';

export const MODEL = [0, 0, 0, 0x13];
const A = (a, b, c) => a * 2 ** 21 + b * 2 ** 14 + c * 128;
const block = (address, size) => ({ address, size });
const lay = (list) => { let offset = 0; for (const b of list) { b.offset = offset; offset += b.size; } return { parts: list, size: offset }; };

export const TEMP = A(0x20, 0, 0);
export const PATCH = lay([[0, 51], [8, 960], [0x10, 12], [0x18, 14], [0x20, 73], [0x28, 73], [0x30, 73], [0x38, 226], [0x40, 226], [0x48, 226], [0x50, 226]].map(([c, n]) => block(TEMP + c * 128, n)));
export const SYSTEM = lay([block(A(0x10, 0, 0), 115), block(A(0x10, 0, 8), 1005), block(A(0x10, 0, 0x10), 512)]);
export const PLAY = lay([block(0, 2), block(A(0x30, 0, 0), 2), block(A(0x30, 0, 8), 14)]);
export const ASSIGN_PRESET = A(0x30, 0, 0x10);
/** The memory of user patch i (0-98); the presets have no address. */
export const userPatch = (i) => TEMP + (i + 1) * A(0, 4, 0);

// ------------------------------------------------------------------ value texts as the unit shows them
const LISTS = D.LISTS.map((s) => s.replace('&SUB', '& SUB').split('|').flatMap((t) => {
  const m = /^\{(\d+)~(\d+)\}(.*)$/.exec(t);
  return m ? Array.from({ length: m[2] - m[1] + 1 }, (_, i) => `${Number(m[1]) + i}${m[3]}`) : [t];
}));
const FMTS = D.FMTS.map((s) => {
  const [f, a, m] = [s.slice(0, s.lastIndexOf(',', s.lastIndexOf(',') - 1)), ...s.split(',').slice(-2).map(Number)];
  const [, pre, flag, post] = /^(.*?)%(\+|02)?d(.*)$/.exec(f);
  return { add: a, mul: m, text: (n) => `${pre}${flag === '+' && n > 0 ? '+' : ''}${flag === '02' ? String(n).padStart(2, '0') : n}${post}` };
});

/** Range and text of one row: options for a short list, a text per value otherwise. */
export function values([, bytes, min, max, def, , spec]) {
  const p = { min, max, default: def, ...(bytes > 1 ? { nibbles: bytes } : {}), ...(min < 0 ? { bias: -min } : {}) };
  if (typeof spec === 'number') {
    const names = LISTS[spec];
    if (names.length <= 32 || names[0] === 'A0' || names.includes('CC#1')) p.options = names.map((n, i) => [min + i, n]);
    else {
      p.format = (v) => names[v - min] ?? String(v);
      const low = names.map((n) => n.toLowerCase().replace(/^bpm /, ''));
      p.parse = (t) => { const k = low.indexOf(String(t).trim().toLowerCase().replace(/^bpm\s*/, '')); return k < 0 ? undefined : min + k; };
    }
  } else if (spec) { const f = FMTS[spec.slice(1)]; p.format = (v) => f.text((v - min) * f.mul + f.add + min); }
  return p;
}
const texts = (p) => (v) => (p.options ? p.options.find(([x]) => x === v)?.[1] ?? String(v) : p.format ? p.format(v) : String(v));

/** Sends the bytes of one or more parameters at their own addresses. */
function sender(L, places) {
  return (_v, ctx, data) => {
    const msgs = places.map(([at, n]) => { const part = L.parts.findLast((q) => q.offset <= at); return dt1(MODEL, ctx.deviceId, intToAddr(part.address + at - part.offset), Array.from(data.slice(at, at + n))); });
    return msgs.length === 1 ? msgs[0] : msgs;
  };
}
const TWO = (names) => /^(OFF|ON)$/.test(names?.[0]?.[1] ?? '') && names.length === 2;
function make(L, base, row, key, section, group, extra = {}) {
  const v = values(row), at = base + row[0];
  return { key: `${key}_${row[0]}`, label: row[5], section, group, offset: at, ...v, ...(TWO(v.options) ? { control: 'switch' } : {}), send: sender(L, [[at, row[1]]]), ...extra };
}

// ------------------------------------------------------------------ patches as a list
export const PATCH_NUMBERS = Array.from({ length: 169 }, (_, i) => (i < 99 ? `U${String(i + 1).padStart(2, '0')}` : `P${String(i - 98).padStart(2, '0')}`));
const slotOf = (v) => (v < 99 ? [0, v] : [1, v - 99]);
export function patchChoices(ctx) {
  const read = ctx?.names?.patch;
  return programChoices(null, { values: PATCH_NUMBERS.map((_, i) => i), label: (v) => PATCH_NUMBERS[v], slot: slotOf, names: { get: (k) => (k[0] === '1' ? D.PRESET_NAMES[k.slice(2)] : read?.get?.(k)) } });
}
const patchList = { format: undefined, parse: undefined, options: patchChoices(null), dynamic: (_d, ctx) => ({ options: patchChoices(ctx) }) };

// ------------------------------------------------------------------ what a control can change
const OSC = (n) => PATCH.parts[3 + n].offset, FX = (n) => PATCH.parts[6 + n].offset;
const BLOCK_ROWS = { 0: D.COMMON, 3: D.OSC_COMMON, 4: D.OSC, 5: D.OSC, 6: D.OSC, 7: D.FX, 8: D.FX, 9: D.FX, 10: D.FX };
export const TARGETS = new Map(); // number -> {category, label, row}
const LONG = { 'CHO+DLY': 'CHORUS+DELAY', 'CHO+REV': 'CHORUS+REVERB', 'DLY+REV': 'DELAY+REVERB' };
for (const [cat, first, count, blk, at] of D.TARGETS) {
  const rows = BLOCK_ROWS[blk], k = rows.findIndex((r) => r[0] === at);
  const category = cat.replace(/(CHO|DLY)\+(DLY|REV)/, (m) => LONG[m]);
  for (let i = 0; i < count; i++) TARGETS.set(first + i, { category, label: rows[k + i][5], row: rows[k + i] });
}
const ON_OFF = [0, 1, 0, 1, 0, '', D.LISTS.indexOf('OFF|ON')];
for (const [t, category, label] of D.FUNCTIONS) TARGETS.set(t, { category: category === 'PATCH' ? 'PATCH CHANGE' : category, label, row: ON_OFF, fn: true });
export const PATCH_SELECT = D.FUNCTIONS.find((f) => f[2] === 'Patch select')[0];
export const LAST_PARAMETER = 990; // EXP wave and quick knobs refuse the functions behind it
const CATEGORIES = [...new Set([...TARGETS.values()].map((t) => t.category))];
const inCategory = CATEGORIES.map((c) => [...TARGETS].filter(([, t]) => t.category === c).sort(([a], [b]) => a - b));
const catOf = (t) => Math.max(0, CATEGORIES.indexOf(TARGETS.get(t)?.category));
const functionsOnly = (i) => inCategory[i][0][1].fn;
/** The category and the target as two lists; write(d, target) also sets what goes with it. */
function targetPair(target, base, { functions, write, send }) {
  const cats = CATEGORIES.map((c, i) => [i, c]).filter(([i]) => functions || !functionsOnly(i));
  const set = (d, t) => { writeParam(d, target, t); write?.(d, t); };
  return [
    { ...base, key: `${base.key}c`, label: `${base.label} group`, offset: target.offset, options: cats, get: (d) => catOf(readParam(d, target)), set: (d, v) => { if (catOf(readParam(d, target)) !== v) set(d, inCategory[v][0][0]); }, send, relayout: true, generator: false },
    { ...base, key: `${base.key}t`, offset: target.offset, options: [...TARGETS].filter(([t]) => functions || t <= LAST_PARAMETER).map(([t, x]) => [t, `${x.category}: ${x.label}`]), get: (d) => readParam(d, target), set, send, relayout: true, control: 'list', generator: false,
      dynamic: (d) => ({ options: inCategory[catOf(readParam(d, target))].map(([t, x]) => [t, x.label]) }) },
  ];
}

// ------------------------------------------------------------------ control assignments (CTL switches, EXP, wave pedal, MIDI CC)
const PRESET_TARGET = [0, 64, 131, 198, 392, 586, 780, 991, 992, 993, 994, 997]; // OSC1-3 on, FX1-4 on, holds, tap tempo
export const SOURCES = [['CTL1', 'ctl1', 'CTL1'], ['CTL2', 'ctl2', 'CTL2'], ['CTL3', 'ctl3', 'CTL3'], ['CTL4', 'ctl4', 'CTL4'], ['CTL5', 'ctl5', 'CTL5'], ['EXP', 'exp', 'EXP pedal'], ['WAVE', 'wave', 'Wave pedal'], ['MIDI CC', 'cc', 'MIDI CC']];
const FIELD_LABEL = { on: 'On', mode: 'Function', where: 'Set by', target: 'Target', min: 'Target min', max: 'Target max', src: 'Switch action', lo: 'Active from', hi: 'Active to', rise: 'Rise time', fall: 'Fall time', rcurve: 'Rise curve', fcurve: 'Fall curve', patch: 'Patch to select', rate: 'Wave rate', wave: 'Wave shape', cc: 'Controller' };
const ORDER = ['where', 'on', 'cc', 'mode', 'target', 'min', 'max', 'patch', 'src', 'lo', 'hi', 'rate', 'wave', 'rise', 'rcurve', 'fall', 'fcurve'];

function assignParams(L, blockIndex, table, sys) {
  const out = [], base = L.parts[blockIndex].offset;
  SOURCES.forEach(([src, section], s) => {
    const rows = table.filter((r) => r[0] === src);
    const n = Math.max(...rows.map((r) => r[2]));
    for (let k = 0; k < n; k++) {
      const F = {}, key = `${section}${k + 1}`;
      for (const [, f, , at, bytes] of rows) {
        const [min, max, def, , spec] = D.ASSIGN_FIELDS[f];
        const row = [at + k * bytes, bytes, min, max, f === 'src' && s < 5 ? 1 : def, FIELD_LABEL[f], spec];
        F[f] = make(L, base, row, key, section, `Assign ${k + 1}`);
        F[f].key = `${key}_${f}`;
      }
      const rd = (d, f) => (F[f] ? readParam(d, F[f]) : 0);
      const wr = (d, f, v) => { if (F[f]) writeParam(d, F[f], v); };
      const preset = (d) => !!F.mode && rd(d, 'mode') === 0;
      const hideIn = (test) => ({ dynamic: (d) => (test(d) ? { hidden: true } : {}) });
      const at = (f) => [F[f].offset, F[f].nibbles || 1];
      // the values a target or a preset function starts with, as the unit sets them
      const plain = (d, t, momentary) => {
        const [, , lo, hi] = TARGETS.get(t)?.row ?? ON_OFF;
        wr(d, 'min', lo); wr(d, 'max', hi);
        if (momentary === undefined) return;
        wr(d, 'src', momentary ? 0 : 1); wr(d, 'lo', 0); wr(d, 'hi', 127);
        for (const f of ['rise', 'fall', 'rcurve', 'fcurve', 'patch']) wr(d, f, 0);
      };
      const setPreset = (d, i) => { wr(d, 'mode', 0); wr(d, 'target', PRESET_TARGET[i]); plain(d, PRESET_TARGET[i], i === 11); };
      const presetOf = (d) => Math.max(0, PRESET_TARGET.indexOf(rd(d, 'target')));
      const isPreset = (d) => { const i = PRESET_TARGET.indexOf(rd(d, 'target')); if (i < 0) return false; const e = Uint8Array.from(d); setPreset(e, i); wr(e, 'mode', rd(d, 'mode')); return e.every((b, j) => b === d[j]); };
      for (const f of ORDER) {
        const p = F[f];
        if (!p) continue;
        if (f === 'mode') {
          const place = `${key}_mode`;
          out.push({ ...p, key: place, relayout: true, options: [[0, 'PRESET'], [1, 'MANUAL']], get: (d) => rd(d, 'mode'), set: (d, v) => { if (v === 1) wr(d, 'mode', 1); else if (rd(d, 'mode')) { if (isPreset(d)) wr(d, 'mode', 0); else setPreset(d, 0); } }, generator: false });
          const number = ASSIGN_PRESET + (sys ? 30 : 0) + s * 6 + k;
          out.push({ ...p, key: `${key}_preset`, label: 'Preset', offset: F.target.offset, options: D.ASSIGN_PRESETS.map((t, i) => [i, t]), get: presetOf, set: setPreset, generator: false,
            send: (_v, ctx, d) => [dt1(MODEL, ctx.deviceId, intToAddr(L.parts[blockIndex].address + F.mode.offset - base), [0]), dt1(MODEL, ctx.deviceId, intToAddr(number), [presetOf(d)])], ...hideIn((d) => !preset(d)) });
          continue;
        }
        if (f === 'target') {
          const pair = targetPair(p, { ...p, options: undefined }, { functions: src !== 'WAVE', write: (d, t) => { plain(d, t); if (F.mode) wr(d, 'mode', 1); }, send: sender(L, [at('target'), at('min'), at('max')]) });
          for (const q of pair) { const dyn = q.dynamic; q.dynamic = (d) => ({ ...dyn?.(d), ...(preset(d) ? { hidden: true } : {}) }); out.push(q); }
          continue;
        }
        if (f === 'min' || f === 'max') {
          // the target's own values and texts; a stored value outside them is kept until it is changed
          p.generator = false;
          p.dynamic = (d) => {
            if (preset(d)) return { hidden: true };
            const v = values(TARGETS.get(rd(d, 'target'))?.row ?? ON_OFF);
            return { min: v.min, max: v.max, options: v.options, format: v.format, parse: v.parse };
          };
          out.push(p); continue;
        }
        if (f === 'patch') { out.push({ ...p, ...patchList, generator: false, dynamic: (d, ctx) => ({ options: patchChoices(ctx), hidden: preset(d) || rd(d, 'target') !== PATCH_SELECT }) }); continue; }
        if (f === 'where') { out.push({ ...p, help: sys ? 'PATCH: each patch has its own assignment. SYSTEM: this one works in every patch.' : undefined }); continue; }
        if (['on', 'cc'].includes(f)) out.push(p); else out.push({ ...p, ...hideIn(preset) });
      }
    }
  });
  return out;
}

// ------------------------------------------------------------------ the chain: where FX1-4 and SUB OUT sit
// 12 bytes: 0 = next place (7 of them), 1-4 = FX1-4, 5 = SUB OUT, each once; the unit takes no other mix.
export const PLACES = ['After OSC1', 'After OSC2', 'After OSC3', 'Channel A', 'Channel B', 'After OSC MIXER', 'After RETURN', 'After OUTPUT MIXER'];
export const CHAIN_ITEMS = ['FX1', 'FX2', 'FX3', 'FX4', 'SUB OUT'];
const CHAIN_AT = PATCH.parts[2].offset;
/** The items (1-5) at each of the 8 places. */
export function readChain(d) {
  const out = [[]];
  for (let i = 0; i < 12; i++) { const v = d[CHAIN_AT + i]; if (v) out.at(-1).push(v); else out.push([]); }
  while (out.length < 8) out.push([]);
  return out;
}
export function writeChain(d, places) { d.set(places.flatMap((l, i) => (i ? [0, ...l] : l)), CHAIN_AT); return d; }
export const validChain = (d) => { const c = Array.from(d.slice(CHAIN_AT, CHAIN_AT + 12)); return c.filter((v) => !v).length === 7 && [1, 2, 3, 4, 5].every((v) => c.includes(v)); };
const chainParams = CHAIN_ITEMS.flatMap((label, k) => {
  const id = k + 1, where = (c) => c.findIndex((l) => l.includes(id)), send = sender(PATCH, [[CHAIN_AT, 12]]);
  const base = { section: 'chain', offset: CHAIN_AT, relayout: true, send, generator: false };
  return [
    { ...base, key: `chain_${id}`, label, group: 'Place', options: PLACES.map((n, i) => [i, n]), default: [3, 3, 4, 5, 7][k], get: (d) => Math.max(0, where(readChain(d))),
      set: (d, v) => { const c = readChain(d); const w = where(c); if (w === v || w < 0) return; c[w] = c[w].filter((x) => x !== id); c[v].push(id); writeChain(d, c); } },
    { ...base, key: `order_${id}`, label: `${label} order`, group: 'Order at the same place', options: [1, 2, 3, 4, 5].map((n) => [n, String(n)]), default: [1, 2, 1, 1, 1][k],
      get: (d) => { const c = readChain(d), w = where(c); return w < 0 ? 1 : c[w].indexOf(id) + 1; },
      set: (d, v) => { const c = readChain(d), w = where(c); if (w < 0) return; const l = c[w].filter((x) => x !== id); l.splice(v - 1, 0, id); c[w] = l; writeChain(d, c); },
      dynamic: (d) => { const c = readChain(d), n = c[where(c)]?.length ?? 1; return { hidden: n < 2, options: Array.from({ length: n }, (_, i) => [i + 1, String(i + 1)]) }; } },
  ];
});

// ------------------------------------------------------------------ patch
const COMMON_CARD = (at) => (at < 19 || at === 22 ? 'Patch' : at < 22 ? 'THRU / RETURN' : at < 29 ? 'OSC MIXER' : at < 34 ? 'OUTPUT MIXER' : 'Input');
const DELAY_USE = { 1: 'pan', 3: 'dual', 4: 'dual', 5: 'dual', 9: 'mod' };
const oscParams = [0, 1, 2].flatMap((n) => {
  const base = OSC(1 + n), key = `osc${n + 1}`, wave = (d) => d[base + 1];
  const hide = (test) => ({ dynamic: (d) => (test(d) ? { hidden: true } : {}) });
  const own = D.OSC.map((row) => {
    const at = row[0], card = row[7];
    const x = at === 1 || at === 13 ? { relayout: true }
      : at >= 2 && at <= 4 ? hide((d) => wave(d) !== 4) : at === 5 ? hide((d) => wave(d) !== 5) : at === 6 ? hide((d) => wave(d) !== 6)
        : at >= 14 && at <= 18 ? hide((d) => d[base + 13] === 0)
          : at === 29 || at === 38 ? hide((d) => wave(d) !== 4) : at === 28 + 3 || at === 40 ? hide((d) => d[base + at - 1] === 0)
            : at >= 45 && at <= 60 ? hide((d) => at - 45 >= d[base + 44]) : at === 44 ? { relayout: true } : at === 30 || at === 39 ? { relayout: true }
              : (card === 'Pitch' || card === 'Layer') ? hide((d) => wave(d) === 7) : {};
    if (at === 12) x.label = 'Bend control';
    return make(PATCH, base, row, key, key, card, x);
  });
  if (!n) return own;
  const c = PATCH.parts[3].offset;
  const extra = D.OSC_COMMON.filter((r) => (r[0] < 4 ? r[0] >> 1 : r[0] - 4) === n - 1)
    .map((r) => make(PATCH, c, r, 'osccom', key, r[0] < 4 ? 'Wave' : 'Sequencer', { ...(r[0] < 4 ? { help: r[5] === 'Sync' ? `Restarts OSC${n + 1} with OSC1.` : `Multiplies OSC${n + 1} by OSC1.` } : { help: 'Plays the sequence of OSC1.' }), ...(r[0] < 4 ? hide((d) => wave(d) === 7) : {}) }));
  return [...own, ...extra];
});
export const FX_CARD = 'Effect';
const fxParams = [0, 1, 2, 3].flatMap((n) => {
  const base = FX(1 + n), key = `fx${n + 1}`;
  return D.FX.map((row) => {
    const [at, , , , , , , type, part, use] = row;
    if (type < 0) return make(PATCH, base, row, key, key, FX_CARD, at ? { relayout: true, options: D.FX_TYPES.map((t, i) => [i, t]) } : {});
    const kind = part && D.FX.find((r) => r[7] === type && r[8] === part && r[5] === 'Type' && (part === 'Delay' || part === 'Reverb'))?.[0];
    const used = (d) => {
      if (d[base + 1] !== type) return false;
      if (!use) return true;
      const t = d[base + kind];
      return use === 'spring' ? t === 5 : use === 'one' ? DELAY_USE[t] !== 'dual' : DELAY_USE[t] === use;
    };
    return make(PATCH, base, row, key, key, part && /\+/.test(D.FX_TYPES[type]) ? part : D.FX_TYPES[type], { ...(at === kind ? { relayout: true } : {}), dynamic: (d) => (used(d) ? {} : { hidden: true }) });
  });
});
const inputShown = (at) => (at > 34 ? { dynamic: (d) => (d[34] ? { hidden: true } : {}) } : { relayout: true, label: 'Settings from' });
const NAME = Array.from({ length: 16 }, (_, i) => ({ key: `name_${i}`, label: `Name ${i + 1}`, section: 'mix', group: 'Name', offset: i, min: 32, max: 126, default: 'INIT PATCH'.charCodeAt(i) || 32, hidden: true, send: sender(PATCH, [[i, 1]]) }));
export const PATCH_PARAMS = [
  ...NAME,
  ...D.COMMON.map((row) => make(PATCH, 0, row, 'com', 'mix', COMMON_CARD(row[0]), row[0] >= 34 ? inputShown(row[0]) : row[0] === 23 ? { help: 'The oscillators of channel A / channel B' } : {})),
  ...oscParams, ...chainParams, ...fxParams,
  ...assignParams(PATCH, 1, D.PATCH_ASSIGNS, false),
];
const section = (key, label) => ({ key, label });
export const PATCH_SECTIONS = [section('mix', 'Levels'), section('osc1', 'OSC1'), section('osc2', 'OSC2'), section('osc3', 'OSC3'), section('chain', 'Chain'), section('fx1', 'FX1'), section('fx2', 'FX2'), section('fx3', 'FX3'), section('fx4', 'FX4'), ...SOURCES.map(([, k, l]) => section(k, l))];

// ------------------------------------------------------------------ system
const SYS_CARD = (at) => {
  for (let i = 0; i < 3; i++) if ((at >= 2 + 4 * i && at < 6 + 4 * i) || (at >= 92 + 4 * i && at < 96 + 4 * i)) return ['input', `Set ${i + 1}`];
  if (at === 1) return ['input', 'Input'];
  if (at === 0 || (at >= 14 && at < 21) || at >= 104) return ['output', at === 0 || at === 14 || at === 16 || at === 17 || at === 104 ? 'Output' : at < 21 ? 'SUB OUT' : 'Output'];
  if (at < 30) return ['eq', 'MAIN global EQ'];
  if (at < 39) return ['eq', 'SUB global EQ'];
  if (at >= 53 && at < 56) return ['usb', 'USB audio'];
  if (at === 91) return ['usb', 'USB audio'];
  if (at >= 47 && at < 53) return ['midi', 'Send as Control Change'];
  if (at < 53 || (at >= 87 && at < 90)) return ['midi', 'MIDI'];
  if (at >= 80 && at < 85) return ['panel', 'Patch range'];
  if (at < 87 && at >= 85) return ['panel', 'Tuner'];
  return ['panel', 'Display'];
};
const knobParams = D.SYSTEM.filter((r) => /^Knob\d$/.test(r[5])).flatMap((row, i) => {
  const p = make(SYSTEM, 0, [row[0], row[1], 0, 4095, row[4], `Knob ${(i % 4) + 1}`, null], 'knob', 'panel', `Quick page ${i < 4 ? 1 : 2}`);
  return targetPair(p, p, { functions: false, send: p.send });
});
const sysExtra = (at) => (at === 1 ? { label: 'Set in use' } : at === 86 ? { label: 'Sound while tuning' } : at === 81 || at === 83 ? patchList : at === 80 ? {} : at === 105 ? { help: 'With [OUTPUT LEVEL] knob on SUB or OFF' } : at === 106 ? { help: 'With [OUTPUT LEVEL] knob on MAIN or OFF' }
  : at === 45 ? { help: 'FIX: bank 0 = U01-U99, bank 1 = P01-P70. PROG: the Program map pages.' } : at === 39 ? { help: 'With Omni mode off' } : {});
const CTL_AT = SYSTEM.parts[1].offset, MAP_AT = SYSTEM.parts[2].offset;
const onOff = D.LISTS.indexOf('OFF|ON');
const switchRow = (at, label, a, b, def) => ({ ...make(SYSTEM, CTL_AT, [at, 1, 0, 1, def, label, onOff], 'sw', 'panel', 'Switches'), control: undefined, options: [[0, a], [1, b]] });
const mapParams = Array.from({ length: 256 }, (_, i) => ({
  ...make(SYSTEM, MAP_AT, [2 * i, 2, 0, 168, i < 128 ? Math.min(i, 98) : 99 + Math.min(i - 128, 69), `Program ${(i % 128) + 1}`, null], 'map', `map${i >> 7}`, `Bank ${i >> 7}: ${((i % 128) >> 5) * 32 + 1}-${((i % 128) >> 5) * 32 + 32}`), ...patchList,
}));
export const SYSTEM_PARAMS = [
  ...D.SYSTEM.filter((r) => !/^Knob\d$/.test(r[5])).map((row) => make(SYSTEM, 0, row, 'sys', ...SYS_CARD(row[0]), sysExtra(row[0]))),
  switchRow(0, 'DOWN / CTL2 switch', 'PATCH DOWN', 'CTL2', 0), switchRow(1, 'UP / CTL3 switch', 'PATCH UP', 'CTL3', 0), switchRow(2, 'EXP pedal hold', 'OFF', 'ON', 1),
  ...knobParams,
  ...assignParams(SYSTEM, 1, D.SYSTEM_ASSIGNS, true),
  ...mapParams,
];
export const SYSTEM_SECTIONS = [section('input', 'Input'), section('output', 'Output'), section('eq', 'Global EQ'), section('midi', 'MIDI'), section('usb', 'USB'), section('panel', 'Panel'), ...SOURCES.map(([, k, l]) => section(k, l)), section('map0', 'Program map 0'), section('map1', 'Program map 1')];

// ------------------------------------------------------------------ play: what the unit forgets at power off
const BL = PLAY.parts[2].offset;
const blend = [0, 1, 2].flatMap((n) => {
  const raw = { offset: BL + 3 * n, nibbles: 3, min: 0, max: 506 }, base = { section: undefined, group: 'Blender', offset: raw.offset, send: sender(PLAY, [[raw.offset, 3]]), after: () => 'The SY-300 changed its patch: Get it again on the Patch page.' };
  return [
    { ...base, key: `blend${n}`, label: `OSC${n + 1} from patch`, ...patchList, get: (d) => Math.floor(readParam(d, raw) / 3), set: (d, v) => writeParam(d, raw, v * 3 + (readParam(d, raw) % 3)) },
    { ...base, key: `blendo${n}`, label: `OSC${n + 1}: its oscillator`, options: [[0, 'OSC1'], [1, 'OSC2'], [2, 'OSC3']], get: (d) => readParam(d, raw) % 3, set: (d, v) => writeParam(d, raw, Math.floor(readParam(d, raw) / 3) * 3 + v) },
  ];
});
const play = (at, bytes, min, max, def, label, spec, group, extra) => ({ ...make(PLAY, 0, [at, bytes, min, max, def, label, spec], 'play', undefined, group), ...extra });
export const PLAY_PARAMS = [
  play(0, 2, 0, 168, 0, 'Patch', null, 'Playing', { ...patchList, after: () => 'Get the new patch on the Patch page.' }),
  ...D.UNIT.map((r) => ({ ...make(PLAY, PLAY.parts[1].offset, r, 'unit', undefined, r[0] ? 'USB audio' : 'Playing'), ...(r[0] ? { label: 'Routing', help: 'STANDARD again at power on' } : { label: 'SY-300' }) })),
  ...blend,
  play(BL + 9, 2, 0, 168, 0, 'Chain and FX from patch', null, 'Blender', { ...patchList, after: () => 'The SY-300 changed its patch: Get it again on the Patch page.' }),
  { ...play(BL + 11, 1, 0, 2, 1, 'Shuffle speed', null, 'Blender'), format: undefined, options: [[0, 'SLOW'], [1, 'MID'], [2, 'FAST']] },
  { ...play(BL + 12, 1, 0, 99, 0, 'History', null, 'Blender'), format: (v) => (v ? `-${v}` : 'CUR'), help: 'Goes back through the last 100 shuffles' },
  { ...play(BL + 13, 1, 0, 1, 1, 'Auto shuffle', null, 'Blender'), format: undefined, options: [[0, 'AUTO'], [1, 'STOP']] },
];

/** Default bytes of an object. */
export function defaults(L, params) {
  const d = new Uint8Array(L.size);
  for (const p of params) if (!p.get && p.default !== undefined) writeParam(d, p, p.default);
  if (L === PATCH) writeChain(d, [[], [], [], [1, 2], [3], [4], [], [5]]); // the unit's own first chain
  return d;
}
export const textOf = (p) => texts(p);
