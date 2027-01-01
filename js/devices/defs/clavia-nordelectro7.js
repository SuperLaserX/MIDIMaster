// Clavia Nord Electro 7 (61, 73, HP), OS 1.4x. The unit has no System Exclusive for its sounds: its settings are control changes and NRPNs on its
// Global Channel, both ways, and its programs are files (.ne7p) of its sound manager, read and written here completely. Files: clavia-nord-cbin.js,
// clavia-nord-files.js; values: clavia-nordelectro7-data.js; controls: clavia-nordelectro7-params.js; evidence: docs/devices/clavia-nordelectro7.md.
import * as D from './clavia-nordelectro7-data.js';
import { BODY, base } from './clavia-nord-cbin.js';
import { programFiles } from './clavia-nord-files.js';
import { range, hasCc } from './clavia-nord-controls.js';
import { program as programParams, SECTIONS, LAYOUT, GROUP_INFO, PARTS, G, FM, shares, vibOf } from './clavia-nordelectro7-params.js';
import { programToCommon, programFromCommon, programCategory } from './clavia-nordelectro7-translate.js';

const { P, CHAINS } = D, NAME = 'Nord Electro 7', chOf = (ctx) => (ctx?.channel ?? 0) & 15, rd = (d, k) => P.read(d, k);
const LIVE = 5, PROGRAMS = 500, LETTERS = 32, NAME_AT = P.size, PLACE = NAME_AT + LETTERS, MSB = PLACE + 2, LSB = PLACE + 3, EXTRA = PLACE + 4;
/** Programs as the display writes them: bank A to T, then page 1 to 5 and program 1 to 5. */
export const placeOf = (i) => `${String.fromCharCode(65 + Math.floor(i / 25))}:${(Math.floor(i / 5) % 5) + 1}${(i % 5) + 1}`;
/** Not in a program: what is played now. From 256 on: NRPN. */
const PLAY = [[7, 'volume', 'Volume', 127], [10, 'pan', 'Pan', 64], [1, 'wheel', 'Modulation Wheel', 0], [11, 'pedal', 'Expression Pedal', 127], [4, 'swell', 'Swell', 127], [64, 'sustainPedal', 'Sustain Pedal', 0], [66, 'sostenuto', 'Sostenuto Pedal', 0], [67, 'soft', 'Soft Pedal', 0], [15, 'vibButton', 'Synth Vibrato Button', 0], [281, 'fxBypass', 'FX Bypass', 0, ['Off', 'On']], [73, 'envFocus', 'Envelope Focus', 0, ['Amp / Body', 'Filter / Spectra']]].map(([cc, key, label, start, words], i) => ({ cc, key, label, start, words, at: EXTRA + i }));
const SIZE = EXTRA + PLAY.length;

const nameOf = (d) => { let s = ''; for (let i = NAME_AT; i < PLACE && d[i]; i++) s += String.fromCharCode(d[i]); return s; };
const withName = (d, t) => { const o = Uint8Array.from(d), s = String(t).replace(/[^ -~]/g, '').slice(0, 16); o.fill(0, NAME_AT, PLACE); for (let i = 0; i < s.length; i++) o[NAME_AT + i] = s.charCodeAt(i); return o; };
const playing = (d) => { for (const p of PLAY) d[p.at] = p.start; return d; };
const init = () => { const d = playing(P.blank(SIZE - P.size)); d[16] = 17; P.write(d, 'organOn', 1); P.write(d, 'pianoOn', 0); P.write(d, 'fxFocus', 0); return withName(d, 'Init'); };
/** Is it a whole program of this editor? */
const fits = (d) => d.length === SIZE && !P.refuse(P.file(d));
/** A program of the Head Library: without the play controls, or with those of an earlier version. They start as after power on. */
const stored = (b) => { if (b.length < EXTRA || b.length > SIZE) return null; const d = playing(new Uint8Array(SIZE)); d.set(b.subarray(0, EXTRA)); return fits(d) ? d : null; };
const fromFile = (b, name) => { const d = playing(new Uint8Array(SIZE)); d.set(b); const n = b[12] * 25 + b[14]; if (b[12] < 20 && b[14] < 25) placeParam.set(d, n + 1); return withName(d, base(name)); };

// ------------------------------------------------------------------ messages
const cc = (ch, n, v) => [0xb0 | ch, n, v], pick = (ch, msb, lsb, n) => [cc(ch, 0, msb), cc(ch, 32, lsb), [0xc0 | ch, n]];
/** From 256 on a number is an NRPN: four control changes, the value in 14 bits. */
const put = (ch, n, v) => (n < 256 ? [cc(ch, n, v)] : [cc(ch, 99, n >> 7), cc(ch, 98, n & 127), cc(ch, 6, v >> 7), cc(ch, 38, v & 127)]);
/** Speed of the rotary speaker: 0 stop, 2 slow, 3 fast (1 and 4 step the other two). */
const SPEEDS = [0, 2, 3];
const VIBS = ['vibB3', 'vibVox', 'vibFarf'], VIB = 60, FREQ = 76, SAMPLE = 388;
const numberOf = (f, v) => (f.plain === 'rotSpeed' ? SPEEDS[v] : f.plain === 'sample' ? v : D.ccOf(f, v));
/** Three settings share a control change with others: the unit takes it for the organ model or the kind of synth sound that plays. */
const reached = (d, k) => (VIBS.includes(k) ? vibOf(d) === k : k === 'freq' ? rd(d, 'mode') !== FM : k === 'fmAmt' ? rd(d, 'mode') === FM : true);
const message = (d, k, ch) => { const f = P.F[k]; return hasCc(f) && reached(d, k) ? put(ch, f.cc, numberOf(f, rd(d, k))) : []; };
const OWN = { O: 'organOn', P: 'pianoOn', S: 'synthOn' };
/** What must be in focus for a setting: [[key, value]]. */
const route = (f) => (CHAINS.includes(f.suffix) ? [['fxFocus', CHAINS.indexOf(f.suffix)]] : f.suffix === 'II' || f.suffix === 'L' ? [['set2', 1]] : f.suffix === 'I' ? [['set2', 0], ['set1', 1]] : f.suffix === 'U' ? [['set2', 0]] : []);
/** One setting: the focus moves first where it must. Nothing for the effects of a section that is off: Send brings them. */
function change(d, k, ch) {
  const f = P.F[k], own = message(d, k, ch); if (!own.length || !f.suffix) return own; let to = route(f);
  if (CHAINS.includes(f.suffix)) { const on = shares(d, f).filter((s) => rd(d, OWN[s])); if (!on.length) return []; if (on.includes(CHAINS[rd(d, 'fxFocus')])) return own; to = [['fxFocus', CHAINS.indexOf(on.includes(f.suffix) ? f.suffix : on[0])]]; }
  const out = []; for (const [key, v] of to) if (rd(d, key) !== v) { P.write(d, key, v); out.push(...message(d, key, ch)); } return [...out, ...own];
}
const FIRST = ['delGlobal', 'compGlobal', 'verbSend', 'mode', 'type', 'model', 'variation', 'sample', 'organ'], LAST = ['set1', 'set2', 'fxFocus', ...Object.values(OWN)], keysOf = (test) => Object.values(P.F).filter((f) => hasCc(f) && test(f)).map((f) => f.key);
const COMMON = keysOf((f) => !f.suffix && !FIRST.includes(f.key) && !LAST.includes(f.key)), OF = Object.fromEntries([...CHAINS, 'U', 'L', 'I', 'II'].map((s) => [s, keysOf((f) => f.suffix === s)]));
/** Every setting that has a message. All sections are on while they get their effects; then the program's own sections and focus. */
function whole(d, ch) {
  const out = [], go = (k, v) => out.push(...put(ch, P.F[k].cc, D.ccOf(P.F[k], v))), all = (list) => out.push(...list.flatMap((k) => message(d, k, ch)));
  for (const k of Object.values(OWN)) go(k, 1); all(FIRST);
  go('set2', 1); all([...OF.L, ...OF.II]); go('set2', 0); all(OF.U); go('set1', 1); all(OF.I);
  for (const s of CHAINS) { go('fxFocus', CHAINS.indexOf(s)); all(OF[s]); }
  all(COMMON); all(LAST); return out;
}
const byCc = new Map(Object.values(P.F).filter((f) => hasCc(f) && !['L', 'II', 'P', 'S'].includes(f.suffix)).map((f) => [f.cc, f]));
/** The setting that a number reaches now, or null. */
function fieldOf(d, n) {
  if (n === VIB) return P.F[vibOf(d)] ?? null; if (n === FREQ) return P.F[rd(d, 'mode') === FM ? 'fmAmt' : 'freq'];
  const f = byCc.get(n); if (!f) return null; if (!f.suffix) return f; if (CHAINS.includes(f.suffix)) return P.F[f.plain + (CHAINS[rd(d, 'fxFocus')] ?? 'O')];
  if (f.suffix === 'U') return P.F[f.plain + (rd(d, 'set2') ? 'L' : 'U')]; return rd(d, 'set2') ? P.F[`${f.plain}II`] : rd(d, 'set1') ? f : null;
}
const valueOf = (f, v) => (f.plain === 'rotSpeed' ? SPEEDS.indexOf(v) : f.plain === 'sample' ? v : D.valueOf(f, Math.min(127, v)));
/** One value of the unit, for what is in focus. */
function take(d, n, v) {
  const p = PLAY.find((x) => x.cc === n), at = n === 0 ? MSB : n === 32 ? LSB : p?.at, o = Uint8Array.from(d);
  if (at !== undefined) o[at] = p?.words ? v >> 6 : v; else { const f = fieldOf(d, n), now = f ? valueOf(f, v) : -1; if (!f || (f.plain === 'rotSpeed' && now < 0)) return null; for (const s of shares(d, f)) P.write(o, f.plain + s, now); if (n === SAMPLE) P.write(o, 'sampleId', 0); if (n > 287 && n < 291) P.write(o, 'pianoId', 0); }
  return o.some((b, i) => b !== d[i]) ? o : null;
}
/** 1 to 500: programs; 501 to 505: Live 1 to 5; 0: none chosen here. One MIDI bank holds five banks of the unit. */
const PER = 125, recall = (n, ch) => (n < 1 || n > PROGRAMS + LIVE ? [] : n > PROGRAMS ? pick(ch, 1, 0, n - PROGRAMS - 1) : pick(ch, 0, Math.floor((n - 1) / PER), (n - 1) % PER));
const placeOfPc = (d, n) => (d[MSB] === 1 && !d[LSB] && n < LIVE ? PROGRAMS + 1 + n : d[MSB] === 0 && d[LSB] < 4 && n < PER ? d[LSB] * PER + n + 1 : 0);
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
const playParams = PLAY.map((p) => ({ ...plain, key: p.key, label: p.label, group: 'Now playing', offset: p.at, help: `${p.cc < 256 ? `Control change ${p.cc}` : `NRPN ${p.cc >> 7}:${p.cc & 127}`}. Not part of a program`, ...(p.words ? { options: p.words.map((w, i) => [i, w]) } : { min: 0, max: 127, control: 'knob' }) }));
const played = new Map(PLAY.map((p) => [p.key, p]));
const FILES = programFiles({ P, NAME, live: 'ne7l', nameOf, fromFile, label: (d) => { const n = placeParam.get(d); return n ? `Program ${placeOf(n - 1)}` : 'Program'; } });
export const programFile = FILES.file;
const program = {
  key: 'program', page: 'Program', icon: '♫', label: 'Program', size: SIZE, cols: 3, needs: 'cc', init, name: nameOf, category: programCategory,
  nameField: { length: 16, get: nameOf, set: withName, help: 'The name of the file: the unit shows it as the name of the program.' },
  params: [...programParams(placeParam), ...playParams], sections: SECTIONS, maxTabs: SECTIONS.length, layout: [{ group: G.about }, { group: 'Now playing' }, ...LAYOUT.filter((x) => x.group !== G.about)], groupInfo: GROUP_INFO,
  note: 'The unit cannot be read. Its programs come as files of the sound manager: Open file.',
  sendParam: (p, _v, d, ctx) => { const ch = chOf(ctx), x = played.get(p.key); return x ? put(ch, x.cc, x.words ? d[x.at] * 127 : d[x.at]) : P.F[p.key] ? change(d, p.key, ch) : p.key === 'sampleFrom' ? change(d, 'sample', ch) : []; },
  receive: follower(),
  sendAll: { label: 'Send', title: 'Every setting that has a control change, to the program that plays now, with the piano and the sample by number. Nothing is stored', memory: false, build: (d, ctx) => whole(d, chOf(ctx)) }, toSyx: null,
  actions: [...FILES.actions, { label: 'Init', title: 'A plain organ. Nothing is sent before you change something or press Send', run: (api) => api.setData(init()) }],
  multi: {
    tab: 'zones', label: 'Sections and zones', count: PARTS.length, section: (i) => PARTS[i].key, partLabel: (i) => PARTS[i].label,
    columns: [{ label: 'On', params: ['On'], role: 'on' }, { label: 'KB Zone', params: ['KB Zone'] }, { label: 'Octave', params: ['Octave Shift'] }, { label: 'Level', params: ['Level'] }],
    on: (i, d) => rd(d, PARTS[i].on) === 1, note: 'All sections play on the Global Channel. With Aux KB a second keyboard plays one of them, on the Aux KB MIDI Channel of the MIDI menu.',
  },
  toCommon: (d) => programToCommon(d, nameOf(d)), fromCommon: (c, b) => programFromCommon(c, { base: b?.length === SIZE ? b : null, init, withName, stored }),
};

const words = (n, v) => { const f = byCc.get(n), p = PLAY.find((y) => y.cc === n); if (p) return p.label; if (!f || n === VIB || n === FREQ) return n === VIB ? 'Vibrato Type' : n === FREQ ? 'Filter Freq / FM Amount' : null; const val = valueOf(f, v), q = program.params.find((y) => y.key === f.key); return q ? `${q.group} ${q.label}: ${q.options ? q.options.find(([o]) => o === val)?.[1] ?? val : q.format?.(val) ?? val}` : null; };
const MENU = 'SHIFT + MIDI (Program 3)';
export default {
  id: 'clavia-nordelectro7', name: NAME, sysex: null, noSysex: true, identity: false, sds: false, deviceId: false, minGap: 2, gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 300 : 0), isOwn: () => false, recognise: () => false,
  link: () => ({ key: 'midi', label: 'MIDI or USB', short: 'MIDI', can: ['cc', 'notes', 'pc', 'bend', 'touch', 'pressure'], note: 'The unit takes and sends its settings as control changes on both connections. Its programs are files.' }),
  linkNeeds: { sysex: 'System Exclusive for its sounds: the unit has none', reply: 'messages that ask for its memories: the unit has none' },
  objects: [program], readFile: FILES.readFile,
  simulate: (o = {}) => { const ctx = { channel: o.channel ?? 0 }, state = { data: init(), sysex: 0 }, follow = follower(); return { state, handle(b) { if (b[0] === 0xf0) state.sysex++; state.data = follow(b, state.data, ctx) ?? state.data; return []; } }; },
  describe: (raw) => ((raw?.[0] & 0xf0) === 0xb0 ? words(raw[1], raw[2]) : null),
  unitSetup: [
    { name: 'Global Channel', value: 'The channel chosen here', where: MENU, need: 'everything here.', required: true }, { name: 'Control Change', value: 'Send & Receive', where: MENU, need: 'every setting, both ways.', required: true },
    { name: 'Type', value: 'CC + NRPN', where: MENU, need: 'the settings that have an NRPN.', required: true }, { name: 'Program Change', value: 'Send & Receive', where: MENU, need: 'choosing programs.' },
  ],
  coverage: 'Every value of a program, from and to the files of the sound manager (OS 1.4x). Live, both ways: every setting that has a control change or an NRPN, with the piano and the sample by number. Programs and Live programs by number. Not by MIDI: reading and storing, the split, zones, transpose, Aux KB, what the pedal moves. Not covered: the menus, synth presets by program change.',
  midiNotes: [
    'The unit has no System Exclusive for its sounds. Its programs go to a computer only through the maker\'s sound manager.', 'A control change on the Global Channel reaches the organ preset and the effects in focus. The editor moves the focus before a setting of another preset or section.',
    'Send switches all three sections on for a moment, so that all of them take their effects, and then back.', 'Control change 55 (rotary speed) is 0 for Stop, 2 for Slow and 3 for Fast.', 'Control change 76 is the filter frequency, and the FM amount with an FM sound. The manual gives NRPN 3:20 for FM Amount: that is the amount of the Spectra envelope.',
    'Delay Tempo is control change 94, in 128 steps: a program has 16384.',
  ],
  _test: { init, recall, whole, change, take, follower, nameOf, withName, fits, fromFile, SIZE, PLACE, BODY, COMMON, OF },
};
