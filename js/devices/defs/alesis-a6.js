// Alesis Andromeda A6 (2000, 16-voice analog synthesizer, OS 1.40.12). alesis-a6-params.js holds every parameter's place,
// texts and edit message, alesis-a6-data.js the digital effects and factory names, alesis-a6-translate.js the Head Library
// translators. Everything is taken from the unit's OS and the maker's SysEx document and checked by running the OS
// (tools/alesis/emu/check_a6.mjs, docs/devices/alesis-andromeda-a6.md).
//
// SysEx F0 00 00 0E 1D <op> ... F7, no device ID, no checksum, data packed 7 bytes into 8 as on the QS line:
//   01 b n / 00 b n  program n of bank b (2048 bytes): 0 User, 1-2 Preset 1-2, 3-15 a card's
//   03 e / 02 e      program edit buffer: 0-15 a mix channel's, 16 the one of program mode
//   05 b n / 04 b n  mix n of bank b (1024 bytes): 0 User, 1 Preset, 2-15 a card's     07 00 / 06 00  mix edit buffer
//   09 00 / 08       global settings with the tuning of the 16 voices (15904 bytes)     0C 00  request of everything
//   0D m             program (0) or mix (1) mode
//   0E page knob v v v   one parameter: mix channel << 3 | bits 14-16, bits 7-13, bits 0-6
//   30               an OS update: never sent by the editor
// A knob turned on the panel comes as NRPN (alesis-a6-panel.js): follow below puts it in the open program or mix.
// The OS takes the dumps 02 and 06 but never uses them: the editor changes the edit buffers with 0E only.
import { charRange } from '../generic/namefield.js';
import { demoSounds } from './demo-sounds.js';
import { pack, unpack } from './alesis-qs-common.js';
import * as P from './alesis-a6-params.js';
import * as DATA from './alesis-a6-data.js';
import { a6Translator } from './alesis-a6-translate.js';
import { knobValue, sameKnob, panelReader } from './alesis-a6-panel.js';

const { PROGRAM_SIZE, MIX_SIZE, GLOBAL_SIZE, NAME_AT, NAME_LENGTH, CHANNELS, STEPS, DFX } = P;
const HDR = [0xf0, 0x00, 0x00, 0x0e, 0x1d];
const PROGRAM = 16; // the edit buffer of program mode; 0-15 are the mix channels'
const COUNT = 128, USER = 0;
const pp3 = (v) => String(v).padStart(3, '0');
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

// ---------------------------------------------------------------- messages
const isUnit = (raw) => raw?.[0] === 0xf0 && HDR.every((v, i) => raw[i] === v) && raw.length >= 7 && raw[raw.length - 1] === 0xf7;
const LENGTH = { 0x00: 2350, 0x02: 2349, 0x04: 1180, 0x06: 1179, 0x08: 18183 };
const HEAD_OF = { 0x00: 8, 0x02: 7, 0x04: 8, 0x06: 7, 0x08: 6 }; // where a dump's data begin
const SIZE_OF = { 0x00: PROGRAM_SIZE, 0x02: PROGRAM_SIZE, 0x04: MIX_SIZE, 0x06: MIX_SIZE, 0x08: GLOBAL_SIZE };
const body = (raw) => unpack(raw.slice(HEAD_OF[raw[5]], -1)).slice(0, SIZE_OF[raw[5]]);
export const msg = {
  request: (op, ...n) => [...HDR, op, ...n, 0xf7],
  dump: (op, n, d) => [...HDR, op, ...n, ...pack(d), 0xf7],
  mode: (m) => [...HDR, 0x0d, m, 0xf7],
  edit: (page, knob, value, channel = 0) => { const v = value & 0x1ffff; return [...HDR, 0x0e, page, knob, (channel << 3) | (v >> 14), (v >> 7) & 0x7f, v & 0x7f, 0xf7]; },
};
const isDump = (raw, op, ...n) => isUnit(raw) && raw[5] === op && raw.length === LENGTH[op] && n.every((x, i) => raw[6 + i] === x);
const isAnyDump = (raw) => isUnit(raw) && LENGTH[raw[5]] === raw.length;

// ---------------------------------------------------------------- names
const NAME_CHARS = charRange(32, 122); // what the unit's NAME page offers
const NAME_HELP = '16 characters: letters, digits, spaces and signs';
export const getName = (d) => String.fromCharCode(...d.subarray(NAME_AT, NAME_AT + NAME_LENGTH)).replace(/[^ -~]/g, ' ').trimEnd();
export const setName = (d, text) => { const t = String(text).padEnd(NAME_LENGTH); for (let i = 0; i < NAME_LENGTH; i++) { const c = t.charCodeAt(i); d[NAME_AT + i] = c >= 32 && c < 127 ? c : 32; } return d; };
const namesOf = (lines) => { const t = lines.join(''); return Array.from({ length: t.length / 16 }, (_, i) => t.slice(16 * i, 16 * i + 16).trimEnd()); };
const PRESETS = [null, namesOf(DATA.PRESET1_NAMES), namesOf(DATA.PRESET2_NAMES)], MIXES = [null, namesOf(DATA.MIX_NAMES)];
// A memory card holds up to 8 banks of programs and 16 of mixes, of which SysEx reaches 14. They are read only when asked for.
const CARD_PROGRAMS = 3, CARD_MIXES = 2, cardBanks = (n, first) => Array.from({ length: n }, (_, i) => [first + i, `Card ${i + 1} (needs the card)`]);
const PROGRAM_BANKS = [[0, 'User'], [1, 'Preset 1'], [2, 'Preset 2'], ...cardBanks(8, CARD_PROGRAMS)], MIX_BANKS = [[0, 'User'], [1, 'Preset 1'], ...cardBanks(14, CARD_MIXES)];
const bankText = (b) => (b < CARD_PROGRAMS ? PROGRAM_BANKS[b][1] : `Card ${b - CARD_PROGRAMS + 1}`);
const numbers = Array.from({ length: COUNT }, (_, n) => [n, pp3(n)]);
const presetLists = PRESETS.map((l) => l && l.map((t, n) => [n, `${pp3(n)} ${t}`]));
const programName = (ctx, b, n) => PRESETS[b]?.[n] ?? ctx?.names?.program?.get?.(`${b}:${n}`) ?? '';
const programChoice = (b, ctx) => presetLists[b] ?? numbers.map(([n, t]) => [n, `${t} ${programName(ctx, b, n)}`.trimEnd()]);

// ---------------------------------------------------------------- what an edit is for
// An edit changes the program of program mode, or in mix mode that of a channel: the unit has to be in the right mode, and
// some knobs work for the channel chosen on the unit only. So the mode (and the channel) goes first when it is not known to
// be right: after five seconds without an edit it may have been changed on the panel; and for a short while more, as a queued
// edit may be replaced by a newer one.
const unit = { target: PROGRAM };
const panel = { target: null, at: -Infinity, since: -Infinity, half: 0 };
const TARGET_MIX = 'mix';
const edits = (list, channel = 0) => list.map(([p, k, v]) => msg.edit(p, k, v, channel));
function inPlace(target, messages) {
  if (!messages.length) return messages;
  const now = Date.now(), mix = target !== PROGRAM;
  if (panel.target !== target || now - panel.at > 5000) panel.since = now;
  panel.target = target; panel.at = now;
  if (now - panel.since >= 400) return messages.length === 1 ? messages[0] : messages;
  return [msg.mode(mix ? 1 : 0), ...(mix && target !== TARGET_MIX ? [msg.edit(40, 26, 0x400 | target)] : []), ...messages];
}
const programEdits = (list) => inPlace(unit.target, edits(list, unit.target === PROGRAM ? 0 : unit.target));

// The eight knobs of a sequencer row are for steps 1-8 or 9-16, whichever half the unit is on. Only "next step" (6,15) goes
// from one half to the other, and nothing tells which one it is: findHalf below asks the unit by a value.
const stepEdits = (first, i, v, d) => {
  const half = i >> 3, turn = [];
  if (panel.half !== half) turn.push([6, 23, noteWire(d, panel.half * 8 + 7)], [6, 15, 0]);
  panel.half = half;
  return [...turn, [6, first + (i & 7), v]];
};
const noteWire = (d, i) => P.s16(d, 1598 + 2 * i) * 2;

// ---------------------------------------------------------------- parameters from rows
const LIST = (r, d) => { const v = r.get(d); return r.options.some(([x]) => x === v) ? r.options : [...r.options, [v, v === 0 ? '--------' : (r.options === P.PROGRAM_SOURCES && P.SOURCES.find(([x]) => x === v)?.[1]) || `${v}`]]; };
const SECTIONS = [['osc1', 'Osc 1'], ['osc2', 'Osc 2'], ['mixer', 'Mixer'], ['filt1', 'Filter 1'], ['filt2', 'Filter 2'], ['post', 'Output'], ['env1', 'Env 1 (pitch)'], ['env2', 'Env 2 (filter)'], ['env3', 'Env 3 (amp)'], ['lfo1', 'LFO 1'], ['lfo2', 'LFO 2'], ['lfo3', 'LFO 3'], ['shtrack', 'S&H, tracking'], ['keys', 'Keyboard'], ['seq', 'Sequencer'], ['arp', 'Arpeggiator'], ['fx', 'Effects']];
const SHORT = Object.fromEntries(SECTIONS.map(([k, t]) => [k, t.replace(/ \(.*/, '')]));
// in a mix these belong to the mix or its channel (Mix page): the unit takes no edit of them for the channel's program
const MIX_OWN = new Set(['p.level', 'p.pan', 'p.out', 'q.ticks', 'c.tempo', 'c.start', 'c.vox', 'k.assign', 'x1.send', 'x1.dist', 'x1.dtype', 'x1.main', 'x1.dfx1', 'x1.dfx2', 'x2.on', 'x2.send', 'x2.pan']);
const ofMix = () => unit.target !== PROGRAM;
const LANE = { note: 'Note', vel: 'Velocity', gate: 'Gate', type: 'Type' };
const inTable = (r) => !!(r.route || r.step);
/** Cards that are tables of rows have names of their own in every section. */
const groupOf = (r) => (r.group === 'Tracking points' ? r.group : inTable(r) || r.group === 'Modulation' ? `${SHORT[r.section]} ${r.group.toLowerCase()}` : r.group);
const spec = (r) => ({ ...(r.options ? { options: r.options } : { min: r.min, max: r.max }), ...Object.fromEntries(['format', 'parse', 'help', 'step', 'relayout', 'readOnly'].filter((k) => r[k] !== undefined).map((k) => [k, r[k]])) });
function rowParam(r, send, channel = null) {
  return { key: r.key, label: r.label, group: r.group, section: r.section, offset: r.at, ...spec(r), get: r.get, set: (d, v) => { P.setRow(d, r, v, channel); }, send };
}
const programParam = (r) => {
  const lane = r.step ? /\.(\w+)$/.exec(r.key)[1] : null, point = /^t\.([xy])(\d+)$/.exec(r.key);
  const p = rowParam(r, (v, _c, d) => programEdits(r.step ? stepEdits(r.step[0], r.step[1], r.wire(v), d) : P.editsOf(r, v, d)));
  if (lane) p.label = `${LANE[lane]} ${r.step[1] + 1}`;
  if (point) p.label = `${r.label} ${point[2]}`;
  p.group = groupOf(r);
  const own = MIX_OWN.has(r.key);
  if (own || r.hiddenBy || r.view || r.options) p.dynamic = (d) => ({ hidden: (own && ofMix()) || !!r.hiddenBy?.(d), ...(r.options ? { options: LIST(r, d) } : {}), ...(r.view?.(d) ?? {}) });
  return p;
};
const TAP = (page) => (page.startsWith('L-') ? 'Left' : page.startsWith('R-') ? 'Right' : '');
/** An effect parameter's name: the unit's, with the tap or side where the unit shows it only by its page. */
function fxLabel(type, k) {
  const e = P.effectOf(type), [name, , , page] = e[2][k], side = TAP(page), same = e[2].filter(([t]) => t === name).length > 1;
  if (/for this Tap$/.test(name)) return `Tap ${page}: ${name.replace(/ for this Tap$/, '')}`;
  if (side && !/^(Left|Right)/.test(name)) return `${side} ${name}`;
  if (/^Effects Output/.test(name) && same) return name.replace(/^Effects Output/, k < e[2].length - 1 ? 'Left Output' : 'Right Output');
  return same && page ? `${page}: ${name}` : name; // one of several alike, by its page
}
/** The digital effect of a program or a mix: its type and the parameters of the chosen one. */
const fxParams = (at, section, send, hidden = () => false) => [
  { key: 'fx.type', label: 'Type', group: 'Digital effect', section, offset: at, options: P.FX_TYPES, get: (d) => d[at], set: (d, v) => { P.setFxType(d, at, v); }, relayout: true, help: 'Another type starts with its own values', send: (v) => send([[28, 19, v]]), dynamic: (d) => ({ hidden: hidden(), options: LIST({ options: P.FX_TYPES, get: () => d[at] }, d) }) },
  ...Array.from({ length: DFX.slots }, (_, k) => ({
    key: `fx.${k + 1}`, label: `Parameter ${k + 1}`, group: 'Digital effect parameters', section, offset: at + 1 + k, min: 0, max: 255,
    get: (d) => d[at + 1 + k], set: (d, v) => { d[at + 1 + k] = v; },
    send: (v, _c, d) => send(P.fxEdit(d[at], k, v)),
    dynamic: (d) => { const e = P.effectOf(d[at])[2][k]; return !e || hidden() ? { hidden: true } : { label: fxLabel(d[at], k), ...P.fxSpec(e[1], e[0]), ...(e[2] < 0 ? { readOnly: true, help: 'The unit has no knob for it: it only comes with a stored program' } : {}) }; },
  })),
];
/** The unit's nine curves for the points between the first and the last: found from the points, as nothing else is stored. */
const withCurve = (d, c) => { const x = Uint8Array.from(d); P.applyCurve(x, P.curveTable(c)); return x; };
const near = (a, b, at) => Math.abs(P.s16(a, at) - P.s16(b, at)) < 3; // the unit's own start values round another way
const curveOf = (d) => { for (let c = 0; c < P.CURVES.length; c++) { const x = withCurve(d, c); if (Array.from({ length: d[P.TRACK.size] + 1 }, (_, i) => 2 * i).every((i) => near(x, d, P.TRACK.x + i) && near(x, d, P.TRACK.y + i))) return c; } return -1; };
const pointEdits = (d) => Array.from({ length: d[P.TRACK.size] + 1 }, (_, i) => [[13, 8, i], [13, 11, P.s16(d, P.TRACK.x + 2 * i) * 2], [13, 10, P.s16(d, P.TRACK.y + 2 * i) * 2]]).flat();
const CURVE = {
  key: 't.curve', label: 'Curve', group: 'Tracking generator', section: 'shtrack', offset: P.TRACK.x, options: [[-1, 'Own points'], ...P.CURVES], relayout: true, derived: true,
  help: 'Puts the points between the first and the last on a curve', get: curveOf, set: (d, v) => { if (v >= 0) d.set(withCurve(d, v)); },
  // the unit works with finer values than it stores: the points follow, so that it holds the stored ones
  send: (v, _c, d) => (v >= 0 ? programEdits([[13, 9, v], ...pointEdits(d)]) : []), dynamic: (d) => ({ hidden: d[P.TRACK.size] < 2 }),
};
const PROGRAM_PARAMS = P.PROGRAM_ROWS.map(programParam);
PROGRAM_PARAMS.splice(PROGRAM_PARAMS.findIndex((p) => /^t\.[xy]/.test(p.key)), 0, CURVE);
PROGRAM_PARAMS.push(...fxParams(DFX.program, 'fx', programEdits, ofMix));
const rowOf = new Map(P.PROGRAM_ROWS.map((r) => [r.key, r]));

/** Cards in the unit's order; the ones with a table get their rows. */
const LAYOUT = (() => {
  const groups = new Map();
  for (const r of P.PROGRAM_ROWS) { const g = groupOf(r); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); }
  const order = [...groups], trigger = order.splice(order.findIndex(([g]) => g === 'Trigger'), 1); order.splice(order.findIndex(([g]) => g === 'Loop') + 1, 0, ...trigger); // an envelope's stages come first
  return order.map(([group, list]) => {
    if (!list.some(inTable)) return { group };
    const table = new Map(), add = (label, key) => { if (!table.has(label)) table.set(label, []); table.get(label).push(key); };
    for (const r of list) {
      const lane = r.step && /\.(\w+)$/.exec(r.key)[1], point = /^t\.([xy])/.exec(r.key);
      add(lane ? LANE[lane] : point ? (point[1] === 'x' ? 'Input' : 'Output') : r.route, r.key);
    }
    return { group, wide: true, rows: [...table].map(([label, keys]) => ({ label, keys })) };
  }).flatMap((l) => (l.group === 'Digital effect' ? [l, { group: 'Digital effect parameters' }] : [l]));
})();
/** An envelope's graph: up to the top, two decays, sustain, two releases. */
const envelopeGraph = (k) => ({
  times: ['a', 'd1', 'd2', 'r1', 'r2'].map((s) => `e${k}.${s}`), levels: [1, `e${k}.d2l`, `e${k}.sus`, `e${k}.r2l`, k < 3 ? 0.5 : 0], start: k < 3 ? 0.5 : 0, sustain: 2,
  time: (v) => v * 0.002, level: k < 3 ? (v) => v / 65535 : (v) => v / 32767, ...(k < 3 ? { bipolar: true } : {}),
});
const GROUP_INFO = {
  Stages: { envelope: (ps) => { const m = /^e(\d)\./.exec(ps[0]?.key ?? ''); return m ? envelopeGraph(Number(m[1])) : false; } },
};

/** A plain program of our own: one saw wave through filter 2, open. What the unit keeps in every program (sources without an effect,
 * triggers, a straight tracking curve) is set as it does. */
const START = [
  [/\.(src|csrc|trsrc|resrc|msrc)$/, 1], [/\.clvl$/, 32767], [/\.con$/, 1], [/\.trpol$|\.repol$|\.restage$/, 2], [/^[qa]\.trsrc$/, 47], [/^[lqa]\d?\.tron$/, 1], [/\.trvox$/, 1],
  [/^o\d\.width$/, 32768], [/^o1\.saw$/, 1], [/^o1\.assign$/, 1], [/^x\.o1$/, 32767], [/^x\.nzsrc$/, 1],
  [/^f\d\.freq$/, 65535], [/^p\.f2lp$/, 32768], [/^p\.src$/, 0], [/^p\.level$/, 32767], [/pan$/, 32768], [/^p\.out$/, 1],
  [/^l\d\.rate$/, 500], [/^l\d\.shape$/, 2], [/^l\d\.duty$|^l\d\.level$/, 32768], [/^l\d\.ticks$/, 24], [/^l\d\.trlvl$/, 1],
  [/^e\d\.(a|r2|pol|susped|ltype|smooth)$/, 1], [/^e\d\.d2$/, 250], [/^e[12]\.(d2l|sus|r2l)$/, 32768], [/^e3\.(d2l|sus)$/, 32767], [/^e\d\.level$/, 65535], [/^e\d\.base$/, 60], [/^e\d\.ls$/, 2], [/^e\d\.le$/, 4], [/^e\d\.m2\.dst$/, 6],
  [/^h\.rate$/, 500], [/^[hqa]\.ticks$/, 6], [/^[ht]\.lvl$/, 32767], [/^t\.size$/, 15], [/^t\.x1$|^t\.y1$/, -32767], [/^t\.x16$|^t\.y16$/, 32767],
  [/^g\.time$/, 50], [/^g\.osc$/, 3], [/^w\.(up|down)$/, 2], [/^w\.o\d$/, 1], [/^w\.mod$/, 65535], [/^[cqa]\.tempo$/, 250], [/^[qa]\.sync$/, 1],
  [/^q\.(keytrig|loop)$/, 1], [/^q\.length$/, 15], [/^q\.count$/, 255], [/^q\.s\d+\.vel$/, 100], [/^q\.s\d+\.gate$/, 50], [/^q\.s\d+\.type$/, 1], [/^a\.length$/, 100], [/^a\.octave$/, 1], [/^x2\.m\.dst$/, 2],
];
/** Bytes without a parameter that are the same in every program and mix of the unit. */
const PROGRAM_FIXED = [[0, 0xa6], [1, 10], ...[602, 618, 634, 650, 666].map((at) => [at, 16]), [680, 127], [681, 255], [682, 1], [684, 1]];
const MIX_FIXED = [[0, 0xb6], [1, 10], ...Array.from({ length: CHANNELS }, (_, c) => [P.channelAt(c) + 14, 63])];
const applyStart = (d, params, list) => { for (const [re, v] of list) for (const p of params) if (re.test(p.key)) p.set(d, v); return d; };
let plainProgram = null;
function initProgram() {
  if (!plainProgram) {
    const d = new Uint8Array(P.PROGRAM_SIZE);
    for (const [at, v] of PROGRAM_FIXED) d[at] = v;
    applyStart(d, PROGRAM_PARAMS, START); P.applyCurve(d, P.curveTable(0)); P.setFxType(d, DFX.program, 0);
    plainProgram = P.deriveProgram(setName(d, 'Init'));
  }
  return Uint8Array.from(plainProgram);
}

// ---------------------------------------------------------------- a whole program as edits
const ENABLES = /\.(on|tron|reon|mon|con)$/;
/** What makes the unit's edit buffer equal to this program: the effect first, what others depend on before them. */
function programAsEdits(d) {
  const out = [], own = unit.target === PROGRAM, all = P.PROGRAM_ROWS.filter((r) => (own || !MIX_OWN.has(r.key)) && !r.readOnly && !r.step && !/^t\.[xy]/.test(r.key));
  const put = (r) => out.push(...P.editsOf(r, r.get(d), d));
  if (own) { const type = d[DFX.program]; out.push([28, 19, type]); P.effectOf(type)[2].forEach((_, k) => out.push(...P.fxEdit(type, k, d[DFX.program + 1 + k]))); }
  // a filter 1 route turns its amounts over when it goes to or from the resonance: the destinations first
  const first = (r) => (/^f1\.m\d\.dst$/.test(r.key) ? 0 : ENABLES.test(r.key) ? 2 : 1);
  for (const n of [0, 1, 2]) all.filter((r) => first(r) === n).forEach(put);
  // the points of the tracking generator: up out of the way from the last one, then into place from the first one
  const n = d[P.TRACK.size];
  for (let i = n; i >= 0; i--) out.push([13, 8, i], [13, 11, 65534 - (n - i) * 0x33e]);
  out.push(...pointEdits(d));
  const steps = P.PROGRAM_ROWS.filter((r) => r.step), here = panel.half;
  for (const half of [here, 1 - here]) for (const r of steps) if (r.step[1] >> 3 === half) out.push(...stepEdits(r.step[0], r.step[1], r.wire(r.get(d)), d));
  return out;
}
const nameEdits = (d) => [[3, 19, 1], ...Array.from({ length: NAME_LENGTH }, (_, i) => [[3, 30, i], [3, 29, Math.max(0, Math.min(90, d[NAME_AT + i] - 32))]]).flat()];
/** The name can be changed on the unit for the program of program mode only. */
const sendProgram = (d) => programEdits([...programAsEdits(d), ...(unit.target === PROGRAM ? nameEdits(d) : [])]);

// ---------------------------------------------------------------- the mix
// A message acts fully only when it is for the channel chosen on the unit: buttons and names of the mix are for the first.
const CHANNEL_1 = [[40, 26, 0x400]];
// A mix, and the program of its channel, are chosen as on the panel: the buttons for tens and ones, then bank down and up. The
// same buttons are for the channel's program while the unit shows it (1,11), for the mix after going to mix mode (again).
const buttons = (from, bank, n) => [[40, 2 + Math.floor(n / 10), 1], [40, 15 + (n % 10), 1], ...Array(from).fill([40, 0, 1]), ...Array(bank).fill([40, 1, 1])];
const lastBank = Array(CHANNELS).fill(2); // how far down the first bank may be: more than two only from a card's
const programsOf = (c, bank, n) => { const from = lastBank[c]; lastBank[c] = Math.max(2, bank); return [[40, 26, 0x400 | c], [1, 11, 1], ...buttons(from, bank, n)]; };
let lastMixBank = 2; // the same for the mix
const banksOf = (d) => { lastMixBank = Math.max(2, d[846]); for (let c = 0; c < CHANNELS; c++) lastBank[c] = Math.max(2, d[P.channelAt(c) + 23]); return d; };
const chooseMix = (bank, n) => { const from = lastMixBank; lastMixBank = Math.max(2, bank); panel.target = null; return inPlace(TARGET_MIX, [...edits(CHANNEL_1), msg.mode(1), ...edits(buttons(from, bank, n))]); };
const inMix = (list, c = 0) => inPlace(TARGET_MIX, edits(list, c));
const channelParams = (c) => P.channelRows(c).map((r) => {
  const p = { ...rowParam(r, (v, _x, d) => inMix(P.editsOf(r, v, d), c), c), key: `ch${c + 1}.${r.key}` }, b = P.channelAt(c), bank = (d) => d[b + 23], number = (d) => d[b + 24];
  const onOff = (d) => [40, 26, (d[b + 22] & 1 ? 0x300 : 0x200) | c]; // the unit switches a channel on when its program is chosen
  if (r.key === 'on') return { ...p, send: (v) => inMix([[40, 26, (v ? 0x300 : 0x200) | c]], c) };
  if (r.key === 'bank') return { ...p, min: undefined, max: undefined, options: PROGRAM_BANKS.map(([x]) => [x, bankText(x)]), relayout: true, send: (v, _x, d) => inMix([...programsOf(c, v, number(d)), onOff(d)], c) };
  if (r.key === 'program') return { ...p, min: undefined, max: undefined, options: numbers, dynamic: (d, ctx) => ({ options: programChoice(bank(d), ctx) }), send: (v, _x, d) => inMix([...programsOf(c, bank(d), v), onOff(d)], c) };
  if (r.options) return { ...p, dynamic: (d) => ({ options: LIST(r, d) }) };
  return p;
});
const commonParams = P.MIX_ROWS.map((r) => ({ ...rowParam(r, (v, _x, d) => inMix(P.editsOf(r, v, d))), ...(r.options ? { dynamic: (d) => ({ options: LIST(r, d) }) } : {}) }));
const MIX_PARAMS = [...commonParams, ...fxParams(DFX.mix, 'common', (list) => inMix(list)), ...Array.from({ length: CHANNELS }, (_, c) => channelParams(c)).flat()];
const channelText = (ctx, c) => { const m = ctx?.loaded?.has?.('mix') ? ctx.data?.mix : null, b = P.channelAt(c); return m ? `Channel ${c + 1}: ${bankText(m[b + 23])} ${pp3(m[b + 24])} ${programName(ctx, m[b + 23], m[b + 24])}`.trimEnd() : `Channel ${c + 1}`; };
function sendMix(d) {
  const out = [msg.edit(28, 19, d[DFX.mix])], type = d[DFX.mix];
  P.effectOf(type)[2].forEach((_, k) => out.push(...edits(P.fxEdit(type, k, d[DFX.mix + 1 + k]))));
  for (const r of P.MIX_ROWS) out.push(...edits(P.editsOf(r, r.get(d), d)));
  for (let c = 0; c < CHANNELS; c++) {
    const b = P.channelAt(c);
    out.push(...edits([...programsOf(c, d[b + 23], d[b + 24]), [40, 26, (d[b + 22] & 1 ? 0x300 : 0x200) | c]], c));
    for (const r of P.channelRows(c)) out.push(...edits(P.editsOf(r, r.get(d), d), c));
  }
  return inPlace(TARGET_MIX, [...out, ...edits([...CHANNEL_1, ...nameEdits(d)])]);
}
/** A plain mix of our own: channel 1 on, each channel with User program 000 on its own MIDI channel. */
const MIX_START = [[/^c\.tempo$/, 250], [/^x1\.main$/, 1], [/^ch\d+\.(level)$/, 32767], [/^ch\d+\.d?pan$/, 32768], [/^ch\d+\.(out|kbd|c4|c5|c6)$/, 1], [/^ch\d+\.ticks$/, 6], [/^ch\d+\.hi$/, 127]];
function initMix() {
  const d = new Uint8Array(P.MIX_SIZE);
  for (const [at, v] of MIX_FIXED) d[at] = v;
  applyStart(d, MIX_PARAMS, MIX_START); P.setFxType(d, DFX.mix, 0);
  for (let c = 0; c < CHANNELS; c++) { const b = P.channelAt(c); d[b + 22] = c ? 0 : 1; d[b + 30] = c; d[b + 31] = c; }
  return P.deriveMix(setName(d, 'Init'));
}

// ---------------------------------------------------------------- the global settings: changed one by one, never as a dump
// The dump also holds the tuning tables of the unit's own sixteen voices, so the editor only reads it.
const SETUP_PARAMS = P.GLOBAL_ROWS.map((r) => ({ ...rowParam(r, (v, _c, d) => { const m = edits(P.editsOf(r, v, d)); return m.length === 1 ? m[0] : m; }), ...(r.options ? { dynamic: (d) => ({ options: LIST(r, d) }) } : r.hiddenBy ? { dynamic: (d) => ({ hidden: r.hiddenBy(d) }) } : {}) }));
const FIXED = new Set(['syxrx', 'pthru', 'syxto']); // what the connection with the editor needs stays as it is
const setupEdits = (d) => P.GLOBAL_ROWS.filter((r) => !FIXED.has(r.key)).flatMap((r) => edits(P.editsOf(r, r.get(d), d)));
const GLOBAL_START = { 5: 0, 6: 50, 9: 50, 11: 7, 13: 64, 15: 1, 17: 1, 18: 1, 19: 1, 20: 1, 21: 2, 22: 3, 23: 19, 24: 80, 25: 81, 26: 82, 27: 83, 29: 2, 31: 1, 32: 0, 33: 2, 41: 1, 52: 20, 53: 0, 54: 0, 58: 1, 59: 1, 15837: 1, 15839: 1, [P.CHORD + 3]: 4, [P.CHORD + 7]: 7, ...Object.fromEntries([8, 9, 10, 11].map((i) => [P.CHORD + i, 255])) };
const initGlobal = () => { const d = new Uint8Array(GLOBAL_SIZE); for (const [k, v] of Object.entries(GLOBAL_START)) d[k] = v; for (let v = 0; v < P.VOICES; v++) d[34 + v] = 1; return d; };

// ---------------------------------------------------------------- reading and choosing
const read = (api, op, answer, ...n) => api.request(msg.request(op, ...n), (raw) => isDump(raw, answer, ...n), body);
/** Card banks that answered: only into these does the editor store, as the unit does not check that a bank exists. */
const cards = { program: new Set(), mix: new Set() };
const stored = (kind, op, first) => async (api, b, i) => {
  if (b < first) return read(api, op, op - 1, b, i);
  try { const d = await read(api, op, op - 1, b, i); cards[kind].add(b); return d; } catch (err) {
    cards[kind].delete(b);
    if (err?.cancelled) throw err;
    throw new Error(`No answer: ${kind === 'mix' ? mixBankText(b) : bankText(b)} needs a memory card with that bank in the unit`);
  }
};
const readStored = stored('program', 0x01, CARD_PROGRAMS), readStoredMix = stored('mix', 0x05, CARD_MIXES);
/** The unit puts every dump into its User bank unless "SysEx dumps go to" is ORIGIN: set for a card's bank only, then back. */
const DUMPS_TO = [3, 22];
const store = (op, first) => (b, i, _ctx, d) => (b < first ? msg.dump(op, [b, i], d) : [msg.edit(...DUMPS_TO, 2), msg.dump(op, [b, i], d), msg.edit(...DUMPS_TO, 0)]);
/** A store on a card is read back: a write protected one takes nothing. The two bytes that count its banks are the unit's. */
const kept = (reader, first, counts) => async (api, b, i, d) => { if (b < first) return true; await wait(300); const x = await reader(api, b, i); return d.every((v, k) => v === x[k] || k === counts || k === counts + 1); };
const slotNote = (first, text) => (b) => (b < first ? text : `This bank is on a memory card in the unit. It is read only when you choose Edit or Read names; after that Store works too, if the card is not write protected. ${text}`);
/** Which half of the steps the unit's knobs are on: a step takes the value it already has, or its twin eight steps on does. */
async function findHalf(api, d) {
  const lanes = P.PROGRAM_ROWS.filter((r) => r.step && r.step[1] < STEPS / 2), twin = (r) => rowOf.get(r.key.replace(/s\d+/, `s${r.step[1] + 9}`));
  const r = lanes.find((x) => x.get(d) !== twin(x).get(d)) ?? rowOf.get('q.s1.note'), t = twin(r), knob = r.step[0] + r.step[1];
  const same = r.get(d) === t.get(d), v = same ? (r.get(d) > 0 ? r.get(d) - 2048 : r.get(d) + 2048) : r.get(d);
  api.send(programEdits([[6, knob, r.wire(v)]]));
  await wait(60);
  const now = await read(api, 0x03, 0x02, unit.target);
  panel.half = t.get(now) !== t.get(d) ? 1 : 0;
  const was = panel.half ? t : r;
  if (was.get(now) !== was.get(d)) api.send(programEdits([[6, knob, was.wire(was.get(d))]]));
}
/** The mix once the unit has gone to what was chosen: 0.2 s for each bank on the way. */
async function mixWith(api, ms, there) {
  for (let k = 0; ; k++) { await wait(k ? 300 : ms); const d = await read(api, 0x07, 0x06, 0); if (there(d) || k > 9) return d; }
}
async function readEditBuffer(api) {
  const d = await read(api, 0x03, 0x02, unit.target);
  await findHalf(api, d);
  return d;
}

// ---------------------------------------------------------------- an edit message, or a knob of the panel, put into the data
const byKnob = (rows) => { const m = new Map(); for (const r of rows) if (r.pc && !m.has(r.pc.join())) m.set(r.pc.join(), r); return m; };
const PROG = byKnob(P.PROGRAM_ROWS), CHAN = Array.from({ length: CHANNELS }, (_, c) => byKnob(P.channelRows(c))), MIX = byKnob(P.MIX_ROWS), GLOB = byKnob(P.GLOBAL_ROWS);
const put = (d, r, v, c = null) => { const x = P.unwire(r, v) ?? (v === 0 ? 0 : null); if (x !== null) P.setRow(d, r, x, c); };
function setFx(d, at, knob, v) {
  const list = P.effectOf(d[at])[2], want = knob <= 24 && knob >= 22 ? 78 + knob : knob - 25, k = list.findIndex(([, , slot]) => slot === want);
  if (k < 0) return;
  let best = 0; const s = P.fxSpec(list[k][1]), top = s.options ? s.options.length - 1 : s.max;
  while (best < top && P.fxWire(list[k][1], best + 1) <= v) best++;
  d[at + 1 + k] = best;
}
/** Effect type and parameters; false when it is another knob. */
function putFx(d, at, p, k, v) {
  if (p !== 28 || k < 19 || (k > 19 && k < 22) || k > 54) return false;
  if (k === 19) P.setFxType(d, at, Math.max(0, Math.min(28, v))); else setFx(d, at, k, v);
  return true;
}
/** A program's parameter: choosing a trigger's source switches the trigger off. */
/** Choosing a trigger's source switches the trigger off by message, on by the panel's knob. */
function putProgram(d, row, p, k, v, byPanel = false) {
  put(d, row, v);
  if (k === 25 && p >= 21 && p <= 23) flag(d, P.envAt(p - 21) + 53, 0x80, !byPanel);
  if (k === 29 && p >= 21 && p <= 23) flag(d, P.envAt(p - 21) + 52, 8, !byPanel);
}
function flag(d, at, bit, on) { if (on) d[at] |= bit; else d[at] &= ~bit; }

// ---------------------------------------------------------------- following the panel
// A knob is put into the open program or mix as it turns. What a button did, or a knob that works for a step, a point or an
// envelope stage chosen on the unit, is not in the message, and the unit leaves out positions of a knob turned fast: so when
// the panel has rested, the edit buffer is read once.
const OF_CHANNEL = { '24,0': '1,12', '24,1': '1,13', '24,6': '1,14' }; // level, pan and output knobs turn the channel's in a mix
const following = { g: null, off: null, rest: 600 };
const differ = (a, b) => !a || !b || a.length !== b.length || a.some((v, i) => v !== b[i]);
function follow(g) {
  if (following.g === g) return;
  following.off?.(); following.g = g; following.off = null; cards.program.clear(); cards.mix.clear();
  if (!g.transport?.on) return;
  const take = panelReader(), drawn = new Set(), want = new Set(), steps = new Set();
  let drawing = null, resting = null, turns = 0, over = false;
  const has = (key) => !!g.objectData?.[key] && !!g.loadedKeys?.has?.(key);
  const show = (key) => { drawn.add(key); drawing ??= setTimeout(() => { drawing = null; const keys = [...drawn]; drawn.clear(); for (const k of keys) g.emit?.('object', k); }, 80); };
  const later = (ms) => { clearTimeout(resting); if (!over) resting = setTimeout(look, ms); };
  async function look() {
    if (over || !g.connected || !g.client) return;
    if (g.job) { later(3000); return; }
    for (const key of [...want]) {
      if (!has(key)) { want.delete(key); continue; }
      const at = turns, target = unit.target, before = Uint8Array.from(g.objectData[key]), [op, answer, n] = key === 'mix' ? [0x07, 0x06, 0] : [0x03, 0x02, target];
      let d;
      try { const r = await g.client.request(Uint8Array.from(msg.request(op, n)), { match: (_m, raw) => isDump(raw, answer, n), timeout: 4000 }); d = body(r.raw ?? r); } catch { return; } // the page keeps what the knobs said
      if (over) return;
      if (turns !== at || unit.target !== target || differ(before, g.objectData[key])) { later(following.rest); return; } // changed meanwhile
      want.delete(key);
      if (key === 'mix') banksOf(d); else { for (const k of steps) { const half = [0, 1].filter((x) => { const r = rowOf.get(`q.s${8 * x + (k & 7) + 1}.${['note', 'vel', 'gate', 'type'][(k - 16) >> 3]}`); return r.get(before) !== r.get(d); }); if (half.length === 1) [panel.half] = half; } steps.clear(); }
      if (differ(before, d)) g.setObjectData(key, d);
    }
  }
  function turned({ channel, page, knob, position }) {
    const inMixMode = panel.target !== null && panel.target !== PROGRAM, [p, k] = sameKnob(page, knob), id = `${p},${k}`, v = knobValue(page, knob, position);
    turns++; want.add('program'); if (inMixMode || p === 1) want.add('mix');
    if (p === 6 && k >= 16 && k < 48) steps.add(k);
    if (v === null) return;
    if (GLOB.has(id) && has('setup')) { put(g.objectData.setup, GLOB.get(id), id === '37,1' ? v & 255 : v); show('setup'); }
    let c = null; // the mix channel, when only one has this MIDI channel
    if (inMixMode && has('mix')) {
      const m = g.objectData.mix, on = Array.from({ length: CHANNELS }, (_, i) => i).filter((i) => m[P.channelAt(i) + 30] === channel);
      if (on.length === 1) [c] = on;
      const row = c === null ? null : CHAN[c].get(OF_CHANNEL[id] ?? id);
      if (row) put(m, row, v, c); else if (MIX.has(id)) put(m, MIX.get(id), v); else if (!putFx(m, DFX.mix, p, k, v)) { if (c !== unit.target) return; }
      if (row || MIX.has(id) || p === 28) { show('mix'); return; }
    }
    if (!has('program') || (inMixMode ? c === null || c !== unit.target : unit.target !== PROGRAM)) return;
    const row = PROG.get(id);
    if (row && !(inMixMode && MIX_OWN.has(row.key))) putProgram(g.objectData.program, row, p, k, v, true); else if (inMixMode || !putFx(g.objectData.program, DFX.program, p, k, v)) return;
    show('program');
  }
  const off = g.transport.on('midi', (raw) => {
    const r = take(raw);
    if (r) turned(r); else if ((raw[0] & 0xf0) === 0xc0) { turns++; want.add('program'); if (panel.target !== PROGRAM) want.add('mix'); } else return; // a program chosen on the panel
    later(following.rest);
  });
  following.off = () => { over = true; off?.(); clearTimeout(drawing); clearTimeout(resting); };
}

// ---------------------------------------------------------------- demo mode: a unit answering as its OS does
function simulate() {
  const demo = demoSounds(10, (p) => T.fromCommon(p, initProgram()).data);
  const mixes = ['Demo Layers', 'Demo Split', 'Demo Band', 'Demo Wide'].map((name, i) => { // of our own: a few channels with the programs above
    const d = setName(initMix(), name);
    for (let c = 0; c < 2 + i; c++) { const b = P.channelAt(c); d[b + 22] = 1; d[b + 24] = (3 * i + c) % 10; P.put16(d, b + 8, 32768 + (c & 1 ? 1 : -1) * 6000 * i); if (i === 1) d[b + (c ? 25 : 26)] = c ? 60 : 59; }
    return P.deriveMix(d);
  });
  const some = (list, n) => Uint8Array.from(list[n % list.length]);
  const st = { mode: 0, channel: 0, step: 0, user: Array.from({ length: COUNT }, (_, n) => some(demo, n)), mixes: Array.from({ length: COUNT }, (_, n) => some(mixes, n)), buffers: [], mix: some(mixes, 0), global: initGlobal(), bank: 0, stage: 0, point: 0, route: 0, cc: 0, letter: 0, number: 0, tab: 0, card: null /* { programs, mixes }: lists of banks */ };
  const programBanks = () => 2 + (st.card?.programs.length ?? 0), mixBanks = () => 1 + (st.card?.mixes.length ?? 0), copy = (d) => (d ? Uint8Array.from(d) : null);
  const program = (b, n) => (b === 0 ? Uint8Array.from(st.user[n]) : PRESETS[b] ? setName(some(demo, n * 3 + b), PRESETS[b][n]) : copy(st.card?.programs[b - CARD_PROGRAMS]?.[n]));
  const mixOf = (b, n) => (b === 0 ? Uint8Array.from(st.mixes[n]) : MIXES[b] ? setName(some(mixes, n), MIXES[b][n]) : copy(st.card?.mixes[b - CARD_MIXES]?.[n]));
  const load = (d) => { d[1948] = 0; return d; }; // a byte without a use, cleared as a program is chosen
  const loadChannels = () => { for (let c = 0; c < CHANNELS; c++) { const b = P.channelAt(c); st.buffers[c] = load(program(st.mix[b + 23], st.mix[b + 24]) ?? program(0, 0)); } };
  st.buffers[PROGRAM] = program(0, 0); loadChannels();
  function editOne(p, k, v, c) {
    const id = `${p},${k}`, mix = st.mode === 1, d = mix ? st.buffers[c] : st.buffers[PROGRAM], target = mix ? st.mix : d, name = mix ? st.mix : st.buffers[PROGRAM];
    if (id === '3,30') { st.letter = v & 15; return; }
    if (id === '3,29') { name[NAME_AT + st.letter] = 32 + Math.max(0, Math.min(90, v)); return; }
    if (id === '40,26') {
      const what = v >> 8, n = v & 15;
      if (what < 2) st.global[34 + n] = what; else if (what < 4) { if (mix) st.mix[P.channelAt(n) + 22] = what & 1; } else st.channel = n;
      return;
    }
    if (id === '2,5') { if (!mix) st.bank = Math.max(0, Math.min(programBanks(), v)); return; }
    if (id === '2,6') { if (!mix) { st.number = v & 127; st.buffers[PROGRAM] = load(program(st.bank, st.number)); } return; }
    if (id === '1,11') { if (mix) st.tab = 1; return; }
    if (p === 40 && k < 25) { // the bank and number buttons
      const b = P.channelAt(c), own = mix && !st.tab, at = own ? [846, 845] : [b + 23, b + 24], from = mix ? [st.mix[at[0]], st.mix[at[1]]] : [st.bank, st.number];
      const bank = Math.max(0, Math.min(own ? mixBanks() : programBanks(), from[0] + (k === 0 ? -1 : k === 1 ? 1 : 0))), n = Math.min(127, k < 2 ? from[1] : k < 15 ? 10 * (k - 2) + (from[1] % 10) : 10 * Math.floor(from[1] / 10) + k - 15);
      if (own) { st.mix = mixOf(bank, n); st.mix[845] = n; st.mix[846] = bank; loadChannels(); } else { const x = load(program(bank, n)); if (mix) { st.mix[at[0]] = bank; st.mix[at[1]] = n; st.buffers[c] = x; st.mix[b + 22] |= 1; } else { st.bank = bank; st.number = n; st.buffers[PROGRAM] = x; } }
      return;
    }
    if (id === '4,26') { st.cc = v & 7; return; }
    if (id === '4,27') { st.global[20 + st.cc] = v & 127; return; }
    if (id === '36,4') { st.route = Math.max(0, Math.min(34, v)); return; }
    if (p === 36 && k > 0 && k < 4) { const at = P.routeAt(st.route), r = P.PROGRAM_ROWS.find((x) => x.at === at + { 1: 8, 2: 4, 3: 9 }[k] && !x.pc); if (r && !r.readOnly) put(d, r, v); return; }
    if (id === '13,8') { st.point = Math.max(0, Math.min(d[P.TRACK.size], v)); return; }
    if (id === '13,11') { put(d, rowOf.get(`t.x${st.point + 1}`), v); return; }
    if (id === '13,10') { put(d, rowOf.get(`t.y${st.point + 1}`), v); return; }
    if (id === '13,9') { P.applyCurve(d, P.curveTable(Math.max(0, Math.min(8, v)))); return; }
    if (p >= 21 && p <= 23 && k === 6) { if (!mix || st.channel === c) put(d, rowOf.get(`e${p - 20}.${P.ENV_STAGES[st.stage][0]}c`), v); return; }
    if (id === '6,15') { st.step = (st.step + 1) & 15; return; }
    if (p === 6 && k >= 16 && k < 48) { const lane = ['note', 'vel', 'gate', 'type'][(k - 16) >> 3]; st.step = (st.step & 8) | (k & 7); put(d, rowOf.get(`q.s${st.step + 1}.${lane}`), v); return; }
    if (putFx(target, mix ? DFX.mix : DFX.program, p, k, v)) return;
    if (p >= 21 && p <= 23) { const i = P.ENV_STAGES.findIndex(([, , knob]) => knob === k); if (i >= 0 && (!mix || st.channel === c)) st.stage = i; }
    const g = GLOB.get(id);
    if (g) { put(st.global, g, g.key === 'tune' ? v & 255 : v); if (id !== '29,6') return; }
    const channelRow = mix ? CHAN[c].get(id) : null, common = mix ? MIX.get(id) : null, row = PROG.get(id);
    if (channelRow) put(st.mix, channelRow, v, c); else if (common) put(st.mix, common, v); else if (row) putProgram(d, row, p, k, v);
  }
  return {
    state: st,
    handle(b) {
      if (b[0] === 0xf0 && b[1] === 0x7e && b[2] === 0x7f && b[3] === 0x06 && b[4] === 0x01) return [[0xf0, 0x7e, 0x7f, 0x06, 0x02, 0, 0, 0x0e, 0x1d, 0, 0, 0, 0x30, 0x31, 0x34, 0x30, 0xf7]];
      if ((b[0] & 0xf0) === 0xc0) { if (st.global[15] && st.mode === 0 && (b[0] & 15) === st.global[8]) st.buffers[PROGRAM] = program(st.bank, b[1]); return []; }
      if (!isUnit(b)) return null;
      const op = b[5], x = b[6], n = b[7];
      if (isAnyDump(b)) {
        const d = body(b), ok = d[0] === (op < 4 ? 0xa6 : 0xb6) && d[1] === 0x0a;
        const origin = st.global[62] === 2 ? x : 0, bank = op === 0x00 ? (origin ? st.card?.programs[origin - CARD_PROGRAMS] : st.user) : op === 0x04 ? (origin ? st.card?.mixes[origin - CARD_MIXES] : st.mixes) : null;
        if (bank && ok && n < COUNT) bank[n] = d; // the settings are not taken: the unit puts every byte of them in one place
        return [];
      }
      if (op === 0x01) { const d = n < COUNT ? program(x, n) : null; return d ? [msg.dump(0x00, [x, n], d)] : []; }
      if (op === 0x03 && x <= PROGRAM) return [msg.dump(0x02, [x], st.buffers[x])];
      if (op === 0x05) { const d = n < COUNT ? mixOf(x, n) : null; return d ? [msg.dump(0x04, [x, n], d)] : []; }
      if (op === 0x07) return [msg.dump(0x06, [0], st.mix)];
      if (op === 0x09) return [msg.dump(0x08, [], st.global)];
      if (op === 0x0a) return x < 3 ? numbers.map(([i]) => msg.dump(0x00, [x, i], program(x, i))) : [];
      if (op === 0x0b) return x < 2 ? numbers.map(([i]) => msg.dump(0x04, [x, i], mixOf(x, i))) : [];
      if (op === 0x0c) return [...st.user.map((d, i) => msg.dump(0x00, [0, i], d)), ...st.mixes.map((d, i) => msg.dump(0x04, [0, i], d)), msg.dump(0x08, [], st.global)];
      if (op === 0x0d) { st.mode = x & 1; st.tab = 0; return []; }
      if (op === 0x0e && b.length === 12) { const v = ((b[8] & 7) << 14) | (b[9] << 7) | b[10]; editOne(b[6], b[7], v & 0x10000 ? v - 0x20000 : v, b[8] >> 3); }
      return [];
    },
  };
}

// ---------------------------------------------------------------- monitor text, library
const bufferText = (e) => (e === PROGRAM ? 'edit buffer' : `mix channel ${e + 1}`);
const mixBankText = (b) => (b < CARD_MIXES ? MIX_BANKS[b][1] : `Card ${b - CARD_MIXES + 1}`);
const rowsByKnob = new Map([...P.GLOBAL_ROWS, ...P.channelRows(0), ...P.PROGRAM_ROWS].filter((r) => r.pc).map((r) => [r.pc.join(), r]));
function describe(raw) {
  if (!isUnit(raw)) return null;
  const op = raw[5], a = raw[6], n = raw[7], who = 'Andromeda ';
  if (isAnyDump(raw)) {
    if (op === 0x00) return `${who}program ${bankText(a)} ${pp3(n)} "${getName(body(raw))}"`;
    if (op === 0x02) return `${who}program "${getName(body(raw))}" (${bufferText(a)})`;
    if (op === 0x04) return `${who}mix ${mixBankText(a)} ${pp3(n)} "${getName(body(raw))}"`;
    if (op === 0x06) return `${who}mix "${getName(body(raw))}" (edit buffer)`;
    return `${who}global settings and tuning`;
  }
  const REQ = { 0x01: () => `program ${bankText(a)} ${pp3(n)}`, 0x03: () => `program (${bufferText(a)})`, 0x05: () => `mix ${mixBankText(a)} ${pp3(n)}`, 0x07: () => 'mix (edit buffer)', 0x09: () => 'global settings', 0x0a: () => `program bank ${bankText(a)}`, 0x0b: () => `mix bank ${mixBankText(a)}`, 0x0c: () => 'everything' };
  if (REQ[op] && raw.length <= 9) return `${who}request: ${REQ[op]()}`;
  if (op === 0x0d) return `${who}${a ? 'mix' : 'program'} mode`;
  if (op === 0x0e && raw.length === 12) { const v = ((raw[8] & 7) << 14) | (raw[9] << 7) | raw[10], r = rowsByKnob.get(`${a},${n}`); return `${who}parameter ${a}.${n}${r ? ` ${r.group}: ${r.label}` : ''} = ${v & 0x10000 ? v - 0x20000 : v}`; }
  if (op === 0x30) return `${who}OS update`;
  return `${who}message ${op.toString(16)}`;
}
function libraryItems(msgs) {
  return msgs.map((raw, i) => {
    const op = isAnyDump(raw) ? raw[5] : -1, a = raw[6], n = raw[7];
    if (op === 0x00 || op === 0x02) { const data = body(raw); return { key: op ? `e${i}` : `p${a}.${n}`, label: op ? `Program (${bufferText(a)})` : `Program ${bankText(a)} ${pp3(n)}`, name: getName(data), object: 'program', data, msgs: [raw] }; }
    if (op === 0x04 || op === 0x06) { const data = body(raw); return { key: op === 4 ? `m${a}.${n}` : `x${i}`, label: op === 4 ? `Mix ${mixBankText(a)} ${pp3(n)}` : 'Mix (edit buffer)', name: getName(data), object: 'mix', data, msgs: [raw] }; }
    if (op === 0x08) return { key: `g${i}`, label: 'Global settings', name: '', object: 'setup', data: body(raw), msgs: [raw] };
    return { key: `o${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [raw] };
  });
}
const T = a6Translator({ PROGRAM_PARAMS, MIX_PARAMS, initProgram, initMix, getName, setName, programText: (b, n) => PRESETS[b]?.[n] ?? '', PRESETS });

/** Messages that never go to the unit. */
const neverSend = (raw) => (isUnit(raw) && raw[5] === 0x30 ? 'an OS update message for the Andromeda' : null);
const skipOnSend = (raw) => {
  if (!isUnit(raw)) return null;
  if (raw[5] === 0x30) return neverSend(raw);
  if (raw[5] === 0x08) return 'the global settings with the tuning of the voices of the unit they came from (use the Setup page)';
  return raw[5] === 0x02 || raw[5] === 0x06 ? 'an edit buffer dump: the unit does not use them' : null;
};
const step = (label, op, n, answer, entry, seconds) => ({ label, bytes: () => msg.request(op, ...n), accept: (raw) => isDump(raw, answer, ...n), expect: 1, timeout: 4000, retry: 1, entry, group: entry, seconds });
const firstOf = (msgs, ...ops) => { const m = msgs.find((x) => ops.some((op) => isDump(x, op))); return m ? body(m) : null; };

const def = {
  coverage: 'Edits every setting of the Andromeda\'s programs (oscillators, sub oscillators, ring modulator, both filters, mixers, three envelopes and LFOs, sample and hold, tracking generator, 35 modulation routes with their control, sequencer, arpeggiator, portamento, analog and digital effects), its mixes of 16 programs, and the global settings. Programs and mixes on a memory card can be read, played and stored. Knobs and buttons of the panel show in the editor. The notes of the Chord button are shown but can only be set on the unit.',
  sysex: { manufacturer: [0x00, 0x00, 0x0e], model: 0x1d },
  deviceId: false,
  minGap: 0,
  // the unit is busy for 0.1 s when it goes from one mode to the other, and forgets a second change in that time
  gapAfter: (bytes) => (!isUnit(bytes) ? 0 : bytes[5] === 0x0d ? 150 : bytes[5] === 0x0e && bytes[6] === DUMPS_TO[0] && bytes[7] === DUMPS_TO[1] ? 60 : 0),
  describe,
  recognise: isAnyDump,
  isOwn: isUnit,
  isRequest: (raw) => isUnit(raw) && [0x01, 0x03, 0x05, 0x07, 0x09, 0x0a, 0x0b, 0x0c].includes(raw[5]) && raw.length <= 9,
  neverSend, skipOnSend,
  simulate,
  status: (g) => { follow(g); return []; },
  libraryItems,
  unitSetup: [
    { name: 'SYXRX', value: '-ON-', where: 'GLOBAL, MIDI page', need: 'everything: without it the unit takes and answers no SysEx.', required: true, more: 'It is on after the unit\'s memory was initialised. The Setup page shows it but does not change it.' },
    { name: 'PTHRU', value: 'NONE', where: 'GLOBAL, PANEL page', need: 'live changes.', required: true, more: 'With MODLST or ALL the unit ignores many or nearly all of the editor\'s changes. It is NONE after the unit\'s memory was initialised.' },
    { name: 'RCV-TO', value: '-> USER', where: 'STORE, SYSEX page', need: 'Store.', more: 'It says where received programs and mixes go. HERE puts every one of them at the place shown there.' },
    { name: 'TXMODE', value: 'LOCMID', where: 'GLOBAL, PANEL page', need: 'the editor to follow the knobs.', more: 'LOCAL, the value after the unit\'s memory was initialised, sends nothing. MIDI turns the knobs off for the unit itself. The Setup page has it as Knobs send to.' },
  ],
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, autoLoad: true, namesFrom: ['program', 'mix'],
      init: initProgram,
      fetch: readEditBuffer,
      params: PROGRAM_PARAMS, cols: 3, layout: LAYOUT, groupInfo: GROUP_INFO,
      sections: SECTIONS.map(([key, label]) => ({ key, label })),
      target: {
        label: 'Edit', title: 'Which program on the unit is edited: the one of program mode, or that of a mix channel. The unit goes to that mode',
        options: (ctx) => [[PROGRAM, 'Program mode'], ...Array.from({ length: CHANNELS }, (_, c) => [c, channelText(ctx, c)])],
        value: () => unit.target, set: (v) => { unit.target = Number(v); },
      },
      name: getName, setName: (d, n) => { setName(d, n); },
      nameField: { length: NAME_LENGTH, chars: NAME_CHARS, help: NAME_HELP, get: getName, set: setName, send: (d) => (ofMix() ? [] : programEdits(nameEdits(d))) },
      category: T.category,
      patchKinds: ['program'],
      toCommon: T.toCommon, fromCommon: T.fromCommon,
      note: 'Changes go to the edit buffer. Knobs and buttons of the panel show here when Knobs send to (Setup page) is LOCMID. If you moved to other sequencer steps on the panel, read again before changing steps here.',
      sendAll: { label: 'Send to edit buffer', title: 'Sends every setting to the unit\'s edit buffer; it is not stored', build: sendProgram },
      toSyx: (d) => msg.dump(0x00, [USER, 0], d),
      fromSyx: (msgs) => firstOf(msgs, 0x00, 0x02),
      slots: {
        label: 'Programs', banks: PROGRAM_BANKS, count: COUNT, slotLabel: (_b, i) => pp3(i),
        names: (b) => PRESETS[b],
        note: slotNote(CARD_PROGRAMS, 'Play chooses the program on the unit: changes there that are not stored are lost. In a mix it becomes the program of the channel being edited.'),
        writable: (b) => b === USER || cards.program.has(b), scannable: () => true, stored: kept(readStored, CARD_PROGRAMS, 1948),
        name: getName,
        namesOnOpen: (b) => b === USER || cards.program.has(b), // a card bank by its button until it has answered
        fetchName: async (api, b, i) => getName(await readStored(api, b, i)),
        fetch: readStored,
        store: store(0x00, CARD_PROGRAMS),
        play: async (api, b, i) => {
          const c = unit.target, g = api.g;
          api.send(c === PROGRAM ? programEdits([[2, 5, b], [2, 6, i]]) : inMix(programsOf(c, b, i), c));
          if (c === PROGRAM) await wait(500); else await mixWith(api, 500 + 100 * b, (m) => m[P.channelAt(c) + 23] === b && m[P.channelAt(c) + 24] === i);
          const d = await readEditBuffer(api);
          g?.setObjectData?.('program', d);
          if (c !== PROGRAM && g?.loadedKeys?.has?.('mix')) { const m = Uint8Array.from(g.objectData.mix), at = P.channelAt(c); m[at + 23] = b; m[at + 24] = i; g.setObjectData('mix', m); }
        },
      },
    },
    {
      key: 'mix', page: 'Mix', icon: '▤', label: 'Mix', size: MIX_SIZE, autoLoad: true, namesFrom: ['program'],
      init: initMix,
      fetch: async (api) => banksOf(await read(api, 0x07, 0x06, 0)),
      params: MIX_PARAMS, cols: 3,
      sections: [{ key: 'channels', label: 'Channels' }, { key: 'common', label: 'Clock, effects' }, ...Array.from({ length: CHANNELS }, (_, c) => ({ key: `ch${c + 1}`, label: `Channel ${c + 1}` }))],
      layout: ['Clock', 'Voices', 'Analog effect', 'Digital effect', 'Digital effect parameters', 'Program', 'Keyboard', 'Controllers'].map((group) => ({ group })),
      multi: {
        page: 'MIDI channels', label: 'Channels', tab: 'channels', count: CHANNELS,
        section: (i) => `ch${i + 1}`, partLabel: (i) => `Channel ${i + 1}`,
        channels: P.MIDI_CHANNELS,
        note: 'A mix has 16 channels, each with a program and a MIDI channel. To edit a channel\'s program, choose the channel on the Program page.',
        columns: [{ label: 'On', params: ['Channel on'], role: 'on' }, { label: 'Program', params: ['Bank', 'Program'], role: 'patch' }, { label: 'MIDI channel', params: ['MIDI channel'], role: 'channel' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Output', params: ['Output'] }, { label: 'Lowest key', params: ['Lowest key'] }, { label: 'Highest key', params: ['Highest key'] }, { label: 'Keyboard', params: ['Keyboard'] }],
      },
      name: getName, setName: (d, n) => { setName(d, n); },
      nameField: { length: NAME_LENGTH, chars: NAME_CHARS, help: NAME_HELP, get: getName, set: setName, send: (d) => inMix([...CHANNEL_1, ...nameEdits(d)]) },
      category: () => 'none',
      patchKinds: ['performance'],
      toCommon: T.mixToCommon, fromCommon: T.mixFromCommon,
      note: 'Changes go to the mix edit buffer and put the unit in mix mode. A mix holds the numbers of its programs, not the programs.',
      sendAll: { label: 'Send to edit buffer', title: 'Sends the mix to the unit; it is not stored', build: sendMix },
      toSyx: (d) => msg.dump(0x04, [USER, 0], d),
      fromSyx: (msgs) => firstOf(msgs, 0x04, 0x06),
      slots: {
        label: 'Mixes', banks: MIX_BANKS, count: COUNT, slotLabel: (_b, i) => pp3(i),
        names: (b) => MIXES[b],
        note: slotNote(CARD_MIXES, 'Play chooses the mix on the unit: changes there that are not stored are lost.'),
        writable: (b) => b === USER || cards.mix.has(b), scannable: () => true, stored: kept(readStoredMix, CARD_MIXES, 848),
        name: getName,
        namesOnOpen: (b) => b === USER || cards.mix.has(b),
        fetchName: async (api, b, i) => getName(await readStoredMix(api, b, i)),
        fetch: readStoredMix,
        store: store(0x04, CARD_MIXES),
        play: async (api, b, i) => { const from = lastMixBank; api.send(chooseMix(b, i)); api.g?.setObjectData?.('mix', banksOf(await mixWith(api, 1000 + 200 * (from + b - 2), (d) => d[846] === b && d[845] === i))); },
      },
    },
    {
      key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: GLOBAL_SIZE, autoLoad: true, mainlib: false,
      init: initGlobal,
      fetch: (api) => api.request(msg.request(0x09, 0), (raw) => isDump(raw, 0x08), body),
      params: SETUP_PARAMS, cols: 3,
      layout: [...new Set(P.GLOBAL_ROWS.map((r) => r.group))].map((group) => ({ group })),
      groupInfo: { Chord: { note: 'What the Chord button adds to a key, named for the key C 4. It is set on the unit only: hold CHORD until it blinks, play the notes, let go. The unit takes no message for it.' } },
      note: 'Each change is kept by the unit at once. Reading takes 6 seconds: the unit sends the tuning of its voices with these settings. Master tune works over its whole range at once, but the unit stores it only from 0 to 255 (440 to 452 Hz): any other value is wrong when read back and after power on.',
      toSyx: (d) => msg.dump(0x08, [], d),
      fromSyx: (msgs) => firstOf(msgs, 0x08),
      actions: [{ label: 'Send all to the unit', title: 'Sends every setting on this page except Receive SysEx, SysEx dumps go to and Knobs pass through. The tuning of the voices stays the unit\'s own', run: async (api) => { api.send(setupEdits(api.data)); } }],
    },
  ],
  requests: [
    { label: 'Program (edit buffer)', bytes: () => msg.request(0x03, PROGRAM) }, { label: 'Mix (edit buffer)', bytes: () => msg.request(0x07, 0) },
    { label: 'Global settings', bytes: () => msg.request(0x09, 0) }, { label: 'User programs', bytes: () => msg.request(0x0a, 0) },
    { label: 'User mixes', bytes: () => msg.request(0x0b, 0) }, { label: 'Everything (2.5 minutes)', bytes: () => msg.request(0x0c, 0) },
  ],
  fullDump: [
    ...numbers.map(([n, t]) => step(`Program ${t}`, 0x01, [USER, n], 0x00, 'User programs', 0.85)),
    ...numbers.map(([n, t]) => step(`Mix ${t}`, 0x05, [USER, n], 0x04, 'User mixes', 0.45)),
    { ...step('Global settings', 0x09, [0], 0x08, 'Global settings', 6), accept: (raw) => isDump(raw, 0x08), timeout: 9000 },
  ],
  midiNotes: [
    'Program mode: notes on the unit\'s MIDI channel. Mix mode: each channel\'s program on the MIDI channel set for it.',
    'Bank select (CC 0 or CC 32, Setup page): 0 User, 1 Preset 1, 2 Preset 2, 3-15 card; then program change 0-127.',
    'Mixes: program change on the Mix select channel of the Setup page.',
    'CC 1, 7, 64, pitch wheel, aftertouch; the ribbon and the pedals by the numbers on the Setup page.',
    'CCs A to H on the Setup page are modulation sources of every program.',
  ],
};
export default def;
export const _test = { msg, body, isDump, PROGRAM_PARAMS, MIX_PARAMS, SETUP_PARAMS, PRESETS, MIXES, unit, panel, PROGRAM, simulate, libraryItems, initProgram, initMix, initGlobal, programAsEdits, sendProgram, sendMix, setupEdits, findHalf, readEditBuffer, stepEdits, MIX_OWN, follow, following, cards, fxLabel, translator: T, LAYOUT };
