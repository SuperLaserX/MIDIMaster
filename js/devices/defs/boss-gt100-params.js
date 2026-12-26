// The Boss GT-100 family: parameters of the patch and the system settings, built from a unit's own tables (boss-gt100-data.js).
// The patch keeps the unit's addresses: byte n of the data is the byte at address n of the patch, with a few unused places between
// the blocks. docs/devices/boss-gt100.md has the address map and what the OS does with each write.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { gtBase, hidden, once, range, slug } from './boss-gt100-base.js';

/**
 * D: the tables of a unit. spec: { model, live, size, system (its parts), users, presets, patchName(v), chainAt, chainShown, nameSize, spare, systemSpare, hide, hideSystem, refused }
 */
export function gt100Params(D, spec) {
  const CHAIN = spec.chainAt, DIV = D.CHAIN.indexOf('DIVIDER'), CHB = DIV + 1, MIX = DIV + 2;
  /** The divider, the start of channel B and the mixer keep this order. */
  const chainRule = (c) => c.indexOf(DIV) < c.indexOf(CHB) && c.indexOf(CHB) < c.indexOf(MIX);
  const { model, size: SIZE, nameSize } = spec;
  const G = gtBase(D, { ...spec, chainRule }), { LISTS, COUNT, PLACES, PARTS, values, word, textOf, patchAt, systemAt, patchChange, systemChange, builder, patchChoices, patchList, chainOf, validChain, moved, placesFor, cut, inside } = G;

  // ---------------------------------------------------------------- the patch
  const B = builder(patchAt), { byKey } = B, block = (k) => D.BLOCKS.find((b) => b[0] === k), at = (key) => byKey.get(key).offset;
  const inUnitOrder = (options, order) => order.map((v) => options.find(([x]) => x === v)).filter(Boolean);
  const typed = (order) => ({ relayout: true, control: 'list', options: inUnitOrder(LISTS[order.list].map((n, i) => [i, n]), order.order) });

  G.nameParams(B, nameSize, 'INIT PATCH'); G.chainParams(B, (l) => (l === 'CHANNEL B' ? 'Start of channel B' : l));

  const put = (key, section, group, more = {}) => { const [, title, rows] = block(key); rows.forEach((r) => B.row(key, section, group ?? title, r, 0, more[r[5]] ?? more.all ?? {})); };
  put('mst', 'main'); put('out', 'main', 'Output', { 'Output select': { help: 'What the output is connected to. Settings come from (System) can use one for all patches' } });
  put('amp', 'main', 'Output', { 'Amp control': { help: 'Switches the AMP CONTROL jack' } });
  put('comp', 'drive');
  const custom = (key, value) => ({ dynamic: hidden((d) => d[at(key)] === value) }), odCustom = D.ORDERS.od.at(-1), odRows = block('od')[2];
  put('od', 'drive', null, Object.fromEntries(odRows.map((r) => [r[5], r[5] === 'Type' ? typed({ list: r[6], order: D.ORDERS.od }) : /^Custom/.test(r[5]) ? custom('od_type', odCustom) : /^Solo level/.test(r[5]) ? { dynamic: hidden((d) => d[at('od_solo_switch')]) } : r[5] === 'Solo switch' ? { relayout: true } : {}])));
  put('eq', 'drive'); put('ns1', 'drive'); put('ns2', 'drive');

  // preamps, in the patch and in the system settings
  function preamp(into, key, section, group, base) {
    const o = (l) => base + D.PREAMP.find((r) => r[5] === l)[0], amp = D.ORDERS.amp, customAmp = amp.at(-1), speaker = o('Speaker type'), customSpeaker = 9;
    for (const r of D.PREAMP) {
      const l = r[5], own = l === 'Type' ? typed({ list: r[6], order: amp }) : l === 'Speaker type' || l === 'Solo switch' ? { relayout: true }
        : /^Custom/.test(l) ? { dynamic: hidden((d) => d[o('Type')] === customAmp) } : /^(Speaker (size|colour)|Speakers|Cabinet)/.test(l) ? { dynamic: hidden((d) => d[speaker] === customSpeaker) }
          : l === 'Solo level' ? { dynamic: hidden((d) => d[o('Solo switch')]) } : {};
      into.row(key, section, /^Custom/.test(l) ? `${group}: custom type` : /^(Speaker|Mic|Cabinet|Direct)/.test(l) ? `${group}: speaker` : group, r, base, own);
    }
  }
  preamp(B, 'pre_a', 'prea', 'Preamp A', 0x50); preamp(B, 'pre_b', 'preb', 'Preamp B', 0x80);

  // FX1 and FX2: one set of settings for each type
  const FX = [1, 2].map((n) => {
    const key = `fx${n}`, on = n === 1 ? 0xc0 : 0x1cc, kindAt = on + 1, order = D.ORDERS[key], change1 = (o) => (_v, ctx, d) => patchChange(ctx, d, o, 1);
    B.add({ key: `${key}_on`, label: 'On', section: key, group: `FX${n}`, offset: on, min: 0, max: 1, default: 0, options: [[0, 'OFF'], [1, 'ON']], control: 'switch', send: change1(on) });
    B.add({ key: `${key}_type`, label: 'Type', section: key, group: `FX${n}`, offset: kindAt, min: 0, max: order.length - 1, default: n === 1 ? 19 : 20, options: order.map((k) => [k, D.FX_KINDS[k][0]]), control: 'list', relayout: true, send: change1(kindAt) });
    D.FX_KINDS.forEach(([title, ...rest], k) => {
      const base = rest[n - 1], rows = rest[2]; if (base == null) return;
      const o = (l) => base + rows.find((r) => r[5] === l)[0];
      for (const row of rows) {
        const list = Array.isArray(row[6]) ? row[6][n - 1] : row[6], r = [...row.slice(0, 6), list], l = r[5]; if (r[3] == null) r[3] = LISTS[list].length - 1;
        const two = /^(PS|HR)2/.test(l), scale = /^HR(\d) [A-G][bs#]?$/.exec(l);
        const inner = scale ? (d) => d[o(`HR${scale[1]} harmony`)] === 29 && (scale[1] === '1' || d[o('Voice')] > 0) : two ? (d) => d[o('Voice')] > 0 : l === 'Solo level' ? (d) => d[o('Solo switch')] : l === 'Tap time' ? (d) => d[o('Type')] === 1 : () => true;
        B.row(`${key}_${slug(title)}`, key, scale ? `HR${scale[1]} user scale` : title, r, base, {
          ...(k === 5 && l === 'Type' ? { options: inUnitOrder(LISTS[list].map((t, i) => [i, t]), n === 1 ? D.ORDERS.od.filter((v) => v < 21) : D.ORDERS.od2), control: 'list' } : {}),
          ...(/^(Voice|Type|Solo switch|HR\d harmony)$/.test(l) ? { relayout: true } : {}), dynamic: hidden((d) => d[kindAt] === k && inner(d)),
        });
      }
    });
    return { key, on, kindAt, kinds: D.FX_KINDS.map(([t]) => t) };
  });

  const DUAL = [3, 4, 5], dly = (l) => { if (l === 'On') return {}; if (l === 'Type') return { relayout: true }; const kind = (d) => d[at('dly_type')]; return { dynamic: hidden(/^D[12]/.test(l) ? (d) => DUAL.includes(kind(d)) : l === 'Tap time' ? (d) => kind(d) === 1 : /^Mod/.test(l) ? (d) => kind(d) === 9 : /^(Delay time|Feedback|High cut)$/.test(l) ? (d) => !DUAL.includes(kind(d)) : () => true) }; };
  put('dly', 'space', null, Object.fromEntries(block('dly')[2].map((r) => [r[5], dly(r[5])])));
  put('cho', 'space'); put('rev', 'space', null, { Type: { relayout: true }, 'Spring sens': { dynamic: hidden((d) => d[at('rev_type')] === 5) } });

  // the pedal FX plays what the function of the EXP pedal says
  put('pfx', 'pedal', 'Pedal FX', { On: { help: 'Pedal bend or wah: the function of the EXP pedal chooses (Pedals)' } }); put('pb', 'pedal'); put('wah', 'pedal'); put('fv', 'pedal');
  const dual = (l) => (l === 'Mode' ? { relayout: true } : l === 'CH select' ? { dynamic: hidden((d) => !d[at('div_mode')]), label: 'Channel', help: 'The channel that sounds' } : { dynamic: hidden((d) => d[at('div_mode')]) });
  put('div', 'route', null, Object.fromEntries(block('div')[2].map((r) => [r[5], dual(r[5])]))); put('mix', 'route', null, { Spread: { help: 'Widens the sound' } }); put('sr', 'route');
  put('acc', 'accel', 'ACCEL', { all: { relayout: true } });
  ['sb', 'lb', 'rm', 'tw', 'wp', 'fb'].forEach((k, i) => put(k, 'accel', null, { all: { dynamic: hidden((d) => d[at('acc_type')] === i) } }));
  put('man', 'pedals', null, { all: { control: 'list' } });
  for (const k of ['ctl', 'esw', 'sc1', 'sc2']) put(k, 'pedals', null, { Function: { control: 'list' } });
  for (const k of ['exp', 'sex']) put(k, 'pedals', null, { Function: { control: 'list' } });
  put('asc', 'pedals', 'Input and LEDs', { 'Input sensitivity': { help: 'For the assign source INPUT LEVEL' } });

  // ---------------------------------------------------------------- control assignments
  const rowAt = new Map(); // offset -> row, for the values of a target
  for (const [, , rows] of D.BLOCKS) for (const r of rows) rowAt.set(r[0], r);
  for (const base of [0x50, 0x80]) for (const r of D.PREAMP) rowAt.set(base + r[0], r);
  FX.forEach((f, n) => { rowAt.set(f.on, [f.on, 1, 0, 1, 0, 'On', LISTS.findIndex((l) => l.join() === 'OFF,ON')]); for (const [, a, b, rows] of D.FX_KINDS) for (const r of rows) { const base = n ? b : a, list = Array.isArray(r[6]) ? r[6][n] : r[6]; if (base != null) rowAt.set(base + r[0], [...r.slice(0, 3), r[3] ?? LISTS[list].length - 1, r[4], r[5], list]); } });
  const T = G.targets(rowAt), { TARGETS, CATEGORIES } = T, assignAt = (n) => 0x430 + 32 * n;
  const fitAssigns = G.assigns(B, T, { at: range(8).map(assignAt), sources: { continuous: [0, 4, 7, 8, 9], internal: 7, wave: 8 } });

  // ---------------------------------------------------------------- the patch as a whole
  const NAMES_AT = 0x540, NAME_LEN = 12, KNOWN = new Uint8Array(SIZE);
  for (const p of B.PARAMS) if (!p.get || p.size === 2) KNOWN.fill(1, p.offset, p.offset + (p.size ?? 1));
  KNOWN.fill(1, CHAIN, CHAIN + PLACES); KNOWN.fill(1, NAMES_AT, NAMES_AT + NAME_LEN * D.SETTING_NAMES.length);
  for (const [o] of spec.spare) KNOWN[o] = 1;
  const blank = once(() => {
    const d = new Uint8Array(SIZE); d.fill(32, NAMES_AT, NAMES_AT + NAME_LEN * D.SETTING_NAMES.length); d.set(D.CHAIN_ORDER, CHAIN); for (const [o, v] of spec.spare) d[o] = v;
    for (const p of B.PARAMS) if (p.default !== undefined && !/^(chain_|as\d_(group|target)$)/.test(p.key)) writeParam(d, p, p.default);
    range(8).forEach((n) => word(assignAt(n) + 1).set(d, D.ASSIGN.find((r) => r[5] === 'Target')[4]));
    return d;
  });
  /** Any bytes as a patch the unit takes: every value inside its range, the chain whole. */
  function fit(src) {
    const d = Uint8Array.from({ length: SIZE }, (_, i) => (KNOWN[i] ? src[i] ?? 0 : 0)); d.set(chainOf(d), CHAIN);
    for (const p of B.PARAMS) if (p.min !== undefined && !p.key.startsWith('chain_') && !/_group$/.test(p.key)) { const v = p.get ? p.get(d) : d[p.offset]; if (v < p.min || v > p.max) { if (/_target$/.test(p.key)) p.set(d, 0); else writeParam(d, p, v < p.min ? p.min : p.max); } }
    fitAssigns(d); allowed(d, B.PARAMS);
    for (let i = NAMES_AT; i < NAMES_AT + NAME_LEN * D.SETTING_NAMES.length; i++) if (d[i] < 32 || d[i] > 125) d[i] = 32;
    for (const [o, v] of spec.spare) if (v === 24) d[o] = v;
    return d;
  }
  const PATCH_CUTS = cut(KNOWN, inside([[CHAIN, PLACES], ...B.PARAMS.filter((p) => p.size === 2).map((p) => [p.offset, 2])]));

  // ---------------------------------------------------------------- system settings, MIDI, program map
  const S = builder(systemAt), [, midi] = PARTS, WHERE = { lcd: 'play', play: 'play', range: 'play', tun: 'tuner', met: 'tuner', pref: 'out', usb: 'usb', off: 'play', io: 'out', loop: 'tuner', knob: 'knobs', g2m: 'midi', fav: 'play' };
  const sysHelp = { 'Current number pedal': 'What pressing the pedal of the patch in use does', 'Bank change': 'WAIT: the patch changes with the number pedal' };
  for (const [key, title, rows] of D.SYSTEM) for (const r of rows) {
    const patchNo = key === 'range' || key === 'fav';
    S.row(key, WHERE[key] ?? 'pedals', key === 'io' ? 'Output' : title, r, 0, { ...(sysHelp[r[5]] ? { help: sysHelp[r[5]] } : {}), ...(patchNo ? { ...patchList, control: 'list', max: COUNT - 1 } : {}), ...(key === 'knob' || r[5] === 'Function' ? { control: 'list' } : {}) });
  }
  D.SYSTEM_PREAMPS.forEach((base, i) => { const n = (i >> 1) + 1, c = 'AB'[i % 2]; preamp(S, `sys${n}${c.toLowerCase()}`, `amp${n}`, `System ${n}, preamp ${c}`, base); });
  for (const [key, title, rows] of D.MIDI) for (const r of rows) S.row(key, 'midi', title, r, midi.offset, r[5] === 'Program changes choose' ? { help: 'FIX: patches in their order. PROG: the program map' } : {});
  G.mapParams(S, midi);
  const SYSTEM_SIZE = PARTS.reduce((n, p) => n + p.size, 0), SYSTEM_KNOWN = new Uint8Array(SYSTEM_SIZE);
  for (const p of S.PARAMS) SYSTEM_KNOWN.fill(1, p.offset, p.offset + (p.size ?? 1));
  for (const [o] of spec.systemSpare) SYSTEM_KNOWN[o] = 1;
  const SYSTEM_CUTS = G.systemCuts(SYSTEM_KNOWN, S.PARAMS.filter((p) => p.size === 2).map((p) => [p.offset, 2]));
  const PAIRS = [['play_bank_range_from', 'play_bank_range_to'], ['range_patch_range_from', 'range_patch_range_to']].map((l) => l.map((k) => S.byKey.get(k)));
  PAIRS.forEach(G.pair); // the unit keeps the lower end at or below the upper one
  /** Any bytes as system settings the unit takes. */
  function fitSystem(src) {
    const d = Uint8Array.from({ length: SYSTEM_SIZE }, (_, i) => (SYSTEM_KNOWN[i] ? src[i] ?? 0 : 0));
    for (const p of S.PARAMS) { const v = readParam(d, p); if (v < p.min || v > p.max) writeParam(d, p, v < p.min ? p.min : p.max); }
    for (const [a, b] of PAIRS) if (readParam(d, a) > readParam(d, b)) writeParam(d, a, readParam(d, b));
    allowed(d, S.PARAMS); return d;
  }
  const initSystem = once(() => { const d = new Uint8Array(SYSTEM_SIZE); for (const [o, v] of spec.systemSpare) d[o] = v; for (const p of S.PARAMS) writeParam(d, p, p.default); return d; });

  /** A value that this unit refuses becomes the default. */
  function allowed(d, params) { for (const p of params) if (p.refused?.includes(readParam(d, p))) writeParam(d, p, p.default); }
  // what a sister of the GT-100 stores but does not have, and the values it refuses
  for (const [l, hide] of [[B.PARAMS, spec.hide], [S.PARAMS, spec.hideSystem]]) for (const p of l) if (hide?.test(p.key)) { p.hidden = true; p.generator = false; delete p.dynamic; }
  for (const [re, no] of spec.refused ?? []) for (const p of [...B.PARAMS, ...S.PARAMS]) if (re.test(p.key)) { p.options = p.options.filter(([v]) => !no.includes(v)); p.refused = no; }

  const section = (key, label) => ({ key, label });
  return {
    MODEL: model, SIZE, PARAMS: B.PARAMS, byKey, KNOWN, CUTS: PATCH_CUTS, blank, fit, change: patchChange, values, textOf, LISTS, FX,
    SECTIONS: [section('main', 'Patch'), section('chain', 'Chain'), section('drive', 'Drive'), section('prea', 'Preamp A'), section('preb', 'Preamp B'), section('fx1', 'FX1'), section('fx2', 'FX2'), section('space', 'Delay, reverb'), section('route', 'Divider, mixer'), section('pedal', 'Pedal FX'), section('accel', 'ACCEL'), section('pedals', 'Pedals'), section('assign1', 'Assign 1-4'), section('assign2', 'Assign 5-8'), section('names', 'Setting names')],
    CHAIN, PLACES, chainOf, chainShown: (d) => G.shownOf(chainOf(d)), validChain, moved, placesFor, TARGETS, CATEGORIES, assignAt, NAMES_AT, NAME_LEN, patchChoices,
    SYSTEM_SIZE, SYSTEM_PARTS: PARTS, SYSTEM_PARAMS: S.PARAMS, SYSTEM_KNOWN, SYSTEM_CUTS, initSystem, fitSystem, systemAt, systemChange,
    SYSTEM_SECTIONS: [section('out', 'Output'), section('play', 'Play'), section('pedals', 'Pedals'), section('knobs', 'Knobs'), section('tuner', 'Tuner, loop'), section('amp1', 'System preamp 1'), section('amp2', 'System preamp 2'), section('amp3', 'System preamp 3'), section('usb', 'USB audio'), section('midi', 'MIDI'), ...range(4).map((i) => section(`map${i}`, `Program map ${i}`))],
    read: (d, key) => readParam(d, byKey.get(key)),
  };
}
