// Rhodes (Fender / CBS) Chroma Polaris, 1984: its programs, the sounds that play, its settings and its sequences, all over its own SysEx
// command language. From its manuals and its own program run in an emulator (docs/devices/rhodes-chroma-polaris.md). Not checked on hardware.
import { programList } from '../generic/program-list.js';
import { noteName } from '../../core/music.js';
import * as P from './rhodes-polaris-common.js';
import { toCommon, fromCommon } from './rhodes-polaris-translate.js';

const ch = (ctx) => (ctx?.channel ?? 0) & 15, wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const INSTRUMENT_NAMES = ['Main', 'Link', 'Sequencer', 'Extra 1', 'Extra 2', 'Extra 3', 'Extra 4', 'Extra 5'];
let inst = 0; // the instrument that the Program page edits

// ------------------------------------------------------------------ reading
const answer = (test) => (raw) => { const m = P.parse(raw); return m?.kind === 'answer' && test(m.bytes); };
const asks = {
  identify: (c) => [P.identify(c), (raw) => P.parse(raw)?.kind === 'identity', (raw) => P.parse(raw).revision],
  open: (c, object, write) => [P.open(c, object, write), answer((b) => b.length === 2), (raw) => { const [a, b] = P.parse(raw).bytes; return a << 8 | b; }],
  lamp: (c, n) => [P.lamp(c, n), answer((b) => b.length === 1), (raw) => P.parse(raw).bytes[0]],
  read: (c, n, at) => [P.readBytes(c, n, at), answer((b) => b[0] === n && b.length === n + 1), (raw) => P.parse(raw).bytes.slice(1)],
};
/** ask(bytes, match, decode): one question to the unit. The first answer also switches its MIDI output from thru to out. */
async function readPieces(ask, c, object, pieces) {
  await ask(...asks.identify(c));
  const size = await ask(...asks.open(c, object, false)), out = [];
  for (const [at, n] of typeof pieces === 'function' ? pieces(size) : size ? pieces : []) out.push(...await ask(...asks.read(c, n, at)));
  return { size, bytes: Uint8Array.from(out) };
}
const whole = (size) => Array.from({ length: Math.ceil(size / 128) }, (_, i) => [i * 128, Math.min(128, size - i * 128)]);
const viaApi = (api) => (bytes, match, decode) => api.request(bytes, match, decode);
/** The same inside a step of the complete dump. */
const viaDump = (io) => async (bytes, match, decode) => {
  for (let k = 0; k < 3; k++) { const got = io.waitFor(match, 1500); io.send(bytes); const raw = await got; if (raw) return decode(raw); }
  throw new Error('no answer');
};
async function readProgram(api, n) {
  const { size, bytes } = await readPieces(viaApi(api), ch(api.ctx), n, [[0, P.PROGRAM]]);
  if (!size) throw new Error(`${P.programLabel(n)} is empty.`);
  return P.tidyProgram(bytes);
}
async function readInstrument(api) {
  const { size, bytes } = await readPieces(viaApi(api), ch(api.ctx), P.INSTRUMENT + inst, [[0, P.PROGRAM]]);
  if (!size) throw new Error(`The ${INSTRUMENT_NAMES[inst]} instrument plays nothing now.`);
  return P.tidyProgram(bytes);
}

// ------------------------------------------------------------------ program
const list = (names, first = 0) => names.map((n, i) => [i + first, n]);
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const ccOf = (n) => n + (n < 30 ? 2 : 66);
const param = (key, label, group, more = {}) => {
  const [min, max] = P.limits(key), f = P.FIELD[key];
  return { key, label, group, offset: f.at >> 3, size: 1, min, max, control: 'knob', get: (d) => P.get(d, key), set: (d, v) => P.set(d, key, v), ...(min < 0 ? { format: signed } : {}), ...more, help: [more.help, `CC ${ccOf(f.n)}.`].filter(Boolean).join(' ') };
};
const sw = (key, label, group, off, on, help) => param(key, label, group, { control: 'switch', options: [[0, off], [1, on]], help });
const width = (v) => `${Math.round(v < 0 ? (50 * (v + 64)) / 64 : 50 + (50 * v) / 63)}%`, endless = (v) => (v === 63 ? 'Endless' : String(v));
const osc = (n) => [
  sw(`wave${n}`, 'Wave', `Oscillator ${n}`, 'Saws', 'Pulse', n === 1 ? 'Has no effect while Ring mod is on.' : ''),
  param(`transpose${n}`, 'Transpose', `Oscillator ${n}`, { format: (v) => signed(v - 12), help: 'In semitones.' }),
  param(`width${n}`, 'Pulse width', `Oscillator ${n}`, { format: width, help: 'A pulse of 0% is silent: this is how an oscillator is switched off. Saws at 0% are one plain sawtooth.' }),
  param(`pwm${n}`, 'Width mod', `Oscillator ${n}`, { help: 'Below 0 the depth follows the pitch, so it sounds even over the keyboard.' }),
  sw(`source${n}`, 'Mod by', `Oscillator ${n}`, 'Sweep', 'Envelope'),
];
export const PARAMS = [
  ...osc(1), sw('ring', 'Ring mod', 'Oscillator 1', 'Off', 'On', 'Replaces both oscillators by their digital product.'),
  ...osc(2), param('detune', 'Detune', 'Oscillator 2', { help: 'Above 0: sharper by up to a semitone. Below 0: sharper with the same beat over the whole keyboard.' }), sw('sync', 'Sync', 'Oscillator 2', 'Off', 'On', 'To oscillator 1.'),
  param('env2', 'Envelope', 'Oscillator 2', { help: 'The envelope moves the pitch of oscillator 2. Most useful with Sync.' }),
  sw('shape', 'Shape', 'Sweep', 'Sine', 'Square', 'Sine runs free in each voice. Square starts with the key and goes up only: for trills.'),
  param('rate', 'Rate', 'Sweep', { help: 'About 0.1 to 10 Hz.' }), param('delay', 'Vibrato delay', 'Sweep', { help: 'For the oscillators, the pulse width and the filter. The levers and the pedal are not delayed.' }),
  param('vibrato1', 'Osc 1 vibrato', 'Sweep'), param('vibrato2', 'Osc 2 vibrato', 'Sweep', { format: (v) => (v === -64 ? 'As osc 1' : signed(v)) }),
  sw('noise', 'Noise', 'Filter', 'Off', 'On', 'Pink noise into the filter.'), param('cutoff', 'Cutoff', 'Filter'), param('resonance', 'Resonance', 'Filter', { help: 'At 7 the filter sounds by itself.' }),
  param('sweep', 'Sweep depth', 'Filter'), param('envDepth', 'Envelope depth', 'Filter'), param('track', 'Keyboard track', 'Filter', { help: 'At +63 the cutoff follows the keys exactly.' }),
  sw('envTouch', 'Velocity', 'Envelope', 'Fixed', 'Touch'), param('attack', 'Attack', 'Envelope', { help: '0 to 10 seconds.' }), param('decay', 'Decay', 'Envelope', { format: endless }), param('sustain', 'Sustain', 'Envelope'),
  param('sustainDecay', 'Sustain decay', 'Envelope', { format: endless, help: 'From the sustain level to zero, while the key is down.' }), param('release', 'Release', 'Envelope', { format: endless }),
  sw('volTouch', 'Velocity', 'Volume envelope', 'Fixed', 'Touch'), param('volAttack', 'Attack', 'Volume envelope', { help: '0 to 10 seconds.' }), param('volDecay', 'Decay', 'Volume envelope', { format: endless, help: 'To silence, while the key is down.' }), param('volRelease', 'Release', 'Volume envelope', { format: endless }),
  param('volume', 'Volume', 'Playing', { help: 'The level of this program next to others.' }), param('glide', 'Glide', 'Playing', { help: 'Heard while the sustain pedal is down: the keys then play one voice.' }),
  param('modRange', 'Mod lever', 'Playing', { help: 'Vibrato or trill by the modulation lever (CC 1).' }), param('bendRange', 'Bend range', 'Playing', { format: (v) => (v < 0 ? `${-v} held keys` : String(v)), help: 'One octave at the ends. Below 0 only the keys that are held bend.' }),
  param('pitchPedal', 'Pitch', 'Pedal', { format: (v) => (v < 0 ? `${-v} held keys` : String(v)), help: 'One octave at the ends. Below 0 only the keys that are held bend.' }), param('vibPedal', 'Vibrato', 'Pedal'), param('ratePedal', 'Sweep rate', 'Pedal'),
  param('cutoffPedal', 'Cutoff', 'Pedal'), param('volumePedal', 'Volume', 'Pedal', { help: 'At 63 the pedal goes from silence to full.' }), param('pedal', 'Start position', 'Pedal', { help: 'Where the pedal is taken to be when the program is selected. Channel pressure moves the pedal too.' }),
  param('linkMode', 'Link', 'Link and keyboard', { control: 'list', options: list(['None', 'Upper', 'Lower', 'Unison']), generator: false, help: 'Taken when the program is selected on the panel.' }),
  param('linkProgram', 'Link program', 'Link and keyboard', { generator: false, ...programList({ object: 'program', values: Array.from({ length: P.PROGRAMS }, (_, i) => i + 1), label: P.programLabel, slot: (v) => [Math.floor((v - 1) / 12), (v - 1) % 12] }) , control: 'list' }),
  param('split', 'Split', 'Link and keyboard', { control: 'list', generator: false, keyRange: false, options: Array.from({ length: 61 }, (_, i) => [i, noteName(i + 36)]) }),
  sw('range', 'Keyboard range', 'Link and keyboard', 'Normal', 'Octave up', 'For the keys of the unit, not for MIDI.'),
  param('slider', 'Assignable slider', 'Link and keyboard', { control: 'list', generator: false, options: list(['Glide', 'Rate pedal', 'Vibrato pedal', 'Pitch pedal', 'Cutoff pedal', 'Volume pedal', 'Volume', 'Mod lever range', 'Bend lever range', 'Vibrato delay', 'Osc 1 vibrato', 'Osc 2 vibrato', 'Osc 2 env', 'Detune']) }),
];
// for the graph only: with a decay of 63 the volume stays up while the key is down
PARAMS.push({ key: 'volHeld', label: 'Held level', group: 'Volume envelope', offset: 0, size: 1, min: 0, max: 1, hidden: true, readOnly: true, generator: false, get: (d) => (P.get(d, 'volDecay') === 63 ? 1 : 0), set: () => {} });
const isEditOf = (x) => x.object >= P.INSTRUMENT && x.object < P.INSTRUMENT + P.INSTRUMENTS, isProgramOf = (x) => x.object >= 1 && x.object <= P.PROGRAMS, isSequenceOf = (x) => x.object >= P.SEQUENCE && x.object < P.SEQUENCE + P.SEQUENCES;
const numberOf = (bank, i) => bank * 12 + i + 1;

export const programObj = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: P.PROGRAM, cols: 2, init: P.initProgram, params: PARAMS, name: () => '', autoLoad: true, generator: true,
  layout: [{ group: 'Oscillator 1' }, { group: 'Oscillator 2' }, { group: 'Filter' }, { group: 'Sweep' }, { group: 'Envelope' }, { group: 'Volume envelope' }, { group: 'Playing' }, { group: 'Pedal' }, { group: 'Link and keyboard', wide: true }],
  groupInfo: { 'Volume envelope': { envelope: { times: ['volAttack', 'volDecay', 'volRelease'], levels: [1, 'volHeld', 0], sustain: 1 } }, Pedal: { note: 'What the volume or control pedal does.' } },
  note: 'Changes are heard at once, and no switch on the panel is needed for them. The lamps and sliders of the Polaris do not follow. Programs have no names.',
  target: { label: 'Instrument', options: () => INSTRUMENT_NAMES.map((n, i) => [i, n]).filter(([i]) => i !== 2), value: () => inst, set: (v) => { inst = Number(v) || 0; } },
  fetch: readInstrument,
  sendParam: (p, v, _d, ctx) => P.setParam(ch(ctx), inst, P.FIELD[p.key].n, v),
  sendAll: { label: 'Send', title: 'Into the sound that plays now. Nothing is stored.', memory: false, build: (d, ctx) => P.instrumentMsgs(ch(ctx), inst, d) },
  toSyx: (d, ctx) => P.instrumentMsgs(ch(ctx), 0, d),
  fromSyx: (msgs) => { const x = P.writes(msgs).find((w) => (isEditOf(w) || isProgramOf(w)) && w.data.length >= P.PROGRAM); return x ? P.tidyProgram(x.data) : null; },
  receive: (raw, d, ctx) => {
    if (raw[0] === 0xf0) { const x = P.writes([raw]).find((w) => w.object === P.INSTRUMENT + inst && w.data.length === P.PROGRAM); return x ? P.tidyProgram(x.data) : null; }
    if (raw[0] !== (0xb0 | ((ch(ctx) + inst) & 15))) return null;
    const key = P.keyOfController(raw[1]), v = key && P.controllerValue(key, raw[2]); if (!key || v === null) return null;
    const r = Uint8Array.from(d); P.set(r, key, v); return r;
  },
  actions: [
    { label: 'Init', title: 'A plain sound of two sawtooths', run: (api) => { const d = P.initProgram(); api.setData(d); api.send(P.instrumentMsgs(ch(api.ctx), inst, d)); } },
    { label: 'Tune', title: 'The unit tunes its voices: about 8 seconds without sound', sends: false, run: (api) => { if (api.needsConnection()) { api.send([[0xf6]]); api.toast('The Polaris tunes itself. Do not play for about 8 seconds.', 'info', 6000); } return false; } },
  ],
  slots: {
    label: 'Programs', banks: [...'ABCDEFGHIJK'].map((l, i) => [i, `Bank ${l}`]), count: 12, slotLabel: (b, i) => P.programLabel(numberOf(b, i)),
    note: 'The names here only say which places are empty.', namesOnOpen: false,
    recall: (b, i, ctx) => P.select(ch(ctx), inst, numberOf(b, i)),
    fetch: async (api, b, i) => { const d = await readProgram(api, numberOf(b, i)); api.send(P.select(ch(api.ctx), inst, numberOf(b, i))); return d; },
    fetchName: async (api, b, i) => ((await readPieces(viaApi(api), ch(api.ctx), numberOf(b, i), [])).size ? 'Program' : 'Empty'),
    store: (b, i, ctx, d) => P.programMsgs(ch(ctx), numberOf(b, i), d),
    stored: async (api, b, i, d) => { const got = await readProgram(api, numberOf(b, i)), want = P.tidyProgram(d); return got.every((v, k) => v === want[k]); },
  },
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ the eight instruments
const AS_MAIN = P.INSTRUMENT;
const instrumentParams = (i) => {
  const base = { section: `i${i}`, group: INSTRUMENT_NAMES[i], size: 1, inst: i };
  const names = programList({ object: 'program', values: Array.from({ length: P.PROGRAMS }, (_, k) => k + 1), label: P.programLabel, slot: (v) => [Math.floor((v - 1) / 12), (v - 1) % 12] });
  const more = (o) => [...(i ? [[0, 'Off']] : []), ...o, [AS_MAIN, i ? 'As main' : 'Not stored']];
  return [
    { ...base, key: `i${i}_program`, label: 'Program', offset: i * 2, min: i ? 0 : 1, max: AS_MAIN, ...names, control: 'list', ...(names.options ? { options: more(names.options) } : {}), ...(names.dynamic ? { dynamic: (d, ctx) => { const x = names.dynamic(d, ctx); return x?.options ? { ...x, options: more(x.options) } : x; } } : {}) },
    { ...base, key: `i${i}_volume`, label: 'Volume', offset: i * 2 + 1, min: 0, max: 255, control: 'knob', help: 'CC 0, in 256 steps. 192 is the normal level; selecting a program sets it back to that.' },
  ];
};
const instrumentMsg = (d, i, c) => (d[i * 2] ? (i === 0 && d[0] === AS_MAIN ? [] : [P.select(c, i, d[i * 2])]) : i ? [P.remove(c, i)] : []);
const volumeMsg = (d, i, c) => (d[i * 2] ? [P.play(c, i, 0xff, d[i * 2 + 1])] : []);
export const instrumentsObj = {
  key: 'instruments', page: 'Instruments', icon: '▤', label: 'Instruments', size: 16, cols: 3, params: INSTRUMENT_NAMES.flatMap((_, i) => instrumentParams(i)), name: () => '', namesFrom: ['program'], mainlib: false, generator: false,
  init: () => Uint8Array.from({ length: 16 }, (_, k) => (k & 1 ? 192 : k ? 0 : 1)),
  sections: INSTRUMENT_NAMES.map((n, i) => ({ key: `i${i}`, label: n })),
  note: 'Eight sounds can play at once; they share the six voices. They receive on the MIDI channel of the editor and the seven after it: Main, Link, Sequencer and five extra ones (see Settings: Extra channels). The Sequencer instrument is there while a sequence plays.',
  multi: { page: 'MIDI channels', label: 'Instruments', count: 8, section: (i) => `i${i}`, partLabel: (i, ctx) => `${INSTRUMENT_NAMES[i]}${ctx ? ` (${((ch(ctx) + i) & 15) + 1})` : ''}`, on: (i, d) => d[i * 2] > 0, columns: [{ label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }] },
  fetch: async (api) => {
    const d = Uint8Array.from({ length: 16 }, (_, k) => (k & 1 ? 192 : 0)), c = ch(api.ctx); // (one that is off starts at the normal level)
    for (let i = 0; i < 8; i++) { const { size, bytes } = await readPieces(viaApi(api), c, P.INSTRUMENT + i, [[P.PROGRAM, 10]]); if (size) { d[i * 2] = bytes[2] >= 1 && bytes[2] <= P.PROGRAMS ? bytes[2] : AS_MAIN; d[i * 2 + 1] = bytes[9]; } }
    return d;
  },
  sendParam: (p, _v, d, ctx) => (p.label === 'Volume' ? volumeMsg(d, p.inst, ch(ctx)) : [...instrumentMsg(d, p.inst, ch(ctx)), ...volumeMsg(d, p.inst, ch(ctx))]),
  sendAll: { label: 'Send all', title: 'Program and volume of the eight instruments', memory: false, build: (d, ctx) => Array.from({ length: 8 }, (_, i) => [...instrumentMsg(d, i, ch(ctx)), ...volumeMsg(d, i, ch(ctx))]).flat() },
  actions: [{ label: 'All sound off', title: 'Every instrument releases its notes at once', sends: false, run: (api) => { if (api.needsConnection()) api.send(INSTRUMENT_NAMES.map((_, i) => P.squelch(ch(api.ctx), i))); return false; } }],
};

// ------------------------------------------------------------------ settings: the LOWER FUNCTION pages
const S = P.settingAt, bitsOf = (n) => { const out = []; let left = n === 16 ? 16 : n; for (let k = 6; k && left; k--) if (k <= left) { out.push(k); left -= k; } return out; };
export const channelOf = (mask) => { let n = 0; for (let k = 1; k <= 6; k++) if (mask >> (k - 1) & 1) n += k; return ((n + 15) & 15) + 1; };
const setting = (key, label, group, address, more) => ({ key, label, group, offset: S(address), size: 1, min: 0, ...more });
/** press: [letter, number] of the panel. A switch is pressed when it must change; a choice by its own number. */
const flag = (key, label, group, address, letter, number, mask = 255, more = {}) => setting(key, label, group, address, { max: 1, control: 'switch', options: [[0, 'Off'], [1, 'On']], get: (d) => (d[S(address)] & mask ? 1 : 0), set: (d, v) => { d[S(address)] = v ? d[S(address)] | mask : d[S(address)] & ~mask; }, press: (v) => [letter, number, v], ...more });
const choice = (key, label, group, address, letter, options, first, more = {}) => setting(key, label, group, address, { min: options[0][0], max: options[options.length - 1][0], control: 'list', options, press: (v) => [letter, v - options[0][0] + first, v], ...more });
const RATES = ['12', '24', '48', '96', '192'].map((n, i) => [i + 1, `${n} a beat`]), STREAMS = ['Main', 'Link', 'Sequencer'];
export const SETTING_PARAMS = [
  setting('channel', 'Basic channel', 'MIDI', 0xf73, { min: 1, max: 16, control: 'list', options: Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 1)]), get: (d) => channelOf(d[S(0xf73)]), set: (d, v) => { d[S(0xf73)] = bitsOf(v).reduce((m, k) => m | 1 << (k - 1), 0); }, help: 'Main plays on it, Link on the next, Sequencer on the one after. SysEx uses it too: select the same channel on the Connect page.' }),
  choice('extra', 'Extra channels', 'MIDI', 0xf75, 'K', list(['None', '1', '2', '3', '4', '5']), 7, { help: 'For the instruments Extra 1 to 5, from the third channel after the basic one on.' }),
  flag('omni', 'Omni', 'MIDI', 0xf76, 'C', 9), flag('mono', 'Mono', 'MIDI', 0xf77, 'C', 10, 255, { help: 'Each channel plays one voice.' }),
  flag('midiProgram', 'Program changes', 'MIDI', 0xd7e, 'C', 6, 1, { help: 'Sent and received.' }), flag('midiPanel', 'Panel changes', 'MIDI', 0xd7e, 'C', 8, 2, { help: 'Program changes and the controllers of the parameters, sent and received. On: this editor follows the panel.' }),
  ...STREAMS.flatMap((n, i) => [
    flag(`in${i}`, `${n} MIDI in`, 'Connections', 0xd76 + i, 'B', 7 + i, 255, i ? {} : { readOnly: true, help: 'Must be on for this editor, so it can be switched on the unit only.' }), flag(`out${i}`, `${n} MIDI out`, 'Connections', 0xd79 + i, 'B', 10 + i, 255, i ? {} : { help: 'With all three off the output works as thru.' }),
    flag(`local${i}`, `${n} local`, 'Connections', 0xd70 + i, 'B', 1 + i, 255, { help: 'On after every power on.' }), flag(`chroma${i}`, `${n} Chroma out`, 'Connections', 0xd73 + i, 'B', 4 + i),
  ]),
  flag('chromaProgram', 'Program changes', 'Chroma interface', 0xd7d, 'C', 5, 1), flag('chromaPanel', 'Panel changes', 'Chroma interface', 0xd7d, 'C', 7, 2),
  choice('metronome', 'Metronome', 'Clock', 0x47d, 'H', ['Own clock', 'Follows the sync input', 'Follows MIDI clock'].flatMap((a, i) => ['', 'sync out', 'MIDI clock out', 'sync and MIDI out'].map((b, k) => [i * 4 + k, [a, b].filter(Boolean).join(', ')])), 1),
  choice('syncIn', 'Sync input', 'Clock', 0xd56, 'I', RATES, 1), flag('syncInPolarity', 'Input polarity', 'Clock', 0xd5a, 'I', 6, 255, { options: [[0, 'Normal'], [1, 'Inverted']] }), flag('syncInLevel', 'Input level', 'Clock', 0xd5b, 'I', 12, 255, { options: [[0, 'Normal'], [1, 'Changed']] }),
  choice('syncOut', 'Sync output', 'Clock', 0xd62, 'J', RATES, 1), flag('syncOutPolarity', 'Output polarity', 'Clock', 0xd67, 'J', 6, 255, { options: [[0, 'Normal'], [1, 'Inverted']] }), choice('syncLimit', 'Output limit', 'Clock', 0xd63, 'J', list(['1200 Hz', '600 Hz', '400 Hz', '300 Hz', '200 Hz', '150 Hz']), 7),
  ...[['Stop', 0x10f7], ['Record', 0x10f8], ['Play', 0x10f9], ['Switch', 0x14a8], ['Error', 0x1050]].map(([n, a], i) => setting(`click${i}`, i < 3 ? `Metronome: ${n}` : n === 'Switch' ? 'Switch press' : 'Error tone', 'Click volumes', a, { max: 255, control: 'knob', slide: i + 1 })),
];
/** What to press on the panel to go from one state to the other: [{keys, slide?, channel}], the last channel is the unit's new one. */
export function pressList(from, to, c) {
  const out = [], pages = new Map(), add = (letter, x) => { if (!pages.has(letter)) pages.set(letter, []); pages.get(letter).push(x); };
  for (const p of SETTING_PARAMS) {
    const read = (d) => (p.get ? p.get(d) : d[p.offset]), a = read(from), b = read(to); if (a === b || p.readOnly || p.key === 'channel') continue;
    if (p.slide) add('A', { number: p.slide, slide: b }); else { const [letter, number] = p.press(b); add(letter, { number }); }
  }
  for (const [letter, list] of pages) out.push({ channel: c, letter, list });
  let mask = from[S(0xf73)], now = c; const want = to[S(0xf73)], keys = [];
  if (channelOf(mask) !== channelOf(want)) for (let k = 1; k <= 6; k++) if ((mask ^ want) >> (k - 1) & 1) { keys.push({ number: k, channel: now }); mask ^= 1 << (k - 1); now = channelOf(mask) - 1; }
  if (keys.length) out.push({ channel: c, letter: 'K', list: keys, end: now });
  return { pages: out, channel: now };
}
export function pressMsgs({ pages }) {
  return pages.flatMap((p) => [P.press(p.channel, P.KEY.lower), P.press(p.channel, P.KEY.letter(p.letter)),
    ...p.list.flatMap((x) => [P.press(x.channel ?? p.channel, P.KEY.number(x.number)), ...(x.slide === undefined ? [] : [P.slider(x.channel ?? p.channel, x.slide)])]), P.press(p.end ?? p.channel, P.KEY.lower)]);
}
async function readSettings(ask, c) {
  const revision = await ask(...asks.identify(c));
  if (!P.SETTINGS_REVISIONS.includes(revision)) throw new Error(`This Polaris has revision ${revision} of its program. The settings can be read from revisions 9 to 11 only.`);
  const { bytes } = await readPieces(ask, c, P.RAM, [...P.PIECES.map(([a, n]) => [a - 4, n]), [P.LAMPS.address - 4, P.LAMPS.count]]);
  return { data: bytes.slice(0, P.SETTINGS), lamps: bytes.slice(P.SETTINGS) };
}
/** Puts the panel into its normal state: the switches would do something else inside a function. */
async function panelReady(api, ask, c) {
  for (let k = 0; k < 3; k++) {
    const { data, lamps } = await readSettings(ask, c), lit = ([byte, bit]) => lamps[byte] & bit;
    const other = lamps.some((v, i) => v & ~(i === 4 ? 5 : i === 5 ? 4 : 0)); // (Stop, Record and Play flash with the metronome)
    if (!other) return data;
    if (lit(P.LAMPS.lower)) api.send(P.press(c, P.KEY.lower)); else if (lit(P.LAMPS.upper)) api.send(P.press(c, P.KEY.upper)); else break;
    await wait(120);
  }
  throw new Error('A switch on the Polaris flashes: it waits for the next switch. Finish that on the panel, then try again.');
}
async function applySettings(api) {
  if (!api.needsConnection({ both: true })) return false;
  const want = Uint8Array.from(api.data), ask = viaApi(api), c = ch(api.ctx), from = await panelReady(api, ask, c), todo = pressList(from, want, c);
  if (!todo.pages.length) { api.toast('The Polaris has these settings already', 'info', 2500); return true; }
  if (todo.channel !== c && !(await api.confirm('Change the basic channel', `The Polaris goes to MIDI channel ${todo.channel + 1}. Then select channel ${todo.channel + 1} on the Connect page.`, 'Change'))) return false;
  api.send(pressMsgs(todo)); await api.g.client?.drain?.(); await wait(api.g.demo ? 0 : 250);
  const { data } = await readSettings(ask, todo.channel), wrong = pressList(data, want, todo.channel).pages.length;
  api.setData(data); api.toast(wrong ? 'Not every setting was taken. The page shows what the Polaris has now.' : 'Settings sent and read back', wrong ? 'warn' : 'good', wrong ? 6000 : 2500);
  return true;
}
export const settingsObj = {
  key: 'settings', page: 'Settings', icon: '⚙', label: 'Settings', size: P.SETTINGS, cols: 2, params: SETTING_PARAMS, name: () => '', notLive: true, mainlib: false, generator: false,
  init: () => { const d = new Uint8Array(P.SETTINGS), put = (a, v) => { d[S(a)] = v; }; for (const a of [0xd70, 0xd71, 0xd72, 0xd76, 0xd77, 0xd78]) put(a, 255); put(0xf73, 1); put(0xd56, 2); put(0xd62, 2); return d; },
  note: 'The LOWER FUNCTION pages of the panel. Send settings presses the switches of the Polaris for you, then reads them back. Needs revision 9, 10 or 11 of its program.',
  fetch: async (api) => (await readSettings(viaApi(api), ch(api.ctx))).data,
  actions: [{ label: 'Send settings', title: 'Presses the switches that must change, then reads the settings back', sends: true, run: applySettings }],
};

// ------------------------------------------------------------------ demo mode: a Polaris in memory, with programs of our own
function demoProgram(k) {
  const d = P.initProgram(), put = (o) => { for (const x in o) P.set(d, x, o[x]); }, kind = k % 6;
  if (kind === 1) put({ wave1: 1, wave2: 1, width1: -20, width2: 0, pwm1: 25, pwm2: 30, attack: 30, volAttack: 24, release: 40, volRelease: 38, cutoff: 70, envDepth: 20 });
  if (kind === 2) put({ transpose1: 0, transpose2: 12, cutoff: 34, resonance: 3, envDepth: 44, decay: 22, sustain: 10, volTouch: 1, volDecay: 50 });
  if (kind === 3) put({ sync: 1, transpose2: 19, env2: 40, decay: 26, sustain: 0, envDepth: 30, cutoff: 90 });
  if (kind === 4) put({ wave1: 1, width1: -64, wave2: 1, width2: -64, noise: 1, resonance: 6, track: 63, cutoff: 60, sweep: 12, rate: 30 });
  if (kind === 5) put({ ring: 1, width1: -30, width2: 10, transpose2: 17, volDecay: 34, volRelease: 30, envTouch: 1, envDepth: 25 });
  P.set(d, 'rate', 60 + (k % 40)); return d;
}
const demoSequence = () => P.encodeSequence({ tempo: 112, program: 3, chain: 1, ticks: 384, events: [0, 7, 12, 7, 3, 7, 10, 15].flatMap((n, i) => [{ tick: i * 48, msg: 40 + n, value: 40 }, { tick: i * 48 + 36, msg: 40 + n, value: 0x60 }]) });
export function simulate() {
  const objects = new Map(), ram = new Uint8Array(0x4000), init = settingsObj.init(); let at = 0, open = 0, write = false, page = '', pick = 0;
  for (const [a, n] of P.PIECES) { ram.set(init.subarray(at, at + n), a); at += n; }
  for (let n = 1; n <= P.PROGRAMS; n++) if (n < 121) objects.set(n, demoProgram(n)); objects.set(P.SEQUENCE, demoSequence());
  const make = (i, n) => { const d = new Uint8Array(143), src = n >= P.INSTRUMENT ? objects.get(P.INSTRUMENT) : objects.get(n) ?? P.initProgram(); d.set(src.subarray(0, 44)); d[46] = n >= P.INSTRUMENT ? 0 : n; d[53] = 192; objects.set(P.INSTRUMENT + i, d); }; make(0, 1);
  const st = { objects, ram, tuned: 0 }, base = () => channelOf(ram[0xf73]) - 1, reply = (s) => [P.text(base(), `=${s}`)], x = (n) => n.toString(16).toUpperCase().padStart(2, '0');
  const lamps = () => { ram.fill(0, 0x1688, 0x1690); if (page === 'lower') ram[0x168e] = 4; else if (page) ram.set([0x38, 0x38, 0x38, 0x38, 0x38, 0x38, 0x3c, 0x18], 0x1688); };
  const press = (k) => {
    const flip = (a, m = 255) => { ram[a] ^= m; };
    if (k === P.KEY.play) { if (st.playing) flip(P.METRONOME); st.playing = true; } if (k === P.KEY.stop) { flip(P.METRONOME); st.playing = false; }
    if (k === P.KEY.lower) page = page ? '' : 'lower'; else if (page && k >= 0x25 && k <= 0x2f) page = 'ABCDEFGHIJK'[k - 0x25]; else if (page && k >= 0x30) {
      const n = k - 0x2f; pick = n;
      if (page === 'B') flip(0xd6f + n); if (page === 'C') { if (n === 9) flip(0xf76); if (n === 10) flip(0xf77); if (n === 5) flip(0xd7d, 1); if (n === 7) flip(0xd7d, 2); if (n === 6) flip(0xd7e, 1); if (n === 8) flip(0xd7e, 2); }
      if (page === 'H') ram[0x47d] = n - 1; if (page === 'I') { if (n < 6) ram[0xd56] = n; if (n === 6) flip(0xd5a); if (n === 12) flip(0xd5b); } if (page === 'J') { if (n < 6) ram[0xd62] = n; if (n === 6) flip(0xd67); if (n > 6) ram[0xd63] = n - 7; }
      if (page === 'K') { if (n < 7) flip(0xf73, 1 << (n - 1)); else ram[0xf75] = n - 7; }
    }
    lamps();
  };
  return { state: st, handle(raw) {
    if (raw[0] === 0xf6) st.tuned++;
    const kind = raw[0] & 0xf0, i = ((raw[0] & 15) - base()) & 15;
    if (kind === 0xb0 && i < 8 && objects.has(P.INSTRUMENT + i) && ram[0xd7e] & 2) { const k = P.keyOfController(raw[1]), v = k && P.controllerValue(k, raw[2]); if (k && v !== null) P.set(objects.get(P.INSTRUMENT + i), k, v); }
    if (kind === 0xc0 && i < 8 && raw[1] && ram[0xd7e] & 3) make(i, raw[1]);
    if (raw[0] !== 0xf0) return [];
    const m = P.parse(raw); if (!m || (m.channel !== base() && !ram[0xf76])) return [];
    if (m.kind === 'identify') return [P.text(base(), '=030B"Polaris"')];
    if (m.kind === 'open') { open = m.object; write = m.write; const n = open ? objects.get(open)?.length ?? 0 : 0x3ffc; return reply(x(n >> 8) + x(n & 255)); }
    if (m.kind === 'read') { const src = open ? objects.get(open) ?? [] : ram.subarray(4); return reply(x(m.count) + Array.from({ length: m.count }, (_, k) => x(src[m.at + k] ?? 0)).join('')); }
    if (m.kind === 'led') return reply(x(m.led === (st.playing ? 3 : 1) ? 1 : 0));
    if (m.kind === 'write' && write) { const d = open ? objects.get(open) : null; if (d) m.data.forEach((v, k) => { if (m.at + k < d.length) d[m.at + k] = v; }); }
    if (m.kind === 'create' && m.size && !objects.has(m.object)) objects.set(m.object, new Uint8Array(m.size));
    if (m.kind === 'stream') {
      const o = P.INSTRUMENT + m.inst, d = objects.get(o);
      if (m.stream === 0x16 && m.msg === 0x0c) press(m.value);
      else if (m.stream === 0x17 && page === 'A') ram[[0x10f7, 0x10f8, 0x10f9, 0x14a8, 0x1050][pick - 1]] = m.value;
      else if (m.stream === 0x1e && m.msg === 0x7f && m.value === 0xff) { if (m.inst) objects.delete(o); } else if (m.stream === 0x1e && m.msg === 0x7f && m.value) make(m.inst, m.value);
      else if (m.stream === 0x1e && d) { const k = Object.keys(P.FIELD).find((y) => P.FIELD[y].n === m.msg - 0x80); if (k) P.set(d, k, P.limits(k)[0] < 0 && m.value > 127 ? m.value - 256 : m.value); else if (m.msg === 0xff) d[53] = m.value; else if (m.msg === 0x7e && m.value >= 1 && m.value <= P.PROGRAMS) objects.set(m.value, d.slice(0, 44)); }
    }
    return [];
  } };
}

// ------------------------------------------------------------------ the definition
const what = (o) => (o === 0 ? 'its memory' : o <= P.PROGRAMS ? `program ${P.programLabel(o)}` : o < P.SEQUENCE ? `the sound of ${INSTRUMENT_NAMES[o - P.INSTRUMENT]}` : o < P.SEQUENCE + 12 ? `sequence ${o - P.SEQUENCE + 1}` : `object ${o}`);
function describe(raw) {
  const m = P.parse(P.splitParts(raw)[0] ?? raw); if (!m) return null;
  const t = { identify: 'who are you?', identity: `revision ${m.revision}`, answer: 'answer', open: `opens ${what(m.object)}${m.write ? ' for writing' : ''}`, create: `makes ${what(m.object)}`, read: `asks for ${m.count} bytes`, write: `writes ${m.data?.length} bytes`, led: 'asks for a lamp', delete: 'deletes', stream: m.stream === 0x16 ? `presses switch ${m.value}` : m.msg === 0x7e && m.value !== 255 ? `stores into ${P.programLabel(m.value)}` : 'message to an instrument' }[m.kind];
  return `Polaris: ${t}`;
}
const readStep = (object, label, entry) => ({
  label, group: entry, entry, silentOk: true, expect: 1, seconds: entry === 'Programs' ? 0.2 : 1, timeout: 2000, accept: () => false,
  run: async (io) => {
    const { size, bytes } = await readPieces(viaDump(io), ch(io.ctx), object, whole);
    if (!size) return [];
    return object <= P.PROGRAMS ? P.programMsgs(0, object, bytes.slice(0, P.PROGRAM)) : P.sequenceMsgs(0, object - P.SEQUENCE + 1, bytes);
  },
});
/** A sequence goes only into an empty place, or over one of the same length: the unit writes into what is there and cannot make it longer. */
export async function beforeWrite(api, msgs) {
  const seqs = msgs.map((m) => P.parse(m)).filter((m) => m?.kind === 'create' && isSequenceOf(m)); if (!seqs.length || !api.needsConnection({ both: true })) return !seqs.length;
  const ask = viaApi(api), c = ch(api.ctx); await ask(...asks.identify(c));
  for (const m of seqs) {
    const size = await ask(...asks.open(c, m.object, false)), n = m.object - P.SEQUENCE + 1;
    if (size && size !== m.size) { api.toast(`Nothing was sent: the Polaris has another sequence ${n}. Erase it first: UPPER FUNCTION, G, ${n}.`, 'warn', 9000); return false; }
  }
  return true;
}
export default {
  coverage: 'Edits, reads and stores all 132 programs; the eight instruments with program and volume; the settings of the LOWER FUNCTION pages; the 12 sequences, also as MIDI files. Not over MIDI: the sliders and lamps do not follow, cassette. Checked with its own program (revisions 9, 10 and 11) in an emulator, not on hardware.',
  sysex: { manufacturer: [0x08] }, deviceId: false, identity: false, minGap: 2,
  gapAfter: (m) => { const x = m[0] === 0xf0 ? P.parse(m) : null; return m[0] === 0xf6 ? 200 : x?.kind === 'stream' && (x.stream === 0x16 || x.stream === 0x17) ? (x.value === P.KEY.number(5) && x.stream === 0x16 ? 400 : 40) : 0; }, // (switch 5 can start the error tone: the unit drops a new volume for it until the tone is over)
  simulate, describe, beforeWrite,
  recognise: (raw) => { const m = P.parse(P.splitParts(raw)[0]); return !!m && ['open', 'write', 'create', 'identity'].includes(m.kind); },
  isOwn: (raw) => !!P.parse(P.splitParts(raw)[0]), isRequest: (raw) => ['identify', 'read', 'led'].includes(P.parse(raw)?.kind),
  rewriteOnSend: (m, ctx) => (P.parse(P.splitParts(m)[0]) && (m[2] !== ch(ctx) || P.splitParts(m).length > 1) ? P.splitParts(m).map((x) => P.onChannel(x, ch(ctx))) : null),
  unitSetup: [
    { name: 'Main MIDI in', value: 'On', where: 'LOWER FUNCTION, B, 7', need: 'everything in this editor.', required: true, more: 'The lamp of switch 7 shows it. Press LOWER FUNCTION again to leave.' },
    { name: 'Basic channel', value: 'The channel of this editor', where: 'LOWER FUNCTION, K, 1 to 6', need: 'everything in this editor.', required: true, more: 'The channel is the sum of the switches that are lit: 1 for channel 1, 6 and 4 for channel 10. None lit is channel 16.' },
    { name: 'MIDI panel switch', value: 'On', where: 'LOWER FUNCTION, C, 8', need: 'the editor to follow the panel, and program changes.', more: 'Main MIDI out (LOWER FUNCTION, B, 10) must be on too.' },
  ],
  credits: { text: 'Paul DeRocco, David Clarke and the authors of rhodeschroma.com published the manuals and notes on the messages of the Polaris. We used them for reference and checking only; no code was copied. Thanks to all.', link: 'rhodeschroma.com', href: 'https://www.rhodeschroma.com/' },
  libraryItems: (msgs) => P.writes(msgs).flatMap((x, k) => {
    const key = String(k);
    if (isSequenceOf(x)) return [{ key, label: `Sequence ${x.object - P.SEQUENCE + 1}`, name: '', object: null, msgs: x.msgs }];
    if ((isProgramOf(x) || isEditOf(x)) && x.data.length >= P.PROGRAM) return [{ key, label: isEditOf(x) ? 'Edited program' : `Program ${P.programLabel(x.object)}`, name: '', object: 'program', data: P.tidyProgram(x.data), msgs: x.msgs }];
    return [];
  }),
  objects: [programObj, instrumentsObj, settingsObj],
  pages: [{ key: 'sequences', label: 'Sequences', icon: '♫', view: (root, g) => {
    let v = null, gone = false;
    import('./rhodes-polaris-sequences-view.js').then((m) => { if (!gone) v = m.sequencesView(root, g); }).catch((err) => g.error(err, 'Sequences page'));
    return { destroy: () => { gone = true; v?.destroy?.(); } };
  } }],
  requests: [{ label: 'Revision', bytes: (ctx) => P.identify(ch(ctx)) }],
  fullDump: [...Array.from({ length: P.PROGRAMS }, (_, i) => readStep(i + 1, `Program ${P.programLabel(i + 1)}`, 'Programs')), ...Array.from({ length: P.SEQUENCES }, (_, i) => readStep(P.SEQUENCE + i, `Sequence ${i + 1}`, 'Sequences'))],
  midiNotes: [
    'It has no names: programs are A1 to K12. A program change of 1 to 127 selects A1 to K7; 0 switches the instrument off.',
    'CC 0 is the volume, and CC 2 to 31 and 96 to 115 are the parameters (with MIDI panel switch on). A keyboard that sends bank selects can make it silent.',
    'Channel pressure works as the pedal.',
    'After Get from device the MIDI output works as an output, not as thru, until the power goes off or a MIDI out switch changes.',
  ],
};
export { readPieces, readSettings, asks, whole, viaApi, panelReady, ch, demoSequence };
export const _test = { ch, readStep, applySettings, demoProgram, demoSequence, instrument: (n) => { if (n !== undefined) inst = n; return inst; } };
