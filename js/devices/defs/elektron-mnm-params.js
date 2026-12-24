// Elektron Monomachine: every setting of a kit and of the global slots with the unit's own texts and ranges (OS 1.32B),
// and the message that changes it on the unit. Settings without a message are marked `stored`: they reach the unit with
// Store only.
import { MACHINES, TEXTS, PAGE_KINDS, PAGE_DEFAULTS, ASSIGN_DEFAULTS, TARGET_PAGES, TARGETS, LENGTHS, PROGRAMS } from './elektron-mnm-data.js';
import { KIT, GLOBAL, msg } from './elektron-mnm-format.js';

export const TRACKS = ['Track 1', 'Track 2', 'Track 3', 'Track 4', 'Track 5', 'Track 6'];
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
const signed = (v) => (v > 64 ? `+${v - 64}` : String(v - 64)), plus = (v) => (v > 0 ? `+${v}` : String(v));
const list = (...t) => t.map((x, i) => [i, x]);
const T = range(6);

// ---------------------------------------------------------------- what a unit's editor state holds
const states = new WeakMap();
/** base: the base channel (undefined: not read, null: none), slots shown and in use; one per connected unit. */
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x ?? states;
  if (!states.has(key)) states.set(key, { base: undefined, span: 6, midi: null, global: 0, kit: null, pattern: null, song: null });
  return states.get(key);
}
/** What the editor needs of the global slot in use. */
export function useGlobal(ctx, d) {
  const st = stateOf(ctx), G = GLOBAL;
  st.base = d[G.base] > 15 ? null : d[G.base]; st.span = Math.min(6, d[G.span]);
  st.midi = T.map((t) => (d[G.seqCh + t] > 15 ? null : d[G.seqCh + t]));
  return st;
}

// ---------------------------------------------------------------- machines
const byId = new Map(MACHINES.map(([id, name, params, defaults, kinds, choices]) => [id, {
  id, name, params: params.split(',').map((x) => x || null), defaults: defaults.match(/../g).map((x) => parseInt(x, 16)), kinds: [...kinds].map((x) => parseInt(x, 16)),
  choices: choices.split(',').map((x) => (x ? x.split(':').map(Number) : null)),
}]));
export const machine = (id) => byId.get(id) ?? byId.get(0);
const MK2 = (id) => id >= 32;
export const machineText = (id) => (byId.has(id) ? `${machine(id).name}${MK2(id) ? ' (MKII)' : ''}` : `GND-GND (${id})`);
export const MACHINE_OPTIONS = MACHINES.map(([id]) => [id, machineText(id)]);
export const isFx = (id) => machine(id).name.startsWith('FX-');
export const PAGES = ['Synthesis', 'Amplifier', 'Filter', 'Effects', 'LFO 1', 'LFO 2', 'LFO 3', 'MIDI'];
/** The name of parameter i of a page on a machine's track, as on the unit; null: none there. */
export const paramName = (id, page, i) => (page === 0 ? machine(id).params[i] : TARGETS[page + 1][i]);
/** Values that pick one of n: the unit takes value * n / 128. The value held now stands for its own choice. */
const picks = (texts, v) => texts.map((t, i) => [Math.floor((v * texts.length) / 128) === i ? v : Math.ceil((i * 128) / texts.length), t]);
const LFO_TRIGS = ['FREE', 'TRIG', 'HOLD', 'ONE', 'HALF'], WAVES = ['TRI', 'ITRI', 'SAW', 'ISAW', 'SQR', 'ISQR', 'EXP', 'IEXP', 'RMP', 'IRMP', 'RND'], MULTS = ['1X', '2X', '4X', '8X', '16X', '32X', '64X'];
/** What an LFO or an assignment can move on a page of a machine's track. */
export const targetNames = (id, page) => TARGETS[page].map((t, i) => (page === 1 ? paramName(id, 0, i) ?? '---' : t));
const HELP = {
  TUNE: 'Tuning', INP: 'Input level', PW: 'Pulse width', PWAD: 'Pulse width modulation depth', PWRS: 'Pulse width modulation starts again with each trig', MOD: 'Modulation between oscillator and modulator', MSRC: 'Where the modulator\'s frequency comes from', MFRQ: 'Modulator frequency', UNIL: 'Unison level', UNIW: 'Unison width', UNIX: 'Unison detune mix', SUB1: 'Level of the sub oscillator 1', SUB2: 'Level of the sub oscillator 2',
  WAVE: 'Waveform', WP: 'Waveform position', WPM: 'Waveform position modulation', WPRS: 'The modulation starts again with each trig', SYNC: 'Oscillator sync', SFRQ: 'Sync frequency', PTCH: 'Pitch', STRT: 'Start', RTRG: 'Retrigger', RTIM: 'Retrigger time',
  '1FRQ': 'Operator 1: frequency ratio', '1FIN': 'Operator 1: fine tuning', '1ENV': 'Operator 1: envelope', '1FB': 'Operator 1: feedback', '1FEN': 'Operator 1: frequency envelope', '1VOL': 'Operator 1: level', '1VEN': 'Operator 1: level envelope', '2FRQ': 'Operator 2: frequency ratio', '2ENV': 'Operator 2: envelope', '2VOL': 'Operator 2: level', '2FB': 'Operator 2: feedback', '3FRQ': 'Operator 3: frequency ratio', '3ENV': 'Operator 3: envelope', TONE: 'Tone',
  VOC1: 'First vowel', VOC2: 'Second vowel', 'V-SW': 'Vowel switch', VOIC: 'Voiced or unvoiced', CONS: 'Consonant', CLEN: 'Consonant length', CVOL: 'Consonant volume', PCH2: 'Interval of voice 2, in semitones or as a ratio', PCH3: 'Interval of voice 3, in semitones or as a ratio', PCH4: 'Interval of voice 4, in semitones or as a ratio', CHRL: 'Chorus level', CHRW: 'Chorus width',
  WAV1: 'First waveform', WAV2: 'Second waveform', MIX: 'Mix', TIME: 'Time', BR1: 'Bit rate reduction 1', BR2: 'Bit rate reduction 2', WID: 'Width', DEL: 'Delay', DEP: 'Depth', SPD: 'Speed', FB: 'Feedback', LP: 'Low pass filter', HP: 'High pass filter', CNTR: 'Centre', THRS: 'Threshold', RAT: 'Ratio', GAIN: 'Gain', RMS: 'Level detection', GATE: 'Gate', DAMP: 'Damping', EXT: 'External modulator',
};
const PAGE_HELP = [null,
  ['Attack time', 'Hold time', 'Decay time', 'Release time', 'Distortion', 'Volume of the machine', 'Pan', 'Portamento time'],
  ['Filter base frequency', 'Filter width: the low pass above the base', 'Resonance of the high pass', 'Resonance of the low pass', 'Filter envelope attack', 'Filter envelope decay', 'How far the envelope moves the base', 'How far the envelope moves the width'],
  ['EQ frequency', 'EQ gain', 'Sample rate reduction', 'Delay time', 'Send to the delay', 'Delay feedback', 'Filter base of the delay', 'Filter width of the delay'],
  ...Array(3).fill(['The page this LFO moves', 'The parameter it moves', 'FREE: runs on. TRIG: starts again with each trig. HOLD: each trig takes one value. ONE: runs once. HALF: runs half a cycle', 'Waveform', 'Speed multiplier', 'Speed, in the tempo', 'Interlace: thins out the wave', 'Depth']),
  ['Note length', 'Velocity', 'Pitch bend', 'Program change sent', 'Value of the first controller. Its number is in the global slot', 'Value of the second controller', 'Value of the third controller', 'Value of the fourth controller'],
];
const COMMON = { min: 0, max: 127, options: undefined, format: undefined, hidden: false, help: undefined };
/** How parameter i of a page is shown on a track with machine `id`: { label, options | min, max, format, hidden, help }. */
export function paramView(id, page, i, v = 0, before = 0) {
  const label = paramName(id, page, i);
  if (!label) return { ...COMMON, label: `Parameter ${i + 1}`, hidden: true };
  const out = { ...COMMON, label, help: page ? PAGE_HELP[page][i] : HELP[label] };
  if (page === 0) {
    const m = machine(id), c = m.choices[i];
    if (c) { const texts = TEXTS[c[1]]; return c[0] === 128 ? { ...out, format: (x) => texts[x] ?? String(x) } : { ...out, options: picks(texts, v) }; }
    return m.kinds[i] & 4 ? { ...out, format: signed } : out;
  }
  if (page >= 4 && page <= 6 && i < 5) return { ...out, options: picks(i === 0 ? TARGET_PAGES : i === 1 ? targetNames(id, Math.floor((before * 9) / 128)) : [LFO_TRIGS, WAVES, MULTS][i - 2], v) };
  if (page === 7 && i === 0) return { ...out, format: (x) => LENGTHS[x] ?? String(x) };
  if (page === 7 && i === 3) return { ...out, options: PROGRAMS.map((t, x) => [x, t]) };
  return Number(PAGE_KINDS[page][i]) & 4 ? { ...out, format: signed } : out;
}

// ---------------------------------------------------------------- kit
export const at = (t, page, i) => KIT.params + 72 * t + 8 * page + i;
export const machineOf = (d, t) => d[KIT.machine + t];
/** Another machine on a track, as the unit's own message does it: the synthesis page starts with the machine's values; with `all` the other pages too. */
export function setMachine(d, t, id, all = false) {
  d[KIT.machine + t] = id;
  d.set(machine(id).defaults, at(t, 0, 0));
  if (all) [0, 1, 2, 3, 3, 3].forEach((k, p) => d.set(PAGE_DEFAULTS[k], at(t, p + 1, 0)));
}
const CC_BASE = [48, 56, 72, 80, 88, 104, 112];
/** The controller of a track's parameter (pages 0-6) or level (page -1); null: no message (base channel not known or off). */
export function trackCc(ctx, t, page, i, v) {
  const { base, span } = stateOf(ctx);
  return base === undefined || base === null || t >= span ? null : [0xb0 | ((base + t) & 15), page < 0 ? 7 : CC_BASE[page] + i, v];
}
/** [page, i] of a controller, [-1] for the level. */
export function ccParam(c) {
  if (c === 7) return [-1, 0];
  if (c === 10) return [1, 6];
  const p = CC_BASE.findIndex((x) => c >= x && c < x + 8);
  return p < 0 ? null : [p, c - CC_BASE[p]];
}
const INPUTS = list('NEIBOR', 'INP A', 'INP B', 'INP AB', 'BUS AB', 'BUS CD', 'BUS EF'), ROUTE = [0x10, 0x50, 0x90, 0xd0, 8, 8, 8];
const busAt = (d) => (d[KIT.bus] << 8) | d[KIT.bus + 1];
export function inputOf(d, t) {
  const r = d[KIT.route + t];
  return r & 8 ? 3 + Math.max(1, (busAt(d) >> (2 * t)) & 3) : r & 0x10 ? r >> 6 : 0;
}
export function setInput(d, t, v) {
  d[KIT.route + t] = (d[KIT.route + t] & 7) | ROUTE[v];
  const b = (busAt(d) & ~(3 << (2 * t))) | ((v > 3 ? v - 3 : 0) << (2 * t));
  d[KIT.bus] = b >> 8; d[KIT.bus + 1] = b & 255;
}
/** What changes a track's outputs or input on the unit. */
export const routeMsg = (d, t) => msg(0x5c, t, d[KIT.route + t] & 7, ...(isFx(machineOf(d, t)) ? [inputOf(d, t)] : []));
const sec = (t) => `t${t}`, OFF_ON = list('OFF', 'ON');
/** A setting no message carries: it reaches the unit with Store. */
const stored = (p) => ({ ...p, stored: true, send: () => null });
const SOURCES = ['JOY R', 'JOY L', 'JOY U', 'JOY D', 'KEY VEL', 'KEY TRK'];
const trackParams = (t) => [
  {
    key: `t${t}.machine`, label: 'Machine', group: 'Machine', section: sec(t), offset: KIT.machine + t, options: MACHINE_OPTIONS,
    help: 'A new machine starts with its own synthesis values, as on the unit. The machines marked MKII need that unit.',
    set: (d, v) => { if (v !== machineOf(d, t)) setMachine(d, t, v); }, send: (v) => msg(0x5b, t, v, 0),
  },
  { key: `t${t}.level`, label: 'Level', group: 'Machine', section: sec(t), offset: KIT.level + t, min: 0, max: 127, send: (v, ctx) => trackCc(ctx, t, -1, 0, v) },
  ...['AB', 'CD', 'EF'].map((x, b) => ({ key: `t${t}.out${x}`, label: `Out ${x}`, group: 'Machine', section: sec(t), offset: KIT.route + t, shift: b, bits: 1, options: OFF_ON, control: 'switch', help: `The track plays on the outputs ${x}`, send: (_v, _ctx, d) => routeMsg(d, t) })),
  { key: `t${t}.input`, label: 'Input', group: 'Machine', section: sec(t), offset: KIT.route + t, options: INPUTS, help: 'What an effect machine works on. NEIBOR: the track before', get: (d) => inputOf(d, t), set: (d, v) => setInput(d, t, v), dynamic: (d) => ({ hidden: !isFx(machineOf(d, t)) }), send: (_v, _ctx, d) => routeMsg(d, t) },
  ...range(8).flatMap((page) => range(8).map((i) => {
    const p = {
      key: `t${t}.${page}.${i}`, label: page ? paramName(0, page, i) : `Parameter ${i + 1}`, group: PAGES[page], section: sec(t), offset: at(t, page, i), min: 0, max: 127,
      dynamic: (d) => paramView(machineOf(d, t), page, i, d[at(t, page, i)], d[at(t, page, 0)]),
    };
    return page === 7 ? stored(p) : { ...p, send: (v, ctx) => trackCc(ctx, t, page, i, v) };
  })),
  stored({ key: `t${t}.trigPos`, label: 'TRIG POS', group: 'Trig and keys', section: sec(t), offset: KIT.trig + t, options: [[0xff, '---'], ...TRACKS.map((x, i) => [i, x]).filter(([i]) => i !== t)], help: 'A track that is played whenever this one is' }),
  ...[['legatoAmp', 'LEGATO AMP', 'A tied note starts the amplifier envelope again'], ['legatoFlt', 'LEGATO FLT', 'A tied note starts the filter envelope again'], ['legatoLfo', 'LEGATO LFO', 'A tied note starts the LFOs again'], ['lpf', 'KEY LPF', 'The low pass follows the keys'], ['hpf', 'KEY HPF', 'The high pass follows the keys']]
    .map(([k, label, help]) => stored({ key: `t${t}.${k}`, label, group: 'Trig and keys', section: sec(t), offset: KIT[k], shift: t, bits: 1, options: OFF_ON, control: 'switch', help })),
  stored({ key: `t${t}.porta`, label: 'PORTAMENTO', group: 'Trig and keys', section: sec(t), offset: KIT.porta, shift: t, bits: 1, options: list('ONLY LEGATO', 'ALWAYS'), help: 'When notes glide' }),
  ...[['mirrorX', 'JOY L/R mirror', 'Left moves the same as right, the other way'], ['mirrorY', 'JOY U/D mirror', 'Down moves the same as up, the other way']]
    .map(([k, label, help]) => stored({ key: `t${t}.${k}`, label, group: 'Joystick and keys', section: sec(t), offset: KIT[k], shift: t, bits: 1, options: OFF_ON, control: 'switch', help })),
  ...SOURCES.flatMap((s, k) => range(2).flatMap((n) => {
    const o = 12 * t + 2 * k + n, key = `t${t}.a${k}${n}`, group = 'Joystick and keys', section = sec(t);
    return [
      stored({ key: `${key}p`, label: `${s} ${n + 1}: page`, group, section, offset: KIT.page + o, options: TARGET_PAGES.map((x, i) => [i, x]), help: 'The page it moves' }),
      stored({ key: `${key}d`, label: `${s} ${n + 1}: parameter`, group, section, offset: KIT.dest + o, options: range(8).map((i) => [i, `Parameter ${i + 1}`]), dynamic: (d) => ({ options: targetNames(machineOf(d, t), Math.min(8, d[KIT.page + o])).map((x, i) => [i, x]) }), help: 'The parameter it moves' }),
      stored({ key: `${key}a`, label: `${s} ${n + 1}: amount`, group, section, offset: KIT.amount + o, signed: true, min: -64, max: 63, format: plus, help: 'How far it moves it' }),
    ];
  })),
];
const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteText = (v) => `${KEYS[v % 12]}${Math.floor(v / 12) - 1}`;
const multiParams = [
  { key: 'multi', label: 'MULTI ENV', offset: KIT.multi, options: list('ALL TRK', 'SPLIT KEY', 'SEQ STRT', 'SEQ TRANSP'), help: 'What a key does in the multi environment: plays all tracks, splits the keyboard, starts the pattern or transposes it' },
  { key: 'timing', label: 'TIMING', offset: KIT.timing, options: list('DIRECT', '1/16', '2/16', '4/16', '8/16', '16/16', '32/16', '64/16'), help: 'When a key starts or transposes the pattern' },
  { key: 'splitKey', label: 'SPLIT KEY', offset: KIT.splitKey, options: range(128).map((v) => [v, noteText(v)]), help: 'The key the keyboard is split at' },
  { key: 'splitTrack', label: 'SPLIT TRACK', offset: KIT.splitTrack, options: TRACKS.map((x, i) => [i, x]), help: 'The first track above the split' },
].map((p) => stored({ group: 'Multi environment', section: 'env', ...p }));
export const KIT_PARAMS = [...multiParams, ...T.flatMap(trackParams)];
/** Every live message of a kit: the unit's working kit becomes this one, but for the settings only Store carries. */
export function kitMessages(d, ctx) {
  const out = [nameMsg(d)];
  for (const t of T) { out.push(msg(0x5b, t, machineOf(d, t), 0), routeMsg(d, t)); for (let p = -1; p < 7; p++) for (let i = 0; i < (p < 0 ? 1 : 8); i++) { const m = trackCc(ctx, t, p, i, p < 0 ? d[KIT.level + t] : d[at(t, p, i)]); if (m) out.push(m); } }
  return out;
}

// ---------------------------------------------------------------- names: 10 characters, the end is a zero byte
const SPECIAL = { 0x5b: 'Å', 0x5c: 'Ä', 0x5d: 'Ö' }, BACK = { Å: 0x5b, Ä: 0x5c, Ö: 0x5d };
export const NAME_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZÅÄÖ 0123456789+-=&/().!?', NAME_LENGTH = 10;
export function nameOf(d) {
  let s = '';
  for (let i = 0; i < 11 && d[i] && d[i] < 0x7f; i++) s += SPECIAL[d[i]] ?? String.fromCharCode(d[i]);
  return s.trimEnd();
}
export function putName(d, text) {
  const t = [...String(text ?? '').toUpperCase()].filter((c) => NAME_CHARS.includes(c)).slice(0, NAME_LENGTH);
  for (let i = 0; i < 11; i++) d[i] = i < t.length ? BACK[t[i]] ?? t[i].charCodeAt(0) : 0;
  return d;
}
function nameMsg(d) { return msg(0x55, ...Array.from(d.slice(0, 11), (v) => v & 127)); }
export const nameField = (send) => ({ length: NAME_LENGTH, chars: NAME_CHARS, upper: true, get: nameOf, set: putName, help: '10 characters: capitals, digits and + - = & / ( ) . ! ?', ...(send ? { send: nameMsg } : {}) });
/** An empty slot: a kit or a song that was never saved. */
export const isEmpty = (d) => d[0] === 0xff;

/** The unit's own NEW KIT: a sine on every track. */
export function newKit() {
  const d = new Uint8Array(KIT.size);
  putName(d, 'NEW KIT');
  for (const t of T) {
    d[KIT.level + t] = 90; d[KIT.route + t] = 1; d[KIT.trig + t] = 0xff;
    setMachine(d, t, 1, true);
    ASSIGN_DEFAULTS.forEach(([page, dest, amount], n) => { const o = 12 * t + n; d[KIT.page + o] = page; d[KIT.dest + o] = dest; d[KIT.amount + o] = amount & 255; });
    d.set(PAGE_DEFAULTS[4], at(t, 7, 0)); d.set(PAGE_DEFAULTS[5], at(t, 8, 0));
  }
  d[KIT.bus + 1] = 1;
  d[KIT.mirrorX] = 0x3f;
  d.fill(0x3f, KIT.lpf, KIT.porta + 1);
  d.fill(0xff, KIT.legatoAmp, KIT.legatoLfo + 1);
  d[KIT.splitKey] = 60; d[KIT.splitTrack] = 3;
  return d;
}

// ---------------------------------------------------------------- global
export function patternText(n) { return `${'ABCDEFGH'[n >> 4]}${String((n & 15) + 1).padStart(2, '0')}`; }
const G = GLOBAL, CHANNELS = [...range(16).map((v) => [v, String(v + 1)]), [0xff, '--']];
const set = (key, label, group, offset, options, help) => ({ key, label, group, section: 'settings', offset, options, help });
const CLS = ['CC 1', 'CC 2', 'CC 3', 'CC 4'];
const zoneStart = (d, z) => (z ? d[G.key + z - 1] + 1 : 0), keyText = (v) => `${KEYS[v % 12]}-${Math.floor(v / 12)}`;
const PATTERNS = range(128).map((n) => [n, patternText(n)]);
/** Three channels are off, or the ones right after the tracks': the unit puts them there when it loads the slot. */
const AFTER = { multiTrig: 0, multiMap: 1, auto: 2 }, afterTracks = (d, k) => (d[G.base] + d[G.span] + k) & 255;
export function followChannels(d) { for (const [key, k] of Object.entries(AFTER)) if (d[G[key]] !== 0xff) d[G[key]] = afterTracks(d, k); return d; }
const after = (key, label, k, help) => ({
  key, label, group: 'Channels', section: 'settings', offset: G[key], options: [[0xff, 'OFF'], [0, 'ON']], get: (d) => (d[G[key]] === 0xff ? 0xff : 0), set: (d, v) => { d[G[key]] = v === 0xff ? 0xff : afterTracks(d, k); },
  dynamic: (d) => { const ch = afterTracks(d, k); return { options: [[0xff, 'OFF'], [0, ch < 16 ? String(ch + 1) : 'None left']] }; }, help: `${help}. The unit takes the channel after the tracks'`,
});
export const GLOBAL_PARAMS = [
  { key: 'tune', label: 'MASTER TUNE', group: 'Unit', section: 'settings', offset: G.tune, size: 4, min: 4000, max: 4999, control: 'number', format: (v) => (v / 10).toFixed(1), parse: (t) => Math.round(Number(t) * 10), help: 'Hz' },
  set('routing', 'ROUTING', 'Unit', G.routing, list('3*STEREO+AB MIX', '3*STEREO', '6*MONO'), 'How the tracks use the six outputs'),
  set('joy', 'JOYSTICK MAPPING', 'Unit', G.joy, list('TIGHT', 'FULL')),
  set('curve', 'VELOCITY CURVE', 'Unit', G.curve, list('LINEAR', 'SOFT', 'FIXED')),
  { key: 'fixed', label: 'FIXED VELOCITY', group: 'Unit', section: 'settings', offset: G.fixed, min: 0, max: 127, help: 'Used with the FIXED curve' },
  set('knob', 'KNOB RESOLUTION', 'Unit', G.knob, list('24', '32'), 'MKII'),
  { ...set('base', 'BASE CHANNEL', 'Channels', G.base, CHANNELS, 'Track 1 receives on it, the next tracks on the channels after it'), set: (d, v) => { d[G.base] = v; followChannels(d); } },
  { key: 'span', label: 'CHANNEL SPAN', group: 'Channels', section: 'settings', offset: G.span, options: range(6, 1).map((v) => [v, String(v)]), set: (d, v) => { d[G.span] = v; followChannels(d); }, help: 'How many tracks have a channel, from the base channel up' },
  after('auto', 'AUTO TRACK CHANNEL', 2, 'Plays the track chosen on the unit'),
  after('multiTrig', 'MULTI TRIG CHANNEL', 0, 'Plays the multi environment'),
  after('multiMap', 'MULTI MAP CHANNEL', 1, 'Plays the multi map'),
  set('sync', 'TEMPO SYNC', 'Control in', G.sync, list('INTERNAL', 'EXT MIDI CLK')),
  set('transportIn', 'TRANSPORT IN', 'Control in', G.transportIn, list('IGNORE', 'ACCEPT'), 'Start, Stop and Continue from outside'),
  set('pcIn', 'PRG CHANGE IN', 'Control in', G.pcIn, [[0, 'OFF'], [1, 'BASE'], ...range(16).map((v) => [v + 2, `CHAN ${String(v + 1).padStart(2, '0')}`])], 'The channel on which a program change chooses the pattern'),
  set('seqOut', 'SEQUENCER', 'Control out', G.seqOut, list('INT', 'OUT', 'INT+OUT'), 'Where the synth tracks\' notes go'),
  set('arpOut', 'ARP', 'Control out', G.arpOut, list('INT', 'OUT', 'INT+OUT'), 'Where the arpeggiators\' notes go'),
  set('keyOut', 'KEYBOARD', 'Control out', G.keyOut, list('INT', 'OUT', 'INT+OUT'), 'Where the unit\'s own keys play'),
  set('transportOut', 'TRANSPORT OUT', 'Control out', G.transportOut, list('OFF', 'OUT')), set('clockOut', 'MIDI CLOCK OUT', 'Control out', G.clockOut, list('OFF', 'OUT')),
  set('pcOut', 'PRG CHANGE OUT', 'Control out', G.pcOut, [[0, 'OFF'], [1, 'BASE'], ...range(16).map((v) => [v + 2, `CH ${String(v + 1).padStart(2, '0')}`])], 'The channel a pattern\'s number is sent on'),
  ...T.flatMap((t) => [
    { key: `ch${t}`, label: 'Channel', group: `MIDI track ${t + 1}`, section: `m${t}`, offset: G.seqCh + t, options: CHANNELS.slice(0, 16), help: 'The channel this MIDI track sends on' },
    ...CLS.map((label, i) => ({ key: `cc${t}.${i}`, label, group: `MIDI track ${t + 1}`, section: `m${t}`, offset: G.cc + 4 * t + i, min: 0, max: 127, control: 'cc', help: 'The controller this knob of the MIDI track sends' })),
  ]),
  ...range(32).flatMap((z) => [
    { key: `z${z}.key`, label: 'Up to key', offset: G.key + z, options: range(120).map((v) => [v, keyText(v)]), readOnly: z === 31, set: (d, v) => putZone(d, z, v), dynamic: (d) => ({ label: `From ${keyText(Math.min(119, zoneStart(d, z)))} up to` }), help: 'The zone\'s highest key; the next zone starts above it' },
    { key: `z${z}.pattern`, label: 'Pattern', offset: G.pattern + z, options: [[0xff, 'CUR'], ...PATTERNS], help: 'CUR: the pattern that is playing' },
    { key: `z${z}.offset`, label: 'Offset', offset: G.offset + z, options: [[0xff, '--'], ...range(63).map((v) => [v, String(v)])], set: (d, v) => { d[G.offset + z] = v; if (v < 64) d[G.length + z] = Math.min(d[G.length + z], 64 - v); }, help: 'The first step played' },
    { key: `z${z}.length`, label: 'Length', offset: G.length + z, options: range(63, 2).map((v) => [v, String(v)]), set: (d, v) => { const o = d[G.offset + z]; d[G.length + z] = o < 64 ? Math.min(v, 64 - o) : v; }, help: 'How many steps' },
    { key: `z${z}.transpose`, label: 'Transpose', offset: G.transpose + z, signed: true, min: -48, max: 48, format: plus, help: 'Semitones' },
    { key: `z${z}.timing`, label: 'Timing', offset: G.timing + z, options: list('DIR', '1', '2', '4', '8', '16', '32', '64'), help: 'When it starts: at once, or at the next multiple of so many steps' },
  ].map((p) => ({ group: `Zone ${z + 1}`, section: 'map', min: undefined, ...p }))),
];
/** Zone upper keys never go down: the ones above and below follow. */
function putZone(d, z, v) {
  d[G.key + z] = v;
  for (let k = z + 1; k < 32; k++) d[G.key + k] = Math.max(d[G.key + k], d[G.key + k - 1]);
  for (let k = z - 1; k >= 0; k--) d[G.key + k] = Math.min(d[G.key + k], d[G.key + k + 1]);
  d[G.key + 31] = 119;
}
export function newGlobal() {
  const d = new Uint8Array(G.size);
  d.set([8, 0, 6, 6, 7, 0, 0, 0, 0, 2, 1, 1, 0], 0);
  T.forEach((t) => { d[G.seqCh + t] = 9 + t; d.set([1, 2, 7, 10], G.cc + 4 * t); });
  d.fill(1, 0x30, 0x36);
  range(32).forEach((z) => { d[G.key + z] = z < 9 ? 12 * z + 11 : 119; });
  d.fill(0xff, G.pattern, G.pattern + 64); d.fill(16, G.length, G.length + 32);
  d[G.pcIn] = 1; d[G.fixed] = 127; d[G.routing] = 1;
  d.set([0, 0, 0x11, 0x30], G.tune);
  return d;
}
