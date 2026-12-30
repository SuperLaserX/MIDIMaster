// Yamaha DTX-PRO / DTX-PROX: its objects (the kit, the trigger setup, the click set, the settings, training and what is selected) as bytes and as
// parameters (docs/devices/yamaha-dtxpro.md). What the bytes are called: yamaha-dtxpro-labels.js.
import { motifFormat, readValue, writeValue } from './yamaha-motif-format.js';
import { noteText, noteValue } from './yamaha-motif-show.js';
import * as MAP from './yamaha-dtxpro-map.js';
import * as FX from './yamaha-dtxpro-fx.js';
import { LABELS, FORMATS, HIDDEN, LAYERS, PAD_NAMES, CLICK_NOTES, TRAINING_PARTS, LOUDNESS_PARTS, OUTPUTS, PHONES_BANDS, USER, USER_KITS, USER_VOICES, KIT_LIST, about, listed, zonesOf, padOf, upTo, n2, n3 } from './yamaha-dtxpro-labels.js';

export const LAYER_BLOCKS = ['170000', '180000', '190000', '1a0000'], NAME_AT = 2;
const HIHAT = 10, PAD_COUNT = PAD_NAMES.length, ZONE_COUNT = MAP.ZONES.length;
export const F = motifFormat({
  model: [0x7f, 0x1d], product: 2, map: { blocks: MAP.BLOCKS, formats: FORMATS, UNUSED: {} }, labels: LABELS,
  objects: {
    kit: { blocks: ['100000', '120000', [PAD_COUNT, ['130000']], [PAD_COUNT, ['140000']], [PAD_COUNT, ['150000']], [ZONE_COUNT, ['160000']], ...LAYER_BLOCKS.map((b) => [ZONE_COUNT, [b]]), '1b0000', [3, ['1c0000']], '1d0000', '1e0000', [2, ['1f0000']]] },
    trigger: { blocks: ['280000', [PAD_COUNT, ['290000']]] }, click: { blocks: ['2d0000', [5, ['2e0000']]] },
    system: { blocks: ['000000', '010000', [ZONE_COUNT, ['020000']], '030000', '040000', [10, ['050000']], [4, ['060000']]] },
    training: { blocks: ['320000', [5, ['330000']], [6, ['340000']]] }, now: { blocks: ['6e0000'] },
  },
});
const at = (key, base, i = 0) => F.blockAt(key, base, i).at;
export const padAt = (pad) => at('kit', '130000', pad), zoneAt = (z) => at('kit', '160000', z), layerAt = (z, l) => at('kit', LAYER_BLOCKS[l], z), compAt = (pad) => at('kit', '140000', pad);

// ---------------------------------------------------------------- names of the user's kits, click sets and voices
const NAMES = new WeakMap(); // ctx.data -> { voices, kits, clicks }: what the unit answered
export const userNames = (ctx) => { const k = ctx?.data; if (!k || typeof k !== 'object') return { voices: [], kits: [], clicks: [] }; if (!NAMES.has(k)) NAMES.set(k, { voices: [], kits: [], clicks: [] }); return NAMES.get(k); };
const APP = [0xf0, 0x43, 0x10, 0x7f, 0x1d, 2, 0x64], num2 = (v) => [v >> 7 & 127, v & 127];
/** Messages of the unit's app: a group, a command, its data. */
export const app = (group, command, ...data) => Uint8Array.from([...APP, group, command, ...data, 0xf7]);
export const parseApp = (raw) => (raw?.length >= 10 && APP.every((v, i) => raw[i] === v) ? { a: raw[7], b: raw[8], data: Array.from(raw.slice(9, raw.length - 1)) } : null);
export const NAME_KIND = { kits: 0, clicks: 1, voices: 4 };
export const askName = (kind, i) => app(0, 0x12, NAME_KIND[kind], ...num2(i));
export const nameIn = (raw, kind, i) => { const m = parseApp(raw); return m && m.a === 0 && m.b === 0x13 && m.data[0] === NAME_KIND[kind] && m.data[1] * 128 + m.data[2] === i ? String.fromCharCode(...m.data.slice(5, 5 + m.data[4]).map((c) => (c > 31 && c < 127 ? c : 32))).trimEnd() : null; };
/** "Store the edit buffer into a number" and its answer. */
export const storeAs = (kind, i) => app(3, 1, NAME_KIND[kind], ...num2(i));
export const stored = (raw) => { const m = parseApp(raw); return !!m && m.a === 3 && m.b === 0x7f; };

// ---------------------------------------------------------------- lists
const lines = (list) => list.map((names) => names.flatMap((t, i) => (t && !t.startsWith('---') ? [[i, `${n3(i)} ${t}`]] : [])));
const INSTRUMENTS = lines(MAP.INSTRUMENTS), VOICES = lines(MAP.VOICES);
const users = (ctx) => [[0, '000 No Assign'], ...upTo(USER_VOICES, (i) => [i + 1, `${n3(i + 1)} ${userNames(ctx).voices[i] || 'User voice'}`])];
export const voiceList = (cat, ctx) => (cat === USER ? users(ctx) : VOICES[cat] ?? []), instrumentList = (cat, ctx) => (cat === USER ? users(ctx) : INSTRUMENTS[cat] ?? []);
export const voiceName = (cat, no, ctx) => (cat === USER ? (no ? `User voice ${userNames(ctx).voices[no - 1] || no}` : '') : MAP.VOICES[cat]?.[no] ?? '');
const withNow = (list, v) => (list.some(([x]) => x === v) ? list : [...list, [v, `(${v})`]]);

// ---------------------------------------------------------------- effects: each algorithm has its own settings
const TABLES = new Map(), SHOWN = new Map();
const table = (i) => { if (!TABLES.has(i)) TABLES.set(i, FX.TABLES[i].split('|')); return TABLES.get(i); };
const number = (t) => { const n = parseFloat(String(t).replace(/\s/g, '')); return Number.isFinite(n) ? n : null; };
/** A setting of an algorithm as the changes to a parameter: { label, min, max, options or format and parse }. */
export function settingOf(i) {
  if (SHOWN.has(i)) return SHOWN.get(i);
  const [label, min, max, kind, off, step, unit] = FX.SETTINGS[i], r = { hidden: false, label, min, max, options: undefined, format: undefined, parse: undefined }, end = unit ? ` ${unit}` : '';
  if (off < 0 && kind === 0) {
    const texts = table(-1 - off).map((t) => (t && end && /^[-+.\dk]+$/.test(t) ? t + end : t));
    if (max - min <= 40) r.options = upTo(max - min + 1, (k) => [min + k, texts[min + k] || String(min + k)]); else { const f = listed(texts, min); r.format = f.show; r.parse = f.parse; }
  } else if (kind === 0 || step === 0x3fff) { if (end) { r.format = (v) => `${v}${end}`; r.parse = number; } } else {
    const by = kind === 4 ? 3 : { 0: 1, 2: 0.5, 3: 3, 0xa: 0.1, 0x32: 0.02, 0x3f: 1 / 63, 0x64: 0.01 }[step] ?? 1, digits = { 2: 1, 0xa: 1, 0x32: 2, 0x3f: 2, 0x64: 2 }[step] ?? 0;
    const f = about(-off, by, digits, end), plus = off < 0; r.format = plus ? f.show : (v) => f.show(v).replace(/^\+/, ''); r.parse = f.parse;
  }
  SHOWN.set(i, r); return r;
}
export const algorithmOf = (unit, n) => FX.ALGORITHMS[FX.UNITS[unit][n] ?? 0];
const algorithms = (unit) => FX.UNITS[unit].map((a, i) => [i, `${n2(i)} ${FX.ALGORITHMS[a][0]}`]);
const NONE = { hidden: true };
/** The effect unit of a block: the first part of the ambience and the master compressor have lists of their own. */
const unitOf = (b, unit) => (b.base === '1c0000' ? (b.i ? 'ambience2' : 'ambience') : b.base === '1f0000' && b.i ? 'comp' : unit);

// ---------------------------------------------------------------- parameters
const parts = ['Reverb', 'Part 2', 'Part 3'], hiddenTab = (tab) => (g) => (g === HIDDEN ? 'hidden' : tab);
const layerView = (l) => ({ i }) => ({ key: `z${i}_`, section: (g, extra) => (g === HIDDEN ? 'hidden' : extra.two ? `layer${l}b` : `layer${l}a`), group: (g) => (g === HIDDEN ? `${MAP.ZONES[i]}, layer ${LAYERS[l]}` : MAP.ZONES[i]) });
const pads = (key, tab) => ({ i }) => ({ key: `${key}${i}_`, section: hiddenTab(tab(i)), group: (g) => (g === HIDDEN ? `${PAD_NAMES[i]}${tab(i) === 'eq' ? ', EQ and compressor' : tab(i).startsWith('ins') ? ', insertion' : ''}` : PAD_NAMES[i]) });
const VIEW = {
  130000: pads('p', () => 'pads'), 140000: pads('q', () => 'eq'), 150000: pads('e', () => 'ins'), 160000: ({ i }) => ({ key: `z${i}_`, section: hiddenTab('zones'), group: (g) => (g === HIDDEN ? `${MAP.ZONES[i]}, zone` : MAP.ZONES[i]) }),
  ...Object.fromEntries(LAYER_BLOCKS.map((b, l) => [b, layerView(l)])),
  100000: () => ({ section: hiddenTab('common') }), 120000: () => ({ section: hiddenTab('common') }), '1b0000': () => ({ section: hiddenTab('ambience') }), '1c0000': ({ i }) => ({ key: `a${i}_`, section: hiddenTab('ambience'), group: (g) => (g === HIDDEN ? `Ambience, part ${i + 1}` : parts[i]) }),
  '1d0000': () => ({ section: hiddenTab('fx1') }), '1e0000': () => ({ section: hiddenTab('fx2') }), '1f0000': ({ i }) => ({ key: `m${i}_`, section: hiddenTab('master'), group: () => (i ? 'Master compressor' : 'Master effect') }),
  280000: () => ({ section: hiddenTab('inputs') }), 290000: ({ i }) => ({ key: `t${i}_`, section: (g) => (g === 'Crosstalk' ? 'crosstalk' : g === HIDDEN ? 'hidden' : 'inputs'), group: () => PAD_NAMES[i] }),
  '2d0000': () => ({ section: hiddenTab('click') }), '2e0000': ({ i }) => ({ key: `x${i}_`, section: hiddenTab('click'), group: () => CLICK_NOTES[i] }),
  '000000': () => ({ section: (g) => ({ [HIDDEN]: 'hidden', Recorder: 'recorder', Input: 'outputs', Volume: 'outputs' }[g] ?? 'common') }), '010000': () => ({ section: hiddenTab('eq') }), '020000': ({ i }) => ({ key: `f${i}_`, section: hiddenTab('functions'), group: () => MAP.ZONES[i] }),
  '030000': () => ({ section: hiddenTab('common') }), '040000': () => ({ section: hiddenTab('common') }), '050000': ({ i }) => ({ key: `o${i}_`, section: hiddenTab('outputs'), group: () => OUTPUTS[i] }), '060000': ({ i }) => ({ key: `h${i}_`, section: hiddenTab('eq'), group: (g) => (g === HIDDEN ? HIDDEN : `Phones EQ, ${PHONES_BANDS[i]}`) }),
  320000: () => ({ section: hiddenTab('training') }), 330000: ({ i }) => ({ key: `g${i}_`, section: hiddenTab('training'), label: () => TRAINING_PARTS[i] }), 340000: ({ i }) => ({ key: `l${i}_`, section: hiddenTab('training'), group: () => `Dynamics: ${LOUDNESS_PARTS[i]}` }),
  '6e0000': () => ({ section: hiddenTab('now') }),
};
const OWN_LIMITS = { tune: (cat) => (cat >= 6 && cat < 10 ? [32, 96] : [16, 112]), second: (cat) => (cat < 6 ? [64, 80] : cat < 8 ? [32, 64] : cat < 10 ? [64, 64] : [48, 64]) };
const NOTE = { min: 0, max: 127, format: (v) => (v ? `${v} ${noteText(v)}` : 'off'), parse: (t) => { if (/off/i.test(t)) return 0; const m = /^\s*(\d+)/.exec(t); return m ? Number(m[1]) : noteValue(t); } };
const quarter = FORMATS.quarter, signed = FORMATS['64'];

export function dtxParams(key) {
  const inList = (p) => { if (Array.isArray(p.options) && !p.dynamic) { const v = p.options.map(([x]) => x); p.min = Math.min(...v); p.max = Math.max(...v); } return p; };
  return F.params(key, (b) => VIEW[b.base](b)).map((q) => {
    const { block: b, off, extra } = q, own = (o) => b.at + o, p = { ...q, group: q.group || q.label, section: q.section(LABELS[b.base][off.toString(16)][1], extra) }, load = extra.load;
    if (load) p.loads = LOADS[load](b);
    if (load === 'trigger' && b.i === HIHAT) p.alsoLoads = ['system', [F.blockAt('system', '040000')]]; // (its foot close position)
    if (extra.raw) { p.help = extra.number ? 'The number only: over MIDI the unit does not load the setup. Choose it on the unit.' : 'No page of the unit shows it, and it is not in the manual.'; return p; }
    if (load === 'pad' || load === 'layer' || load === 'clickPart') return { ...p, get: (d) => d[p.offset], set: (d, v) => { if (d[p.offset] === v) return; d[p.offset] = v; d[p.offset + 1] = 0; } }; // (the unit puts back the number it had last)
    if (load === 'layerType') return { ...p, get: (d) => d[p.offset], set: (d, v) => setLayerType(d, b.at, v), help: 'Sets the four velocity limits.' };
    if (load === 'mix') return { ...p, get: (d) => d[p.offset], set: (d, v) => { d[p.offset] = v; for (let l = 0; l < 4; l++) setLayerType(d, layerAt(b.i, l), MAP.LAYER_MIXES[v][1 + l]); }, help: 'Sets the layer types of the four layers.' };
    if (extra.voice) return { ...p, options: VOICES[0], dynamic: (d, ctx) => ({ options: withNow(voiceList(d[p.offset - 1], ctx), d[p.offset]) }) };
    if (extra.instrument) return { ...p, options: INSTRUMENTS[0], dynamic: (d, ctx) => ({ options: withNow(instrumentList(d[own(0)], ctx), d[p.offset]) }), loads: LOADS.pad(b), help: 'Puts its voices on the zones of this pad.' };
    if (extra.size) return { ...p, ...quarterShow, dynamic: (d) => { const c = d[own(0)], [min, max] = OWN_LIMITS.tune(c); return c >= 6 && c < 10 ? { label: 'Size', min, max, format: signed.show, parse: signed.parse } : { min, max }; } };
    if (extra.second) return { ...p, format: signed.show, parse: signed.parse, dynamic: (d) => { const c = d[own(0)], [min, max] = OWN_LIMITS.second(c); return min === max ? NONE : { label: c < 6 ? 'Muffling' : c < 8 ? 'Sustain' : 'Decay', min, max }; } };
    if (extra.note) return { ...p, ...NOTE };
    if (extra.tempo) return { ...p, format: (v) => (v ? String(v) : 'off'), parse: (t) => { const n = number(t); return /off/i.test(t) ? 0 : n === null ? null : n && Math.max(30, n); }, help: '30 to 300, or off: the click keeps its tempo.' };
    if (extra.one) return { ...p, format: (v) => String(v + 1), parse: (t) => { const n = number(t); return n === null ? null : n - 1; } };
    if (extra.reversed) return { ...p, format: (v) => String(extra.reversed - v), parse: (t) => { const n = number(t); return n === null ? null : extra.reversed - n; } };
    if (extra.kitNo) return { ...p, dynamic: (d) => ({ hidden: ![3, 4].includes(d[own(0)]), options: withNow(KIT_LIST, readValue(d, p.offset, p.type)) }) };
    if (extra.custom !== undefined) return { ...p, dynamic: (d) => ({ hidden: d[own(0x0f)] !== extra.custom }) };
    if (extra.from !== undefined && extra.from === b.i) return { ...p, dynamic: () => NONE };
    if (extra.below) return { ...p, get: (d) => d[p.offset], set: (d, v) => { d[p.offset] = v; if (d[own(extra.below)] < v) d[own(extra.below)] = v; } };
    if (extra.above) return { ...p, get: (d) => d[p.offset], set: (d, v) => { d[p.offset] = v; if (d[own(extra.above)] > v) d[own(extra.above)] = v; } };
    if (extra.oneOf) return { ...p, get: (d) => d[p.offset], set: (d, v) => { const from = own(0x13); d[p.offset] = v || d.subarray(from, from + extra.oneOf).some((x, i) => x && from + i !== p.offset) ? v : 1; }, help: 'One of them stays on.' };
    if (extra.under) return { ...p, get: (d) => d[p.offset], set: (d, v) => { d[p.offset] = v; if (d[own(extra.under)] <= v) d[own(extra.under)] = v + 1; } };
    if (extra.over) return { ...p, get: (d) => d[p.offset], set: (d, v) => { d[p.offset] = v; if (d[own(extra.over)] >= v) d[own(extra.over)] = v - 1; } };
    if (extra.algorithm) { const unit = unitOf(b, extra.algorithm); return { ...p, max: FX.UNITS[unit].length - 1, options: algorithms(unit), loads: LOADS.fx(b), help: b.base === '1c0000' ? 'The ambience type brings it.' : 'The unit shows only the types; this takes any of its algorithms.' }; }
    if (extra.start) return { ...p, max: 63, loads: LOADS.fx(b), help: 'Loads the start values with this number, when the algorithm has them. No page of the unit shows it.' };
    if (extra.fx) { const unit = unitOf(b, extra.fx); return { ...p, dynamic: (d) => { const s = algorithmOf(unit, d[own(2)])[1][extra.no] ?? -1; return s < 0 ? NONE : settingOf(s); } }; }
    if (extra.f === 'master' && b.i && b.base === '1f0000') return { ...p, max: 1, options: [[0, 'Thru'], [1, 'Compressor']] };
    if (extra.comp) { const s = FX.SETTINGS[FX.ALGORITHMS[FX.UNITS.effect[EQ_ALGORITHM]][1][(off - 4) >> 1]], opts = p.options?.filter(([v]) => v >= s[1] && v <= s[2]); return { ...p, min: s[1], max: s[2], ...(opts ? { options: opts } : {}) }; }
    if (key === 'now' && NOW_LOADS[off]) return { ...p, loads: NOW_LOADS[off] };
    return p;
  }).map(inList);
}
const quarterShow = { format: quarter.show, parse: quarter.parse };
/** The algorithm "EQ TRANSIENT COMP" that block 14 always holds. */
export const EQ_ALGORITHM = MAP.EQ_START[2];
const kitBlock = (base, i = 0) => F.blockAt('kit', base, i), layersOf = (z) => LAYER_BLOCKS.map((b) => kitBlock(b, z));
/** What the unit changes itself after a setting: these blocks are read again. */
const LOADS = {
  pad: (b) => ['kit', [b, ...zonesOf(b.i).flatMap(layersOf)]], layer: (b) => ['kit', [b]], layerType: (b) => ['kit', [b]], mix: (b) => ['kit', layersOf(b.i)], comp: (b) => ['kit', [b]], ambience: () => ['kit', [kitBlock('1b0000'), ...[0, 1, 2].map((i) => kitBlock('1c0000', i))]], fx: (b) => ['kit', [b]],
  ambiKnob: () => ['kit', [kitBlock('120000')]], effectKnob: () => ['kit', [kitBlock('120000'), kitBlock('1f0000')]],
  trigger: (b) => ['trigger', [b]], click: () => ['click', F.KIND.click.blocks], clickPart: (b) => ['click', [b]], inputs: () => ['system', F.KIND.system.blocks.filter((b) => b.base === '050000')], notes: () => ['system', F.KIND.system.blocks.filter((b) => b.base === '020000')],
};
const NOW_LOADS = { 2: ['kit', F.KIND.kit.blocks], 0xa: ['click', F.KIND.click.blocks] };
function setLayerType(d, a, v) { const [, lo, hi, fl, fh] = MAP.LAYER_TYPES[v]; d[a + 0x1e] = v; d.set([lo, hi], a + 9); d.set([fl, fh], a + 0xd); }
/** The tempo of a kit goes out twice: a unit whose kit had none first puts the tempo it plays now there. */
export const sendParam = (p, v, d, ctx) => { const m = F.sendParam(p, v, d, ctx); return p.key === TEMPO && v ? [m, m] : m; };
export const TEMPO = '100000_14';
/** What must follow the blocks of a kit: the unit sets the velocity limits of a layer from its type, and a first tempo to the one it plays now. */
export function kitAgain(d, ctx) {
  const out = d[0x14] || d[0x15] ? [F.change(ctx, [0x10, 0, 0x14], [d[0x14], d[0x15]])] : [];
  LAYER_BLOCKS.forEach((_, l) => { for (let z = 0; z < ZONE_COUNT; z++) { const a = layerAt(z, l), own = MAP.LAYER_TYPES[d[a + 0x1e]] ?? []; if (VELOCITIES.some((o, i) => d[a + o] !== own[1 + i])) for (const o of VELOCITIES) out.push(F.change(ctx, [0x17 + l, z, o], [d[a + o]])); } });
  return out;
}
const VELOCITIES = [9, 0xa, 0xd, 0xe];

const EFFECT = { 150000: 'effect', '1c0000': 'ambience', '1d0000': 'effect', '1e0000': 'effect', '1f0000': 'effect' };
/** An object at the unit's own start values (0 where an algorithm has no setting, as the unit answers); the kit with the notes of the note map, its first layers on, and the EQ of the pads flat. */
export function init(key) {
  const d = F.init(key);
  if (key === 'kit') for (let i = 0; i < PAD_COUNT; i++) d.set(MAP.EQ_START, compAt(i));
  if (key === 'kit') for (let z = 0; z < ZONE_COUNT; z++) { d[layerAt(z, 0)] = 1; d[layerAt(z, 0) + 5] = MAP.ZONE_NOTES[z]; d[zoneAt(z) + 2] = 127; }
  if (key === 'kit') for (const b of F.KIND.kit.blocks) { const unit = EFFECT[b.base]; if (unit) { const used = algorithmOf(unitOf(b, unit), d[b.at + 2])[1]; for (let i = 0; i < 16; i++) if ((used[i] ?? -1) < 0) d.set([0, 0], b.at + 4 + 2 * i); } }
  if (NAMED[key]) setName(key)(d, 'User');
  return d;
}
export const keep = (key, d) => F.inRange(key, d);
/** Names: [address of the first letter in the first block, how many]. */
export const NAMED = { kit: 12, trigger: 14, click: 10 };
export const nameOf = (key) => (d) => String.fromCharCode(...Array.from(d.subarray(NAME_AT, NAME_AT + NAMED[key]), (c) => (c > 31 && c < 127 ? c : 32))).trimEnd();
export const setName = (key) => (d, name) => { const n = NAMED[key], t = String(name).padEnd(n).slice(0, n); for (let i = 0; i < n; i++) { const c = t.charCodeAt(i); d[NAME_AT + i] = c > 31 && c < 127 ? c : 32; } return d; };
export const nameChanges = (key) => (d, ctx, before) => { const a = F.KIND[key].blocks[0].addr, out = []; for (let i = NAME_AT; i < NAME_AT + NAMED[key]; i++) if (!before || before[i] !== d[i]) out.push(F.change(ctx, [a[0], a[1], i], [d[i]])); return out; };
/** The notes that the zones of a kit play: note -> { texts, first: zone }. */
export function playsOf(d) {
  const out = new Map();
  for (let z = 0; z < ZONE_COUNT; z++) { const n = d[layerAt(z, 0) + 5]; if (!n) continue; const x = out.get(n) ?? { texts: [], first: z }; x.texts.push(MAP.ZONES[z]); out.set(n, x); }
  return out;
}
export { readValue, writeValue, padOf, USER_KITS };
