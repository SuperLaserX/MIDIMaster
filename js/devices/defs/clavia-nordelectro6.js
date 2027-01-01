// Clavia Nord Electro 6 (6D 61, 6D 73, 6 HP), OS 2.6x. The unit has no System Exclusive for its sounds: its settings are control changes on its
// Global Channel, both ways, and its programs are files (.ne6p) of its sound manager, read and written here completely. Files: clavia-nord-cbin.js,
// clavia-nord-files.js; values: clavia-nordelectro6-data.js; controls: clavia-nordelectro6-params.js; evidence: docs/devices/clavia-nordelectro6.md.
import * as D from './clavia-nordelectro6-data.js';
import { BODY, base } from './clavia-nord-cbin.js';
import { programFiles } from './clavia-nord-files.js';
import { range, hasCc } from './clavia-nord-controls.js';
import { program as programParams, SECTIONS, LAYOUT, GROUP_INFO, PARTS, G, isDual } from './clavia-nordelectro6-params.js';
import { programToCommon, programFromCommon, programCategory } from './clavia-nordelectro6-translate.js';

const { P, HANDS } = D, NAME = 'Nord Electro 6', chOf = (ctx) => (ctx?.channel ?? 0) & 15, rd = (d, k) => P.read(d, k);
const LIVE = 8, PROGRAMS = 416, LETTERS = 32, NAME_AT = P.size, PLACE = NAME_AT + LETTERS, MSB = PLACE + 2, LSB = PLACE + 3, EXTRA = PLACE + 4;
/** Programs as the display writes them: bank A to Z, then page 1 to 4 and program 1 to 4. */
export const placeOf = (i) => `${String.fromCharCode(65 + (i >> 4))}:${((i >> 2) & 3) + 1}${(i & 3) + 1}`;
/** Not in a program: what is played now. */
const PLAY = [[2, 'live', 'Live Mode', 0, 2], [41, 'mono', 'Mono', 0, 2], [7, 'volume', 'Volume', 127], [10, 'pan', 'Pan', 64], [11, 'pedal', 'Control Pedal', 0], [4, 'swell', 'Swell', 127], [64, 'sustain', 'Sustain Pedal', 0], [66, 'sostenuto', 'Sostenuto Pedal', 0], [67, 'soft', 'Soft Pedal', 0]].map(([cc, key, label, start, n], i) => ({ cc, key, label, start, n: n ?? 0, at: EXTRA + i }));
const SIZE = EXTRA + PLAY.length;

const nameOf = (d) => { let s = ''; for (let i = NAME_AT; i < PLACE && d[i]; i++) s += String.fromCharCode(d[i]); return s; };
const withName = (d, t) => { const o = Uint8Array.from(d), s = String(t).replace(/[^ -~]/g, '').slice(0, 16); o.fill(0, NAME_AT, PLACE); for (let i = 0; i < s.length; i++) o[NAME_AT + i] = s.charCodeAt(i); return o; };
const playing = (d) => { for (const p of PLAY) d[p.at] = p.start; return d; };
const init = () => { const d = playing(P.blank(SIZE - P.size)); P.write(d, 'organOn', 1); for (const s of HANDS) for (const x of ['I', 'II']) for (let n = 4; n < 10; n++) P.write(d, `bar${n}${x}${s}`, 0); return withName(d, 'Init'); };
/** Is it a whole program of this editor? */
const fits = (d) => d.length === SIZE && !P.refuse(P.file(d));
const fromFile = (b, name) => { const d = playing(new Uint8Array(SIZE)); d.set(b); const n = b[12] * 16 + b[14]; if (b[12] < 26 && b[14] < 16) placeParam.set(d, n + 1); return withName(d, base(name)); };

// ------------------------------------------------------------------ messages
const cc = (ch, n, v) => [0xb0 | ch, n, v], pick = (ch, msb, n, per) => [cc(ch, 0, msb), cc(ch, 32, Math.floor(n / per)), [0xc0 | ch, n % per]];
/** Pianos: 6 types of 80 places, 4 variations of 20 models. Samples: 4 times 100 places. The program of the unit divides them like this. */
const PIANO = 3, SAMPLE = 4, IN_TYPE = 80, IN_LSB = 100, LIVES = 6;
const choosePiano = (d, ch) => pick(ch, PIANO, rd(d, 'type') * IN_TYPE + rd(d, 'variation') * D.PIANO_MODELS + rd(d, 'model'), IN_TYPE), chooseSample = (d, ch) => pick(ch, SAMPLE, rd(d, 'sample'), IN_LSB);
const message = (d, k, ch) => { const f = P.F[k]; return hasCc(f) ? [cc(ch, f.cc, D.ccOf(f, rd(d, k)))] : ['type', 'model', 'variation'].includes(k) ? choosePiano(d, ch) : k === 'sample' ? chooseSample(d, ch) : []; };
/** The manual of a setting comes into focus first: control changes reach the manual in focus. Nothing for a lower manual without Dual Organ. */
function change(d, k, ch) {
  const f = P.F[k], own = message(d, k, ch), i = f.suffix ? HANDS.indexOf(f.suffix.at(-1)) : -1; if (i < 0 || !own.length) return own; if (i && !isDual(d)) return [];
  const set = f.suffix.length > 1 && rd(d, `preset${HANDS[i]}`) !== f.suffix.length - 2 ? [] : own; if (!set.length || rd(d, 'focus') === i) return set;
  P.write(d, 'focus', i); return [...message(d, 'focus', ch), ...set];
}
const FIRST = ['split', 'splitAt', 'splitWidth'], keysOf = (test) => Object.values(P.F).filter((f) => hasCc(f) && test(f)).map((f) => f.key), COMMON = keysOf((f) => !f.suffix && f.key !== 'focus' && !FIRST.includes(f.key)), BAR = keysOf((f) => f.suffix === 'IU').map((k) => k.slice(0, -2));
/** Every setting that has a message: the split, the piano and the sample, both manuals with both sets of drawbars, then the rest. */
function whole(d, ch) {
  const out = [...FIRST.flatMap((k) => message(d, k, ch)), ...choosePiano(d, ch), ...chooseSample(d, ch)], put = (k, v) => out.push(cc(ch, P.F[k].cc, D.ccOf(P.F[k], v))), now = isDual(d) ? rd(d, 'focus') : 0;
  for (const i of isDual(d) ? [1 - now, now] : [0]) {
    const s = HANDS[i], set = rd(d, `preset${s}`); put('focus', i); out.push(...message(d, `organOct${s}`, ch));
    for (const x of [1 - set, set]) { put(`preset${s}`, x); out.push(...BAR.flatMap((k) => message(d, k + 'I'.repeat(x + 1) + s, ch))); }
  }
  return [...out, ...COMMON.flatMap((k) => message(d, k, ch))];
}
const byCc = new Map(Object.values(P.F).filter((f) => hasCc(f) && !f.suffix.endsWith('L') && !f.suffix.startsWith('II')).map((f) => [f.cc, f]));
const keyFor = (d, f) => { if (!f.suffix) return f.key; const s = HANDS[rd(d, 'focus')]; return f.plain + (f.suffix.length > 1 ? 'I'.repeat(rd(d, `preset${s}`) + 1) : '') + s; };
/** A control change of the unit, for the manual in focus. */
function take(d, n, v) {
  const f = byCc.get(n), o = Uint8Array.from(d), play = PLAY.find((p) => p.cc === n);
  if (play) o[play.at] = play.n ? (v * play.n) >> 7 : v; else if (n === 0) o[MSB] = v; else if (n === 32) o[LSB] = v; else if (!f) return null;
  else { const p = program.params.find((x) => x.key === keyFor(d, f)); p.set(o, D.valueOf(f, v)); }
  return o.some((b, i) => b !== d[i]) ? o : null;
}
/** 1 to 416: programs; 417 to 424: Live A:1 to B:4; 0: none chosen here. */
const recall = (n, ch) => (n < 1 || n > PROGRAMS + LIVE ? [] : n > PROGRAMS ? pick(ch, LIVES, n - PROGRAMS - 1, 128) : pick(ch, 0, n - 1, 128));
/** A program change of the unit: a program, a Live program, a piano or a sample, as the bank before it says. */
function chosen(d, n) {
  const o = Uint8Array.from(d), at = d[LSB] * 128 + n;
  if (d[MSB] === PIANO) { if (d[LSB] >= D.PIANOS.length || n >= IN_TYPE) return null; P.write(o, 'type', d[LSB]); P.write(o, 'variation', Math.floor(n / D.PIANO_MODELS)); P.write(o, 'model', n % D.PIANO_MODELS); P.write(o, 'pianoId', 0); return o; }
  if (d[MSB] === SAMPLE) { const s = d[LSB] * IN_LSB + n; if (n >= IN_LSB || s >= D.SAMPLES) return null; P.write(o, 'sample', s); P.write(o, 'sampleId', 0); return o; }
  const place = d[MSB] === LIVES && at < LIVE ? PROGRAMS + 1 + at : d[MSB] === 0 && at < PROGRAMS ? at + 1 : 0; if (!place || place === placeParam.get(d)) return null; placeParam.set(o, place); return o;
}

// ------------------------------------------------------------------ the page
const plain = { section: 'common', noRandom: true, generator: false };
const placeParam = {
  ...plain, key: 'program', label: 'Program', group: G.about, control: 'list', offset: PLACE, bytes: 2, options: [[0, '-'], ...range(PROGRAMS).map((i) => [i + 1, placeOf(i)]), ...range(LIVE).map((i) => [PROGRAMS + i + 1, `Live ${'AB'[i >> 2]}:${(i & 3) + 1}`])],
  get: (d) => d[PLACE] | (d[PLACE + 1] << 8), set: (d, v) => { d[PLACE] = v & 255; d[PLACE + 1] = v >> 8; }, send: (v, ctx) => recall(v, chOf(ctx)), help: 'Chooses it on the unit. The unit does not send its settings: this page keeps what it shows',
};
const playParams = PLAY.map((p) => ({ ...plain, key: p.key, label: p.label, group: 'Now playing', offset: p.at, help: `Control change ${p.cc}. Not part of a program`, ...(p.n ? { options: [[0, 'Off'], [1, 'On']], control: 'switch' } : { min: 0, max: 127, control: 'knob' }) }));
const played = new Map(PLAY.map((p) => [p.key, p]));
const FILES = programFiles({ P, NAME, live: 'ne6l', nameOf, fromFile, label: (d) => { const n = placeParam.get(d); return n ? `Program ${placeOf(n - 1)}` : 'Program'; } });
export const programFile = FILES.file;
const program = {
  key: 'program', page: 'Program', icon: '♫', label: 'Program', size: SIZE, cols: 3, needs: 'cc', init, name: nameOf, category: programCategory,
  nameField: { length: 16, get: nameOf, set: withName, help: 'The name of the file: the unit shows it as the name of the program.' },
  params: [...programParams(placeParam), ...playParams], sections: SECTIONS, layout: [{ group: G.about }, { group: 'Now playing' }, ...LAYOUT.filter((x) => x.group !== G.about)], groupInfo: GROUP_INFO,
  note: 'The unit cannot be read. Its programs come as files of the sound manager: Open file.',
  sendParam: (p, _v, d, ctx) => {
    const ch = chOf(ctx), x = played.get(p.key); if (x) return [cc(ch, x.cc, x.n ? d[x.at] * 127 : d[x.at])]; if (!P.F[p.key]) return [];
    return p.key === 'split' ? [...message(d, 'split', ch), ...(isDual(d) ? message(d, 'focus', ch) : [])] : change(d, p.key, ch);
  },
  receive: (raw, d, ctx) => { const s = raw[0] & 0xf0; return (raw[0] & 15) !== chOf(ctx) ? null : s === 0xb0 ? take(d, raw[1], raw[2]) : s === 0xc0 ? chosen(d, raw[1]) : null; },
  sendAll: { label: 'Send', title: 'Every setting that has a control change, to the program that plays now, with the piano and the sample by number. Nothing is stored', memory: false, build: (d, ctx) => whole(d, chOf(ctx)) }, toSyx: null,
  actions: [...FILES.actions, { label: 'Init', title: 'A plain organ. Nothing is sent before you change something or press Send', run: (api) => api.setData(init()) }],
  multi: {
    tab: 'zones', label: 'Sections and zones', count: PARTS.length, section: (i) => PARTS[i].key, partLabel: (i) => PARTS[i].label,
    columns: [{ label: 'On', params: ['On'], role: 'on' }, { label: 'KB Zone', params: ['KB Zone'] }, { label: 'Octave', params: ['Octave Shift'] }, { label: 'Level', params: ['Level'] }],
    on: (i, d) => (PARTS[i].on ? rd(d, PARTS[i].on) === 1 : isDual(d) && rd(d, 'organOn') === 1), note: 'All sections play on the Global Channel. With External keyboard to Lo, a second keyboard plays the Lo side on the channel External Kbd of the System menu.',
  },
  toCommon: (d) => programToCommon(d, nameOf(d)), fromCommon: (c, b) => programFromCommon(c, { base: b?.length === SIZE ? b : null, init, withName, fits }),
};

const words = (n, v) => { const f = byCc.get(n), p = PLAY.find((y) => y.cc === n); if (p) return p.label; if (!f) return null; const val = D.valueOf(f, v), q = program.params.find((y) => y.key === f.key); return q ? `${q.group} ${q.label}: ${q.options ? q.options.find(([o]) => o === val)?.[1] ?? val : q.format?.(val) ?? val}` : null; };
const MENU = 'SHIFT + SYSTEM (Program 1)';
export default {
  id: 'clavia-nordelectro6', name: NAME, sysex: null, noSysex: true, identity: false, sds: false, deviceId: false, minGap: 2, gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 300 : 0), isOwn: () => false, recognise: () => false,
  link: () => ({ key: 'midi', label: 'MIDI or USB', short: 'MIDI', can: ['cc', 'notes', 'pc', 'bend', 'touch', 'pressure'], note: 'The unit takes and sends its settings as control changes on both connections. Its programs are files.' }),
  linkNeeds: { sysex: 'System Exclusive for its sounds: the unit has none', reply: 'messages that ask for its memories: the unit has none' },
  objects: [program], readFile: FILES.readFile,
  simulate: (o = {}) => { const ctx = { channel: o.channel ?? 0 }, state = { data: init(), sysex: 0 }; return { state, handle(b) { if (b[0] === 0xf0) state.sysex++; state.data = program.receive(b, state.data, ctx) ?? state.data; return []; } }; },
  describe: (raw) => ((raw?.[0] & 0xf0) === 0xb0 ? words(raw[1], raw[2]) : null),
  unitSetup: [
    { name: 'Channel: Global', value: 'The channel chosen here', where: MENU, need: 'everything here.', required: true }, { name: 'CC (Control Change)', value: 'Send & Receive', where: MENU, need: 'every setting, both ways.', required: true },
    { name: 'PC (Program Change)', value: 'Send & Receive', where: MENU, need: 'choosing programs, pianos and samples.' },
  ],
  coverage: 'Every value of a program, from and to the files of the sound manager (OS 2.6x). Live, both ways: every setting that has a control change, and the piano and the sample by number. Programs and Live programs by number. Not by MIDI: reading and storing, zones, transpose. Not covered: the System and Sound menus.',
  midiNotes: [
    'The unit has no System Exclusive for its sounds. Its programs go to a computer only through the maker\'s sound manager.', 'A control change on the Global Channel reaches the organ manual in focus. Control change 8 changes the focus: the editor sends it before a setting of the other manual.',
    'The manual does not list control changes 2 (Live Mode), 5 and 6 (split position and width), 31 (Manual Organ), 41 (Mono), 51 (Kbd Touch) and 52 (String Res / Soft Release).', 'The manual lists 36, 37 and 38 for the piano, but the program of the unit does not have them. A program change with bank MSB 3 chooses the piano.',
    'Delay Rate is control change 94, in 128 steps: a program has 16384.',
  ],
  _test: { init, recall, whole, change, take, nameOf, withName, fits, fromFile, SIZE, PLACE, BODY, COMMON, BAR },
};
