// Lexicon MPX 1 (1996 multi-effects processor, OS 1.10): six effect blocks (Pitch, Chorus, EQ, Modulation, Reverb, Delay) in any
// order and on one or two paths, controllers, five patches, 200 presets and 50 user programs. Every name, range and value text is
// what the OS gives in the emulator (lexicon-mpx1-data.js, written by tools/lexicon/mpx1/make_data.py); the messages and the layout
// of a program are in lexicon-mpx1-format.js; all of it is checked against the OS (tools/lexicon/mpx1/check_editor.mjs).
//   program  the current program: each change goes out at once; what has no message of its own (the audio path, effects on and off,
//            the knob name) as the whole current program
//   system   audio, modes, MIDI, global patches, controllers sent: each change at once
//   maps     the three program maps and ten program chains: sent whole
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy as tidyReport } from './translate-helpers.js';
import { programList } from '../generic/program-list.js';
import { blockChain } from './fx-blocks.js';
import { fxGenerator } from './fx-generator.js';
import { SYSTEM, LISTS } from './lexicon-mpx1-data.js';
import * as M from './lexicon-mpx1-format.js';

const { P, SIZE, FX, BLOCKS, KINDS, CONTROLS, SOURCES, PRESET_NAMES, NONE, ROUTE } = M;
const FAMILY = 'lexicon-mpx1';
const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
const devOf = (ctx) => (ctx?.deviceId ?? 0) & 0x7f;
const cap = (t) => t[0].toUpperCase() + t.slice(1);

// ------------------------------------------------------------------ what the unit's short names mean
const LONG = {
  Mix: 'the effect against the signal before it', Level: 'the level after the effect', Tune: 'pitch', Tune1: 'pitch of the first voice', Tune2: 'pitch of the second voice', 'P Dly': 'pre-delay', Glide: 'slides to a new pitch',
  Vol: 'volume', 'Vol-L': 'volume, left', 'Vol-R': 'volume, right', Bal: 'left and right balance', PW: 'pulse width: the shape of the sweep', Res: 'resonance', 'Res 1': 'resonance, first', 'Res 2': 'resonance, second',
  Fc: 'centre or corner frequency', Q: 'width of the band: higher is narrower', Mode: 'low shelf, band or high shelf', LoCut: 'removes what is below', HiCut: 'removes what is above', FRes: 'resonance of the filter', Mod: 'how far the filter is moved, in Hz',
  Scale: 'how much of Mod is used', Resp: 'how fast it follows', Sweep: 'position of the pedal', Size: 'size of the room; it also sets the range of Decay', Link: 'On: Decay follows Size', Diff: 'diffusion: how dense the start is', Bass: 'decay of the low end against Decay',
  Decay: 'reverb time', Xovr: 'crossover: below it Bass counts', 'Rt HC': 'high cut on the reverb tail', Shape: 'how the reverb builds up', Spred: 'how long it builds up', LoSlp: 'slope of the low end', HiSlp: 'slope of the high end', DTime: 'decay time', 'D Lvl': 'decay level',
  Fbk: 'feedback', 'Fbk 1': 'feedback of the first delay', 'Fbk 2': 'feedback of the second delay', XFbk1: 'feedback from the first delay into the second', XFbk2: 'feedback from the second delay into the first', Damp: 'high cut in the feedback', InMix: 'how much of the input goes into the loop',
  Sense: 'the level it reacts to', Rls: 'release', Atk: 'attack', OnLvl: 'the source starts it above this level', OnSrc: 'what starts it', OnDly: 'delay before it starts', ARate: 'attack rate', DRate: 'decay rate', RRate: 'release rate', 'S Lvl': 'sustain level', STime: 'sustain time',
  ATrim: 'trims its input', InSrc: 'what is sampled', CkLvl: 'the clock counts above this level', 'V Src': 'the velocity of its notes', RndLo: 'lowest value', RndHi: 'highest value', BRate: 'rate back to A', Drive: 'overdrive', Comb: 'delay of the comb filter', Notch: 'depth of the notches', Width: 'stereo width', Glide1: 'slide',
};
const helpOf = (name, where) => { const t = LONG[name] ?? LONG[name.replace(/[- ]?[LR]?\d?$/, '')]; return t ? `${name}: ${t}` : `${name} (${where})`; };

// ------------------------------------------------------------------ messages
const whole = (d, ctx) => M.programDump(devOf(ctx), M.CURRENT, d);
const patchDump = (d, ctx) => M.setBytes(devOf(ctx), [1, 9, 2], [...d.subarray(P.patch, P.patch + M.PATCHES * M.PATCH)]);
const softDump = (d, ctx) => M.setBytes(devOf(ctx), [1, 9, 3], [...d.subarray(P.soft, P.soft + 2 * M.SOFT)]);

// ------------------------------------------------------------------ program parameters
/** The controls of one parameter: its value and, where it has them, its unit and the two numbers of a value against the beat. */
function controls({ key, label, name, k, o, live, group, section, help, hidden }) {
  const off = (d) => (hidden?.(d) ? { hidden: true } : null);
  const send = (_v, ctx, d) => {
    const own = M.setBytes(devOf(ctx), live, [...d.subarray(o, o + M.bytesOf(k))]);
    return cleared.delete(d) ? [own, patchDump(d, ctx)] : own;
  };
  const base = { group, section, offset: o, send };
  const out = [];
  if (M.isList(k)) {
    out.push({ ...base, key, label, options: range(k.min, k.max).map((v) => [v, M.tableText(k.t, v)]), control: 'list', help, dynamic: (d) => off(d) ?? {} });
    if (k.max > 127) { const p = out[0]; p.get = (d) => (d[o] === NONE ? 0 : d[o]); p.set = (d, v) => { d[o] = v; }; }
    return out;
  }
  out.push({
    ...base, key, label, size: k.s, min: k.min, max: k.max, control: 'knob', knobScale: 'raw', help,
    get: (d) => (M.onBeat(d, o, k) ? k.min : M.read(d, o, k)), set: (d, v) => { if (!M.onBeat(d, o, k)) M.write(d, o, k, v); },
    format: (v) => (k.z ? null : M.tableText(Array.isArray(k.t) ? k.t[0] : k.t, v)) ?? String(v),
    dynamic: (d) => off(d) ?? (M.onBeat(d, o, k) ? { hidden: true } : k.u === 'rate' || k.u === 'time' || !k.u ? { max: M.topOf(d, o, k), format: (v) => M.show(d, o, k, v), parse: (t) => M.parseValue(d, o, k, t) } : { format: (v) => M.show(d, o, k, v), parse: (t) => M.parseValue(d, o, k, t) }),
  });
  if (k.u === 'rate' || k.u === 'time') {
    const [one, two] = k.u === 'rate' ? ['Cycles', 'Beats'] : ['Echoes', 'Beats'];
    const units = k.u === 'rate' ? ['Hz', 'Cycles:Beat'] : M.TIME_UNITS;
    out.push({
      ...base, key: `${key}u`, label: `${label} units`, options: units.map((t, i) => [i, t]), control: 'list', help: 'Against the beat it follows the program\'s tempo. A patch on this value is cleared, as on the unit.', dynamic: (d) => off(d) ?? {},
      get: (d) => (k.u === 'rate' ? (M.onBeat(d, o, k) ? 1 : 0) : d[o + 2]),
      set: (d, v) => {
        const was = k.u === 'rate' ? (M.onBeat(d, o, k) ? 1 : 0) : d[o + 2];
        if (v === was) return;
        const ms = k.u === 'time' && (was === 0 || was === 4) && (v === 0 || v === 4);
        if (k.u === 'time') d[o + 2] = v;
        if (!ms) M.write(d, o, k, v === 1 ? M.fromBeat(k, 1, 1) : k.u === 'rate' ? 100 : Math.min(k.maxes[v], 250));
        if (M.clearPatchesOf(d, o)) cleared.add(d);
      },
    });
    [one, two].forEach((t, i) => out.push({
      ...base, key: `${key}${i ? 'b' : 'a'}`, label: `${label}: ${t}`, min: 1, max: 24, control: 'knob', help: `${name} is ${one.toLowerCase()}:${two.toLowerCase()}, as 2:1 on the unit`,
      get: (d) => (M.onBeat(d, o, k) ? M.beat(d[o] | (d[o + 1] << 8))[i] : 1), set: (d, v) => { if (!M.onBeat(d, o, k)) return; const x = M.beat(d[o] | (d[o + 1] << 8)); x[i] = v; M.write(d, o, k, M.fromBeat(k, ...x)); },
      dynamic: (d) => off(d) ?? (M.onBeat(d, o, k) ? {} : { hidden: true }),
    }));
  } else if (k.u) {
    const at = o + k.s;
    const more = {
      opt: { label: 'Optimize', min: k.ur[0], max: k.ur[1], control: 'knob', format: (v) => (k.ur[0] ? `${v}ms` : `${v}`), help: `Optimize, for ${name}: longer is smoother, shorter is quicker` },
      insert: { label: `${label} insert`, options: FX.map((t, i) => [i, t]), control: 'list', help: 'Fbk insert: the effect whose output feeds the delay back' },
      model: { label: 'Type', options: [[0, 'Model C'], [1, 'Model V']], control: 'list', help: 'The wah pedal it is modelled on' },
    }[k.u];
    out.push({ ...base, key: `${key}u`, ...more, offset: at, dynamic: (d) => off(d) ?? {} });
  }
  return out;
}
/** Programs whose patches a change of units just cleared: their message takes the patches along. */
const cleared = new WeakSet();

const BAND = { L: 'Left', R: 'Right' };
/** The card of a parameter: numbered ones of an algorithm together, left and right apart. */
export function place(e, a, i, name) {
  if (i < 2) return 'Output';
  let m = /^(?:G|Fc|Q|M|Vol)-([LR])(\d)?$/.exec(name);
  if (m) { const side = e === 2 && a === 18 && i > 8 ? 'R' : m[1]; return m[2] ? `${BAND[side]} ${m[2]}` : BAND[side]; }
  m = /^\D+?\s?(\d)$/.exec(name);
  if (!m) return 'Main';
  if (e === 2) return /-Band/.test(BLOCKS[e][a][0]) ? `Band ${m[1]}` : 'Main';
  return `${e === 5 ? 'Delay' : e === 0 ? 'Voice' : e === 3 ? 'Pan' : 'Sweep'} ${m[1]}`;
}
const section = (e) => `fx${e}`;
function effectParams() {
  const out = [];
  FX.forEach((fx, e) => {
    const all = BLOCKS[e].map((_, a) => [a, M.algName(e, a)]);
    out.push({
      key: `alg${e}`, label: fx, group: 'Effect', section: section(e), offset: P.alg + e, options: all, control: 'list', relayout: true,
      get: (d) => M.algOf(d, e), set: (d, a) => { if (BLOCKS[e][a] && a !== M.algOf(d, e) && (!a || M.fitsWith(d, e, a))) M.loadAlgorithm(d, e, a); },
      dynamic: (d) => ({ options: all.filter(([a]) => !a || a === M.algOf(d, e) || M.fitsWith(d, e, a)) }),
      send: (_v, ctx, d) => M.setBytes(devOf(ctx), [0, e, M.algOf(d, e)], [0]),
      help: 'A new effect starts with the unit\'s own values; patches and Soft Row places on the old one are cleared. The list leaves out what does not run together with the other five.',
    });
    out.push({
      key: `on${e}`, label: 'On', group: 'Effect', section: section(e), offset: P.on, shift: e, bits: 1, options: [[0, 'Off'], [1, 'On']], control: 'switch', send: (_v, ctx, d) => whole(d, ctx),
      dynamic: (d) => (M.algOf(d, e) ? {} : { hidden: true }), help: `The unit's ${fx} button, stored with the program`,
    });
    BLOCKS[e].forEach((A, a) => (A[1] ?? []).forEach(([name, kn, at], i) => out.push(...controls({
      key: `p${e}_${a}_${i}`, name, label: e === 2 && a === 18 && i === 10 ? 'G-L2 (right)' : name, k: KINDS[kn], o: P.block * e + at, live: [0, e, a, i], group: place(e, a, i, name), section: section(e), help: cap(helpOf(name, A[0])), hidden: (d) => M.algOf(d, e) !== a,
    }))));
  });
  return out;
}
const CARD = { Knob: 'Knob', 'A/B': 'A/B Glide', 'S/H': 'Sample and hold', Rand: 'Random', Arp: 'Arpeggiator', Env1: 'Envelope 1', Env2: 'Envelope 2', ADR1: 'ADR 1', ADR2: 'ADR 2', LFO1: 'LFO 1', LFO2: 'LFO 2' };
function controllerParams() {
  const out = [];
  for (const [e, name, list] of CONTROLS) for (const [n, kn, o, p] of list) {
    const misc = e === 19;
    out.push(...controls({
      key: `c${e}_${p}`, name: n, label: misc && n === 'Rate' ? 'Tempo' : n, k: KINDS[kn], o, live: [0, e, p],
      group: !misc ? CARD[name] ?? name : /Mix|Level$/.test(n) && n !== 'Scr Level' ? 'Program' : n === 'Meters' ? 'Program' : 'Tempo', section: misc ? 'program' : 'control',
      help: misc ? { Mix: 'Mix of the whole program (System, Mix: Program)', Level: 'Level of the whole program', Rate: 'Tempo of the program (System, Tempo: Program)', Meters: 'What the front panel meters show', Source: 'The tempo\'s source', 'Beat Value': 'The note that counts as a beat', 'Tap Source': 'A controller that taps the tempo', Average: 'How many taps are averaged', 'Scr Level': 'The tap source counts above this level' }[n] : cap(helpOf(n, CARD[name] ?? name)),
    }));
  }
  // the knob stays between Low and High (its value goes along), and a tempo that comes from MIDI reads 120
  const own = (key) => out.find((p) => p.key === key);
  for (const i of [0, 1, 2]) {
    const p = own(`c6_${i}`), set = p.set, send = p.send;
    p.set = (d, v) => { set(d, v); M.settle(d); };
    if (i) p.send = (v, ctx, d) => [send(v, ctx, d), own('c6_0').send(0, ctx, d)];
  }
  const rate = own('c19_0'), shown = rate.dynamic, source = own('c19_1');
  rate.dynamic = (d) => (d[276] === 1 ? { hidden: true } : shown(d));
  source.relayout = true;
  source.set = (d, v) => { d[276] = v; M.settle(d); };
  return out;
}

// ------------------------------------------------------------------ the audio path
const CONNECT = ['Stereo', 'Left only', 'Right only', 'Left to both', 'Right to both'].map((t, i) => [i, t]);
const AT = ['Upper path', 'Lower path', 'Both paths', 'Joins the paths', 'Path splits after it'];
const redo = (d, ctx) => whole(d, ctx);
function routeParams() {
  const out = [], sec = 'routing';
  const two = (d, i) => !!d[M.routeAt(i) + 4];
  const place1 = (i) => ({ key: `at${i}`, label: i ? 'Place' : 'Path', group: i ? `Position ${i}` : 'Input', section: sec, offset: M.routeAt(i) + 3, options: AT.map((t, v) => [v, t]), control: 'list', relayout: true, send: (_v, ctx, d) => redo(d, ctx), get: (d) => d[M.routeAt(i) + 3], set: (d, v) => { d[M.routeAt(i) + 3] = v; M.fixRoutes(d); }, dynamic: (d) => ({ options: placesAt(d, i) }), help: 'After a split there are two paths until an effect joins them, at the latest the output' });
  out.push({ ...place1(0) });
  for (let i = 1; i < 7; i++) {
    const o = M.routeAt(i);
    out.push({
      key: `fx${i}`, label: 'Effect', group: `Position ${i}`, section: sec, offset: o, options: FX.map((t, v) => [v, t]), control: 'list', relayout: true, send: (_v, ctx, d) => redo(d, ctx),
      get: (d) => d[o], set: (d, v) => { const j = range(1, 6).find((x) => d[M.routeAt(x)] === v); if (j) d[M.routeAt(j)] = d[o]; d[o] = v; M.fixRoutes(d); }, help: 'Changes places with the effect chosen',
    }, place1(i));
  }
  for (let i = 1; i < 8; i++) {
    const o = M.routeAt(i), group = i === 7 ? 'Output' : `Position ${i}`;
    out.push(
      { key: `up${i}`, label: 'Input', group, section: sec, offset: o + 1, options: CONNECT, control: 'list', send: (_v, ctx, d) => redo(d, ctx), dynamic: (d) => (two(d, i) ? { label: 'Upper input' } : {}), help: 'What comes in: both sides, or one of them' },
      { key: `lo${i}`, label: 'Lower input', group, section: sec, offset: o + 2, options: CONNECT, control: 'list', send: (_v, ctx, d) => redo(d, ctx), dynamic: (d) => (two(d, i) ? {} : { hidden: true }), help: 'What comes in on the lower path here; it passes on when the effect sits on the upper one' },
    );
  }
  return out;
}
/** Places position i can take now: the unit runs two meetings of the paths at most. */
function placesAt(d, i) {
  const now = d[M.routeAt(i) + 3], out = [];
  for (const v of d[M.routeAt(i) + 4] ? [0, 1, 2, 3] : [0, 4]) {
    const t = Uint8Array.from(d);
    t[M.routeAt(i) + 3] = v; M.fixRoutes(t);
    if (v === now || t[M.routeAt(i) + 3] === v) out.push([v, !d[M.routeAt(i) + 4] && v === 0 ? 'One path' : AT[v]]);
  }
  return out;
}
/** The path as blocks: what lies before the split, the two paths, what follows. */
export function routeParts(d) {
  const parts = []; let line = [], paths = null;
  const block = (x, side) => {
    if (x.fx > 5) return { label: x.fx === 6 ? 'IN' : 'OUT' };
    const a = M.algOf(d, x.fx), c = side === 'lower' ? x.lower : x.upper;
    return { label: FX[x.fx], sub: !a ? 'no effect' : `${M.algName(x.fx, a)}${(d[P.on] >> x.fx) & 1 ? '' : ', off'}${c ? `, ${['', 'L', 'R', 'L>LR', 'R>LR'][c]}` : ''}` };
  };
  for (const x of M.routes(d)) {
    if (paths) {
      if (x.at === ROUTE.join) { parts.push({ upper: paths[0], lower: paths[1] }); paths = null; line = [block(x)]; continue; }
      if (x.at !== ROUTE.lower) paths[0].push(block(x));
      if (x.at === ROUTE.lower || x.at === ROUTE.both) paths[1].push(block(x, 'lower'));
      continue;
    }
    line.push(block(x));
    if (x.at === ROUTE.split) { parts.push({ line }); line = []; paths = [[], []]; }
  }
  if (line.length) parts.push({ line });
  return parts;
}
function drawRouting({ data }) {
  const box = document.createElement('div');
  const add = (label, blocks, perRow = 2) => { const row = document.createElement('div'); if (label) { const t = document.createElement('div'); t.className = 'small muted'; t.textContent = label; row.append(t); } if (blocks.length) row.append(blockChain(blocks, { perRow, w: 88 })); return row; };
  const parts = routeParts(data);
  for (const [i, x] of parts.entries()) {
    if (x.line) { box.append(add(i ? 'The paths join' : '', x.line, 5)); continue; }
    const two = document.createElement('div');
    two.className = 'row';
    two.append(add(x.upper.length ? 'Upper path' : 'Upper path: no effect', x.upper), add(x.lower.length ? 'Lower path' : 'Lower path: no effect', x.lower));
    box.append(two);
  }
  return box;
}

// ------------------------------------------------------------------ patches, Soft Row
const NOWHERE = 0x3ff;
const code = (e, p) => (e << 5) | p;
const MOST = Math.max(...BLOCKS.flat().map((A) => A[1]?.length ?? 0));
const label = (t) => `${t.group}: ${t.name}`;
/** Every place there is, for lists whose choices follow the effects. */
const PLACES = (patch) => {
  const out = [];
  const d = M.emptyProgram();
  for (const e of range(0, 5)) for (let p = 0; p < MOST; p++) out.push([code(e, p), `${FX[e]} setting ${p + 1}`]);
  for (const t of M.targets(d, patch)) out.push([code(t.e, t.p), label(t)]);
  return out;
};
const sources = [[NONE, 'None'], ...SOURCES.map((t, i) => [i, t]).slice(1)];
function patchParams() {
  const out = [], ALL = [[NOWHERE, 'None'], ...PLACES(true)];
  for (let i = 0; i < M.PATCHES; i++) {
    const o = M.patchAt(i), group = `Patch ${i + 1}`, base = { group, section: 'patches', send: (_v, ctx, d) => patchDump(d, ctx) };
    const t = (d) => M.patchTarget(d, i), off = (d) => !t(d);
    out.push(
      { ...base, key: `src${i}`, label: 'Source', offset: o, options: sources, control: 'list', get: (d) => d[o] || NONE, help: 'The controller that moves the destination' },
      {
        ...base, key: `dst${i}`, label: 'Destination', offset: o + 4, options: ALL, control: 'list', relayout: true,
        get: (d) => (d[o + 4] === NONE ? NOWHERE : code(d[o + 4], d[o + 5] & 31)), set: (d, v) => { if (v === NOWHERE) { d[o + 4] = d[o + 5] = NONE; } else if (d[o + 4] === NONE || v !== code(d[o + 4], d[o + 5])) M.setPatchTarget(d, i, v >> 5, v & 31); },
        dynamic: (d) => ({ options: [[NOWHERE, 'None'], ...M.targets(d, true).map((x) => [code(x.e, x.p), label(x)])] }),
        help: 'Any setting of the effects in use, the controllers or the program. A new one starts with its whole range',
      },
      ...['Source min', 'Source mid', 'Source max'].map((name, n) => ({
        ...base, key: `s${n}_${i}`, label: name, offset: o + 1 + n, min: 0, max: 127, dynamic: (d) => (off(d) ? { hidden: true } : {}), help: 'The controller\'s value here gives the destination value below it',
        ...(n === 1 ? {
          options: [[NONE, 'None'], ...range(0, 127).map((v) => [v, String(v)])], control: 'list', help: 'A middle point, where the movement can change its slope; None: straight from minimum to maximum',
          set: (d, v) => { d[o + 2] = v; if (v !== NONE && (d[o + 8] | (d[o + 9] << 8)) === M.NO_MID) { const x = t(d); M.setPatchValue(d, i, 1, x && !M.onBeat(d, x.o, x.k) ? Math.round((M.patchValue(d, i, 0) + M.patchValue(d, i, 2)) / 2) : M.patchValue(d, i, 0)); } },
        } : {}),
      })),
      ...['Destination min', 'Destination mid', 'Destination max'].map((name, n) => {
        const beat = (d) => { const x = t(d); return x && M.onBeat(d, x.o, x.k) ? x : null; };
        const step = (v) => { const [a, b] = M.beat(v); return (Math.min(24, Math.max(1, b)) - 1) * 24 + Math.min(24, Math.max(1, a)) - 1; };
        return {
          ...base, key: `d${n}_${i}`, label: name, offset: o + 6 + 2 * n, size: 2, min: -4800, max: 20000, control: 'knob', knobScale: 'raw',
          get: (d) => { const v = M.patchValue(d, i, n); return beat(d) ? step(v & 0xffff) : v === -32768 ? 0 : v; },
          set: (d, v) => { const x = beat(d); if (!off(d)) M.setPatchValue(d, i, n, x ? M.fromBeat(x.k, (v % 24) + 1, Math.floor(v / 24) + 1) : v); },
          format: (v) => String(v),
          dynamic: (d) => {
            const x = t(d);
            if (!x || (n === 1 && d[o + 2] === NONE)) return { hidden: true };
            if (beat(d)) return { min: 0, max: 575, format: (v) => `${(v % 24) + 1}:${Math.floor(v / 24) + 1}`, parse: (s) => { const m = /(\d+)\s*:\s*(\d+)/.exec(s); return m ? (Math.min(24, Math.max(1, +m[2])) - 1) * 24 + Math.min(24, Math.max(1, +m[1])) - 1 : null; } };
            return { min: x.k.min, max: M.topOf(d, x.o, x.k), format: (v) => M.show(d, x.o, x.k, v), parse: (s) => M.parseValue(d, x.o, x.k, s) };
          },
          help: 'What the destination is set to there. Maximum may be below minimum: it then moves the other way',
        };
      }),
    );
  }
  return out;
}
function softParams() {
  const ALL = [[NOWHERE, 'None'], ...PLACES(false)];
  return range(0, M.SOFT - 1).map((i) => {
    const o = P.soft + 2 * i, now = (d) => (d[o] === NONE || d[o + 1] === NONE ? null : M.target(d, d[o], d[o + 1]));
    return {
      key: `soft${i}`, label: `Place ${i + 1}`, group: 'Soft Row', section: 'program', offset: o, options: ALL, control: 'list', send: (_v, ctx, d) => softDump(d, ctx),
      get: (d) => (now(d) ? code(d[o], d[o + 1]) : NOWHERE), set: (d, v) => { if (v === NOWHERE) { if (now(d)) d[o] = d[o + 1] = NONE; } else { d[o] = v >> 5; d[o + 1] = v & 31; } },
      dynamic: (d) => ({ options: [[NOWHERE, 'None'], ...M.targets(d, false).map((x) => [code(x.e, x.p), label(x)])] }), help: `The setting at place ${i + 1} of the front panel's Soft Row in this program`,
    };
  });
}
const EFFECT_MARKS = ['Pitch', 'Chorus', 'EQ', 'Mod', 'Delay', 'Ambient', 'Chamber', 'Plate', 'Hall', 'Inverse', 'Gate', 'Dual'], SOURCE_MARKS = ['Acoustic', 'Drum', 'Guitar', 'Keyboard', 'Live PA', 'Tempo', 'Sound FX', 'Vocal'];
const marks = (names, at, group, help) => names.map((t, i) => ({
  key: `${at === 2 ? 'ds' : 'de'}${i}`, label: t, group, section: 'program', offset: P.flags + at + (i >> 3), shift: i & 7, bits: 1, options: [[0, 'No'], [1, 'Yes']], control: 'switch', help,
  send: (_v, ctx, d) => M.setBytes(devOf(ctx), [0, 19, 7], [...d.subarray(P.flags, P.flags + 3)]),
}));

const params = [
  ...effectParams(), ...routeParams(), ...controllerParams(), ...patchParams(), ...softParams(),
  ...marks(SOURCE_MARKS, 2, 'Database: source type', 'The unit lists the program under this source when sorted by source type'), ...marks(EFFECT_MARKS, 0, 'Database: effect type', 'The unit lists the program under this effect when sorted by effect type'),
];

// ------------------------------------------------------------------ programs in the unit
const no = (n) => String(n + 1);
const ofBank = (bank, i) => (bank ? i : M.PRESETS + i);
const at = (n) => (n < M.PRESETS ? [1, n] : [0, n - M.PRESETS]);
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
/** The unit takes no program change while it shows "Dump in progress", up to 1.2 s after a program it sent. */
const busy = { until: 0 };
const now = () => (typeof performance === 'undefined' ? Date.now() : performance.now());
const isProgram = (n) => (raw) => { const x = M.parse(raw); return x?.kind === 'program' && (n == null || x.n === n); };
const channelOf = (ctx) => { const s = ctx?.data?.system, c = s?.length === SYS_SIZE ? s[0] : ctx?.channel ?? 0; return c < 16 ? c : (ctx?.channel ?? 0) & 15; };
/** Bank select (controller 32: hundreds) and program change; none while the unit takes no program changes. */
export function selectMessages(n, ctx) {
  const c = channelOf(ctx);
  return [[0xb0 | c, 32, Math.floor(n / 100)], [0xc0 | c, n % 100]];
}
async function info(api, n) { return api.request(M.request(devOf(api.ctx), 0x1a, M.w16(n)), (r) => { const x = M.parse(r); return x?.kind === 'info' && x.n === n; }, (r) => M.parse(r)); }
async function readProgram(api, n) {
  const d = await api.request(M.request(devOf(api.ctx), 0x1b, M.w16(n)), isProgram(n), (r) => M.parse(r).data);
  busy.until = now() + 1300;
  return d;
}
async function fetchProgram(api, bank, i) {
  const n = ofBank(bank, i);
  if (!bank && (await info(api, n)).empty) throw new Error(`Program ${no(n)} is empty.`);
  const left = busy.until - now();
  if (left > 0 && !api.g?.demo) await wait(left);
  api.send(selectMessages(n, api.ctx));
  return readProgram(api, n);
}

// ------------------------------------------------------------------ system
export const SYS = { setup: 0, smooth: 44, bypass: 45, global: 52, send: 72 };
export const SYS_SIZE = 72 + 163;
const SYS_HELP = {
  'Input/clck': 'The input in use and its clock', 'Pgm Load': 'Auto: a program loads as the knob turns; Manual: with Store', Mix: 'Program: each program has its own mix; Global: one for all', Bypass: 'What the Bypass button does', PgmBypass: 'What is heard while a program loads', Tempo: 'Program: each program has its own tempo; Global: one for all',
  MemProtect: 'On: nothing is stored, from here either', Contrast: 'Contrast of the display', Sleep: 'What the display shows when the unit is left alone', 'Pgm Change': 'Off: the unit takes no program changes', 'Pgm Update': 'Delayed: the new program loads once the old one has faded', 'Auto Store': 'On: changes are stored as they are made',
  Receive: 'The channel for program changes and controllers', Transmit: 'The channel the unit sends on', 'Clock Send': 'On: the unit sends MIDI Clock at its tempo', Automation: 'On: the unit sends every change as SysEx', 'Pgm+': 'A controller that steps to the next program', 'Pgm-': 'A controller that steps to the last program', 'Dig In Lvl': 'Level of the digital input', 'Bypass Lvl': 'Level while bypassed', 'Soft Sat': 'Soft saturation of the analog input', Output: 'Which output carries the signal', 'Input Mode': 'Stereo, or one side for both',
};
const sysBytes = { bypass: [[1, 9, 5], SYS.bypass, 7], global: [[1, 9, 6], SYS.global, 20], send: [[1, 9, 4], SYS.send, 163] };
const sysDump = (which) => (_v, ctx, d) => { const [p, o, n] = sysBytes[which]; return M.setBytes(devOf(ctx), p, [...d.subarray(o, o + n)]); };
const listOf = (t, lo, hi) => range(lo, hi).map((v) => [v, M.tableText(t, v)]).filter(([, x]) => x !== null);
function systemParams() {
  const out = [];
  for (const [p, name, o, lo, hi, t] of SYSTEM) {
    const list = hi - lo < 20 && name !== 'Contrast' || lo === 24;
    out.push({
      key: `s${p[1]}_${p[2]}`, label: name, group: ['Audio', 'Modes', 'MIDI'][p[1]], section: 'main', offset: o, help: SYS_HELP[name] ?? name, send: (_v, ctx, d) => M.setBytes(devOf(ctx), p, [d[o]]),
      ...(list ? { options: listOf(t, lo, hi), control: 'list' } : { min: lo, max: hi, format: (v) => M.tableText(t, v) ?? String(v), control: 'knob' }),
      ...(lo < 0 ? { get: (d) => (d[o] > 127 ? d[o] - 256 : d[o]), set: (d, v) => { d[o] = v & 255; } } : {}),
    });
  }
  out.push({ key: 'speed', label: 'Speed', group: 'MIDI', section: 'main', offset: 1, size: 2, options: [[1, 'Medium Fast'], [2, 'Medium Slow'], [3, 'Slow']], control: 'list', get: (d) => d[1] | (d[2] << 8), set: (d, v) => { d[1] = v; d[2] = 0; }, help: 'How fast the unit sends dumps', send: (_v, ctx, d) => M.setBytes(devOf(ctx), [1, 2, 10], [d[1], d[2]]) });
  out.push({ key: 'smooth', label: 'Ctl Smooth', group: 'MIDI', section: 'main', offset: SYS.smooth, min: 0, max: 100, help: 'How much incoming controllers are smoothed', send: (_v, ctx, d) => M.setBytes(devOf(ctx), [1, 2, 5], [d[SYS.smooth]]) });
  const [src, dst, byp] = LISTS;
  for (let i = 0; i < 10; i++) out.push(
    { key: `gs${i}`, label: 'Source', group: `Global patch ${i + 1}`, section: 'global', offset: SYS.global + i, options: [[NONE, 'None'], ...listOf(src, 24, 162)], control: 'list', get: (d) => (d[SYS.global + i] === 23 ? NONE : d[SYS.global + i]), send: sysDump('global'), help: 'The controller that sets it, whatever program is loaded' },
    { key: `gd${i}`, label: 'Destination', group: `Global patch ${i + 1}`, section: 'global', offset: SYS.global + 10 + i, options: listOf(dst, 0, 14).map(([v, t]) => [v, v ? t : 'None']), control: 'list', send: sysDump('global'), help: 'A mix or level in every program' },
  );
  ['System Bypass', ...FX].forEach((t, i) => out.push({ key: `by${i}`, label: t, group: 'Bypass controllers', section: 'global', offset: SYS.bypass + i, options: [[NONE, 'None'], ...listOf(byp, 25, 149)], control: 'list', get: (d) => (d[SYS.bypass + i] === 24 ? NONE : d[SYS.bypass + i]), send: sysDump('bypass'), help: i ? `The controller that switches ${t} off (0) and on` : 'The controller that bypasses the unit' }));
  SOURCES.forEach((t, i) => { if (i) out.push({ key: `cs${i}`, label: t, group: i < 31 || i > 150 ? 'Controllers of the unit' : `CC${Math.floor((i - 31) / 20) * 20 + 1}-${Math.min(120, Math.floor((i - 31) / 20) * 20 + 20)}`, section: 'send', offset: SYS.send + i, options: [[NONE, 'None'], ...range(1, 119).map((c) => [c, `CC${c}`])], control: 'list', send: sysDump('send'), help: `Ctl Send: the MIDI controller ${t} is sent as` }); });
  return out;
}

// ------------------------------------------------------------------ program maps and chains
const MAPS = 3, CHAINS = 10, LINKS = 10, MAP = 256, CHAIN = 21;
export const MAPS_SIZE = MAPS * MAP + CHAINS * CHAIN;
const chainAt = (c) => MAPS * MAP + CHAIN * c;
const names = { get: (k) => { const [b, i] = k.split(':').map(Number); return b ? PRESET_NAMES[i] : undefined; } };
const programPick = (o) => {
  const base = { object: 'program', values: range(0, M.PROGRAMS - 1), label: no, slot: at };
  return { offset: o, size: 2, control: 'list', get: (d) => d[o] | (d[o + 1] << 8), set: (d, v) => { d[o] = v & 255; d[o + 1] = v >> 8; }, ...programList({ ...base, names }), dynamic: (_d, ctx) => ({ options: programList({ ...base, names: { get: (k) => names.get(k) ?? ctx?.names?.program?.get?.(k) } }).options }) };
};
const mapParams = [
  ...range(0, MAPS - 1).flatMap((m) => range(0, 127).map((n) => ({ key: `m${m}_${n}`, label: `Program change ${n + 1}`, group: `${Math.floor(n / 16) * 16 + 1}-${Math.floor(n / 16) * 16 + 16}`, section: `map${m}`, ...programPick(MAP * m + 2 * n), help: `The program that program change ${n + 1} loads while the unit is sorted by MIDI Map ${m + 1}` }))),
  ...range(0, CHAINS - 1).flatMap((c) => [
    { key: `c${c}n`, label: 'Program change', group: `Chain ${c + 1}`, section: 'chains', offset: chainAt(c) + 2 * LINKS, options: range(0, 127).map((v) => [v, String(v + 1)]), control: 'list', help: `The program change that starts chain ${c + 1} while the unit is sorted by Program Chain` },
    ...range(0, LINKS - 1).map((l) => ({ key: `c${c}_${l}`, label: `Link ${l + 1}`, group: `Chain ${c + 1}`, section: 'chains', ...programPick(chainAt(c) + 2 * l), help: `Program ${l + 1} of chain ${c + 1}` })),
  ]),
];
function initMaps() {
  const d = new Uint8Array(MAPS_SIZE), put = (o, v) => { d[o] = v & 255; d[o + 1] = v >> 8; };
  for (let m = 0; m < MAPS; m++) for (let n = 0; n < 128; n++) put(MAP * m + 2 * n, n);
  for (let c = 0; c < CHAINS; c++) { for (let l = 0; l < LINKS; l++) put(chainAt(c) + 2 * l, 10 * c + l); d[chainAt(c) + 2 * LINKS] = c; }
  return d;
}
/** [path, offset, bytes] of the 13 dumps of maps and chains. */
const MAP_PARTS = [...range(0, MAPS - 1).map((m) => [[1, 11, m, 0], MAP * m, MAP]), ...range(0, CHAINS - 1).map((c) => [[1, 12, c, 0], chainAt(c), CHAIN])];
const mapDumps = (d, ctx) => MAP_PARTS.map(([p, o, n]) => M.setBytes(devOf(ctx), p, [...d.subarray(o, o + n)]));
const SYS_PARTS = [[[1, 9, 1], 0, 44], [[1, 2, 5], SYS.smooth, 1], ...Object.values(sysBytes)];
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
async function readParts(api, parts, size) {
  const d = new Uint8Array(size);
  for (const [p, o, n] of parts) {
    const b = await api.request(M.askBytes(devOf(api.ctx), p), (r) => { const x = M.parse(r); return x?.kind === 'value' && same(x.path, p); }, (r) => M.parse(r).bytes);
    if (b.length < n) throw new Error('The MPX 1 answered with too little data.');
    d.set(b.subarray(0, n), o);
  }
  busy.until = now() + 1300;
  return d;
}
/** A value message put into an object made of such parts, else null. */
const takePart = (parts) => (raw, data) => { const x = M.parse(raw); if (x?.kind !== 'value') return null; const hit = parts.find(([p]) => same(p, x.path)); if (!hit || x.bytes.length < hit[2]) return null; const d = Uint8Array.from(data); d.set(x.bytes.subarray(0, hit[2]), hit[1]); return d; };
const joinParts = (parts, init) => (msgs) => { let d = init(), any = false; for (const raw of msgs) { const y = takePart(parts)(raw, d); if (y) { d = y; any = true; } } return any ? d : null; };
const state = { mapsRead: false };

function initSystem() {
  const d = new Uint8Array(SYS_SIZE);
  for (const [p, name, o] of SYSTEM) d[o] = { 'Pgm Load': 1, Mix: 1, Tempo: 1, Contrast: 10, 'Pgm Change': 1, 'Pgm+': 24, 'Pgm-': 24 }[name] ?? 0;
  d.set([1, 0], 1); d.set([...'Setup 1  '].map((c) => c.charCodeAt(0)), 34); d[SYS.smooth] = 100;
  d[4] = d[10] = d[27] = 1; d[29] = NONE; d[30] = 43; // bytes no page shows, as the unit starts
  d.fill(NONE, SYS.bypass, SYS.global + 10); d.fill(NONE, SYS.send);
  return d;
}
/** The setup's own bytes are written one setting at a time. */
const systemMessages = (d, ctx) => [...SYSTEM.map(([p, , o]) => M.setBytes(devOf(ctx), p, [d[o]])), M.setBytes(devOf(ctx), [1, 2, 5], [d[SYS.smooth]]), ...['bypass', 'global', 'send'].map((k) => sysDump(k)(0, ctx, d))];

// ------------------------------------------------------------------ translation
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const setting = (d, e, re) => { const a = M.algOf(d, e), x = M.algParams(e, a).find(([n]) => re.test(n)); return x ? { k: KINDS[x[1]], o: P.block * e + x[2] } : null; };
const valueOf = (d, x) => (x ? M.read(d, x.o, x.k) : NaN);
const num = (d, x) => (x && !M.onBeat(d, x.o, x.k) ? parseFloat(M.show(d, x.o, x.k, M.read(d, x.o, x.k))) : NaN);
const isOn = (d, e) => M.algOf(d, e) > 0 && (d[P.on] >> e) & 1;
const mixOf = (d, e) => clamp01(valueOf(d, setting(d, e, /^Mix$/)) / 100);
const ms = (d, x) => (x && (d[x.o + 2] === 0 || d[x.o + 2] === 4) ? valueOf(d, x) : NaN);
function toCommon(d) {
  const effects = {};
  const type = (e) => M.algName(e, M.algOf(d, e));
  if (isOn(d, 4)) {
    const sec = num(d, setting(d, 4, /^(Decay|DTime|Time)$/)), pre = num(d, setting(d, 4, /^P Dly$/));
    effects.reverb = { type: type(4), level: mixOf(d, 4), ...(Number.isFinite(sec) && !/Gate/.test(type(4)) ? { seconds: sec, time: clamp01(sec / 20) } : {}), ...(Number.isFinite(pre) ? { preDelayMs: pre, preDelay: clamp01(pre / 250) } : {}) };
  }
  if (isOn(d, 5)) {
    const t = ms(d, setting(d, 5, /^Time1?$/)), fb = valueOf(d, setting(d, 5, /^Fbk( 1)?$/));
    effects.delay = { type: type(5), level: mixOf(d, 5), ...(Number.isFinite(t) ? { ms: t, time: clamp01(t / 2000) } : {}), ...(Number.isFinite(fb) ? { feedback: clamp01(Math.abs(fb) / 100) } : {}) };
  }
  const mod = [1, 3, 0].find((e) => isOn(d, e) && !/Volume|Panner|Overdrive|Test/.test(type(e)));
  if (mod != null) {
    const hz = num(d, setting(d, mod, /^Rate1?$/)), dep = valueOf(d, setting(d, mod, /^(Depth|Dpth1)$/));
    effects.modulation = { type: type(mod), level: mixOf(d, mod), ...(Number.isFinite(hz) ? { hz, rate: clamp01(hz / 10) } : {}), ...(Number.isFinite(dep) ? { depth: clamp01(dep / 100) } : {}) };
    if (/^Chorus/.test(type(mod))) effects.chorus = { ...effects.modulation };
  }
  if (isOn(d, 2)) effects.eq = { type: type(2), level: mixOf(d, 2) };
  if (isOn(d, 3) && /Overdrive/.test(type(3))) effects.distortion = { type: type(3), level: mixOf(d, 3) };
  const data = M.fit(d);
  return { model: 1, kind: 'effect', name: M.programName(d).trim(), effects, extra: { family: FAMILY, model: 'MPX 1', algorithms: M.algsOf(d).map((a, e) => M.algName(e, a)), data: Array.from(data), match: hashBytes(data) } };
}
/** The algorithm of a block whose name fits a type best, among those that run with what is there. */
function pick(d, e, wanted, first) {
  const words = String(wanted ?? '').toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3), ok = (a) => a > 0 && M.fitsWith(d, e, a);
  const hit = BLOCKS[e].findIndex((A, a) => a && words.some((w) => A[0].toLowerCase().includes(w)) && ok(a));
  return hit > 0 ? hit : ok(first) ? first : BLOCKS[e].findIndex((_, a) => ok(a));
}
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Program (exact)'); return { data: M.fit(Uint8Array.from(x.data, (y) => y & 255)), report: tidyReport(r) }; }
  const fx = c?.effects || {}, d = M.emptyProgram(c?.name ? String(c.name).slice(0, M.NAME) : base?.length === SIZE ? M.programName(base).trim() : 'Init');
  const used = [];
  const on = (k) => fx[k] && (fx[k].level ?? 1) > 0;
  const set = (e, re, f) => { const y = setting(d, e, re); if (!y) return false; const v = f(y); if (!Number.isFinite(v)) return false; M.write(d, y.o, y.k, Math.max(y.k.min, Math.min(M.topOf(d, y.o, y.k), Math.round(v)))); return true; };
  const near = (e, text) => (y) => M.parseValue(d, y.o, y.k, text) ?? NaN;
  const place1 = (k, e, a) => {
    if (a < 1) { r.dropped.push(`Effect ${k} (no room beside the others)`); return false; }
    M.loadAlgorithm(d, e, a); set(e, /^Mix$/, () => clamp01(fx[k].level ?? 0.5) * 100); used.push(k); r.mapped.push(`${cap(k)} as ${M.algName(e, a)}`);
    return true;
  };
  if (on('reverb') && place1('reverb', 4, pick(d, 4, fx.reverb.type, 1))) {
    const s = fx.reverb.seconds ?? (Number.isFinite(fx.reverb.time) ? fx.reverb.time * 20 : NaN), pre = fx.reverb.preDelayMs ?? (Number.isFinite(fx.reverb.preDelay) ? fx.reverb.preDelay * 250 : NaN);
    if (Number.isFinite(s) && set(4, /^(Decay|DTime)$/, near(4, `${s}s`))) r.approximated.push('Reverb decay');
    if (Number.isFinite(pre) && set(4, /^P Dly$/, near(4, `${pre}`))) r.approximated.push('Reverb pre-delay');
  }
  if (on('delay') && place1('delay', 5, pick(d, 5, fx.delay.type, 2))) {
    const t = fx.delay.ms ?? (Number.isFinite(fx.delay.time) ? fx.delay.time * 2000 : NaN);
    if (Number.isFinite(t) && set(5, /^Time1?$/, (y) => { d[y.o + 2] = 0; return t; })) r.approximated.push('Delay time');
    if (Number.isFinite(fx.delay.feedback) && set(5, /^Fbk( 1)?$/, () => clamp01(fx.delay.feedback) * 100)) r.approximated.push('Delay feedback');
  }
  const mk = on('modulation') ? 'modulation' : on('chorus') ? 'chorus' : null;
  if (mk) {
    const t = String(fx[mk].type ?? '').toLowerCase(), e = /pitch|shift|detune|octav|harmon/.test(t) ? 0 : /trem|pan/.test(t) ? 3 : 1;
    if (place1(mk, e, pick(d, e, t, e === 3 ? 2 : 1))) {
      const hz = fx[mk].hz ?? (Number.isFinite(fx[mk].rate) ? fx[mk].rate * 10 : NaN);
      if (Number.isFinite(hz) && set(e, /^Rate1?$/, () => hz * 100)) r.approximated.push('Modulation rate');
      if (Number.isFinite(fx[mk].depth) && set(e, /^(Depth|Dpth1)$/, () => clamp01(fx[mk].depth) * 100)) r.approximated.push('Modulation depth');
    }
  }
  if (on('distortion')) place1('distortion', 3, M.algOf(d, 3) ? 0 : pick(d, 3, 'overdrive', 5));
  if (!used.length) r.dropped.push('No reverb, delay or modulation in the source: the program is empty');
  for (const k of Object.keys(fx)) if (!used.includes(k) && !(k === 'chorus' && mk === 'modulation') && !r.dropped.some((t) => t.includes(k))) r.dropped.push(`Effect ${k}`);
  return { data: M.fit(d), report: tidyReport(r) };
}

// ------------------------------------------------------------------ demo mode: the unit as its OS acts
/** A made-up program for preset n: its real name, effects and values of our own. */
function demoProgram(n) {
  const d = M.emptyProgram(PRESET_NAMES[n] ?? `User ${n + 1}`);
  [4, 5, 1, 2, 3, 0].slice(0, 2 + (n % 4)).forEach((e, i) => { const a = 1 + ((n * 7 + i * 5) % (BLOCKS[e].length - 1)); if (M.fitsWith(d, e, a) && !(e === 0 && a === 10)) { M.loadAlgorithm(d, e, a); d[P.block * e] = 30 + ((n * 13 + i * 17) % 60); } });
  const list = M.targets(d, false).filter((t) => t.e < 6 && t.p > 1).slice(0, M.SOFT);
  list.forEach((t, i) => { d[P.soft + 2 * i] = t.e; d[P.soft + 2 * i + 1] = t.p; });
  if (n % 3 === 0 && list[0] && !list[0].k.np) { d[M.patchAt(0)] = 31; M.setPatchTarget(d, 0, list[0].e, list[0].p); }
  return M.fit(d);
}
export function simulate(o = {}) {
  const st = { dev: o.dev ?? 0, system: initSystem(), maps: initMaps(), user: range(0, 49).map((i) => (i < 6 ? demoProgram(M.PRESETS + i) : null)), current: demoProgram(0), n: 0, bank: 0 };
  const get = (n) => (n === M.CURRENT ? st.current : n < M.PRESETS ? demoProgram(n) : st.user[n - M.PRESETS] ?? null);
  /** The bytes behind a path: [array, offset, count], or null. */
  const locate = (p) => {
    const part = [...SYS_PARTS.map((x) => [...x, st.system]), ...MAP_PARTS.map((x) => [...x, st.maps])].find(([q]) => same(q, p));
    if (part) return [part[3], part[1], part[2]];
    if (p[0] === 1) { const s = SYSTEM.find(([q]) => same(q, p)); return s ? [st.system, s[2], 1] : same(p, [1, 9, 2]) ? [st.current, P.patch, 60] : same(p, [1, 9, 3]) ? [st.current, P.soft, 20] : null; }
    if (p[0] !== 0) return null;
    if (p.length === 4 && p[1] < 6) { const x = p[2] === M.algOf(st.current, p[1]) && M.algParams(p[1], p[2])[p[3]]; return x ? [st.current, P.block * p[1] + x[2], M.bytesOf(KINDS[x[1]])] : null; }
    if (p.length === 3 && p[1] === 19 && p[2] === 7) return [st.current, P.flags, 3];
    if (p.length === 3 && p[1] === 19 && p[2] === 14) return [st.current, P.name, M.NAME];
    const x = p.length === 3 && CONTROLS.find(([e]) => e === p[1])?.[2].find((y) => y[3] === p[2]);
    return x ? [st.current, x[2], M.bytesOf(KINDS[x[1]])] : null;
  };
  return {
    state: st,
    handle(b) {
      if (b[0] < 0xf0) {
        const c = st.system[0];
        if (c === 16 || (c < 16 && (b[0] & 15) !== c)) return [];
        if ((b[0] & 0xf0) === 0xb0 && b[1] === 32) st.bank = b[2];
        if ((b[0] & 0xf0) === 0xc0 && b[1] < 100) { const n = st.bank * 100 + b[1], d = n < M.PROGRAMS ? get(n) : null; if (d) { st.current = Uint8Array.from(d); st.n = n; } }
        return [];
      }
      if (b[1] === 0x7e) return b[3] === 6 && b[4] === 1 && (b[2] === 0x7f || b[2] === st.dev) ? [[0xf0, 0x7e, 0, 6, 2, 6, 0, 0, 9, 0, 1, 0x0a, 0, 0, 0xf7]] : [];
      const x = M.parse(b);
      if (!x || (x.dev !== 0x7f && x.dev !== st.dev)) return [];
      const dev = st.dev;
      if (x.kind === 'program') {
        const keep = M.fit(x.data);
        if (x.n === M.CURRENT) st.current = keep; else if (x.n >= M.PRESETS && x.n < M.PROGRAMS && !st.system[16]) st.user[x.n - M.PRESETS] = keep;
        return [M.message(dev, 0x12, [3, 0]), M.message(dev, 0x12, [4, 0])];
      }
      if (x.kind === 'value') {
        if (x.path[0] === 0 && x.path.length === 3 && x.path[1] < 6) { const [, e, a] = x.path; if (BLOCKS[e][a] && (!a || M.fitsWith(st.current, e, a))) M.loadAlgorithm(st.current, e, a); return []; }
        const l = locate(x.path);
        if (l && l[2] === x.bytes.length) l[0].set(x.bytes, l[1]);
        return [];
      }
      if (x.kind !== 'request') return [];
      const n = x.args[0] | (x.args[1] << 8);
      if (x.want === 0x1b) { const d = get(n); return d ? [M.programDump(dev, n, d)] : []; }
      if (x.want === 0x1c) { const d = get(n); return d ? [M.packedDump(dev, M.CURRENT, d)] : []; }
      if (x.want === 0x1a && n < M.PROGRAMS) { const d = get(n), name = [...(d ? M.programName(d) : 'available').padEnd(M.NAME)].map((c) => c.charCodeAt(0)); return [M.message(dev, 0x1a, [...M.w16(n), ...name, ...(d ? M.algsOf(d) : [NONE, 0, 0, 0, 0, 0])])]; }
      if (x.want === 1) { const p = range(0, n - 1).map((i) => x.args[2 + 2 * i] | (x.args[3 + 2 * i] << 8)), l = locate(p); return l ? [M.setBytes(dev, p, [...l[0].subarray(l[1], l[1] + l[2])])] : []; }
      return [];
    },
  };
}

// ------------------------------------------------------------------ pacing, monitor, files
/** The pause after a message (def.gapAfter). The receive buffer holds 2 KB and parameter messages may follow each other; a program is
 *  taken in about 45 ms after its last byte (the unit then sends 12 04). A new effect keeps the unit busy up to 0.74 s: programs sent
 *  behind several of them overflow the buffer. */
export function gapAfter(bytes) {
  if ((bytes[0] & 0xf0) === 0xc0) return 300;
  const x = M.parse(bytes), wire = bytes.length * 0.32;
  if (x?.kind === 'program') return wire + (x.n === M.CURRENT ? 250 : 120);
  if (x?.kind === 'value' && x.path.length === 3 && x.path[0] === 0 && x.path[1] < 6) return wire + 720; // an effect fades out and loads
  return x ? wire + (bytes.length > 300 ? 60 : 4) : 0;
}
const pathName = (p) => {
  if (p[0] === 0 && p[1] < 6 && p.length > 2) { const a = p[2], x = M.algParams(p[1], a)[p[3]]; return p.length === 3 ? `${FX[p[1]]} effect: ${M.algName(p[1], a) ?? a}` : x ? `${FX[p[1]]}, ${BLOCKS[p[1]][a][0]}, ${x[0]}` : null; }
  if (p[0] === 0) { const c = CONTROLS.find(([e]) => e === p[1]), x = c?.[2].find((y) => y[3] === p[2]); return x ? `${c[1]}, ${x[0]}` : null; }
  return SYSTEM.find(([q]) => same(q, p))?.[1] ?? { '1.9.1': 'setups', '1.9.2': 'patches', '1.9.3': 'Soft Row', '1.9.4': 'controllers sent', '1.9.5': 'bypass controllers', '1.9.6': 'global patches', '1.2.5': 'Ctl Smooth' }[p.join('.')] ?? (p[1] === 11 ? `MIDI map ${p[2] + 1}` : p[1] === 12 ? `program chain ${p[2] + 1}` : null);
};
const which = (n) => (n === M.CURRENT ? 'current program' : `program ${no(n)}`);
function describe(raw) {
  const x = M.parse(raw);
  if (!x) return null;
  switch (x.kind) {
    case 'program': return `MPX 1 ${which(x.n)}: ${M.programName(x.data).trim()}`;
    case 'info': return `MPX 1 name of ${which(x.n)}: ${x.empty ? 'empty' : x.name}`;
    case 'value': return `MPX 1 ${pathName(x.path) ?? `value ${x.path.join('.')}`}`;
    case 'request': return `MPX 1 request ${x.want === 1 ? pathName(range(0, (x.args[0] ?? 0) - 1).map((i) => x.args[2 + 2 * i])) ?? 'value' : x.want === 0x1b || x.want === 0x1c ? which(x.args[0] | (x.args[1] << 8)) : x.want === 0x1a ? `name of ${which(x.args[0] | (x.args[1] << 8))}` : `class ${x.want}`}`;
    case 'done': return `MPX 1: ${x.code === 4 ? 'program taken' : 'end of dump'}`;
    default: return `MPX 1 message, class ${x.cls}`;
  }
}
function libraryItems(msgs) {
  const items = [], sys = [], maps = [];
  for (const raw of msgs) {
    const x = M.parse(raw);
    if (x?.kind === 'program') items.push({ key: String(items.length), label: x.n === M.CURRENT ? 'Current program' : `Program ${no(x.n)}`, name: M.programName(x.data).trim(), object: 'program', data: x.data, msgs: [raw] });
    else if (x?.kind === 'value' && SYS_PARTS.some(([p]) => same(p, x.path))) sys.push(raw);
    else if (x?.kind === 'value' && MAP_PARTS.some(([p]) => same(p, x.path))) maps.push(raw);
  }
  if (sys.length) items.push({ key: 'system', label: 'System settings', name: '', object: 'system', data: joinParts(SYS_PARTS, initSystem)(sys), msgs: sys });
  if (maps.length) items.push({ key: 'maps', label: 'Program maps and chains', name: '', object: 'maps', data: joinParts(MAP_PARTS, initMaps)(maps), msgs: maps });
  return items;
}

// ------------------------------------------------------------------ definition
const nameSend = (d, ctx) => M.setBytes(devOf(ctx), [0, 19, 14], [...d.subarray(P.name, P.name + M.NAME)]);
const NAME_CHARS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
const askSetup = async (api, title) => { const r = await api.form(title, [{ key: 'n', label: 'Setup', value: 0, type: 'select', options: range(0, 4).map((i) => [i, `Setup ${i + 1}`]) }]); return r ? Number(r.n) : null; };
const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, cols: 5,
  init: () => M.fit(M.emptyProgram()),
  request: (ctx) => M.request(devOf(ctx), 0x1b, M.w16(M.CURRENT)),
  match: isProgram(M.CURRENT),
  decode: (raw) => { busy.until = now() + 1300; return M.parse(raw).data; },
  receive: (raw) => { const x = M.parse(raw); return x?.kind === 'program' && x.n === M.CURRENT ? x.data : null; },
  params,
  sections: [...FX.map((t, e) => ({ key: section(e), label: t })), { key: 'routing', label: 'Routing' }, { key: 'control', label: 'Controllers' }, { key: 'patches', label: 'Patches' }, { key: 'program', label: 'Program' }],
  groupInfo: {
    Input: { draw: drawRouting, note: 'The path the signal takes, as on the unit\'s Routing Map. L>LR: the left side goes to both.' },
    'Soft Row': { note: 'The ten settings the unit\'s knob reaches in this program.' },
  },
  nameField: [
    { length: M.NAME, get: (d) => M.programName(d).trimEnd(), set: M.setProgramName, chars: NAME_CHARS, label: 'Name', help: '12 characters', send: nameSend },
    { label: 'Knob name', section: 'control', card: 'Knob', length: M.KNOB_NAME, get: (d) => M.knobName(d).trimEnd(), set: M.setKnobName, chars: NAME_CHARS, help: '9 characters', send: (d, ctx) => whole(d, ctx) },
  ],
  note: 'The program the unit plays: every change is heard at once. Store keeps it in one of the 50 user programs.',
  name: (d) => M.programName(d).trim(),
  category: () => 'none',
  patchKinds: ['effect'],
  sendAll: { label: 'Send', title: 'Send the whole program to the unit; nothing is stored', build: (d, ctx) => [whole(M.fit(d), ctx)] },
  generator: fxGenerator({ params, alg: FX.map((_, e) => `alg${e}`), label: 'Effects', algOf: (d, p) => { const m = /^p(\d)_/.exec(p?.key ?? ''); return m ? M.algOf(d, +m[1]) : M.algsOf(d).join(); }, fix: (d) => M.fit(d), send: 'all' }),
  slots: {
    label: 'Programs', banks: [[0, 'User programs 201-250'], [1, 'Presets 1-200']],
    count: (bank) => (bank ? M.PRESETS : M.PROGRAMS - M.PRESETS),
    slotLabel: (bank, i) => no(ofBank(bank, i)),
    names: (bank) => (bank ? PRESET_NAMES : null),
    note: (bank) => (bank ? 'Edit loads the preset on the unit and reads it. Store your changes first.' : 'Edit loads a program on the unit and reads it; Store writes the one edited here (MemProtect Off).'),
    writable: (bank) => !bank,
    name: (d) => M.programName(d).trim(),
    fetch: fetchProgram,
    fetchName: async (api, bank, i) => { if (bank) return PRESET_NAMES[i]; const x = await info(api, ofBank(bank, i)); return x.empty ? '(empty)' : x.name; },
    recall: (bank, i, ctx) => selectMessages(ofBank(bank, i), ctx),
    store: (bank, i, ctx, d) => [M.programDump(devOf(ctx), ofBank(bank, i), M.fit(d))],
  },
  toSyx: (d, ctx) => whole(M.fit(d), ctx),
  fromSyx: (msgs) => { for (const raw of msgs) { const x = M.parse(raw); if (x?.kind === 'program') return M.fit(x.data); } return null; },
  toCommon,
  fromCommon,
};
const system = {
  key: 'system', mainlib: false, page: 'System', icon: '⚙', label: 'System', size: SYS_SIZE, cols: 4, autoLoad: true,
  init: initSystem,
  params: systemParams(),
  sections: [{ key: 'main', label: 'Settings' }, { key: 'global', label: 'Global patches' }, { key: 'send', label: 'Controllers sent' }],
  note: 'Each change goes to the unit at once and is kept there.',
  fetch: (api) => readParts(api, SYS_PARTS, SYS_SIZE),
  receive: takePart(SYS_PARTS),
  actions: [
    { label: 'Load setup', title: 'Load one of the unit\'s five setups: all settings above change', run: async (api) => { const n = await askSetup(api, 'Load setup'); if (n !== null) api.send([M.setBytes(devOf(api.ctx), [1, 1, 13], [n])]); } },
    { label: 'Save setup', title: 'Keep the unit\'s settings as one of its five setups', run: async (api) => { const n = await askSetup(api, 'Save setup'); if (n !== null && await api.confirm(`Replace Setup ${n + 1} in the MPX 1 by its present settings?`)) api.send([M.setBytes(devOf(api.ctx), [1, 1, 14], [n])]); } },
  ],
  toSyx: (d, ctx) => systemMessages(d, ctx).flat(),
  fromSyx: joinParts(SYS_PARTS, initSystem),
};
const maps = {
  key: 'maps', mainlib: false, page: 'Maps and chains', icon: '▤', label: 'Program maps and chains', size: MAPS_SIZE, cols: 4, notLive: true, namesFrom: ['program'],
  init: initMaps,
  params: mapParams,
  sections: [...range(0, MAPS - 1).map((m) => ({ key: `map${m}`, label: `MIDI Map ${m + 1}` })), { key: 'chains', label: 'Program chains' }],
  note: 'Get reads them, Send writes all three maps and ten chains. The unit uses a map or the chains while Sort Mode on its panel is MIDI Map or Program Chain.',
  fetch: async (api) => { const d = await readParts(api, MAP_PARTS, MAPS_SIZE); state.mapsRead = true; return d; },
  receive: takePart(MAP_PARTS),
  sendAll: {
    label: 'Send', title: 'Write the three maps and ten chains',
    question: () => (state.mapsRead ? 'Replace the three program maps and ten program chains of the MPX 1?' : 'The unit\'s maps have not been read. Replace its three program maps and ten program chains by the ones shown here? Cancel, then Get, to start from its own.'),
    build: mapDumps,
  },
  toSyx: (d, ctx) => mapDumps(d, ctx).flat(),
  fromSyx: joinParts(MAP_PARTS, initMaps),
};

/** One stored program: its dump, ended by its name (an empty program answers with its name only). */
const programStep = (n) => ({
  label: `Program ${no(n)}`, group: n < M.PRESETS ? 'the presets' : 'the user programs', ...(n < M.PRESETS ? { optional: true } : {}), entry: n < M.PRESETS ? 'Presets 1-200' : 'User programs 201-250',
  bytes: (ctx) => [M.request(devOf(ctx), 0x1b, M.w16(n)), M.request(devOf(ctx), 0x1a, M.w16(n))], timeout: 3000, quiet: 1000, seconds: 0.45, silentOk: true,
  accept: isProgram(n), end: (raw) => { const x = M.parse(raw); return x?.kind === 'info' && x.n === n; }, expect: () => false,
});
const partStep = (entry, seconds) => ([p, , n], i) => ({ label: `${entry}: ${pathName(p) ?? i + 1}`, group: entry.toLowerCase(), entry, bytes: (ctx) => M.askBytes(devOf(ctx), p), expect: 1, timeout: 3000, seconds: seconds + n / 1500, accept: (raw) => { const x = M.parse(raw); return x?.kind === 'value' && same(x.path, p); } });

export default {
  coverage: 'Edits the current program live (all 76 effects of the six blocks with every setting and value text the unit shows, the audio path, controllers, tempo, 5 patches, Soft Row, database marks, names), reads its 200 presets, reads and writes the 50 user programs, the system settings, global and bypass patches, controllers sent, 3 program maps and 10 chains. Made for OS 1.10.',
  sysex: { manufacturer: [0x06], model: 0x09, deviceIdDefault: 0 },
  keyboard: false,
  unitSetup: [
    { name: 'Sysex', value: 'On', where: 'System button, MIDI, the page "Sysex"', need: 'everything this editor reads and sends.', required: true, more: 'It is On, and the Device ID 0, on a unit started fresh. Device ID 127 on this page reaches an MPX 1 with any ID.' },
    { name: 'Pgm Change', value: 'On, and Receive on any channel', where: 'System button, MIDI', need: 'loading a program on the unit from here (Edit).', more: 'It can also be set from the System page here.' },
    { name: 'MemProtect', value: 'Off', where: 'System button, Modes', need: 'storing user programs.', more: 'It can also be set from the System page here.' },
  ],
  minGap: 10,
  gapAfter,
  requests: [
    { label: 'Current program', bytes: (ctx) => M.request(devOf(ctx), 0x1b, M.w16(M.CURRENT)), timeout: 3000 },
    ...MAP_PARTS.map(partStep('Program maps and chains', 0.1)), ...SYS_PARTS.map(partStep('System settings', 0.1)),
  ],
  fullDump: [
    ...range(M.PRESETS, M.PROGRAMS - 1).map(programStep), ...range(0, M.PRESETS - 1).map(programStep),
    ...SYS_PARTS.map(partStep('System settings', 0.1)), ...MAP_PARTS.map(partStep('Program maps and chains', 0.1)),
  ],
  identity: (raw) => raw?.[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 6 && raw[6] === 0 && raw[7] === 0 && raw[8] === 9,
  isOwn: M.isMpx1,
  isRequest: (raw) => M.parse(raw)?.kind === 'request',
  recognise: (raw) => { const x = M.parse(raw); return x?.kind === 'program' || (x?.kind === 'value' && [...SYS_PARTS, ...MAP_PARTS].some(([p]) => same(p, x.path))); },
  describe,
  libraryItems,
  simulate,
  objects: [program, system, maps],
  midiNotes: [
    'SysEx F0 06 09 <device> <class> ... F7, each data byte as two nibbles, the low one first. The unit answers its own Device ID and 127.',
    'Class 06 asks for a class: 1B n (a program, 417 bytes), 1C n (packed, 277 bytes), 1A n (name and effects), 01 path (a value). Program FFFF is the current one. An empty user program answers 1B with nothing.',
    'Class 01 sets the bytes at a path of the unit\'s parameter tree. Writing to an effect\'s number loads that effect; the unit refuses silently when it does not run beside the others.',
    'After each program it takes the unit sends 12 03 and 12 04. It sends them even when MemProtect keeps the program from being stored.',
    'While it shows "Dump in progress", up to 1.2 s after a program it sent, the unit takes no program change.',
    'Controller 32 picks the bank (0: programs 1-100, 1: 101-200, 2: 201-250), then a program change 1-100. Sorted by MIDI Map or Program Chain, program changes in bank 0 go through the map or start a chain.',
    'A program dump to a preset number is ignored.',
  ],
};
export const _test = { params, system, maps, program, toCommon, fromCommon, describe, libraryItems, simulate, demoProgram, MAP_PARTS, SYS_PARTS, busy, initSystem, initMaps, systemMessages, mapDumps };
