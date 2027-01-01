// Nord Piano 5: control changes, and its program files (.np5p). The unit has no System Exclusive for its sounds: its settings are control changes, both ways,
// for the layer that has the focus, and its programs are files of its sound manager, read and written here completely.
// Files: clavia-nord-cbin.js, clavia-nord-files.js; values: clavia-nordpiano5-data.js; controls: clavia-nordpiano5-params.js; evidence: docs/devices/clavia-nordpiano5.md.
import * as D from './clavia-nordpiano5-data.js';
import { BODY, base } from './clavia-nord-cbin.js';
import { programFiles } from './clavia-nord-files.js';
import { range, hasCc } from './clavia-nord-controls.js';
import { placeOf } from './clavia-nordpiano-def.js';
import { programParams, SECTIONS, LAYOUT, G, SPLITTING, settle, isOn } from './clavia-nordpiano5-params.js';
import { programToCommon, programFromCommon, programCategory } from './clavia-nordpiano5-translate.js';

const { P, LAYERS } = D, NAME = 'Nord Piano 5', LIVE = 5, PROGRAMS = 400, LETTERS = 32, NAME_AT = P.size, PLACE = NAME_AT + LETTERS, MSB = PLACE + 2, LSB = PLACE + 3, EXTRA = PLACE + 4;
/** Pianos: 6 types of 80 places (4 variations of 20 models). Samples: 26 times 100 places. Programs: 125 to an LSB. As the program of the unit divides them. */
const IN_PROGRAM = 125, PIANO = 3, SAMPLE = 4, IN_TYPE = 80, IN_LSB = 100, LIVES = 6;
const rd = (d, k) => P.read(d, k), chOf = (ctx) => (ctx?.channel ?? 0) & 15, cc = (ch, n, v) => [0xb0 | ch, n, v], pick = (ch, msb, n, per) => [cc(ch, 0, msb), cc(ch, 32, Math.floor(n / per)), [0xc0 | ch, n % per]];
/** 1 to 400: programs; 401 to 405: Live 1 to 5; 0: none chosen here. */
const recall = (n, ch) => (n < 1 || n > PROGRAMS + LIVE ? [] : n > PROGRAMS ? pick(ch, LIVES, n - PROGRAMS - 1, 128) : pick(ch, 0, n - 1, IN_PROGRAM));
/** Not in a program: what is played now. */
const PLAY = [[2, 'live', 'Live Mode', 0, 2], [41, 'mono', 'Mono', 0, 2], [7, 'volume', 'Volume', 127], [10, 'pan', 'Pan', 64], [11, 'pedal', 'Control Pedal', 0], [4, 'vibButton', 'Vibrato Button', 0], [64, 'sustain', 'Sustain Pedal', 0], [66, 'sostenuto', 'Sostenuto Pedal', 0], [67, 'soft', 'Soft Pedal', 0]].map(([cc, key, label, start, n], i) => ({ cc, key, label, start, n: n ?? 0, at: EXTRA + i }));
const SIZE = EXTRA + PLAY.length;

const nameOf = (d) => { let s = ''; for (let i = NAME_AT; i < PLACE && d[i]; i++) s += String.fromCharCode(d[i]); return s; };
const withName = (d, t) => { const o = Uint8Array.from(d), s = String(t).replace(/[^ -~]/g, '').slice(0, 16); o.fill(0, NAME_AT, PLACE); for (let i = 0; i < s.length; i++) o[NAME_AT + i] = s.charCodeAt(i); return o; };
const playing = (d) => { for (const p of PLAY) d[p.at] = p.start; return d; };
const init = () => withName(playing(P.blank(SIZE - P.size)), 'Init');
/** Is it a whole program of this editor? */
const fits = (d) => d.length === SIZE && !P.refuse(P.file(d));
const fromFile = (b, name) => { const d = playing(new Uint8Array(SIZE)); d.set(b); const n = b[12] * 25 + b[14]; if (b[12] < 16 && b[14] < 25) placeParam.set(d, n + 1); return withName(d, base(name)); };

// ------------------------------------------------------------------ messages
const layerOf = (f) => LAYERS.find((l) => l.suffix === f.suffix), CHOICE = ['type', 'model', 'variation'];
const choosePiano = (d, s, ch) => pick(ch, PIANO, rd(d, `type${s}`) * IN_TYPE + rd(d, `variation${s}`) * D.MODELS + rd(d, `model${s}`), IN_TYPE), chooseSample = (d, s, ch) => pick(ch, SAMPLE, rd(d, `sample${s}`), IN_LSB);
const message = (d, k, ch) => { const f = P.F[k]; return hasCc(f) ? [cc(ch, f.cc, D.ccOf(f, rd(d, k)))] : CHOICE.includes(f.plain) ? choosePiano(d, f.suffix, ch) : f.plain === 'sample' ? chooseSample(d, f.suffix, ch) : []; };
/** One setting: the focus moves to its layer first where it must. */
function change(d, k, ch) { const own = message(d, k, ch), l = layerOf(P.F[k]); if (!own.length || !l || rd(d, l.focus) === l.n) return own; P.write(d, l.focus, l.n); return [...message(d, l.focus, ch), ...own]; }
const LAST = ['pianoLayers', 'synthLayers', 'pianoFocus', 'synthFocus'], keysOf = (s) => Object.values(P.F).filter((f) => hasCc(f) && f.suffix === s && !LAST.includes(f.key)).map((f) => f.key), COMMON = keysOf('');
/** Every setting that has a message: all layers are on while they get their settings; then the layers and the focus of the program. */
function whole(d, ch) {
  const out = [], go = (k, v) => out.push(cc(ch, P.F[k].cc, D.ccOf(P.F[k], v))); go('pianoLayers', 3); go('synthLayers', 3);
  for (const l of LAYERS) { go(l.focus, l.n); out.push(...(l.of === 'piano' ? choosePiano : chooseSample)(d, l.suffix, ch), ...keysOf(l.suffix).flatMap((k) => message(d, k, ch))); }
  return [...out, ...[...COMMON, ...LAST].flatMap((k) => message(d, k, ch))];
}
const byCc = new Map(Object.values(P.F).filter((f) => hasCc(f) && !['PB', 'SB'].includes(f.suffix)).map((f) => [f.cc, f])), focusOf = (d, of) => LAYERS.find((l) => l.of === of && l.n === rd(d, l.focus));
/** The setting that a control change reaches now, or null. */
const fieldOf = (d, n) => { const f = byCc.get(n), l = f && layerOf(f); return l ? P.F[f.plain + focusOf(d, l.of).suffix] : f ?? null; };
/** A control change of the unit. */
function take(d, n, v) {
  const o = Uint8Array.from(d), play = PLAY.find((p) => p.cc === n), at = n === 0 ? MSB : n === 32 ? LSB : play?.at;
  if (at !== undefined) o[at] = play?.n ? (v * play.n) >> 7 : v; else { const f = fieldOf(d, n); if (!f) return null; P.write(o, f.key, D.valueOf(f, v)); if (SPLITTING.has(f.key)) settle(o); }
  return o.some((b, i) => b !== d[i]) ? o : null;
}
/** A program change of the unit: a program, a Live program, or a piano or a sample of the layer in focus, as the bank before it says. */
function chosen(d, n) {
  const o = Uint8Array.from(d), put = (l, set) => { for (const [k, v] of Object.entries(set)) P.write(o, k + l.suffix, v); P.write(o, `soundId${l.suffix}`, 0); return o; };
  if (d[MSB] === PIANO) return d[LSB] >= D.TYPES.length || n >= IN_TYPE ? null : put(focusOf(d, 'piano'), { type: d[LSB], variation: Math.floor(n / D.MODELS), model: n % D.MODELS });
  if (d[MSB] === SAMPLE) { const s = d[LSB] * IN_LSB + n; return n >= IN_LSB || s >= D.SAMPLES ? null : put(focusOf(d, 'synth'), { sample: s }); }
  const at = d[LSB] * IN_PROGRAM + n, place = d[MSB] === LIVES && !d[LSB] && n < LIVE ? PROGRAMS + 1 + n : d[MSB] === 0 && n < IN_PROGRAM && at < PROGRAMS ? at + 1 : 0; if (!place || place === placeParam.get(d)) return null; placeParam.set(o, place); return o;
}

// ------------------------------------------------------------------ the page
const plain = { section: 'common', noRandom: true, generator: false };
const placeParam = {
  ...plain, key: 'program', label: 'Program', group: G.about, control: 'list', offset: PLACE, bytes: 2, options: [[0, '-'], ...range(PROGRAMS).map((i) => [i + 1, placeOf(i)]), ...range(LIVE).map((i) => [PROGRAMS + i + 1, `Live ${i + 1}`])],
  get: (d) => d[PLACE] | (d[PLACE + 1] << 8), set: (d, v) => { d[PLACE] = v & 255; d[PLACE + 1] = v >> 8; }, send: (v, ctx) => recall(v, chOf(ctx)), help: 'Chooses it on the unit. The unit does not send its settings: this page keeps what it shows',
};
const playParams = PLAY.map((p) => ({ ...plain, key: p.key, label: p.label, group: 'Now playing', offset: p.at, help: `Control change ${p.cc}. Not part of a program`, ...(p.n ? { options: [[0, 'Off'], [1, 'On']], control: 'switch' } : { min: 0, max: 127, control: 'knob' }) }));
const played = new Map(PLAY.map((p) => [p.key, p]));
const FILES = programFiles({ P, NAME, live: 'np5l', nameOf, fromFile, label: (d) => { const n = placeParam.get(d); return n ? `Program ${placeOf(n - 1)}` : 'Program'; } });
const program = {
  key: 'program', page: 'Program', icon: '♫', label: 'Program', size: SIZE, cols: 3, needs: 'cc', init, name: nameOf, category: programCategory,
  nameField: { length: 16, get: nameOf, set: withName, help: 'The name of the file: the unit shows it as the name of the program.' },
  params: [...programParams(placeParam), ...playParams], sections: SECTIONS, layout: [{ group: G.about }, { group: 'Now playing' }, ...LAYOUT],
  note: 'The unit cannot be read. Its programs come as files of the sound manager: Open file.',
  sendParam: (p, _v, d, ctx) => { const ch = chOf(ctx), x = played.get(p.key), k = p.field ?? p.key; return x ? [cc(ch, x.cc, x.n ? d[x.at] * 127 : d[x.at])] : P.F[k] ? change(d, k, ch) : []; },
  receive: (raw, d, ctx) => { const s = raw[0] & 0xf0; return (raw[0] & 15) !== chOf(ctx) ? null : s === 0xb0 ? take(d, raw[1], raw[2]) : s === 0xc0 ? chosen(d, raw[1]) : null; },
  sendAll: { label: 'Send', title: 'Every setting that has a control change, to the program that plays now, with the pianos and the samples by number. Nothing is stored', memory: false, build: (d, ctx) => whole(d, chOf(ctx)) }, toSyx: null,
  actions: [...FILES.actions, { label: 'Init', title: 'A plain piano. Nothing is sent before you change something or press Send', run: (api) => api.setData(init()) }],
  multi: {
    tab: 'zones', label: 'Layers', count: LAYERS.length, section: (i) => LAYERS[i].suffix, partLabel: (i) => LAYERS[i].label,
    columns: [{ label: 'On', params: ['On'], role: 'on' }, { label: 'KB Split', params: ['KB Split'] }, { label: 'Octave', params: ['Octave Shift'] }, { label: 'Level', params: ['Level'] }],
    on: (i, d) => isOn(d, LAYERS[i]) === 1, note: 'All layers play on the MIDI channel of the unit. KB Split gives a layer the lower or the upper side of the keyboard.',
  },
  toCommon: (d) => programToCommon(d, nameOf(d)), fromCommon: (c, b) => programFromCommon(c, { base: b?.length === SIZE ? b : null, init, withName, fits }),
};

const words = (n, v) => { const f = byCc.get(n), p = PLAY.find((y) => y.cc === n); if (p) return p.label; if (!f) return null; const val = D.valueOf(f, v), q = program.params.find((y) => y.key === f.key); return q ? `${q.group.replace(/^(Piano|Synth) A/, '$1')} ${q.label}: ${q.options ? q.options.find(([o]) => o === val)?.[1] ?? val : q.format?.(val) ?? val}` : null; };
const MENU = 'Shift + MIDI (Program Select 3)';
export default {
  id: 'clavia-nordpiano5', name: NAME, sysex: null, noSysex: true, identity: false, sds: false, deviceId: false, minGap: 2, gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 300 : 0), isOwn: () => false, recognise: () => false,
  link: () => ({ key: 'midi', label: 'MIDI or USB', short: 'MIDI', can: ['cc', 'notes', 'pc', 'bend', 'touch', 'pressure'], note: 'The unit takes and sends its settings as control changes on both connections. Its programs are files.' }),
  linkNeeds: { sysex: 'System Exclusive for its sounds: the unit has none', reply: 'messages that ask for its memories: the unit has none' },
  objects: [program], readFile: FILES.readFile,
  simulate: (o = {}) => { const ctx = { channel: o.channel ?? 0 }, state = { data: init(), sysex: 0 }; return { state, handle(b) { if (b[0] === 0xf0) state.sysex++; state.data = program.receive(b, state.data, ctx) ?? state.data; return []; } }; },
  describe: (raw) => ((raw?.[0] & 0xf0) === 0xb0 ? words(raw[1], raw[2]) : null),
  unitSetup: [
    { name: 'MIDI Channel', value: 'The channel chosen here', where: MENU, need: 'everything here.', required: true }, { name: 'MIDI Control Change', value: 'Send & Receive', where: MENU, need: 'every setting, both ways.', required: true },
    { name: 'MIDI Program Change', value: 'Send & Receive', where: MENU, need: 'choosing programs, pianos and samples.' },
  ],
  coverage: 'Every value of a program, from and to the files of the sound manager (OS 1.3x). Live, both ways: every setting that has a control change, for all four layers, and the pianos and the samples by number. Programs and Live programs by number. Not by MIDI: reading and storing. Not covered: the System, Sound and MIDI menus.',
  midiNotes: [
    'The unit has no System Exclusive for its sounds. Its programs go to a computer only through the maker\'s sound manager.', 'A control change reaches the layer in focus. The editor moves the focus before a setting of another layer: control change 37 for the pianos, 57 for the synths (0 is A, 127 is B).',
    'The manual calls 37 and 57 "Layer B On/Off". In the program of the unit 33 and 42 switch both layers (0 none, 43 A, 85 B, 127 both), and 37 and 57 move the focus.', 'Send switches all four layers on for a moment, so that all of them take their settings, and then back.',
    'The manual does not list control changes 2 (Live Mode), 12 (Transpose), 41 (Mono), 56 (Dyn Comp), 75, 76, 78 and 79 (Vibrato), 80 (Voice Mode) and 81 (Glide Rate). It names 74 for Vibrato, but the program of the unit has nothing there.',
    'Programs: bank MSB 0, bank LSB 0 to 3 with 125 programs each. Bank MSB 3 chooses a piano: the bank LSB is the type, then 20 models for each of 4 variations. Bank MSB 4 chooses a sample, 100 to a bank LSB. Bank MSB 6: Live 1 to 5.',
    'Delay Rate is control change 94, in 128 steps: a program has 16384.',
  ],
  _test: { init, recall, whole, change, take, nameOf, withName, fits, fromFile, programFile: FILES.file, SIZE, PLACE, BODY },
};
