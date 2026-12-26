// The K2000's edit pages as editor parameters. Which settings a page has, their values and texts come from the K2000's own OS
// (kurzweil-k2000-fwparams.js, read by kurzweil-k2000-fwmodel.js); this file says where each stands in the editor.
// Each parameter carries fw: "<location>:<offset>:<shift>:<width>", its place in the OS's table (tests/k2000-params-bytes.test.js).

import { h, svg, clear } from '../../core/ui/dom.js';
import { hexRow } from '../../core/ui/controls.js';
import { keyStrip } from '../../core/ui/keystrip.js';
import { HEAD, T, SIZE, lengthOf, segmentAt, segmentsOf, layersOf } from './kurzweil-k2000-model.js';
import { valueTools } from './kurzweil-k2-values.js';
import { spec } from './kurzweil-k2500-model.js';
import { LISTS, LOC, ALGORITHMS, DSP_FUNCTIONS, ROM_NAMES, ProgramMap, pageEntries, paramValues, formatParam, algorithmSelectors, algorithmParam, blocksForAlgorithm, modePage, masterOffset } from './kurzweil-k2000-fwmodel.js';
import { PG, effectName, outputName, layerName, blockName } from './kurzweil-k2000-programpages.js';
import { algorithmDiagram, describeAlgorithm } from './kurzweil-k2000-algorithms.js';
import { segmentName } from './kurzweil-k2000-program.js';
import { ROM_OBJECTS, ROM_PROGRAMS, ROM_SETUPS } from './kurzweil-k2000-romobjects.js';
import { ROM_KEYMAPS } from './kurzweil-k2000-romkeymaps.js';
import { ROM_SAMPLES } from './kurzweil-k2000-romdrums.js';
import { valueEntries, valueUnit, qaDecode, qaSetEntry, QA_TYPES, qaTypeName } from './kurzweil-k2000-smallobjects.js';
import { Keymap, LEVELS } from './kurzweil-k2000-keymap.js';
import { envTimeMs, fmt, noteName } from './kurzweil-k2000-tables.js';

const range = (a, n) => Array.from({ length: n }, (_, i) => a + i);
const clean = (t) => String(t).replace(/\s+/g, ' ').trim();
const small = (type) => Object.fromEntries(ROM_OBJECTS[type].map(([id, name]) => [id, name]));
/** The factory's names, by type and ID. */
export const NAMES = {
  [T.PROGRAM]: ROM_PROGRAMS, [T.SETUP]: ROM_SETUPS, [T.KEYMAP]: ROM_KEYMAPS, [T.SOUNDBLOCK]: Object.fromEntries(Object.entries(ROM_SAMPLES).map(([id, s]) => [id, s[1]])),
  [T.EFFECT]: ROM_NAMES[T.EFFECT] ?? {}, 114: ROM_NAMES[114], 115: ROM_NAMES[115], [T.SONG]: { 1: 'NewSong' },
  [T.VELMAP]: small(T.VELMAP), [T.PRESSMAP]: small(T.PRESSMAP), [T.INTONATION]: small(T.INTONATION), [T.QABANK]: small(T.QABANK),
};
/** The object (or, without a page of its own, the list of names) that holds what was read of each type. */
export const KEY = { [T.PROGRAM]: 'program', [T.KEYMAP]: 'keymap', [T.SOUNDBLOCK]: 'sample', [T.SETUP]: 'setup', [T.EFFECT]: 'effect', [T.SONG]: 'song', [T.VELMAP]: 'velocity-map', [T.PRESSMAP]: 'pressure-map', [T.INTONATION]: 'intonation-table', [T.QABANK]: 'qa-bank' };
/** What the pages show: the layer of a program; the velocity level and the zone (range) of a keymap. */
export const view = { layer: 0, level: 4, range: 0, was: 0 };

/** The objects known to be in RAM ('type:ID'), as the unit's lists said (kurzweil-k2000-unit.js). */
export const RAM = new Set();
const tools = valueTools({ LISTS, NAMES, KEY, inRam: (type, id) => RAM.has(`${type}:${id}`) });
export const { nameFor, idText, objects, shown, beyond, getAt, setAt } = tools;
const rows = new WeakMap();
/** A parameter of the OS's table as a row of the value tools. */
export const rowOf = (p) => { let r = rows.get(p); if (!r) rows.set(p, r = [p.loc, p.off, p.t, p.t & 8 ? p.sh : 0, p.t & 8 ? p.w : 0, p.r, p.s]); return r; };
export const fwId = (p) => [p.loc, p.off, p.t & 8 ? p.sh : '', p.t & 8 ? p.w : ''].join(':');

const layer = (d) => Math.min(view.layer, Math.max(1, layersOf(d)) - 1);
const COLORS = ['#f2b544', '#5aa7f2', '#4fc28a', '#ef5d5d', '#b48cf2', '#f08a4b', '#3fd0c9', '#e46fb4'];

// ------------------------------------------------------------------ programs
/** The program as the firmware model reads it: its places are places in the editor object. */
function mapOf(d) {
  const segs = (l) => segmentsOf(d, l).map((s) => ({ tag: s.tag, offset: s.at, length: s.length })), common = segs(-1), layers = new Map();
  const of = (l) => { if (!layers.has(l)) layers.set(l, segs(l)); return layers.get(l); };
  return new ProgramMap({ data: d, common, segment: (l, tag) => of(l).find((s) => s.tag === tag) ?? null });
}
const globals = (d) => !!(d[HEAD + 3] & 4);
const natural = (d) => { const a = segmentAt(d, layer(d), 0x20); return a >= 0 && !!(d[a + 2] & 1); };

/** The words for what the display shortens. */
const WORDS = {
  LoKey: 'Low Key', HiKey: 'High Key', LoVel: 'Low Velocity', HiVel: 'High Velocity',
  MnRate: 'Min Rate', MxRate: 'Max Rate', RateCt: 'Rate Control', Releas: 'Release', Trig: 'Trigger', DlyCtl: 'Delay Control', MinDly: 'Min Delay', MaxDly: 'Max Delay', PBMode: 'Pitch Bend Mode',
  SusPdl: 'Sustain Pedal', SosPdl: 'Sostenuto Pedal', FrzPdl: 'Freeze Pedal', IgnRel: 'Ignore Release', ThrAtt: 'Hold through Attack', TilDec: 'Hold until Decay', KeyTrk: 'Key Tracking', VelTrk: 'Velocity Tracking',
  AltSwitch: 'Alt Control', 'AltSwitch Stereo': 'Alt Control', Src1: 'Source 1', Src2: 'Source 2', DptCtl: 'Depth Control', MinDpt: 'Min Depth', MaxDpt: 'Max Depth', LegatoPlay: 'Legato Play', AttackPortamento: 'Attack Portamento',
  KeyMap: 'Keymap', KeyMap2: 'Second Keymap', PlayBackMode: 'Playback Mode', TimbreShift: 'Timbre Shift', XFadeSense: 'CrossFade Sense',
  Transpos: 'Transpose', Control: 'Control Setup', PChgType: 'Program Change Type', VelocMap: 'Velocity Map', PressMap: 'Pressure Map', ModWhl: 'Mod Wheel', FtSw1: 'Foot Switch 1', FtSw2: 'Foot Switch 2', CPedal: 'Control Pedal', Press: 'Pressure', PBend: 'Pitch Bend', PChng: 'Program Change', Bttns: 'Buttons', V: 'Change Setups',
  DrumChan: 'Drum Channel', VelTouch: 'Velocity Touch', PressTouch: 'Pressure Touch', IntonaKey: 'Intonation Key', BasicChannel: 'Basic Channel', AllNotesOff: 'All Notes Off', ProgChgType: 'Program Change Type', VelocityMap: 'Velocity Map', PressureMap: 'Pressure Map', LocalKbdCh: 'Local Keyboard Channel', BendSmooth: 'Bend Smooth', PowerMode: 'Power Mode', BankSelect: 'Bank Select',
  'FX Chan': 'FX Channel', CurSong: 'Current Song', RecMode: 'Record Mode', PlayMode: 'Play Mode', KeyWait: 'Key Wait', CountOff: 'Count Off', Quant: 'Quantize', ClickCh: 'Click Channel', ClickPrg: 'Click Program', ClickKey: 'Click Key', ClickVel: 'Click Velocity', Mon: 'Monitor', Src: 'Source', CurrentDisk: 'Current Disk',
  OutPair: 'Out Pair', OutGain: 'Out Gain', PrgLock: 'Program Lock', PanLock: 'Pan Lock', VolLock: 'Volume Lock',
};
/** Other words a setting is searched by. */
const also = (group, label) => [/^Att/.test(label) ? 'attack' : /^Dec1/.test(label) ? 'decay' : /^Rel[123]/.test(label) ? 'release' : '', / FRQ| FREQ/i.test(group) ? (/^Coarse/.test(label) ? 'cutoff frequency filter' : 'filter') : '', / RES/i.test(group) ? 'resonance filter' : '', label === 'Gain' ? 'volume level' : ''].filter(Boolean).join(' ');

/** One setting of a program page: hidden while the program has no segment for it. */
function setting(p, { hide = () => false, ...o }) {
  const L = LOC[p.loc], own = L.scope === 'program', base = (d) => (d ? segmentAt(d, own ? -1 : layer(d), L.tag) : 0);
  const word = WORDS[clean(o.label)], x = tools.param(rowOf(p), { base, offset: undefined, ...o, label: word ?? clean(o.label), help: o.help ?? (word ? `"${clean(o.label)}" on the unit's display.` : undefined), hide: (d) => base(d) < 0 || hide(d) });
  const get = x.get, set = x.set, more = also(o.group, x.label);
  return { ...x, row: rowOf(p), fw: fwId(p), ...(own ? {} : { layered: true }), ...(more ? { also: more } : {}), get: (d) => (base(d) < 0 ? 0 : get(d)), set: (d, v) => { if (base(d) >= 0) set(d, v); } };
}

const LAYER_GROUP = { 4: 'Range', 5: 'Range', 6: 'Range', 7: 'Enable', '9:2': 'Enable', 1: 'Enable', 11: 'Enable', 12: 'Delay', 13: 'Delay', 14: 'Delay', '9:0': 'Playing', '9:3': 'Playing', '9:7': 'Playing', 8: 'Pedals and release' };
const isLocal = (loc) => [0x10a, 0x10d, 0x115, 0x117].includes(loc), isGlobal = (loc) => [0x10b, 0x10e, 0x118, 0x119].includes(loc);

export function programParams() {
  const out = [];
  const chooser = (section) => ({
    key: `layer@${section}`, section, group: 'Layer', label: 'Show layer', view: true, relayout: true, control: 'list', options: [[0, '1 of 1']],
    get: layer, set: (_d, v) => { view.layer = v; }, dynamic: (d) => ({ options: range(0, Math.max(1, layersOf(d))).map((n) => [n, `${n + 1} of ${Math.max(1, layersOf(d))}`]) }),
  });
  // far: the search finds the other cards' settings first
  const add = (page, section, place, more = {}) => {
    for (const e of pageEntries(page)) { const [group, label, x = {}] = place(e, clean(e.name)); out.push(setting(e.p, { key: `${section}.${fwId(e.p)}`, section, group, label, ...(/^(ASR\d|GASR2)$/.test(group) || /^(IgnRel|ThrAtt|Ignore Release|Hold through Attack)$/.test(label) ? { far: 1.2 } : /^(Common|ENVCTL .*)$/.test(group) ? { far: 0.6 } : {}), ...more, ...x })); }
  };
  add(PG.COMMON, 'common', (_e, n) => ['Common', n, n === 'Globals' ? { relayout: true, help: 'On: one LFO2, ASR2, FUN2 and FUN4 for all layers.' } : {}]);
  add(PG.EFFECT, 'effect', (e, n) => { const t = effectName(e) ?? n, m = /^(Mod \d|Wet\/Dry) (.+)$/.exec(t); return m ? [m[1] === 'Wet/Dry' ? 'Wet/Dry control' : `FX ${m[1]}`, m[2]] : ['Effect', t]; });
  out.push(chooser('layer'));
  add(PG.LAYER, 'layer', (e, n) => [LAYER_GROUP[`${e.p.off}:${e.p.sh}`] ?? LAYER_GROUP[e.p.off] ?? 'Playing', layerName(e) ?? n, e.p.off <= 6 && e.p.off >= 4 ? { relayout: true } : {}]);
  add(PG.VTRIG, 'layer', (_e, n) => ['Velocity triggers', n]);
  out.push(chooser('keymap'));
  add(PG.KEYMAP, 'keymap', (e, n) => ['Keymap', n, /^KeyMap/.test(n) ? { relayout: true } : {}]);
  // ------------------------------------------------ the algorithm and its blocks
  let said = null;
  const algorithm = (d) => { const a = segmentAt(d, layer(d), 0x40); return a < 0 ? 0 : d[a + 30]; };
  out.push(chooser('dsp'), {
    key: 'algorithm', section: 'dsp', group: 'Algorithm', label: 'Algorithm', control: 'list', relayout: true, fw: 'algorithm', layered: true, options: Object.keys(ALGORITHMS).map((n) => [Number(n), `${n} (${ALGORITHMS[n]})`]),
    help: 'How the four blocks are wired. A function the new algorithm has no place for becomes the first one it takes there.', get: algorithm,
    set: (d, v) => {
      const m = mapOf(d), l = layer(d);
      said = null;
      if (algorithm(d) === v) return;
      m.write(algorithmParam(v), l, null, v);
      const c = blocksForAlgorithm(m, l, v);
      for (const x of c) m.write(x.p, l, x.block, x.value);
      if (c.length) said = `Algorithm ${v}: ${c.map((x) => `F${x.block} set to ${clean(DSP_FUNCTIONS[x.value]?.name || x.value)}`).join(', ')}`;
    },
    after: () => { const t = said; said = null; return t; },
    dynamic: (d) => (segmentAt(d, layer(d), 0x40) < 0 ? { hidden: true } : algorithm(d) in ALGORITHMS ? {} : { options: [[algorithm(d), String(algorithm(d))], ...Object.keys(ALGORITHMS).map((n) => [Number(n), `${n} (${ALGORITHMS[n]})`])] }),
  });
  const block = (d, b) => segmentAt(d, layer(d), 0x4f + b), chosen = (d, b) => algorithmSelectors(algorithm(d)).find((x) => x.block === b)?.p ?? null, fnName = (v) => clean(DSP_FUNCTIONS[v]?.name ?? v);
  for (let b = 1; b <= 4; b++) out.push({
    key: `f${b}`, section: 'dsp', group: 'Algorithm', label: blockName(b), control: 'list', relayout: true, fw: `f${b}`, layered: true, options: Object.keys(DSP_FUNCTIONS).map((v) => [Number(v), fnName(v)]),
    get: (d) => { const a = block(d, b); return a < 0 ? 0 : d[a + 1]; }, set: (d, v) => { const a = block(d, b); if (a >= 0) d[a + 1] = v; },
    dynamic: (d) => { const p = chosen(d, b); if (!p || block(d, b) < 0) return { hidden: true }; const list = paramValues(p).map((v) => [v, clean(formatParam(p, v))]), now = d[block(d, b) + 1]; return { options: list.some(([v]) => v === now) ? list : [...list, [now, fnName(now)]] }; },
  });
  const pageOf = (d, b) => mapOf(d).dspBlocks(layer(d)).find((x) => x.block === b && x.page) ?? null, entry = (d, b, i) => { const t = pageOf(d, b), e = t && pageEntries(t.page, t.group)[i]; return e ? { t, e, row: rowOf(e.p) } : null; };
  for (let b = 1; b <= 4; b++) for (let i = 0; i < 21; i++) out.push({
    key: `f${b}.${i}`, section: 'dsp', group: blockName(b), label: `${blockName(b)} value ${i + 1}`, min: 0, max: 127, layered: true, fw: `f${b}.${i}`, entry: (d) => entry(d, b, i),
    get: (d) => { const x = entry(d, b, i); return x ? getAt(x.row, d, baseOf(d, b, x.e.p) + x.e.p.off) : 0; }, set: (d, v) => { const x = entry(d, b, i); if (x) setAt(x.row, d, baseOf(d, b, x.e.p) + x.e.p.off, v); },
    dynamic: (d, ctx) => {
      const x = entry(d, b, i), at = x ? baseOf(d, b, x.e.p) + x.e.p.off : -1;
      if (!x || at < x.e.p.off) return { hidden: true };
      const s = spec(x.row, LISTS), name = clean(x.e.name), ui = shown(x.row), group = `${clean(x.t.label)}`, more = also(` ${group}`, name);
      return { label: `${group} ${WORDS[name] ?? name}`, min: undefined, max: undefined, options: undefined, control: 'knob', format: undefined, ...(s.obj ? { control: 'list', options: objects(s.obj, s.values, ctx, s.get(d, at)) } : { ...ui, ...beyond(x.row, ui, s.get(d, at)) }), ...(more ? { also: more } : {}) };
    },
  });
  const baseOf = (d, b, p) => mapOf(d).base(p.loc, layer(d), b) ?? -1;
  // ------------------------------------------------ pitch, output, envelopes, LFO, ASR, FUN
  out.push(chooser('pitch')); add(PG.PITCH, 'pitch', (_e, n) => ['Pitch', n]);
  out.push(chooser('output'));
  add(PG.OUTPUT, 'output', (e, n) => { const t = outputName(e) ?? n; return e.p.loc === 0x108 ? ['Crossfade', t] : /^Upper /.test(t) ? ['Upper output', t.slice(6)] : ['Output', t]; });
  out.push(chooser('env'));
  const hideStages = { hide: natural };
  for (const [page, group] of [[PG.AMPENV, 'AMPENV'], [PG.ENV2, 'ENV2'], [PG.ENV3, 'ENV3']]) add(page, 'env', (e, n) => {
    if (e.p.loc === 0x112) return [group, 'Mode', { relayout: true, help: 'Natural: the envelope the sample came with.' }];
    const label = e.p.off === 1 ? (e.p.sh ? 'Loop Count' : 'Loop') : / level$/i.test(n) ? n.replace(/ level$/i, ' Level') : `${n} Time`;
    return [group, label, page === PG.AMPENV ? hideStages : {}];
  });
  add(PG.ENVCTL, 'env', (_e, n) => [`ENVCTL ${{ Att: 'Attack', Dec: 'Decay', Rel: 'Release' }[n.slice(0, 3)]}`, n.slice(4)]);
  out.push(chooser('mod'));
  for (const page of [PG.LFO, PG.ASR, PG.FUN]) add(page, 'mod', (e, n) => [n.split(' ')[0], n.slice(n.indexOf(' ') + 1), isLocal(e.p.loc) ? { hide: globals } : isGlobal(e.p.loc) ? { hide: (d) => !globals(d) } : {}]);
  // ------------------------------------------------ the bytes
  out.push(chooser('raw'), { key: 'size', section: 'raw', group: 'Stored bytes', label: 'Size', readOnly: true, input: 'number', min: 0, max: SIZE[T.PROGRAM], format: (v) => `${v} bytes`, get: lengthOf, set: () => {} },
    { key: 'raw', section: 'raw', group: 'Stored bytes', label: 'Byte', hidden: true, min: 0, max: 0x7fffffff, get: (d) => { let x = 5381; for (let i = HEAD; i < HEAD + lengthOf(d); i++) x = (x * 33 + d[i]) & 0x7fffffff; return x; }, set: (d, v) => { const at = HEAD + (v >> 8); if (at < HEAD + lengthOf(d)) d[at] = v & 255; } });
  return out;
}

const markOf = (v) => ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff'][v & 7];
/** The layers side by side: keys, velocity, algorithm and keymap; a click shows one. */
function layerStrip({ data: d, ctx, g, set }) {
  const m = mapOf(d), now = layer(d), n = layersOf(d);
  const tabs = range(0, n).map((l) => {
    const a = segmentAt(d, l, 9), c = segmentAt(d, l, 0x40), lo = d[a + 4], hi = d[a + 5], alg = c < 0 ? 0 : m.algorithm(l), km = c < 0 ? 0 : d[c + 12] << 8 | d[c + 13];
    if (l === now) g?.host?.keyboard?.highlight?.([lo, hi]);
    return h('button.layer-tab' + (l === now ? '.active' : ''), { type: 'button', 'aria-pressed': String(l === now), title: `Show layer ${l + 1}`, onclick: () => set('layer@layer', l) },
      h('div.lt-name', `Layer ${l + 1}`), h('div.lt-info', `${noteName(lo)}-${noteName(hi)}  vel ${markOf(d[a + 6] >> 3)}-${markOf(7 - (d[a + 6] & 7))}`),
      h('div.lt-info', `Alg ${alg}${ALGORITHMS[alg] ? ` ${ALGORITHMS[alg]}` : ''}  KM ${idText(T.KEYMAP, km, ctx)}`),
      h('div.range-bar', h('div', { style: { left: `${(lo / 127) * 100}%`, width: `${Math.max(1, ((hi - lo) / 127) * 100)}%` } })));
  });
  return h('div.layer-strip', tabs);
}
function algorithmCard({ data: d }) {
  const m = mapOf(d), l = layer(d), alg = m.algorithm(l), blocks = m.dspBlocks(l).filter((b) => b.block === b.start).map((b) => ({ block: b.block, name: clean(b.name) }));
  return h('div', algorithmDiagram(alg, blocks), h('p.small.muted', describeAlgorithm(alg, Object.fromEntries(blocks.map((b) => [b.block, b.name])))));
}
function bytesCard({ data: d, set }) {
  const out = h('div.col');
  for (const [l, s] of [...segmentsOf(d, -1).map((x) => [-1, x]), ...segmentsOf(d, layer(d)).map((x) => [layer(d), x])]) out.append(
    h('div.row', h('span.tag', `${l < 0 ? '' : `Layer ${l + 1}: `}${segmentName(s.tag)}, from byte ${s.at - HEAD}`)),
    hexRow({ bytes: d.slice(s.at, s.at + s.length), known: new Set(), onChange: (i, v) => set('raw', (s.at - HEAD + 1 + i) << 8 | v) }));
  return out;
}
/** A seven-stage envelope; a stage with no time and no level is not used and holds the level before it. */
const STAGES = ['Att1', 'Att2', 'Att3', 'Dec1', 'Rel1', 'Rel2', 'Rel3'];
const envelope = (name, bipolar) => (ps, d) => {
  const by = (t) => ps.find((p) => p.group === name && p.label === t), times = STAGES.map((t) => by(`${t} Time`)), levels = STAGES.map((t) => by(`${t} Level`));
  if (!times[0] || times[0].dynamic?.(d)?.hidden) return false;
  const raw = (p) => (p ? spec(p.row, LISTS).values[p.get(d)] ?? 0 : 0), level = (p) => (p ? p.get(d) : 0), unused = (i) => raw(times[i]) <= 3 && level(levels[i]) === 0;
  const held = (i, v = level(levels[i])) => (i < 0 ? 0 : raw(times[i]) <= 3 && v === 0 ? held(i - 1) : v);
  return {
    ...(bipolar ? { bipolar: true } : {}), start: 0, sustain: 3, unused, times: times.map((p) => p.key), levels: levels.map((p) => p?.key ?? 0),
    time: (v, key) => envTimeMs[spec(times.find((p) => p.key === key).row, LISTS).values[v]] / 1000, level: (v, key) => held(levels.findIndex((p) => p?.key === key), v) / 100,
  };
};
/** The parametric EQs of an algorithm as a curve, in the card of their first block (the width and the gain are in the cards after it). */
const EQS = { 'PARA BASS': 'lowshelf', 'PARA TREBLE': 'highshelf', 'PARA MID': 'peak', 'PARAMETRIC EQ': 'peak' };
const eqOf = (ps, d) => {
  const b = Number(/^f(\d)\./.exec(ps[0]?.key)?.[1]), x = b && mapOf(d).dspBlocks(layer(d)).find((y) => y.block === b && y.start === b), name = x && clean(x.name), type = EQS[name];
  if (!type) return null;
  const wide = name === 'PARAMETRIC EQ';
  return { range: 24, hz: (v) => 440 * 2 ** ((v - 9) / 12), db: (v) => v, qv: (v, _k, t) => { const oct = parseFloat(t) || 1; return 1 / (2 * Math.sinh(Math.LN2 / 2 * oct)); }, bands: [{ type, freq: `f${b}.0`, gain: `f${b + (wide ? 2 : 1)}.0`, ...(wide ? { q: `f${b + 1}.0` } : {}), label: name }] };
};
/** The layers over the keyboard (../generic/keyranges.js): one layer is shown at a time. */
export const layerZones = {
  low: 'layer.264:4::', high: 'layer.264:5::', vel: ['layer.264:6:3:3', 'layer.264:6:0:3'], show: 'layer@layer', count: layersOf, name: (n) => `Layer ${n + 1}`,
  at: (n, fn) => { const was = view.layer; view.layer = n; try { return fn(); } finally { view.layer = was; } },
};
export const programGroups = {
  F1: { eq: eqOf }, F2: { eq: eqOf }, F3: { eq: eqOf },
  Layer: { draw: layerStrip, wide: true }, Algorithm: { draw: algorithmCard, wide: true }, 'Stored bytes': { draw: bytesCard, wide: true, note: 'Every byte of the program\'s own part and of the layer shown. For what no page has a setting for.' },
  'FX Mod 1': { note: 'What a target does depends on the effect chosen.' },
  AMPENV: { envelope: envelope('AMPENV') }, ENV2: { envelope: envelope('ENV2', true) }, ENV3: { envelope: envelope('ENV3', true) },
  ...Object.fromEntries(['ENVCTL Attack', 'ENVCTL Decay', 'ENVCTL Release', 'LFO1', 'LFO2', 'GLFO2', 'ASR1', 'ASR2', 'GASR2'].map((g) => [g, { envelope: false }])),
};

// ------------------------------------------------------------------ the Master table: global settings and the 16 channels
const MASTER_PLACES = [
  ['master', 'Master', 0x08], ['master', 'Quick Access', 0x03], ['master', 'Setup mode', 0x02], ['master', 'Effects mode', 0x04], ['midi', 'Transmit', 0x05], ['midi', 'Receive', 0x06],
  ['song', 'Song', 0x0a], ['song', 'Song settings', 0x0e], ['sampling', 'Sampling', 0x0c], ['sampling', 'Disk', 0x0b],
];
const NO_LABEL = { [T.SETUP]: 'Current Setup', [T.EFFECT]: 'Effect', [T.SONG]: 'Song' };
export function masterParams() {
  const out = [], seen = new Set(), rows16 = (mode) => { const m = modePage(mode); return pageEntries(m.page, m.group).filter((e) => LOC[e.p.loc]?.obj === 'master'); };
  const one = (e, ch, o) => {
    const at = HEAD + masterOffset(e.p, ch) - e.p.off, name = clean(/^Param \d+$/.test(e.name) ? (e.p.s?.obj ? NO_LABEL[e.p.s.obj] ?? 'Object' : 'Bank') : e.name), big = !e.p.s?.obj && (paramValues(e.p)?.length ?? 0) > 1000;
    const p = tools.param(rowOf(e.p), { base: () => at, ...o, label: WORDS[name] ?? name, ...(WORDS[name] ? { help: `"${name}" on the unit's display.` } : {}), hide: (d) => at + e.p.off - HEAD + ((e.p.t & 3) === 2 ? 2 : 1) > lengthOf(d) });
    return { ...p, row: rowOf(e.p), fw: `${fwId(e.p)}|${ch}`, ...(big ? { input: 'number' } : {}), ...(name === 'Bank' ? { control: 'list', options: range(0, 10).map((n) => [n, String(n)]) } : {}) };
  };
  for (const [section, group, mode] of MASTER_PLACES) for (const e of rows16(mode)) {
    const id = `${fwId(e.p)}|${e.name === 'Locate' ? 'Locate' : ''}`;
    if (LOC[e.p.loc].stride || seen.has(id)) continue;
    seen.add(id);
    out.push(one(e, 1, { key: `m.${fwId(e.p)}${e.name === 'Locate' ? '.locate' : ''}`, section, group }));
  }
  const channel = rows16(0x07).filter((e) => LOC[e.p.loc].stride);
  for (let c = 1; c <= 16; c++) for (const e of channel) out.push(one(e, c, { key: `c${c}.${fwId(e.p)}`, section: `c${c}`, group: `Channel ${c}`, also: 'ch channels' }));
  return out;
}

// ------------------------------------------------------------------ keymaps: one velocity level and one zone (keys that share a sample) at a time
const keymapOf = (d) => new Keymap(d.subarray(HEAD, HEAD + lengthOf(d)));
const zonesAt = (km) => km.zones(view.level), zoneNow = (km) => { const z = zonesAt(km), i = Math.max(0, Math.min(view.range, z.length - 1)); return { z, i, at: z[i] }; };
const keys = (z) => `${noteName(Math.max(0, Math.round(z.lo)))} to ${noteName(Math.min(127, Math.round(z.hi)))}`;
/** The first and the last entry of a zone. */
const first = (z) => z.entries[0].index, last = (z) => z.entries.at(-1).index;
let held = null; // the keymap as a drag of a border found it: what the border passes over comes back when it goes back
/**
 * Zone i + 1 of the level shown begins at entry `to`: what a zone grows over plays as the nearest entry it had. Both keep one
 * entry at least; nothing outside the two changes.
 */
export function moveBorder(d, i, to) {
  const km = keymapOf(d), base = held?.length === lengthOf(d) ? new Keymap(held) : km, [a, b] = zonesAt(base).slice(i, i + 2);
  if (!a || !b) return;
  const at = Math.max(first(a) + 1, Math.min(last(b), to)), begins = first(b), out = Uint8Array.from(km.data), n = base.entrySize;
  for (let k = first(a); k <= last(b); k++) {
    const e = (k < begins) === (k < at) ? k : k < at ? begins - 1 : begins, from = base.entryOffset(base.levelTable[view.level], e);
    out.set(base.data.subarray(from, from + n), km.entryOffset(km.levelTable[view.level], k));
  }
  d.set(out, HEAD);
}
export function keymapParams() {
  const o = { section: 'main', group: 'Zone' }, all = range(0, 1000);
  const each = (d, f) => { const km = keymapOf(d); for (const e of zoneNow(km).at.entries) f(km, e); d.set(km.data, HEAD); };
  return [
    { key: 'level', section: 'main', group: 'Keys', label: 'Show velocity', view: true, relayout: true, control: 'list', options: LEVELS.map((t, i) => [i, t]), get: () => view.level, set: (_d, v) => { view.level = v; view.range = 0; } },
    { key: 'zone', section: 'main', group: 'Keys', label: 'Show zone', view: true, control: 'list', options: [[0, '1']], get: (d) => zoneNow(keymapOf(d)).i, set: (_d, v) => { view.range = v; }, dynamic: (d) => ({ options: zonesAt(keymapOf(d)).map((z, i) => [i, `${i + 1}: ${keys(z)}`]) }) },
    ...[['lo', 'Lowest key'], ['hi', 'Highest key']].map(([key, label]) => ({
      key, ...o, label, control: 'list', keyRange: false, options: [[0, '0']], get: (d) => { const { at } = zoneNow(keymapOf(d)); return key === 'lo' ? first(at) : last(at); },
      set: (d, v) => { const { i } = zoneNow(keymapOf(d)); if (key === 'lo') moveBorder(d, i - 1, v); else moveBorder(d, i, v + 1); },
      dynamic: (d) => {
        const km = keymapOf(d), { z, i, at } = zoneNow(km), next = z[i + (key === 'lo' ? -1 : 1)], step = Math.max(1, km.centsPerEntry / 100);
        const [a, b] = key === 'lo' ? [next ? first(next) + 1 : first(at), next ? last(at) : first(at)] : [next ? first(at) : last(at), next ? last(next) - 1 : last(at)];
        return { options: range(a, b - a + 1).map((k) => [k, noteName(Math.max(0, Math.min(127, Math.round(km.entryNote(k) + (key === 'hi' ? step - 1 : 0)))))]), readOnly: !next };
      },
      help: 'The next zone begins or ends beside it.',
    })),
    { key: 'sample', ...o, label: 'Sample', control: 'list', relayout: true, options: objects(T.SOUNDBLOCK, all, null, 0), get: (d) => zoneNow(keymapOf(d)).at.sampleId, set: (d, v) => each(d, (km, e) => km.setSample(e, v)), dynamic: (d, ctx) => { const km = keymapOf(d); return { options: objects(T.SOUNDBLOCK, all, ctx, zoneNow(km).at.sampleId), readOnly: !(km.method & 2), ...(km.method & 2 ? {} : { help: 'This keymap has one sample for all keys.' }) }; } },
    { key: 'sub', ...o, label: 'Sample root', readOnly: true, input: 'number', min: 0, max: 255, get: (d) => zoneNow(keymapOf(d)).at.subSample ?? 0, set: () => {}, dynamic: (d) => (keymapOf(d).method & 1 ? {} : { hidden: true }), help: 'Which part of the sample plays.' },
    { key: 'tuning', ...o, label: 'Tuning', input: 'number', min: -32768, max: 32767, format: (v) => `${v}ct`, get: (d) => zoneNow(keymapOf(d)).at.entries[0].tuning ?? 0, set: (d, v) => each(d, (km, e) => km.setTuning(e, v)), help: 'In cents, for every key of the zone.', dynamic: (d) => { const m = keymapOf(d).method; return m & 16 ? {} : m & 8 ? { min: -128, max: 127 } : { hidden: true }; } },
    { key: 'volume', ...o, label: 'Volume', input: 'number', min: -128, max: 127, format: (v) => fmt.halfDb(v), get: (d) => zoneNow(keymapOf(d)).at.entries[0].volume ?? 0, set: (d, v) => each(d, (km, e) => km.setVolume(e, v)), help: 'In steps of half a decibel, for every key of the zone.', dynamic: (d) => (keymapOf(d).method & 4 ? {} : { hidden: true }) },
  ];
}
/** The zones of the level shown over the keys, a colour for each sample. */
function keymapStrip({ data: d, ctx, set, prev }) {
  const km = keymapOf(d), { z, i } = zoneNow(km), ids = [...new Set(z.map((x) => x.sampleId))], wide = km.centsPerEntry / 100 || 1, box = prev ?? h('div.col');
  const border = (param, n, by) => (z[n] && z[n + 1] ? {
    at: first(z[n + 1]), min: first(z[n]) + 1, max: last(z[n + 1]), key: (at) => Math.round(km.entryNote(at)), place: (key) => Math.round((key - km.entryNote(0)) / wide),
    text: `${keys(z[n])}, ${keys(z[n + 1])}`, set: (at) => box.set(param, at + by),
  } : null);
  box.set = set; box.data = d;
  box.strip = keyStrip({
    prev: box.strip, now: i, pick: (n) => box.set('zone', n), nameOf: noteName, drag: (on) => { held = on ? Uint8Array.from(box.data.subarray(HEAD, HEAD + lengthOf(box.data))) : null; },
    parts: z.map((x, n) => ({ lo: Math.max(0, Math.round(x.lo)), hi: Math.min(127, Math.round(x.hi)), color: COLORS[ids.indexOf(x.sampleId) % COLORS.length], name: `Zone ${n + 1}: ${keys(x)}`, title: `${keys(x)}: ${idText(T.SOUNDBLOCK, x.sampleId, ctx)}` })),
    ends: { low: border('lo', i - 1, 0), high: border('hi', i, -1) },
  });
  if (!prev) box.append(box.strip, box.said = h('div.small.muted'));
  box.said.textContent = `${z.length > 1 ? 'Drag an end of the zone shown to move its border. ' : ''}${km.numEntries} entries of ${km.centsPerEntry} ct, ${km.entrySize} bytes each, ${km.tables.length} velocity table${km.tables.length === 1 ? '' : 's'}`;
  return box;
}
export const keymapGroups = { Keys: { draw: keymapStrip, wide: true } };

// ------------------------------------------------------------------ velocity and pressure maps, intonation tables, Quick Access banks
const valueParams = (type, group) => valueEntries(type).map((e, i) => ({
  ...tools.param([e.p.loc, 0, ...rowOf(e.p).slice(2)], { base: () => HEAD + e.offset, key: `v${i}`, section: 'main', group, label: clean(e.name) }), input: 'number', row: rowOf(e.p), fw: `${type}|${i}`,
}));
const qaBytes = (d) => d.subarray(HEAD, HEAD + lengthOf(d));
export const smallParams = {
  [T.VELMAP]: () => valueParams(T.VELMAP, 'Curve'), [T.PRESSMAP]: () => valueParams(T.PRESSMAP, 'Curve'), [T.INTONATION]: () => valueParams(T.INTONATION, 'Notes'),
  /** Ten entries in the order of the unit's number keys: 1 to 9, then 0. */
  [T.QABANK]: () => [1, 2, 3, 4, 5, 6, 7, 8, 9, 0].flatMap((i) => {
    const o = { section: 'main', group: `Entry ${i}` }, now = (d) => qaDecode(qaBytes(d)).entries[i], ids = range(0, 1000), first = (t) => Number(Object.keys(NAMES[t])[0] ?? 0);
    return [
      { key: `e${i}t`, ...o, label: 'Type', control: 'list', relayout: true, options: QA_TYPES.map((t) => [t, qaTypeName(t)]), get: (d) => now(d).type, set: (d, v) => { if (now(d).type !== v) qaSetEntry(qaBytes(d), i, v, first(v)); } },
      { key: `e${i}`, ...o, label: 'Object', control: 'list', options: objects(T.PROGRAM, ids, null, 0), get: (d) => now(d).id, set: (d, v) => { qaSetEntry(qaBytes(d), i, now(d).type, v); }, dynamic: (d, ctx) => { const e = now(d); return { options: objects(e.type, ids, ctx, e.id) }; } },
    ];
  }),
};

/** A map's eight points as a line; drag a point, or type its value below. */
const curve = (type) => ({ data: d, prev, set }) => {
  const W = 560, H = 220, PAD = 28, es = valueEntries(type), v = es.map((e) => d[HEAD + e.offset]), x = (i) => PAD + (i * (W - 2 * PAD)) / (es.length - 1), y = (n) => H - PAD - (n * (H - 2 * PAD)) / 127;
  const box = prev ?? h('div', svg('svg', { class: 'k2-curve', viewBox: `0 0 ${W} ${H}`, width: W, height: H })), graph = box.firstChild;
  if (!box.dots) {
    graph.append(...[0, 32, 64, 96, 127].flatMap((n) => [svg('line', { x1: PAD, x2: W - PAD, y1: y(n), y2: y(n), class: 'grid' }), svg('text', { x: 4, y: y(n) + 4, class: 'axis' }, String(n))]));
    box.line = svg('polyline', { class: 'line' }); graph.append(box.line);
    box.dots = es.map((e, i) => {
      const dot = svg('circle', { cx: x(i), r: 7, class: 'dot' }, svg('title', ''));
      dot.addEventListener('pointerdown', (ev) => {
        ev.preventDefault(); dot.setPointerCapture(ev.pointerId);
        const move = (m) => { const r = graph.getBoundingClientRect(); box.set(`v${i}`, Math.max(0, Math.min(127, Math.round(((H - PAD - ((m.clientY - r.top) * H) / r.height) * 127) / (H - 2 * PAD))))); };
        const up = () => { dot.removeEventListener('pointermove', move); dot.removeEventListener('pointerup', up); };
        dot.addEventListener('pointermove', move); dot.addEventListener('pointerup', up);
      });
      graph.append(dot, svg('text', { x: x(i), y: H - 6, class: 'label', 'text-anchor': 'middle' }, clean(e.name)));
      return dot;
    });
  }
  box.set = set;
  box.line.setAttribute('points', v.map((n, i) => `${x(i)},${y(n)}`).join(' '));
  box.dots.forEach((dot, i) => { dot.setAttribute('cy', y(v[i])); dot.firstChild.textContent = `${clean(es[i].name)}: ${v[i]}${valueUnit(type)}`; });
  return box;
};
/** The twelve notes on a keyboard, each with its offset; a click goes to its box. */
function notesDraw({ data: d, prev }) {
  const es = valueEntries(T.INTONATION), white = es.map((e, i) => ({ e, i })).filter((k) => !k.e.black), box = prev ?? h('div.k2-keys');
  clear(box).append(...es.map((e, i) => {
    const pos = white.findIndex((k) => (e.black ? k.i > i : k.i === i)), v = (d[HEAD + e.offset] << 24 | d[HEAD + e.offset + 1] << 16) >> 16;
    return h(`div.k2-key.${e.black ? 'black' : 'white'}`, { style: { left: `${(pos * 84 - (e.black ? 32 : 0)) / 5.88}%` } }, h('div.k2-note', clean(e.name)), h('div.mono', String(v)));
  }));
  return box;
}
export const smallGroups = { [T.VELMAP]: { Curve: { draw: curve(T.VELMAP), wide: true } }, [T.PRESSMAP]: { Curve: { draw: curve(T.PRESSMAP), wide: true } }, [T.INTONATION]: { Notes: { draw: notesDraw, wide: true, note: 'How far each note is from equal temperament, in cents.' } }, [T.QABANK]: {} };
