// The PC2's and PC1X's objects as editor parameters. Values and texts come from kurzweil-pc2-data.js; this file says which items a page
// shows when. The pages of a layer are the K2500's: the units share its program format, though their panels show only part of it.

import { HEAD, P, S, F, T, PANEL, spec, layerAt, layersOf, zoneAt, isKb3, s16, put16, slotOf, number3 } from './kurzweil-pc2-model.js';

const range = (a, n) => Array.from({ length: n }, (_, i) => a + i);
const s8 = (v) => v << 24 >> 24;
/** What the pages show at the moment: the layer of a program, the number whose stored effects are shown. */
export const view = { layer: 0, entry: 0 };
/** Wet levels are 0-127 inside and 0-100% on the unit. */
export const toPercent = (b) => Math.floor(b * 100 / 127), fromPercent = (p) => Math.ceil(p * 1.27);

export function pc2Params(D, u) {
  const { PAGES, LISTS, FXA, FXB, FX_TEXTS, CONTROL_NUMBERS, SOURCES, PAN_TABLES, VELOCITY_MAPS, PRESSURE_MAPS, EXCLUSIVES } = D, { PROGRAMS, SETUPS, KEYMAPS } = u.names;
  const layer = (d) => layerAt(Math.min(view.layer, layersOf(d) - 1));
  const BASE = { p: () => HEAD, l: layer };

  // ------------------------------------------------------------------ values
  const NOTE = /^C -1/, LONG = 40;
  function shown(row) {
    const s = spec(row, LISTS), { texts, values } = s;
    if (s.ui) return s.ui;
    if (texts && (texts.length <= LONG || texts[0] === 'OFF' || texts[0] === 'None' || NOTE.test(texts[0]))) return (s.ui = { options: values.map((v) => [v, s.text(v)]), control: 'list' });
    if (s.plain) return (s.ui = { min: values[0], max: values.at(-1), format: s.text });
    return (s.ui = { min: 0, max: values.length - 1, format: (i) => s.text(values[Math.max(0, Math.min(values.length - 1, i))]), indexed: true });
  }
  /** A stored value the page's own range has no place for is shown all the same. */
  function beyond(row, ui, now) {
    const s = spec(row, LISTS), text = (v) => String((s.texts?.[0] === 'OFF' ? SOURCES[v] : s.texts?.[1] === 'a+b' && v === 70 ? 'Not set' : null) ?? s.text(v)).trim(); // 70: what programs hold in the functions they do not use
    if (ui.options) return ui.options.some(([v]) => v === now) ? {} : { options: [...ui.options, [now, text(now)]] };
    return ui.indexed || (now >= ui.min && now <= ui.max) ? {} : { min: Math.min(ui.min, now), max: Math.max(ui.max, now), format: (v) => (s.values.includes(v) ? s.text(v) : String(v)) };
  }
  const getAt = (row, d, a) => { const s = spec(row, LISTS), v = s.get(d, a); return shown(row).indexed ? s.index(v) : v; };
  const setAt = (row, d, a, v) => { const s = spec(row, LISTS); s.set(d, a, shown(row).indexed ? s.values[Math.max(0, Math.min(s.values.length - 1, v))] : v); };
  function param(row, { key, section, group, label, base = BASE[row[0]], hide, after, ...rest }) {
    const off = row[1], ui = shown(row), p = {
      key, section, group, label, ...(base === layer ? {} : { offset: base(null) + off }), ...ui, ...rest,
      get: (d) => getAt(row, d, base(d) + off), set: (d, v) => { setAt(row, d, base(d) + off, v); after?.(d, v); },
      dynamic: (d) => (hide?.(d) ? { hidden: true } : beyond(row, ui, spec(row, LISTS).get(d, base(d) + off))),
    };
    delete p.indexed;
    return p;
  }
  const item = (page, n, o = {}) => param(PAGES[page][n][1], { key: `${page}.${n}`, label: PAGES[page][n][0], ...o });
  const items = (page, list, o = {}) => list.map((x) => { const [n, label, more] = Array.isArray(x) ? x : [x]; return item(page, n, { ...o, ...(label ? { label } : {}), ...more }); });
  const all = (page, o) => items(page, range(0, PAGES[page].length), o);
  /** A byte (or part of one) of a setup or the Master. choices: [[value, text]], or numbers from min to max. */
  const byte = (at, o) => {
    const { mask = 255, signed = false, word = false, choices, min, max, hide, after, ...rest } = o, sh = mask === 255 ? 0 : 31 - Math.clz32(mask & -mask);
    const get = (d) => (word ? s16(d, at) : signed ? s8(d[at]) : (d[at] & mask) >> sh);
    const p = { offset: at, ...(choices ? { control: 'list', options: choices } : { min, max }), ...rest, get, set: (d, v) => { if (word) put16(d, at, v); else d[at] = mask === 255 ? v & 255 : (d[at] & ~mask) | (v << sh & mask); after?.(d, v); } };
    p.dynamic = (d) => { if (hide?.(d)) return { hidden: true }; const now = get(d); return choices ? (choices.some(([v]) => v === now) ? {} : { options: [...choices, [now, String(now)]] }) : now >= min && now <= max ? {} : { min: Math.min(min, now), max: Math.max(max, now) }; };
    return p;
  };
  const OFF_ON = [[0, 'Off'], [1, 'On']], CHANNELS = range(1, 16).map((n) => [n, String(n)]);
  const NOTES = range(0, 128).map((n) => [n, `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][n % 12]}${Math.floor(n / 12) - 1}`]);
  const NONE_127 = [[255, 'None'], ...range(0, 128).map((n) => [n, String(n)])];
  const count = (texts, from = 0) => texts.map((t, i) => [i + from, t]);

  // ------------------------------------------------------------------ names
  const TABLE = { program: PROGRAMS, setup: SETUPS };
  /** The name of a program or setup: one read from the unit, else the factory's. */
  const nameFor = (key, id, ctx) => { const n = ctx?.names?.[key]?.get?.(slotOf(id).join(':')) ?? TABLE[key]?.[id]; return n === undefined || n === null || n === '(empty)' ? null : String(n).trim(); };
  function programs(ctx, now) {
    const ids = new Set(Object.keys(PROGRAMS).map(Number));
    if (ctx?.names?.program?.keys) for (const k of ctx.names.program.keys()) { const [b, i] = k.split(':').map(Number); if (nameFor('program', b * 128 + i + 1, ctx)) ids.add(b * 128 + i + 1); }
    if (now > 0) ids.add(now);
    return [...ids].sort((a, b) => a - b).map((id) => [id, `${number3(id)} ${nameFor('program', id, ctx) ?? ''}`.trim()]);
  }
  /** Factory objects of a type and the unit's own ones, as choices. */
  const withOwn = (type, list, now) => { const own = u.own?.[type], out = own?.size ? [...list.filter(([v]) => !own.has(v)), ...[...own].map(([i, n]) => [i, `${i} ${n}`])].sort((a, b) => a[0] - b[0]) : list; return out.some(([v]) => v === now) ? out : [...out, [now, String(now)]]; };
  const KEYMAP_LIST = Object.entries(KEYMAPS).map(([i, n]) => [Number(i), `${i} ${n}`]);
  const PROGRAM_LIST = programs(null, 0);

  // ------------------------------------------------------------------ effects
  const FX_LIST = (table) => Object.entries(table).map(([i, x]) => [Number(i), `${i} ${x[0]}`]), A_LIST = FX_LIST(FXA), B_LIST = FX_LIST(FXB);
  const both = (id) => FXA[id]?.[2].length > 4;
  const index = (table, raw) => (raw - FX_TEXTS[table][0]) & 255, rawOf = (table, i) => (i + FX_TEXTS[table][0]) & 255, textOf = (table, raw) => FX_TEXTS[table][1][index(table, raw)] ?? `(${raw})`;
  /** How a control shows the raw value of an effect's parameter. */
  function fxUi(table, raw) {
    const texts = FX_TEXTS[table][1], i = index(table, raw), over = i >= texts.length;
    if (texts.length <= LONG) return { options: [...texts.map((t, k) => [k, t]), ...(over ? [[i, `(${raw})`]] : [])], control: 'list', min: undefined, max: undefined, format: undefined };
    return { options: undefined, control: 'knob', min: 0, max: over ? i : texts.length - 1, format: (k) => texts[k] ?? `(${rawOf(table, k)})` };
  }
  /** The effects of a program, a setup, the Master or a stored entry. at: where each field is; none(d): nothing is stored. */
  function fxParams({ at, section, key = '', none = () => false, stored = false }) {
    const o = { section }, idA = (d) => s16(d, at(d).a), idB = (d) => s16(d, at(d).b), hide = none, out = [];
    const slot = (d, n) => { const A = FXA[idA(d)]?.[2]; return n < 4 || both(idA(d)) ? A?.[n] || null : FXB[idB(d)]?.[2][n - 4] || null; };
    const start = (d, from, n) => { for (let i = from; i < from + n; i++) { const p = slot(d, i); d[at(d).p + i] = p ? p[2] : 0; } };
    const choose = (which, list, set) => ({
      key: `${key}${which}`, ...o, group: which === 'fxa' ? 'FXA' : 'FXB', label: 'Effect', control: 'list', relayout: true, options: list, help: 'Another effect starts with its own standard values.',
      get: (d) => (which === 'fxa' ? idA(d) : idB(d)), set,
      dynamic: (d) => { if (hide(d) || (which === 'fxb' && both(idA(d)))) return { hidden: true }; const now = which === 'fxa' ? idA(d) : idB(d); return { options: list.some(([v]) => v === now) ? list : [...list, [now, now ? String(now) : '0 None']] }; },
    });
    const wet = (which, field, group, hidden = () => false) => ({ key: `${key}${field}`, ...o, group, label: field === 'ab' ? 'A>B' : 'Wet', min: 0, max: 100, format: (v) => `${v}%`, get: (d) => toPercent(d[at(d)[field]]), set: (d, v) => { d[at(d)[field]] = fromPercent(v); }, dynamic: (d) => (hide(d) || hidden(d) ? { hidden: true } : {}) });
    const mute = (field, group, hidden = () => false) => ({ key: `${key}${field}`, ...o, group, label: 'On', control: 'list', options: [[0, 'On'], [1, 'Off']], get: (d) => (d[at(d)[field]] ? 1 : 0), set: (d, v) => { d[at(d)[field]] = v; }, dynamic: (d) => (hide(d) || hidden(d) ? { hidden: true } : {}) });
    const value = (n) => ({
      key: `${key}p${n + 1}`, ...o, group: n < 4 ? 'FXA' : 'FXB', label: `Parameter ${n + 1}`, min: 0, max: 255,
      get: (d) => { const p = slot(d, n); return p ? index(p[1], d[at(d).p + n]) : 0; }, set: (d, v) => { const p = slot(d, n); if (p) d[at(d).p + n] = rawOf(p[1], v); },
      dynamic: (d) => { const p = hide(d) ? null : slot(d, n); return p ? { ...fxUi(p[1], d[at(d).p + n]), label: p[0], group: n < 4 || both(idA(d)) ? 'FXA' : 'FXB' } : { hidden: true }; },
    });
    const twoA = (d) => both(idA(d));
    out.push(choose('fxa', A_LIST, (d, v) => { const was = both(idA(d)); put16(d, at(d).a, v); if (!stored) { put16(d, at(d).chain, FXA[v]?.[1] ?? 0); d[at(d).both] = both(v) ? 1 : 0; } start(d, 0, both(v) ? 8 : 4); if (was && !both(v)) { if (!FXB[idB(d)]) put16(d, at(d).b, 1); start(d, 4, 4); } }));
    out.push(mute('aoff', 'FXA'), wet('A', 'awet', 'FXA'), ...range(0, 4).map(value));
    out.push(choose('fxb', B_LIST, (d, v) => { put16(d, at(d).b, v); start(d, 4, 4); }), mute('boff', 'FXB', twoA), wet('B', 'bwet', 'FXB', twoA), wet('B', 'ab', 'FXB', twoA), ...range(4, 4).map(value));
    out.find((p) => p.key === `${key}ab`).help = 'How much of FXA goes on into FXB.';
    return { list: out, slot };
  }
  const block = (base) => () => ({ chain: base + 2, a: base + 4, awet: base + 6, aoff: base + 7, b: base + 8, bwet: base + 10, boff: base + 11, ab: base + 12, both: base + 14, p: base + 16 });

  // ------------------------------------------------------------------ programs
  const linked = (f) => (p) => ({ set: (d, v) => { const old = p.get(d), l = layer(d); p.set(d, v); if (p.get(d) !== old) f(d, l, p.get(d), old); } });
  const add = (d, a, n) => { d[a] = d[a] + n & 255; }, UPPER = HEAD + 0x110, half = (n) => Math.trunc((n + 1) / 2), lowerPitch = (d, l) => { d[l + 0xba] = d[UPPER] + d[l + 0xaa] & 255; };
  /** What the K2500's own pages change along with a value. */
  const LINKS = {
    '82.0': (p) => ({ relayout: true, set: (d, v) => p.set(d, Math.min(v, d[layer(d) + 5])) }), '82.1': (p) => ({ relayout: true, set: (d, v) => p.set(d, Math.max(v, d[layer(d) + 4])) }),
    '83.7': linked((d, l, v, old) => { add(d, l + 0x9a, old - v); add(d, l + 0xaa, v - old); }),
    '95.3': linked((d, l, v, old) => { const n = half(v) - half(old); if (d[HEAD + 0xc4] & 128) { add(d, UPPER, n); lowerPitch(d, l); } else add(d, l + 0x9a, n); }),
    '95.5': linked((d, l, v) => { const n = half(d[HEAD + 0xc3]) * (v ? 1 : -1); add(d, UPPER, n); add(d, l + 0x9a, -n); lowerPitch(d, l); }),
    // the OS never reads the Lower Transpose of the head: it is in the pitch of the layer's own function, next to the layer's Coarse
    '95.8': (p) => ({ offset: undefined, get: (d) => { const l = layer(d); return s8(d[l + 0xba] - d[l + 0xaa] & 255); }, set: (d, v) => { d[UPPER] = v & 255; lowerPitch(d, layer(d)); }, dynamic: (d) => { if (!isKb3(d)) return { hidden: true }; const v = s8(d[layer(d) + 0xba] - d[layer(d) + 0xaa] & 255); return v < p.min ? { min: -128 } : {}; } }),
    '102.0': linked((d, l, v, old) => add(d, l + 0xba, v - old)),
  };
  // the functions of a layer's two blocks: name and the page of each part. The unit names several numbers alike.
  const TWO = { 61: ['None'], 2: ['2P Lowpass', 144, 161], 5: ['2P Lowpass', 144, 161], 3: ['Bandpass', 144, 162], 7: ['Bandpass', 144, 162], 4: ['Notch Filt', 144, 162], 9: ['Notch Filt', 144, 162], 11: ['Para Mid', 144, 174], 51: ['Para Mid', 144, 174], 64: ['Sine', 163, 174] };
  const ONE = { 60: ['None'], 15: ['LP Filt', 144], 22: ['LP Filt', 144], 16: ['HP Filt', 144], 23: ['HP Filt', 144], 34: ['Treble', 174], 45: ['Treble', 174], 19: ['Shaper', 147], 20: ['Dist', 150], 26: ['Saw+Shp', 163], 27: ['Saw+Shp', 163], ...Object.fromEntries([30, 32, 41, 43].map((n) => [n, ['Gain', 174]])), ...Object.fromEntries([31, 33, 42, 44].map((n) => [n, ['Tone Adj', 174]])) };
  // these read their controls once, when a note starts; the others of the same name follow them while it sounds
  const AT_START = new Set([5, 7, 9, 11, 22, 23, 30, 31, 32, 33, 34]);
  const funList = (table) => Object.entries(table).map(([v, [t]]) => [Number(v), t === 'None' ? 'None' : `${t} (${AT_START.has(Number(v)) ? `${v}, at note start` : v})`]).sort((a, b) => (a[1] === 'None' ? -1 : b[1] === 'None' ? 1 : a[1] < b[1] ? -1 : 1));
  const TWO_LIST = funList(TWO), ONE_LIST = funList(ONE), wide = (d) => d[layer(d) + 0xb6] === 1, block1 = 0xb8;
  /** [function's name, page] behind part b (0 or 1) of a layer, or null. */
  function part(d, b) {
    const l = layer(d);
    if (wide(d)) { const f = TWO[d[l + 0xb9]]; return f?.[1 + b] ? [f[0], f[1 + b]] : null; }
    const f = ONE[d[l + 0xb9 + b * 16]]; return f?.[1] ? [f[0], f[1]] : null;
  }
  const lfoItems = (i) => [[i, 'Min Rate'], [i + 1, 'Max Rate'], [i + 2, 'Rate Control'], [i + 3, 'Shape'], [i + 4, 'Phase']], funItems = (i) => [[i, 'Input a'], [i + 1, 'Input b'], [i + 2, 'Function']];

  function programParams() {
    const kb3 = isKb3, plain = (d) => !isKb3(d), out = [];
    const chooser = (section) => ({
      key: `layer@${section}`, section, group: 'Layer', label: 'Show layer', view: true, relayout: true, control: 'list', options: [[0, '1 of 1']],
      get: (d) => Math.min(view.layer, layersOf(d) - 1), set: (_d, v) => { view.layer = v; }, dynamic: (d) => (kb3(d) ? { hidden: true } : { options: range(0, layersOf(d)).map((n) => [n, `${n + 1} of ${layersOf(d)}`]) }),
    });
    const L = (section, group, more) => ({ section, group, hide: kb3, ...more });
    out.push(...items(81, [0, 1], L('common', 'COMMON')), ...items(81, [2, [3, 'Portamento Rate'], [4, 'Legato Play'], [5, 'Attack Portamento']], L('common', 'COMMON', { hide: (d) => kb3(d) || !(d[HEAD + 3] & 1) })));
    const EXCL = [[0, 'None'], ...Object.entries(EXCLUSIVES).map(([i, n]) => [Number(i), `${i} ${n}`])];
    out.push({ key: 'drums', section: 'common', group: 'DRUMS', label: 'Drum Program', control: 'list', offset: HEAD + 7, options: OFF_ON, help: 'On: Drum Remap (Global and MIDI) moves its sounds to other keys.', get: (d) => d[HEAD + 7], set: (d, v) => { d[HEAD + 7] = v; } },
      { key: 'exclusive', section: 'common', group: 'DRUMS', label: 'Exclusive Keys', control: 'list', offset: HEAD + 6, options: EXCL, help: 'Which keys cut each other off, as an open and a closed hi-hat. All: every key.', get: (d) => d[HEAD + 6], set: (d, v) => { d[HEAD + 6] = v; }, dynamic: (d) => ({ options: withOwn(T.EXCLUSIVE, EXCL, d[HEAD + 6]) }) });
    out.push({ ...item(81, 6, L('common', 'COMMON', { relayout: true, help: 'One LFO2, ASR2, FUN2 and FUN4 for all layers. On copies them from the layer shown; Off gives the common ones to every layer.' })), set: globals });
    for (const [o, t] of [[13, 'Mod Wheel'], [14, 'Breath'], [8, 'Data'], [10, 'MIDI 9'], [11, 'MIDI 12'], [9, 'MIDI 13'], [12, 'MIDI 29']]) out.push(byte(HEAD + o, { key: `init${o}`, section: 'common', group: 'Init Value', label: t, choices: NONE_127 }));
    // LAYER
    out.push(chooser('layer'), ...items(82, [0, 1, 2, 3], L('layer', 'Range')), ...items(82, [[8, 'Enable'], [9, 'Enable Sense'], [18, 'Enable Min'], [19, 'Enable Max']], L('layer', 'Enable')),
      ...items(82, [4, 17, 10], L('layer', 'Playing')), ...items(82, [[5, 'Delay Control'], [6, 'Min Delay'], [7, 'Max Delay']], L('layer', 'Delay')), ...items(82, [11], L('layer', 'Pedals and release')), {
      key: 'catch', section: 'layer', group: 'Pedals and release', label: 'Pedal Catch', control: 'list', options: [[0, 'On'], [1, 'Off']], help: 'On: the sustain pedal also holds notes that are already fading after their key was let go.',
      get: (d) => d[layer(d) + 8] >> 6 & 1, set: (d, v) => { const a = layer(d) + 8; d[a] = (d[a] & ~0x40) | v << 6; }, dynamic: (d) => (kb3(d) ? { hidden: true } : {}),
    }, ...items(82, [12, 13, 14, [15, null, { help: 'On: a note let go early still plays its first attack stage to the end.' }], [16, null, { help: 'On: a note let go early still plays all three attack stages to the end.' }]], L('layer', 'Pedals and release')));
    // KEYMAP
    const stereo = (d) => !!(d[layer(d) + 9] & 32);
    const keymap = (key, o, label, hide) => ({ key, section: 'keymap', group: 'KEYMAP', label, control: 'list', options: KEYMAP_LIST, get: (d) => s16(d, layer(d) + o), set: (d, v) => put16(d, layer(d) + o, v), dynamic: (d) => (kb3(d) || hide(d) ? { hidden: true } : { options: withOwn(T.KEYMAP, KEYMAP_LIST, s16(d, layer(d) + o)) }) });
    const xposeFine = { key: 'xposefine', section: 'keymap', group: 'KEYMAP', label: 'Xpose Fine', min: -100, max: 100, format: (v) => `${v}ct`, help: 'Xpose in cents.', get: (d) => s8(d[layer(d) + 0x9b]), set: (d, v) => { d[layer(d) + 0x9b] = v & 255; },
      dynamic: (d) => { const v = s8(d[layer(d) + 0x9b]); return kb3(d) ? { hidden: true } : v < -100 || v > 100 ? { min: -128, max: 127 } : {}; } };
    out.push(chooser('keymap'), keymap('km', 0xa4, 'KeyMap', stereo), keymap('km1', 0xa4, 'KeyMap 1', (d) => !stereo(d)), keymap('km2', 0xa0, 'KeyMap 2', (d) => !stereo(d)),
      ...items(83, [[9, 'Stereo', { relayout: true }], 4], L('keymap', 'KEYMAP')), xposeFine, ...items(83, [5, 6, [7, null, { help: 'Moves Xpose down and the pitch up by the same amount: other samples, same notes.' }], [3, 'Alt Control'], [11, 'Alt Method'], [8, 'Playback Mode'], 10], L('keymap', 'KEYMAP')));
    // ALGORITHM and its functions
    const PAD = 'Only the 6 dB step works here: 12dB plays as 0dB, 18dB as 6dB.', KSTART = 'Unipolar: key tracking begins above this key. Bipolar: it works both ways from C 4 and stops at this key.';
    const ALG = [[1, '1 (2-1-A)'], [2, '2 (1-1-1-A)'], [3, '3 (1-M-1-A)'], [4, '4 (1-M-1-A)']];
    out.push(chooser('dsp'), { key: 'algorithm', section: 'dsp', group: 'ALG', label: 'Algorithm', control: 'list', relayout: true, options: ALG, help: 'Algorithm 1 has one function with two values, the others two functions.', get: (d) => d[layer(d) + 0xb6],
      set: (d, v) => { const l = layer(d); d[l + 0xb6] = v; const table = v === 1 ? TWO : ONE, none = v === 1 ? 61 : 60; if (!table[d[l + 0xb9]]) d[l + 0xb9] = none; if (!ONE[d[l + 0xc9]]) d[l + 0xc9] = 60; }, dynamic: (d) => { if (kb3(d)) return { hidden: true }; const now = d[layer(d) + 0xb6]; return ALG.some(([v]) => v === now) ? {} : { options: [...ALG, [now, String(now)]] }; } });
    for (const b of [0, 1]) out.push({ key: `f${b + 1}`, section: 'dsp', group: 'ALG', label: `F${b + 1}`, control: 'list', relayout: true, options: ONE_LIST, help: 'At note start: its controls count only when a note begins. The others follow them while it sounds.', get: (d) => d[layer(d) + 0xb9 + b * 16], set: (d, v) => { d[layer(d) + 0xb9 + b * 16] = v; },
      dynamic: (d) => { if (kb3(d) || (b && wide(d))) return { hidden: true }; const list = wide(d) ? TWO_LIST : ONE_LIST, now = d[layer(d) + 0xb9 + b * 16]; return { options: list.some(([v]) => v === now) ? list : [...list, [now, `None (${now})`]] }; } });
    for (const b of [0, 1]) for (let i = 0; i < 12; i++) {
      const at = (d) => layer(d) + block1 + b * 16, row = (d) => { const p = kb3(d) ? null : part(d, b); return p ? PAGES[p[1]][i]?.[1] ?? null : null; };
      out.push({ key: `f${b + 1}.${i}`, section: 'dsp', group: `F${b + 1}`, label: `F${b + 1} value ${i + 1}`, min: 0, max: 127, get: (d) => { const r = row(d); return r ? getAt(r, d, at(d) + r[1]) : 0; }, set: (d, v) => { const r = row(d); if (r) setAt(r, d, at(d) + r[1], v); },
        dynamic: (d) => { const r = row(d); if (!r) return { hidden: true }; const [name, page] = part(d, b), item = PAGES[page][i][0], what = { 144: 'Freq', 161: 'Res', 162: 'Width', 163: 'Pitch', 174: 'Amp', 147: 'Amt', 150: 'Amp' }[page]; return { label: `${what} ${item}`, help: item === 'KStart' ? KSTART : item === 'Pad' && !(name === '2P Lowpass' && !b) ? PAD : undefined, min: undefined, max: undefined, options: undefined, control: 'knob', format: undefined, ...shown(r), ...beyond(r, shown(r), spec(r, LISTS).get(d, at(d) + r[1])) }; } });
    }
    const volume = items(174, range(0, 10), { section: 'dsp', group: 'Volume', base: (d) => (d ? layer(d) : 0) + 0xd8, hide: kb3 }); // the layer's last block is always its volume
    out.push(...volume.map((p, i) => ({ ...p, key: `vol.${i}`, offset: undefined })));
    // PITCH and OUTPUT
    out.push(chooser('pitch'), ...all(85, L('pitch', 'PITCH')), chooser('output'));
    const PAIR = { help: 'Kept from the K2500. This unit never uses it: all pairs play alike.' }, side = (v) => (v ? `${v < 0 ? 'L' : 'R'}${Math.abs(v)}` : 'C');
    const pan = (key, at, label, hide, own = {}) => ({ key, section: 'output', group: 'OUTPUT', label, min: -64, max: 63, format: side, get: (d) => (d[layer(d) + at] << 25) >> 25, set: (d, v) => { d[layer(d) + at] = v & 255; }, dynamic: (d) => (kb3(d) || hide(d) ? { hidden: true } : {}), ...own });
    out.push(pan('pan', 0xe7, 'Pan', stereo), pan('pan1', 0xe7, 'Pan 1', (d) => !stereo(d)), pan('pan2', 0xdb, 'Pan 2', (d) => !stereo(d)));
    out.push({ key: 'panmode', section: 'output', group: 'OUTPUT', label: 'Mode', control: 'list', options: count(['Fixed', '+MIDI', 'Auto', 'Revrs']), help: '+MIDI: moved by MIDI pan. Auto and Revrs: also by the key played.', get: (d) => d[layer(d) + 0xe6] >> 5 & 3, set: (d, v) => { const a = layer(d) + 0xe6; d[a] = (d[a] & ~0x60) | v << 5; }, dynamic: (d) => (kb3(d) ? { hidden: true } : {}) });
    out.push(...items(84, [[19, 'Gain'], [16, 'Pair', PAIR]], L('output', 'OUTPUT', { hide: (d) => kb3(d) || stereo(d) })), ...items(84, [[44, 'Gain'], [40, 'Pair', PAIR]], L('output', 'OUTPUT', { hide: (d) => kb3(d) || !stereo(d) })));
    const PANS = [[0, 'None'], ...Object.entries(PAN_TABLES).map(([i, n]) => [Number(i), `${i} ${n}`])];
    out.push({ key: 'pantable', section: 'output', group: 'OUTPUT', label: 'Pan Table', control: 'list', options: PANS, help: 'Places each key in the stereo picture.', get: (d) => d[layer(d) + 0x12], set: (d, v) => { d[layer(d) + 0x12] = v; }, dynamic: (d) => (kb3(d) ? { hidden: true } : { options: withOwn(T.PANTABLE, PANS, d[layer(d) + 0x12]) }) });
    out.push(...items(84, [[45, 'CrossFade'], [46, 'CrossFade Sense']], L('output', 'Crossfade')));
    // ENVELOPES
    const LEVEL = { help: 'Counts only when this stage\'s time is above 0.' }, needsTime = (t) => /^(Att[23]|Rel[12]) Level/.test(t);
    const stages = ['Att1', 'Att2', 'Att3', 'Dec1', 'Rel1', 'Rel2', 'Rel3'], natural = (d) => kb3(d) || !!(d[layer(d) + 0x4a] & 1);
    const env = (page, from, group, hide, last) => stages.flatMap((t, i) => (i === 6 && !last ? [[from + 12, 'Rel3 Time']] : [[from + 2 * i, `${t} Time`], [from + 2 * i + 1, `${t} Level`]])).map(([n, label]) => item(page, n, { section: 'env', group, label, hide, ...(needsTime(label) ? LEVEL : {}) }));
    out.push(chooser('env'), item(86, 0, L('env', 'AMPENV', { label: 'Mode', relayout: true, help: 'Natural: the envelope that comes with the sample.' })), ...env(86, 2, 'AMPENV', natural, false), item(86, 15, L('env', 'AMPENV', { label: 'Loop', hide: natural })), item(86, 16, L('env', 'AMPENV', { label: 'Loop Count', hide: natural })));
    for (const [page, n] of [[87, 2], [88, 3]]) out.push(...env(page, 0, `ENV${n}`, kb3, true), item(page, 14, L('env', `ENV${n}`, { label: 'Loop' })), item(page, 15, L('env', `ENV${n}`, { label: 'Loop Count' })));
    out.push(...['Att', 'Dec', 'Rel', 'Imp'].flatMap((t) => PAGES[89].flatMap(([name], n) => (name.startsWith(t) ? [item(89, n, L('env', { Att: 'ENVCTL Attack', Dec: 'ENVCTL Decay', Rel: 'ENVCTL Release', Imp: 'ENVCTL Impact' }[t], { label: name.slice(4) }))] : []))));
    // LFO, ASR, FUN, VTRIG
    const FUNCTION = { help: 'None still adds a and b. ramp(f=(a+b)/4) runs as fast as ramp(f=(a+b)/2).' };
    const glob = (d) => !!(d[HEAD + 3] & 4), own = (d) => kb3(d) || glob(d), shared = (d) => kb3(d) || !glob(d);
    out.push(chooser('mod'), ...items(90, lfoItems(0), L('mod', 'LFO1')), ...items(90, lfoItems(5), L('mod', 'LFO2', { hide: own })), ...items(90, lfoItems(10), L('mod', 'GLFO2', { hide: shared })));
    const asr = (i, t) => [[t, 'Trigger'], [i, 'Delay'], [i + 1, 'Attack'], [i + 2, 'Release'], [i + 3, 'Mode']];
    out.push(...items(91, asr(1, 0), L('mod', 'ASR1')), ...items(91, asr(5, 9), L('mod', 'ASR2', { hide: own })), ...items(91, asr(10, 14), L('mod', 'GASR2', { hide: shared })));
    for (const [i, name, hide] of [[0, 'FUN1', kb3], [3, 'FUN2', own], [6, 'GFUN2', shared], [9, 'FUN3', kb3], [12, 'FUN4', own], [15, 'GFUN4', shared]]) out.push(...items(93, funItems(i).map((x, k) => (k === 2 ? [...x, FUNCTION] : x)), { section: 'mod', group: name, hide }));
    out.push(...all(92, L('mod', 'VTRIG')));
    // EFFECTS and what moves them
    const FX = fxParams({ at: block(HEAD + P.FX), section: 'fx', key: 'fx.' });
    out.push(...FX.list);
    for (let n = 0; n < 8; n++) {
      const a = HEAD + P.MODS + n * 8, off = (d) => !FX.slot(d, n), used = (d) => !off(d) && d[a + 2], o = { section: 'fxmod', group: `FX value ${n + 1}` }, table = (d) => FX.slot(d, n)[1];
      const src = PAGES[74][2][1];
      out.push(
        { key: `mod${n}.on`, ...o, label: 'Modulated', control: 'list', relayout: true, options: OFF_ON, get: (d) => (d[a + 2] ? 1 : 0), set: (d, v) => { if (v) { const p = FX.slot(d, n); d[a + 1] = n + 1; d[a + 2] = 1; if (p) d[a + 4] = d[HEAD + P.FX + 16 + n]; } else d.fill(0, a + 1, a + 8); }, dynamic: (d) => (off(d) ? { hidden: true } : { label: `${n < 4 || both(s16(d, HEAD + P.FX + 4)) ? 'FXA' : 'FXB'} ${FX.slot(d, n)[0]}: modulated` }) },
        { key: `mod${n}.adjust`, ...o, label: 'Adjust', min: 0, max: 255, get: (d) => (off(d) ? 0 : index(table(d), d[a + 4])), set: (d, v) => { if (!off(d)) d[a + 4] = rawOf(table(d), v); }, dynamic: (d) => (used(d) ? fxUi(table(d), d[a + 4]) : { hidden: true }) },
        { ...param([src[0], 5, ...src.slice(2)], { key: `mod${n}.src`, ...o, label: 'Source', base: () => a, hide: (d) => !used(d) }) },
        { key: `mod${n}.depth`, ...o, label: 'Depth', min: -128, max: 127, help: 'In the steps of the value itself: how far it moves at the source\'s full value.', offset: a + 6, get: (d) => s8(d[a + 6]), set: (d, v) => { d[a + 6] = v & 255; }, dynamic: (d) => (used(d) ? { format: (v) => { const t = table(d), i = Math.max(0, Math.min(FX_TEXTS[t][1].length - 1, index(t, d[a + 4]) + v)); return `${v > 0 ? '+' : ''}${v} (to ${FX_TEXTS[t][1][i]})`; } } : { hidden: true }) },
      );
    }
    for (const f of [1, 2]) out.push(...items(74, lfoItems(f * 5 - 5), { section: 'fxmod', group: `FLFO${f}` }));
    for (const f of [1, 2]) { const i = f * 5 - 5; out.push(...items(75, [[i, 'Trigger'], [i + 1, 'Mode'], [i + 2, 'Delay'], [i + 3, 'Attack'], [i + 4, 'Release']], { section: 'fxmod', group: `FASR${f}` })); }
    for (const f of [1, 2, 3, 4]) out.push(...items(76, funItems(f * 3 - 3), { section: 'fxmod', group: `FFUN${f}` }));
    // the unit keeps FX mods, FLFOs, FASRs and FFUNs only while this segment says something: these are the factory programs' values
    for (const p of out) if (p.section === 'fxmod') { const set = p.set; p.set = (d, v) => { set(d, v); if (!d.subarray(HEAD + 0x49, HEAD + 0x50).some(Boolean)) { d[HEAD + 0x4b] = 3; d[HEAD + 0x4c] = 1; } }; }
    // KB3
    const K = (group, more) => ({ section: 'kb3', group, hide: plain, ...more }), steps = (d) => !!(d[HEAD + 0xc4] & 8), rate = byte(HEAD + 0xfc, { key: 'rotary', section: 'kb3', group: 'Rotary and chorus', label: 'Rotary Speed', choices: [[0, 'Slow'], [1, 'Fast']], hide: plain });
    out.push(...items(95, [[7, 'WheelVolMap'], [9, 'OrganMap']], K('Tone wheels')), { ...keymap('kb.km', 0xa4, 'Upper Tone Wheels', plain), section: 'kb3', group: 'Tone wheels', dynamic: (d) => (plain(d) ? { hidden: true } : {}) }, ...items(95, [[2, 'Upper Volume', { help: 'The volume of the wheels that play the keymap: the upper half, or the lower half with Upper/Lower Swap on.' }], [3, 'Tone Wheels'], [4, 'Lowest Pitch', { help: 'The key of the first wheel. Every wheel is a semitone; if the last one lies above C#9 the program stays silent.' }], [5, 'Upper/Lower Swap', { help: 'Off: the upper half of the wheels plays the keymap, the lower half sine waves. On: the other way round.' }], [6, 'Upper Transpose'], [8, 'Lower Transpose']], K('Tone wheels')));
    out.push(rate, ...items(98, [[4, 'Chor/Vib Switch'], [5, 'Chor/Vib']], K('Rotary and chorus')));
    out.push(...items(96, [[0, 'DrawbarMode', { help: 'Preset: the program starts with the drawbars set here. Live: it starts where the drawbars were last moved.' }], [1, 'DrawbarSteps', { relayout: true, options: [[0, 'Smooth'], [1, 'Normal']], control: 'list', help: 'Smooth: 128 steps. Normal: the nine clicks of a drawbar.' }]], K('Drawbars')), ...range(0, 9).flatMap((i) => [
      item(96, 2 + i, K('Drawbars', { label: `Drawbar ${i + 1}`, hide: (d) => plain(d) || steps(d) })), { ...item(96, 11 + i, K('Drawbars', { label: `Drawbar ${i + 1}` })), dynamic: (d) => { if (plain(d) || !steps(d)) return { hidden: true }; const now = d[HEAD + 0x101 + i], o = shown(PAGES[96][11 + i][1]).options; return o.some(([v]) => v === now) ? {} : { options: [...o, [now, String(Math.floor(now * 9 / 128))]] }; } }]));
    out.push(...range(0, 9).map((i) => item(96, 20 + i, K('Drawbar tuning', { label: `Drawbar ${i + 1}` }))));
    const eq = (n) => { const o = PAGES[97][n][1][1]; return o === 0xf8 || o <= 0xd6 ? 'LoShelf' : o <= 0xd9 ? 'ParaMid 1' : o <= 0xdc ? 'ParaMid 2' : 'HiShelf'; };
    out.push(...PAGES[97].map(([t], n) => item(97, n, K('KB3 EQ', { label: `${eq(n)} ${{ G: 'Gain', F: 'Freq', W: 'Width' }[t]}`, ...(t === 'W' ? { help: 'At 0ST and below this band does nothing.' } : {}) }))));
    out.push(byte(HEAD + 0xd3, { key: 'tilt', signed: true, min: -120, max: 120, format: (v) => `${(v / 5).toFixed(1)}dB/oct`, label: 'Tilt', help: 'Makes the wheels louder or softer by this much for every octave above the Tilt Freq.', ...K('KB3 EQ') }), param(['p', 0xd4, ...PAGES[97][1][1].slice(2)], { key: 'tiltfreq', label: 'Tilt Freq', ...K('KB3 EQ') }));
    out.push(...items(98, [[0, 'PreampResp'], [1, 'Leakage', { help: 'With TypeA, values above 8.0dB play wrong.' }], [2, 'Leak Mode'], [6, 'Volume Adjust'], [7, 'Bend Range'], [8, 'Sustain Pedal'], [9, 'Sostenuto Pedal']], K('KB3 Misc')), ...items(103, [[0, 'Amp'], [1, 'Amp Src2'], [2, 'Amp DptCtl'], [3, 'Amp MinDpt'], [4, 'Amp MaxDpt'], [5, 'Amp Src1'], [6, 'Amp Depth']], K('KB3 Misc')));
    out.push(...items(99, [[0, 'Perc Switch'], [1, 'Perc Volume'], [2, 'Perc Decay'], [3, 'Perc Pitch'], [4, 'Velocity Tracking'], [5, 'Low Harm'], [6, 'High Harm'], [7, 'Steal Bar']], K('Percussion')), ...['Perc Ld/Fast', 'Perc Ld/Slow', 'Perc Sft/Fast', 'Perc Sft/Slow'].flatMap((g, i) => items(101, ['Level', 'Decay', 'Vol Adj'].map((t, j) => [i * 3 + j, t]), K(g))));
    out.push(...items(100, [[0, 'Keyclick'], [1, 'KeyclickVol'], [2, 'Decay'], [3, 'Pitch', { help: 'One step moves the click by half a semitone.' }], [4, 'Velocity Tracking'], [5, 'Random'], [6, 'Retrigger Threshold', { help: 'While keys are held, a new key clicks again only once the last click has faded below this level.' }], [7, 'NoteAttack', { help: 'Hard: notes start without a ramp. PercHard: only the percussion does.' }], [8, 'NoteRelease', { help: 'Hard: notes stop without a ramp.' }]], K('Key click')));
    out.splice(out.findIndex((p) => p.key === '100.2'), 0, byte(HEAD + 0xdf, { key: 'clicktrim', signed: true, min: -96, max: 96, format: (v) => `${v}dB`, label: 'Click Volume Adjust', help: 'Added to KeyclickVol.', ...K('Key click') }));
    // the pitch of the two halves: the layer's own (the wheels that play the keymap) and that of its function 65 (the sine waves)
    const WHEEL_VEL = { help: 'The wheels always run at one velocity, so this is a fixed shift.' }, half2 = [[1, 'Fine'], [2, 'KeyTrk'], [3, 'VelTrk', WHEEL_VEL], 4, 5, 6, 7, 8, 9, 10], keymapHalf = K('Pitch, keymap wheels'), sineHalf = K('Pitch, sine wheels', { base: (d) => (d ? layer(d) : 0) + 0xb8 });
    out.push(item(102, 0, K('KB3 Pitch', { help: 'Moves all wheels.' })), ...items(85, half2, keymapHalf).map((p, i) => ({ ...p, key: `kb.up${i}` })), ...items(163, half2, sineHalf).map((p, i) => ({ ...p, key: `kb.low${i}`, offset: undefined })));
    const kbOut = (p, more) => ({ ...p, ...more, section: 'kb3', group: 'KB3 Output' }), at = (key) => out.find((p) => p.key === key);
    out.push(item(104, 3, K('KB3 Output')), pan('kb.pan', 0xe7, 'Pan', plain, kbOut({}, { dynamic: (d) => (plain(d) ? { hidden: true } : {}) })), kbOut(at('panmode'), { key: 'kb.mode', dynamic: (d) => (plain(d) ? { hidden: true } : {}) }),
      kbOut(at('pantable'), { key: 'kb.pantable', dynamic: (d) => (plain(d) ? { hidden: true } : { options: withOwn(T.PANTABLE, PANS, d[layer(d) + 0x12]) }) }), item(104, 0, K('KB3 Output', PAIR)));
    for (const p of out) { delete p.hide; if (p.offset === undefined) delete p.offset; if (LINKS[p.key]) Object.assign(p, LINKS[p.key]({ ...p })); }
    return out;
  }
  /**
   * Globals on takes the layer's LFO2, ASR2, FUN2 and FUN4 as the common ones, off gives those to every layer. The unit keeps only the
   * ones in use, so the others are emptied here too.
   */
  function globals(d, v) {
    const was = d[HEAD + 3] >> 2 & 1, l = layer(d);
    if (v === was) return;
    d[HEAD + 3] = (d[HEAD + 3] & ~4) | (v ? 4 : 0);
    for (const [g, o, n] of [[0x10, 0x20, 7], [0x18, 0x2c, 3], [0x1c, 0x38, 7], [0x24, 0x44, 3]]) {
      if (v) d.copyWithin(HEAD + g + 1, l + o + 1, l + o + n + 1);
      for (let k = 0; k < layersOf(d); k++) { const a = layerAt(k) + o + 1; if (v) d.fill(0, a, a + n); else d.copyWithin(a, HEAD + g + 1, HEAD + g + n + 1); }
      if (!v) d.fill(0, HEAD + g + 1, HEAD + g + n + 1);
    }
  }

  // ------------------------------------------------------------------ setups
  const CTRLS = [[-1, 'None'], ...CONTROL_NUMBERS.slice(1).map((t, i) => [i, t])], CURVES = [[1, 'Linear'], [2, 'Sin+'], [3, 'Cos+']], STATES = [[255, 'None'], [0, 'Off'], [1, 'On']];
  const NOT_HERE = 'This unit\'s panel has no such control; setups from a PC2 may use it.';
  function setupParams() {
    const out = [], C = HEAD + S.COMMON;
    out.push(byte(C + 0xe, { key: 'split', section: 'common', group: 'AutoSplit', label: 'AutoSplit', choices: OFF_ON }), byte(C + 0xf, { key: 'splitkey', section: 'common', group: 'AutoSplit', label: 'AutoSplit Key', choices: NOTES }));
    out.push(byte(C + 0xc, { key: 'sections', section: 'common', group: 'Ribbon', label: 'Ribbon Sect', choices: [[0, 'Large'], [1, '3 Sect.']], relayout: true, help: 'One long ribbon, or three short ones with settings of their own.' }));
    for (let r = 0; r < 3; r++) { const o = { section: 'common', group: `Ribbon ${r + 1}`, hide: r ? (d) => !d[C + 0xc] : undefined }, a = C + r * 4; out.push(byte(a, { key: `r${r}.mode`, ...o, label: 'RibbonMode', choices: [[0, 'Absolute'], [1, 'Relative']] }), byte(a + 1, { key: `r${r}.spring`, ...o, label: 'Spring Switch', choices: OFF_ON }), byte(a + 2, { key: `r${r}.pos`, ...o, label: 'Spring Pos', min: 0, max: 127 })); }
    out.push(...fxParams({ at: block(HEAD + S.FX), section: 'fx', key: 'fx.' }).list);
    for (let z = 0; z < S.ZONES; z++) {
      const a = zoneAt(z), section = `z${z + 1}`, k = (t) => `${section}.${t}`, put = (group, key, at, label, o) => out.push(byte(a + at, { key: k(key), section, group, label, ...o }));
      put('Program', 'status', 0, 'Status', { choices: [[1, 'On'], [2, 'Muted'], [5, 'Solo'], [6, 'Muted, solo']], help: 'While a zone is on Solo, only that one plays.' });
      out.push({ key: k('program'), section, group: 'Program', label: 'Program', control: 'list', options: PROGRAM_LIST, get: (d) => d[a + 9] * 128 + d[a + 10] + 1, set: (d, v) => { d[a + 9] = v - 1 >> 7; d[a + 10] = v - 1 & 127; }, dynamic: (d, ctx) => ({ options: programs(ctx, d[a + 9] * 128 + d[a + 10] + 1) }) });
      put('Program', 'channel', 1, 'MIDI Channel', { choices: [[0, 'Off'], ...CHANNELS] });
      put('Program', 'dest', 2, 'Dest', { mask: 7, choices: [[5, 'Local'], [2, 'MIDI'], [7, 'Local+MIDI']] });
      put('Program', 'route', 0x11a, 'Routing', { choices: [[0, 'None'], [1, 'FXA'], [2, 'FXB'], [3, 'Both']] });
      for (const [key, at, label] of [['awet', 0x118, 'FXA Wet'], ['bwet', 0x119, 'FXB Wet']]) out.push({ key: k(key), section, group: 'Program', label, min: 0, max: 100, offset: a + at, format: (v) => `${v}%`, get: (d) => toPercent(d[a + at]), set: (d, v) => { d[a + at] = fromPercent(v); } });
      put('Sent program change', 'entry', 0xb, 'Entry Transmit', { choices: OFF_ON, help: 'Sends the zone\'s program change when the setup is selected.' });
      put('Sent program change', 'bankmode', 0xc, 'BankMode', { choices: count(['None', 'Ctl 0', 'Ctl 32', 'Ctl 0/32', 'K2000', 'K1000']) });
      put('Sent program change', 'pnum', 0xd, 'PNumDisp', { choices: count(['0 - 127', '1 - 128', '11 - 88', 'A1 - P8'], 1) });
      put('Sent program change', 'pname', 0xe, 'PNameDisp', { choices: count(['Off', 'Internal', 'Gen. MIDI']) });
      put('Keys', 'low', 0xf, 'Low', { choices: NOTES }); put('Keys', 'high', 0x10, 'High', { choices: NOTES });
      put('Keys', 'map', 0x11, 'NoteMap', { choices: count(['Off', 'Linear', '1 of 2', '2 of 2', '1 of 3', '2 of 3', '3 of 3', '1 of 4', '2 of 4', '3 of 4', '4 of 4', 'Invrs', 'Const']) });
      put('Keys', 'transpose', 0x12, 'Transposition', { word: true, min: -127, max: 127, input: 'number', help: 'In semitones.' });
      put('Velocity', 'vscale', 0x18, 'Vel Scale', { word: true, min: -300, max: 300, format: (v) => `${v}%` }); put('Velocity', 'voffset', 0x1a, 'Vel Offset', { word: true, min: -127, max: 127 });
      put('Velocity', 'vcurve', 0x1e, 'Vel Curve', { choices: CURVES }); put('Velocity', 'vmin', 0x1c, 'Vel Min', { min: 1, max: 127, input: 'number' }); put('Velocity', 'vmax', 0x1d, 'Vel Max', { min: 1, max: 127, input: 'number' });
      put('Pitch bend', 'bst', 3, 'Bend Range ST', { min: 0, max: 127, input: 'number' }); put('Pitch bend', 'bct', 4, 'Bend Range ct', { min: 0, max: 127, input: 'number' });
      put('Pitch bend', 'aux', 2, 'AuxBend Xmit', { mask: 16, choices: OFF_ON, help: 'Sends the auxiliary bends\' ranges with the setup.' });
      put('Pitch bend', 'aux1u', 5, 'AuxBend1 Up', { min: 0, max: 60, input: 'number' }); put('Pitch bend', 'aux1d', 6, 'AuxBend1 Down', { min: 0, max: 60, input: 'number' }); put('Pitch bend', 'aux2', 7, 'AuxBend2 Range', { min: 0, max: 60, input: 'number' });
      // arpeggiator
      const arp = (key, at, label, o) => put('Arpeggiator', `arp.${key}`, at, label, o), tempo = a + 0x128;
      arp('on', 0x11e, 'Arp Active', { choices: OFF_ON }); arp('zone', 0x14, 'Zone Enable', { choices: OFF_ON, help: 'The arpeggiator plays this zone.' });
      arp('low', 0x11c, 'Low', { choices: NOTES }); arp('high', 0x11d, 'High', { choices: NOTES });
      arp('latch', 0x11f, 'Latch Mode', { choices: count(['Keys', 'Overplay', 'Arpeg', 'Add', 'Auto', 'Pedals']) }); arp('order', 0x120, 'Play Order', { choices: count(['Played', 'Up', 'Down', 'Up/Down', 'Up/Dn Rp', 'Random', 'Shuffle', 'Walk']) });
      arp('gliss', 0x121, 'Glissando', { choices: OFF_ON }); arp('beats', 0x125, 'Beats', { choices: count(['4th notes', '8th notes', '8th trips', '16th notes', '16th trips', '32nd notes', '32nd trips']) });
      out.push({ key: k('arp.tempo'), section, group: 'Arpeggiator', label: 'Initial Tempo', min: 20, max: 300, input: 'number', get: (d) => s16(d, tempo), set: (d, v) => put16(d, tempo, v) });
      arp('dur', 0x127, 'Duration', { min: 1, max: 100, format: (v) => `${v}%` }); arp('vel', 0x12a, 'Vel Mode', { choices: count(['Fixed', 'Played', 'Last', 'Pressure', 'Ctrl 117']), relayout: true });
      arp('fixed', 0x12b, 'Fixed Vel', { min: 1, max: 127, hide: (d) => d[a + 0x12a] !== 0 }); arp('shift', 0x12d, 'Note Shift', { signed: true, min: -12, max: 12, help: 'In semitones.' });
      arp('limit', 0x12e, 'Shift Limit', { min: 0, max: 88, help: 'In semitones.' }); arp('opt', 0x12f, 'Limit Opt', { choices: count(['Stop', 'Reset', 'Unipolar', 'Bipolar', 'Flt Reset', 'Flt Unip', 'Flt Bipl']) });
      // controllers
      put('Volume', 'volume', 0x17, 'Entry Volume', { choices: NONE_127 });
      u.controllers.forEach(([name, here = true], i) => {
        const at = 0x20 + i * 12, o = here ? {} : { help: NOT_HERE }, key = `c${i}`, hide = i > 11 ? (d) => !d[C + 0xc] : undefined;
        put(name, `${key}.num`, at, 'Ctrl Num', { word: true, choices: CTRLS, hide, ...o }); put(name, `${key}.scale`, at + 2, 'Ctrl Scale', { word: true, min: -300, max: 300, format: (v) => `${v}%`, hide }); put(name, `${key}.offset`, at + 4, 'Ctrl Offset', { word: true, min: -127, max: 127, hide });
        put(name, `${key}.curve`, at + 10, 'Ctrl Curve', { choices: CURVES, hide }); put(name, `${key}.entry`, at + 8, 'Entry Value', { choices: NONE_127, hide }); put(name, `${key}.exit`, at + 9, 'Exit Value', { choices: NONE_127, hide });
      });
      u.switches.forEach(([name, here = true], i) => {
        const at = 0xc8 + i * 10, key = `s${i}`;
        put(name, `${key}.type`, at + 8, 'SwType', { choices: [[0, 'Momentary'], [1, 'Toggle']], ...(here ? {} : { help: NOT_HERE }) });
        put(name, `${key}.on`, at, 'On Ctrl', { word: true, choices: CTRLS, relayout: true, help: 'Sets Off Ctrl too, as the unit does.', after: (d, v) => put16(d, a + at + 2, v) }); put(name, `${key}.onv`, at + 4, 'On Value', { choices: NONE_127 });
        put(name, `${key}.off`, at + 2, 'Off Ctrl', { word: true, choices: CTRLS }); put(name, `${key}.offv`, at + 5, 'Off Value', { choices: NONE_127 });
        put(name, `${key}.entry`, at + 6, 'Entry State', { choices: STATES }); put(name, `${key}.exit`, at + 7, 'Exit State', { choices: STATES });
      });
    }
    return out;
  }

  // ------------------------------------------------------------------ Global settings and the 16 MIDI channels
  const channelAt = (c) => HEAD + 0x9c + 20 * c;
  function masterParams() {
    const out = [], M = (section, group, key, at, label, o) => out.push(byte(HEAD + at, { key, section, group, label, ...o }));
    const G = (...x) => M('global', ...x), X = (...x) => M('midi', ...x);
    const LIST = { [T.VELOCITY]: VELOCITY_MAPS, [T.PRESSURE]: PRESSURE_MAPS }, HIDDEN = 'Not on the unit\'s panel.';
    const map = (section, group, key, at, label, type, help) => { const list = Object.entries(LIST[type]).map(([i, n]) => [Number(i), `${i} ${n}`]), get = (d) => d[HEAD + at]; out.push({ key, section, group, label, help, control: 'list', offset: HEAD + at, options: list, get, set: (d, v) => { d[HEAD + at] = v; }, dynamic: (d) => ({ options: withOwn(type, list, get(d)) }) }); };
    /** What the unit keeps outside every object, reached by its panel messages (F0 07 dev 31). */
    const panel = (section, group, no, label, choices, help) => { const at = PANEL.AT + PANEL[no], get = (d) => d[at]; out.push({ key: `panel${no}`, section, group, label, help, panel: no, control: 'list', offset: at, options: choices.map((t, i) => [i + 1, t]), get, set: (d, v) => { d[at] = v; }, dynamic: (d) => (get(d) ? {} : { options: [[0, 'Not read'], ...choices.map((t, i) => [i + 1, t])] }) }); };
    G('Sound', 'tuning', 0xd, 'Tuning', { signed: true, min: -100, max: 100, format: (v) => `${v} cents` });
    map('global', 'Sound', 'touch', 0x21, 'Touch', T.VELOCITY, 'The velocity map of the keyboard. The panel offers the first seven.'); map('global', 'Sound', 'ptouch', 0x23, 'Pressure Touch', T.PRESSURE, 'The pressure map of the keyboard. Not on the unit\'s panel.');
    const REMAPS = count(['Normal', u.remap, 'GMReMap'], 1), remap = (d) => d[HEAD + 0x69];
    out.push({ key: 'drums', section: 'global', group: 'Sound', label: 'Drum Remap', control: 'list', offset: HEAD + 0x69, options: REMAPS, help: 'Which drum sound plays on which key, in drum programs.', get: remap, set: (d, v) => { d[HEAD + 0x69] = v; }, dynamic: (d) => ({ options: withOwn(T.REMAP, REMAPS, remap(d)) }) });
    G('Sound', 'output', 0x68, 'Output Mode', { choices: [[0, 'Mono'], [1, 'Stereo']] });
    if (!u.pc1x) {
      G('Digital output', 'dmode', 0x64, 'DigOut Mode', { choices: [[0, 'Pro'], [1, 'Cons.']] }); G('Digital output', 'dstat', 0x65, 'DigOut ChanStat', { choices: OFF_ON }); G('Digital output', 'dwidth', 0x66, 'DigOut Width', { choices: count(['16 Bit', '18 Bit', '20 Bit', '24 Bit']) });
      G('Digital output', 'dlevel', 0x67, 'DigOut Level', { choices: [[0xaf, 'Slider'], [0xb0, 'Off'], ...range(-79, 104).map((n) => [n & 255, `${n > 0 ? '+' : ''}${n} dB`])] }); G('Digital output', 'dshape', 0x63, 'DigOut Shaping', { choices: OFF_ON });
    }
    if (u.pc1x) G('Panel', 'ccpedal', 0x30, 'CCPedal', { choices: [[0, 'Int. Setup'], [1, 'Foot (MIDI4)']] });
    if (!u.pc1x) { G('Panel', 'wrap', 0x5b, 'Wrap/Skip', { choices: OFF_ON }); G('Panel', 'chg', 0x5d, 'Chg Setups', { choices: [[1, 'Immed'], [2, 'Keys Up']], help: 'When a newly selected setup takes over.' }); }
    if (!u.pc1x) { panel('global', 'Panel', 1, 'Local Control', ['Off', 'On'], 'Off: the keyboard plays only over MIDI.'); panel('global', 'Panel', 5, 'Clock', ['Internal', 'External'], 'What the tempo follows.'); panel('global', 'Panel', 12, 'Xmit Buttons', ['Off', 'On'], 'Sends the panel\'s buttons over MIDI.'); }
    G('Panel', 'save', 0x6b, 'Exit Save', { choices: [[0, 'Never'], [1, 'Ask']] });
    X('Receive', 'device', 0xb, 'Device ID', { min: 0, max: 127, input: 'number', help: 'After a change, set the same ID on the Connect page.' });
    X('Receive', 'midiin', 0x5a, 'MIDI In', { choices: count(['Normal', 'Remap', 'Merge', 'Auto']) }); X('Receive', 'remap', 0x4e, 'MIDI Remap Chan', { choices: [[0, 'All'], ...CHANNELS] });
    X('Receive', 'banksel', 0x62, 'Bank Sel Ctl', { choices: count(['0', '32', '0/32', '0or32'], 1), help: '0/32 or 32: programs can be selected from here in every bank.' });
    X('Receive', 'setupchan', 0x5e, 'Setup Chg Chan', { choices: [[0, 'None'], ...CHANNELS], help: 'On this channel a program change selects a setup. Needed to select setups from here.' });
    X('Receive', 'transpose', 0xc, 'Recv Trans', { signed: true, min: -64, max: 63, format: (v) => `${v}ST` });
    map('midi', 'Receive', 'vmap', 5, 'Velocity Map', T.VELOCITY, 'Not on the unit\'s panel. General MIDI sets it to GM Receive.'); map('midi', 'Receive', 'pmap', 7, 'Pressure Map', T.PRESSURE, HIDDEN); X('Receive', 'ano', 1, 'AllNotesOff', { mask: 16, choices: [[0, 'Respond'], [1, 'Ignore']] });
    if (!u.pc1x) X('Receive', 'kb3', 0x2e, 'KB3 MIDI Chan', { choices: CHANNELS, help: 'The one channel that can play KB3 programs.', after: (d, v) => { for (let c = 0; c < 16; c++) d[channelAt(c) + 2] = c + 1 === v ? 0x20 : 4; } });
    map('midi', 'Transmit', 'xvmap', 0x2b, 'Velocity Map', T.VELOCITY, HIDDEN); map('midi', 'Transmit', 'xpmap', 0x2d, 'Pressure Map', T.PRESSURE, HIDDEN);
    X('Transmit', 'xprog', 0x53, 'Xmit ProgChg', { choices: OFF_ON }); X('Transmit', 'xclock', 0x5c, 'Transmit Clock', { choices: count(['Off', 'On', 'Seq']) });
    X('General MIDI', 'gm', 0x4f, 'General MIDI', { choices: OFF_ON, relayout: true, after: (d, v) => { d[HEAD + 5] = v ? 10 : 1; } });
    if (!u.pc1x) X('General MIDI', 'gmbank', 0x52, 'GM Bank', { choices: count(['User', 'Exp1', 'Exp2', 'Auto'], 1) });
    X('General MIDI', 'gmfx', 0x51, 'GM FX Scale', { min: 0, max: 100, format: (v) => `${v}%` });
    M('fx', 'FX Mode', 'fxchg', 0x5f, 'FX Chg Mode', { choices: [[0, 'Panel'], [1, 'Auto']], help: 'Auto: the effects follow the program or setup. Panel: they stay as set.' });
    M('fx', 'FX Mode', 'fxchan', 0x1d, 'FX Channel', { choices: [[0, 'Current'], ...CHANNELS], help: 'Whose program sets the effects in Auto.' }); M('fx', 'FX Mode', 'stored', 0x6a, 'Stored FX', { choices: [[0, 'Factory'], [1, 'User']], help: 'User: the programs\' effects changed and kept on the unit are used (the Stored FX page).' });
    out.push(...fxParams({ at: block(HEAD + 0x6c), section: 'fx', key: 'fx.' }).list);
    M('channels', 'Channels', 'current', 0x4d, 'Current channel', { choices: range(0, 16).map((n) => [n, String(n + 1)]) });
    for (let c = 0; c < 16; c++) {
      const a = channelAt(c), section = `c${c + 1}`, group = `Channel ${c + 1}`, k = (t) => `${section}.${t}`, o = { section, group };
      out.push(byte(a + 3, { key: k('on'), ...o, label: 'Enable', choices: [[0, 'On'], [1, 'Off']] }));
      out.push({ key: k('program'), ...o, label: 'Program', control: 'list', options: PROGRAM_LIST, get: (d) => s16(d, a + 4), set: (d, v) => put16(d, a + 4, v), dynamic: (d, ctx) => ({ options: programs(ctx, s16(d, a + 4)) }) });
      out.push(byte(a + 6, { key: k('vol'), ...o, label: 'Volume', min: 0, max: 127 }), byte(a + 7, { key: k('pan'), ...o, label: 'Pan', min: 0, max: 127 }), byte(a + 0x12, { key: k('route'), ...o, label: 'Routing', choices: [[0, 'None'], [1, 'FXA'], [2, 'FXB'], [3, 'Both']] }));
      for (const [key, at, label] of [['awet', 0x10, 'FXA Wet'], ['bwet', 0x11, 'FXB Wet']]) out.push({ key: k(key), ...o, label, min: 0, max: 100, offset: a + at, format: (v) => `${v}%`, get: (d) => toPercent(d[a + at]), set: (d, v) => { d[a + at] = fromPercent(v); } });
    }
    return out;
  }

  // ------------------------------------------------------------------ the effects kept for a bank's programs, and its category buttons
  const bankOf = (d) => (d[19] || 1) - 1;
  const entry = (d) => HEAD + view.entry * F.ENTRY;
  function storedFxParams() {
    const none = (d) => s16(d, entry(d)) < 0, at = (d) => { const e = entry(d); return { a: e, awet: e + 2, aoff: e + 3, b: e + 4, bwet: e + 6, boff: e + 7, ab: e + 8, p: e + 10 }; };
    const label = (d, i, ctx) => `${number3(bankOf(d) * 128 + i + 1)} ${nameFor('program', bankOf(d) * 128 + i + 1, ctx) ?? ''}${s16(d, HEAD + i * F.ENTRY) < 0 ? '' : ' *'}`;
    return [
      { key: 'entry', section: 'main', group: 'Program', label: 'Program', view: true, relayout: true, control: 'list', options: range(0, 128).map((i) => [i, String(i)]), help: 'Those marked * have effects of their own here.', get: () => view.entry, set: (_d, v) => { view.entry = v; }, dynamic: (d, ctx) => ({ options: range(0, 128).map((i) => [i, label(d, i, ctx)]) }) },
      { key: 'use', section: 'main', group: 'Program', label: 'Effects', control: 'list', relayout: true, options: [[0, 'As in the program'], [1, 'Kept here']], get: (d) => (none(d) ? 0 : 1),
        set: (d, v) => { const e = entry(d); if (!v) d.fill(255, e, e + F.ENTRY); else if (none(d)) { d.fill(0, e, e + F.ENTRY); put16(d, e, 1); put16(d, e + 4, 1); FXA[1][2].forEach((p, i) => { d[e + 10 + i] = p ? p[2] : 0; }); FXB[1][2].forEach((p, i) => { d[e + 14 + i] = p ? p[2] : 0; }); } } },
      ...fxParams({ at, section: 'main', none, stored: true }).list,
    ];
  }
  /** A velocity or pressure map: the value that plays as each level. */
  const mapParams = (what) => ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff'].map((label, i) => ({ key: `m${i}`, section: 'main', group: 'Curve', label, min: 0, max: 127, offset: HEAD + i, help: `The ${what} that counts as ${label}.`, get: (d) => d[HEAD + i], set: (d, v) => { d[HEAD + i] = v; } }));
  function categoryParams() {
    return range(0, 16).map((c) => ({ key: `b${c}`, section: 'main', group: 'Buttons', label: `Button ${c + 1}`, control: 'list', offset: HEAD + c, options: range(0, 8).map((v) => [v, 'ABCDEFGH'[v]]), get: (d) => d[HEAD + c], set: (d, v) => { d[HEAD + c] = v; },
      dynamic: (d, ctx) => ({ options: range(0, 8).map((v) => { const id = bankOf(d) * 128 + c * 8 + v + 1; return [v, `${number3(id)} ${nameFor('program', id, ctx) ?? ''}`.trim()]; }) }) }));
  }

  /** Setting what is already there changes nothing: neither what goes along with it, nor a stored number the unit shows alike. */
  const calm = (make) => () => make().map((p) => { const set = p.set; return p.view ? p : { ...p, set: (d, v) => { if (p.get(d) !== v) set(d, v); } }; });
  return { programParams: calm(programParams), setupParams: calm(setupParams), masterParams: calm(masterParams), storedFxParams: calm(storedFxParams), categoryParams: calm(categoryParams), mapParams, nameFor, programs, part, layer, SOURCES };
}
export { T };
