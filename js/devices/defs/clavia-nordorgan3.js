// Nord Organ 3: control changes, and its program files (.no3p). The unit has no System Exclusive for its sounds: its settings are control changes, both ways,
// on three MIDI channels (upper manual, lower manual, bass pedals), and its programs are files of its sound manager, read and written here completely.
// Files: clavia-nord-cbin.js, clavia-nord-files.js; values: clavia-nordorgan3-data.js; controls: clavia-nordorgan3-params.js; evidence: docs/devices/clavia-nordorgan3.md.
import * as D from './clavia-nordorgan3-data.js';
import { base } from './clavia-nord-cbin.js';
import { programFiles } from './clavia-nord-files.js';
import { range } from './clavia-nord-controls.js';
import { programParams, SECTIONS, LAYOUT, G } from './clavia-nordorgan3-params.js';
import { programToCommon, programFromCommon, programCategory } from './clavia-nordorgan3-translate.js';

const { P } = D, NAME = 'Nord Organ 3', PROGRAMS = 400, LIVE = 3, IN_LSB = 100, IN_BANK = 50, LETTERS = 32, NAME_AT = P.size, PLACE = NAME_AT + LETTERS, MSB = PLACE + 2, LSB = PLACE + 3, EXTRA = PLACE + 4, FIELDS = Object.values(P.F).filter((f) => f.cc !== null);
const rd = (d, k) => P.read(d, k), chOf = (ctx) => (ctx?.channel ?? 0) & 15, on = (ch, more) => 0xb0 | ((ch + more) & 15), placeOf = (i) => `${'ABCDEFGH'[Math.floor(i / IN_BANK)]}:${String((i % IN_BANK) + 1).padStart(2, '0')}`;
/** 1 to 400: programs, 100 to a bank LSB; 401 to 403: Live 1 to 3; 0: none chosen here. */
const recall = (n, ch) => { if (n < 1 || n > PROGRAMS + LIVE) return []; const live = n > PROGRAMS, i = live ? n - PROGRAMS - 1 : n - 1; return [[on(ch, 0), 0, live ? 1 : 0], [on(ch, 0), 32, live ? 0 : Math.floor(i / IN_LSB)], [0xc0 | ch, i % IN_LSB]]; };
/** Not in a program: what is played now. */
const PLAY = [[7, 'volume', 'Volume', 127], [4, 'swell', 'Swell Pedal', 100], [64, 'sustain', 'Sustain Pedal', 0]].map(([cc, key, label, start], i) => ({ cc, key, label, start, at: EXTRA + i })), SIZE = EXTRA + PLAY.length;

const nameOf = (d) => { let s = ''; for (let i = NAME_AT; i < PLACE && d[i]; i++) s += String.fromCharCode(d[i]); return s; };
const withName = (d, t) => { const o = Uint8Array.from(d), s = String(t).replace(/[^ -~]/g, '').slice(0, 16); o.fill(0, NAME_AT, PLACE); for (let i = 0; i < s.length; i++) o[NAME_AT + i] = s.charCodeAt(i); return o; };
const playing = (d) => { for (const p of PLAY) d[p.at] = p.start; return d; };
/** The start values of the unit, but with the drawbars of the program: those of this page. */
const init = () => { const d = withName(playing(P.blank(SIZE - P.size)), 'Init'); P.write(d, 'mode', 1); return d; };
/** Is it a whole program of this editor? */
const fits = (d) => d.length === SIZE && !P.refuse(P.file(d));
const fromFile = (b, name) => { const d = playing(new Uint8Array(SIZE)); d.set(b); return withName(d, base(name)); };

// ------------------------------------------------------------------ messages
const message = (d, k, ch) => { const f = P.F[k], way = D.wayOf(f); return way ? [[on(ch, way[0]), way[1], D.ccOf(f, rd(d, k))]] : []; };
/** The unit gives control change 84 to the vibrato types of all models, and 111 to both kinds of drive, each with its own steps: the one that is used now must come last. */
const shared = (d) => ({ organ: D.VIB_OF[rd(d, 'organ')], speaker: D.driveOf(rd(d, 'speaker')) }), SHARED = new Set([...Object.keys(D.VIB), 'driveType', 'ampDrive']);
const change = (d, k, ch) => { const also = shared(d)[k]; return [...message(d, k, ch), ...(also ? message(d, also, ch) : [])]; };
/** Every setting that has a message. */
const whole = (d, ch) => FIELDS.filter((f) => !SHARED.has(f.key)).flatMap((f) => change(d, f.key, ch));
/** channel after the upper one * 128 + controller: the settings that it reaches. Only drawbars and the two settings of a manual ask for the channel. */
const HAND = new Map(), ALL = new Map(), put = (m, at, f) => m.set(at, [...(m.get(at) ?? []), f]);
for (const f of FIELDS) { const [more, n] = D.wayOf(f); if (D.isBar(f) || f.suffix) put(HAND, more * 128 + n, f); else put(ALL, n, f); }
/** A control change of the unit. */
function take(d, more, n, v) {
  const o = Uint8Array.from(d), at = more ? undefined : n === 0 ? MSB : n === 32 ? LSB : PLAY.find((p) => p.cc === n)?.at; if (at !== undefined) o[at] = v; else for (const f of HAND.get(more * 128 + n) ?? ALL.get(n) ?? []) P.write(o, f.key, D.valueOf(f, v));
  return o.some((b, i) => b !== d[i]) ? o : null;
}
/** A program change of the unit. */
function chosen(d, n) { const i = d[LSB] * IN_LSB + n, place = d[MSB] === 1 && !d[LSB] && n < LIVE ? PROGRAMS + 1 + n : !d[MSB] && n < IN_LSB && i < PROGRAMS ? i + 1 : 0; if (!place || place === placeParam.get(d)) return null; const o = Uint8Array.from(d); placeParam.set(o, place); return o; }

// ------------------------------------------------------------------ the page
const plain = { section: 'organ', noRandom: true, generator: false };
const placeParam = {
  ...plain, key: 'program', label: 'Program', group: G.about, control: 'list', offset: PLACE, bytes: 2, options: [[0, '-'], ...range(PROGRAMS).map((i) => [i + 1, placeOf(i)]), ...range(LIVE).map((i) => [PROGRAMS + i + 1, `Live ${i + 1}`])],
  get: (d) => d[PLACE] | (d[PLACE + 1] << 8), set: (d, v) => { d[PLACE] = v & 255; d[PLACE + 1] = v >> 8; }, send: (v, ctx) => recall(v, chOf(ctx)), help: 'Chooses it on the unit. The unit does not send its settings: this page keeps what it shows',
};
const playParams = PLAY.map((p) => ({ ...plain, key: p.key, label: p.label, group: 'Now playing', offset: p.at, min: 0, max: 127, control: 'knob', help: `Control change ${p.cc}. Not part of a program` })), played = new Map(PLAY.map((p) => [p.key, p]));
const FILES = programFiles({ P, NAME, live: 'no3l', nameOf, fromFile, label: () => 'Program' });
const program = {
  key: 'program', page: 'Program', icon: '♫', label: 'Program', size: SIZE, cols: 3, needs: 'cc', init, name: nameOf, category: programCategory,
  nameField: { length: 16, get: nameOf, set: withName, help: 'The name of the file: the unit shows it as the name of the program.' },
  params: [...programParams(placeParam), ...playParams], sections: SECTIONS, layout: [{ group: G.about }, { group: 'Now playing' }, ...LAYOUT.filter((x) => x.group !== G.about)],
  note: 'The unit cannot be read. Its programs come as files of the sound manager: Open file.',
  sendParam: (p, _v, d, ctx) => { const ch = chOf(ctx), x = played.get(p.key); return x ? [[on(ch, 0), x.cc, d[x.at]]] : P.F[p.key] ? change(d, p.key, ch) : []; },
  receive: (raw, d, ctx) => { const s = raw[0] & 0xf0, more = ((raw[0] & 15) - chOf(ctx)) & 15; return more > 2 ? null : s === 0xb0 ? take(d, more, raw[1], raw[2]) : s === 0xc0 && !more ? chosen(d, raw[1]) : null; },
  sendAll: { label: 'Send', title: 'Every setting that has a control change, to the program that plays now. Nothing is stored', memory: false, build: (d, ctx) => whole(d, chOf(ctx)) }, toSyx: null,
  actions: [...FILES.actions, { label: 'Init', title: 'A plain organ. Nothing is sent before you change something or press Send', run: (api) => api.setData(init()) }],
  toCommon: (d) => programToCommon(d, nameOf(d)), fromCommon: (c, b) => programFromCommon(c, { base: b?.length === SIZE ? b : null, init, withName, fits }),
};

const words = (raw) => { const [, n, v] = raw, p = PLAY.find((y) => y.cc === n), f = (ALL.get(n) ?? [])[0]; if (p) return p.label; if (!f) return null; const val = D.valueOf(f, v), q = program.params.find((y) => y.key === f.key), shows = f.key === 'nine' ? 1 - val : val; return q ? `${q.group} ${q.label}: ${q.options ? q.options.find(([o]) => o === shows)?.[1] ?? val : q.format?.(val) ?? val}` : null; };
const MENU = 'Shift + Live 1 (System)';
export default {
  id: 'clavia-nordorgan3', name: NAME, sysex: null, noSysex: true, identity: false, sds: false, deviceId: false, minGap: 2, gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 300 : 0), isOwn: () => false, recognise: () => false,
  link: () => ({ key: 'midi', label: 'MIDI or USB', short: 'MIDI', can: ['cc', 'notes', 'pc'], note: 'The unit takes and sends its settings as control changes on both connections. Its programs are files.' }),
  linkNeeds: { sysex: 'System Exclusive for its sounds: the unit has none', reply: 'messages that ask for its memories: the unit has none' },
  objects: [program], readFile: FILES.readFile,
  simulate: (o = {}) => { const ctx = { channel: o.channel ?? 0 }, state = { data: init(), sysex: 0 }; return { state, handle(b) { if (b[0] === 0xf0) state.sysex++; state.data = program.receive(b, state.data, ctx) ?? state.data; return []; } }; },
  describe: (raw) => ((raw?.[0] & 0xf0) === 0xb0 ? words(raw) : null),
  unitSetup: [
    { name: 'Channel Upper', value: 'The channel chosen here', where: `${MENU}, page 7`, need: 'everything here.', required: true }, { name: 'Channel Lower, Channel Bass', value: 'the next two channels', where: `${MENU}, page 7`, need: 'the drawbars of the lower manual and the pedals.', more: 'As the unit has them at first: 1, 2 and 3.', required: true },
    { name: 'MIDI CC', value: 'Send & Receive', where: `${MENU}, page 8`, need: 'every setting, both ways.', required: true }, { name: 'MIDI PC', value: 'Send & Receive', where: `${MENU}, page 8`, need: 'choosing programs.' },
  ],
  coverage: 'Every value of a program, from and to the files of the sound manager (OS 1.0x). Live, both ways: every setting that has a control change, for both manuals and the pedals. Programs and Live programs by number. Not by MIDI: reading and storing, Preset 1 to 3 of the drawbars. Not covered: the System and Sound menus.',
  midiNotes: [
    'The unit has no System Exclusive for its sounds. Its programs go to a computer only through the maker\'s sound manager.', 'Three MIDI channels: the upper manual with all common settings, the lower manual and the bass pedals. This page takes the channel chosen here and the next two.',
    'The lit drawbars of the upper manual, the ones that a program keeps, are control changes 70 to 78. The manual does not list them. 16 to 24 on that channel are the real drawbars: they sound with "A: real drawbars" or in Panel mode, and a program does not keep them.',
    'Lower manual: 16 to 24 are the lit drawbars, 70 to 78 the real ones. Pedals: 16 and 17.', 'The unit gives control change 84 to the vibrato types of all organ models, and 111 to the drive of the rotary speaker and of the amps, each with its own steps. After a change of the model the editor sends the setting of the new model again.',
    'Programs: bank MSB 0, bank LSB 0 to 3 with 100 programs each. Bank MSB 1: Live 1 to 3.', 'Delay Tempo, control change 39: 128 steps of the 16384 that a program has.',
  ],
  _test: { init, recall, whole, change, take, nameOf, withName, fits, fromFile, placeOf, programFile: FILES.file, SIZE },
};
