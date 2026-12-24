// Yamaha QS300 (OS 01.05): voices, the user drum kit and the settings of the unit as editor data, and the messages for them
// (its own format, model 4B; docs/devices/yamaha-qs300.md):
//   voice 381 bytes: name and common settings 0-3Ch, four elements of 80 bytes from 3Dh, as in the bulk dump
//   user kit 977 bytes: the base kit, then 61 keys (C0-C5, notes 24-84) of 16 bytes, as XG drum setups have them
//   system 73 bytes
import * as D from './yamaha-qs300-data.js';
import * as X from './yamaha-qs300-xg.js';

export const YAMAHA = 0x43, MODEL = 0x4b;
export const NAME_LEN = 10, VOICE_SIZE = 381, ELEMENT_AT = 0x3d, ELEMENT_SIZE = 80, VOICES = 128, ELEMENTS = 280;
export const FIRST_KEY = 24, KEYS = 61, KEY_SIZE = 16, KIT_SIZE = 1 + KEYS * KEY_SIZE, SYSTEM_SIZE = 73;
export const GREETING_AT = 0x20, GREETING = 40, DEVICE_AT = 0x0a, RECEIVE_AT = 0x0b, SYSEX_AT = 0x15, ON_AT = 0x0b;
export const EDIT = [0x10, 0, 0], SYSTEM = [0, 0, 0], BASE = [0x40, 0, 0];
export const userVoice = (n) => [0x11, n, 0], kitKey = (n) => [0x30, n, 0];
export const elementAt = (e) => ELEMENT_AT + ELEMENT_SIZE * e, keyAt = (note) => 1 + (note - FIRST_KEY) * KEY_SIZE;

// ------------------------------------------------------------------ messages
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
export const change = (ctx, addr, bytes) => [0xf0, YAMAHA, 0x10 | dev(ctx), MODEL, ...addr, ...bytes, 0xf7];
export const request = (ctx, addr) => [0xf0, YAMAHA, 0x20 | dev(ctx), MODEL, ...addr, 0xf7];
/** The request for one value: its answer looks like a change of it. */
export const askValue = (ctx, addr) => [0xf0, YAMAHA, 0x30 | dev(ctx), MODEL, ...addr, 0xf7];
export function bulk(ctx, addr, data) {
  const body = [data.length >> 7, data.length & 127, ...addr, ...data];
  return [0xf0, YAMAHA, dev(ctx), MODEL, ...body, X.checksum(body), 0xf7];
}
export const isOwn = (raw) => raw?.length > 7 && raw[0] === 0xf0 && raw[1] === YAMAHA && raw[3] === MODEL;
/** A bulk dump or a change: { bulk, addr, data }; a bad checksum or another message: null. */
export function parse(raw) {
  if (!isOwn(raw)) return null;
  const kind = raw[2] & 0xf0;
  if (kind === 0x10) return { bulk: false, addr: Array.from(raw.slice(4, 7)), data: Array.from(raw.slice(7, -1)) };
  if (kind || raw.length < 12) return null;
  const n = raw[4] * 128 + raw[5], data = Array.from(raw.slice(9, -2));
  return data.length === n && X.checksum(Array.from(raw.slice(4, -2))) === raw.at(-2) ? { bulk: true, addr: Array.from(raw.slice(6, 9)), data } : null;
}
export const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// ------------------------------------------------------------------ parameters
const list = (names, from = 0) => names.map((n, i) => [from + i, n]);
const range = (a, b, f = String) => Array.from({ length: b - a + 1 }, (_, i) => [a + i, f(a + i)]);
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const p = (k, label, group, offset, more = {}) => ({ key: k, label, group, offset, size: 1, min: 0, max: 127, ...more });
const CENTRE = { bias: 64, min: -64, max: 63, format: plus }, LEVEL = { bias: 64, min: -63, max: 63, format: plus }, SEVEN = { bias: 64, min: -7, max: 7, format: plus };
const RATE = { min: 0, max: 63 }, NOTE = { options: range(0, 127, X.noteText), control: 'list' };
const SWITCH = { options: list(['off', 'on']), control: 'switch' };
/** Two bytes of seven bits. */
const wide = (at) => ({ size: 2, get: (d) => d[at] * 128 + d[at + 1], set: (d, v) => { d[at] = v >> 7; d[at + 1] = v & 127; } });
export const HIDDEN = 'Not on the unit\'s screens';
const noScreen = (help) => ({ help: `${help} The QS300 has no screen for this setting.` });

export const CATEGORIES = [['No Assign', '--'], ['Piano', 'Pf'], ['ChromPerc', 'Cp'], ['Organ', 'Or'], ['Guitar', 'Gt'], ['Bass', 'Ba'], ['Strs/Orch', 'St'], ['Ensemble', 'En'], ['Brass', 'Br'], ['Reed', 'Rd'], ['Pipe', 'Pi'], ['SynthLead', 'Ld'], ['SynthPad', 'Pd'], ['SynthSE', 'Fx'], ['Ethnic', 'Et'], ['Percussive', 'Pc'], ['SoundEfct', 'Se'], ['DrumSet', 'Dr'], ['SynthComp', 'Sc'], ['Vocal', 'Vo'], ['Cmbination', 'Co'], ['MtrialWave', 'Mw']];
export const WAVES = D.WAVES.flatMap(([group, s]) => s.split('|').map((x) => { const i = x.indexOf(':'); return { value: Number(x.slice(0, i)), name: x.slice(i + 1), group }; }));
const WAVE_OPTIONS = WAVES.map((w) => [w.value, `${w.group}: ${w.name}`]);
export const waveName = (v) => WAVES.find((w) => w.value === v)?.name ?? `Wave ${v}`;
export const FX_TYPES = X.EFFECT_TYPES.variation.filter((t) => t[3]);
const TYPE_OPTIONS = FX_TYPES.map((t) => [t[0] * 128 + t[1], t[2]]);
export const typeOf = (d) => FX_TYPES.find((t) => t[0] === d[0x12] && t[1] === d[0x13]) ?? null;
/** What the unit does when a type is chosen: its five settings and wet; with no effect wet stays, and Dry Cut always does. */
export function loadType(d) { const t = typeOf(d); if (t) { d.set(t[6].slice(0, 10), 0x14); if (t[0]) d[0x1f] = t[6][19]; } }
const mix = (v) => (v === 64 ? 'D=W' : v < 64 ? `D${64 - v}>W` : `D<W${v - 64}`);

const SOURCES = [['Pitch bend', 'pb', 0x23], ['Modulation wheel', 'mw', 0x29], ['Aftertouch', 'at', 0x30], ['Foot controller', 'fc', 0x36]];
const COMMON = [
  p('category', 'Category', 'Voice', 0x0a, { options: list(CATEGORIES.map((c) => c[0])), control: 'list' }),
  p('volume', 'Volume', 'Voice', 0x0c), p('mode', 'Play Mode', 'Voice', 0x20, { options: list(['mono', 'poly']) }),
  ...[0, 1, 2, 3].map((e) => p(`on${e + 1}`, `Element ${e + 1}`, 'Elements', ON_AT, { ...SWITCH, get: (d) => (d[ON_AT] >> e) & 1, set: (d, v) => { d[ON_AT] = (d[ON_AT] & ~(1 << e)) | (v << e); }, relayout: true })),
  p('veldepth', 'Velocity Depth', 'Velocity', 0x0d), p('veloffset', 'Velocity Offset', 'Velocity', 0x0e),
  p('porta', 'Portamento', 'Portamento', 0x21, SWITCH), p('portatime', 'Portamento Time', 'Portamento', 0x22),
  p('reverb', 'Reverb Send', 'Effect sends', 0x0f), p('chorus', 'Chorus Send', 'Effect sends', 0x10), p('chorev', 'Chorus Send to Reverb', 'Effect sends', 0x11),
].map((q) => ({ ...q, section: 'common' }));
const CONTROL = SOURCES.flatMap(([group, k, at]) => [
  p(`${k}pitch`, 'Pitch Bias', group, at, { bias: 64, min: -24, max: 24, format: (v) => `${plus(v)} semitones` }), p(`${k}filter`, 'Filter Bias', group, at + 1, CENTRE), p(`${k}amp`, 'Amplitude Bias', group, at + 2, CENTRE),
  p(`${k}pmod`, 'Pitch Modulation', group, at + 3), p(`${k}fmod`, 'Filter Modulation', group, at + 4), p(`${k}amod`, 'Amplitude Modulation', group, at + 5, noScreen('How far the controller opens the tremolo of the LFO.')),
  ...(k === 'mw' || k === 'fc' ? [p(`${k}fx`, 'Effect', group, at + 6, { help: 'Moves the marked setting of the voice\'s effect.' })] : []),
]).map((q) => ({ ...q, section: 'control' }));
const EFFECT = [
  { ...p('fxtype', 'Type', 'Effect', 0x12, { ...wide(0x12), options: TYPE_OPTIONS, control: 'list', relayout: true }), after: loadType, dynamic: (d) => { const v = d[0x12] * 128 + d[0x13]; return typeOf(d) ? {} : { options: [...TYPE_OPTIONS, [v, `Type ${d[0x12]}/${d[0x13]}`]] }; } },
  ...[0, 1, 2, 3, 4].map((i) => ({ ...p(`fx${i + 1}`, `Setting ${i + 1}`, 'Effect', 0x14 + 2 * i, { ...wide(0x14 + 2 * i), max: 0x3fff }), dynamic: (d) => { const s = X.fxParam('variation', typeOf(d), i); if (!s?.panel) return { hidden: true }; const { panel, free, ...rest } = s; return rest; } })),
  { ...p('wet', 'Wet/Dry', 'Effect', 0x1f, { min: 1, format: mix }), dynamic: (d) => (d[0x12] ? {} : { hidden: true }) },
  { ...p('dry', 'Dry Cut', HIDDEN, 0x1e, noScreen('Takes level from the direct sound: 0 leaves it as it is.')), dynamic: (d) => (d[0x12] ? {} : { hidden: true }) },
].map((q) => ({ ...q, section: 'effect' }));

const AMP = 'Amplitude EG', PITCH = 'Pitch EG', FILTER = 'Filter EG';
const STAGES = ['Attack', 'Decay 1', 'Decay 2', 'Release'];
/** [key, label, group, place in the element, more] */
const ELEMENT = [
  ['wave', 'Wave', 'Wave', 0x00, 'wave'], ['level', 'Level', 'Wave', 0x39], ['pan', 'Pan', 'Wave', 0x43, { options: [...range(0, 14, (v) => (v === 7 ? 'center' : v < 7 ? `left ${7 - v}` : `right ${v - 7}`)), [15, 'scaling']], control: 'list', help: 'scaling: the pan follows the keyboard.' }],
  ['delay', 'Key On Delay', 'Wave', 0x46, { max: 15, ...noScreen('The element starts later than the key.') }], ['start', 'Wave Start', 'Wave', 0x4d, 'start'],
  ['notelo', 'Note Limit Low', 'Limits', 0x02, NOTE], ['notehi', 'Note Limit High', 'Limits', 0x03, NOTE], ['vello', 'Velocity Limit Low', 'Limits', 0x04, { min: 1 }], ['velhi', 'Velocity Limit High', 'Limits', 0x05, { min: 1 }],
  ['shift', 'Note Shift', 'Pitch', 0x0f, { bias: 64, min: -32, max: 32, format: (v) => `${plus(v)} semitones` }], ['detune', 'Detune', 'Pitch', 0x10, { bias: 64, min: -50, max: 50, format: plus }],
  ['scaling', 'Pitch Scaling', 'Pitch', 0x11, { options: list(['100%', '50%', '20%', '10%', '5%', '0%']), control: 'list', help: 'How far the pitch follows the keyboard.' }], ['centre', 'Pitch Scaling Center', 'Pitch', 0x12, NOTE],
  ['lfowave', 'LFO Wave', 'LFO', 0x07, { options: list(['sawtooth', 'triangle', 'S&H (tri)']) }], ['lfospeed', 'LFO Speed', 'LFO', 0x09, RATE], ['lfodelay', 'LFO Pitch Delay', 'LFO', 0x0a],
  ['lfofade', 'LFO Pitch Fade', 'LFO', 0x0b, noScreen('The time in which the vibrato grows after the delay.')], ['lfostart', 'LFO Start', 'LFO', 0x08, { options: [[0, 'runs on'], [1, 'with each key']], ...noScreen('Where the LFO is when a key goes down.') }],
  ['lfopitch', 'LFO Pitch Depth', 'LFO', 0x0c, RATE], ['lfofilter', 'LFO Filter Depth', 'LFO', 0x0d, { max: 15 }], ['lfoamp', 'LFO Amplitude Depth', 'LFO', 0x0e, { max: 31 }],
  ['curve', 'Velocity Curve', 'Velocity', 0x42, { options: list(['normal', 'hard 1', 'hard 2', 'soft 1', 'soft 2', 'cross1', 'cross2']), control: 'list' }], ['velamp', 'Level Sensitivity', 'Velocity', 0x22, { ...SEVEN, ...noScreen('How far the velocity moves the level.') }],
  ...STAGES.map((s, i) => [`arate${i + 1}`, `${s} Rate`, AMP, 0x47 + i, RATE]), ['alevel2', 'Decay 1 Level', AMP, 0x4b, { push: 1 }], ['alevel3', 'Decay 2 Level', AMP, 0x4c, { push: -1, help: 'Never above the Decay 1 Level: the QS300 moves the other one.' }],
  ['ascale', 'Rate Scaling', AMP, 0x44, { ...SEVEN, ...noScreen('Faster rates for higher notes.') }], ['acentre', 'Rate Scaling Center', AMP, 0x45, { ...NOTE, ...noScreen('The note where the rates stay as set.') }],
  ['cutoff', 'Cutoff Frequency', 'Filter', 0x23], ['reso', 'Resonance', 'Filter', 0x21, RATE], ['resvel', 'Resonance Sensitivity', 'Filter', 0x4f, { ...SEVEN, ...noScreen('How far the velocity moves the resonance.') }],
  ...STAGES.map((s, i) => [`frate${i + 1}`, `${s} Rate`, FILTER, 0x30 + i, RATE]), ...['Initial', ...STAGES].map((s, i) => [`flevel${i}`, `${s} Level`, FILTER, 0x34 + i, LEVEL]),
  ['fvell', 'Velocity: Level', FILTER, 0x2c, SEVEN], ['fvelr', 'Velocity: Rate', FILTER, 0x2d, SEVEN], ['fcurve', 'Velocity Curve', FILTER, 0x06, { options: list(['normal', 'hard 1', 'hard 2', 'soft 1', 'soft 2', 'cross1', 'cross2']), control: 'list', ...noScreen('The curve of the filter envelope\'s velocity.') }],
  ['fscale', 'Rate Scaling', FILTER, 0x2e, { ...SEVEN, ...noScreen('Faster rates for higher notes.') }], ['fcentre', 'Rate Scaling Center', FILTER, 0x2f, { ...NOTE, ...noScreen('The note where the rates stay as set.') }],
  ...STAGES.map((s, i) => [`prate${i + 1}`, `${s} Rate`, PITCH, 0x18 + i, RATE]), ...['Initial', ...STAGES].map((s, i) => [`plevel${i}`, `${s} Level`, PITCH, 0x1c + i, LEVEL]),
  ['pdepth', 'Depth', PITCH, 0x13, { options: list(['1/2 oct', '1 oct', '2 oct', '4 oct']) }], ['pvell', 'Velocity: Level', PITCH, 0x14, SEVEN], ['pvelr', 'Velocity: Rate', PITCH, 0x15, SEVEN],
  ['pscale', 'Rate Scaling', PITCH, 0x16, { ...SEVEN, ...noScreen('Faster rates for higher notes.') }], ['pcentre', 'Rate Scaling Center', PITCH, 0x17, { ...NOTE, ...noScreen('The note where the rates stay as set.') }],
  ...[0, 1, 2, 3].flatMap((i) => [[`cbreak${i + 1}`, `Note ${i + 1}`, 'Cutoff scaling', 0x24 + i, NOTE], [`coffset${i + 1}`, `Offset ${i + 1}`, 'Cutoff scaling', 0x28 + i, CENTRE]]),
  ...[0, 1, 2, 3].flatMap((i) => [[`lbreak${i + 1}`, `Note ${i + 1}`, 'Level scaling', 0x3a + i, NOTE], [`loffset${i + 1}`, `Offset ${i + 1}`, 'Level scaling', 0x3e + i, CENTRE]]),
];
/** The amplitude envelope's Decay 2 Level is never above its Decay 1 Level: a change of one moves the other (at: the changed one). */
export function pushLevels(d, at) { const a = (at - ELEMENT_AT) % ELEMENT_SIZE, l2 = at - a + 0x4b, l3 = l2 + 1; if ((a === 0x4b || a === 0x4c) && d[l3] > d[l2]) d[at === l2 ? l3 : l2] = d[at]; }
const elementParams = (e) => ELEMENT.map(([k, label, group, a, more = {}]) => {
  const at = elementAt(e) + a, w = more === 'wave' || more === 'start' ? wide(at) : null;
  const extra = more === 'wave' ? { ...w, options: WAVE_OPTIONS, control: 'list', dynamic: (d) => { const v = w.get(d); return WAVES.some((x) => x.value === v) ? {} : { options: [...WAVE_OPTIONS, [v, waveName(v)]] }; } }
    : more === 'start' ? { ...w, max: 511, ...noScreen('The place in the wave where it starts.') } : more;
  const after = more.push ? { after: (d) => pushLevels(d, at), relayout: true } : {};
  return { ...p(`${'abcd'[e]}${k}`, label, group, at, extra), ...after, section: `e${e + 1}` };
});
export const VOICE_PARAMS = [...COMMON, ...CONTROL, ...EFFECT, ...[0, 1, 2, 3].flatMap(elementParams)];
export const VOICE_SECTIONS = [{ key: 'common', label: 'Common' }, { key: 'control', label: 'Controllers' }, { key: 'effect', label: 'Effect' }, ...[1, 2, 3, 4].map((e) => ({ key: `e${e}`, label: `Element ${e}`, on: (d) => !!(d[ON_AT] & (1 << (e - 1))) }))];
export const VOICE_LAYOUT = ['Voice', 'Elements', 'Wave', 'Limits', 'Pitch', 'LFO', 'Velocity', 'Portamento', 'Effect sends', ...SOURCES.map((s) => s[0]), 'Effect', HIDDEN, AMP, 'Filter', FILTER, PITCH, 'Cutoff scaling', 'Level scaling'].map((group) => ({ group }));
/** The message for one changed setting (its value already in d). */
export function sendVoice(q, d, ctx) {
  const bytes = Array.from(d.subarray(q.offset, q.offset + q.size));
  if (q.offset < ELEMENT_AT) return change(ctx, [0x10, 0, q.offset], bytes);
  const i = q.offset - ELEMENT_AT;
  return change(ctx, [0x20, Math.floor(i / ELEMENT_SIZE), i % ELEMENT_SIZE], bytes);
}
/** Where a change message lies in a voice, or -1. */
export const voicePlace = ([h, m, l]) => (h === 0x10 && !m && l < ELEMENT_AT ? l : h === 0x20 && m < 4 && l < ELEMENT_SIZE ? elementAt(m) + l : -1);

// ------------------------------------------------------------------ names and start values
export const nameOf = (d) => String.fromCharCode(...d.subarray(0, NAME_LEN)).trimEnd();
export function setName(d, name) { const x = Uint8Array.from(d); for (let i = 0; i < NAME_LEN; i++) { const c = String(name).charCodeAt(i); x[i] = c > 31 && c < 127 ? c : 32; } return x; }
/** An element as the QS300 gives one that is off: our own plain start, a sawtooth wave that fades out when the key goes up. */
export function elementInit() {
  const d = new Uint8Array(ELEMENT_SIZE);
  d.set([0, 95, 0, 127, 1, 127, 0, 1, 0, 32], 0);
  d.set([64, 64, 0, 60, 1, 64, 64, 64, 60, 63, 63, 63, 63, 64, 64, 64, 64, 64, 0, 71, 127, 1, 40, 80, 127, 64, 64, 64, 64, 64, 64, 64, 60, 63, 63, 63, 63, 64, 64, 64, 64, 64, 110, 1, 40, 80, 127, 64, 64, 64, 64, 0, 7, 64, 60, 0, 63, 40, 30, 45, 120, 110, 0, 0, 64], 0x0f);
  return d;
}
export function voiceInit() {
  const d = new Uint8Array(VOICE_SIZE);
  d.set([0, 1, 100, 64, 64, 40, 0, 0], 0x0a);
  d[0x1f] = 40; d[0x20] = 1;
  for (const [, , at] of SOURCES) d.set([64, 64, 64], at);
  d[0x23] = 66; d[0x2c] = 10;
  for (let e = 0; e < 4; e++) d.set(elementInit(), elementAt(e));
  return setName(d, 'Init');
}
export const elementsOf = (d) => [0, 1, 2, 3].filter((e) => d[ON_AT] & (1 << e)).length;
/** The voice without the elements that are off: the QS300 does not keep those. */
export function kept(d) { const x = Uint8Array.from(d); for (let e = 0; e < 4; e++) if (!(x[ON_AT] & (1 << e))) x.fill(0, elementAt(e), elementAt(e) + ELEMENT_SIZE); return x; }

// ------------------------------------------------------------------ the user drum kit
export const BASE_KITS = X.KITS; // the kit numbers 0-10 of the message
const PLACES = X.DRUM_LIST.map(([label, extra], k) => ({ k, label, extra }));
const KIT_LABELS = ['Note Shift', 'Fine', 'Volume', 'Alternate Group', 'Pan', 'Reverb Send', 'Chorus Send', 'Variation Send', 'Assign Mode', 'Receive Note Off', 'Receive Note On', 'Cutoff Frequency', 'Resonance', 'Attack Rate', 'Decay 1 Rate', 'Decay 2 Rate'];
export const KIT_COLUMNS = PLACES.map(({ k, extra }) => ({ key: k, label: KIT_LABELS[k], ...(k === 6 || k === 7 ? { help: 'The QS300 has no screen for this setting.' } : extra.help ? { help: extra.help } : {}), dims: k === 10 }));
/** The base kit's own settings, as the QS300 puts them into the user kit when the base changes. */
export function loadBase(d) {
  const kit = BASE_KITS[d[0]] ?? BASE_KITS[0], xg = X.drumsInit();
  X.loadKit(xg, 0, kit.msb, kit.pgm);
  for (let n = FIRST_KEY; n < FIRST_KEY + KEYS; n++) d.set(xg.subarray(X.drumAt(0, n), X.drumAt(0, n) + KEY_SIZE), keyAt(n));
}
export function kitInit() { const d = new Uint8Array(KIT_SIZE); loadBase(d); return d; }
export const KIT_PARAMS = [
  { ...p('base', 'Drum Map', 'User kit', 0, { options: list(BASE_KITS.map((k) => k.name)), control: 'list', max: 10, relayout: true, help: 'The kit the instruments come from. A new one brings its own settings for all keys.' }), after: loadBase },
  ...Array.from({ length: KEYS }, (_, i) => FIRST_KEY + i).flatMap((n) => PLACES.map(({ k, extra }) => ({ ...p(`n${n}_${k}`, KIT_LABELS[k], `Key ${X.noteText(n)}`, keyAt(n) + k, extra), note: n, place: k }))),
];
const keyBulk = (n, d, ctx) => bulk(ctx, kitKey(n), Array.from(d.subarray(keyAt(n), keyAt(n) + KEY_SIZE)));
/** A changed setting goes out with its whole key: a key that still is the base kit's falls silent after a change of one value. */
export const sendKit = (q, d, ctx) => (q.offset ? keyBulk(q.note, d, ctx) : change(ctx, BASE, [d[0]]));
export const kitMessages = (d, ctx) => [change(ctx, BASE, [d[0]]), ...Array.from({ length: KEYS }, (_, i) => keyBulk(FIRST_KEY + i, d, ctx))];
/** The unit's dump of a key has one byte too many after the chorus send, so the last (Decay 2 Rate) is missing: it is asked for on its own. */
export const keyFromDump = (data, last) => [...data.slice(0, 7), ...data.slice(8), last];
/** Kit messages of the common form put into d; answer: how many. */
export function applyKit(msgs, d) {
  let n = 0;
  for (const raw of msgs) {
    const m = parse(raw);
    if (!m) continue;
    const [h, note, k] = m.addr;
    if (h === 0x40 && !note && !k) { d[0] = Math.min(10, m.data[0]); if (!m.bulk) loadBase(d); n++; }
    else if (h === 0x30 && note >= FIRST_KEY && note < FIRST_KEY + KEYS && k + m.data.length <= KEY_SIZE) { d.set(m.data, keyAt(note) + k); n++; }
  }
  return n;
}

// ------------------------------------------------------------------ settings of the unit
const FILTERS = [['Note', 0x12], ['Key Aftertouch', 0x11], ['Channel Aftertouch', 0x0e], ['Control Change', 0x10], ['Pitch Bend', 0x0d], ['Program Change', 0x0f], ['Bank Change', 0x14], ['NRPN', 0x13], ['System Exclusive', SYSEX_AT]];
const letter = (v) => (v > 31 && v < 127 ? String.fromCharCode(v) : ' ');
export const greetingOf = (d) => Array.from(d.subarray(GREETING_AT, GREETING_AT + GREETING), letter).join('');
/** What else the unit changes with the setting at `at`: the zone's limits push each other, the system mode brings the full volume. */
export function settle(d, at) {
  if (at === 0x08) d[0x04] = 127;
  if ((at === 0x1e || at === 0x1f) && d[0x1e] > d[0x1f]) d[0x3d - at] = d[at];
}
export const SYSTEM_PARAMS = [
  p('tune', 'Master Tune', 'Synthesizer', 0, { size: 4, min: -99, max: 99, get: (d) => Math.trunc((d[0] * 4096 + d[1] * 256 + d[2] * 16 + d[3] - 1024) / 10), set: (d, v) => { const x = 1024 + 10 * v; d.set([x >> 12, (x >> 8) & 15, (x >> 4) & 15, x & 15], 0); }, format: (v) => `${plus(v)} cent` }),
  p('volume', 'Master Volume', 'Synthesizer', 0x04, noScreen('The volume of all parts.')),
  p('keytrans', 'Keyboard Transpose', 'Synthesizer', 0x06, { bias: 64, min: -36, max: 36, format: (v) => `${plus(v)} semitones` }),
  p('velcurve', 'Velocity Curve', 'Synthesizer', 0x48, { options: list(['normal', 'soft1', 'soft2', 'easy', 'wide', 'hard', 'cross1', 'cross2']), control: 'list', help: 'The curve of the keyboard.' }),
  p('footvol', 'Foot Volume Controls', 'Synthesizer', 0x07, { options: [[7, 'volume'], [11, 'expression']] }),
  { ...p('sysmode', 'System Mode', 'Synthesizer', 0x08, { options: list(['norm', 'TG-B']), relayout: true, help: 'TG-B: program changes choose voices by the numbers of the TG300B format, not XG. A change puts Master Volume to 127.' }), after: (d) => settle(d, 0x08) },
  p('local', 'Local', 'MIDI', 0x09, { ...SWITCH, help: 'Off: the keyboard plays only over MIDI.' }), p('device', 'Device Number', 'MIDI', DEVICE_AT, { options: [[0, 'off'], ...range(1, 16), [17, 'all']], control: 'list', max: 17, readOnly: true, help: 'Change it on the QS300: with another number it does not answer this editor.' }),
  p('transmit', 'Voice Mode Transmit Channel', 'MIDI', 0x0c, { options: range(1, 16), min: 1, max: 16, control: 'list' }), p('receive', 'Voice Mode Receive Channel', 'MIDI', RECEIVE_AT, { options: [...range(0, 15, (v) => String(v + 1)), [16, 'omni']], max: 16, control: 'list' }),
  p('sync', 'MIDI Sync', 'MIDI', 0x16, { options: list(['int', 'MIDI']), help: 'MIDI: the sequencer follows the clock at MIDI IN.' }), p('control', 'MIDI Control', 'MIDI', 0x17, { ...SWITCH, help: 'Takes start, stop and song position from MIDI.' }), p('interval', 'Interval Time', 'MIDI', 0x18, { max: 9, options: range(0, 9, (v) => `${v * 100} ms`), control: 'list', help: 'The pause between the messages of a bulk dump sent from the QS300\'s panel.' }),
  ...FILTERS.map(([label, at]) => p(`filter${at}`, label, 'Input filter', at, { options: list(['received', 'filtered']), ...(at === SYSEX_AT ? { readOnly: true, help: 'Change it on the QS300: filtered, it takes nothing from this editor.' } : {}) })),
  p('click', 'Click Mode', 'Sequencer', 0x1a, { options: list(['off', 'rec', 'play', 'all']) }), p('beat', 'Click Note', 'Sequencer', 0x19, { options: list(['1/16', '1/8', '1/4', '1/2', '1/1']), control: 'list' }), p('clickvol', 'Click Volume', 'Sequencer', 0x1b),
  p('seqtrans', 'Transpose', 'Sequencer', 0x05, { bias: 64, min: -12, max: 12, format: (v) => `${plus(v)} semitones` }),
  p('chord', 'Fingered Chord Zone', 'Fingered chord zone', 0x1d, SWITCH), ...[['chordlo', 'Low', 0x1e], ['chordhi', 'High', 0x1f]].map(([k, label, at]) => ({ ...p(k, label, 'Fingered chord zone', at, { ...NOTE, relayout: true }), after: (d) => settle(d, at) })),
  p('contrast', 'LCD Contrast', 'Display', 0x1c, { bias: 64, min: -15, max: 15, format: plus }),
];
export function systemInit() {
  const d = new Uint8Array(SYSTEM_SIZE);
  d.set([0, 4, 0, 0, 127, 64, 64, 7, 0, 1, 17, 16, 1], 0); d[0x19] = 2; d[0x1a] = 1; d[0x1b] = 127; d[0x1c] = 64; d[0x1e] = 36; d[0x1f] = 54;
  d.fill(32, GREETING_AT, GREETING_AT + GREETING);
  return d;
}
/** A whole send leaves the device number and the filter of these messages as they are on the unit. */
export const systemMessages = (d, ctx) => [8, ...Array.from({ length: SYSTEM_SIZE }, (_, i) => i).filter((i) => i !== 8)].filter((i) => i !== DEVICE_AT && i !== SYSEX_AT && (i < 4 ? !i : true)).map((i) => change(ctx, [0, 0, i], i ? [d[i]] : Array.from(d.subarray(0, 4))));
export const sendSystem = (q, d, ctx) => change(ctx, [0, 0, q.offset], Array.from(d.subarray(q.offset, q.offset + q.size)));
