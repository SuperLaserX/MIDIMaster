// Lexicon MPX G2 (1998 guitar effects processor, OS 1.10): seven effect blocks (Effect 1, Effect 2, Chorus, Delay, Reverb, EQ, Gain) in
// any order and on one or two paths, controllers, five patches, noise gate, speaker simulator, 250 presets and 50 user programs. Every
// name, range and value text is what the OS gives in the emulator (lexicon-mpxg2-data.js, written by tools/lexicon/mpxg2/make_data.py);
// the messages and the layout of a program are in lexicon-mpxg2-format.js; all of it is checked against the OS
// (tools/lexicon/mpxg2/check_editor.mjs).
//   program  the current program: each change goes out at once; what has no message of its own (the audio path, a dry level in dB, the
//            knob name) as the whole current program
//   system   audio, modes, MIDI, global patches, controllers sent: each change at once
//   maps     the three program maps and ten program chains: sent whole
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy as tidyReport } from './translate-helpers.js';
import { programList } from '../generic/program-list.js';
import { blockChain } from './fx-blocks.js';
import { fxGenerator } from './fx-generator.js';
import { SYSTEM, GLOBAL_TO, TABLES } from './lexicon-mpxg2-data.js';
import * as M from './lexicon-mpxg2-format.js';

const { P, SIZE, FX, COUNT, BLOCKS, KINDS, CONTROLS, SOURCES, PRESET_NAMES, NONE, ROUTE } = M;
const FAMILY = 'lexicon-mpxg2';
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
  MuteS: 'mutes the source while the loop plays', Clear: 'empties the delay', Layer: 'records over the loop', Replc: 'replaces what the loop holds', Delay: 'plays it as a delay', Thrsh: 'threshold: the level it starts at', Int: 'interval; @ is an octave lower again, * an octave higher', Key: 'key of the harmony',
  ATime: 'attack time in ms', RTime: 'release time in ms', HTime: 'hold time in ms', Gain: 'gain', Lo: 'low tone control', Mid: 'middle tone control', Hi: 'high tone control', InLvl: 'level into the preamp', Tone: 'high end of the drive', Feel: 'how the drive reacts to the playing', Trebl: 'treble after the drive', High: 'high tone control', Low: 'low tone control',
  'C-Vol': 'level of the clean signal', CTone: 'tone controls in the clean signal', GTone: 'tone controls in the gain signal', 'C Byp': 'the clean channel', Send: 'gain or clean signal to the send', IType: 'which input it takes', Blend: 'the effect against the signal in the block', Freq: 'frequency in Hz', Type: 'waveform', Note: 'note of the test tone',
};
const helpOf = (name, where) => { const t = LONG[name] ?? LONG[name.replace(/[- ]?[LR]?\d?$/, '')]; return t ? `${name}: ${t}` : `${name} (${where})`; };

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// ------------------------------------------------------------------ messages
const whole = (d, ctx) => M.programDump(devOf(ctx), M.CURRENT, d);
const patchDump = (d, ctx) => M.setBytes(devOf(ctx), [1, 9, 2], [...d.subarray(P.patch, P.patch + M.PATCHES * M.PATCH)]);
const softDump = (d, ctx) => M.setBytes(devOf(ctx), [1, 9, 3], [...d.subarray(P.soft, P.soft + 2 * M.SOFT)]);

// ------------------------------------------------------------------ program parameters
/** The controls of one parameter: its value and, where it has them, its unit, the two numbers of a value against the beat, a dry level. */
function controls({ key, label, name, k, o, live, group, section, help, hidden }) {
  const off = (d) => (hidden?.(d) ? { hidden: true } : null);
  const send = (_v, ctx, d) => M.setBytes(devOf(ctx), live, [...d.subarray(o, o + M.bytesOf(k))]);
  const base = { group, section, offset: o, send };
  const out = [];
  if (M.isList(k)) {
    out.push({ ...base, key, label, options: range(k.min, k.max).map((v) => [v, M.tableText(k.t, v)]), control: 'list', help, dynamic: (d) => off(d) ?? {} });
    return out;
  }
  const other = (d) => (k.u === 'mix' ? M.unitOf(d, o, k) === 1 : M.onBeat(d, o, k)); // shown by the controls below
  out.push({
    ...base, key, label, size: k.s, min: k.min, max: k.max, control: 'knob', knobScale: 'raw', help,
    get: (d) => (other(d) ? k.min : M.read(d, o, k)), set: (d, v) => { if (!other(d)) M.write(d, o, k, v); },
    format: (v) => (k.z ? null : M.tableText(Array.isArray(k.t) ? k.t[0] : k.t, v)) ?? String(v),
    dynamic: (d) => off(d) ?? (other(d) ? { hidden: true } : { max: M.topOf(d, o, k), format: (v) => M.show(d, o, k, v), parse: (t) => M.parseValue(d, o, k, t) }),
  });
  if (M.hasUnits(k)) {
    const units = k.u === 'rate' ? M.RATE_UNITS : k.u === 'time' ? M.TIME_UNITS : M.MIX_UNITS;
    out.push({
      ...base, key: `${key}u`, label: k.u === 'mix' ? 'Mix Control' : `${label} units`, options: units.map((t, i) => [i, t]), control: 'list', dynamic: (d) => off(d) ?? {},
      help: k.u === 'mix' ? 'Effect Mix: effect against dry signal in percent. Dry Level: the effect stays full, the dry signal is set in dB. A patch on it gets the whole new range' : 'Against the beat it follows the program\'s tempo. A patch on this value gets the whole range of the new unit, as on the unit',
      get: (d) => M.unitOf(d, o, k), set: (d, v) => { M.setUnit(d, o, k, v); },
      ...(k.u === 'mix' ? { send: (_v, ctx, d) => M.setBytes(devOf(ctx), live, [M.unitOf(d, o, k) ? 102 : 101]) } : {}),
    });
    if (k.u === 'mix') out.push({
      ...base, key: `${key}d`, label: 'Dry Level', min: -97, max: -1, control: 'knob', help: 'Level of the dry signal beside the full effect. Sent with the whole current program: the unit has no message for it',
      get: (d) => (other(d) ? d[o] - 256 : -1), set: (d, v) => { if (other(d)) d[o] = v & 255; }, format: M.dryText, parse: (t) => M.parseText(M.dryText, t, -97, -1),
      dynamic: (d) => off(d) ?? (other(d) ? {} : { hidden: true }), send: (_v, ctx, d) => whole(d, ctx),
    });
    else [k.u === 'rate' ? 'Cycles' : 'Echoes', 'Beats'].forEach((t, i, all) => out.push({
      ...base, key: `${key}${i ? 'b' : 'a'}`, label: `${label}: ${t}`, min: 1, max: 24, control: 'knob', help: `${name} is ${all[0].toLowerCase()}:${all[1].toLowerCase()}, as 2:1 on the unit`,
      get: (d) => (M.onBeat(d, o, k) ? M.beat(d[o] | (d[o + 1] << 8))[i] : 1), set: (d, v) => { if (!M.onBeat(d, o, k)) return; const x = M.beat(d[o] | (d[o + 1] << 8)); x[i] = v; M.write(d, o, k, M.fromBeat(...x)); },
      dynamic: (d) => off(d) ?? (M.onBeat(d, o, k) ? {} : { hidden: true }),
    }));
  } else if (k.u) {
    const at = o + k.s;
    const more = {
      opt: { label: 'Optimize', min: k.ur[0], max: k.ur[1], control: 'knob', format: (v) => (k.ur[0] ? `${v}ms` : `${v}`), help: `Optimize, for ${name}: longer is smoother, shorter is quicker` },
      insert: { label: `${label} insert`, options: [...FX.slice(0, 6), 'Input'].map((t, i) => [i, t]), control: 'list', help: 'Fbk insert: the block whose output feeds the delay back' },
      model: { label: 'Type', options: [[0, 'Model C'], [1, 'Model V']], control: 'list', help: 'The wah pedal it is modelled on' },
      src: { label: 'Src', options: [[1, 'Guitar Input'], [2, 'Returns Only']], control: 'list', help: 'The signal the threshold listens to' },
    }[k.u];
    out.push({ ...base, key: `${key}u`, ...more, offset: at, dynamic: (d) => off(d) ?? {} });
  }
  return out;
}

const BAND = { L: 'Left', R: 'Right' };
/** The card of a parameter: numbered ones of an effect together, left and right apart. */
export function place(e, a, i, name) {
  if (/^(Mix|Level)$/.test(name)) return 'Output';
  let m = /^(?:G|Fc|Q|M|Vol)-([LR])(\d)?$/.exec(name);
  if (m) return m[2] ? `${BAND[m[1]]} ${m[2]}` : BAND[m[1]];
  m = /^\D+?\s?(\d)$/.exec(name);
  if (!m) return 'Main';
  if (e === 5) return /-Band/.test(BLOCKS[e][a][0]) ? `Band ${m[1]}` : 'Main';
  return `${e === 3 ? 'Delay' : /^Pan/.test(name) ? 'Pan' : /^Tune/.test(name) ? 'Voice' : 'Sweep'} ${m[1]}`;
}
const section = (e) => `fx${e}`;
const onSend = (e) => (_v, ctx, d) => M.setBytes(devOf(ctx), [0, 24, e], [M.isOn(d, e) ? 0 : 1]); // the unit's own value is the bypass
function effectParams() {
  const out = [];
  FX.forEach((fx, e) => {
    const all = BLOCKS[e].map((_, a) => [a, M.algName(e, a)]);
    out.push({
      key: `alg${e}`, label: fx, group: 'Effect', section: section(e), offset: P.alg + e, options: all, control: 'list', relayout: true,
      get: (d) => M.algOf(d, e), set: (d, a) => { if (BLOCKS[e][a] && a !== M.algOf(d, e) && (!a || M.fitsWith(d, e, a))) M.loadAlgorithm(d, e, a); },
      dynamic: (d) => ({ options: all.filter(([a]) => !a || a === M.algOf(d, e) || M.fitsWith(d, e, a)) }),
      send: (_v, ctx, d) => M.setBytes(devOf(ctx), [0, e], [M.algOf(d, e)]),
      help: 'A new effect starts with the unit\'s own values; patches and Soft Row places on the old one are cleared. The list leaves out what does not run together with the others.',
    });
    out.push({
      key: `on${e}`, label: 'On', group: 'Effect', section: section(e), offset: P.on, shift: e, bits: 1, options: [[0, 'Off'], [1, 'On']], control: 'switch', send: onSend(e),
      dynamic: (d) => (M.algOf(d, e) ? {} : { hidden: true }), help: `The unit's ${fx} button, stored with the program`,
    });
    BLOCKS[e].forEach((A, a) => (A[1] ?? []).forEach(([name, kn, at], i) => out.push(...controls({
      key: `p${e}_${a}_${i}`, name, label: name, k: KINDS[kn], o: P.block * e + at, live: [0, e, a, i], group: place(e, a, i, name), section: section(e), help: cap(helpOf(name, A[0])), hidden: (d) => M.algOf(d, e) !== a,
    }))));
  });
  return out;
}
const CARD = { Knob: 'Knob', 'A/B': 'A/B Glide', Rand: 'Random', Env: 'Envelope', LFO1: 'LFO 1', LFO2: 'LFO 2', Post: 'Program', Send: 'Send', SpkrSim: 'Speaker simulator', NGate: 'Noise gate', Tempo: 'Tempo', 'Toe Patches': 'Toe switch' };
const REST_HELP = {
  '15Mix': 'Mix of the whole program (System, Mix: Program)', '15Level': 'Level of the whole program', PostBypLvl: 'Level of the program while it is bypassed', '16Level': 'Level of the send', SendBypLvl: 'Level of the send while it is bypassed',
  '20Rate': 'Tempo of the program (System, Tempo: Program). While Source is MIDI the unit follows MIDI Clock', '20Source': 'The tempo\'s source', 'Beat Value': 'The note that counts as a beat', 'Tap Source': 'A controller that taps the tempo', Average: 'The time over which the taps are averaged', 'Scr Level': 'The tap source counts above this level',
  '18Enable': 'Speaker simulator on or off', Cabinet: 'The guitar amplifier\'s cabinet it sounds like', '19Enable': 'What the noise gate listens to, or Off', '19Send': 'On: the send is gated too', '19Thrsh': 'The gate opens above this level', Atten: 'How far it turns down when closed', Offset: 'How far below the threshold it closes', '19Delay': 'Delay of the gated signal, so that it opens in time',
};
const TOE = ['Effect 1', 'Effect 2', 'Chorus', 'Delay', 'Reverb', 'EQ', 'Gain'];
function controllerParams() {
  const out = [];
  for (const [e, name, list] of CONTROLS) for (const [n, kn, o, p] of list) {
    const sec = e < 13 || e === 21 ? 'control' : e === 18 || e === 19 ? 'gate' : 'program';
    out.push(...controls({
      key: `c${e}_${p}`, name: n, label: e === 21 ? TOE[p] : e === 20 && n === 'Rate' ? 'Tempo' : n, k: KINDS[kn], o, live: [0, e, p], group: CARD[name] ?? name, section: sec,
      help: e === 21 ? `What the toe switch of the pedal does to ${TOE[p]}` : cap(REST_HELP[e + n] ?? REST_HELP[n] ?? helpOf(n, CARD[name] ?? name)),
    }));
  }
  out.push({ key: 'on7', label: 'Insert', group: 'Send', section: 'program', offset: P.on, shift: 7, bits: 1, options: [[0, 'Off'], [1, 'On']], control: 'switch', send: onSend(7), help: 'The unit\'s Insert button, stored with the program' });
  // the knob stays between Low and High: its value goes along
  const own = (key) => out.find((p) => p.key === key);
  for (const i of [0, 1, 2]) {
    const p = own(`c7_${i}`), set = p.set, send = p.send;
    p.set = (d, v) => { set(d, v); M.settle(d); };
    if (i) p.send = (v, ctx, d) => [send(v, ctx, d), own('c7_0').send(0, ctx, d)];
  }
  const value = own('c7_0'), shown = value.dynamic;
  value.dynamic = (d) => { const lo = d[P.knob + 1], hi = d[P.knob + 2]; return { ...shown(d), min: lo, max: Math.max(lo, hi) }; };
  // Source MIDI sets the tempo to 120, and a new Tap Source can count as a tap: the tempo goes along
  const rate = own('c20_0'), source = own('c20_1'), tap = own('c20_3'), sendSource = source.send, sendTap = tap.send;
  source.set = (d, v) => { if (v === 1 && d[P.tempo + 2] !== 1) { d[P.tempo] = 120; d[P.tempo + 1] = 0; } d[P.tempo + 2] = v; };
  source.send = (v, ctx, d) => [sendSource(v, ctx, d), rate.send(0, ctx, d)];
  tap.send = (v, ctx, d) => [sendTap(v, ctx, d), rate.send(0, ctx, d)];
  return out;
}

// ------------------------------------------------------------------ the audio path
const CONNECT = ['Stereo', 'Left only', 'Right only', 'Left to both', 'Right to both'].map((t, i) => [i, t]);
const AT = ['Upper path', 'Lower path', 'Joins the paths', 'Path splits after it'];
const redo = (d, ctx) => whole(d, ctx);
function routeParams() {
  const out = [], sec = 'routing';
  const two = (d, i) => !!d[M.routeAt(i) + 4];
  const place1 = (i) => ({ key: `at${i}`, label: i ? 'Place' : 'Path', group: i ? `Position ${i}` : 'Input', section: sec, offset: M.routeAt(i) + 3, options: AT.map((t, v) => [v, t]), control: 'list', relayout: true, send: (_v, ctx, d) => redo(d, ctx), get: (d) => d[M.routeAt(i) + 3], set: (d, v) => { d[M.routeAt(i) + 3] = v; M.fixRoutes(d); }, dynamic: (d) => ({ options: placesAt(d, i) }), help: 'After a split there are two paths until an effect joins them, at the latest the output' });
  out.push({ ...place1(0) });
  for (let i = 1; i < 8; i++) {
    const o = M.routeAt(i);
    out.push({
      key: `fx${i}`, label: 'Effect', group: `Position ${i}`, section: sec, offset: o, options: FX.map((t, v) => [v, t]), control: 'list', relayout: true, send: (_v, ctx, d) => redo(d, ctx),
      get: (d) => d[o], set: (d, v) => { const j = range(1, 7).find((x) => d[M.routeAt(x)] === v); if (j) d[M.routeAt(j)] = d[o]; d[o] = v; M.fixRoutes(d); }, help: 'Changes places with the effect chosen',
    }, place1(i));
  }
  for (let i = 1; i < 9; i++) {
    const o = M.routeAt(i), group = i === 8 ? 'Output' : `Position ${i}`;
    out.push(
      { key: `up${i}`, label: 'Input', group, section: sec, offset: o + 1, options: CONNECT, control: 'list', send: (_v, ctx, d) => redo(d, ctx), dynamic: (d) => (two(d, i) ? { label: 'Upper input' } : {}), help: 'What comes in: both sides, or one of them' },
      { key: `lo${i}`, label: 'Lower input', group, section: sec, offset: o + 2, options: CONNECT, control: 'list', get: (d) => d[o + 2], set: (d, v) => { d[o + 2] = v; M.fixRoutes(d); }, send: (_v, ctx, d) => redo(d, ctx), dynamic: (d) => (two(d, i) ? {} : { hidden: true }), help: 'What comes in on the lower path here; it passes on when the effect sits on the upper one' },
    );
  }
  return out;
}
/** Places position i can take now: the unit runs one split and one join. */
function placesAt(d, i) {
  const now = d[M.routeAt(i) + 3], out = [];
  for (const v of d[M.routeAt(i) + 4] ? [0, 1, 2] : [0, 3]) {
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
    if (x.fx >= COUNT) return { label: x.fx === 8 ? 'IN' : 'OUT' };
    const a = M.algOf(d, x.fx), c = side === 'lower' ? x.lower : x.upper;
    return { label: FX[x.fx], sub: !a ? 'no effect' : `${M.algName(x.fx, a)}${M.isOn(d, x.fx) ? '' : ', off'}${c ? `, ${['', 'L', 'R', 'L>LR', 'R>LR'][c]}` : ''}` };
  };
  for (const x of M.routes(d)) {
    if (paths) {
      if (x.at === ROUTE.join) { parts.push({ upper: paths[0], lower: paths[1] }); paths = null; line = [block(x)]; continue; }
      paths[x.at === ROUTE.lower ? 1 : 0].push(block(x, x.at === ROUTE.lower ? 'lower' : ''));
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
  for (const e of range(0, COUNT - 1)) for (let p = 0; p < MOST; p++) out.push([code(e, p), `${FX[e]} setting ${p + 1}`]);
  for (const t of M.targets(d, patch)) out.push([code(t.e, t.p), label(t)]);
  return out;
};
const sources = SOURCES.map((t, i) => [i, t]);
function patchParams() {
  const out = [], ALL = [[NOWHERE, 'None'], ...PLACES(true)];
  for (let i = 0; i < M.PATCHES; i++) {
    const o = M.patchAt(i), group = `Patch ${i + 1}`, base = { group, section: 'patches', send: (_v, ctx, d) => patchDump(d, ctx) };
    const t = (d) => M.patchTarget(d, i), off = (d) => !t(d);
    out.push(
      { ...base, key: `src${i}`, label: 'Source', offset: o, options: sources, control: 'list', help: 'The controller that moves the destination' },
      {
        ...base, key: `dst${i}`, label: 'Destination', offset: o + 4, options: ALL, control: 'list', relayout: true,
        get: (d) => (d[o + 4] === NONE ? NOWHERE : code(d[o + 4], d[o + 5] & 31)), set: (d, v) => { if (v === NOWHERE) M.clearPatch(d, i); else if (d[o + 4] === NONE || v !== code(d[o + 4], d[o + 5])) M.setPatchTarget(d, i, v >> 5, v & 31); },
        dynamic: (d) => ({ options: [[NOWHERE, 'None'], ...M.targets(d, true).map((x) => [code(x.e, x.p), label(x)])] }),
        help: 'Any setting of the effects in use, the controllers or the program, or the bypass of a block. A new one starts with its whole range',
      },
      ...['Source min', 'Source mid', 'Source max'].map((name, n) => ({
        ...base, key: `s${n}_${i}`, label: name, offset: o + 1 + n, min: 0, max: 127, dynamic: (d) => (off(d) ? { hidden: true } : {}), help: 'The controller\'s value here gives the destination value below it',
        ...(n === 1 ? {
          options: [[NONE, 'None'], ...range(0, 127).map((v) => [v, String(v)])], control: 'list', help: 'A middle point, where the movement can change its slope; None: straight from minimum to maximum',
          set: (d, v) => { d[o + 2] = v; if (v !== NONE && (d[o + 8] | (d[o + 9] << 8)) === M.NO_MID) { const x = t(d); M.setPatchValue(d, i, 1, x && !(M.onBeat(d, x.o, x.k) && !M.isBypass(x)) ? Math.round((M.patchValue(d, i, 0) + M.patchValue(d, i, 2)) / 2) : M.patchValue(d, i, 0)); } },
        } : {}),
      })),
      ...['Destination min', 'Destination mid', 'Destination max'].map((name, n) => {
        const beat = (d) => { const x = t(d); return x && !M.isBypass(x) && M.onBeat(d, x.o, x.k) ? x : null; };
        const step = (v) => { const [a, b] = M.beat(v); return (Math.min(24, Math.max(1, b)) - 1) * 24 + Math.min(24, Math.max(1, a)) - 1; };
        return {
          ...base, key: `d${n}_${i}`, label: name, offset: o + 6 + 2 * n, size: 2, min: -4800, max: 32767, control: 'knob', knobScale: 'raw',
          get: (d) => { const v = M.patchValue(d, i, n); return beat(d) ? step(v & 0xffff) : v === -32768 ? 0 : v; },
          set: (d, v) => { const x = beat(d); if (!off(d)) M.setPatchValue(d, i, n, x ? M.fromBeat((v % 24) + 1, Math.floor(v / 24) + 1) : v); },
          format: (v) => String(v),
          dynamic: (d) => {
            const x = t(d);
            if (!x || (n === 1 && d[o + 2] === NONE)) return { hidden: true };
            if (beat(d)) return { min: 0, max: 575, format: (v) => `${(v % 24) + 1}:${Math.floor(v / 24) + 1}`, parse: (s) => { const m = /(\d+)\s*:\s*(\d+)/.exec(s); return m ? (Math.min(24, Math.max(1, +m[2])) - 1) * 24 + Math.min(24, Math.max(1, +m[1])) - 1 : null; } };
            if (M.isBypass(x)) return { min: 0, max: 1, format: (v) => (v ? 'Bypassed' : 'On'), parse: (s) => (/^b/i.test(s) ? 1 : /^on/i.test(s) ? 0 : null) };
            const [min, max] = M.limits(d, x.o, x.k);
            return { min, max, format: (v) => M.show(d, x.o, x.k, v), parse: (s) => M.parseValue(d, x.o, x.k, s) };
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
const EFFECT_MARKS = [['Chorus', 0], ['Delay', 1], ['Dist', 2], ['EQ', 3], ['Flanger', 4], ['Gain', 5], ['Mod', 6], ['Ovrdrv', 7], ['Phaser', 8], ['Pitch', 9], ['Reverb', 10], ['SpkrSim', 11], ['Wah', 12]];
const STYLE_MARKS = [['All', 16], ['Acoustic', 17], ['Bass', 18], ['Blues', 19], ['Clean', 20], ['Country', 21], ['Jazz', 22], ['Rock', 23]], APP_MARKS = [['FX Loop', 13], ['Stand Alone', 14], ['Amp In', 15]];
const marks = (list, group, help) => list.map(([t, bit]) => ({
  key: `db${bit}`, label: t, group, section: 'program', offset: P.flags + (bit >> 3), shift: bit & 7, bits: 1, options: [[0, 'No'], [1, 'Yes']], control: 'switch', help,
  send: (_v, ctx, d) => M.setBytes(devOf(ctx), [0, 17, 0], [...d.subarray(P.flags, P.flags + 3)]),
}));

const params = [
  ...effectParams(), ...routeParams(), ...controllerParams(), ...patchParams(), ...softParams(),
  ...marks(STYLE_MARKS, 'Database: guitar style', 'The unit finds the program under this style (Options button, Search for Guitar Style)'), ...marks(EFFECT_MARKS, 'Database: effect type', 'The unit finds the program under this effect (Options button, Search for Effect type)'),
  ...marks(APP_MARKS, 'Database: use', 'How the program is meant to be connected; the unit shows it over the program\'s name'),
];

// ------------------------------------------------------------------ programs in the unit
const no = (n) => String(n + 1);
const ofBank = (bank, i) => (bank ? i : M.PRESETS + i);
const at = (n) => (n < M.PRESETS ? [1, n] : [0, n - M.PRESETS]);
const isProgram = (n) => (raw) => { const x = M.parse(raw); return x?.kind === 'program' && (n == null || x.n === n); };
const channelOf = (ctx) => { const s = ctx?.data?.system, c = s?.length === SYS_SIZE ? s[0] : ctx?.channel ?? 0; return c < 16 ? c : (ctx?.channel ?? 0) & 15; };
/** Bank select (controller 32: hundreds) and program change; none while the unit takes no program changes. */
export function selectMessages(n, ctx) {
  const c = channelOf(ctx);
  return [[0xb0 | c, 32, Math.floor(n / 100)], [0xc0 | c, n % 100]];
}
async function info(api, n) { return api.request(M.request(devOf(api.ctx), 0x1a, M.w16(n)), (r) => { const x = M.parse(r); return x?.kind === 'info' && x.n === n; }, (r) => M.parse(r)); }
const readProgram = (api, n) => api.request(M.askProgram(devOf(api.ctx), n), isProgram(n), (r) => M.parse(r).data);
const valueAt = (p) => (r) => { const x = M.parse(r); return x?.kind === 'value' && same(x.path, p); };
/** Does user program n hold `data`? The OS now and then spoils a message as it receives it, so stores are read back. The name comes
 *  first: an empty program reads as whatever program was read before. */
async function holds(api, n, data) {
  if ((await info(api, n)).empty) return false;
  return same(M.fit(await readProgram(api, n)), M.fit(data));
}
/** After a send of many messages (def.afterSend): every user program in them is read back, a wrong one sent once more. */
async function afterSend(api, msgs) {
  const last = new Map(), lost = [], unread = [];
  for (const m of msgs) { const x = M.parse(m); if (x?.kind === 'program' && x.n >= M.PRESETS && x.n < M.PROGRAMS) last.set(x.n, { m, data: x.data }); }
  for (const [n, { m, data }] of last) {
    try {
      if (await holds(api, n, data)) continue;
      await api.send(m);
      if (!(await holds(api, n, data))) lost.push(no(n));
    } catch { unread.push(no(n)); if (unread.length > 2) { unread.push(...[...last.keys()].slice([...last.keys()].indexOf(n) + 1).map(no)); break; } } // the unit has stopped answering
  }
  return { checked: last.size, lost, unread };
}
/** Load a program on the unit and read it. Program changes can be off, on another channel or go through a map: when the unit is not on
 *  that program afterwards, it gets it as the current program. */
async function fetchProgram(api, bank, i) {
  const n = ofBank(bank, i);
  if (!bank && (await info(api, n)).empty) throw new Error(`Program ${no(n)} is empty.`);
  api.send(selectMessages(n, api.ctx));
  const data = await readProgram(api, n), at = [0, 17, 2];
  const loaded = await api.request(M.askBytes(devOf(api.ctx), at), valueAt(at), (r) => M.parse(r).bytes);
  if ((loaded[0] | (loaded[1] << 8)) !== n) api.send(whole(data, api.ctx));
  return data;
}

// ------------------------------------------------------------------ system
export const SYS = { setup: 0, bypass: 40, name: 49, global: 58, send: 78 };
export const SYS_SIZE = 78 + 158, SETUP_NAME = 9;
const SYS_HELP = {
  'Pgm Load': 'Auto: a program loads as the knob turns; Manual: with >Yes', Mix: 'Program: each program has its own mix; Global: one for all', PgmBypass: 'What is heard while a program loads', Tempo: 'Program: each program has its own tempo; Global: one for all',
  MemProtect: 'On: nothing is stored, from here either', Brightness: 'Brightness of the display', Sleep: 'What the display shows when the unit is left alone', PostBypass: 'What the Bypass button does to the main outputs', SendBypass: 'What the Bypass button does to the send', Insert: 'What the insert jacks are used as', 'Pgm Change': 'Off: the unit takes no program changes', 'Auto Store': 'On: changes are stored as they are made',
  Receive: 'The channel for program changes and controllers', Transmit: 'The channel the unit sends on', 'Ctl Smooth': 'How much incoming controllers are smoothed', 'Clock Send': 'On: the unit sends MIDI Clock at its tempo', Automation: 'On: the unit sends every change as SysEx; this editor follows it', 'Soft Thru': 'On: what comes in at MIDI In goes out again', 'Pgm+': 'A controller that steps to the next program', 'Pgm-': 'A controller that steps to the last program',
  'Soft Sat': 'Soft saturation of the analog input', OutputMode: 'Stereo, or both sides together on each output', GlbSpkrSim: 'Program: each program has its own speaker simulator; Global: one for all', GlbNoiseGt: 'Program: each program has its own noise gate; Global: one for all', 'Glb Reverb': 'Program: each program has its own reverb; Global: one for all', 'Glb Bypass': 'Program: each program has its own effects on and off; Global: they stay as they are',
};
const SORTS = ['Number', 'Guitar Style', 'Effect type', 'App & Effect', 'MIDI Maps', 'Program Chains', 'Last 10 Loaded'];
const sysBytes = { bypass: [[1, 9, 5], SYS.bypass, 9], global: [[1, 9, 6], SYS.global, 20], send: [[1, 9, 4], SYS.send, 158] };
const sysDump = (which) => (_v, ctx, d) => { const [p, o, n] = sysBytes[which]; return M.setBytes(devOf(ctx), p, [...d.subarray(o, o + n)]); };
const listOf = (t, lo, hi) => range(lo, hi).map((v) => [v, M.tableText(t, v)]).filter(([, x]) => x !== null);
const EXTRA = [ // [key, path, offset, bytes]
  ['speed', [1, 2, 9], 1, 2], ['sort', [1, 1, 13], 12, 1],
];
function systemParams() {
  const out = [];
  for (const [p, name, o, lo, hi, t] of SYSTEM) {
    const list = (hi - lo < 20 && name !== 'Brightness') || lo === 20;
    out.push({
      key: `s${p[1]}_${p[2]}`, label: name, group: { 0: 'Audio', 1: 'Modes', 2: 'MIDI', 15: 'Global effects' }[p[1]], section: 'main', offset: o, help: SYS_HELP[name] ?? name, send: (_v, ctx, d) => M.setBytes(devOf(ctx), p, [d[o]]),
      ...(list ? { options: listOf(t, lo, hi), control: 'list' } : { min: lo, max: hi, format: (v) => M.tableText(t, v) ?? String(v), control: 'knob' }),
    });
  }
  out.push({ key: 'sort', label: 'Sort Mode', group: 'Modes', section: 'main', offset: 12, options: SORTS.map((t, i) => [i + 1, t]), control: 'list', help: 'The order the unit\'s knob goes through the programs. MIDI Maps and Program Chains: program changes 1-100 go through them', send: (_v, ctx, d) => M.setBytes(devOf(ctx), [1, 1, 13], [d[12]]) });
  out.push({ key: 'speed', label: 'Speed', group: 'MIDI', section: 'main', offset: 1, size: 2, options: [[1, 'Medium Fast'], [2, 'Medium Slow'], [3, 'Slow']], control: 'list', get: (d) => d[1] | (d[2] << 8), set: (d, v) => { d[1] = v; d[2] = 0; }, help: 'How fast the unit sends dumps', send: (_v, ctx, d) => M.setBytes(devOf(ctx), [1, 2, 9], [d[1], d[2]]) });
  for (let i = 0; i < 10; i++) out.push(
    { key: `gs${i}`, label: 'Source', group: `Global patch ${i + 1}`, section: 'global', offset: SYS.global + i, options: [[19, 'None'], ...SOURCES.map((t, v) => [v, t]).slice(20)], control: 'list', send: sysDump('global'), help: 'The controller that sets it, whatever program is loaded' },
    { key: `gd${i}`, label: 'Destination', group: `Global patch ${i + 1}`, section: 'global', offset: SYS.global + 10 + i, options: listOf(GLOBAL_TO, 0, 19).map(([v, t]) => [v, v ? t : 'None']), control: 'list', send: sysDump('global'), help: 'A mix or level in every program, or a function of the JamMan loop' },
  );
  ['Master Bypass', 'Gain', 'Effect 1', 'Effect 2', 'Chorus', 'Delay', 'Reverb', 'EQ', 'Insert'].forEach((t, i) => out.push({ key: `by${i}`, label: t, group: 'Bypass controllers', section: 'global', offset: SYS.bypass + i, options: [[20, 'None'], ...SOURCES.map((x, v) => [v, x]).slice(21, 145)], control: 'list', send: sysDump('bypass'), help: i ? `The controller that switches ${t} off (0) and on` : 'The controller that bypasses the whole unit' }));
  SOURCES.forEach((t, i) => { if (i) out.push({ key: `cs${i}`, label: t, group: i < 27 || i > 144 ? 'Controllers of the unit' : `CC${Math.floor((i - 27) / 20) * 20 + 1}-${Math.min(119, Math.floor((i - 27) / 20) * 20 + 20)}`, section: 'send', offset: SYS.send + i, options: [[26, 'None'], ...SOURCES.map((x, v) => [v, x]).slice(27, 145)], control: 'list', send: sysDump('send'), help: `Ctl Send: the MIDI controller the unit sends for ${t}` }); });
  return out;
}

// ------------------------------------------------------------------ program maps and chains
const MAPS = 3, CHAINS = 10, LINKS = 10, MAP = 256, CHAIN = 21;
export const MAPS_SIZE = MAPS * MAP + CHAINS * CHAIN;
const chainAt = (c) => MAPS * MAP + CHAIN * c;
/** Beside the 300 programs a place can hold a function of the unit, or nothing. */
export const FUNCTIONS = ['JM Clear Loop', 'JM Layer', 'JM Replace', 'JM Delay', 'JM Start Stop', 'Tap + JM Rec', 'Bypass', 'Gain Bypass', 'FX 1 Bypass', 'FX 2 Bypass', 'Chorus Bypass', 'Delay Bypass', 'Reverb Bypass', 'EQ Bypass', 'Insert Bypass', 'Toggle A B', 'Toe Switch', 'None'].map((t, i) => [M.PROGRAMS + i, t]);
const names = { get: (k) => { const [b, i] = k.split(':').map(Number); return b ? PRESET_NAMES[i] : undefined; } };
const programPick = (o) => {
  const base = { object: 'program', values: range(0, M.PROGRAMS - 1), label: no, slot: at }, all = (from) => [...programList({ ...base, names: from }).options, ...FUNCTIONS];
  return { offset: o, size: 2, control: 'list', get: (d) => d[o] | (d[o + 1] << 8), set: (d, v) => { d[o] = v & 255; d[o + 1] = v >> 8; }, options: all(names), dynamic: (_d, ctx) => ({ options: all({ get: (k) => names.get(k) ?? ctx?.names?.program?.get?.(k) }) }) };
};
const mapParams = [
  ...range(0, MAPS - 1).flatMap((m) => range(0, 127).map((n) => ({ key: `m${m}_${n}`, label: `Program change ${n + 1}`, group: `${Math.floor(n / 16) * 16 + 1}-${Math.floor(n / 16) * 16 + 16}`, section: `map${m}`, ...programPick(MAP * m + 2 * n), help: `What program change ${n + 1} does while Sort Mode is MIDI Maps and map ${m + 1} is chosen: load a program or switch a function` }))),
  ...range(0, CHAINS - 1).flatMap((c) => [
    { key: `c${c}n`, label: 'Program change', group: `Chain ${c + 1}`, section: 'chains', offset: chainAt(c) + 2 * LINKS, options: range(0, 127).map((v) => [v, String(v + 1)]), control: 'list', help: `The program change that starts chain ${c + 1} while Sort Mode is Program Chains` },
    ...range(0, LINKS - 1).map((l) => ({ key: `c${c}_${l}`, label: `Link ${l + 1}`, group: `Chain ${c + 1}`, section: 'chains', ...programPick(chainAt(c) + 2 * l), help: `Step ${l + 1} of chain ${c + 1}` })),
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
const SYS_PARTS = [[[1, 9, 1], 0, 58], ...Object.values(sysBytes)];
async function readParts(api, parts, size) {
  const d = new Uint8Array(size);
  for (const [p, o, n] of parts) {
    const b = await api.request(M.askBytes(devOf(api.ctx), p), (r) => { const x = M.parse(r); return x?.kind === 'value' && same(x.path, p); }, (r) => M.parse(r).bytes);
    if (b.length < n) throw new Error('The MPX G2 answered with too little data.');
    d.set(b.subarray(0, n), o);
  }
  return d;
}
/** A value message put into an object made of such parts, else null. */
const takePart = (parts) => (raw, data) => { const x = M.parse(raw); if (x?.kind !== 'value') return null; const hit = parts.find(([p]) => same(p, x.path)); if (!hit || x.bytes.length < hit[2]) return null; const d = Uint8Array.from(data); d.set(x.bytes.subarray(0, hit[2]), hit[1]); return d; };
const joinParts = (parts, init) => (msgs) => { let d = init(), any = false; for (const raw of msgs) { const y = takePart(parts)(raw, d); if (y) { d = y; any = true; } } return any ? d : null; };
const state = { mapsRead: false };

function initSystem() {
  const d = new Uint8Array(SYS_SIZE); // as the unit starts fresh
  d.set([0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 9, 0, 1, 0, 0, 0, 0, 1, 0, 20, 20, 0, 255, 28, 1, 1, 1, 1, 0, 1, 1, 1, 0, 9, 0, 0, 0, 76, 66, 69, 73, 67, 68, 70, 71, 72]);
  d.set([...'Setup 1  '].map((c) => c.charCodeAt(0)), SYS.name);
  d.fill(19, SYS.global, SYS.global + 10); d.fill(26, SYS.send);
  return d;
}
const setupName = { get: (d) => M.text(d, SYS.name, SETUP_NAME).trimEnd(), set: (d, t) => { for (let i = 0; i < SETUP_NAME; i++) { const c = i < t.length ? t.charCodeAt(i) : 32; d[SYS.name + i] = c >= 32 && c <= 126 ? c : 32; } return d; }, send: (d, ctx) => M.setBytes(devOf(ctx), [1, 1, 12], [...d.subarray(SYS.name, SYS.name + SETUP_NAME)]) };
/** The setup's own bytes are written one setting at a time: the block that holds them holds the five stored setups too. */
const systemMessages = (d, ctx) => [...SYSTEM.map(([p, , o]) => [p, o, 1]), ...EXTRA.map(([, p, o, n]) => [p, o, n])].map(([p, o, n]) => M.setBytes(devOf(ctx), p, [...d.subarray(o, o + n)])).concat([setupName.send(d, ctx), ...['bypass', 'global', 'send'].map((k) => sysDump(k)(0, ctx, d))]);

// ------------------------------------------------------------------ translation
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const setting = (d, e, re) => { const a = M.algOf(d, e), x = M.algParams(e, a).find(([n]) => re.test(n)); return x ? { k: KINDS[x[1]], o: P.block * e + x[2] } : null; };
const valueOf = (d, x) => (x ? M.read(d, x.o, x.k) : NaN);
const num = (d, x) => (x && !M.onBeat(d, x.o, x.k) ? parseFloat(M.show(d, x.o, x.k, M.read(d, x.o, x.k))) : NaN);
const isOn = (d, e) => M.algOf(d, e) > 0 && !!M.isOn(d, e);
const mixOf = (d, e) => { const x = setting(d, e, /^Mix$/); return !x ? 1 : M.unitOf(d, x.o, x.k) ? 0.5 : clamp01(valueOf(d, x) / 100); };
const ms = (d, x) => (x && (d[x.o + 2] === 0 || d[x.o + 2] === 4) ? valueOf(d, x) : NaN);
function toCommon(d) {
  const effects = {};
  const type = (e) => M.algName(e, M.algOf(d, e));
  if (isOn(d, 4)) {
    const sec = num(d, setting(d, 4, /^(Decay|DTime|Time)$/)), pre = num(d, setting(d, 4, /^P Dly$/));
    effects.reverb = { type: type(4), level: mixOf(d, 4), ...(Number.isFinite(sec) && !/Gate/.test(type(4)) ? { seconds: sec, time: clamp01(sec / 20) } : {}), ...(Number.isFinite(pre) ? { preDelayMs: pre, preDelay: clamp01(pre / 250) } : {}) };
  }
  if (isOn(d, 3)) {
    const t = ms(d, setting(d, 3, /^Time1?$/)), fb = valueOf(d, setting(d, 3, /^Fbk( 1)?$/));
    effects.delay = { type: type(3), level: mixOf(d, 3), ...(Number.isFinite(t) ? { ms: t, time: clamp01(t / 2000) } : {}), ...(Number.isFinite(fb) ? { feedback: clamp01(Math.abs(fb) / 100) } : {}) };
  }
  const mod = [2, 0, 1].find((e) => isOn(d, e) && /Chorus|Detune|Flang|Rotary|Aerosol|Orbits|Centrifuge|Shift|Diatonic|Auto Pan|Tremolo|Vybe|Vibe|Phase|Ring/.test(type(e)));
  if (mod != null) {
    const hz = num(d, setting(d, mod, /^Rate1?$/)), dep = valueOf(d, setting(d, mod, /^(Depth|Dpth1)$/));
    effects.modulation = { type: type(mod), level: mixOf(d, mod), ...(Number.isFinite(hz) ? { hz, rate: clamp01(hz / 10) } : {}), ...(Number.isFinite(dep) ? { depth: clamp01(dep / 100) } : {}) };
    if (/^Chorus/.test(type(mod))) effects.chorus = { ...effects.modulation };
  }
  if (isOn(d, 5)) effects.eq = { type: type(5), level: mixOf(d, 5) };
  const drive = isOn(d, 6) ? 6 : [0, 1].find((e) => isOn(d, e) && /DigiDrive|OctaBuzz/.test(type(e)));
  if (drive != null) { const x = setting(d, drive, /^Drive$/), v = valueOf(d, x); effects.distortion = { type: type(drive), level: mixOf(d, drive), ...(Number.isFinite(v) ? { drive: clamp01(v / x.k.max) } : {}) }; }
  const comp = [0, 1].find((e) => isOn(d, e) && /Comp/.test(type(e)));
  if (comp != null) effects.compressor = { type: type(comp), level: mixOf(d, comp) };
  const data = M.fit(d);
  return { model: 1, kind: 'effect', name: M.programName(d).trim(), effects, extra: { family: FAMILY, model: 'MPX G2', algorithms: M.algsOf(d).map((a, e) => M.algName(e, a)), data: Array.from(data), match: hashBytes(data) } };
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
  if (on('delay') && place1('delay', 3, pick(d, 3, fx.delay.type, 2))) {
    const t = fx.delay.ms ?? (Number.isFinite(fx.delay.time) ? fx.delay.time * 2000 : NaN);
    if (Number.isFinite(t) && set(3, /^Time1?$/, (y) => { d[y.o + 2] = 0; return t; })) r.approximated.push('Delay time');
    if (Number.isFinite(fx.delay.feedback) && set(3, /^Fbk( 1)?$/, () => clamp01(fx.delay.feedback) * 100)) r.approximated.push('Delay feedback');
  }
  const mk = on('modulation') ? 'modulation' : on('chorus') ? 'chorus' : null;
  if (mk) {
    const t = String(fx[mk].type ?? '').toLowerCase(), e = /pitch|shift|octav|harmon|trem|pan|phas|vibe|vybe|ring/.test(t) ? 0 : 2;
    if (place1(mk, e, pick(d, e, t, 1))) {
      const hz = fx[mk].hz ?? (Number.isFinite(fx[mk].rate) ? fx[mk].rate * 10 : NaN);
      if (Number.isFinite(hz) && set(e, /^Rate1?$/, () => hz * 100)) r.approximated.push('Modulation rate');
      if (Number.isFinite(fx[mk].depth) && set(e, /^(Depth|Dpth1)$/, () => clamp01(fx[mk].depth) * 100)) r.approximated.push('Modulation depth');
    }
  }
  if (on('distortion') && place1('distortion', 6, pick(d, 6, fx.distortion.type, 4)) && Number.isFinite(fx.distortion.drive) && set(6, /^Drive$/, (y) => clamp01(fx.distortion.drive) * y.k.max)) r.approximated.push('Drive');
  if (on('compressor')) { const e = M.algOf(d, 0) ? 1 : 0; place1('compressor', e, BLOCKS[e].findIndex((A, a) => /Red Comp/.test(A[0]) && M.fitsWith(d, e, a))); }
  if (!used.length) r.dropped.push('No reverb, delay or modulation in the source: the program is empty');
  for (const k of Object.keys(fx)) if (!used.includes(k) && !(k === 'chorus' && mk === 'modulation') && !r.dropped.some((t) => t.includes(k))) r.dropped.push(`Effect ${k}`);
  return { data: M.fit(d), report: tidyReport(r) };
}

// ------------------------------------------------------------------ demo mode: the unit as its OS acts
/** A made-up program for preset n: its real name, effects and values of our own. */
function demoProgram(n) {
  const d = M.emptyProgram(PRESET_NAMES[n] ?? `User ${n + 1}`);
  [4, 3, 6, 2, 0, 5, 1].slice(0, 2 + (n % 5)).forEach((e, i) => { const a = 1 + ((n * 7 + i * 5) % (BLOCKS[e].length - 1)); if (M.fitsWith(d, e, a) && !/Test|Click/.test(BLOCKS[e][a][0])) { M.loadAlgorithm(d, e, a); if (KINDS[BLOCKS[e][a][1][0][1]].u === 'mix') d[P.block * e] = 30 + ((n * 13 + i * 17) % 60); } });
  const list = M.targets(d, false).filter((t) => t.e < COUNT && t.p > 1).slice(0, M.SOFT);
  list.forEach((t, i) => { d[P.soft + 2 * i] = t.e; d[P.soft + 2 * i + 1] = t.p; });
  if (n % 3 === 0 && list[0] && !list[0].k.np) { d[M.patchAt(0)] = 27; M.setPatchTarget(d, 0, list[0].e, list[0].p); }
  return M.fit(d);
}
export function simulate(o = {}) {
  const st = { dev: o.dev ?? 0, system: initSystem(), maps: initMaps(), user: range(0, 49).map((i) => (i < 6 ? demoProgram(M.PRESETS + i) : null)), setups: null, current: demoProgram(0), n: 0, bank: 0 };
  st.setups = range(0, 4).map((i) => { const s = st.system.slice(0, 58); s[SYS.name + 6] = 49 + i; return s; });
  const get = (n) => (n === M.CURRENT ? st.current : n < M.PRESETS ? demoProgram(n) : st.user[n - M.PRESETS] ?? st.current);
  const empty = (n) => n >= M.PRESETS && n < M.PROGRAMS && !st.user[n - M.PRESETS];
  /** The bytes behind a path: [array, offset, count], or null. */
  const locate = (p) => {
    const part = [...SYS_PARTS.slice(1).map((x) => [...x, st.system]), ...MAP_PARTS.map((x) => [...x, st.maps])].find(([q]) => same(q, p));
    if (part) return [part[3], part[1], part[2]];
    if (p[0] === 1) {
      const s = SYSTEM.find(([q]) => same(q, p)), x = EXTRA.find(([, q]) => same(q, p));
      return s ? [st.system, s[2], 1] : x ? [st.system, x[2], x[3]] : same(p, [1, 1, 12]) ? [st.system, SYS.name, SETUP_NAME] : same(p, [1, 9, 2]) ? [st.current, P.patch, 60] : same(p, [1, 9, 3]) ? [st.current, P.soft, 20] : p[1] === 13 && st.setups[p[2]] ? [st.setups[p[2]], 0, 58] : null;
    }
    if (p[0] !== 0) return null;
    if (p.length === 4 && p[1] < COUNT) { const x = p[2] === M.algOf(st.current, p[1]) && M.algParams(p[1], p[2])[p[3]]; return x ? [st.current, P.block * p[1] + x[2], M.bytesOf(KINDS[x[1]])] : null; }
    if (p.length === 2 && p[1] < COUNT) return [st.current, P.alg + p[1], 1];
    if (p.length === 3 && p[1] === 17 && p[2] === 0) return [st.current, P.flags, 3];
    if (p.length === 3 && p[1] === 17 && p[2] === 2) return [Uint8Array.from(M.w16(st.n)), 0, 2];
    if (p.length === 3 && p[1] === 17 && p[2] === 5) return [st.current, P.name, M.NAME];
    const x = p.length === 3 && CONTROLS.find(([e]) => e === p[1])?.[2].find((y) => y[3] === p[2]);
    return x ? [st.current, x[2], M.bytesOf(KINDS[x[1]])] : null;
  };
  /** The kind behind a path of the current program, to take a change of its units as the unit does. */
  const kindAt = (p) => { const x = p.length === 4 && p[1] < COUNT ? M.algParams(p[1], p[2])[p[3]] : p.length === 3 ? CONTROLS.find(([e]) => e === p[1])?.[2].find((y) => y[3] === p[2]) : null; return x ? KINDS[x[1]] : null; };
  return {
    state: st,
    handle(b) {
      if (b[0] < 0xf0) {
        const c = st.system[0];
        if (c === 16 || (c < 16 && (b[0] & 15) !== c)) return [];
        if ((b[0] & 0xf0) === 0xb0 && b[1] === 32) st.bank = b[2];
        if ((b[0] & 0xf0) === 0xc0 && b[1] < 100 && st.system[15]) { const n = st.bank * 100 + b[1]; if (n < M.PROGRAMS && !empty(n)) { st.current = Uint8Array.from(get(n)); st.n = n; } }
        return [];
      }
      if (b[1] === 0x7e) return b[3] === 6 && b[4] === 1 && (b[2] === 0x7f || b[2] === st.dev) ? [[0xf0, 0x7e, 0, 6, 2, 6, 0, 0, 15, 0, 1, 0x0a, 0, 0, 0xf7]] : [];
      const x = M.parse(b);
      if (!x || (x.dev !== 0x7f && x.dev !== st.dev)) return [];
      const dev = st.dev;
      if (x.kind === 'program') {
        const keep = M.fit(x.data);
        if (x.n === M.CURRENT) st.current = keep; else if (x.n >= M.PRESETS && x.n < M.PROGRAMS && !st.system[17]) st.user[x.n - M.PRESETS] = keep;
        return [];
      }
      if (x.kind === 'value') {
        const p = x.path;
        if (p.length === 2 && p[0] === 0 && p[1] < COUNT) { const e = p[1], a = x.bytes[0]; if (BLOCKS[e][a] && (!a || M.fitsWith(st.current, e, a))) M.loadAlgorithm(st.current, e, a); return []; }
        if (p[0] === 0 && p[1] === 24 && p[2] < 8) { if (x.bytes[0]) st.current[P.on] &= ~(1 << p[2]); else st.current[P.on] |= 1 << p[2]; return []; }
        if (same(p, [1, 1, 14]) || same(p, [1, 1, 15])) { const s = st.setups[x.bytes[0]]; if (s) { if (p[2] === 14) st.system.set(s, 0); else s.set(st.system.subarray(0, 58)); } return []; }
        if (same(p, [1, 9, 1]) && x.bytes.length === 348) { st.system.set(x.bytes.subarray(0, 58), 0); st.setups.forEach((s, i) => s.set(x.bytes.subarray(58 * (i + 1), 58 * (i + 2)))); return []; }
        const l = locate(p), k = p[0] === 0 ? kindAt(p) : null;
        if (!l || l[2] !== x.bytes.length) return [];
        if (k?.u === 'mix') { const v = x.bytes[0]; if (v > 100) M.setUnit(st.current, l[1], k, v === 101 ? 0 : 1); else st.current[l[1]] = v; return []; }
        if (k && M.hasUnits(k)) M.setUnit(st.current, l[1], k, x.bytes[2]);
        l[0].set(x.bytes, l[1]);
        if (l[0] === st.current && l[1] === P.knob) M.settle(st.current);
        return [];
      }
      if (x.kind !== 'request') return [];
      const n = x.args[0] | (x.args[1] << 8);
      if (x.want === 0x1a && n < M.PROGRAMS) { const name = [...(empty(n) ? 'available' : M.programName(get(n))).padEnd(M.NAME)].map((c) => c.charCodeAt(0)); return [M.signedMessage(dev, 0x1a, [...M.w16(n), ...name, ...(empty(n) ? [NONE, 0, 0, 0, 0, 0, 0] : M.algsOf(get(n)))])]; }
      if (x.want !== 1) return [];
      const p = range(0, n - 1).map((i) => x.args[2 + 2 * i] | (x.args[3 + 2 * i] << 8));
      if (p[0] === 1 && p[1] === 10 && p.length === 4) { const m = p[2] * 100 + p[3], d = m === 300 ? st.current : m < 300 ? get(m) : null; return d ? [M.sentBytes(dev, p, [...d])] : []; }
      if (same(p, [1, 9, 1])) return [M.sentBytes(dev, p, [st.system.subarray(0, 58), ...st.setups].flatMap((s) => [...s]))];
      const l = locate(p);
      return l ? [M.sentBytes(dev, p, [...l[0].subarray(l[1], l[1] + l[2])])] : [];
    },
  };
}

// ------------------------------------------------------------------ pacing, monitor, files
/** The pause after a message (def.gapAfter). The receive buffer holds 2 KB and parameter messages may follow each other; a stored program
 *  is taken within 60 ms. A current one loads for 1.6 s, and the unit can lose what comes meanwhile; a new effect loads for up to 1.3 s. */
export function gapAfter(bytes) {
  if ((bytes[0] & 0xf0) === 0xc0) return 2000; // the program loads
  if ((bytes[0] & 0xf0) === 0xb0 && bytes[1] === 32) return 1500; // a program change within 1.1 s after the bank is lost
  const x = M.parse(bytes), wire = bytes.length * 0.32;
  if (x?.kind === 'program') return wire + (x.n === M.CURRENT ? 1700 : 120);
  if (x?.kind === 'value' && x.path.length === 2 && x.path[0] === 0 && x.path[1] < COUNT) return wire + 1300; // an effect fades out and loads
  return x ? wire + (bytes.length > 300 ? 60 : 5) : 0;
}
const BLOCK_NAMES = { '1.9.1': 'setups', '1.9.2': 'patches', '1.9.3': 'Soft Row', '1.9.4': 'controllers sent', '1.9.5': 'bypass controllers', '1.9.6': 'global patches', '1.1.12': 'setup name', '1.1.13': 'Sort Mode', '1.1.14': 'load a setup', '1.1.15': 'save a setup', '1.2.9': 'Speed', '0.17.0': 'database marks', '0.17.2': 'program number', '0.17.5': 'program name' };
const pathName = (p) => {
  const block = BLOCK_NAMES[p.join('.')];
  if (block) return block;
  if (p[0] === 0 && p[1] < COUNT) { const a = p[2], x = M.algParams(p[1], a)[p[3]]; return p.length === 2 ? `${FX[p[1]]} effect` : x ? `${FX[p[1]]}, ${BLOCKS[p[1]][a][0]}, ${x[0]}` : null; }
  if (p[0] === 0 && p[1] === 24) return `${FX[p[2]] ?? 'Insert'} bypass`;
  if (p[0] === 0) { const c = CONTROLS.find(([e]) => e === p[1]), x = c?.[2].find((y) => y[3] === p[2]); return x ? `${c[1]}, ${x[0]}` : null; }
  return SYSTEM.find(([q]) => same(q, p))?.[1] ?? (p[1] === 11 ? `MIDI map ${p[2] + 1}` : p[1] === 12 ? `program chain ${p[2] + 1}` : p[1] === 13 ? `setup ${p[2] + 1}` : p[1] === 10 ? which(p[2] === 2 && p[3] === 100 ? M.CURRENT : p[2] * 100 + p[3]) : null);
};
const which = (n) => (n === M.CURRENT ? 'current program' : `program ${no(n)}`);
function describe(raw) {
  const x = M.parse(raw);
  if (!x) return null;
  switch (x.kind) {
    case 'program': return `MPX G2 ${which(x.n)}: ${M.programName(x.data).trim()}`;
    case 'info': return `MPX G2 name of ${which(x.n)}: ${x.empty ? 'empty' : x.name}`;
    case 'value': return `MPX G2 ${pathName(x.path) ?? `value ${x.path.join('.')}`}`;
    case 'request': return `MPX G2 request ${x.want === 1 ? pathName(range(0, (x.args[0] ?? 0) - 1).map((i) => x.args[2 + 2 * i] | (x.args[3 + 2 * i] << 8))) ?? 'value' : x.want === 0x1a ? `name of ${which(x.args[0] | (x.args[1] << 8))}` : `class ${x.want}`}`;
    case 'text': return `MPX G2 display: ${x.text.trim()}`;
    default: return `MPX G2 message, class ${x.cls}`;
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
const nameSend = (d, ctx) => M.setBytes(devOf(ctx), [0, 17, 5], [...d.subarray(P.name, P.name + M.NAME)]);
const NAME_CHARS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
const askSetup = async (api, title) => { const r = await api.form(title, [{ key: 'n', label: 'Setup', value: 0, type: 'select', options: range(0, 4).map((i) => [i, `Setup ${i + 1}`]) }]); return r ? Number(r.n) : null; };
const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, cols: 5,
  init: () => M.fit(M.emptyProgram()),
  request: (ctx) => M.askProgram(devOf(ctx), M.CURRENT),
  match: isProgram(M.CURRENT),
  decode: (raw) => M.parse(raw).data,
  receive: (raw) => { const x = M.parse(raw); return x?.kind === 'program' && x.n === M.CURRENT ? x.data : null; },
  params,
  sections: [...FX.map((t, e) => ({ key: section(e), label: t })), { key: 'routing', label: 'Routing' }, { key: 'control', label: 'Controllers' }, { key: 'patches', label: 'Patches' }, { key: 'gate', label: 'Gate and speaker' }, { key: 'program', label: 'Program' }],
  groupInfo: {
    Input: { draw: drawRouting, note: 'The path the signal takes, as on the unit\'s Routing Map; it can split once. L>LR: the left side goes to both.' },
    Effect: { note: (d) => `DSP memory: ${M.dspOf(M.algsOf(d))} of ${M.DSP} places. Settings: ${M.bytesUsed(M.algsOf(d))} of ${M.BYTES} bytes.` },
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
    label: 'Programs', banks: [[0, 'User programs 251-300'], [1, 'Presets 1-250']],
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
    stored: (api, bank, i, d) => holds(api, ofBank(bank, i), d),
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
  nameField: { length: SETUP_NAME, get: setupName.get, set: setupName.set, chars: NAME_CHARS, label: 'Setup name', help: '9 characters', send: setupName.send },
  sections: [{ key: 'main', label: 'Settings' }, { key: 'global', label: 'Global patches' }, { key: 'send', label: 'Controllers sent' }],
  note: 'Each change goes to the unit at once and is kept there.',
  fetch: (api) => readParts(api, SYS_PARTS, SYS_SIZE),
  receive: takePart(SYS_PARTS),
  actions: [
    { label: 'Load setup', title: 'Load one of the unit\'s five setups: all settings above change', run: async (api) => { const n = await askSetup(api, 'Load setup'); if (n !== null) api.send([M.setBytes(devOf(api.ctx), [1, 1, 14], [n])]); } },
    { label: 'Save setup', title: 'Keep the unit\'s settings as one of its five setups', run: async (api) => { const n = await askSetup(api, 'Save setup'); if (n !== null && await api.confirm(`Replace Setup ${n + 1} in the MPX G2 by its present settings?`)) api.send([M.setBytes(devOf(api.ctx), [1, 1, 15], [n])]); } },
  ],
  toSyx: (d, ctx) => systemMessages(d, ctx).flat(),
  fromSyx: joinParts(SYS_PARTS, initSystem),
};
const maps = {
  key: 'maps', mainlib: false, page: 'Maps and chains', icon: '▤', label: 'Program maps and chains', size: MAPS_SIZE, cols: 4, notLive: true, namesFrom: ['program'],
  init: initMaps,
  params: mapParams,
  sections: [...range(0, MAPS - 1).map((m) => ({ key: `map${m}`, label: `MIDI Map ${m + 1}` })), { key: 'chains', label: 'Program chains' }],
  note: 'Get reads them, Send writes all three maps and ten chains. The unit uses a map or the chains while Sort Mode (System page) is MIDI Maps or Program Chains.',
  fetch: async (api) => { const d = await readParts(api, MAP_PARTS, MAPS_SIZE); state.mapsRead = true; return d; },
  receive: takePart(MAP_PARTS),
  sendAll: {
    label: 'Send', title: 'Write the three maps and ten chains',
    question: () => (state.mapsRead ? 'Replace the three program maps and ten program chains of the MPX G2?' : 'The unit\'s maps have not been read. Replace its three program maps and ten program chains by the ones shown here? Cancel, then Get, to start from its own.'),
    build: mapDumps,
  },
  toSyx: (d, ctx) => mapDumps(d, ctx).flat(),
  fromSyx: joinParts(MAP_PARTS, initMaps),
};

/** Empty user programs, as their names came during a dump: such a program reads as whatever the unit read before, so it is left out. */
const free = new Set();
/** The name of a stored program, then the program; an empty one ends with its name. */
const programStep = (n) => ({
  label: `Program ${no(n)}`, group: n < M.PRESETS ? 'the presets' : 'the user programs', ...(n < M.PRESETS ? { optional: true } : {}), entry: n < M.PRESETS ? 'Presets 1-250' : 'User programs 251-300',
  bytes: (ctx) => [M.request(devOf(ctx), 0x1a, M.w16(n)), M.askProgram(devOf(ctx), n)], timeout: 4000, seconds: 0.6, silentOk: true, expect: 1,
  accept: (raw) => isProgram(n)(raw) && !free.has(n), end: (raw) => { const x = M.parse(raw); if (x?.kind !== 'info' || x.n !== n) return false; if (x.empty) free.add(n); else free.delete(n); return x.empty; },
});
const partStep = (entry, seconds) => ([p, , n], i) => ({ label: `${entry}: ${pathName(p) ?? i + 1}`, group: entry.toLowerCase(), entry, bytes: (ctx) => M.askBytes(devOf(ctx), p), expect: 1, timeout: 4000, seconds: seconds + n / 1500, accept: valueAt(p) });

export default {
  coverage: 'Edits the current program live (all 123 effects of the seven blocks with every setting and value text the unit shows, the audio path, controllers, tempo, 5 patches, noise gate, speaker simulator, toe switch, Soft Row, database marks, names), reads its 250 presets, reads and writes the 50 user programs, the system settings and setups, global and bypass patches, controllers sent, 3 program maps and 10 chains. Made for OS 1.10.',
  sysex: { manufacturer: [0x06], model: 0x0f, deviceIdDefault: 0 },
  keyboard: false,
  unitSetup: [
    { name: 'Sysex', value: 'On', where: 'System button, MIDI, the page "Sysex"', need: 'everything this editor reads and sends.', required: true, more: 'It is On, and the Device ID 0, on a unit started fresh. Device ID 127 on this page reaches an MPX G2 with any ID.' },
    { name: 'Pgm Change', value: 'On, and Receive on any channel', where: 'System button, MIDI', need: 'the unit showing the program you Edit here.', more: 'It can also be set from the System page here.' },
    { name: 'MemProtect', value: 'Off', where: 'System button, Modes', need: 'storing user programs.', more: 'It can also be set from the System page here.' },
  ],
  minGap: 10,
  gapAfter,
  requests: [
    { label: 'Current program', bytes: (ctx) => M.askProgram(devOf(ctx), M.CURRENT), timeout: 4000 },
    ...MAP_PARTS.map(partStep('Program maps and chains', 0.1)), ...SYS_PARTS.map(partStep('System settings', 0.1)),
  ],
  fullDump: [
    ...range(M.PRESETS, M.PROGRAMS - 1).map(programStep), ...range(0, M.PRESETS - 1).map(programStep),
    ...SYS_PARTS.map(partStep('System settings', 0.1)), ...MAP_PARTS.map(partStep('Program maps and chains', 0.1)),
  ],
  identity: (raw) => raw?.[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 6 && raw[6] === 0 && raw[7] === 0 && raw[8] === 15,
  isOwn: M.isMpxG2,
  isRequest: (raw) => M.parse(raw)?.kind === 'request',
  recognise: (raw) => { const x = M.parse(raw); return x?.kind === 'program' || (x?.kind === 'value' && [...SYS_PARTS, ...MAP_PARTS].some(([p]) => same(p, x.path))); },
  describe,
  libraryItems,
  afterSend,
  simulate,
  objects: [program, system, maps],
  midiNotes: [
    'SysEx F0 06 0F <device> <class> ... F7, each data byte as two nibbles, the low one first. The unit adds a checksum to what it sends and needs none. It answers its own Device ID and 127.',
    'Class 06 asks for a class: 01 path (a value), 1A n (name and effects). Ask only for 00-05, 18, 19 and 1A: after a request for another class OS 1.10 answers nothing more until it is switched off.',
    'Class 01 sets the bytes at a path of the unit\'s parameter tree. Programs are values too: path 1, 10, hundreds, rest; 1, 10, 2, 100 is the current program (454 bytes). An empty user program ("available" in class 1A) reads as the program the unit read before.',
    'Writing an effect\'s number to its block loads that effect; the unit refuses silently when it does not run beside the others.',
    'Never send class 10 or 17 (they reach the memory and hardware) or values at the paths 0,17,3 (clears a program), 1,1,16 (initialize), 1,2,12 (renumbers the programs) and 1,16 to 1,18 (hardware and tests).',
    'Controller 32 picks the bank (0: programs 1-100, 1: 101-200, 2: 201-300), then a program change 1-100. Sorted by MIDI Maps or Program Chains, program changes in bank 0 go through the map or start a chain.',
    'A program dump to a preset number is ignored.',
  ],
};
export const _test = { params, system, maps, program, toCommon, fromCommon, describe, libraryItems, simulate, demoProgram, MAP_PARTS, SYS_PARTS, initSystem, initMaps, systemMessages, mapDumps };
