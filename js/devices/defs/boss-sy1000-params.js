// BOSS SY-1000: parameters of the patches, the system settings, the variations and the play page, for its two modes
// (guitar and bass), built from boss-sy1000-data.js and the GT effects module (boss-gt-fx.js). An object's data is its
// SysEx blocks one after the other as they travel: one byte per value up to 127, wider values as nibbles, high first.
// docs/devices/boss-sy1000.md has the address map and the source of each fact.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { dt1, intToAddr } from '../../core/midi/roland.js';
import { programChoices } from '../generic/program-list.js';
import * as G from './boss-gt-fx-data.js';
import * as S from './boss-sy1000-data.js';
import { BRIGHT_AMPS, FX_TYPES, effectParams, fxSlotParams, gtValues, rowParam, rowReader } from './boss-gt-fx.js';

export const MODEL = [0, 0, 0, 0x69];
export const MODES = ['Guitar', 'Bass'];
export const A = (a, b = 0, c = 0, d = 0) => a * 2 ** 21 + b * 2 ** 14 + c * 128 + d;
const syValues = rowReader(S);
const rowsOf = (block) => G.BLOCKS[block] ?? S.BLOCKS[block];
const reader = (block) => (G.BLOCKS[block] ? gtValues : syValues);
const sizeOf = (block) => Math.max(...rowsOf(block).map((r) => r[0] + r[1]));
/** Blocks one after the other: [[block, name, address]] -> {parts, size, at(name)}. */
function lay(list, base = 0) {
  let size = 0;
  const parts = list.map(([block, name, address]) => { const p = { block, name, address: base + address, size: sizeOf(block), offset: size }; size += p.size; return p; });
  const names = new Map(parts.map((p) => [p.name, p]));
  return { parts, size, at: (name) => names.get(name).offset };
}
/** A parameter's send(): the bytes of one or more places at their own addresses. */
function sender(L, places) {
  return (_v, ctx, data) => {
    const msgs = places.map(([at, n]) => { const part = L.parts.findLast((q) => q.offset <= at); return dt1(MODEL, ctx.deviceId, intToAddr(part.address + at - part.offset), Array.from(data.slice(at, at + n))); });
    return msgs.length === 1 ? msgs[0] : msgs;
  };
}
const section = (key, label) => ({ key, label });
const hideIn = (test) => ({ dynamic: (d) => (test(d) ? { hidden: true } : {}) });

// ------------------------------------------------------------------ patches
export const USER = 200, PRESETS = 200;
const number = (n) => `${Math.floor(n / 4) + 1}`.padStart(2, '0') + `-${(n % 4) + 1}`;
export const PATCH_NUMBERS = Array.from({ length: USER + PRESETS }, (_, n) => (n < USER ? `U${number(n)}` : `P${number(n - USER)}`));
const slotOf = (v) => (v < USER ? [0, v] : [1, v - USER]);
const ALL_PATCHES = PATCH_NUMBERS.map((_, i) => i);
const plainPatches = ALL_PATCHES.map((v) => [v, PATCH_NUMBERS[v]]);
/** Every patch with its number and, once read, its name. */
export const patchChoices = (ctx, object) => (ctx?.names?.[object]?.size ? programChoices(ctx, { object, values: ALL_PATCHES, label: (v) => PATCH_NUMBERS[v], slot: slotOf }) : plainPatches);
export const patchList = (object) => ({ format: undefined, parse: undefined, options: plainPatches, dynamic: (_d, ctx) => ({ options: patchChoices(ctx, object) }) });

export const TEMP = [A(0x10, 0), A(0x10, 2)];
export const userPatch = (m, i) => A(m ? 0x28 : 0x20) + i * A(0, 2);
/** Patch names of a mode: 400 of 16 characters, the user patches first. */
export const NAMES = [A(0x52), A(0x53)];
export const PATCH = MODES.map((mode, m) => lay(S.PATCH_BLOCKS[mode], TEMP[m]));

// ------------------------------------------------------------------ one INST: common settings, its type, alternate tuning
const PU = [[0, 1, 2, 3, 5], [0, 4, 5], [0, 1, 2, 3, 5, 6]]; // pickup choices of a guitar type
const GTR_TYPES = [
  { fretless: 11, pickups: (t) => PU[t < 2 ? 0 : t === 8 ? 2 : 1] }, // guitar mode
  { fretless: 2, pickups: (t) => PU[t] }, // bass mode
];
const electric = (at, g, { fretless }) => (at === 1 ? g(0) !== fretless : at < 2 || at > 7 || g(0) === fretless);
const E_BASS = [null, [0, 1, 5, 6, 7, 8], [0, 1, 5, 6, 7, 8], [0, 1, 5, 6, 7, 8], [5], [5], [4], [4], [7], [7], [5], [8], [8], [8], [9], [9], [9], [9], [9], [9], [2, 3, 4, 9], [0, 1, 2, 3, 6, 9]];
const ladder = (t) => t >= 4;
const DEPTHS = { 62: 59, 94: 60, 126: 61 }; // first step byte of a row of the sequencer -> what picks its sequencer
const seqOf = (at, g) => { const first = at < 94 ? 62 : at < 126 ? 94 : 126; return [g(DEPTHS[first]), Math.floor((at - first) / 2)]; };
/** Whether a byte of an INST type applies: (offset, get) => bool. Types without an entry always show everything. */
const INST_SHOWN = {
  PatchInstDynaSynth: (at, g) => {
    const w = g(4);
    if ((at >= 5 && at <= 26) || at === 35) {
      if (w === 9) return false; // INPUT: the string itself
      if (at >= 7 && at <= 9) return w === 4;
      const only = { 10: 5, 11: 6, 12: 7, 13: 7, 14: 8 }[at];
      return only === undefined ? at !== 19 || w !== 6 : w === only;
    }
    if (at === 30) return !ladder(g(29));
    if (at >= 62 && at <= 157) { const [seq, step] = seqOf(at, g); return seq > 0 && step < g(seq === 1 ? 160 : 182); }
    if (at >= 164 && at <= 179) return g(158) === 1 && at - 164 < g(160);
    if (at >= 186 && at <= 201) return g(180) === 1 && at - 186 < g(182);
    return true;
  },
  PatchInstOscSynth: (at, g) => {
    const dual = g(0) !== 0;
    if (at === 4 || at === 5) return g(1) === 4;
    if (at === 13 || at === 14) return dual && g(10) === 4;
    if ((at >= 10 && at <= 18) || at === 49 || at === 59) return dual;
    if (at === 23) return g(19) === 1;
    return at !== 28 || !ladder(g(27));
  },
  PatchInstGr300: (at, g) => (at === 1 || (at >= 7 && at <= 18) ? g(0) !== 2 : true),
  PatchInstEGtr: (at, g) => electric(at, g, GTR_TYPES[0]),
  PatchInstVioGtr: (at, g) => electric(at, g, GTR_TYPES[0]),
  PatchInstEGtrBass: (at, g) => electric(at, g, GTR_TYPES[1]),
  PatchInstAcoustic: (at, g) => { const t = g(0), sitar = t === 8, body = t !== 6 && t !== 7; return at === 1 ? body : at === 2 ? [5, 7, 8].includes(t) : at >= 3 && at <= 7 ? sitar : at === 8 ? !body : at !== 9 || t === 6; },
  PatchInstEBass: (at, g) => (at === 1 || at === 2 ? g(0) === 0 : at < 3 || at > 8 || g(0) === 2),
  PatchInstEBassBass: (at, g) => at === 0 || at > 21 || E_BASS[at].includes(g(0)),
  PatchInstPolyFx: (at, g) => { const t = g(0); return at === 1 || at === 4 || at === 5 ? t !== 4 : at === 2 || at === 3 ? t === 0 : at < 6 || at > 15 || t === 4; },
};
const RELAYOUT = { PatchInstDynaSynth: [4, 29, 59, 60, 61, 158, 160, 180, 182], PatchInstOscSynth: [0, 1, 10, 19, 27], PatchInstGr300: [0], PatchInstEGtr: [0], PatchInstVioGtr: [0], PatchInstEGtrBass: [0], PatchInstAcoustic: [0], PatchInstEBass: [0], PatchInstEBassBass: [0], PatchInstPolyFx: [0] };
/** Where the amplifier, noise suppressor and EQ of an INST type start. */
const AMP_AT = { PatchInstEGtr: 10, PatchInstEGtrBass: 10, PatchInstAcoustic: 12, PatchInstEBass: 11, PatchInstEBassBass: 22, PatchInstAcBass: 8 };
const NS_AT = { ...Object.fromEntries(Object.entries(AMP_AT).map(([k, v]) => [k, v + 20])), PatchInstVioGtr: 22, PatchInstPolyFx: 16 };
/** The card a byte of an INST type is on. */
function instCard(block, row, type) {
  const at = row[0], amp = AMP_AT[block], ns = NS_AT[block];
  if (block === 'PatchInstDynaSynth') {
    if (at === 19 || at === 23) return 'OSC';
    if (at >= 62 && at <= 157) return at < 94 ? 'SEQ pitch steps' : at < 126 ? 'SEQ filter cutoff steps' : 'SEQ level steps';
    if (at >= 164 && at <= 179) return 'SEQ1 step curves';
    if (at >= 186 && at <= 201) return 'SEQ2 step curves';
  }
  if (ns !== undefined && at >= ns + 3) return 'INST EQ';
  if (ns !== undefined && at >= ns) return 'INST NS';
  if (amp !== undefined && at >= amp) return 'INST AMP';
  const part = row[7].split(':')[1];
  return part && part !== 'SEQ COMMON' ? part : part ? 'SEQ' : type;
}
function instParams(L, m, n, patchType) {
  const root = `inst(${n})%`, key = `inst${n}`, common = L.at(`${root}inst`), typeAt = common + 1;
  const send = (at, bytes) => sender(L, [[at, bytes]]);
  const parts = L.parts.filter((p) => p.name.startsWith(root));
  const typeRow = rowsOf(parts[0].block).find((r) => r[0] === 1), names = syValues(typeRow).options.map(([, t]) => t);
  const place = (part, extraKey) => ({ at: part.offset, key: `${key}${extraKey}`, section: key, send });
  const out = rowsOf(parts[0].block).map((row) => rowParam(syValues, row, { ...place(parts[0], 'c'), group: row[0] < 6 ? `INST${n}` : row[0] < 12 ? 'String levels' : 'String pan' },
    { ...(row[0] === 1 ? { relayout: true } : {}), ...(row[0] >= 6 ? hideIn((d) => d[patchType] !== 0) : {}) }));
  names.forEach((type, t) => {
    const part = parts[t + 1], { block } = part, shown = INST_SHOWN[block], amp = AMP_AT[block], g = (d) => (o) => d[part.offset + o];
    const guitar = { PatchInstEGtr: 0, PatchInstVioGtr: 0, PatchInstEGtrBass: 1 }[block];
    for (const row of rowsOf(block)) {
      const at = row[0], x = {};
      if (RELAYOUT[block]?.includes(at) || (amp !== undefined && (at === amp + 1 || at === amp + 14))) x.relayout = true;
      // SYNC and RING work on INST2 and INST3 only: they need INST1
      const paired = block === 'PatchInstDynaSynth' && (at === 19 || at === 23);
      if (row[7] === 'fixed' && !(paired && n > 1)) { out.push(rowParam(syValues, row, { ...place(part, `t${t}`), group: type })); continue; }
      const p = rowParam(syValues, paired ? [at, 1, 0, 1, 0, row[5], S.LISTS.indexOf('OFF|ON'), ''] : row, { ...place(part, `t${t}`), group: instCard(block, row, type) }, x);
      if (row[5].startsWith('AMP ON') || row[5].startsWith('NS ON') || row[5].startsWith('EQ ON')) p.label = 'ON/OFF';
      if (guitar !== undefined && at === 1) p.generator = false;
      p.dynamic = (d) => {
        if (d[typeAt] !== t) return { hidden: true };
        const get = g(d);
        if (shown && !shown(at, get)) return { hidden: true };
        if (amp !== undefined) {
          if (at === amp + 10 && !BRIGHT_AMPS.includes(get(amp + 1))) return { hidden: true };
          if ((at === amp + 15 || at === amp + 17 || (block === 'PatchInstEBass' && (at === amp + 18 || at === amp + 19))) && !get(amp + 14)) return { hidden: true };
        }
        if (guitar !== undefined && at === 1) { const l = GTR_TYPES[guitar].pickups(get(0)); return { options: p.options.filter(([v]) => l.includes(v) || v === get(1)) }; }
        return {};
      };
      out.push(p);
    }
  });
  // alternate tuning: own pitches with the USER tuning only, a 12-string only with the guitar and bass types
  const alt = parts.at(-1), user = m ? 24 : 36, twelve = [3, 4, 5];
  for (const row of rowsOf(alt.block)) {
    const at = row[0], group = at < 2 ? 'ALT TUNE' : at < 8 ? 'ALT TUNE pitch' : at < 14 ? 'ALT TUNE fine' : at < 16 ? '12STR' : at < 40 ? `12STR ${['pitch', 'fine', 'level', 'delay'][Math.floor((at - 16) / 6)]}` : 'STR BEND';
    out.push(rowParam(syValues, row, { ...place(alt, 'a'), group }, { ...(at === 1 || at === 15 ? { relayout: true } : {}),
      ...(at >= 2 && at < 14 ? hideIn((d) => d[alt.offset + 1] !== user) : at >= 14 && at < 16 ? hideIn((d) => !twelve.includes(d[typeAt])) : at >= 16 && at < 40 ? hideIn((d) => !twelve.includes(d[typeAt]) || d[alt.offset + 15] !== 1) : {}) }));
  }
  return out;
}

// ------------------------------------------------------------------ the chain: 30 places
// 21 effects and outputs, DIVIDER, BRANCH and MIXER, and six splits. The splits end the parts of the chain in this order:
// after input 1, after input 2 (both into BALANCER 1), after BALANCER 1, after input 3 (into BALANCER 2), after BALANCER 2,
// after input 4 (into BALANCER 3); the rest comes after BALANCER 3. The unit takes only a complete chain.
const SPLIT = 24, DIVIDER = 17, BRANCH = 18, MIXER = 19, SEPARATORS = [DIVIDER, BRANCH, MIXER, SPLIT];
export const CHAIN_NAMES = S.LISTS[S.BLOCKS.PatchEfct.find((r) => r[0] === 73)[6]].split('|');
const ITEMS = CHAIN_NAMES.map((_, i) => i).filter((i) => !SEPARATORS.includes(i));
const PARTS = ['After input 1', 'After input 2', 'After BALANCER 1', 'After input 3', 'After BALANCER 2', 'After input 4', 'After BALANCER 3'];
const CHAIN = 73, INPUTS = 69, LENGTH = 30;
const LINKS = [[57, 20, 21], [54, 22, 23]]; // stereo link byte, its L and R outputs
/** {lists: the items of the ten stretches between separators, seps: the nine separators}. */
export function readChain(d, at) {
  const lists = [[]], seps = [];
  for (let i = 0; i < LENGTH; i++) { const v = d[at + CHAIN + i]; if (SEPARATORS.includes(v)) { seps.push(v); lists.push([]); } else lists.at(-1).push(v); }
  return { lists, seps };
}
export function writeChain(d, at, { lists, seps }) { d.set(lists.flatMap((l, i) => (i ? [seps[i - 1], ...l] : l)).slice(0, LENGTH), at + CHAIN); return d; }
export function validChain(d, at) {
  const c = Array.from(d.slice(at + CHAIN, at + CHAIN + LENGTH)), b = c.filter((v) => v >= DIVIDER && v <= MIXER);
  return ITEMS.every((v) => c.filter((x) => x === v).length === 1) && c.filter((v) => v === SPLIT).length === 6 && b.join() === `${DIVIDER},${BRANCH},${MIXER}`
    && !c.slice(c.indexOf(DIVIDER), c.indexOf(MIXER)).includes(SPLIT);
}
/** The names of the stretches: they depend on where the divider is. */
export function chainPlaces({ seps }) {
  const out = [];
  let part = 0;
  for (let i = 0; i <= seps.length; i++) {
    const before = seps[i - 1], next = seps[i];
    if (before === SPLIT) part++;
    out.push(before === DIVIDER ? 'DIVIDER A' : before === BRANCH ? 'DIVIDER B' : before === MIXER ? `${PARTS[part]}, after MIXER` : next === DIVIDER ? `${PARTS[part]}, before DIVIDER` : PARTS[part]);
  }
  return out;
}
const dividerPart = ({ seps }) => seps.slice(0, seps.indexOf(DIVIDER)).filter((v) => v === SPLIT).length;
function moveDivider(c, part) {
  const from = c.seps.indexOf(DIVIDER);
  if (from < 0 || dividerPart(c) === part) return c;
  const lists = [...c.lists.slice(0, from), c.lists.slice(from, from + 4).flat(), ...c.lists.slice(from + 4)]; // seven parts
  lists.splice(part, 1, [], [], [], lists[part]);
  return { lists, seps: [...Array(part).fill(SPLIT), DIVIDER, BRANCH, MIXER, ...Array(6 - part).fill(SPLIT)] };
}
/** A linked right output follows its left one. */
function keepLinks(d, at, c) {
  for (const [link, l, r] of LINKS) {
    if (!d[at + link]) continue;
    for (const x of c.lists) if (x.includes(r)) x.splice(x.indexOf(r), 1);
    const to = c.lists.find((x) => x.includes(l));
    to?.splice(to.indexOf(l) + 1, 0, r);
  }
  return c;
}
function chainParams(L) {
  const at = L.at('efct'), send = sender(L, [[at + CHAIN, LENGTH]]), read = (d) => readChain(d, at), store = (d, c) => writeChain(d, at, keepLinks(d, at, c));
  const base = { section: 'chain', offset: at + CHAIN, relayout: true, send, generator: false };
  const boxes = rowsOf('PatchEfct').find((r) => r[0] === 70)[6], names = S.LISTS[boxes].split('|');
  const follows = (d, id) => LINKS.some(([link, , r]) => r === id && d[at + link]);
  return [
    ...[0, 1, 2, 3].map((i) => ({ ...base, key: `input_${i}`, label: `Input ${i + 1}`, group: 'Inputs', offset: at + INPUTS + i, options: names.map((n, v) => [v, n]), default: i, send: sender(L, [[at + INPUTS, 4]]),
      get: (d) => d[at + INPUTS + i], set: (d, v) => { const l = d.slice(at + INPUTS, at + INPUTS + 4), j = l.indexOf(v); if (j >= 0) d[at + INPUTS + j] = l[i]; d[at + INPUTS + i] = v; } })),
    { ...base, key: 'chain_div', label: 'DIVIDER and MIXER', group: 'Place', options: PARTS.map((n, i) => [i, n]), default: 6, get: (d) => dividerPart(read(d)), set: (d, v) => store(d, moveDivider(read(d), v)) },
    ...ITEMS.flatMap((id) => {
      const where = (c) => c.lists.findIndex((l) => l.includes(id)), label = CHAIN_NAMES[id];
      return [
        { ...base, key: `chain_${id}`, label, group: 'Place', options: Array.from({ length: 10 }, (_, i) => [i, `Place ${i + 1}`]), default: 0, get: (d) => Math.max(0, where(read(d))),
          set: (d, v) => { const c = read(d), w = where(c); if (w === v || w < 0 || !c.lists[v]) return; c.lists[w] = c.lists[w].filter((x) => x !== id); c.lists[v].push(id); store(d, c); },
          dynamic: (d) => (follows(d, id) ? { hidden: true } : { options: chainPlaces(read(d)).map((n, i) => [i, n]) }) },
        { ...base, key: `order_${id}`, label, group: 'Order at the same place', options: Array.from({ length: ITEMS.length }, (_, i) => [i + 1, String(i + 1)]), default: 1,
          get: (d) => { const c = read(d), w = where(c); return w < 0 ? 1 : c.lists[w].indexOf(id) + 1; },
          set: (d, v) => { const c = read(d), w = where(c); if (w < 0) return; const l = c.lists[w].filter((x) => x !== id); l.splice(v - 1, 0, id); c.lists[w] = l; store(d, c); },
          dynamic: (d) => { const c = read(d), n = c.lists[where(c)]?.length ?? 1; return { hidden: n < 2 || follows(d, id), options: Array.from({ length: n }, (_, i) => [i + 1, String(i + 1)]) }; } },
      ];
    }),
  ];
}

// ------------------------------------------------------------------ what an assignment can change
const ON_OFF = [0, 1, 0, 1, 0, '', S.LISTS.indexOf('OFF|ON'), ''];
const CENTRE = 32768;
/** Of a mode: number -> {category, label, block, row}. */
export const TARGETS = [S.TARGETS_GUITAR, S.TARGETS_BASS].map((list, m) => {
  const byAt = new Map(), out = new Map();
  for (const [block, , address] of S.PATCH_BLOCKS[MODES[m]]) for (const row of rowsOf(block)) byAt.set(address + row[0], { block, row });
  for (const [category, first, items] of list) items.split('|').forEach((t, i) => {
    const k = t.lastIndexOf('~'), name = k < 0 ? t : t.slice(0, k), hit = k < 0 ? null : byAt.get(Number(t.slice(k + 1)));
    out.set(first + i, { category, label: name || hit.row[5], block: hit?.block, row: hit && hit.row[7] !== 'fixed' ? hit.row : ON_OFF });
  });
  return out;
});
/** Range and texts of TARGET MIN / MAX: the target's own values. A signed value travels with its sign, everything around 32768. */
const targetValues = new Map();
export function targetRange(m, t) {
  const id = `${m}:${t}`;
  if (!targetValues.has(id)) {
    const { block, row } = TARGETS[m].get(t) ?? { row: ON_OFF }, v = reader(block)(row), lists = block && G.BLOCKS[block] ? G : S;
    const f = typeof row[6] === 'string' ? lists.FMTS[row[6].slice(1)] : null, move = CENTRE + (f && f[1] === 1 ? f[0] : 0);
    targetValues.set(id, { min: v.min + move, max: v.max + move, options: v.options?.map(([x, n]) => [x + move, n]), format: v.options ? undefined : (x) => (v.format ? v.format(x - move) : String(x - move)),
      parse: v.options ? undefined : (s) => { const x = v.parse ? v.parse(s) : parseInt(s, 10); return Number.isFinite(x) ? x + move : undefined; } });
  }
  return targetValues.get(id);
}
const CATEGORIES = TARGETS.map((map) => { const c = new Map(); for (const [t, x] of map) { if (!c.has(x.category)) c.set(x.category, []); c.get(x.category).push([t, x.label]); } return [...c]; });
const allTargets = TARGETS.map((map) => [...map].map(([t, x]) => [t, `${x.category}: ${x.label}`]));
const MIDI_CC = TARGETS.map((map) => [...map].find(([, t]) => t.label === 'MIDI CC#')[0]); // MIDI PC# is the next one

const ASSIGN_LABEL = { SW: 'On', TARGET: 'Target', 'TARGET MIN': 'Target min', 'TARGET MAX': 'Target max', SOURCE: 'Source', MODE: 'Mode', 'ACT RANGE LO': 'Active from', 'ACT RANGE HI': 'Active to', 'RISE TIME': 'Rise time', 'FALL TIME': 'Fall time', 'WAVE RATE': 'Wave rate', 'WAVE FORM': 'Wave shape', 'MIDI CH': 'MIDI channel', 'MIDI CC#': 'Controller', 'MIDI CC VALUE MIN': 'Controller min', 'MIDI CC VALUE MAX': 'Controller max', 'MIDI PC#': 'Program', 'MIDI BANK MSB': 'Bank MSB', 'MIDI BANK LSB': 'Bank LSB' };
const PEDALS = [13, 14, 17, 18], WAVE = 18, STRINGS = 19; // sources: EXP1, EXP2, GK VOL and the wave pedal; strings from 19
function assignParams(L, m, n) {
  const at = L.at(`assign(${n})`), key = `assign${n}`, send = (o, b) => sender(L, [[o, b]]);
  const P = Object.fromEntries(rowsOf('Assign').map((row) => [row[5], rowParam(syValues, row, { at, key, section: n < 9 ? 'assigns1' : 'assigns2', group: `Assign ${n}`, send }, { label: ASSIGN_LABEL[row[5]] ?? row[5] })]));
  const get = (d, f) => readParam(d, P[f]), cats = CATEGORIES[m];
  const target = P.TARGET, sendTarget = sender(L, [[at + 1, 12]]), ccAt = MIDI_CC[m], midi = (d) => ({ [ccAt]: 'cc', [ccAt + 1]: 'pc' })[get(d, 'TARGET')];
  const catOf = (d) => Math.max(0, cats.findIndex(([c]) => c === TARGETS[m].get(get(d, 'TARGET'))?.category));
  const setTarget = (d, t) => { writeParam(d, target, t); const r = targetRange(m, t); writeParam(d, P['TARGET MIN'], r.min); writeParam(d, P['TARGET MAX'], r.max); };
  const limits = (d) => { const r = targetRange(m, get(d, 'TARGET')); return { min: r.min, max: r.max, options: r.options, format: r.format, parse: r.parse }; };
  const timed = (d) => !PEDALS.includes(get(d, 'SOURCE')) && !(get(d, 'SOURCE') >= STRINGS && get(d, 'MODE') === 1);
  const rules = {
    'RISE TIME': (d) => !timed(d), 'FALL TIME': (d) => !timed(d), 'WAVE RATE': (d) => get(d, 'SOURCE') !== WAVE, 'WAVE FORM': (d) => get(d, 'SOURCE') !== WAVE,
    'MIDI CH': (d) => !midi(d), 'MIDI CC#': (d) => midi(d) !== 'cc', 'MIDI CC VALUE MIN': (d) => midi(d) !== 'cc', 'MIDI CC VALUE MAX': (d) => midi(d) !== 'cc',
    'MIDI PC#': (d) => midi(d) !== 'pc', 'MIDI BANK MSB': (d) => midi(d) !== 'pc', 'MIDI BANK LSB': (d) => midi(d) !== 'pc' || get(d, 'MIDI BANK MSB') === 0,
  };
  return Object.entries(P).flatMap(([f, p]) => {
    if (f === 'TARGET') return [
      { ...p, key: `${key}c`, label: 'Target group', min: undefined, max: undefined, options: cats.map(([c], i) => [i, c]), default: undefined, get: catOf, set: (d, v) => { if (catOf(d) !== v) setTarget(d, cats[v][1][0][0]); }, send: sendTarget, relayout: true, generator: false },
      { ...p, options: allTargets[m], get: (d) => get(d, 'TARGET'), set: setTarget, send: sendTarget, relayout: true, control: 'list', generator: false, dynamic: (d) => ({ options: cats[catOf(d)][1] }) },
    ];
    if (f === 'TARGET MIN' || f === 'TARGET MAX') return [{ ...p, generator: false, dynamic: limits }];
    if (f === 'MIDI CC#') return [{ ...p, control: 'list', options: Array.from({ length: 128 }, (_, i) => [i, `CC#${i}`]), ...hideIn(rules[f]) }];
    return [{ ...p, ...(['SOURCE', 'MODE', 'MIDI BANK MSB'].includes(f) ? { relayout: true } : {}), ...(rules[f] ? hideIn(rules[f]) : {}) }];
  });
}

// ------------------------------------------------------------------ the whole patch
const CONTROL_CARD = (label) => { const k = /^(Manual )?(.*?) (Function|Mode|Preference)$/.exec(label); return [k[1] ? `Manual ${k[2]}` : k[2].toUpperCase(), k[3]]; };
/** A function byte with its switch action beside it. */
const controlRow = (row) => { const [name, what] = CONTROL_CARD(row[5]); return [what === 'Function' ? name : `${name} ${what.toLowerCase()}`, name.startsWith('Manual') ? 'Manual mode' : /^(EXP|GK)/.test(name) ? 'Pedals and pickup' : /^CTL/.test(name) ? 'CTL switches' : 'Panel pedals']; };
const EFCT = (at) => (at === 0 ? ['patch', 'Patch'] : at < 6 ? ['patch', 'NORMAL input'] : at < 19 ? ['out', 'FOOT VOLUME1'] : at < 32 ? ['out', 'FOOT VOLUME2'] : at < 34 ? ['chain', 'DIVIDER']
  : at < 37 ? ['chain', 'MIXER'] : at < 46 ? ['chain', `BALANCER ${Math.floor((at - 37) / 3) + 1}`] : at < 54 ? ['out', 'SEND/RETURN'] : at < 57 ? ['out', 'MAIN OUT'] : at < 60 ? ['out', 'SUB OUT'] : at < 67 ? ['patch', 'Master'] : ['ctl', 'Assignments']);
export const nameParams = (at, length, sect, send, first = 'INIT PATCH') => Array.from({ length }, (_, i) => ({ key: `name_${i}`, label: `Name ${i + 1}`, section: sect, group: 'Name', offset: at + i, min: 32, max: 126, default: first.charCodeAt(i) || 32, hidden: true, generator: false, send: send(at + i, 1) }));

function patchParams(m) {
  const L = PATCH[m], send = (at, n) => sender(L, [[at, n]]), efct = L.at('efct'), common = L.at('common'), toMidi = `${MODES[m]} to MIDI`;
  const from = (name, key, where, extra = () => ({}), skip = () => false) => {
    const part = L.parts.find((p) => p.name === name);
    return rowsOf(part.block).filter((r) => !skip(r)).map((row) => { const [sect, group] = where(row); return rowParam(reader(part.block), row, { at: part.offset, key, section: sect, group, send }, extra(row)); });
  };
  const masterKey = (d) => d[efct + 66], effect = (name, key, sect, group) => effectParams(L.parts.find((p) => p.name === name).block, { at: L.at(name), key, section: sect, group, send, masterKey });
  const linked = (row) => { const l = LINKS.find(([o]) => o === row[0]); return l ? { label: 'STEREO LINK', relayout: true, help: 'The R output then follows L in the chain', send: sender(L, [[efct + l[0], 1], [efct + CHAIN, LENGTH]]), get: (d) => d[efct + l[0]], set: (d, v) => { d[efct + l[0]] = v; if (v) writeChain(d, efct, keepLinks(d, efct, readChain(d, efct))); }, generator: false } : {}; };
  return [
    ...nameParams(common, 16, 'patch', send),
    ...from('efct', 'efct', (r) => EFCT(r[0]), (r) => ({
      ...linked(r), ...(r[0] === 0 || r[0] === 32 || r[0] === 47 ? { relayout: true } : {}), ...(r[0] === 67 ? { label: 'TEMPO HOLD' } : r[0] === 68 ? { label: 'INPUT SENS' } : {}),
      ...(r[0] === 33 ? hideIn((d) => d[efct + 32] !== 0) : r[0] === 34 ? hideIn((d) => d[efct + 32] === 0) : r[0] === 50 || r[0] === 52 ? hideIn((d) => d[efct + 47] === 2) : r[0] === 56 ? hideIn((d) => !!d[efct + 54]) : r[0] === 59 ? hideIn((d) => !!d[efct + 57]) : {}),
    }), (r) => r[0] >= INPUTS),
    ...from('common2', 'set', () => ['patch', 'Input settings']),
    ...[1, 2, 3].flatMap((n) => instParams(L, m, n, efct)),
    ...chainParams(L),
    ...effect('comp', 'comp', 'drive', 'COMPRESSOR'), ...effect('dist', 'dist', 'drive', 'DISTORTION'), ...effect('amp', 'amp', 'drive', 'AMP'),
    ...effect('eq(1)', 'eq1', 'eq', 'EQUALIZER1'), ...effect('eq(2)', 'eq2', 'eq', 'EQUALIZER2'), ...effect('ns', 'ns', 'eq', 'NOISE SUPPRESSOR'),
    ...effect('delay(1)', 'dly1', 'delay', 'DELAY1'), ...effect('delay(2)', 'dly2', 'delay', 'DELAY2'), ...effect('mstDelay', 'mdly', 'delay', 'MASTER DELAY'),
    ...effect('chorus', 'cho', 'space', 'CHORUS'), ...effect('reverb', 'rev', 'space', 'REVERB'),
    ...[1, 2, 3].flatMap((n) => fxSlotParams({ at: (b) => L.parts.find((p) => p.name.startsWith(`fx(${n})%`) && p.block === b).offset, key: `fx${n}`, section: `fx${n}`, group: `FX${n}`, send, masterKey })),
    ...from('common', 'com', (r) => (r[0] < 57 ? ['ctl', controlRow(r)[1]] : r[0] < 109 ? ['midi', `Patch MIDI ${Math.floor((r[0] - 57) / 13) + 1}`] : ['midi', r[0] < 113 ? `${toMidi} controllers` : r[0] < 119 ? `${toMidi} program (MONO)` : `${toMidi} program ${r[5].slice(0, 4)}`]),
      (r) => (r[0] < 57 ? { label: controlRow(r)[0] } : { label: r[5].replace(/^PATCH MIDI \d:/, '').replace(/^STR\d /, '') }), (r) => r[7] === 'text'),
    ...from('gtr2midi', 'g2m', () => ['midi', toMidi]),
    ...Array.from({ length: 16 }, (_, i) => assignParams(L, m, i + 1)).flat(),
    ...from('led', 'led', () => ['led', 'LED colours'], () => ({}), (r) => r[0] >= 18),
    ...from('led', 'state', () => ['led', 'Switch states'], () => ({ hidden: true, generator: false }), (r) => r[0] < 18),
  ];
}
/** Numbers that choose something (programs, banks, controllers, tunings, variations) as lists. */
const CHOICE = /^(TUNING TYPE|BANK [ML]SB|Bank [ML]SB|PC#?|CC\d#|((LFO|SEQ), )?INST\d)$/;
const asLists = (list) => list.map((p) => (p.options || p.max === undefined || !CHOICE.test(p.label) ? p : { ...p, min: undefined, max: undefined, format: undefined, parse: undefined, control: 'list', options: Array.from({ length: p.max - p.min + 1 }, (_, i) => [p.min + i, p.format ? p.format(p.min + i) : String(p.min + i)]) }));
export const PATCH_PARAMS = MODES.map((_, m) => asLists(patchParams(m)));
export const PATCH_SECTIONS = [section('patch', 'Patch'), section('inst1', 'INST1'), section('inst2', 'INST2'), section('inst3', 'INST3'), section('chain', 'Chain'), section('drive', 'Comp / Dist / Amp'), section('eq', 'EQ / NS'), section('delay', 'Delays'), section('space', 'Chorus / Reverb'),
  section('fx1', 'FX1'), section('fx2', 'FX2'), section('fx3', 'FX3'), section('out', 'Volume / Outputs'), section('ctl', 'Pedals'), section('assigns1', 'Assign 1-8'), section('assigns2', 'Assign 9-16'), section('midi', 'MIDI'), section('led', 'LEDs')];

// ------------------------------------------------------------------ system settings of a mode
export const SYSTEM = MODES.map((mode, m) => lay([...(m ? [] : [['SystemExCommon', 'unit', 0]]), ...S.SYSTEM_BLOCKS[mode]]));
const KNOBS = [S.KNOBS_GUITAR, S.KNOBS_BASS].map((list) => list.flatMap(([c, first, names]) => names.split('|').map((n, i) => [first + i, `${c}: ${n}`])));
const PIECE = (at) => (at < 44 ? null : at < 52 ? 'Output levels' : at < 54 ? 'Stereo link' : at < 56 ? 'Stereo link, global EQ' : at < 60 ? 'Global EQ level' : at < 62 ? 'Total' : 'USB audio');
const OUTPUT = (row) => { const at = row[0], side = at % 22, out = at < 22 ? 'MAIN' : 'SUB'; return at < 44 ? (side < 2 ? 'Output select' : `${out} ${side < 12 ? 'L' : 'R'} global EQ`) : PIECE(at); };
function systemParams(m) {
  const L = SYSTEM[m], send = (at, n) => sender(L, [[at, n]]), object = m ? 'patchBass' : 'patch';
  const out = [];
  for (const part of L.parts) {
    const { name, block, offset: at } = part, set = /\((\d+)\)$/.exec(name)?.[1], add = (key, where, extra = () => ({}), skip = () => false) => {
      for (const row of rowsOf(block)) if (!skip(row)) { const [sect, group] = where(row); out.push(rowParam(syValues, row, { at, key, section: sect, group, send }, extra(row))); }
    };
    if (name === 'unit') add('unit', () => ['panel', 'Unit']);
    else if (name === 'common') {
      const knob = (r) => /^KNOB(\d) SETTING/.exec(r[5])?.[1];
      add('com', (r) => (knob(r) ? ['panel', 'Knobs on the play screen'] : r[0] < 5 ? ['panel', 'Tuner'] : r[0] < 9 ? ['panel', 'Bank switches'] : r[0] < 12 ? ['panel', 'Pedals'] : r[0] < 14 ? ['panel', 'Unit'] : ['gk', 'In use']),
        (r) => (knob(r) ? { label: `Knob ${knob(r)}`, control: 'list', generator: false, options: KNOBS[m], dynamic: (d) => { const v = readParam(d, { offset: at + r[0], nibbles: 4 }); return KNOBS[m].some(([x]) => x === v) ? {} : { options: [...KNOBS[m], [v, `No. ${v}`]] }; } } : {}), (r) => r[0] === 0);
      out.push({ ...rowParam(syValues, rowsOf(block)[0], { at, key: 'com', section: 'panel', group: 'Unit', send }), ...patchList(object), label: 'Patch', readOnly: true, generator: false, help: 'Select patches on the patch page' });
    } else if (name === 'control') add('ctl', (r) => ['ctl', r[0] === 63 ? 'Mode' : controlRow(r)[1]], (r) => (r[0] === 63 ? {} : { label: controlRow(r)[0].replace(/ preference$/, ' set by') }));
    else if (name === 'led') add('led', () => ['led', 'LED colours'], (r) => ({ label: r[5].replace(/PREFERENCE$/, 'set by') }));
    else if (name === 'midi') add('midi', (r) => ['midi', r[0] < 10 ? 'MIDI' : 'Controllers sent']);
    else if (name.startsWith('gkSetting')) {
      out.push(...nameParams(at, 8, 'gk', send, '').map((p) => ({ ...p, key: `gk${set}n_${p.key}`, group: `SET${set}` })));
      add(`gk${set}`, () => ['gk', `SET${set}`], () => ({}), (r) => r[0] < 8);
    } else if (name.startsWith('normalSetting')) {
      out.push(...nameParams(at, 8, 'normal', send, '').map((p) => ({ ...p, key: `nor${set}n_${p.key}`, group: `SET${set}` })));
      add(`nor${set}`, () => ['normal', `SET${set}`], () => ({}), (r) => r[0] < 8);
    } else if (name === 'inout') add('io', (r) => ['out', OUTPUT(r)], (r) => ({ label: r[0] < 44 && r[0] % 22 < 2 ? r[5].replace(/:?OUTPUT SELECT/, '').replace(':', ' ') : r[0] < 44 ? r[5].replace(/^(MAIN|SUB):? [LR]:/, '') : /STEREO LINK/.test(r[5]) ? r[5].slice(0, 4).replace(':', '') : r[5].replace(/^TOTAL:/, '').replace(/^(MAIN|SUB) ([LR]):(OUTPUT )?LEVEL$/, '$1 $2') }));
    else if (name === 'efct') add('ge', () => ['out', 'Output select']);
    else if (name === 'pitch') add('tun', () => ['panel', 'Tuner']);
    else if (name === 'gtr2midi') add('g2m', () => ['midi', m ? 'Bass to MIDI' : 'Guitar to MIDI']);
    else if (name.startsWith('bank')) {
      rowsOf(block).forEach((row, i) => out.push({ ...rowParam(syValues, row, { at, key: `map${set}`, section: `map${set}`, group: `Programs ${(i >> 5) * 32 + 1}-${(i >> 5) * 32 + 32}`, send }), ...patchList(object), label: `Program ${i + 1}`, default: ((set - 1) * 128 + i) % 400 }));
    } else throw new Error(name);
  }
  return out;
}
export const SYSTEM_PARAMS = MODES.map((_, m) => systemParams(m));
export const SYSTEM_SECTIONS = [section('panel', 'Panel'), section('gk', 'GK pickup sets'), section('normal', 'NORMAL input sets'), section('out', 'Outputs / USB'), section('ctl', 'Pedals'), section('midi', 'MIDI'), section('led', 'LEDs'), ...[1, 2, 3, 4].map((n) => section(`map${n}`, `Program map ${n}`))];

// ------------------------------------------------------------------ variations: stored settings of one INST, LFO, sequencer or effect
const NAME = 16, STEP = A(0, 1), AT = 0x80; // the settings start at 00 00 01 00 of a variation
const INST_BLOCKS = [
  [['DYNAMIC SYNTH', 'PatchInstDynaSynth', A(0x30)], ['OSC SYNTH', 'PatchInstOscSynth', A(0x30, 0x32)], ['GR-300', 'PatchInstGr300', A(0x30, 0x64)], ['E.GUITAR', 'PatchInstEGtr', A(0x31, 0x16)], ['ACOUSTIC', 'PatchInstAcoustic', A(0x31, 0x48)], ['E.BASS', 'PatchInstEBass', A(0x31, 0x7a)], ['VIO GUITAR', 'PatchInstVioGtr', A(0x32, 0x2c)], ['POLY FX', 'PatchInstPolyFx', A(0x32, 0x5e)],
    ['LFO, DYNAMIC SYNTH', 'InstLfoDynaSynth', A(0x34)], ['LFO, OSC SYNTH', 'InstLfoOscSynth', A(0x34, 0x32)], ['SEQ, DYNAMIC SYNTH', 'InstSeqDynaSynth', A(0x35)]],
  [['DYNAMIC SYNTH', 'PatchInstDynaSynth', A(0x38)], ['OSC SYNTH', 'PatchInstOscSynth', A(0x38, 0x32)], ['ANALOG GR', 'PatchInstGr300', A(0x38, 0x64)], ['E.BASS', 'PatchInstEBassBass', A(0x39, 0x16)], ['AC BASS', 'PatchInstAcBass', A(0x39, 0x48)], ['E.GUITAR', 'PatchInstEGtrBass', A(0x39, 0x7a)], ['POLY FX', 'PatchInstPolyFx', A(0x3a, 0x2c)],
    ['LFO, DYNAMIC SYNTH', 'InstLfoDynaSynth', A(0x3b)], ['LFO, OSC SYNTH', 'InstLfoOscSynth', A(0x3b, 0x32)], ['SEQ, DYNAMIC SYNTH', 'InstSeqDynaSynth', A(0x3c)]],
];
/** The effects of an effect variation in their order. */
const FX_BLOCKS = ['PatchComp', 'PatchDist', 'PatchAmp', 'PatchNs', 'PatchEq', 'PatchDelay', 'PatchMstDelay', 'PatchChorus', 'PatchFxAcReso', 'PatchFxAWah', 'PatchFxCVibe', 'PatchFxDefretter', 'PatchFxDefretterBass', 'PatchFxFlanger', 'PatchFxGEq', 'PatchFxHarmonist', 'PatchFxHumanizer', 'PatchFxIsolator', 'PatchFxLimiter', 'PatchFxLofi', 'PatchFxOctave', 'PatchFxPan', 'PatchFxPedalBend', 'PatchFxPhaser', 'PatchFxPitchShift', 'PatchFxRingMod', 'PatchFxRotary', 'PatchFxSitarSim', 'PatchFxSlicer', 'PatchFxSlowGear', 'PatchFxSoundHold', 'PatchFxTWah', 'PatchFxTremolo', 'PatchFxVibrato', 'PatchFxWah', 'PatchReverb', 'PatchFxFv'];
const FX_NAME = { PatchEq: 'EQUALIZER', PatchDelay: 'DELAY', PatchFxHarmonist: 'HARMONIST' };
const fxName = (block) => FX_NAME[block] ?? rowsOf(block).at(-1)[7].split(':')[0];
const FX_AT = [A(0x36), A(0x3d)], FX_COUNT = 10, INST_COUNT = 50;
/** The kinds of a mode: {label, block, count, name(i), at(i): the addresses of name and settings, inst: the INST type}. */
export const KINDS = MODES.map((_, m) => [
  ...INST_BLOCKS[m].map(([label, block, address], k) => ({ label: `INST: ${label}`, block, size: sizeOf(block), count: INST_COUNT, inst: block.startsWith('PatchInst') ? k : null, name: (i) => address + i * STEP, at: (i) => address + i * STEP + AT })),
  ...FX_BLOCKS.map((block, k) => ({ label: `Effect: ${fxName(block)}`, block, size: sizeOf(block), count: FX_COUNT, inst: null, name: (i) => FX_AT[m] + i * STEP + k * AT, at: (i) => FX_AT[m] + i * STEP + (FX_BLOCKS.length + k) * AT })),
]);
/** A variation in the editor: its kind, its name and room for the largest settings. */
export const VARI = { kind: 0, name: 1, data: 1 + NAME, size: 1 + NAME + Math.max(...KINDS.flat().map((k) => k.size)) };
const noSend = () => undefined; // a variation goes to the unit as a whole
function variationParams(m) {
  const kindIs = (k) => (d) => d[VARI.kind] === k;
  return [
    { key: 'kind', label: 'Kind', group: 'Variation', offset: 0, default: 0, options: KINDS[m].map((k, i) => [i, k.label]), relayout: true, generator: false, set: (d, v) => { if (d[0] === v) return; d[0] = v; fillKind(m, d); }, get: (d) => d[0] },
    ...nameParams(VARI.name, NAME, undefined, noSend, ''),
    ...KINDS[m].flatMap(({ block }, k) => {
      const at = VARI.data, key = `v${k}`, used = kindIs(k);
      if (G.BLOCKS[block]) return effectParams(block, { at, key, group: fxName(block), send: noSend, used });
      const shown = INST_SHOWN[block], amp = AMP_AT[block];
      return rowsOf(block).map((row) => {
        const o = row[0], step = block === 'InstSeqDynaSynth';
        const card = step ? (o < 3 ? 'SEQ' : o < 35 ? 'Pitch steps' : o < 67 ? 'Filter cutoff steps' : o < 99 ? 'Level steps' : o < 105 ? 'SEQ1' : o < 121 ? 'SEQ1 step curves' : o < 127 ? 'SEQ2' : 'SEQ2 step curves')
          : block.startsWith('InstLfo') ? row[5].slice(0, 4) : instCard(block, row, 'INST');
        return rowParam(syValues, row, { at, key, group: card, send: noSend }, row[7] === 'fixed' ? {} : {
          ...(block.startsWith('InstLfo') ? { label: row[5].slice(5) } : {}), ...(RELAYOUT[block]?.includes(o) || (amp !== undefined && (o === amp + 1 || o === amp + 14)) ? { relayout: true } : {}),
          dynamic: (d) => ({ hidden: !used(d) || (!!shown && !shown(o, (x) => d[at + x])) }),
        });
      });
    }),
  ];
}
const defaultsOf = (block) => { const d = new Uint8Array(sizeOf(block)); for (const r of rowsOf(block)) if (r[7] !== 'text') writeParam(d, { offset: r[0], nibbles: r[1] > 1 ? r[1] : undefined, size: 1 }, r[4]); return d; };
/** First settings of the kind a variation is. */
export function fillKind(m, d) { d.fill(0, VARI.data); d.set(defaultsOf(KINDS[m][d[0]].block), VARI.data); return d; }
export const VARI_PARAMS = MODES.map((_, m) => variationParams(m));

// ------------------------------------------------------------------ play: what is chosen now
/** Mode of the unit (read only), patch numbers of both modes and the variation each block plays. */
export const PLAY = lay([['SetupTemp', 'setup', A(0, 0x20)]]);
const SLOTS = [...['INST', 'LFO', 'SEQ', 'INST AMP'].flatMap((what) => [1, 2, 3].map((n) => ({ group: what, label: `${what === 'INST' ? 'INST' : `${what}, INST`}${n}` }))),
  ...['COMPRESSOR', 'DISTORTION', 'AMP', 'NOISE SUPPRESSOR', 'EQUALIZER1', 'EQUALIZER2', 'DELAY1', 'DELAY2', 'MASTER DELAY', 'CHORUS'].map((label) => ({ group: 'Effects', label })),
  ...[1, 2, 3].flatMap((n) => FX_TYPES.map(([label]) => ({ group: `FX${n}`, label }))), ...['REVERB', 'FOOT VOLUME1', 'FOOT VOLUME2'].map((label) => ({ group: 'Effects', label }))];
export const PLAY_PARAMS = asLists(rowsOf('SetupTemp').map((row, i) => {
  const s = SLOTS[i], where = { at: 0, key: 'vari', section: s?.group.startsWith('FX') ? s.group.toLowerCase() : 'inst', group: s ? s.group : 'Unit', send: (at, n) => sender(PLAY, [[at, n]]) };
  return rowParam(syValues, row, where, s ? { label: s.label, generator: false, after: () => 'The SY-1000 loaded other settings: Get the patch again on its page.' } : { hidden: true, generator: false });
}));
export const PLAY_SECTIONS = [section('inst', 'INST and effects'), section('fx1', 'FX1'), section('fx2', 'FX2'), section('fx3', 'FX3')];

/** First bytes of an object. */
export function defaults(L, params) {
  const d = new Uint8Array(L.size);
  for (const p of params) if (!p.get && p.default !== undefined) writeParam(d, p, p.default);
  const m = PATCH.indexOf(L);
  if (m >= 0 || L.parts.some((q) => q.name === 'common')) for (const part of L.parts) d.set(defaultsWithNames(part.block, d.slice(part.offset, part.offset + part.size)), part.offset);
  return d;
}
/** The first values of the tables where no plain parameter wrote them (chain, targets, links). */
function defaultsWithNames(block, now) { const d = defaultsOf(block); for (const r of rowsOf(block)) if (r[7] === 'text' || r[5] === 'NAME') d.set(now.slice(r[0], r[0] + r[1]), r[0]); if (block === 'PcmapPc') return now; return d; }
export const textOf = (p) => (v) => (p.options ? p.options.find(([x]) => x === v)?.[1] ?? String(v) : p.format ? p.format(v) : String(v));
