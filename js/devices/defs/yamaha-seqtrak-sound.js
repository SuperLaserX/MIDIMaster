// Yamaha SEQTRAK (2.00.2): the sounds of its tracks: drum and synth sounds of eight elements, the DX sound of four
// operators, the sampler with its seven pads. docs/devices/yamaha-seqtrak.md.

import { charRange } from '../generic/namefield.js';
import { algorithmCard, algorithmGallery } from './yamaha-dx-draw.js';
import { ALGORITHMS } from './yamaha-reface-dx-voice.js';
import * as C from './yamaha-seqtrak-common.js';
import * as P from './yamaha-seqtrak-params.js';
import { SAMPLE_NAMES, WAVE_NAMES } from './yamaha-seqtrak-waves.js';

export const THRU = P.typesOf('insert')[0][0], LPHP = P.typesOf('lphp')[0][0];
const b = (kind, hi, n) => C.at(kind, hi, n * 16);
const each = (n, f) => Array.from({ length: n }, (_, i) => f(i));

// ------------------------------------------------------------------ settings that every sound has
function commonParams(kind) {
  const head = b(kind, 0x31, 0), at = b(kind, 0x31, 1), dx = kind === 'dx';
  const subs = (d) => ({ options: (C.CATEGORIES[d[head + 102]] ?? C.CATEGORIES[1])[1].map((l, i) => [i, l]) });
  const params = [
    ...(kind === 'sampler' ? [] : P.blockParams('head', head, 'h', { section: 'sound', only: (lo) => lo !== 101 || !dx }).map((p) => (p.lo === 103 ? { ...p, dynamic: subs } : p.lo === 102 ? { ...p, readOnly: true, help: 'Set by the sound: drum, synth or DX.' } : { ...p, readOnly: true, help: 'Which elements the unit uses, set by the sound.' }))),
    ...P.blockParams('common', at, 'c', { section: 'sound', only: (lo) => (lo === 0 ? kind === 'awm' : !dx || ![43, 48, 49, 50, 51, 52].includes(lo)) }).map((p) => (kind === 'sampler' && p.lo === 35 ? { ...p, options: p.options.slice(0, 2) } : p.lo === 0 ? { ...p, help: 'Synth sounds only.', dynamic: (d) => (d[head + 102] === 0 ? { hidden: true } : {}) } : p)),
    ...(dx ? P.blockParams('dxCommon', at, 'x', { section: 'sound', block: 'dxCommon' }) : []),
    ...P.effectParams('insert', b(kind, 0x31, 2), 'ia', 'Insertion effect', 'effects', { side: true }),
    ...insertTail(kind),
    ...P.effectParams('lphp', b(kind, 0x31, 3), 'ib', 'LP / HP filter', 'effects', { fixed: true }),
    ...P.blockParams('lfo', b(kind, 0x31, 4), 'l', { section: 'lfo' }).map((p) => (p.group === 'Sound LFO moves' && p.options ? { ...p, dynamic: destinations(kind) } : p)),
    ...(kind === 'sampler' ? [] : P.blockParams('arp', b(kind, 0x31, 5), 'a', { section: 'arp' })),
  ];
  return params;
}
const insertTail = (kind) => P.sideChain(b(kind, 0x31, 2), 'ia', 'Insertion effect', 'effects', true);
/** The destinations of the sound LFO by the names of the settings of the effect in use. */
function destinations(kind) {
  const at = b(kind, 0x31, 2);
  const list = P.blockParams('lfo', 0, 'l').find((p) => p.lo === 11).options;
  const seen = new Map();
  return (d) => {
    const x = P.typeAt('insert', d, at), key = x?.[0] ?? -1;
    if (!seen.has(key)) {
      seen.set(key, { options: list.flatMap(([v, l]) => {
        if (v < 32) { const s = x?.[3].find((p) => p[0] === v); return s ? [[v, `Insertion effect: ${s[1]}`]] : v < 24 ? [[v, `Insertion effect: setting ${v + 1}`]] : []; }
        if (kind === 'dx' && v >= 64) return []; // it has no elements
        if (v < 64) return [[v, v === 32 ? 'LP / HP filter: cutoff' : v === 33 ? 'LP / HP filter: resonance' : `LP / HP filter: setting ${v - 31}`]];
        return [[v, l === 'E.LFO Speed' ? 'Element LFO speed' : l]];
      }) });
    }
    return seen.get(key);
  };
}

// ------------------------------------------------------------------ elements
/** The extended speed range starts with the speed of the normal one, and back: as the unit does it. */
function setExtended(d, el, fl, v) {
  if (d[el + 38] !== v) { if (v) { d[el + 39] = 0; d[el + 40] = d[fl + 61]; } else d[fl + 61] = Math.min(63, d[el + 39] * 128 + d[el + 40]); }
  d[el + 38] = v;
}
/** The element EQ: the lowest and highest low frequency of each type, and the values that the unit sets with a new type. */
const EQ_LOW = [[46, 182], [83, 251], [46, 251], [46, 251], [46, 251], [46, 251]];
const EQ_START = [[54, 64, 231, 64], [157, 64, 131, 32], ...Array(4).fill([46, 32, 131, 32])];
function setEq(d, fl, v) {
  if (d[fl + 50] === v) return;
  const [low, lowGain, high, highGain] = EQ_START[v];
  d.set([v, 0, low >> 7, low & 127, lowGain, high >> 7, high & 127, highGain], fl + 50);
}
const G = (n) => (g) => `E${n} ${g}`;
/** A wave of the user memory: the samples of the factory, then the recordings and samples of the user by name. */
function userWave(now) {
  const help = 'The samples of the factory, then your own recordings and samples.', options = [...SAMPLE_NAMES.map((l, i) => [i, `${i + 1} ${l}`]), ...[...C.waveNames].sort(([a], [b]) => a - b).map(([n, l]) => [n, l || `Recording ${n}`])];
  return { control: undefined, min: 0, options: options.some(([n]) => n === now) ? options : [...options, [now, `Wave ${now}`]], help };
}
const PRESET_WAVES = WAVE_NAMES.map((l, i) => [i + 1, `${i + 1} ${l}`]);
const presetWave = (now) => ({ control: undefined, options: now >= 1 && now <= PRESET_WAVES.length ? PRESET_WAVES : [...PRESET_WAVES, [now, `Wave ${now}`]] });
function elementParams(kind, i, { sampler = false } = {}) {
  const el = b(kind, 0x41, i), fl = b(kind, 0x42, i), key = `e${i + 1}`, group = sampler ? (g) => `P${i + 1} ${g}` : G(i + 1), section = `el${i + 1}`;
  const boxes = [1, 2, 4].map((bit, n) => ({ offset: el + 42, key: `${key}box${n + 1}`, group: group('Sound LFO'), section, lo: 42, bytes: 1, label: `Destination ${n + 1}`, options: [[0, 'Off'], [1, 'On']], get: (d) => (d[el + 42] & bit ? 1 : 0), set: (d, v) => { d[el + 42] = v ? d[el + 42] | bit : d[el + 42] & ~bit; } }));
  const element = P.blockParams('element', el, `${key}_`, { group, section }).filter((p) => p.lo !== 42);
  const LFO = 39, extended = (d) => d[el + 38] === 1;
  const own = element.map((p) => (p.lo === 1 && sampler ? { ...p, readOnly: true } : p.lo === 38 ? { ...p, set: (d, v) => setExtended(d, el, fl, v), with: [[el + 39, 2], [fl + 61, 1]] } : p.lo === LFO ? { ...p, label: 'Speed', dynamic: (d) => ({ hidden: !extended(d) }) } : p.lo === 3 ? { ...p, dynamic: (d) => (d[el + 1] ? userWave(p.get(d)) : presetWave(p.get(d))) } : p));
  const filter = P.blockParams('filter', fl, `${key}f`, { group, section }).map((p) => (p.lo === 61 ? { ...p, dynamic: (d) => ({ hidden: extended(d) }) } : p.lo === 50 ? { ...p, set: (d, v) => setEq(d, fl, v), with: [[fl + 51, 1], [fl + 52, 2], [fl + 54, 1], [fl + 55, 2], [fl + 57, 1]] } : p.lo === 52 ? { ...p, dynamic: (d) => { const [min, max] = EQ_LOW[d[fl + 50]] ?? EQ_LOW[2]; return { min, max }; } } : p));
  // the unit keeps the four break points in order
  const ordered = (at, first) => (p) => { const i = p.lo - first; return i < 0 || i > 3 ? p : { ...p, dynamic: (d) => { const low = i ? d[at + p.lo - 1] : -1, high = i < 3 ? d[at + p.lo + 1] : 128; return { options: p.options.filter(([v]) => (v > low && v < high) || v === d[at + p.lo]) }; } }; };
  return { params: [...own.map(ordered(el, 65)), ...filter.map(ordered(fl, 36)), ...boxes], on: el };
}
const times = (key, list) => list.map((lo) => `${key}${lo}`);
const elementInfo = (i, sampler) => {
  const key = `e${i + 1}`, g = sampler ? (x) => `P${i + 1} ${x}` : G(i + 1), signed8 = { bipolar: true };
  return {
    [g('Level EG')]: { envelope: { times: times(`${key}_`, [51, 52, 53, 55]), levels: [...times(`${key}_`, [57, 58, 59]), 0], start: `${key}_56`, sustain: 2 } },
    [g('Pitch EG')]: { envelope: { times: times(`${key}_`, [87, 88, 89, 90, 91]), levels: times(`${key}_`, [92, 94, 96, 98, 100]), start: `${key}_92`, sustain: 3, ...signed8 } },
    [g('Filter EG')]: { envelope: { times: times(`${key}f`, [14, 15, 16, 17, 18]), levels: times(`${key}f`, [19, 21, 23, 25, 27]), start: `${key}f19`, sustain: 3, ...signed8 } },
  };
};

// ------------------------------------------------------------------ operators
const DX = { head: C.at('dx', 0x48, 0), op: (n) => C.at('dx', 0x49, (n - 1) * 16) };
export const dxPlaces = DX;
function operatorParams(n) {
  const at = DX.op(n);
  const freq = (d) => frequency(d, n);
  return P.blockParams('op', at, `op${n}_`, { group: (g) => `OP${n} ${g}`, section: `op${n}` }).map((p) => {
    if (p.lo === 26) return { ...p, dynamic: (d) => (d[at + 25] ? { format: (v) => ['1 Hz', '10 Hz', '100 Hz', '1000 Hz'][v >> 3], help: `Now ${freq(d)}. Four steps: each has eight positions that sound the same.` } : { format: (v) => (v ? String(v) : '0.5'), help: `Now ${freq(d)} times the pitch of the key.` }) };
    if (p.lo === 27) return { ...p, dynamic: (d) => ({ help: `Now ${freq(d)}${d[at + 25] ? '' : ' times the pitch of the key'}.` }) };
    return p;
  });
}
function frequency(d, n) {
  const at = DX.op(n), coarse = d[at + 26], fine = d[at + 27];
  if (!d[at + 25]) return (coarse ? coarse + fine / 100 : 0.5 + fine * 0.005).toFixed(coarse ? 2 : 3);
  const hz = 10 ** ((coarse >> 3) + fine / 100);
  return `${hz < 10 ? hz.toFixed(3) : hz < 100 ? hz.toFixed(2) : hz < 1000 ? hz.toFixed(1) : hz.toFixed(0)} Hz`;
}
const opOn = (d) => (n) => !!d[DX.op(n)], opLevel = (d, n) => d[DX.op(n) + 19] / 127;
const steps4 = (key, r, l) => ({ type: 'rates-levels', rates: [1, 2, 3, 4].map((i) => `${key}${r + i}`), levels: [1, 2, 3, 4].map((i) => `${key}${l + i}`), start: `${key}${l + 4}`, sustain: 2 });
const rows4 = (key, r, l) => [{ label: 'Rate', keys: [1, 2, 3, 4].map((i) => `${key}${r + i}`) }, { label: 'Level', keys: [1, 2, 3, 4].map((i) => `${key}${l + i}`) }];

// ------------------------------------------------------------------ the pages
const CYCLES = [2, 3, 4, 6, 8, 12, 16];
const NO_GRAPH = { envelope: false };
const info = (kind) => ({
  'Filter EG': { ...NO_GRAPH, note: 'Added to the settings of the elements or pads.' }, 'Level EG': { ...NO_GRAPH, note: 'Added to the settings of the elements or pads.' }, Filter: { note: 'Added to the settings of the elements or pads.' },
  'Sound LFO': NO_GRAPH,
  'User wave': { note: 'The wave of the sound LFO when Wave is User: each step moves its destinations up or down by this amount.', steps: { lanes: { '': 'Amount' }, zero: { '': 64 }, end: (d) => CYCLES[d[b(kind, 0x31, 4) + 20]] ?? 16 } },
});
const KINDS = {
  awm: { params: () => each(C.ELEMENTS, (i) => elementParams('awm', i).params).flat(), info: () => Object.assign({}, ...each(C.ELEMENTS, (i) => elementInfo(i))), sections: each(C.ELEMENTS, (i) => ({ key: `el${i + 1}`, label: `Element ${i + 1}` })) },
  sampler: {
    params: () => each(C.PADS, (i) => [...elementParams('sampler', i, { sampler: true }).params, ...P.blockParams('wave', b('sampler', 0x50, i), `w${i + 1}_`, { group: (g) => `P${i + 1} ${g}`, section: `el${i + 1}` })]).flat(),
    info: () => Object.assign({}, ...each(C.PADS, (i) => elementInfo(i, true))), sections: [{ key: 'pads', label: 'Pads' }, ...each(C.PADS, (i) => ({ key: `el${i + 1}`, label: `Pad ${i + 1}` }))],
  },
  dx: {
    params: () => [...P.blockParams('dx', DX.head, 'd', { section: 'voice' }), ...[1, 2, 3, 4].flatMap(operatorParams)],
    info: () => ({
      Algorithm: { wide: true, draw: ({ data }) => algorithmCard({ algorithms: ALGORITHMS, current: data[DX.head], on: opOn(data), level: (n) => opLevel(data, n) }) },
      'Pitch EG': { envelope: { ...steps4('d', 9, 13), bipolar: true }, note: 'It moves the operators with Pitch EG on.' },
      ...Object.fromEntries([1, 2, 3, 4].map((n) => [`OP${n} EG`, { envelope: steps4(`op${n}_`, 1, 5) }])),
    }),
    sections: [{ key: 'voice', label: 'Voice' }, ...[1, 2, 3, 4].map((n) => ({ key: `op${n}`, label: `OP${n}` }))],
  },
};
/** Parameters, tabs, cards of a kind of sound. */
export function page(kind) {
  const K = KINDS[kind], own = K.params(), common = commonParams(kind), params = kind === 'dx' ? [...own, ...common] : [...common, ...own];
  const groups = [...new Set(params.map((p) => p.group))], rows = { 'Pitch EG': rows4('d', 9, 13), ...Object.fromEntries([1, 2, 3, 4].map((n) => [`OP${n} EG`, rows4(`op${n}_`, 1, 5)])) };
  const shared = [{ key: 'sound', label: 'Sound' }, { key: 'effects', label: 'Effects' }, { key: 'lfo', label: 'LFO' }, ...(kind === 'sampler' ? [] : [{ key: 'arp', label: 'Arpeggiator' }])];
  return {
    params, groupInfo: { ...info(kind), ...K.info() }, layout: groups.map((group) => ({ group, ...(kind === 'dx' && rows[group] ? { rows: rows[group] } : {}), ...(group === 'Algorithm' || group === 'User wave' ? { wide: true } : {}) })),
    sections: kind === 'dx' || kind === 'sampler' ? [...K.sections, ...shared] : [...shared, ...K.sections], sectionLabel: { awm: 'Element', sampler: 'Pad', dx: 'Operator' }[kind],
    ...(kind === 'dx' ? { galleries: [algorithmGallery({ algorithms: ALGORITHMS, param: 'd0', after: 'voice', on: opOn, level: opLevel, note: 'The operators and how they connect: carriers sound on the output line, the others modulate the operator below them. Every operator also has its own feedback. Shading: the levels of the sound; dashed: operator off.' })] } : {}),
  };
}

// ------------------------------------------------------------------ start sounds (our own: one plain wave)
export function init(kind, name = 'Init Sound') {
  const d = new Uint8Array(C.sizeOf(kind));
  for (const x of C.LAYOUT[kind]) {
    const which = { 0x31: ['head', kind === 'dx' ? 'dxCommon' : 'common', null, null, 'lfo', 'arp'][x.mid >> 4], 0x41: 'element', 0x42: 'filter', 0x48: 'dx', 0x49: 'op', 0x50: 'wave' }[x.hi];
    if (which === 'dxCommon') C.start(d, 'common', x.at);
    if (which) C.start(d, which, x.at);
    if (x.hi === 0x31 && x.mid === 0x20) { P.startEffect('insert', d, x.at, THRU); C.start(d, 'insertTail', x.at); }
    if (x.hi === 0x31 && x.mid === 0x30) { P.startEffect('lphp', d, x.at, LPHP); d.set([2, 0, 0, 16], x.at + P.FX_AT); }
  }
  C.setName(d, 0, C.SOUND_NAME.length, name);
  [d[101], d[102]] = { awm: [2, 1], dx: [4, 2], sampler: [5, 16] }[kind]; // layout and category, as the unit gives them
  d[b(kind, 0x31, 1) + 41] = 3; // the unit takes no other value here
  if (kind === 'sampler') for (let n = 0; n < C.ELEMENTS; n++) d[b(kind, 0x41, n) + 1] = 1; // user recordings only
  if (kind === 'awm') { const e = b(kind, 0x41, 0); d[e] = 1; d[e + 47] = 84; d[e + 3] = 4; d[e + 4] = 42; } // wave 554: a saw
  if (kind === 'dx') { const l = b(kind, 0x31, 4); for (const lo of [11, 14, 17]) d[l + lo] = 32; } // no elements to move: the cutoff of the LP / HP filter
  if (kind === 'dx') for (let n = 1; n <= 4; n++) d[DX.op(n) + 19] = n === 1 ? 100 : 0;
  return d;
}

// ------------------------------------------------------------------ sending one setting
/** The change of parameter p in data d; address(block) -> [hi, mid]. A new effect type goes with all its settings; a new preset is followed by a question for them. */
export function sendSetting(kind, address, p, d, ctx, from) {
  const send = (o, n) => { const x = C.blockOf(kind, o); return C.change([...address(x), o - x.at], Array.from(d.slice(o, o + n)), ctx); };
  const x = C.blockOf(kind, p.offset), first = send(p.offset, p.bytes ?? 1), [hi, mid] = address(x);
  if (p.with) return [first, ...p.with.map(([o, n]) => send(o, n))]; // settings that the unit moves with this one
  if (kind === 'sampler' && hi === 0x41 && p.lo === 3) return [first, ...[95, 96, 102, 106].map((o) => C.request([0x50, mid, o], ctx))]; // the points of the new wave
  const ask = (...list) => [first, ...list.map((o) => C.request([hi, mid, o], ctx))]; // other settings that the unit sets with this one
  if (hi === 0x31 && mid >> 4 === 5 && p.lo === 0) return ask(1, 6, 7, 13, 28, 30, 31);
  if (kind === 'sampler' && hi === 0x41 && p.lo === 8) return ask(58, 59);
  if (!p.effect) return first;
  const places = Array.from({ length: P.FX_PLACES }, (_, i) => P.FX_AT + 2 * i);
  if (p.effect === 'preset' && from === undefined) return [first, ...places.map((o) => C.request([hi, mid, o], ctx))];
  return [first, ...places.map((o) => send(x.at + o, 2))];
}
const NAME = { chars: charRange(32, 126) };
export const nameField = (length, send) => ({ length, ...NAME, help: `Up to ${length} letters, digits and signs, without accents.`, get: (d) => C.nameOf(d, 0, length), set: (d, t) => C.setName(d, 0, length, t), send });
