// Boss GX-100 and GX-10: the parameters of a memory and of the system settings, built from boss-gx100-data.js (Roland's MIDI
// implementation). An object's data is its SysEx blocks one after the other as they travel: one byte for a value up to 127,
// wider values as nibbles, high first. docs/devices/boss-gx100.md has the address map and what the document leaves open.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { dt1, intToAddr } from '../../core/midi/roland.js';
import { programChoices } from '../generic/program-list.js';
import * as D from './boss-gx100-data.js';

export const MODEL = [0, 0, 0, 0, 0x0b], FX_COUNT = 20, ASSIGNS = 20, FX_VALUES = 44, CENTRE = 32768;
/** An address of four 7-bit bytes as a number. */
export const A = (a, b = 0, c = 0, d = 0) => a * 2 ** 21 + b * 2 ** 14 + c * 128 + d;
export const LIVE_AT = A(0x10), USER_AT = A(0x20), USER_STEP = A(0, 6);
const range = (n) => Array.from({ length: n }, (_, i) => i), section = (key, label) => ({ key, label }), sizeOf = (block) => { const r = D.BLOCKS[block].at(-1); return r[0] + r[1]; };

// ------------------------------------------------------------------ the numbers of the memories
const four = (bank, i) => `${bank}${String((i >> 2) + 1).padStart(2, '0')}-${(i & 3) + 1}`, three = (bank, i) => `${bank}${String(Math.floor(i / 3) + 1).padStart(2, '0')}-${(i % 3) + 1}`;
/** first: Memory Number of the first preset (0-299); label: the name on the unit. */
const NUMBERS = { 'GX-100': { user: 200, preset: 100, first: 200, label: four }, 'GX-10': { user: 198, preset: 99, first: 200, label: three } };

// ------------------------------------------------------------------ the effects
export const FX_TYPES = D.LISTS[D.BLOCKS.MemoryFxItem[0][5]].split('|').map((t) => t.replace('_', ' '));
/** Where the list of assign targets writes an effect's name in another way. */
const TARGET_NAME = { 'AC GUITAR SIMULATOR': 'AC GUITAR SIM', 'AIRD PREAMP': 'PREAMP', 'AIRD BASS PREAMP': 'BASS PREAMP', 'CLASSIC-VIBE': 'CLASSIC VIBE', 'X-COMP': 'X COMPRESSOR', 'X-BASS COMP': 'BASS X COMP', 'PARAMETRIC EQUALIZER': 'PARAMETRIC EQ', 'GRAPHIC EQUALIZER': 'GRAPHIC EQ', 'FLANGER PRIME': 'PRIME FLANGER', 'BASS FLANGER PRIME': 'BASS PRIME FLANGER', 'OCTAVE POLY': 'POLY OCTAVE', 'OCTAVE BASS': 'BASS OCTAVE', 'X-OD': 'X OVERDRIVE', 'X-BASS OD': 'X BASS OVERDRIVE', 'X-DS': 'X DISTORTION', METAL: 'METAL DISTORTION', 'BASS METAL': 'BASS METAL DIST', 'PRIME BASS PHASER': 'BASS PRIME PHASER', 'VIBRATO PRIME': 'PRIME VIBRATO' };
const GROUPS = D.TARGETS.map(([name, first, list]) => ({ name: name.replace(/\(RENAMED.*/, ' (its switch)'), id: name, first, settings: list.split('|') })), byName = new Map(GROUPS.map((g) => [g.id, g]));
/** The settings of an effect as the document's list of assign targets names them; it gives them no parameter numbers. */
export const settingsOf = (type) => byName.get(TARGET_NAME[FX_TYPES[type]] ?? FX_TYPES[type])?.settings ?? [];
export const LAST_TARGET = GROUPS.at(-1).first + GROUPS.at(-1).settings.length - 1;
const groupOf = (t) => GROUPS.findLastIndex((g) => g.first <= t), MIDI_GROUP = GROUPS.findIndex((g) => g.name === 'MIDI'), [CC_TARGET, PC_TARGET] = [0, 1].map((i) => GROUPS[MIDI_GROUP].first + i);

// ------------------------------------------------------------------ the chain: a first item, and for each item the next one
export const CHAIN_AT = 12, CHAIN_SIZE = 50, NO_ITEM = 0;
/** The items of a chain (50 bytes) from the first on; null when it runs in a loop or a value is out of range. */
export function chainItems(c) {
  const out = []; if (c.length !== CHAIN_SIZE || c.some((x) => x >= CHAIN_SIZE)) return null;
  for (let x = c[0]; x !== NO_ITEM; x = c[x]) { if (out.includes(x - 1)) return null; out.push(x - 1); }
  return out;
}
/** The chain with its items in another order; items outside it keep their value. */
export function withOrder(c, items) {
  const out = Uint8Array.from(c); out[0] = items.length ? items[0] + 1 : NO_ITEM; items.forEach((x, i) => { out[x + 1] = i + 1 < items.length ? items[i + 1] + 1 : NO_ITEM; });
  return out;
}

// ------------------------------------------------------------------ texts
const LISTS = D.LISTS.map((l) => l.split('|')), shared = new Map();
const FORMATS = {
  dB: { format: (v) => `${v > 32 ? '+' : ''}${v - 32} dB`, parse: (t) => { const n = parseFloat(t); return Number.isFinite(n) ? Math.max(12, Math.min(52, Math.round(n) + 32)) : undefined; } },
  '%': { format: (v) => `${v} %` }, Hz: { format: (v) => `${v} Hz` },
};
const isSwitch = (o) => o?.length === 2 && o[0][1] === 'OFF' && o[1][1] === 'ON';
/** min, max, options and texts of a row. */
function valuesOf([, n, min, max, , spec]) {
  const p = { min, max, default: min, ...(n > 1 ? { nibbles: n } : {}) };
  if (typeof spec === 'number') { const id = `${spec}:${min}`; if (!shared.has(id)) shared.set(id, LISTS[spec].map((t, i) => [min + i, t]).filter(([, t]) => t)); p.options = shared.get(id); if (isSwitch(p.options)) p.control = 'switch'; } else if (FORMATS[spec]) Object.assign(p, FORMATS[spec]);
  return p;
}
/** 'BankDown' as 'BANK DOWN', 'Manual Num1' as 'MANUAL NUM 1'; the list of sources calls CNum CUR NUM. */
const spaced = (t) => t.replace(/CNum/, 'Cur Num').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1 $2').replace(/(\d)([A-Z])/g, '$1 $2').toUpperCase();

/** The parameters, layouts and addresses of one model: 'GX-100' or 'GX-10'. */
export function gx100Params(model) {
  const N = NUMBERS[model], other = model === 'GX-100' ? 'GX-10' : 'GX-100', mine = (label) => !label.includes(`(${other})`), plain = (label) => label.replace(/ ?\(GX-10+\)/, '');

  // ---------------------------------------------------------------- layouts
  function lay(parts) {
    let size = 0; const l = parts.map(([name, block, address, bytes = sizeOf(block)]) => { const p = { name, block, address, size: bytes, offset: size }; size += bytes; return p; }), names = new Map(l.map((p) => [p.name, p]));
    return { parts: l, size, at: (name) => names.get(name).offset, part: (name) => names.get(name) };
  }
  const memoryParts = (base) => [['common', 'MemoryCommon', base], ['led', 'MemoryLed', base + A(0, 0, 1, 0x40)], ...range(ASSIGNS).map((i) => [`assign ${i + 1}`, 'Assign', base + A(0, 0, 2) + 64 * i]), ['efct', 'MemoryEfct', base + A(0, 0, 0x0f)], ...range(FX_COUNT).map((i) => [`fx ${i + 1}`, 'MemoryFxItem', base + A(0, 0, 0x11) + 256 * i])];
  const PATCH = lay(memoryParts(LIVE_AT)), userParts = (i) => lay(memoryParts(USER_AT + i * USER_STEP)).parts;
  const SYSTEM = lay([['common', 'SystemCommon', 0], ['control', 'SystemControl', A(0, 0, 0x10)], ['midi', 'SystemMidi', A(0, 0, 0x30)], ['inout', 'SystemInOut', A(0, 0, 0x40)], ['efct', 'SystemEfct', A(0, 0, 0x50)], ['pitch', 'SystemPitch', A(0, 0, 0x60)], ...range(10).map((i) => [`input ${i + 1}`, 'SysteminputSetting', A(0, 0, 0x61 + i)]), ['eq', 'SystemGlobalEq', A(0, 0, 0x6b)], ...range(3).map((i) => [`map ${i + 1}`, null, A(0, 0x10, 4 * i), 512])]);
  /** The bytes at one or more places of the data, at their own addresses. */
  const sender = (L, ...places) => (_v, ctx, data) => places.map(([at, n]) => { const p = L.parts.findLast((q) => q.offset <= at); return dt1(MODEL, ctx.deviceId, intToAddr(p.address + at - p.offset), Array.from(data.slice(at, at + n))); });

  // ---------------------------------------------------------------- memory numbers
  const slotOf = (v) => (v < N.first ? [0, v] : [1, v - N.first]), valid = (v) => { const [b, i] = slotOf(v); return i < (b ? N.preset : N.user); };
  const ALL = range(300).filter(valid), numberLabel = (v) => { if (!valid(v)) return 'not in use'; const [b, i] = slotOf(v); return N.label(b ? 'P' : 'U', i); }, plainMemories = ALL.map((v) => [v, numberLabel(v)]);
  const memoryChoices = (ctx) => (ctx?.names?.patch?.size ? programChoices(ctx, { object: 'patch', values: ALL, label: numberLabel, slot: slotOf }) : plainMemories);
  const memoryList = { control: 'list', generator: false, options: plainMemories, dynamic: (_d, ctx) => ({ options: memoryChoices(ctx) }) };

  // ---------------------------------------------------------------- one block as parameters
  /** place(label, row) -> [section, card, name, extra]; null: a hidden value. */
  function block(L, name, place) {
    const at = L.at(name), key = name.replace(' ', '');
    return D.BLOCKS[L.part(name).block].map((row) => {
      const offset = at + row[0], base = { key: `${key}_${row[0]}`, offset, ...valuesOf(row), send: sender(L, [offset, row[1]]) };
      if (row[4] === null) return { ...base, label: 'Fixed value', group: 'Fixed values', section: L === SYSTEM ? 'panel' : 'main', hidden: true, generator: false, send: undefined };
      const [sec, group, label, extra] = place(plain(row[4]), row), hide = mine(row[4]) ? {} : { hidden: true, generator: false };
      return { ...base, section: sec, group, label, ...extra, ...hide };
    });
  }
  const CONTROL = { Function: 'Functions', Mode: 'Press', Preference: 'Set by' };
  /** Functions, press and set-by choices, which a memory and the system settings share. */
  const control = (l) => { const m = /^(Manual )?([^&]*?) (Function|Mode|Preference)$/.exec(l); return m && ['control', m[1] ? `Manual mode: ${CONTROL[m[3]].toLowerCase()}` : CONTROL[m[3]], spaced(m[2])]; };

  // ---------------------------------------------------------------- an FX item and a setting of it, as an assignment and a knob choose it
  const targetName = (t) => { const g = GROUPS[groupOf(t)]; return t === 0 ? 'none' : `${g.name} ${g.settings[t - g.first]}`; };
  const FX_ITEMS = range(FX_COUNT).map((i) => [i, `FX ${i + 1}`]);
  /** Two lists for one target number: the effect and its setting. midi: MIDI CC# and PC# are targets too (assignments only). */
  function targetParams({ key, offset, section: sec, group, send, sendKey, midi, label = '', after = () => {} }) {
    const raw = { offset, nibbles: 4 }, get = (d) => Math.min(LAST_TARGET, readParam(d, raw)), put = (d, t) => { writeParam(d, raw, t); after(d, t); };
    const common = { section: sec, group, send, sendKey, control: 'list', generator: false }, name = (t) => (label ? `${label} ${t}` : t.toUpperCase());
    return [
      { key, offset, nibbles: 4, label: name('effect'), ...common, options: GROUPS.map((g, i) => [i, i ? g.name : 'none']).filter(([i]) => midi || i !== MIDI_GROUP), get: (d) => groupOf(get(d)), set: (d, v) => { if (groupOf(get(d)) !== v) put(d, GROUPS[v].first); }, relayout: true },
      { key: `${key}s`, offset, nibbles: 4, label: name('setting'), ...common, options: range(LAST_TARGET + 1).map((t) => [t, targetName(t)]), get, set: (d, v) => put(d, v), relayout: true, dynamic: (d) => { const g = GROUPS[groupOf(get(d))]; return { options: g.settings.map((t, i) => [g.first + i, t]), hidden: g.first === 0 }; } },
    ];
  }

  // ---------------------------------------------------------------- the memory
  const COMMON = PATCH.at('common'), EFCT = PATCH.at('efct'), CHAIN = EFCT + CHAIN_AT;
  const memoryCommon = block(PATCH, 'common', (l) => {
    if (l.startsWith('Memory Name')) return ['main', 'Name', l, { hidden: true, generator: false }];
    if (l === 'INPUT SETTING') return ['main', 'Memory', 'INPUT SETTING'];
    const m = /^MEMORY MIDI (\d):(.*)$/.exec(l); if (m) return ['midi', `Message ${m[1]}`, m[2], { generator: false, ...(/#$|BANK/.test(m[2]) ? { control: 'list' } : {}) }];
    const k = /^K(?:nob|NOB)(\d)/.exec(l); if (k) return ['knobs', `Knob ${k[1]}`, 'FX', l.endsWith('Item') ? { options: FX_ITEMS, control: 'list', generator: false } : { drop: true }];
    return control(l);
  }).flatMap((p) => (p.drop ? targetParams({ key: p.key, offset: p.offset, section: p.section, group: p.group, send: p.send }) : [p]));

  const LED = PATCH.at('led') + 20, STATES = ['NUM 1', 'NUM 2', 'NUM 3', 'NUM 4', 'BANK DOWN', 'BANK UP', 'CTL 1', 'CTL 2', 'CTL 3', 'CTL 4', 'CUR NUM', 'EXP SW'];
  const led = [...block(PATCH, 'led', (l) => ['control', 'Switch state', l, { hidden: true, generator: false, readOnly: true, send: undefined }]).filter((p) => p.offset < LED), ...STATES.map((label, i) => {
    const bit = i + 1, at = LED + 7 - (bit >> 2), mask = 1 << (bit & 3); return { key: `state_${bit}`, offset: at, label, section: 'control', group: 'Switch state', options: valuesOf([0, 1, 0, 1, '', 1]).options, control: 'switch', generator: false, get: (d) => (d[at] & mask ? 1 : 0), set: (d, v) => { d[at] = v ? d[at] | mask : d[at] & ~mask; }, sendKey: 'state', send: sender(PATCH, [LED, 8]) };
  })];

  const UNIT = { BPM: { format: (v) => (v / 10).toFixed(1), parse: (t) => { const n = parseFloat(t); return Number.isFinite(n) ? Math.max(400, Math.min(2500, Math.round(n * 10))) : undefined; } } };
  const chainOf = (d) => d.slice(CHAIN, CHAIN + CHAIN_SIZE), itemsOf = (d) => chainItems(chainOf(d));
  const chainSend = (v, ctx, d) => (itemsOf(d) ? sender(PATCH, [CHAIN, CHAIN_SIZE])(v, ctx, d) : null), chainAfter = (d) => (itemsOf(d) ? null : 'Not sent: the chain runs in a loop');
  const efct = block(PATCH, 'efct', (l) => (l.startsWith('CHAIN') ? ['links', 'Next item', l === 'CHAIN TOP ITEM' ? 'FIRST ITEM' : `AFTER ITEM ${l.slice(15)}`, { min: -1, max: CHAIN_SIZE - 2, bias: 1, default: -1, control: 'number', generator: false, sendKey: 'chain', send: chainSend, after: chainAfter, relayout: true }] : ['main', 'Memory', l, UNIT[l]]));
  /** Another item at place k: the items between move by one. */
  const order = range(CHAIN_SIZE - 1).map((k) => ({
    key: `chain_${k}`, offset: CHAIN, label: `Place ${k + 1}`, section: 'chain', group: 'Order', control: 'list', generator: false, relayout: true, sendKey: 'chain', send: chainSend, options: range(CHAIN_SIZE - 1).map((i) => [i, `Item ${i}`]),
    get: (d) => itemsOf(d)?.[k] ?? 0, set: (d, v) => { const l = itemsOf(d); if (!l || k >= l.length || !l.includes(v)) return; l.splice(l.indexOf(v), 1); l.splice(k, 0, v); d.set(withOrder(chainOf(d), l), CHAIN); },
    dynamic: (d) => { const l = itemsOf(d); return { hidden: !l || k >= l.length, options: (l ?? []).slice().sort((a, b) => a - b).map((i) => [i, `Item ${i}`]) }; },
  }));

  const fx = (n) => block(PATCH, `fx ${n}`, (l) => {
    if (l === 'TYPE') return [`fx${n}`, `FX ${n}`, 'TYPE', { options: FX_TYPES.map((t, i) => [i, t]), relayout: true, control: 'list', help: 'Press Get afterwards: Roland does not say what the unit does with the values below' }];
    if (l === 'OFF/ON') return [`fx${n}`, `FX ${n}`, 'ON/OFF'];
    if (l === 'DuplicationNumber') return [`fx${n}`, `FX ${n}`, 'DUPLICATION NUMBER', { control: 'number', generator: false }];
    return [`fx${n}`, `Settings of FX ${n}`, l.replace('FX Parameter', 'Parameter'), { min: -20000, max: 20000, default: 0, bias: CENTRE, control: 'number', generator: false }];
  });

  // ---------------------------------------------------------------- assignments: the unit takes one only whole, when its last byte arrives
  const ASSIGN = { SW: 'ON/OFF', TARGET_FX_ITEM: 'FX', MODE: 'MODE', 'INT PDL TRIGGER': 'INTERNAL PEDAL TRIGGER', 'INT PDL TIME': 'INTERNAL PEDAL TIME', 'INT PDL CURVE': 'INTERNAL PEDAL CURVE' }, rowAt = (l) => D.BLOCKS.Assign.find((r) => r[4] === l)[0];
  const SOURCES = LISTS[D.BLOCKS.Assign.find((r) => r[4] === 'SOURCE')[5]], INTERNAL = SOURCES.indexOf('INT PDL'), WAVE = SOURCES.indexOf('WAVE PDL');
  function assign(n) {
    const at = PATCH.at(`assign ${n}`), size = PATCH.part(`assign ${n}`).size, sec = n <= 10 ? 'assign1' : 'assign2', group = `Assign ${n}`, whole = { sendKey: `assign${n}`, send: sender(PATCH, [at, size]) };
    const field = (l, nibbles) => ({ offset: at + rowAt(l), ...(nibbles ? { nibbles } : {}) }), lo = field('ACT RANGE LO', 4), hi = field('ACT RANGE HI', 4), msb = field('MIDI BANK MSB', 2), lsb = field('MIDI BANK LSB', 2), min = field('TARGET MIN', 4), max = field('TARGET MAX', 4), target = field('TARGET', 4);
    const is = (l, v) => (d) => ({ hidden: d[at + rowAt(l)] !== v }), at4 = (d, f) => readParam(d, f), ofTarget = (...l) => (d) => ({ hidden: !l.includes(at4(d, target)) });
    const EXTRA = {
      SOURCE: { control: 'list', relayout: true }, 'WAVE RATE': { control: 'list', dynamic: is('SOURCE', WAVE) }, WAVEFORM: { dynamic: is('SOURCE', WAVE) },
      'INT PDL TRIGGER': { control: 'list', dynamic: is('SOURCE', INTERNAL) }, 'INT PDL TIME': { dynamic: is('SOURCE', INTERNAL) }, 'INT PDL CURVE': { dynamic: is('SOURCE', INTERNAL) },
      ...Object.fromEntries([['TARGET MIN', min], ['TARGET MAX', max]].map(([l]) => [l, { min: -CENTRE, max: CENTRE - 1, default: 0, bias: CENTRE, control: 'number', help: 'The number the setting has inside the unit. Out of the range of the setting, the unit ignores the assignment', dynamic: (d) => (at4(d, target) === PC_TARGET ? { min: 0, max: 1 } : {}) }])),
      'ACT RANGE LO': { control: 'number', get: (d) => at4(d, lo), set: (d, v) => { writeParam(d, lo, v); if (at4(d, hi) < v) writeParam(d, hi, Math.max(1, v)); } }, 'ACT RANGE HI': { control: 'number', get: (d) => at4(d, hi), set: (d, v) => { writeParam(d, hi, v); if (at4(d, lo) > v) writeParam(d, lo, v); } },
      'MIDI CH': { control: 'list', dynamic: ofTarget(CC_TARGET, PC_TARGET) }, 'MIDI CC#': { control: 'cc', dynamic: ofTarget(CC_TARGET) }, 'MIDI CC VALUE MIN': { control: 'number', dynamic: ofTarget(CC_TARGET) }, 'MIDI CC VALUE MAX': { control: 'number', dynamic: ofTarget(CC_TARGET) }, 'MIDI PC#': { control: 'list', dynamic: ofTarget(PC_TARGET) },
      'MIDI BANK MSB': { control: 'list', dynamic: ofTarget(PC_TARGET), get: (d) => at4(d, msb), set: (d, v) => { writeParam(d, msb, v); if (!v) writeParam(d, lsb, 0); } }, 'MIDI BANK LSB': { control: 'list', dynamic: (d) => ({ hidden: at4(d, target) !== PC_TARGET || !at4(d, msb) }) },
    };
    return block(PATCH, `assign ${n}`, (l) => [sec, group, ASSIGN[l] ?? l, { generator: false, ...whole, ...(l === 'TARGET_FX_ITEM' ? { options: FX_ITEMS, control: 'list' } : {}), ...(l === 'TARGET' ? { drop: true } : {}), ...EXTRA[l], ...(EXTRA[l]?.dynamic && /SOURCE|MSB/.test(l) ? { relayout: true } : {}) }])
      .flatMap((p) => (p.drop ? targetParams({ key: p.key, offset: p.offset, section: sec, group, ...whole, midi: true, after: (d, t) => { if (t === PC_TARGET) { writeParam(d, min, CENTRE); writeParam(d, max, CENTRE + 1); } } }) : [p]));
  }

  const PATCH_PARAMS = [...memoryCommon, ...led, ...range(ASSIGNS).flatMap((i) => assign(i + 1)), ...order, ...efct, ...range(FX_COUNT).flatMap((i) => fx(i + 1))];
  const PATCH_SECTIONS = [section('main', 'Memory'), section('chain', 'Chain'), ...range(FX_COUNT).map((i) => section(`fx${i + 1}`, `FX${i + 1}`)), section('knobs', 'Knobs'), section('control', 'Controls'), section('assign1', 'Assign 1-10'), section('assign2', 'Assign 11-20'), section('midi', 'MIDI'), section('links', 'Chain items')];

  // ---------------------------------------------------------------- system
  const modes = (o) => (model === 'GX-100' ? o.slice(0, 2) : o);
  /** The two ends of the banks: the unit takes them only together. */
  const extents = ['MIN', 'MAX'].map((e) => D.BLOCKS.SystemCommon.find((r) => r[4] === `BANK EXTENT ${e}(${model})`)[0]);
  const here = (l) => extents[l.endsWith('MIN') ? 0 : 1];
  const system = [
    ...block(SYSTEM, 'common', (l) => {
      if (l === 'Memory Number') return ['panel', 'Memory', l, { hidden: true, generator: false, readOnly: true, send: undefined }];
      if (l.startsWith('BANK EXTENT')) return ['panel', 'Banks', l, { control: 'list', sendKey: 'extent', send: sender(SYSTEM, [extents[0], 2]), get: (d) => d[here(l)], set: (d, v) => { d[here(l)] = v; if (d[extents[0]] > d[extents[1]]) { d[extents[0]] = v; d[extents[1]] = v; } } }];
      if (l === 'BANK CHANGE MODE') return ['panel', 'Banks', l]; if (/^TUNER/.test(l)) return ['panel', 'Tuner', l]; if (/^(LOCK STATUS|KNOB|TOUCH SCREEN|BUTTON|OUTPUT LEVEL LOCK)$/.test(l)) return ['panel', 'Panel lock', l];
      if (/^AMP CTL/.test(l)) return ['io', 'Amp control', l]; if (/^EXP\d HOLD/.test(l)) return ['control', 'Pedals', spaced(l)];
      return ['panel', 'Screen and power', l];
    }),
    ...block(SYSTEM, 'control', (l, r) => control(l) ?? (l === 'CONTROL MODE' ? ['control', 'Mode', l, { options: modes(valuesOf(r).options), max: model === 'GX-100' ? 1 : 3 }] : l === 'INPUT SETTING' ? ['in', 'In use', l] : l === 'GLOBAL EQ SW' ? ['io', 'Global EQ', 'ON/OFF'] : ['control', 'Two switches together', l.replace(' Function', '').toUpperCase()])).map((p) => (p.label === 'DOWN & UP' || p.label === 'UP & CTL1' ? { ...p, label: p.label.replace('CTL1', 'CTL 1') } : p)),
    ...block(SYSTEM, 'midi', (l) => (/ CC#$/.test(l) ? ['midi', 'Controllers sent', spaced(l.slice(0, -4)), { control: 'list' }] : ['midi', 'MIDI', l])),
    ...block(SYSTEM, 'inout', (l) => (l.startsWith('USB') ? ['io', 'USB', l.replace(/^USB /, '').replace(':', ' ')] : ['io', 'Output', l.replace(':', ' '), l.startsWith('AIRD') ? { control: 'list' } : {}])),
    ...block(SYSTEM, 'efct', (l) => ['panel', 'Phrase loop', l.slice(12)]),
    ...block(SYSTEM, 'pitch', (l) => ['panel', 'Tuner', l, l.startsWith('TT') ? { options: LISTS[D.BLOCKS.SystemPitch.find((r) => r[4] === l)[5]].map((t, i) => [D.BLOCKS.SystemPitch.find((r) => r[4] === l)[2] + i, t]) } : {}]),
    ...range(10).flatMap((i) => block(SYSTEM, `input ${i + 1}`, (l) => (l === 'NAME' ? ['in', 'Names', l, { hidden: true, generator: false }] : ['in', `Input setting ${i + 1}`, l]))),
    ...block(SYSTEM, 'eq', (l) => ['io', 'Global EQ', l.replace('MAIN:', '')]),
    ...range(3).flatMap((m) => range(128).map((i) => { const offset = SYSTEM.at(`map ${m + 1}`) + 4 * i; return { key: `map${m + 1}_${i}`, label: `Program ${i + 1}`, section: `map${m + 1}`, group: `Programs ${(i >> 5) * 32 + 1}-${(i >> 5) * 32 + 32}`, offset, nibbles: 4, default: ALL[(m * 128 + i) % ALL.length], ...memoryList, send: sender(SYSTEM, [offset, 4]) }; })),
  ];
  const SYSTEM_SECTIONS = [section('panel', 'Panel'), section('in', 'Inputs'), section('io', 'Outputs / USB'), section('control', 'Controls'), section('midi', 'MIDI'), ...[1, 2, 3].map((n) => section(`map${n}`, `Program map ${n}`))];

  // ---------------------------------------------------------------- first bytes: every value inside its range
  function firsts(L) { const d = new Uint8Array(L.size); for (const p of L.parts) if (p.block) for (const [at, n, min] of D.BLOCKS[p.block]) writeParam(d, { offset: p.offset + at, ...(n > 1 ? { nibbles: n } : {}) }, min); return d; }
  const first = (l, block) => D.BLOCKS[block].find((r) => r[4] === l);
  const blank = () => {
    const d = firsts(PATCH), put = (part, block, l, v) => { const r = first(l, block); writeParam(d, { offset: PATCH.at(part) + r[0], ...(r[1] > 1 ? { nibbles: r[1] } : {}) }, v); };
    d.set([...'INIT MEMORY'.padEnd(16)].map((c) => c.charCodeAt(0)), COMMON); put('efct', 'MemoryEfct', 'MEMORY LEVEL', 100); put('efct', 'MemoryEfct', 'BPM', 1200);
    for (let n = 1; n <= FX_COUNT; n++) for (let v = 1; v <= FX_VALUES; v++) put(`fx ${n}`, 'MemoryFxItem', `FX Parameter ${v}`, CENTRE);
    for (let n = 1; n <= ASSIGNS; n++) { put(`assign ${n}`, 'Assign', 'TARGET MIN', CENTRE); put(`assign ${n}`, 'Assign', 'TARGET MAX', CENTRE); put(`assign ${n}`, 'Assign', 'ACT RANGE HI', first('ACT RANGE HI', 'Assign')[3]); }
    return d;
  };
  const blankSystem = () => {
    const d = firsts(SYSTEM); for (const p of system) if (p.key.startsWith('map')) writeParam(d, p, p.default);
    for (const p of system) if (p.format === FORMATS.dB.format) writeParam(d, p, 32);
    for (const m of ['GX-100', 'GX-10']) { const r = first(`BANK EXTENT MAX(${m})`, 'SystemCommon'); d[r[0]] = r[3]; }
    const cut = first('MAIN:HIGH CUT', 'SystemGlobalEq'); d[SYSTEM.at('eq') + cut[0]] = cut[3]; writeParam(d, system.find((p) => p.label === 'REF. PITCH'), 440); return d;
  };
  /** Whether a memory holds no effect settings: the editor's own first one, not one read from a unit. */
  const isBlank = (d) => itemsOf(d)?.length === 0 && range(FX_COUNT).every((i) => range(FX_VALUES).every((v) => readParam(d, { offset: PATCH.at(`fx ${i + 1}`) + 3 + 4 * v, nibbles: 4 }) === CENTRE));
  const typeAt = (n) => PATCH.at(`fx ${n}`), typeOf = (d, n) => d[typeAt(n)], isOn = (d, n) => d[typeAt(n) + 1] === 1, setFx = (d, n, type, on) => { d[typeAt(n)] = type; d[typeAt(n) + 1] = on ? 1 : 0; };
  return { model, N, PATCH, SYSTEM, PATCH_PARAMS, PATCH_SECTIONS, SYSTEM_PARAMS: system, SYSTEM_SECTIONS, ALL, numberLabel, valid, slotOf, userParts, blank, blankSystem, isBlank, chainOf, itemsOf, CHAIN, typeOf, isOn, setFx, targetName, STATES, GROUPS, CC_TARGET, PC_TARGET, sender, byKey: new Map(PATCH_PARAMS.map((p) => [p.key, p])) };
}
