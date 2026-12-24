// The K2500's (and K2600's, K2661's) edit pages as editor parameters. Every page, value and text comes from the generated modules
// (kurzweil-k2500-data.js, -fx.js, -names.js); this file only says which items a page shows when, as the OS's page routines do.

import { HEAD, P, S, T, KDFX_SIZE, SETUP_KDFX, spec, layerAt, layersOf, tripleAt, isKb3, zoneAt, zonesOf, lengthOf, entryAt, levelStart, levelEnd, extId, s16, put16, K } from './kurzweil-k2500-model.js';

const range = (a, n) => Array.from({ length: n }, (_, i) => a + i);
const KDFX_IN_PROGRAM = HEAD + P.KDFX;
const NOTE = /^C -1$/;
const uniq = (list) => [...new Set(list)];
/** The page parts of the editor share one place to say which layer, keymap range ... they show. */
export const view = { layer: 0, level: 0, range: 0, was: 0 };

export function k2500Params(D, u = {}) {
  const { PAGES, TITLES, GROUPS, LISTS, DSP, DSP_TITLES, ALGORITHMS, EFFECT_TYPE, FX, BLOCKS, TEXTS, NAMES, STUDIOS, PRESETS, ALG_ITEMS, OUT_CLASS, OTHER, PADS } = D;
  const layer = (d) => layerAt(Math.min(view.layer, layersOf(d) - 1));
  const BASE = { p: () => HEAD, l: layer, k: () => KDFX_IN_PROGRAM, s: () => HEAD, m: () => HEAD, o: () => HEAD, x: () => HEAD };

  // ------------------------------------------------------------------ choices
  const KEY = { [T.PROGRAM]: 'program', [T.KEYMAP]: 'keymap', [T.SETUP]: 'setup', [T.STUDIO]: 'studio', [T.PRESET]: 'preset', [T.EFFECT]: 'effect', [T.INTONATION]: 'intonation', [T.VELOCITY]: 'velocity', [T.PRESSURE]: 'pressure', [T.QA]: 'qa' };
  const bankSlot = (id) => (id < 100 ? [0, id - 1] : [Math.floor(id / 100), id % 100]);
  /** The name of an object: one of the unit's own memory as it was read, else the factory's. */
  const nameFor = (type, id, ctx) => { const n = ctx?.names?.[KEY[type]]?.get?.(bankSlot(id).join(':')) ?? NAMES[type]?.[id]; return n === undefined || n === null ? null : String(n).trim(); };
  const idText = (type, id, ctx) => { if (id === 0) return '0 None'; const n = nameFor(type, id, ctx); return n ? `${id} ${n}` : String(id); };
  /** [[stored value, 'number name']] of the objects there are: the factory's, those read from the unit, and the one chosen. */
  function objects(type, values, ctx, now) {
    const read = new Set(), map = ctx?.names?.[KEY[type]];
    if (map?.keys) for (const k of map.keys()) { const [b, i] = k.split(':').map(Number); read.add(b ? b * 100 + i : i + 1); }
    return values.flatMap((v) => { const id = v < 0 ? v : extId(type, v); return v === now || id === 0 || NAMES[type]?.[id] !== undefined || read.has(id) ? [[v, v < 0 ? 'None' : idText(type, id, ctx)]] : []; })
      .concat(values.includes(now) ? [] : [[now, now < 0 ? 'None' : idText(type, extId(type, now), ctx)]]);
  }
  const SOURCE = new Set(['OFF', 'MPress']);
  const LONG = 40;
  /** How a control shows a generated value: {options} for choices, {min, max, format} for amounts; get and set give and take what it shows. */
  function shown(row) {
    const s = spec(row, LISTS), { texts, values } = s;
    if (s.ui) return s.ui;
    const first = texts ? String(texts[0]).trim() : '';
    if (texts && (texts.length <= LONG || SOURCE.has(first) || NOTE.test(first) || (first === 'Off' && texts.length === 110) || /a\+b/.test(String(texts[1])))) return (s.ui = { options: values.map((v) => [v, s.text(v)]), control: 'list' });
    if (s.plain) return (s.ui = { min: values[0], max: values.at(-1), format: s.text });
    return (s.ui = { min: 0, max: values.length - 1, format: (i) => s.text(values[Math.max(0, Math.min(values.length - 1, i))]), indexed: true });
  }
  /** What a control shows for a stored value outside the ones the unit's page takes: the unit still plays it and has a text for it. */
  function beyond(row, ui, now) {
    const s = spec(row, LISTS), text = (v) => String(OTHER[row[6]]?.[v] ?? s.text(v)).trim();
    if (ui.options) return ui.options.some(([v]) => v === now) ? {} : { options: [...ui.options, [now, text(now)]] };
    return ui.indexed || (now >= ui.min && now <= ui.max) ? {} : { min: Math.min(ui.min, now), max: Math.max(ui.max, now), format: (v) => (s.values.includes(v) ? s.text(v) : text(v)) };
  }
  const getAt = (row, d, a) => { const s = spec(row, LISTS), v = s.get(d, a); return shown(row).indexed ? s.index(v) : v; };
  const setAt = (row, d, a, v) => { const s = spec(row, LISTS); s.set(d, a, shown(row).indexed ? s.values[Math.max(0, Math.min(s.values.length - 1, v))] : v); };

  /** One item of a page. o: {key, section, group, label, base(d), hide(d), dynamic(d, ctx), after(d, v)}. */
  /** Numbers that choose something: lists, not knobs. */
  const NUMBERED = /(Channel|SysEx ID|SCSI ID|MIDI Program)$/;
  function item(page, n, o = {}) {
    const [g, i, label] = PAGES[page][n], row = GROUPS[g]?.[i];
    if (!row) throw new Error(`page ${page} item ${n}`);
    return param(row, { label, key: `${page}.${n}`, ...o });
  }
  function param(row, { key, section, group, label, base = BASE[row[0]], hide, dynamic, after, control, relayout, help, ...rest }) {
    const s = spec(row, LISTS), off = row[1], ui = s.obj ? { control: 'list', options: objects(s.obj, s.values, null, s.values[0]) } : NUMBERED.test(label) && !s.texts ? { control: 'list', options: s.values.map((v) => [v, s.text(v)]) } : shown(row);
    const p = {
      key, section, group, label, offset: base === BASE.l ? undefined : base(null) + off, ...ui, ...(control ? { control } : {}), ...(relayout ? { relayout } : {}), ...(help ? { help } : {}), ...rest,
      get: (d) => getAt(row, d, base(d) + off), set: (d, v) => { setAt(row, d, base(d) + off, v); after?.(d, v); },
    };
    delete p.indexed;
    if (p.offset === undefined) delete p.offset;
    if (hide || dynamic || s.obj || !ui.indexed) p.dynamic = (d, ctx) => {
      if (hide?.(d)) return { hidden: true };
      return { ...(s.obj ? {} : beyond(row, ui, s.get(d, base(d) + off))), ...(s.obj ? { options: objects(s.obj, s.values, ctx, s.get(d, base(d) + off)) } : {}), ...(dynamic?.(d, ctx) || {}) };
    };
    return p;
  }
  const items = (page, list, o = {}) => list.map((x) => { const [n, label, more] = Array.isArray(x) ? x : [x]; return item(page, n, { ...o, ...(label ? { label } : {}), ...more }); });
  const all = (page, o, from = 0, to = PAGES[page].length) => items(page, range(from, to - from), o);

  // ------------------------------------------------------------------ KDFX values: an algorithm's or block's parameter record
  const recordOf = (algorithm, number) => FX[algorithm]?.p.find((r) => r[0] === number) ?? null;
  const PERCENT = [0, 'Percent', -100, 100, '%', null, 0, -100, 100, '%', null, 0];
  /** {min, max, format} of a record, mod: of a modulation depth of it. Values go through a byte: over 127 only unsigned. */
  function recordUi(r, mod = false) {
    const [min, max, unit, list] = mod ? r.slice(7, 11) : r.slice(2, 6), texts = list === null ? null : TEXTS[list];
    if (texts && (unit === '' || !unit) && texts.length <= LONG) return { min: undefined, max: undefined, options: texts.map((t, i) => [min + i, String(t).trim()]), control: 'list', format: undefined };
    return { options: undefined, control: 'knob', min, max, format: (v) => `${texts ? String(texts[v - min] ?? v).trim() : v}${unit}` };
  }
  const withNow = (ui, now) => (ui.options ? (ui.options.some(([v]) => v === now) ? ui : { ...ui, options: [...ui.options, [now, String(now)]] }) : { ...ui, min: Math.min(ui.min, now), max: Math.max(ui.max, now) });
  const signed = (r, mod) => (mod ? true : r[3] <= 127);
  const byteOf = (d, a, plusMinus) => (plusMinus ? d[a] << 24 >> 24 : d[a]);
  const clean = (t) => String(t).replace(/\s+/g, ' ').trim();

  // what is routed where: which algorithm or block an effects bus runs, by its studio
  const known = { studios: new Map(), presets: new Map() }; // the unit's own ones, as the editor met them
  const FORMATS = LISTS[GROUPS[150][0][6]];
  function studioOf(id) {
    if (known.studios.has(id)) return known.studios.get(id);
    const s = STUDIOS[id];
    return s ? { fx: s.slice(0, 5), inputs: range(0, 8).map((i) => [0, 1, 2].map((k) => Number(s[5][i * 3 + k]))) } : null;
  }
  const algorithmOf = (preset) => known.presets.get(preset) ?? PRESETS[preset] ?? null;
  /** Remember a studio or an FX preset the editor has read: FXMods and studios name their parameters by it. */
  function learn(type, id, d) {
    if (type === T.PRESET) known.presets.set(id, s16(d, HEAD + 2));
    if (type === T.STUDIO) known.studios.set(id, { fx: [...range(0, 4).map((b) => s16(d, busAt(b) + 2)), s16(d, HEAD + 2)], inputs: range(0, 8).map((i) => [2, 5, 10].map((o) => d[inputAt(i) + o])) });
  }
  const eqBlock = (type) => BLOCKS[type] ?? null, sendBlock = (format) => BLOCKS[[9, 10, 8][format] ?? 9]; // SP, SB, M
  const eqCount = (type) => ([1, 2, 7].includes(type) ? 2 : type ? 1 : 0);
  /** The parameters of an FXMod bus as [[number, name, record]]. */
  function busParams(studio, bus) {
    if (bus >= 1 && bus <= 8) {
      const inp = studio?.inputs[bus - 1];
      if (!inp) return null;
      const [format, eq1, eq2] = inp, out = [], add = (n, r) => { if (r) out.push([n, clean(r[1]), r]); };
      for (let k = 0; k < eqCount(eq1); k++) add(1 + k, eqBlock(eq1)?.p[k]);
      for (let k = 0; k < eqCount(eq2); k++) add(4 + k, eqBlock(eq2)?.p[eqCount(eq2) + k]);
      const b = sendBlock(format).p, wide = format !== 2;
      for (let k = 0; k < (wide ? 3 : 2); k++) { add(7 + k, b[1 + k]); }
      for (let k = 0; k < (wide ? 3 : 2); k++) { add(10 + k, b[(wide ? 5 : 4) + k]); }
      return out.sort((a, b2) => a[0] - b2[0]);
    }
    if (bus === 14) return [0, 1].map((k) => [k + 1, clean(BLOCKS[11].p[k][1]), BLOCKS[11].p[k]]);
    if (bus >= 9 && bus <= 13) {
      const out = (bus === 13 ? [0, 1] : [0, 1, 2, 3]).map((k) => [k + 1, clean(BLOCKS[11].p[k][1]), BLOCKS[11].p[k]]);
      const alg = studio ? algorithmOf(studio.fx[bus - 9]) : null;
      if (alg) for (const r of FX[alg]?.p || []) out.push([5 + r[0], clean(r[1]), r]);
      return out;
    }
    return [];
  }
  const FXMOD_ROWS = range(0, 5).map((k) => GROUPS[161][1 + k]);
  const BUSES = uniq(LISTS[FXMOD_ROWS[0][6]].slice(0, 15)).map((t, v) => [v, t]);
  /** Studio, 18 FXMods, FLFOs, FASRs and FFUNs. base: where the block is; hide(d). */
  function kdfx({ base, sections: [main, mods, ctl], hide = () => false, key = '' }) {
    const o = { base: () => base }, studio = (d) => s16(d, base + 2);
    const out = [param(GROUPS[161][0], { ...o, key: `${key}studio`, section: main, group: 'KDFX', label: 'Studio', hide, relayout: true, help: 'The set of effects. None: no KDFX settings are kept with it.' })];
    for (let n = 1; n <= 18; n++) {
      const a = base + n * 8, off = (d) => hide(d) || !studio(d), rec = (d) => busParams(studioOf(studio(d)), d[a + 2])?.find((x) => x[0] === d[a + 3])?.[2] ?? null;
      const right = (d, v) => { const f = v < 9 && !(v & 1) && v ? studioOf(studio(d))?.inputs[v - 2]?.[0] : 2; return f !== 2; }; // a stereo input has no right half of its own
      const mark = (d) => { d[a + 1] = d.subarray(a + 2, a + 8).some(Boolean) ? n : 0; }; // the OS numbers an FXMod that is in use
      const common = { section: mods, group: `FXMod ${n}` }, used = (d) => !off(d) && d[a + 2];
      const plain = (k, label, more) => param([...FXMOD_ROWS[k].slice(0, 1), 0, ...FXMOD_ROWS[k].slice(2)], { base: () => a + 2 + k, key: `${key}fxmod${n}.${k}`, label, ...common, after: mark, ...more });
      out.push(
        { ...plain(0, 'Bus', { hide: off, relayout: true, dynamic: (d) => ({ options: d[a + 2] < 15 ? BUSES.filter(([v]) => v === d[a + 2] || !right(d, v)) : [...BUSES, [d[a + 2], `None (${d[a + 2]})`]] }) }), options: BUSES, control: 'list', set: (d, v) => { const old = d[a + 2]; d[a + 2] = v; if (v !== old) { d.fill(0, a + 3, a + 8); if (v) { const p = busParams(studioOf(studio(d)), v)?.[0]; if (p) { d[a + 3] = p[0]; d[a + 4] = p[2][6] & 255; } } } mark(d); } },
        plain(1, 'Param', { relayout: true, dynamic: (d) => {
          if (!used(d)) return { hidden: true };
          const list = busParams(studioOf(studio(d)), d[a + 2]), now = d[a + 3];
          const options = [...(now === 0 ? [[0, 'None']] : []), ...(list || range(1, 60).map((v) => [v])).map(([v, t]) => [v, t ? t : `Parameter ${v}`])];
          return { options: options.some(([v]) => v === now) ? options : [...options, [now, `Parameter ${now}`]] };
        }, control: 'list', options: range(0, 128).map((v) => [v, String(v)]) }),
        ...[[2, 'Adjust', false], [4, 'Depth', true]].map(([k, label, mod]) => ({
          key: `${key}fxmod${n}.${k}`, ...common, label, min: -128, max: 255, offset: a + 2 + k,
          get: (d) => { const r = rec(d); return byteOf(d, a + 2 + k, r ? signed(r, mod) : mod); }, set: (d, v) => { d[a + 2 + k] = v & 255; mark(d); },
          dynamic: (d) => { if (!used(d)) return { hidden: true }; const r = rec(d); return r ? withNow(recordUi(r, mod), byteOf(d, a + 2 + k, signed(r, mod))) : mod ? { min: -128, max: 127 } : withNow({ min: 0, max: 127 }, d[a + 2 + k]); },
        })),
        plain(3, 'Source', { hide: (d) => !used(d) }),
      );
    }
    const c = (page, group, list) => items(page, list, { ...o, section: ctl, group, hide: (d) => hide(d) || !studio(d) }).map((p, i) => ({ ...p, key: `${key}${group}.${i}` }));
    for (const f of [1, 2]) out.push(...c(74, `FLFO${f}`, lfoItems(f * 5 - 5)));
    for (const f of [1, 2]) { const i = f * 5 - 5; out.push(...c(75, `FASR${f}`, [[i, 'Trigger'], [i + 1, 'Mode'], [i + 2, 'Delay'], [i + 3, 'Attack'], [i + 4, 'Release']])); }
    for (const f of [1, 2, 3, 4]) out.push(...c(76, `FFUN${f}`, funItems(f * 3 - 3)));
    return out;
  }
  const lfoItems = (i) => [[i, 'Min Rate'], [i + 1, 'Max Rate'], [i + 2, 'Rate Control'], [i + 3, 'Shape'], [i + 4, 'Phase']];
  const funItems = (i) => [[i, 'Input a'], [i + 1, 'Input b'], [i + 2, 'Function']];

  // ------------------------------------------------------------------ programs
  // What the unit's own edit also changes: a key range stays a range, a timbre shift moves the pitch against the sample, the KB3 settings share the tone wheels' tuning
  const linked = (f) => (p) => ({ set: (d, v) => { const old = p.get(d), l = layer(d); p.set(d, v); if (p.get(d) !== old) f(d, l, p.get(d), old); } });
  const add = (d, a, n) => { d[a] = d[a] + n & 255; }, UPPER = HEAD + 0x148, half = (n) => Math.trunc((n + 1) / 2), lowerPitch = (d, l) => { d[l + 0xb2] = d[UPPER] + d[l + 0xa2] & 255; };
  // the KB3 pitch page is one for both halves: the unit copies the keymap wheels' pitch to the lower wheels' function after each change (1A5AF7Ch)
  const bothHalves = linked((d, l) => { lowerPitch(d, l); d[l + 0xb3] = d[l + 0xa3]; d.copyWithin(l + 0xb6, l + 0xa6, l + 0xac); });
  const LINKS = {
    '82.0': (p) => ({ relayout: true, set: (d, v) => p.set(d, Math.min(v, d[layer(d) + 5])) }), '82.1': (p) => ({ relayout: true, set: (d, v) => p.set(d, Math.max(v, d[layer(d) + 4])) }),
    '83.7': linked((d, l, v, old) => { add(d, l + 0x92, old - v); add(d, l + 0xa2, v - old); }),
    '95.3': linked((d, l, v, old) => { const n = half(v) - half(old); if (d[HEAD + 0xfc] & 128) { add(d, UPPER, n); lowerPitch(d, l); } else add(d, l + 0x92, n); }),
    '95.5': linked((d, l, v) => { const n = half(d[HEAD + 0xfb]) * (v ? 1 : -1); add(d, UPPER, n); add(d, l + 0x92, -n); lowerPitch(d, l); }),
    '95.8': bothHalves, ...Object.fromEntries(PAGES[102].map((_, n) => [`102.${n}`, bothHalves])),
    // the lower wheels are a function code of the layer; SINE2 is SINE with a flag of its keymap segment
    '95.1': () => ({ get: (d) => { const l = layer(d), f = d[l + 0xb1]; return f === 27 ? 3 : f === 29 ? 4 : f === 23 && d[l + 0x9b] & 16 ? 2 : 1; },
      set: (d, v) => { const l = layer(d); d[l + 0xb1] = v === 3 ? 27 : v === 4 ? 29 : 23; d[l + 0x9b] = (d[l + 0x9b] & ~16) | (v === 2 ? 16 : 0); }, dynamic: (d) => (isKb3(d) ? {} : { hidden: true }) }),
  };
  // Where a setting does something other than its name says (each seen in the running OS)
  const NEEDS_TIME = 'Counts only when this stage\'s time is above 0.', FUNCTION = 'None still adds a and b. ramp(f=(a+b)/4) runs as fast as ramp(f=(a+b)/2).', WIDTH = 'At 0ST and below this band does nothing.';
  const HELP = {
    '95.2': 'The volume of the wheels that play the keymap: the upper half, or the lower half with Upper/LowerSwap on.', '95.5': 'Off: the upper half of the wheels plays the keymap. On: the lower half does.', '95.8': 'Moves the wheels that do not play the keymap.',
    '96.0': 'Preset: the program starts with the drawbars set here. Live: it starts where the drawbars were last moved.', '98.1': 'With TypeA, values of 8.0dB and more can play wrong.',
    '97.4': WIDTH, '97.7': WIDTH, '97.10': WIDTH, '97.11': WIDTH,
    '100.3': 'One step moves the click by half a semitone.', '100.6': 'While keys are held, a new key clicks again only once the last click has faded below this level.', '100.7': 'Hard: notes start without a ramp. PercHard: only the percussion does.', '100.8': 'Hard: notes stop without a ramp.',
    '102.0': 'Moves all wheels.', '104.2': '+MIDI: the MIDI pan at the moment the program is selected.',
    ...Object.fromEntries([2, 5, 8, 11, 14, 17].map((n) => [`93.${n}`, FUNCTION])),
  };
  const byte = (key, at, o) => ({ key, ...o, get: (d) => d[at(d)] << 24 >> 24, set: (d, v) => { d[at(d)] = v & 255; } });
  function programParams() {
    const kb3 = isKb3, plain = (d) => !isKb3(d), out = [], follows = (d) => isKb3(d) || triple(d) > 1;
    const chooser = (section) => ({
      key: `layer@${section}`, section, group: 'Layer', label: 'Show layer', view: true, relayout: true, control: 'list', options: [[0, '1 of 1']],
      get: (d) => Math.min(view.layer, layersOf(d) - 1), set: (_d, v) => { view.layer = v; },
      dynamic: (d) => (kb3(d) ? { hidden: true } : { options: range(0, layersOf(d)).map((n) => [n, `${n + 1} of ${layersOf(d)}${tripleAt(d, n) ? ` (triple ${tripleAt(d, n)} of 3)` : ''}`]) }),
    });
    const L = (section, group, more) => ({ section, group, hide: kb3, ...more });
    // COMMON
    out.push(...items(81, [0, 1], { section: 'common', group: 'COMMON', hide: kb3 }), ...items(81, [2, [3, 'Portamento Rate'], [4, 'Legato Play'], [5, 'Attack Portamento']], { section: 'common', group: 'COMMON', hide: (d) => kb3(d) || !(d[HEAD + 3] & 1) }));
    out.push({ ...item(81, 6, { section: 'common', group: 'COMMON', hide: kb3, relayout: true, help: 'One LFO2, ASR2, FUN2 and FUN4 for all layers. On copies them from the layer shown; Off puts the common ones into that layer.' }), set: globals });
    const pairs = (d) => range(0, layersOf(d)).flatMap((n) => [0xde, 0xee].map((o) => layerAt(n) + o)), PAIR = shown(GROUPS[PAGES[81][7][0]][PAGES[81][7][1]]).options;
    out.push({ key: '81.7', section: 'common', group: 'COMMON', label: 'Out Pair', control: 'list', options: PAIR.slice(0, 4), help: 'Sets the output pair of every layer. Prog: the layers have different ones.',
      get: (d) => { const l = uniq(pairs(d).map((a) => d[a] >> 3 & 3)); return l.length === 1 ? l[0] : 4; }, set: (d, v) => { if (v < 4) for (const a of pairs(d)) d[a] = (d[a] & ~0x18) | v << 3; },
      dynamic: (d) => (kb3(d) ? { hidden: true } : { options: uniq(pairs(d).map((a) => d[a] >> 3 & 3)).length === 1 ? PAIR.slice(0, 4) : PAIR }) });
    // LAYER
    const F = { hide: follows }; // the second and third layer of a triple play as its first one does
    out.push(chooser('layer'), ...items(82, [0, 1, 2, 3], L('layer', 'Range', F)), ...items(82, [[8, 'Enable'], [9, 'Enable Sense'], [18, 'Enable Min'], [19, 'Enable Max']], L('layer', 'Enable', F)),
      ...items(82, [4, 17, 10], L('layer', 'Playing', F)), ...items(82, [[5, 'Delay Control'], [6, 'Min Delay'], [7, 'Max Delay']], L('layer', 'Delay', F)), item(82, 11, L('layer', 'Pedals and release', F)), {
      key: 'catch', section: 'layer', group: 'Pedals and release', label: 'Pedal Catch', control: 'list', options: [[0, 'On'], [1, 'Off']], help: 'On: the sustain pedal also holds notes that are already fading after their key was let go. The unit has no page for it.',
      get: (d) => d[layer(d) + 8] >> 6 & 1, set: (d, v) => { const a = layer(d) + 8; d[a] = (d[a] & ~0x40) | v << 6; }, dynamic: (d) => (follows(d) ? { hidden: true } : {}),
    }, ...items(82, [12, 13, 14, 15, 16], L('layer', 'Pedals and release', F)));
    // KEYMAP
    const now100 = (v) => { const n = v << 24 >> 24; return { min: Math.min(-100, n), max: Math.max(100, n) }; };
    const stereo = (d) => !!(d[layer(d) + 9] & 32), onlyStereo = (d) => kb3(d) || !stereo(d);
    const playback = shown(GROUPS[PAGES[83][8][0]][PAGES[83][8][1]]).options;
    out.push(chooser('keymap'), item(83, 0, L('keymap', 'KEYMAP', { label: 'KeyMap', hide: (d) => kb3(d) || stereo(d) })), item(83, 1, L('keymap', 'KEYMAP', { label: 'KeyMap 1', hide: onlyStereo })), item(83, 2, L('keymap', 'KEYMAP', { label: 'KeyMap 2', hide: onlyStereo })),
      ...items(83, [[9, 'Stereo', { relayout: true, hide: (d) => kb3(d) || triple(d) > 0 }], 4], L('keymap', 'KEYMAP')),
      byte('xposefine', (d) => layer(d) + 0x93, { section: 'keymap', group: 'KEYMAP', label: 'Xpose Fine', min: -100, max: 100, format: (v) => `${v}ct`, help: 'Xpose in cents. The unit has no page for it.', dynamic: (d) => (kb3(d) ? { hidden: true } : now100(d[layer(d) + 0x93])) }), ...items(83, [5, 6, 7, [3, 'Alt Control'], [11, 'Alt Method'], [8, 'Playback Mode', ALG_ITEMS ? { dynamic: (d) => (triple(d) ? { options: playback.slice(0, 4) } : { options: playback }) } : {}], 10], L('keymap', 'KEYMAP')));
    // ALGORITHM and the DSP pages
    out.push(chooser('dsp'), {
      key: 'algorithm', section: 'dsp', group: 'ALG', label: 'Algorithm', control: 'list', relayout: true, offset: undefined, options: Object.keys(ALGORITHMS).map((n) => [Number(n), `${n} (${ALGORITHMS[n]})`]),
      help: 'How the layer\'s four blocks are wired. A function the new algorithm has no place for becomes the first one it takes there.', get: (d) => d[layer(d) + 0xae], set: (d, v) => { const l = layer(d); if (d[l + 0xae] === v) return; if (v > 122) { d[l + 0xc2] = d[l + 0xe2]; d.copyWithin(l + 0xce, l + 0xee, l + 0xf0); } d[l + 0xae] = v; fitFunctions(d, l); }, // 123-126: as the K2600 does (8AF20)
      dynamic: (d) => { if (kb3(d)) return { hidden: true }; const [a, b] = [[1, 32], [33, 62], [63, 100], [101, 126]][triple(d)], now = d[layer(d) + 0xae]; return ALG_ITEMS ? { options: Object.keys(ALGORITHMS).map(Number).filter((n) => (n >= a && n <= b) || n === now).map((n) => [n, `${n} (${ALGORITHMS[n]})`]) } : {}; },
    });
    for (let b = 1; b <= 4; b++) {
      const at = 0xa0 + b * 16;
      out.push({
        key: `f${b}`, section: 'dsp', group: 'ALG', label: `F${b}`, control: 'list', relayout: true, options: Object.entries(DSP).map(([v, [t]]) => [Number(v), clean(t)]), get: (d) => d[layer(d) + at + 1], set: (d, v) => { d[layer(d) + at + 1] = v; },
        dynamic: (d) => { const row = selector(d, b); if (!row || kb3(d)) return { hidden: true }; const s = spec(row, LISTS), now = d[layer(d) + at + 1]; const options = s.values.map((v) => [v, clean(s.text(v))]); return { options: s.values.includes(now) ? options : [...options, [now, clean(DSP[now]?.[0] ?? now)]] }; },
      });
    }
    for (let b = 1; b <= 4; b++) for (let i = 0; i < 12; i++) {
      const at = (d) => layer(d) + 0xa0 + b * 16, row = (d) => { const t = kb3(d) ? null : dspTitle(d, b); return t && t[0] !== 'OFF' && PAGES[t[1]][i] ? [GROUPS[PAGES[t[1]][i][0]][PAGES[t[1]][i][1]], PAGES[t[1]][i][2]] : null; };
      out.push({
        key: `f${b}.${i}`, section: 'dsp', group: `F${b}`, label: `F${b} value ${i + 1}`, min: 0, max: 127,
        get: (d) => { const r = row(d); return r ? getAt(r[0], d, at(d) + r[0][1]) : 0; }, set: (d, v) => { const r = row(d); if (!r) return; setAt(r[0], d, at(d) + r[0][1], v); if (r[1] === 'Pad') range(0, 4).forEach((k) => { if (PADS[d[layer(d) + 0xae]]?.[b] >> k & 1) setAt(r[0], d, layer(d) + 0xb0 + k * 16 + r[0][1], v); }); },
        dynamic: (d) => { const r = row(d); return r ? { label: `${dspTitle(d, b)[0]} ${r[1]}`, min: undefined, max: undefined, options: undefined, control: 'knob', format: undefined, ...shown(r[0]), ...beyond(r[0], shown(r[0]), getAt(r[0], d, at(d) + r[0][1])) } : { hidden: true }; },
      });
    }
    // PITCH and OUTPUT
    out.push(chooser('pitch'), ...all(85, L('pitch', 'PITCH', { hide: (d) => kb3(d) || d[layer(d) + 0xae] > 80 })), chooser('output'));
    const kind = (d) => { const a = d[layer(d) + 0xae]; if (OUT_CLASS) return triple(d) === 1 || triple(d) === 2 ? 0 : OUT_CLASS[a] === 4 && stereo(d) ? 3 : OUT_CLASS[a] ?? 3; return [3, 14, 15, 25, 31].includes(a) ? 2 : a === 1 || (a >= 4 && a <= 12) || (a >= 16 && a <= 23) || (a >= 27 && a <= 30) || a === 32 ? 1 : 3; };
    const outs = (isStereo, k, list) => { for (const [n, label, group = 'OUTPUT'] of list) out.push(item(84, n, L('output', group, { label, hide: (d) => kb3(d) || stereo(d) !== isStereo || kind(d) !== k }))); };
    const four = (n, group) => ['Pair', 'Pan', 'Mode', 'Gain'].map((t, i) => [n + i, t, group]);
    outs(false, 1, four(16)); outs(false, 2, [...four(0, 'Upper'), ...four(4, 'Lower')]); outs(false, 3, [...four(8, 'Upper'), ...four(12, 'Lower')]);
    if (OUT_CLASS) outs(false, 4, [...four(47, 'Upper'), ...four(51, 'Lower')]);
    outs(true, 1, [[40, 'Pair'], [41, 'Pan 1'], [42, 'Pan 2'], [43, 'Mode'], [44, 'Gain']]);
    for (const [k, n] of [[2, 20], [3, 30]]) outs(true, k, [...four(n, 'Upper 1'), ...four(n + 4, 'Lower 1'), [n + 8, 'Pan', 'Upper 2'], [n + 9, 'Pan', 'Lower 2']]);
    out.push(...items(84, [[45, 'CrossFade'], [46, 'CrossFade Sense']], L('output', 'Crossfade', { hide: (d) => kb3(d) || triple(d) === 1 || triple(d) === 2 })));
    // ENVELOPES
    const stages = ['Att1', 'Att2', 'Att3', 'Dec1', 'Rel1', 'Rel2', 'Rel3'], natural = (d) => kb3(d) || !!(d[layer(d) + 0x42] & 1);
    const env = (page, from, group, hide, last) => stages.flatMap((t, i) => (i === 6 && !last ? [[from + 12, 'Rel3 Time']] : [[from + 2 * i, `${t} Time`], [from + 2 * i + 1, `${t} Level`]])).map(([n, label]) => item(page, n, { section: 'env', group, label, hide }));
    out.push(chooser('env'), item(86, 0, L('env', 'AMPENV', { label: 'Mode', relayout: true })), ...env(86, 2, 'AMPENV', natural, false), item(86, 15, L('env', 'AMPENV', { label: 'Loop', hide: natural })), item(86, 16, L('env', 'AMPENV', { label: 'Loop Count', hide: natural })));
    for (const [page, n] of [[87, 2], [88, 3]]) out.push(...env(page, 0, `ENV${n}`, kb3, true), item(page, 14, L('env', `ENV${n}`, { label: 'Loop' })), item(page, 15, L('env', `ENV${n}`, { label: 'Loop Count' })));
    out.push(...['Att', 'Dec', 'Rel', 'Imp'].flatMap((t) => PAGES[89].flatMap(([, , name], n) => (name.startsWith(t) ? [item(89, n, L('env', { Att: 'ENVCTL Attack', Dec: 'ENVCTL Decay', Rel: 'ENVCTL Release', Imp: 'ENVCTL Impact' }[t], { label: name.slice(4) }))] : []))));
    // LFO, ASR, FUN, VTRIG
    const glob = (d) => !!(d[HEAD + 3] & 4), own = (d) => kb3(d) || glob(d), shared = (d) => kb3(d) || !glob(d);
    out.push(chooser('mod'), ...items(90, lfoItems(0), L('mod', 'LFO1')), ...items(90, lfoItems(5), L('mod', 'LFO2', { hide: own })), ...items(90, lfoItems(10), L('mod', 'GLFO2', { hide: shared })));
    const asr = (i, t) => [[t, 'Trigger'], [i, 'Delay'], [i + 1, 'Attack'], [i + 2, 'Release'], [i + 3, 'Mode']];
    out.push(...items(91, asr(1, 0), L('mod', 'ASR1')), ...items(91, asr(5, 9), L('mod', 'ASR2', { hide: own })), ...items(91, asr(10, 14), L('mod', 'GASR2', { hide: shared })));
    for (const [i, name, hide] of [[0, 'FUN1', kb3], [3, 'FUN2', own], [6, 'GFUN2', shared], [9, 'FUN3', kb3], [12, 'FUN4', own], [15, 'GFUN4', shared]]) out.push(...items(93, funItems(i), { section: 'mod', group: name, hide }));
    out.push(...all(92, L('mod', 'VTRIG')));
    // KDFX and the effect of units without it
    out.push(...kdfx({ base: KDFX_IN_PROGRAM, sections: ['kdfx', 'fxmod', 'fxctl'] }));
    if (NAMES[T.EFFECT]) out.push(...effectParams());
    // KB3
    const kb = (page, list, group) => (list ? items(page, list, { section: 'kb3', group, hide: plain }) : all(page, { section: 'kb3', group, hide: plain }));
    out.push(...kb(95, null, 'TONEWL'));
    const steps = (d) => !!(d[HEAD + 0xfc] & 8), drawRow = (i) => GROUPS[PAGES[96][11 + i][0]][PAGES[96][11 + i][1]], drawbar = (i) => drawRow(i)[1];
    out.push(...items(96, [0, [1, 'Steps', { relayout: true }]], { section: 'kb3', group: 'DRAWBR', hide: plain }), ...range(0, 9).flatMap((i) => [
      item(96, 2 + i, { section: 'kb3', group: 'DRAWBR', label: `Volume ${i + 1}`, hide: (d) => plain(d) || steps(d) }), item(96, 11 + i, { section: 'kb3', group: 'DRAWBR', label: `Volume ${i + 1}`, hide: (d) => plain(d) || !steps(d), dynamic: (d) => { const now = d[HEAD + drawbar(i)], o = shown(drawRow(i)).options; return o.some(([v]) => v === now) ? {} : { options: [...o, [now, String(Math.floor(now * 9 / 128))]] }; } }),
      item(96, 20 + i, { section: 'kb3', group: 'DRAWBR', label: `Tune ${i + 1}`, hide: plain })]));
    const band = { G: 'Gain', F: 'Freq', W: 'Width' };
    out.push(...PAGES[97].map(([, , t], n) => item(97, n, { section: 'kb3', group: 'EQ', label: `${eqName(n)} ${band[t]}`, hide: plain })));
    // settings the OS plays but has no page for; the factory's programs leave them neutral
    const hidden = (o) => ({ section: 'kb3', dynamic: (d) => (plain(d) ? { hidden: true } : {}), ...o }), offPage = 'The unit has no page for it.';
    out.push(byte('tilt', () => HEAD + 0x10b, hidden({ offset: HEAD + 0x10b, group: 'EQ', label: 'Tilt', min: -128, max: 127, format: (v) => `${(v / 5).toFixed(1)}dB/oct`, help: `Makes the wheels louder or softer by this much for every octave above the Tilt Freq. ${offPage}` })),
      param([GROUPS[PAGES[97][1][0]][PAGES[97][1][1]][0], 0x10c, ...GROUPS[PAGES[97][1][0]][PAGES[97][1][1]].slice(2)], { key: 'tiltfreq', section: 'kb3', group: 'EQ', label: 'Tilt Freq', hide: plain }));
    out.push(...kb(98, null, 'MISC'), ...kb(99, null, 'PERC'), ...['Loud+Fast', 'Loud+Slow', 'Soft+Fast', 'Soft+Slow'].flatMap((t, i) => kb(101, ['Perc Level', 'Decay Time', 'Org Level'].map((x, j) => [i * 3 + j, `${t} ${x}`]), 'PERC2')));
    out.push(...kb(100, null, 'KEYCLK'), byte('clicktrim', () => HEAD + 0x117, hidden({ offset: HEAD + 0x117, group: 'KEYCLK', label: 'Click Volume Adjust', min: -128, max: 127, format: (v) => `${v}dB`, help: `Added to the click's Volume. ${offPage}` })), ...kb(102, null, 'PITCH'));
    // each half's own tracking: not on the unit's page, and not copied from one half to the other
    const half2 = (which, name, from) => items(85, [[2, 'KeyTrk'], [3, 'VelTrk', { help: `The wheels always run at one velocity, so this is a fixed shift. ${offPage}` }], [10, 'FineHz']], { section: 'kb3', group: `PITCH, ${name}`, hide: plain, base: (d) => (d ? layer(d) : 0) + from, offset: undefined, help: offPage }).map((p, i) => ({ ...p, key: `kb.${which}.${['keytrk', 'veltrk', 'finehz'][i]}` }));
    out.push(byte('kb.up.xposefine', (d) => layer(d) + 0x93, hidden({ group: 'PITCH, keymap wheels', label: 'Xpose Fine', min: -100, max: 100, format: (v) => `${v}ct`, help: offPage, dynamic: (d) => (plain(d) ? { hidden: true } : now100(d[layer(d) + 0x93])) })), ...half2('up', 'keymap wheels', 0), ...half2('low', 'other wheels', 0x10));
    out.push(...kb(103, null, 'AMP'), ...kb(104, null, 'OUTPUT'));
    for (const p of out) { delete p.hide; if (p.offset === undefined) delete p.offset; if (LINKS[p.key]) Object.assign(p, LINKS[p.key]({ ...p })); if (HELP[p.key]) p.help = HELP[p.key]; else if (/^8[678]\./.test(p.key) && /^(Att[23]|Rel[12]) Level/.test(p.label)) p.help = NEEDS_TIME; }
    return out;
  }
  function eqName(n) { const o = GROUPS[PAGES[97][n][0]][PAGES[97][n][1]][1]; return o === 0x130 || o <= 0x10e ? 'LoShelf' : o <= 0x111 ? 'ParaMid 1' : o <= 0x114 ? 'ParaMid 2' : 'HiShelf'; }
  /** The unit's Globals switch: on takes the layer's LFO2, ASR2, FUN2 and FUN4 as the common ones, off gives them back to that layer. */
  function globals(d, v) {
    const was = d[HEAD + 3] >> 2 & 1, l = layer(d);
    if (v === was) return;
    d[HEAD + 3] = (d[HEAD + 3] & ~4) | (v ? 4 : 0);
    for (const [g, o, n] of [[0x10, 0x18, 7], [0x18, 0x24, 3], [0x1c, 0x30, 7], [0x24, 0x3c, 3]]) for (let i = 1; i <= n; i++) if (v) d[HEAD + g + i] = d[l + o + i]; else d[l + o + i] = d[HEAD + g + i];
  }
  /** The rows that choose an algorithm's functions: a page of its own each, or (33 and up) some rows of the triples' pages. */
  const algGroup = (n) => (ALG_ITEMS?.[n] ? ALG_ITEMS[n].map((i) => GROUPS[TITLES[n < 63 ? 209 : n < 101 ? 210 : 211][2]][i]) : GROUPS[TITLES[106 + n]?.[2]] ?? null);
  const triple = (d) => (isKb3(d) ? 0 : tripleAt(d, Math.min(view.layer, layersOf(d) - 1)));
  /** The row that chooses block b's function in the layer's algorithm, or null where no function starts. */
  const selector = (d, b, at = layer(d)) => algGroup(d[at + 0xae])?.find((r) => r && r[1] === 0xa1 + b * 16) ?? null;
  function fitFunctions(d, at) { for (let b = 1; b <= 4; b++) { const r = selector(d, b, at); if (!r) continue; const s = spec(r, LISTS); if (!s.values.includes(d[at + 0xa1 + b * 16])) d[at + 0xa1 + b * 16] = s.values[0]; } }
  /** [name, page] of block b's page: the function it belongs to starts there or before it. */
  function dspTitle(d, b, at = layer(d)) {
    let start = b;
    while (start > 0 && !selector(d, start, at)) start--;
    if (!start) return null;
    const f = d[at + 0xa1 + start * 16], width = DSP[f]?.[1] ?? 1;
    if (!f || b >= start + width) return null;
    const t = DSP_TITLES.find(([x, s, block]) => (x === f || x === 0) && s === start && block === b);
    return t ? TITLES[t[3]] : null;
  }

  // the effect of a unit without KDFX: page 94, its last items by the effect's type
  function effectParams() {
    const G = PAGES[94], o = { section: 'effect', group: 'EFFECT' }, targets = (type, n) => { const row = GROUPS[G[8 + 2 * type + n][0]][G[8 + 2 * type + n][1]]; return spec(row, LISTS); };
    const type = (d) => EFFECT_TYPE[extId(T.EFFECT, d[HEAD + 0x2a])] ?? 1;
    const target = (n, at) => ({ key: `94.t${n}`, ...o, group: `Modulation ${n + 1}`, label: 'Parameter', control: 'list', options: [[0, 'None']], offset: HEAD + at, get: (d) => d[HEAD + at], set: (d, v) => { d[HEAD + at] = v; }, dynamic: (d) => { const s = targets(type(d), n), now = d[HEAD + at], list = s.values.map((v) => [v, s.text(v)]); return { options: list.some(([v]) => v === now) ? list : [...list, [now, String(now)]] }; } });
    return [
      ...items(94, [[0, 'Effect', { relayout: true, help: 'Heard on units without KDFX.' }], [1, 'Wet/Dry Mix'], [2, 'Mix Source'], [3, 'Mix Depth']], o),
      target(0, 0xb), ...items(94, [4, 5, 6], { ...o, group: 'Modulation 1' }), target(1, 0xf), ...items(94, [7, 8, 9], { ...o, group: 'Modulation 2' }),
    ];
  }

  // ------------------------------------------------------------------ setups
  function setupParams() {
    const out = [], c = { section: 'common' };
    out.push({ key: 'zones', ...c, group: 'COMMON', label: 'Zones', control: 'list', relayout: true, offset: HEAD + 5, options: range(1, S.ZONES).map((n) => [n, String(n)]), get: zonesOf, set: (d, v) => { d[HEAD + 5] = v; } });
    out.push(...items(42, [0, [1, 'FX Mix'], 2, 3, 4, [5, 'Song Control']], { ...c, group: 'COMMON' }), ...all(43, { section: 'arpeg', group: 'ARPEG' }));
    const one = (d) => !!(d[HEAD + 4] & 0x40), R = { section: 'ribbon' };
    out.push(...items(44, [[0, 'Position Mode'], [2, 'Spring'], [3, 'Center']], { ...R, group: 'Small ribbon' }), item(44, 1, { ...R, group: 'Large ribbon', label: 'Configuration', relayout: true }), ...items(44, [[4, 'Position Mode'], [5, 'Spring'], [6, 'Center']], { ...R, group: 'Large ribbon' }));
    out.push(...items(44, [[10, 'Position Mode'], [11, 'Spring'], [12, 'Center']], { ...R, group: 'Large ribbon, section 2', hide: one }), ...items(44, [[13, 'Position Mode'], [14, 'Spring'], [15, 'Center']], { ...R, group: 'Large ribbon, section 3', hide: one }));
    out.push(...kdfx({ base: SETUP_KDFX, sections: ['kdfx', 'fxmod', 'fxctl'], hide: (d) => lengthOf(d) !== KDFX_SIZE }));
    const programs = (() => { const s = spec(GROUPS[PAGES[45][3][0]][PAGES[45][3][1]], LISTS); return s.values.map((v) => [v, s.text(v)]); })();
    for (let z = 0; z < S.ZONES; z++) {
      const base = () => zoneAt(z), mode = (d) => d[base() + 7] >> 5, hide = (d) => z >= zonesOf(d), section = `z${z + 1}`, named = (p, k) => { p.key = `z${z + 1}.${k}`; return p; }, Z = (page, group, list) => (list || range(0, PAGES[page].length)).map((x) => { const [n, label, more] = Array.isArray(x) ? x : [x]; return named(item(page, n, { section, group, base, hide, ...(label ? { label } : {}), ...more }), `${page}.${n}`); });
      out.push(...Z(45, 'CH/PRG', [[0, 'Program', { relayout: true, after: (d, v) => { put16(d, base() + 4, Math.trunc(v / 100)); d[base() + 6] = v % 100; } }], 1, 5, [4, null, { after: (d, v) => { if (v & 2) for (let y = 0; y < zonesOf(d); y++) if (y !== z) d[zoneAt(y) + 7] &= ~8; } }], [2, 'MIDI Bank', { input: 'number', help: '-1: none is sent.', dynamic: (d) => (mode(d) === 5 ? { hidden: true } : { min: Math.min(-1, s16(d, base() + 4)), max: Math.max([127, 127, 16383][mode(d)] ?? 9, s16(d, base() + 4)) }) }], [3, 'MIDI Program', { dynamic: (d) => (mode(d) === 3 || mode(d) === 4 ? { options: programs.filter(([v]) => v < 100 || v === d[base() + 6]) } : {}) }], [6, 'MIDI Bank Mode', { relayout: true, help: 'How the zone sends its bank, and so how high it can go.' }], [7, 'Entry Program Change'], 9]), ...Z(45, 'Arpeggiator', [[8, 'Zone Arpeggiator']]), ...Z(46, 'KEY/VEL'), ...Z(47, 'PAN/VOL', [[0, 'Entry Volume'], [1, 'Exit Volume'], [2, 'Entry Pan'], [3, 'Exit Pan']]));
      const words = ['Dest', 'Scale', 'Add', 'Curve', 'Entry', 'Exit'], six = (page, from, group, more = {}) => words.map((t, i) => Z(page, group, [[from + i, t, more]])[0]);
      const sw = (page, from, group, note) => { // a switch that plays notes has a key as its destination
        const [type, dest, on, offv, ent, ex] = ['Type', 'Dest', 'On', 'Off', 'Entry', 'Exit'].map((t, i) => Z(page, group, [[from + i, t, i === 0 ? { relayout: true } : {}]])[0]), key = GROUPS[PAGES[page][note][0]][PAGES[page][note][1]];
        const isNote = (d) => type.get(d) >= 2, was = dest.options;
        dest.dynamic = (d) => (hide(d) ? { hidden: true } : { options: isNote(d) ? shown(key).options : was });
        return [type, dest, on, offv, ent, ex];
      };
      for (const [i, x] of ['A', 'B', 'C', 'D'].entries()) out.push(...six(49, i * 6, `Slider ${x}`));
      for (const [i, x] of ['E', 'F', 'G', 'H'].entries()) out.push(...six(50, i * 6, `Slider ${x}`));
      for (let i = 0; i < 4; i++) out.push(...sw(51, i * 6, `Foot switch ${i + 1}`, 24 + i));
      for (let i = 0; i < 2; i++) out.push(...sw(55, i * 6, `Panel switch ${i + 1}`, 12 + i));
      for (let i = 0; i < 2; i++) out.push(...six(52, i * 6, `Control pedal ${i + 1}`));
      out.push(...six(53, 0, 'Small ribbon'), ...six(53, 6, 'Small ribbon pressure'), ...six(53, 12, 'Large ribbon'));
      for (let i = 0; i < 2; i++) out.push(...six(53, 24 + i * 6, `Large ribbon, section ${i + 2}`, { hide: (d) => hide(d) || one(d) }));
      out.push(...six(54, 0, 'Pitch wheel'), ...six(54, 6, 'Mod wheel'), ...six(56, 0, 'Pressure'));
    }
    return out;
  }

  // ------------------------------------------------------------------ studios and FX presets
  const inputAt = (i) => HEAD + 0x24 + 0x20 * i, busAt = (b) => HEAD + 0x124 + 0x14 * b;
  /** A byte shown through a parameter record found from the data: rec(d) -> record or null (hidden). */
  const byRecord = (a, rec, o) => ({ min: -128, max: 255, offset: a, ...o, get: (d) => { const r = rec(d); return byteOf(d, a, !r || signed(r)); }, set: (d, v) => { d[a] = v & 255; }, dynamic: (d) => { const r = rec(d); return r ? withNow(recordUi(r), byteOf(d, a, signed(r))) : { hidden: true }; } });
  function studioParams() {
    const SENDS = shown(GROUPS[PAGES[32][10][0]][PAGES[32][10][1]]).options; // an input's two sends never share a bus
    const out = [], letter = (i) => `${'ABCD'[i >> 1]}${i & 1 ? '-R' : ''}`;
    for (let i = 0; i < 8; i++) {
      const at = inputAt(i), o = { section: 'inputs', group: `Input ${letter(i)}`, base: () => at }, mono = (d) => d[inputAt(i & ~1) + 2] === 2, hide = (d) => !!(i & 1) && !mono(d), key = `i${letter(i)}.`;
      const row = (n, label, more) => item(32, n, { ...o, key: key + n, label, hide, ...more }), first = (d, eq) => { const r = eqBlock(d[at + eq]); return r ? eqCount(d[at + eq]) : 0; };
      const eq = (e, k, n) => byRecord(at + e + 1 + k, (d) => (hide(d) || k >= first(d, e) ? null : eqBlock(d[at + e]).p[k]), { section: o.section, group: o.group, key: `${key}eq${n}.${k}`, label: `EQ ${n} ${['value 1', 'value 2'][k]}` });
      const eqLabel = (p, e, k, n) => ({ ...p, dynamic: (d) => { const x = p.dynamic(d); return x.hidden ? x : { ...x, label: `EQ ${n} ${/ F$/.test(clean(eqBlock(d[at + e]).p[k][1])) ? 'Freq' : 'Gain'}` }; } });
      const send = (a, n) => [row(n === 1 ? 10 : 14, `Send ${n}`, { relayout: true, dynamic: (d) => { const other = d[at + (n === 1 ? 0x16 : 0x10)], now = d[at + a]; return { options: SENDS.filter(([v]) => v < 0 || v !== other || v === now) }; } }), ...[[1, 1, 'Level'], [2, 2, 'Balance'], [3, 3, 'Width']].map(([b, k, label]) => byRecord(at + a + b, (d) => { const f = d[at + 2]; if (hide(d) || d[at + a] === 255 || (f === 2 && k === 3)) return null; return sendBlock(f).p[k]; }, { section: o.section, group: o.group, key: `${key}s${n}.${k}`, label: `Send ${n} ${label}` }))];
      out.push(row(0, 'Format', { relayout: true, ...(i & 1 ? { hide: () => true } : { help: 'SP and SB: a stereo pair, by pan or by balance. M: two mono inputs.' }) }), row(2, 'EQ 1', { relayout: true }), eqLabel(eq(5, 0, 1), 5, 0, 1), eqLabel(eq(5, 1, 1), 5, 1, 1), row(6, 'EQ 2', { relayout: true }), eqLabel(eq(10, 0, 2), 10, 0, 2), eqLabel(eq(10, 1, 2), 10, 1, 2), ...send(0x10, 1), ...send(0x16, 2));
    }
    const over = (section, group, key, presetAt, idAt, valueAt, base) => [0, 1].flatMap((n) => {
      const alg = (d) => algorithmOf(s16(d, base + presetAt)), rec = (d) => { const v = d[base + idAt + n] << 24 >> 24; return v < 0 ? null : recordOf(alg(d), v); }, o = { section, group };
      return [
        { key: `${key}o${n}`, ...o, label: `Override ${n + 1}`, control: 'list', relayout: true, offset: base + idAt + n, options: [[-1, 'None']], get: (d) => d[base + idAt + n] << 24 >> 24, set: (d, v) => { d[base + idAt + n] = v & 255; const r = v < 0 ? null : recordOf(alg(d), v); if (r) d[base + valueAt + n] = r[6] & 255; },
          dynamic: (d) => { const now = d[base + idAt + n] << 24 >> 24, list = [[-1, 'None'], ...(FX[alg(d)]?.p || []).map((r) => [r[0], clean(r[1])])]; return { options: list.some(([v]) => v === now) ? list : [...list, [now, `Parameter ${now}`]] }; } },
        byRecord(base + valueAt + n, rec, { key: `${key}v${n}`, ...o, label: `Override ${n + 1} value` }),
      ];
    });
    const mix = (base, a, key, o, label, r) => [0, 1].map((k) => byRecord(base + a + k, () => BLOCKS[11].p[r + k], { key: `${key}${k}`, ...o, label: `${label} ${['Level', 'Balance'][k]}` }));
    for (let b = 0; b < 4; b++) {
      const at = busAt(b), o = { section: 'buses', group: `FX Bus ${b + 1}` }, key = `b${b + 1}.`;
      out.push(item(33, 0, { ...o, base: () => at, key: `${key}fx`, label: 'FX Preset', relayout: true }), ...mix(at, 5, `${key}aux`, o, 'Aux', 2), ...mix(at, 7, `${key}mix`, o, 'Mix', 0), ...over(o.section, o.group, key, 2, 12, 9, at), item(33, 9, { ...o, base: () => at, key: `${key}pau`, label: 'Allocation' }));
    }
    const A = { section: 'buses', group: 'Aux FX' }, O = { section: 'outputs', group: 'Outputs' };
    out.push(item(34, 0, { ...A, key: 'aux.fx', label: 'FX Preset', relayout: true }), ...mix(HEAD, 4, 'aux.mix', A, 'Mix', 0), ...over(A.section, A.group, 'aux.', 2, 10, 8, HEAD));
    out.push(...mix(HEAD, 6, 'final', O, 'Mix', 0), ...items(35, [2, 3, 4, 5], O));
    return out;
  }
  const VALUES = uniq(Object.values(FX).flatMap((a) => a.p.map((r) => r[0]))).sort((a, b) => a - b);
  const presetLength = (alg) => (Math.max(0, ...(FX[alg]?.p || []).map((r) => r[0])) + 4 >= 48 ? 96 : 48);
  /** The algorithm with the values it starts from (each record's own default). */
  function setAlgorithm(d, v) { d.fill(0, HEAD + 1, HEAD + 96); put16(d, HEAD + 2, v); put16(d, 20, presetLength(v)); for (const r of FX[v]?.p || []) d[HEAD + 4 + r[0]] = r[6] & 255; }
  function presetParams() {
    const alg = (d) => s16(d, HEAD + 2);
    return [
      { ...item(60, 0, { section: 'main', group: 'FX', key: 'alg', label: 'FX Algorithm', relayout: true, help: 'Another algorithm starts with its own standard values.' }), options: Object.entries(FX).map(([n, a]) => [Number(n), `${n} ${a.n}`]), dynamic: undefined, set: (d, v) => { if (v !== alg(d)) setAlgorithm(d, v); } },
      item(60, 9, { section: 'main', group: 'FX', key: 'gain', label: 'In Gain' }),
      ...VALUES.map((n) => { const p = byRecord(HEAD + 4 + n, (d) => recordOf(alg(d), n), { key: `v${n}`, section: 'main', group: 'Parameters', label: `Parameter ${n}` }); return { ...p, dynamic: (d) => { const x = p.dynamic(d); return x.hidden ? x : { ...x, label: clean(recordOf(alg(d), n)[1]) }; } }; }),
    ].map((p) => { if (p.dynamic === undefined) delete p.dynamic; return p; });
  }

  // ------------------------------------------------------------------ the smaller objects
  const flat = (page, section, group, labels) => PAGES[page].map(([, , name], n) => item(page, n, { section, group, label: labels?.[n] ?? name, base: () => HEAD }));
  const NOTES = LISTS[GROUPS[0][11][6]];
  const smallParams = {
    [T.INTONATION]: () => flat(23, 'main', 'Notes', NOTES).map((p) => ({ ...p, input: 'number' })),
    [T.VELOCITY]: () => flat(24, 'main', 'Curve'),
    [T.PRESSURE]: () => flat(25, 'main', 'Curve'),
    /** Ten entries, each the header of an object: (type - 96) << 10 | ID. */
    [T.QA]: () => range(0, 10).flatMap((i) => {
      const at = (d) => HEAD + 4 + s16(d, HEAD + 4) + 2 * i, word = (d) => d[at(d)] << 8 | d[at(d) + 1], type = (d) => (word(d) >> 10 & 63) + 96, id = (d) => word(d) & 1023, o = { section: 'main', group: `Entry ${i}` };
      const put = (d, t, n) => put16(d, at(d), (t - 96) << 10 | n);
      return [
        { key: `e${i}t`, ...o, label: 'Type', control: 'list', relayout: true, options: [[T.PROGRAM, 'Program'], [T.OLDSETUP, 'Setup']], get: type, set: (d, v) => put(d, v, id(d)) },
        { key: `e${i}`, ...o, label: 'Object', control: 'list', options: objects(T.PROGRAM, range(0, 1000), null, 0), get: id, set: (d, v) => put(d, type(d), v), dynamic: (d, ctx) => ({ options: objects(type(d) === T.PROGRAM ? T.PROGRAM : T.SETUP, range(0, 1000), ctx, id(d)) }) },
      ];
    }),
  };
  /** An effect of a unit without KDFX: its type, then that type's own page. */
  function effectObjectParams(starts) {
    const type = (d) => s16(d, HEAD), page = (d) => PAGES[TITLES[181 + type(d)]?.[1]] ?? [], row = (d, i) => { const x = page(d)[i]; return x ? [GROUPS[x[0]][x[1]], x[2]] : null; };
    const names = LISTS.find((l) => l[0] === 'Dry' && l[1] === 'Stereo Chorus'), most = Math.max(...range(1, 27).map((t) => (PAGES[TITLES[181 + t]?.[1]] ?? []).length));
    return [
      { key: 'type', section: 'main', group: 'EFFECT', label: 'Type', control: 'list', relayout: true, offset: HEAD + 1, options: range(1, names.length).map((t) => [t, names[t - 1]]), get: type, set: (d, v) => { if (starts[v]) d.set(starts[v], HEAD); else put16(d, HEAD, v); }, help: 'Another type starts with the values of a factory effect of that type.' },
      ...range(0, most).map((i) => ({ key: `v${i}`, section: 'main', group: 'EFFECT', label: `Value ${i + 1}`, min: 0, max: 127, get: (d) => { const r = row(d, i); return r ? getAt(r[0], d, HEAD + r[0][1]) : 0; }, set: (d, v) => { const r = row(d, i); if (r) setAt(r[0], d, HEAD + r[0][1], v); },
        dynamic: (d) => { const r = row(d, i); return r ? { label: r[1], min: undefined, max: undefined, options: undefined, control: 'knob', format: undefined, ...shown(r[0]) } : { hidden: true }; } })),
    ];
  }

  // ------------------------------------------------------------------ Master, MIDI, KDFX mode and the 16 channels
  function masterParams() {
    const out = [], o = (section, group) => ({ section, group });
    out.push(...items(8, [0, 1, [2, 'Drum or KB3 Channel'], [3, 'Velocity Touch'], [4, 'Pressure Touch'], 10, [11, 'Intonation Key'], [5, 'Out A to Mix'], [6, 'Out B to Mix'], [7, 'Out A to FX'], 8, 9], o('master', 'MASTER')), ...items(9, [0, 1].slice(0, PAGES[9].length), o('master', 'MASTER')));
    const digital = PAGES[9].length > 4; // the K2600's nine digital settings; the K2661's page has its two outputs' own names
    const source = digital ? shown(GROUPS[PAGES[9][4][0]][PAGES[9][4][1]]).options : null; // the factory's Master holds a 3 here, which the page has no word for
    if (PAGES[241]) out.push(...all(241, o('master', 'GM')), ...(digital ? [] : items(9, range(2, PAGES[9].length - 2), o('master', 'DIGITAL'))));
    if (digital) out.push(...items(9, [2, [3, 'Digital Out Length'], [4, 'Digital Sample Source', { dynamic: (d) => (source.at(-1)[0] < (d[HEAD + 16] & 3) ? { options: [...source, [3, 'Not set (3)']] } : {}) }], 5, 6, [7, 'AES Out']], o('master', 'DIGITAL')));
    out.push(...items(5, [[0, 'Control Setup'], 1, [2, 'Transpose'], 3, [4, 'Velocity Map'], [5, 'Pressure Map'], [6, 'Program Change'], 7, [8, 'Change Setups']], o('midi', 'TRANSMIT')), ...items(6, [[0, 'Basic Channel'], 1, [2, 'All Notes Off'], [3, 'Program Change Type'], [11, 'Bank Select'], [4, 'Velocity Map'], [5, 'Pressure Map'], 6, 7, [8, 'Local Keyboard Channel'], [9, 'Bend Smooth'], [10, 'Power Mode']], o('midi', 'RECEIVE')));
    out.push(...items(31, [[1, 'FX Control'], [2, 'FX Channel'], 3, [4, 'Wet/Dry'], ...(PAGES[31].length > 5 ? [5, [6, 'Digital Out']] : [])], o('fx', 'EFFECTS')));
    for (let c = 0; c < 16; c++) out.push(...items(7, [0, 1, 3, 2, 4, 5, [6, 'Program Lock'], [7, 'Pan Lock'], [8, 'Volume Lock']], { section: `c${c + 1}`, group: `Channel ${c + 1}`, base: () => HEAD + 0x58 + 16 * c }).map((p, i) => ({ ...p, key: `c${c + 1}.${i}` })));
    return out;
  }

  // ------------------------------------------------------------------ keymaps, one key range at a time, as the unit's page does
  function rangesOf(d, level = levelStart(d, view.level)) {
    const out = [], same = (a, b) => { for (let i = 0; i < 6; i++) if (d[entryAt(level, a) + i] !== d[entryAt(level, b) + i]) return false; return true; };
    for (let k = 0; k < K.KEYS; k++) { if (k && same(k, k - 1)) out.at(-1)[1] = k; else out.push([k, k]); }
    return out;
  }
  const NOTE_NAMES = LISTS.find((l) => l[0] === 'C 0' && l.length === 128), VEL = LISTS[GROUPS[20][2][6]];
  const now = (d) => { const list = rangesOf(d), i = Math.min(view.range, list.length - 1); return { list, i, at: list[i], level: levelStart(d, view.level) }; };
  const everyLevel = (d, f) => { for (let l = levelStart(d, view.level); l <= levelEnd(d, view.level); l++) f(l); };
  /** Split the range shown at a key: the upper half goes a semitone up or down, or it would still be one range. */
  function splitRange(d, key) {
    const { i, at: [, hi] } = now(d);
    everyLevel(d, (l) => { for (let k = key; k <= hi; k++) { const a = entryAt(l, k), t = s16(d, a); put16(d, a, t < 0 ? t + 100 : t - 100); } });
    view.range = i + 1;
  }
  function keymapParams() {
    const o = { section: 'main', group: 'Range' }, first = (d) => entryAt(now(d).level, now(d).at[0]);
    const every = (d, f) => { const [lo, hi] = now(d).at; everyLevel(d, (l) => { for (let k = lo; k <= hi; k++) f(entryAt(l, k)); }); };
    const notes = NOTE_NAMES.map((t, i) => [i, t]);
    /** Move a range's end: what it grows over is replaced, what it leaves goes to its neighbour. */
    const ends = (which) => ({
      get: (d) => now(d).at[which], set: (d, v) => {
        view.was = view.range;
        const { list, i, at: [lo, hi] } = now(d), copy = (to, from) => everyLevel(d, (l) => d.copyWithin(entryAt(l, to), entryAt(l, from), entryAt(l, from) + 6));
        if (which === 0) { v = Math.min(v, hi); if (v < lo) for (let k = v; k < lo; k++) copy(k, lo); else if (i > 0) for (let k = lo; k < v; k++) copy(k, lo - 1); }
        else { v = Math.max(v, lo); if (v > hi) for (let k = hi + 1; k <= v; k++) copy(k, hi); else if (i < list.length - 1) for (let k = v + 1; k <= hi; k++) copy(k, hi + 1); }
        const j = rangesOf(d).findIndex(([a, b]) => a <= (which ? lo : v) && b >= (which ? lo : v)); if (j >= 0) view.range = j;
      },
    });
    const tune = (d) => s16(d, first(d)), coarse = (t) => Math.floor((t + 49) / 100);
    return [
      { key: 'level', ...o, group: 'Velocity', label: 'Show velocity', view: true, relayout: true, control: 'list', options: VEL.map((t, i) => [i, t]), get: (d) => levelStart(d, view.level), set: (_d, v) => { view.level = v; view.range = 0; },
        dynamic: (d) => ({ options: range(0, 8).filter((l) => levelStart(d, l) === l).map((l) => [l, l === levelEnd(d, l) ? VEL[l] : `${VEL[l]} to ${VEL[levelEnd(d, l)]}`]) }) },
      { key: 'cross', ...o, group: 'Velocity', label: 'Highest velocity', control: 'list', relayout: true, options: VEL.map((t, i) => [i, t]), help: 'Lower it to split off the levels above; raise it to take levels over from the next zone.', get: (d) => levelEnd(d, view.level),
        set: (d, v) => { const a = levelStart(d, view.level), e = levelEnd(d, view.level); if (v < a) return; if (v < e) d[22] &= ~(1 << (v + 1)); else for (let l = e + 1; l <= v; l++) { d.copyWithin(entryAt(l, 0), entryAt(a, 0), entryAt(a, 0) + K.TABLE); d[22] |= 1 << l; } if (v > e && v < 7) d[22] &= ~(1 << (v + 1)); } },
      { key: 'range', ...o, label: 'Show key range', view: true, relayout: true, control: 'list', options: [[0, '1']], get: (d) => now(d).i, set: (_d, v) => { view.range = v; }, dynamic: (d) => ({ options: now(d).list.map(([a, b], i) => [i, `${i + 1}: ${NOTE_NAMES[a]} to ${NOTE_NAMES[b]}`]) }) },
      { key: 'lo', ...o, label: 'Lo', control: 'list', relayout: true, options: notes, moves: true, ...ends(0) }, { key: 'hi', ...o, label: 'Hi', control: 'list', relayout: true, options: notes, moves: true, ...ends(1) },
      { key: 'sample', ...o, label: 'Sample', control: 'list', options: objects(T.SAMPLE, range(0, 1000), null, 0), get: (d) => s16(d, first(d) + 3), set: (d, v) => every(d, (a) => put16(d, a + 3, v)), dynamic: (d, ctx) => ({ options: objects(T.SAMPLE, range(0, 1000), ctx, s16(d, first(d) + 3)) }) },
      { key: 'sub', ...o, label: 'Sample root', min: 0, max: 255, input: 'number', help: 'Which of the sample\'s parts plays, from 1.', get: (d) => d[first(d) + 5], set: (d, v) => every(d, (a) => { d[a + 5] = v; }) },
      { key: 'coarse', ...o, label: 'Coarse Tune', min: -120, max: 60, format: (v) => `${v}ST`, get: (d) => coarse(tune(d)), set: (d, v) => { const t = tune(d) + (v - coarse(tune(d))) * 100; every(d, (a) => put16(d, a, t)); } },
      { key: 'fine', ...o, label: 'Fine Tune', min: -49, max: 50, format: (v) => `${v}ct`, get: (d) => tune(d) - coarse(tune(d)) * 100, set: (d, v) => { const t = coarse(tune(d)) * 100 + v; every(d, (a) => put16(d, a, t)); } },
      { key: 'volume', ...o, label: 'Volume Adjust', min: -127, max: 127, format: (v) => `${(v / 2).toFixed(1)}dB`, get: (d) => d[first(d) + 2] << 24 >> 24, set: (d, v) => every(d, (a) => { d[a + 2] = v & 255; }) },
    ];
  }

  return { programParams, setupParams, studioParams, presetParams, effectObjectParams, masterParams, keymapParams, smallParams, setAlgorithm, presetLength, learn, known, objects, nameFor, idText, layer, selector, dspTitle, fitFunctions, FORMATS, PERCENT, inputAt, busAt, busParams, studioOf, algorithmOf, rangesOf, splitRange };
}
