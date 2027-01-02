// Nord Grand 2: control changes, and its program files (.ng2p). The unit has no System Exclusive for its sounds: its settings are control changes and NRPNs,
// both ways, for the layer that has the focus, and its programs are files of its sound manager, read and written here completely.
// Files: clavia-nord-cbin.js, clavia-nord-files.js; values: clavia-nordgrand2-data.js; controls: clavia-nordgrand2-params.js; evidence: docs/devices/clavia-nordgrand2.md.
import * as D from './clavia-nordgrand2-data.js';
import { BODY, base } from './clavia-nord-cbin.js';
import { programFiles } from './clavia-nord-files.js';
import { range, hasCc } from './clavia-nord-controls.js';
import { programParams, SECTIONS, LAYOUT, G, isOn, shares } from './clavia-nordgrand2-params.js';
import { programToCommon, programFromCommon, programCategory } from './clavia-nordgrand2-translate.js';

const { P, LAYERS } = D, NAME = 'Nord Grand 2', LIVE = 6, PROGRAMS = 576, LETTERS = 32, NAME_AT = P.size, PLACE = NAME_AT + LETTERS, MSB = PLACE + 2, LSB = PLACE + 3, EXTRA = PLACE + 4;
/** 16 banks of 6 pages of 6; one bank of MIDI holds three of them. */
const IN_BANK = 36, IN_PROGRAM = 108, SAMPLE = 388, PIANO = [288, 289, 290];
export const placeOf = (i) => `${String.fromCharCode(65 + Math.floor(i / IN_BANK))}:${(Math.floor(i / 6) % 6) + 1}${(i % 6) + 1}`;
const rd = (d, k) => P.read(d, k), chOf = (ctx) => (ctx?.channel ?? 0) & 15, cc = (ch, n, v) => [0xb0 | ch, n, v], pick = (ch, msb, lsb, n) => [cc(ch, 0, msb), cc(ch, 32, lsb), [0xc0 | ch, n]];
/** From 256 on a number is an NRPN: four control changes, the value in 14 bits. */
const put = (ch, n, v) => (n < 256 ? [cc(ch, n, v)] : [cc(ch, 99, n >> 7), cc(ch, 98, n & 127), cc(ch, 6, v >> 7), cc(ch, 38, v & 127)]);
/** 1 to 576: programs; 577 to 582: Live 1 to 6; 0: none chosen here. */
const recall = (n, ch) => (n < 1 || n > PROGRAMS + LIVE ? [] : n > PROGRAMS ? pick(ch, 1, 0, n - PROGRAMS - 1) : pick(ch, 0, Math.floor((n - 1) / IN_PROGRAM), (n - 1) % IN_PROGRAM));
/** Not in a program: what is played now. */
const PLAY = [[7, 'volume', 'Volume', 127], [10, 'pan', 'Pan', 64], [1, 'wheel', 'Modulation Wheel', 0], [11, 'expression', 'Control Pedal', 0], [4, 'swell', 'Swell', 100], [15, 'vibPedal', 'Vibrato Amount Pedal', 0, 2], [16, 'vibSwitch', 'Vibrato Switch', 0, 2], [64, 'sustain', 'Sustain Pedal', 0], [66, 'sostenuto', 'Sostenuto Pedal', 0], [67, 'soft', 'Soft Pedal', 0]].map(([n, key, label, start, steps], i) => ({ cc: n, key, label, start, n: steps ?? 0, at: EXTRA + i }));
const SIZE = EXTRA + PLAY.length;

const nameOf = (d) => { let s = ''; for (let i = NAME_AT; i < PLACE && d[i]; i++) s += String.fromCharCode(d[i]); return s; };
const withName = (d, t) => { const o = Uint8Array.from(d), s = String(t).replace(/[^ -~]/g, '').slice(0, 16); o.fill(0, NAME_AT, PLACE); for (let i = 0; i < s.length; i++) o[NAME_AT + i] = s.charCodeAt(i); return o; };
const playing = (d) => { for (const p of PLAY) d[p.at] = p.start; return d; };
const init = () => withName(playing(P.blank(SIZE - P.size)), 'Init');
/** Is it a whole program of this editor? */
const fits = (d) => d.length === SIZE && !P.refuse(P.file(d));
const fromFile = (b, name) => { const d = playing(new Uint8Array(SIZE)); d.set(b); const n = b[12] * IN_BANK + b[14]; if (b[12] < 16 && b[14] < IN_BANK) placeParam.set(d, n + 1); return withName(d, base(name)); };

// ------------------------------------------------------------------ messages
const layerOf = (f) => LAYERS.find((l) => l.suffix === f.suffix), EFFECT = /^(fx1|fx2|mono|eq|del|amp|drive|alt|comp|wet)/, isEffect = (f) => !!f.suffix && EFFECT.test(f.plain);
const message = (d, k, ch) => { const f = P.F[k]; return hasCc(f) ? put(ch, f.cc, f.cc === SAMPLE ? rd(d, k) : D.ccOf(f, rd(d, k))) : []; };
/** One setting: the focus moves to its layer first where it must. A level has a control change for each layer. */
function change(d, k, ch) {
  const f = P.F[k], own = message(d, k, ch), l = layerOf(f), out = [], go = (key, v) => { if (rd(d, key) !== v) { P.write(d, key, v); out.push(...message(d, key, ch)); } };
  if (!own.length || !l || f.plain === 'level') return own; go(l.focus, l.n); if (isEffect(f)) go('fxFocus', l.fx); return [...out, ...own];
}
const SHARED = ['eqGlobal', 'delGlobal', 'compGlobal'], LAST = ['pianoFocus', 'synthFocus', 'fxFocus', ...SHARED, 'verbSend', 'pianoLayers', 'synthLayers'], keysOf = (s) => Object.values(P.F).filter((f) => hasCc(f) && f.suffix === s && !LAST.includes(f.key)).map((f) => f.key), COMMON = keysOf('');
/** Every setting that has a message: all layers are on, each with effects of its own, while they get their settings; then the program's own layers and focus. */
function whole(d, ch) {
  const out = [], go = (k, v) => out.push(cc(ch, P.F[k].cc, D.ccOf(P.F[k], v))); go('pianoLayers', 3); go('synthLayers', 3); for (const k of SHARED) go(k, 0); go('verbSend', 1);
  for (const l of LAYERS) { go(l.focus, l.n); go('fxFocus', l.fx); out.push(...keysOf(l.suffix).flatMap((k) => message(d, k, ch))); }
  return [...out, ...[...COMMON, ...LAST].flatMap((k) => message(d, k, ch))];
}
const byCc = new Map(); for (const f of Object.values(P.F)) if (hasCc(f) && !byCc.has(f.cc)) byCc.set(f.cc, f);
const focusOf = (d, of) => LAYERS.find((l) => l.of === of && l.n === rd(d, l.focus)), FX_OF = ['piano', 'synth'];
/** The setting that a number reaches now, or null. */
function fieldOf(d, n) { const f = byCc.get(n); if (!f) return null; const l = layerOf(f); return !l || f.plain === 'level' ? f : P.F[f.plain + focusOf(d, isEffect(f) ? FX_OF[rd(d, 'fxFocus')] : l.of).suffix]; }
/** One value of the unit, for what is in focus. */
function take(d, n, v) {
  const p = PLAY.find((x) => x.cc === n), at = n === 0 ? MSB : n === 32 ? LSB : p?.at, o = Uint8Array.from(d);
  if (at !== undefined) o[at] = p?.n ? v >> 6 : v; else {
    const f = fieldOf(d, n); if (!f) return null; const now = n === SAMPLE ? v : D.valueOf(f, Math.min(127, v)); for (const s of f.suffix ? shares(d, f) : ['']) P.write(o, f.plain + s, now); if (n === SAMPLE || PIANO.includes(n)) P.write(o, `soundId${f.suffix}`, 0);
  }
  return o.some((b, i) => b !== d[i]) ? o : null;
}
const placeOfPc = (d, n) => (d[MSB] === 1 && !d[LSB] && n < LIVE ? PROGRAMS + 1 + n : d[MSB] === 0 && d[LSB] < 6 && n < IN_PROGRAM && d[LSB] * IN_PROGRAM + n < PROGRAMS ? d[LSB] * IN_PROGRAM + n + 1 : 0);
/** Follows what the unit sends; it keeps the number of an NRPN between its messages. */
function follower() {
  let hi = 127, lo = 127, top = 0;
  return (raw, d, ctx) => {
    const s = raw[0] & 0xf0, [, n, v] = raw; if ((raw[0] & 15) !== chOf(ctx) || (s !== 0xb0 && s !== 0xc0)) return null;
    if (s === 0xc0) { const p = placeOfPc(d, n); if (!p || p === placeParam.get(d)) return null; const o = Uint8Array.from(d); placeParam.set(o, p); return o; }
    if (n === 99) { hi = v; top = 0; return null; } if (n === 98) { lo = v; return null; } if (n === 6) { top = v; return null; } return n === 38 ? take(d, hi * 128 + lo, top * 128 + v) : take(d, n, v);
  };
}

// ------------------------------------------------------------------ the page
const plain = { section: 'common', noRandom: true, generator: false };
const placeParam = {
  ...plain, key: 'program', label: 'Program', group: G.about, control: 'list', offset: PLACE, bytes: 2, options: [[0, '-'], ...range(PROGRAMS).map((i) => [i + 1, placeOf(i)]), ...range(LIVE).map((i) => [PROGRAMS + i + 1, `Live ${i + 1}`])],
  get: (d) => d[PLACE] | (d[PLACE + 1] << 8), set: (d, v) => { d[PLACE] = v & 255; d[PLACE + 1] = v >> 8; }, send: (v, ctx) => recall(v, chOf(ctx)), help: 'Chooses it on the unit. The unit does not send its settings: this page keeps what it shows',
};
const playParams = PLAY.map((p) => ({ ...plain, key: p.key, label: p.label, group: 'Now playing', offset: p.at, help: `Control change ${p.cc}. Not part of a program`, ...(p.n ? { options: [[0, 'Off'], [1, 'On']], control: 'switch' } : { min: 0, max: 127, control: 'knob' }) }));
const played = new Map(PLAY.map((p) => [p.key, p]));
const FILES = programFiles({ P, NAME, live: 'ng2l', nameOf, fromFile, label: (d) => { const n = placeParam.get(d); return n ? `Program ${placeOf(n - 1)}` : 'Program'; } });
const program = {
  key: 'program', page: 'Program', icon: '♫', label: 'Program', size: SIZE, cols: 3, needs: 'cc', init, name: nameOf, category: programCategory,
  nameField: { length: 16, get: nameOf, set: withName, help: 'The name of the file: the unit shows it as the name of the program.' },
  params: [...programParams(placeParam), ...playParams], sections: SECTIONS, layout: [{ group: G.about }, { group: 'Now playing' }, ...LAYOUT],
  note: 'The unit cannot be read. Its programs come as files of the sound manager: Open file.',
  sendParam: (p, _v, d, ctx) => { const ch = chOf(ctx), x = played.get(p.key), k = p.field ?? p.key.replace(/^sampleFrom/, 'sample'); return x ? [cc(ch, x.cc, x.n ? d[x.at] * 127 : d[x.at])] : P.F[k] ? change(d, k, ch) : []; },
  receive: follower(),
  sendAll: { label: 'Send', title: 'Every setting that has a control change, to the program that plays now, with the pianos and the samples by number. Nothing is stored', memory: false, build: (d, ctx) => whole(d, chOf(ctx)) }, toSyx: null,
  actions: [...FILES.actions, { label: 'Init', title: 'A plain piano. Nothing is sent before you change something or press Send', run: (api) => api.setData(init()) }],
  multi: {
    tab: 'zones', label: 'Layers', count: LAYERS.length, section: (i) => LAYERS[i].suffix, partLabel: (i) => LAYERS[i].label,
    columns: [{ label: 'On', params: ['On'], role: 'on' }, { label: 'KB Zone', params: ['KB Zone'] }, { label: 'Octave', params: ['Octave Shift'] }, { label: 'Level', params: ['Level'] }],
    on: (i, d) => isOn(d, LAYERS[i]) === 1, note: 'All layers play on the MIDI channel of the unit. With Keyboard Split on, KB Zone gives a layer the lower or the upper side of the keyboard.',
  },
  toCommon: (d) => programToCommon(d, nameOf(d)), fromCommon: (c, b) => programFromCommon(c, { base: b?.length === SIZE ? b : null, init, withName, fits }),
};

const words = (n, v) => { const f = byCc.get(n), p = PLAY.find((y) => y.cc === n); if (p) return p.label; if (!f) return null; const val = D.valueOf(f, v), q = program.params.find((y) => y.key === f.key), group = q?.group.replace(f.plain === 'level' ? /^$/ : isEffect(f) ? /^Piano A / : /^(Piano|Synth) A/, isEffect(f) ? '' : '$1'); return q ? `${group} ${q.label}: ${q.options ? q.options.find(([o]) => o === val)?.[1] ?? val : q.format?.(val) ?? val}` : null; };
const MENU = 'Shift + MIDI (Program 4)';
export default {
  id: 'clavia-nordgrand2', name: NAME, sysex: null, noSysex: true, identity: false, sds: false, deviceId: false, minGap: 2, gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 300 : 0), isOwn: () => false, recognise: () => false,
  link: () => ({ key: 'midi', label: 'MIDI or USB', short: 'MIDI', can: ['cc', 'notes', 'pc', 'bend', 'touch', 'pressure'], note: 'The unit takes and sends its settings as control changes on both connections. Its programs are files.' }),
  linkNeeds: { sysex: 'System Exclusive for its sounds: the unit has none', reply: 'messages that ask for its memories: the unit has none' },
  objects: [program], readFile: FILES.readFile,
  simulate: (o = {}) => { const ctx = { channel: o.channel ?? 0 }, state = { data: init(), sysex: 0 }, follow = follower(); return { state, handle(b) { if (b[0] === 0xf0) state.sysex++; state.data = follow(b, state.data, ctx) ?? state.data; return []; } }; },
  describe: (raw) => ((raw?.[0] & 0xf0) === 0xb0 ? words(raw[1], raw[2]) : null),
  unitSetup: [
    { name: 'MIDI Channel', value: 'The channel chosen here', where: MENU, need: 'everything here.', required: true }, { name: 'Control Change Mode', value: 'Send & Receive', where: MENU, need: 'every setting, both ways.', required: true },
    { name: 'Program Change Mode', value: 'Send & Receive', where: MENU, need: 'choosing programs.' },
  ],
  coverage: 'Every value of a program, from and to the files of the sound manager (OS 1.2x). Live, both ways: every setting that has a control change or an NRPN, for all four layers and their effects, with the pianos and the samples by number. Programs and Live programs by number. Not by MIDI: reading and storing, the split, the zones, transpose. Not covered: the System, Sound, MIDI and Pedal menus.',
  midiNotes: [
    'The unit has no System Exclusive for its sounds. Its programs go to a computer only through the maker\'s sound manager.', 'A control change reaches the layer in focus, and an effect the layer that FX Focus shows. The editor moves the focus before a setting of another layer: control change 109 for the pianos, 115 for the synths, 31 for the effects.',
    'The levels need no focus: 34 and 56 for Piano A and B, 43 and 57 for Synth A and B.', 'Send switches all four layers on for a moment, so that all of them take their settings, and then back.',
    'The program of the unit takes Reverb Layer Send on control change 30 and Amp Alt Tone on 111. The manual gives 112 and 119. The manual does not list 49 (Vibrato Button).',
    'A piano is three NRPNs: 2:32 the type, 2:33 the model, 2:34 the variation. A sample is NRPN 3:4, in 14 bits.', 'Programs: bank MSB 0, bank LSB 0 to 5 with 108 programs each. Bank MSB 1: Live 1 to 6.', 'Delay Rate is control change 94, in 128 steps: a program has 16384.',
  ],
  _test: { init, recall, whole, change, take, follower, nameOf, withName, fits, fromFile, programFile: FILES.file, SIZE, PLACE, BODY },
};
