// Nord Piano 4 and Nord Grand: the page and the messages of both (clavia-nordpiano4.js, clavia-nordgrand.js). The units have no System Exclusive for their
// sounds: their settings are control changes, both ways, and their programs are files of their sound manager, read and written here completely.
// Files: clavia-nord-cbin.js, clavia-nord-files.js; values: clavia-nordpiano-data.js; controls: clavia-nordpiano-params.js; evidence: docs/devices/clavia-nordpiano4.md.
import * as D from './clavia-nordpiano-data.js';
import { BODY, base } from './clavia-nord-cbin.js';
import { programFiles } from './clavia-nord-files.js';
import { range, hasCc } from './clavia-nord-controls.js';
import { programParams, SECTIONS, LAYOUT, GROUP_INFO, PARTS, G } from './clavia-nordpiano-params.js';
import { translator } from './clavia-nordpiano-translate.js';

const LIVE = 5, PROGRAMS = 400, LETTERS = 32;
/** Programs as the display writes them: bank A to P, then page 1 to 5 and program 1 to 5. */
export const placeOf = (i) => `${String.fromCharCode(65 + Math.floor(i / 25))}:${Math.floor((i % 25) / 5) + 1}${(i % 5) + 1}`;
/** Pianos: 6 types of 80 places, 4 variations of 20 models. Samples: 4 times 100 places. Programs: 5 banks of the display to one LSB. As the program of the unit divides them. */
const IN_PROGRAM = 125, PIANO = 3, SAMPLE = 4, IN_TYPE = 80, IN_LSB = 100, LIVES = 6;
const chOf = (ctx) => (ctx?.channel ?? 0) & 15, cc = (ch, n, v) => [0xb0 | ch, n, v], pick = (ch, msb, n, per) => [cc(ch, 0, msb), cc(ch, 32, Math.floor(n / per)), [0xc0 | ch, n % per]];
/** 1 to 400: programs; 401 to 405: Live 1 to 5; 0: none chosen here. */
const recall = (n, ch) => (n < 1 || n > PROGRAMS + LIVE ? [] : n > PROGRAMS ? pick(ch, LIVES, n - PROGRAMS - 1, 128) : pick(ch, 0, n - 1, IN_PROGRAM));

/** U: PIANO4 or GRAND of the data file; eq: the word for the piano's own equalizer; os: the system versions; where: the menu for the MIDI settings. */
export function nordPiano({ id, NAME, U, eq, os, where }) {
  const { P } = U, rd = (d, k) => P.read(d, k), NAME_AT = P.size, PLACE = NAME_AT + LETTERS, MSB = PLACE + 2, LSB = PLACE + 3, EXTRA = PLACE + 4;
  /** Not in a program: what is played now. */
  const PLAY = [[2, 'live', 'Live Mode', 0, 2], [41, 'mono', 'Mono', 0, 2], [7, 'volume', 'Volume', 127], [10, 'pan', 'Pan', 64], [11, 'pedal', 'Control Pedal', 0], [4, 'swell', 'Swell', 127], [64, 'sustain', 'Sustain Pedal', 0], [66, 'sostenuto', 'Sostenuto Pedal', 0], [67, 'soft', 'Soft Pedal', 0]].map(([cc, key, label, start, n], i) => ({ cc, key, label, start, n: n ?? 0, at: EXTRA + i }));
  const SIZE = EXTRA + PLAY.length;

  const nameOf = (d) => { let s = ''; for (let i = NAME_AT; i < PLACE && d[i]; i++) s += String.fromCharCode(d[i]); return s; };
  const withName = (d, t) => { const o = Uint8Array.from(d), s = String(t).replace(/[^ -~]/g, '').slice(0, 16); o.fill(0, NAME_AT, PLACE); for (let i = 0; i < s.length; i++) o[NAME_AT + i] = s.charCodeAt(i); return o; };
  const playing = (d) => { for (const p of PLAY) d[p.at] = p.start; return d; };
  const init = () => { const d = playing(P.blank(SIZE - P.size)); P.write(d, 'pianoOn', 1); return withName(d, 'Init'); };
  /** Is it a whole program of this editor? */
  const fits = (d) => d.length === SIZE && !P.refuse(P.file(d));
  const fromFile = (b, name) => { const d = playing(new Uint8Array(SIZE)); d.set(b); const n = b[12] * 25 + b[14]; if (b[12] < 16 && b[14] < 25) placeParam.set(d, n + 1); return withName(d, base(name)); };

  const { toCommon, fromCommon, categoryOf } = translator({ P, PIANOS: U.types, FAMILY: id });

  // ------------------------------------------------------------------ messages
  const choosePiano = (d, ch) => pick(ch, PIANO, rd(d, 'type') * IN_TYPE + rd(d, 'variation') * D.PIANO_MODELS + rd(d, 'model'), IN_TYPE), chooseSample = (d, ch) => pick(ch, SAMPLE, rd(d, 'sample'), IN_LSB);
  const message = (d, k, ch) => { const f = P.F[k]; return hasCc(f) ? [cc(ch, f.cc, D.ccOf(f, rd(d, k)))] : ['type', 'model', 'variation'].includes(k) ? choosePiano(d, ch) : k === 'sample' ? chooseSample(d, ch) : []; };
  const KEYS = Object.values(P.F).filter(hasCc).map((f) => f.key), FIRST = ['split', 'splitAt', 'splitWidth'], COMMON = KEYS.filter((k) => !FIRST.includes(k));
  /** Every setting that has a message: the split, the piano and the sample, then the rest. */
  const whole = (d, ch) => [...FIRST.flatMap((k) => message(d, k, ch)), ...choosePiano(d, ch), ...chooseSample(d, ch), ...COMMON.flatMap((k) => message(d, k, ch))];
  const byCc = new Map(KEYS.map((k) => [P.F[k].cc, P.F[k]]));
  /** A control change of the unit. */
  function take(d, n, v) {
    const f = byCc.get(n), o = Uint8Array.from(d), play = PLAY.find((p) => p.cc === n);
    if (play) o[play.at] = play.n ? (v * play.n) >> 7 : v; else if (n === 0) o[MSB] = v; else if (n === 32) o[LSB] = v; else if (!f) return null;
    else program.params.find((x) => x.key === f.key).set(o, D.valueOf(f, v));
    return o.some((b, i) => b !== d[i]) ? o : null;
  }
  /** A program change of the unit: a program, a Live program, a piano or a sample, as the bank before it says. */
  function chosen(d, n) {
    const o = Uint8Array.from(d);
    if (d[MSB] === PIANO) { if (d[LSB] >= U.types.length || n >= IN_TYPE) return null; P.write(o, 'type', d[LSB]); P.write(o, 'variation', Math.floor(n / D.PIANO_MODELS)); P.write(o, 'model', n % D.PIANO_MODELS); P.write(o, 'pianoId', 0); return o; }
    if (d[MSB] === SAMPLE) { const s = d[LSB] * IN_LSB + n; if (n >= IN_LSB || s >= D.SAMPLES) return null; P.write(o, 'sample', s); P.write(o, 'sampleId', 0); return o; }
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
  const FILES = programFiles({ P, NAME, live: U.live, nameOf, fromFile, label: (d) => { const n = placeParam.get(d); return n ? `Program ${placeOf(n - 1)}` : 'Program'; } });
  const program = {
    key: 'program', page: 'Program', icon: '♫', label: 'Program', size: SIZE, cols: 3, needs: 'cc', init, name: nameOf, category: categoryOf,
    nameField: { length: 16, get: nameOf, set: withName, help: 'The name of the file: the unit shows it as the name of the program.' },
    params: [...programParams({ U, eq, place: placeParam }), ...playParams], sections: SECTIONS, layout: [{ group: G.about }, { group: 'Now playing' }, ...LAYOUT.filter((x) => x.group !== G.about)], groupInfo: GROUP_INFO,
    note: 'The unit cannot be read. Its programs come as files of the sound manager: Open file.',
    sendParam: (p, _v, d, ctx) => {
      const ch = chOf(ctx), x = played.get(p.key); if (x) return [cc(ch, x.cc, x.n ? d[x.at] * 127 : d[x.at])]; if (!P.F[p.key]) return [];
      return message(d, p.key, ch);
    },
    receive: (raw, d, ctx) => { const s = raw[0] & 0xf0; return (raw[0] & 15) !== chOf(ctx) ? null : s === 0xb0 ? take(d, raw[1], raw[2]) : s === 0xc0 ? chosen(d, raw[1]) : null; },
    sendAll: { label: 'Send', title: 'Every setting that has a control change, to the program that plays now, with the piano and the sample by number. Nothing is stored', memory: false, build: (d, ctx) => whole(d, chOf(ctx)) }, toSyx: null,
    actions: [...FILES.actions, { label: 'Init', title: 'A plain piano. Nothing is sent before you change something or press Send', run: (api) => api.setData(init()) }],
    multi: {
      tab: 'zones', label: 'Sections', count: PARTS.length, section: (i) => PARTS[i].key, partLabel: (i) => PARTS[i].label,
      columns: [{ label: 'On', params: ['On'], role: 'on' }, { label: 'Octave', params: ['Octave Shift'] }, { label: 'Level', params: ['Level'] }],
      on: (i, d) => rd(d, PARTS[i].on) === 1, note: 'Both sections play on the MIDI channel of the unit. KBD Split on the Common tab gives each one a side of the keyboard.',
    },
    toCommon: (d) => toCommon(d, nameOf(d)), fromCommon: (c, b) => fromCommon(c, { base: b?.length === SIZE ? b : null, init, withName, fits }),
  };

  const words = (n, v) => { const f = byCc.get(n), p = PLAY.find((y) => y.cc === n); if (p) return p.label; if (!f) return null; const val = D.valueOf(f, v), q = program.params.find((y) => y.key === f.key); return q ? `${q.group} ${q.label}: ${q.options ? q.options.find(([o]) => o === val)?.[1] ?? val : q.format?.(val) ?? val}` : null; };
  return {
    id, name: NAME, sysex: null, noSysex: true, identity: false, sds: false, deviceId: false, minGap: 2, gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 300 : 0), isOwn: () => false, recognise: () => false,
    link: () => ({ key: 'midi', label: 'MIDI or USB', short: 'MIDI', can: ['cc', 'notes', 'pc', 'bend', 'touch', 'pressure'], note: 'The unit takes and sends its settings as control changes on both connections. Its programs are files.' }),
    linkNeeds: { sysex: 'System Exclusive for its sounds: the unit has none', reply: 'messages that ask for its memories: the unit has none' },
    objects: [program], readFile: FILES.readFile,
    simulate: (o = {}) => { const ctx = { channel: o.channel ?? 0 }, state = { data: init(), sysex: 0 }; return { state, handle(b) { if (b[0] === 0xf0) state.sysex++; state.data = program.receive(b, state.data, ctx) ?? state.data; return []; } }; },
    describe: (raw) => ((raw?.[0] & 0xf0) === 0xb0 ? words(raw[1], raw[2]) : null),
    unitSetup: [
      { name: 'MIDI Channel', value: 'The channel chosen here', where, need: 'everything here.', required: true }, { name: 'MIDI Control Change', value: 'Send & Receive', where, need: 'every setting, both ways.', required: true },
      { name: 'MIDI Program Change', value: 'Send & Receive', where, need: 'choosing programs, pianos and samples.' },
    ],
    coverage: `Every value of a program, from and to the files of the sound manager (OS ${os}). Live, both ways: every setting that has a control change, and the piano and the sample by number. Programs and Live programs by number. Not by MIDI: reading and storing. Not covered: the System, Sound and MIDI menus.`,
    midiNotes: [
      'The unit has no System Exclusive for its sounds. Its programs go to a computer only through the maker\'s sound manager.', 'The manual does not list control changes 2 (Live Mode), 4 (Swell), 5 and 6 (split position and width), 9 and 12 (Transpose), 41 (Mono), 71 (Amp Velocity) and 98 (Ping Pong).',
      'Programs: bank MSB 0, bank LSB 0 to 3 with 125 programs each. The manual says 16 banks of 25, but the program of the unit counts like this.', 'Bank MSB 3 chooses a piano: the bank LSB is the type, then 20 models for each of 4 variations. Bank MSB 4 chooses a sample, 100 to a bank LSB. Bank MSB 6: Live 1 to 5.',
      'Delay Rate is control change 94, in 128 steps: a program has 16384.',
    ],
    _test: { P, U, init, recall, whole, take, nameOf, withName, fits, fromFile, programFile: FILES.file, SIZE, PLACE, BODY },
  };
}
