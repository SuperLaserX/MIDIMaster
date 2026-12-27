// The Boss GT-10: parameters of the patch, the quick settings and the system settings, built from the unit's own tables
// (boss-gt10-data.js) on boss-gt100-base.js. The patch keeps the unit's addresses: byte n of the data is the byte at address n of the
// patch, with a few unused places between the blocks. docs/devices/boss-gt10.md has the address map.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { gtBase, hidden, once, range, slug } from './boss-gt100-base.js';

/** spec: { model, live, size, system (its parts), users, presets, patchName(v), chainAt, nameSize } */
export function gt10Params(D, spec) {
  const { model, size: SIZE, chainAt: CHAIN } = spec, G = gtBase({ ...D, REFUSED: [] }, spec);
  const { LISTS, COUNT, PARTS, values, word, textOf, patchAt, systemAt, patchChange, systemChange, builder, patchChoices, patchList, cut, inside } = G;
  const at = (key) => B.byKey.get(key).offset, when = (test) => ({ dynamic: hidden(test) }), ON = LISTS.findIndex((l) => l.join() === 'OFF,ON');

  // ---------------------------------------------------------------- the chain
  // The unit keeps 18 bytes: an element, with 40h added in channel B between the divider and the mixer. Here the same as 19 places,
  // where CHANNEL B says that the elements after it are in that channel.
  const PLACES = D.CHAIN_ORDER.length, [AMP_A, AMP_B, DIV, MIX, CHB] = ['PREAMP A', 'PREAMP B', 'DIVIDER', 'MIXER', 'CHANNEL B'].map((l) => D.CHAIN.indexOf(l)), BOTH = 64, ELEMENTS = range(D.CHAIN.length);
  const plain = (x) => x & 63, between = (c, x) => { const i = c.indexOf(x); return i > c.indexOf(DIV) && i < c.indexOf(MIX); };
  /** What the unit takes: every element once, the preamps in their channels, nothing of channel B outside. */
  const validChain = (c) => c.length === PLACES && new Set(c.map(plain)).size === PLACES && c.every((x) => plain(x) < PLACES && (x & ~127) === 0 && (x < BOTH || between(c, x)))
    && c.indexOf(DIV) >= 0 && c.indexOf(DIV) < c.indexOf(MIX) && between(c, AMP_A) && between(c, AMP_B + BOTH);
  const chainOf = (d) => { const c = Array.from(d.slice(CHAIN, CHAIN + PLACES)); return validChain(c) ? c : [...D.CHAIN_ORDER]; };
  const toPlaces = (c) => { const a = c.indexOf(DIV) + 1, z = c.indexOf(MIX), mid = c.slice(a, z); return [...c.slice(0, a), ...mid.filter((x) => x < BOTH), CHB, ...mid.filter((x) => x >= BOTH).map(plain), ...c.slice(z)]; };
  const toBytes = (l) => { const b = l.indexOf(CHB), z = l.indexOf(MIX), a = l.indexOf(DIV); return a < b && b < z ? l.flatMap((x, i) => (i === b ? [] : [i > b && i < z ? x + BOTH : x])) : null; };
  const put1 = (c, e, to) => { const l = toPlaces(c).filter((x) => x !== e); l.splice(to, 0, e); const n = toBytes(l); return n && validChain(n) ? n : null; };
  const moved = (c, e, to) => put1(c, e, to) ?? c, placesFor = (c, e) => range(ELEMENTS.length).filter((i) => put1(c, e, i)), chainShown = (d) => toPlaces(chainOf(d));

  // ---------------------------------------------------------------- the patch
  const B = builder(patchAt), { byKey } = B, block = (k) => D.BLOCKS.find((b) => b[0] === k);
  G.nameParams(B, spec.nameSize, 'INIT PATCH');
  ELEMENTS.forEach((e) => B.add({
    key: `chain_${slug(D.CHAIN[e])}`, label: e === CHB ? 'Start of channel B' : D.CHAIN[e], section: 'chain', group: 'Place', offset: CHAIN, min: 0, max: ELEMENTS.length - 1, default: toPlaces(D.CHAIN_ORDER).indexOf(e), control: 'list', relayout: true, generator: false,
    options: ELEMENTS.map((i) => [i, String(i + 1)]), get: (d) => chainShown(d).indexOf(e), set: (d, v) => { d.set(moved(chainOf(d), e, v), CHAIN); },
    dynamic: (d) => { const l = chainShown(d), i0 = l.indexOf(e); return { options: placesFor(chainOf(d), e).map((i) => [i, i === i0 ? `${i + 1}` : `${i + 1} (${i < i0 ? 'before' : 'after'} ${D.CHAIN[l[i]]})`]) }; },
    send: (_v, ctx, d) => patchChange(ctx, d, CHAIN, PLACES),
  }));
  const put = (key, section, group, more = {}) => { const [, title, rows] = block(key); rows.forEach((r) => B.row(key, section, group ?? title, r, 0, (typeof more === 'function' ? more(r[5]) : more[r[5]]) ?? {})); };
  put('cat', 'main', 'Patch', { Category: { control: 'list', help: 'The group in the category search. The names of USER 1-10 are on the System page' } });
  put('mst', 'main'); put('out', 'main', 'Output', { 'Output select': { help: 'What the output is connected to. The unit uses it when the mode of OUTPUT SELECT is Patch' } });
  put('amp', 'main', 'Output', { 'Amp control': { help: 'Switches the AMP CONTROL jack' } }); put('asc', 'pedals', 'Input', { 'Input sensitivity': { help: 'For the assign source INPUT LEVEL' } });
  put('comp', 'drive', null, (l) => (l === 'Type' ? { relayout: true } : /^(Sustain|Attack)$/.test(l) ? when((d) => !d[at('comp_type')]) : /^(Threshold|Release)$/.test(l) ? when((d) => d[at('comp_type')]) : null));
  const odCustom = 25; put('od', 'drive', null, (l) => (l === 'Type' ? { relayout: true, control: 'list' } : l === 'Solo switch' ? { relayout: true } : /^Custom/.test(l) ? when((d) => d[at('od_type')] === odCustom) : l === 'Solo level' ? when((d) => d[at('od_solo_switch')]) : null));
  put('eq', 'drive'); put('ns1', 'drive'); put('ns2', 'drive');

  // preamps, in the patch and in the system settings: one switch, two sets of settings
  function preamp(into, key, section, group, base) {
    const o = (l) => base + D.PREAMP.find((r) => r[5] === l)[0], type = o('Type'), speaker = o('Speaker type'), solo = o('Solo switch');
    for (const r of D.PREAMP) {
      const l = r[5], own = l === 'Type' ? { relayout: true, control: 'list', options: LISTS[r[6]].map((t, i) => [i, t]), format: undefined, parse: undefined } : l === 'Speaker type' || l === 'Solo switch' ? { relayout: true }
        : /^Custom/.test(l) ? when((d) => d[type] === 39) : /^(Speaker (size|colour)|Speakers|Cabinet)/.test(l) ? when((d) => d[speaker] === 9) : l === 'Solo level' ? when((d) => d[solo]) : {};
      into.row(key, section, /^Custom/.test(l) ? `${group}: custom type` : /^(Speaker|Mic|Cabinet|Direct)/.test(l) ? `${group}: speaker` : group, r, base, own);
    }
  }
  put('pre_a', 'route', 'Preamp channels', { On: { label: 'Preamps on' } });
  put('div', 'route', null, (l) => (l === 'Mode' ? { relayout: true } : when((d) => (l === 'CH select' ? d[at('div_mode')] === 0 : l === 'Channel delay' ? [1, 2].includes(d[at('div_mode')]) : d[at('div_mode')] === 3))));
  preamp(B, 'pre_a', 'prea', 'Preamp A', 0x90); preamp(B, 'pre_b', 'preb', 'Preamp B', 0xb0);

  // FX1 and FX2: one set of settings for each type
  const FX = [0x100, 0x300].map((on, n) => {
    const key = `fx${n + 1}`, kindAt = on + 1, send = (o) => (_v, ctx, d) => patchChange(ctx, d, o, 1), title1 = `FX${n + 1}`;
    B.add({ key: `${key}_on`, label: 'On', section: key, group: title1, offset: on, min: 0, max: 1, default: 0, options: [[0, 'OFF'], [1, 'ON']], control: 'switch', send: send(on) });
    B.add({ key: `${key}_type`, label: 'Type', section: key, group: title1, offset: kindAt, min: 0, max: D.FX_KINDS.length - 1, default: D.FX_FIRST[n], options: D.FX_KINDS.map(([t], k) => [k, t]), control: 'list', relayout: true, send: send(kindAt) });
    D.FX_KINDS.forEach(([title, ...rest], k) => {
      const base = rest[n], rows = rest[2], o = (l) => base + rows.find((r) => r[5] === l)[0];
      for (const r of rows) {
        const l = r[5], scale = /^HR(\d) [A-G][b#]?$/.exec(l), step = /^Phrase ([A-G][b#]?) step (\d+)$/.exec(l);
        // the settings the unit leaves out for a voice, a mode or a wave
        const inner = scale ? (d) => d[o(`HR${scale[1]} harmony`)] === 29 && (scale[1] === '1' || d[o('Voice')] > 0) : step ? (d) => d[o('Phrase')] === 30 : /^(PS|HR)2/.test(l) ? (d) => d[o('Voice')] > 0
          : title === 'FEEDBACKER' && !/^(Mode|Feedback level)$/.test(l) ? (d) => !d[o('Mode')] : title === 'HUMANIZER' && l === 'Sens' ? (d) => d[o('Mode')] === 0 : title === 'HUMANIZER' && /^(Vowel|Manual)/.test(l) ? (d) => d[o('Mode')] < 2
            : title === 'GUITAR SYNTH' && /^(Chromatic|Octave shift|PWM)/.test(l) ? (d) => d[o('Wave')] < 2 : () => true;
        B.row(`${key}_${slug(title)}`, key, scale ? `HR${scale[1]} user scale` : step ? `User phrase, playing ${step[1]}` : title, r, base, {
          ...(l === 'Hold' ? { help: 'The unit does not store it in a patch' } : {}), ...(step ? { label: `Step ${step[2]}`, control: 'list', generator: false, options: [...values([0, 1, 0, 48, 24, l, `s${r[6].slice(1)}`]).options, [49, 'Pause'], [50, 'End']] } : {}),
          ...(/^(Voice|Mode|Wave|Phrase|HR\d harmony)$/.test(l) ? { relayout: true } : {}), dynamic: hidden((d) => d[kindAt] === k && inner(d)),
        });
      }
    });
    return { key, on, kindAt, kinds: D.FX_KINDS.map(([t]) => t) };
  });

  const DUAL = [3, 4, 5], dly = (l) => { const kind = (d) => d[at('dly_type')]; return l === 'On' ? {} : l === 'Type' ? { relayout: true } : when(/^D[12]/.test(l) ? (d) => DUAL.includes(kind(d)) : l === 'Tap time' ? (d) => kind(d) === 1 : /^Warp/.test(l) ? (d) => kind(d) === 9 : /^Mod/.test(l) ? (d) => kind(d) === 10 : /^(Delay time|Feedback|High cut)$/.test(l) ? (d) => !DUAL.includes(kind(d)) : () => true); };
  put('dly', 'space', null, dly); put('cho', 'space'); put('rev', 'space', null, { Type: { relayout: true }, 'Spring sens': when((d) => d[at('rev_type')] === 5) });
  put('pfx', 'pedal', 'Pedal FX', { On: { help: 'Pedal bend or wah: the function of the EXP1 pedal chooses (Pedals)' } }); put('pb', 'pedal'); put('fv', 'pedal'); put('sr', 'route');
  put('wah', 'pedal', null, (l) => (l === 'Type' ? { relayout: true } : /^Custom/.test(l) ? when((d) => d[at('wah_type')] === 6) : null)); put('fun', 'pedals', null, () => ({ control: 'list' }));

  // ---------------------------------------------------------------- control assignments
  const rowAt = new Map(); // offset -> row, for the values of a target
  for (const [, , rows] of D.BLOCKS) for (const r of rows) rowAt.set(r[0], r);
  for (const base of [0x90, 0xb0]) for (const r of D.PREAMP) rowAt.set(base + r[0], r);
  FX.forEach((f, n) => { rowAt.set(f.on, [f.on, 1, 0, 1, 0, 'On', ON]); rowAt.set(f.kindAt, [f.kindAt, 1, 0, D.FX_KINDS.length - 1, 0, 'Type', LISTS.findIndex((l) => l[0] === D.FX_KINDS[0][0])]); for (const [, a, b, rows] of D.FX_KINDS) for (const r of rows) rowAt.set((n ? b : a) + r[0], r); });
  const T = G.targets(rowAt), { TARGETS, CATEGORIES } = T, assignAt = (n) => 0x5a0 + 16 * n;
  const fitAssigns = G.assigns(B, T, { at: range(8).map(assignAt), sources: { continuous: [0, 4, 7, 8, 9], internal: 7, wave: 8 } });

  // ---------------------------------------------------------------- the patch as a whole
  const KNOWN = new Uint8Array(SIZE), isChain = (p) => p.key.startsWith('chain_');
  for (const p of B.PARAMS) if (!isChain(p) && (!p.get || p.size === 2)) KNOWN.fill(1, p.offset, p.offset + (p.size ?? 1));
  KNOWN.fill(1, CHAIN, CHAIN + PLACES); for (const [o] of D.SPARE) KNOWN[o] = 1;
  const blank = once(() => {
    const d = new Uint8Array(SIZE); d.set(D.CHAIN_ORDER, CHAIN); for (const [o, v] of D.SPARE) d[o] = v;
    for (const p of B.PARAMS) if (p.default !== undefined && !isChain(p) && !/^as\d_(group|target)$/.test(p.key)) writeParam(d, p, p.default);
    range(8).forEach((n) => word(assignAt(n) + 1).set(d, D.ASSIGN.find((r) => r[5] === 'Target')[4]));
    return d;
  });
  /** Any bytes as a patch the unit takes: every value inside its range, the chain whole. */
  function fit(src) {
    const d = Uint8Array.from({ length: SIZE }, (_, i) => (KNOWN[i] ? src[i] ?? 0 : 0)); d.set(chainOf(d), CHAIN);
    for (const p of B.PARAMS) if (p.min !== undefined && !isChain(p) && !/_group$/.test(p.key)) { const v = p.get ? p.get(d) : d[p.offset]; if (v < p.min || v > p.max) { if (/_target$/.test(p.key)) p.set(d, 0); else writeParam(d, p, v < p.min ? p.min : p.max); } }
    fitAssigns(d); return d;
  }
  /** A patch as the unit stores it: the holds of the FX do not go into a memory. */
  const HOLDS = B.PARAMS.filter((p) => /^fx\d_.*_hold$/.test(p.key)).map((p) => p.offset), stored = (src) => { const d = fit(src); for (const o of HOLDS) d[o] = 0; return d; };
  const PATCH_CUTS = cut(KNOWN, inside([[CHAIN, PLACES], ...B.PARAMS.filter((p) => p.size === 2).map((p) => [p.offset, 2])]));

  // ---------------------------------------------------------------- quick settings
  // Ten user memories, each with one setting of every effect in the places of a patch (FX in those of FX1, the preamp in those of
  // channel A) and 50 names behind them. No setting has a message of its own: the unit writes 98 KB for each, so a memory goes whole.
  const QUICK_NAME = 12, QUICK_NAMES = 50, QUICK_SIZE = SIZE + QUICK_NAME * QUICK_NAMES;
  const isQuick = (p) => /^(comp|od|eq|pre_a|fx1|dly|cho|rev|wah|pb|sr|as1)_/.test(p.key) && !/^(comp|od|eq|pre_a|fx1|dly|cho|rev|sr)_on$|^fx1_.*_hold$/.test(p.key);
  const QUICK_PARAMS = B.PARAMS.filter(isQuick).map(({ send: _s, ...p }) => ({ ...p, generator: false, ...(p.key.startsWith('sr_') ? { section: 'pedal' } : {}), ...(/^pre_a_/.test(p.key) ? { group: p.group.replace('Preamp A', 'Preamp') } : p.key === 'fx1_type' ? { group: 'FX', label: 'Show the settings of' } : {}) }));
  const QUICK_KNOWN = new Uint8Array(QUICK_SIZE).fill(1); QUICK_KNOWN.set(KNOWN); QUICK_KNOWN.fill(0, SIZE + 40 * QUICK_NAME, SIZE + 43 * QUICK_NAME); // (names 40 to 42 are no effect's)
  const named = (i) => D.QUICK_NAMES.some(([, n]) => n === Math.floor((i - SIZE) / QUICK_NAME));
  const fitQuick = (src) => { const d = new Uint8Array(QUICK_SIZE); d.set(stored(src.slice(0, SIZE))); for (let i = SIZE; i < QUICK_SIZE; i++) d[i] = !QUICK_KNOWN[i] ? 0 : !named(i) ? src[i] & 127 : src[i] >= 32 && src[i] <= 125 ? src[i] : 32; return d; };
  const blankQuick = once(() => { const d = Uint8Array.from({ length: QUICK_SIZE }, (_, i) => (i >= SIZE && named(i) ? 32 : 0)); d.set(blank()); return d; });
  const QUICK_CUTS = [...PATCH_CUTS, ...cut(QUICK_KNOWN.slice(SIZE), new Set()).map(([o, n]) => [SIZE + o, n])];

  // ---------------------------------------------------------------- system settings, MIDI, program map
  const S = builder(systemAt), [, amps, midi] = PARTS, WHERE = { lcd: 'play', play: 'play', tun: 'tuner', io: 'out', geq: 'out', usb: 'out', loop: 'tuner', knob: 'play', man: 'manual' };
  const HELP = { 'Current number pedal': 'What pressing the pedal of the patch in use does', 'Bank change': 'WAIT: the patch changes with the number pedal', 'Preamp settings': 'PATCH: each patch has its own preamps. SYSTEM 1-3: every patch uses these system preamps', 'Driver mode': 'ADVANCED uses USB for MIDI. After the next power on, the MIDI connectors take no messages', 'Monitor command': 'Lets the computer switch the direct monitor' };
  for (const [key, title, rows] of D.SYSTEM) for (const r of rows) {
    const list = key === 'knob' ? { options: LISTS[r[6]].map((t, i) => [i, t]) } : {}, onOff = /^(Min|Max)$/.test(r[5]) && r[6] === ON;
    S.row(key, WHERE[key] ?? 'pedals', title, r, 0, { ...(HELP[r[5]] ? { help: HELP[r[5]] } : {}), ...(key === 'knob' || key === 'man' || r[5] === 'Function' ? { control: 'list', ...list } : {}), ...(onOff ? { control: 'list' } : {}) });
  }
  D.SYSTEM_PREAMPS.forEach((address, i) => { const n = (i >> 1) + 1, c = 'AB'[i % 2]; preamp(S, `sys${n}${c.toLowerCase()}`, `amp${n}`, `System ${n}, preamp ${c}`, amps.offset + address - amps.address); });
  for (const [key, title, rows] of D.MIDI) for (const r of rows) S.row(key, 'midi', title, r, midi.offset, r[5] === 'Program changes choose' ? { help: 'FIX: patches in their order. PROG: the program map' } : key === 'send' ? { control: 'list' } : {});
  G.mapParams(S, midi);
  const SYSTEM_SIZE = PARTS.reduce((n, p) => n + p.size, 0), SYSTEM_KNOWN = new Uint8Array(SYSTEM_SIZE), CATEGORY = { at: 0x100, length: 8, count: 10 }, catEnd = CATEGORY.at + CATEGORY.length * CATEGORY.count;
  for (const p of S.PARAMS) SYSTEM_KNOWN.fill(1, p.offset, p.offset + (p.size ?? 1));
  for (const [o] of D.SYSTEM_SPARE) SYSTEM_KNOWN[o] = 1; SYSTEM_KNOWN.fill(1, CATEGORY.at, catEnd);
  const SYSTEM_CUTS = G.systemCuts(SYSTEM_KNOWN, S.PARAMS.filter((p) => p.size === 2).map((p) => [p.offset, 2]));
  const PAIR = ['play_bank_range_from', 'play_bank_range_to'].map((k) => S.byKey.get(k)); G.pair(PAIR); // the unit keeps the first bank at or below the last one
  /** Any bytes as system settings the unit takes. */
  function fitSystem(src) {
    const d = Uint8Array.from({ length: SYSTEM_SIZE }, (_, i) => (SYSTEM_KNOWN[i] ? src[i] ?? 0 : 0));
    for (const p of S.PARAMS) G.clampTo(d, p);
    d[0x63] = 0; // the unit takes no other value here
    if (readParam(d, PAIR[0]) > readParam(d, PAIR[1])) writeParam(d, PAIR[0], readParam(d, PAIR[1]));
    for (let i = CATEGORY.at; i < catEnd; i++) if (d[i] < 32 || d[i] > 125) d[i] = 32;
    return d;
  }
  const initSystem = once(() => { const d = new Uint8Array(SYSTEM_SIZE); for (const [o, v] of D.SYSTEM_SPARE) d[o] = v; for (const p of S.PARAMS) writeParam(d, p, p.default); range(CATEGORY.count).forEach((i) => d.set([...`USER ${i + 1}`.padEnd(CATEGORY.length)].map((c) => c.charCodeAt(0)), CATEGORY.at + CATEGORY.length * i)); return d; });

  const section = (key, label) => ({ key, label });
  return {
    MODEL: model, SIZE, PARAMS: B.PARAMS, byKey, KNOWN, CUTS: PATCH_CUTS, blank, fit, stored, change: patchChange, values, textOf, LISTS, FX,
    SECTIONS: [section('main', 'Patch'), section('chain', 'Chain'), section('drive', 'Drive'), section('route', 'Preamp channels, send'), section('prea', 'Preamp A'), section('preb', 'Preamp B'), section('fx1', 'FX1'), section('fx2', 'FX2'), section('space', 'Delay, reverb'), section('pedal', 'Pedal FX'), section('pedals', 'Pedals'), section('assign1', 'Assign 1-4'), section('assign2', 'Assign 5-8')],
    CHAIN, PLACES, chainOf, chainShown, validChain, moved, placesFor, TARGETS, CATEGORIES, assignAt, patchChoices,
    QUICK_SIZE, QUICK_NAME, QUICK_PARAMS, QUICK_KNOWN, QUICK_CUTS, fitQuick, blankQuick,
    QUICK_SECTIONS: [section('drive', 'Drive'), section('prea', 'Preamp'), section('fx1', 'FX'), section('space', 'Delay, reverb'), section('pedal', 'Pedal FX, send'), section('assign1', 'Assign'), section('names', 'Names')],
    SYSTEM_SIZE, SYSTEM_PARTS: PARTS, SYSTEM_PARAMS: S.PARAMS, SYSTEM_KNOWN, SYSTEM_CUTS, initSystem, fitSystem, systemAt, systemChange, CATEGORY, COUNT,
    SYSTEM_SECTIONS: [section('out', 'Output, USB'), section('play', 'Play'), section('manual', 'Manual mode'), section('pedals', 'Pedals'), section('tuner', 'Tuner, loop'), section('amp1', 'System preamp 1'), section('amp2', 'System preamp 2'), section('amp3', 'System preamp 3'), section('names', 'Category names'), section('midi', 'MIDI'), ...range(4).map((i) => section(`map${i}`, `Program map ${i}`))],
    read: (d, key) => readParam(d, byKey.get(key)),
  };
}
