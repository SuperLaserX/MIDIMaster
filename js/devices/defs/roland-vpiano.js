// Roland V-Piano (2009): the modelled piano tone that plays (17 settings, seven of them for each of the 88 keys, tuning curve, equalizer by key
// zones), the 28 presets, the 100 user tones, the setup that plays and the system settings over SysEx. Address map from its MIDI
// implementation; model, Punch, Stretch by velocity and the user memory from its operating system 2.10. docs/devices/roland-vpiano.md
import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1 } from '../../core/midi/roland.js';
import { COMMON_MODEL, emptyReport, unit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { svg } from '../../core/ui/dom.js';
import { clamp, tidy, nearestName, hashBytes } from './translate-helpers.js';
import { A, range, split, listed, around, signed, orOff, OFF_ON, CHANNEL, noteName, TUNE } from './roland-ckp.js';

export const PIANOS = split('Vintage Piano 1|V1 Studio|V1 Concert|V1 Session|V1 Mellow|V1 Bright|V1 Honky Tonk|Vintage Piano 2|V2 Studio|V2 Concert|V2 Session|V2 Clear|V2 Upright|Fortepiano|All Silver 1|All Triple|Glass Piano|Silver Dynamic|Silver Extreme|All Silver 2|Triple Power|Triple Mellow|Deep Resonant|Hybrid Silver|Vertical|V1 Impactance|Triple Large|Metallic SB');
const AMBIENCES = split('Room 1|Room 2|Room 3|Studio 1|Studio 2|Studio 3|Club 1|Club 2|Club 3|Hall 1|Hall 2|Hall 3');
const V_PIANO = { id: 'roland-vpiano', name: 'V-Piano', presets: PIANOS, size: 1736, ambience: AMBIENCES, link: 'V-LINK', stores: true };
/** The unit that the manual of the V-Piano Grand describes: the same messages, with more ambiences and presets. What only the program of the V-Piano shows is left out. */
export const V_PIANO_GRAND = {
  id: 'roland-vpiano-grand', name: 'V-Piano Grand', presets: [...PIANOS, 'V-Concert Grand', 'V-Concert Mellow'], size: 1720, ambience: [...AMBIENCES, 'S.Hall 1', 'S.Hall 2', 'S.Hall 3'], link: 'Visual Control', stores: false,
  coverage: 'Edits the tone that plays with all 88 keys, the setup that plays and the system settings, and selects tones. Tones are stored on the unit. Built from its MIDI manual and the V-Piano editor, not checked on hardware.',
};

/** An editor for one model M: {id, name, presets, size: bytes of a tone, ambience, link, stores: writes user tones, coverage}. */
export function makeVPiano(M) {
const N = M.name, MODEL = [0x00, 0x00, 0x39], HIDDEN = 'Not in the manual.', USERS = 100, SIZE = M.size, MID = 8192;
const PIANOS = M.presets, P = PIANOS.length, KNOWN = M.stores; // KNOWN: what is known only from the program of the V-Piano
/** The second word of the piano model: 64 for the pianos with silver or triple strings and the like. */
const wordOf = (n) => ((n >= 14 && n < 24) || n > 25 ? 64 : 0);
const KEYS = range(88, (i) => noteName(21 + i)), SPLIT = 48, ROW = 24; // the tuning curve has a lower half up to G#4 and an upper half from A4
const num3 = (n) => String(n).padStart(3, '0'), num2 = (n) => String(n).padStart(2, '0'), off = (s) => A(`00 00 ${s}`);
const HZ = split('16|20|25|31|40|50|63|80|100|125|160|200|250|315|400|500|630|800|1000|1250|1600|2000|2500|3150|4000|5000|6300|8000|10000|12500|16000').map(Number), QS = [0.5, 1, 2, 4, 8];
const FREQ = { options: HZ.map((v, i) => [i, v < 1000 ? `${v} Hz` : `${v / 1000} kHz`]) }, Q = { options: QS.map((v, i) => [i, v.toFixed(1)]) };
const word = (d, o) => d[o] * 128 + d[o + 1], putWord = (d, o, v) => { d[o] = v >> 7; d[o + 1] = v & 127; };

// ------------------------------------------------------------------ the tone: words of 14 bits
const TONE = { key: 'tone', params: [], size: SIZE, parts: [{ address: A('03 00 00 00'), offset: 0, size: SIZE }] };
const CURRENT = off('03 48'), USER = off('04 78'), MODEL_AT = off('00 10');
const T = (key, at, section, group, label, more = {}) => {
  const o = typeof at === 'string' ? off(at) : at, { zero = 0, ...rest } = more, p = { key, offset: o, size: 2, section, group, label, min: 0, max: 127, default: 0, get: (d) => word(d, o) - zero, set: (d, v) => putWord(d, o, v + zero), ...rest };
  p.send ??= (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(TONE.parts[0].address + o), [d[o], d[o + 1]]);
  if (o < SIZE) TONE.params.push(p); return p;
};
const plus = { format: (v) => signed(v) }, amount = (n = 100) => ({ zero: MID, min: -n, max: n, control: 'knob', ...plus });
const kept = (o, n) => { for (let i = 0; i < n && o + i < SIZE; i++) TONE.params.push({ key: `kept_${o + i}`, offset: o + i, min: 0, max: 127, section: 'tone', group: 'Kept', label: `Byte ${o + i}`, hidden: true, default: 0, help: 'Not used by the unit. Kept as it is.' }); };
for (let i = 0; i < 16; i++) TONE.params.push({ key: `name${i}`, offset: i, min: 32, max: 127, default: 32, section: 'tone', group: 'Kept', label: `Name ${i + 1}`, hidden: true });
const ask = (a, n) => (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(a), n);
const TEMP = TONE.parts[0].address, presetAt = (i) => A('01 00 00 00') + (i << 14), userAt = (i) => A('02 00 00 00') + (i << 14);

const ORIGIN = off('0D 3E');
if (KNOWN) TONE.params.push({
  key: 'piano', offset: MODEL_AT, size: 4, section: 'tone', group: 'Tone', label: 'Piano', control: 'list', min: 0, max: 27, default: 0, options: PIANOS.map((s, i) => [i, `${num2(i + 1)} ${s}`]),
  get: (d) => word(d, MODEL_AT) - 0x2001, set: (d, v) => { putWord(d, MODEL_AT, 0x2001 + v); putWord(d, MODEL_AT + 2, wordOf(v)); putWord(d, ORIGIN, v); },
  send: (_v, ctx, d) => [dt1(MODEL, ctx.deviceId, intToAddr(TEMP + MODEL_AT), Array.from(d.slice(MODEL_AT, MODEL_AT + 4))), dt1(MODEL, ctx.deviceId, intToAddr(TEMP + ORIGIN), Array.from(d.slice(ORIGIN, ORIGIN + 2)))],
  help: 'The preset piano that the tone is made from. The unit cannot change it, MIDI can. Not in the manual.',
});
else kept(MODEL_AT, 4);
kept(off('00 14'), 16);
T('lift', '00 24', 'tone', 'Tone', 'Sound Lift', { max: 100, default: 0, control: 'knob', help: 'Makes soft playing louder, so that the piano is heard in a band.' });
/** One setting with velocity follow and an amount for each key. */
const BY_KEY = [];
function byKey(key, at, label, n, { follow = true, section, help, group = label }) {
  T(key, at, section, group, label, { ...amount(n), help });
  let o = off(at) + 2;
  if (follow) { T(`${key}V`, o, section, group, `${label} Velocity Follow`, { ...amount(), help: 'More than 0: the effect grows when you play harder. Less than 0: it grows when you play softer.' }); o += 2; }
  const card = `${label} of each key`;
  KEYS.forEach((k, i) => T(`${key}${i}`, o + 2 * i, section, card, k, amount(n)));
  BY_KEY.push({ card, key, min: -n, max: n });
}
byKey('color', '00 26', 'Tone Color', 7, { section: 'color', help: 'More: sharper and brighter, as with thinner strings. Less: milder and warmer.' });
const ZONES = range(4, (i) => `Zone ${i + 1}`);
ZONES.forEach((z, i) => {
  const o = off('01 5A') + 12 * i, k = `eq${i}`;
  T(`${k}on`, o, 'eq', z, 'Switch', { max: 1, ...OFF_ON });
  T(`${k}lo`, o + 2, 'eq', z, 'Lowest key', { min: 21, max: 108, default: 21, format: noteName });
  T(`${k}hi`, o + 4, 'eq', z, 'Highest key', { min: 21, max: 108, default: 108, format: noteName });
  T(`${k}f`, o + 6, 'eq', z, 'Frequency', { max: 30, default: 18, ...FREQ });
  T(`${k}g`, o + 8, 'eq', z, 'Gain', { ...amount(60), format: (v) => `${signed(v / 5, 1)} dB` });
  T(`${k}q`, o + 10, 'eq', z, 'Q', { max: 4, default: 1, ...Q });
});
byKey('soft', '02 0A', 'Soft Pedal Sense', 100, { follow: false, section: 'soft', help: 'How much the soft pedal changes the sound.' });
const ASSIGN = split('Sound Lift|Tone Color|Soft Pedal Sense|Stretch Tune|Unison Tune|Hammer Hardness|Cross Resonance|Decay Time|String Resonance|Damper Resonance|Soundboard Resonance|Key Off Resonance|Damping Time|Damper Noise Level');
range(4, (i) => T(`f${i + 1}`, off('03 3C') + 2 * i, 'tone', 'Buttons of the tone screen', `[F${i + 1}]`, { max: i === 3 ? 16383 : 13, default: [4, 5, 6, 16383][i], control: 'list', options: [...(i === 3 ? [[16383, 'Utility']] : []), ...ASSIGN.map((s, k) => [k, s])] }));
const TYPES = listed('Gentle|Standard|Deep|User'), askCurve = (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(TEMP + CURRENT), 176);
for (const [key, at, label, keys] of [['stretchLo', '03 46', 'Lower type', 'A0 to G#4'], ['stretchHi', '03 44', 'Upper type', 'A4 to C8']]) {
  T(key, at, 'stretch', 'Stretch Tune', label, { max: 3, default: 1, ...TYPES, help: `The tuning curve of the keys ${keys}. User: the curve of each key below.` });
  const p = TONE.params.at(-1), one = p.send; p.send = (v, ctx, d) => [one(v, ctx, d), askCurve(ctx)]; // the unit works out its curve again
}
KEYS.forEach((k, i) => T(`now${i}`, CURRENT + 2 * i, 'stretch', 'Curve in use', k, { zero: MID, min: -500, max: 500, hidden: true, readOnly: true, send: () => [], format: (v) => `${signed(v / 10, 1)} cent` }));
KEYS.forEach((k, i) => T(`curve${i}`, USER + 2 * i, 'stretch', 'User tuning of each key', k, { zero: MID, min: -500, max: 500, control: 'knob', format: (v) => `${signed(v / 10, 1)} cent`, after: (d, v) => { if (word(d, off(i < SPLIT ? '03 46' : '03 44')) === 3) putWord(d, CURRENT + 2 * i, MID + v); } }));
BY_KEY.push({ card: 'User tuning of each key', key: 'curve', min: -500, max: 500, cents: true });
byKey('unison', '06 28', 'Unison Tune', 100, { section: 'unison', help: 'The difference in pitch between the three strings of a key. No effect on keys with one string.' });
T('string1', '07 5C', 'unison', 'Unison Tune', '1st string offset', { ...amount(), help: 'Moves the pitch of the first string of each key.' });
T('string3', '07 5E', 'unison', 'Unison Tune', '3rd string offset', { ...amount(), help: 'Moves the pitch of the third string of each key.' });
byKey('hammer', '07 60', 'Hammer Hardness', 100, { section: 'hammer', help: 'More: harder felt and a bolder sound. Less: a softer sound.' });
byKey('cross', '09 14', 'Cross Resonance', 100, { section: 'cross', help: 'The metallic side vibrations of the strings, strongest in the low notes.' });
byKey('decay', '0A 48', 'Decay Time', 100, { section: 'decay', help: 'How long a held note takes to fade.' });
T('string', '0B 7C', 'tone', 'Resonance', 'String Resonance', { ...amount(), help: 'Other strings that sound with the keys you hold.' });
T('damper', '0B 7E', 'tone', 'Resonance', 'Damper Resonance', { ...amount(), help: 'Other strings that sound while the damper pedal is down.' });
T('board', '0C 00', 'tone', 'Resonance', 'Soundboard Resonance', { ...amount(), help: 'The sound of the soundboard.' });
T('keyoff', '0C 02', 'tone', 'Resonance', 'Key Off Resonance', { ...amount(), help: 'The sound when you let a key go.' });
byKey('damping', '0C 04', 'Damping Time', 100, { follow: false, section: 'damping', help: 'How long the sound takes to stop after you let a key go.' });
T('noise', '0D 36', 'tone', 'Resonance', 'Damper Noise Level', { ...amount(), help: 'The noise of the dampers when you press the damper pedal.' });
T('punch', '0D 38', 'tone', 'Tone', 'Punch', { zero: MID, min: -64, max: 63, control: 'knob', ...plus, help: `Part of the attack of a note. ${HIDDEN}` });
T('stretchV', '0D 3A', 'stretch', 'Stretch Tune', 'Stretch by velocity', { max: 127, control: 'knob', help: `The velocity changes the tuning. ${HIDDEN}` });
kept(off('0D 3C'), 2); kept(off('0D 40'), 8);
for (const o of ['0D 3C', '0D 3D']) Object.assign(TONE.params.find((p) => p.key === `kept_${off(o)}`) ?? {}, { default: 127 });
kept(ORIGIN, 2); // written with the piano
TONE.params.sort((a, b) => a.offset - b.offset);

// ------------------------------------------------------------------ setup and system: only the bytes of the manual. The bytes between them hold the
// ranges of the pedals in nine bits; a write by MIDI cuts them to seven and damages them, so they are never read or written.
function build(key, blocks) {
  const b = { key, params: [], parts: [], size: 0 };
  for (const [address, size, list] of blocks) {
    const base = b.size;
    b.parts.push({ address, offset: base, size }); b.size += size;
    for (const [at, name, section, group, label, more = {}] of list) {
      const p = { key: name, offset: base + at, section, group, label, min: 0, max: 127, default: 0, ...more }, n = p.nibbles || p.size || 1;
      p.send ??= (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(address + at), Array.from(d.slice(base + at, base + at + n)));
      b.params.push(p);
    }
  }
  return b;
}
const PEDAL = split('Off|Soft|Sostenuto|MIDI Out Switch|Song Play/Stop|Transpose Switch|Song Reset|Master Volume|Expression|Ambience Level|Sound Lift|String Resonance|Damper Resonance|Soundboard Resonance|Key Off Resonance|Unison Tune|Hammer Hardness|Cross Resonance|Decay Time|Tone Color|Damping Time|Damper Noise Level|Setup Up|Setup Down');
const one = (n) => ({ max: n - 1, control: 'list', options: PEDAL.slice(0, n).map((s, i) => [i, s]) }), two = { max: 17, control: 'list', options: PEDAL.slice(0, 22).filter((_, i) => i < 3 || i > 6).map((s, i) => [i, s]) };
const AMBIENCE = { max: M.ambience.length - 1, options: M.ambience.map((s, i) => [i, s]) };
const gain5 = { min: 4, max: 124, default: 64, control: 'knob', format: (v) => `${signed((v - 64) / 5, 1)} dB` }, KIND = { max: 1, ...listed('Shelving|Peaking') };
const EQ = (section) => [
  ['Switch', { max: 1, ...OFF_ON }], ['Input Gain', { max: 30, default: 15, control: 'knob', format: (v) => `${signed(v - 15)} dB` }], ['Low Type', KIND], ['Low Frequency', { max: 30, default: 11, ...FREQ }], ['Low Gain', gain5], ['Low Q', { max: 4, default: 1, ...Q }],
  ['Low Mid Frequency', { max: 30, default: 12, ...FREQ }], ['Low Mid Gain', gain5], ['Low Mid Q', { max: 4, default: 1, ...Q }], ['High Mid Frequency', { max: 30, default: 20, ...FREQ }], ['High Mid Gain', gain5], ['High Mid Q', { max: 4, default: 1, ...Q }],
  ['High Type', KIND], ['High Frequency', { max: 30, default: 21, ...FREQ }], ['High Gain', gain5], ['High Q', { max: 4, default: 1, ...Q }],
].map(([label, more], i) => [i, `eq${i}`, section, 'Equalizer', label, more]);
const eqGraph = { range: 12, db: (v) => (v - 64) / 5, hz: (v) => HZ[v], qv: (v) => QS[v], bands: [['lowshelf', 3], ['peak', 6], ['peak', 9], ['highshelf', 13]].map(([type, i]) => ({ type, freq: `eq${i}`, gain: `eq${i + 1}`, q: `eq${i + 2}`, on: 'eq0' })) };
const PEDALS = split('FC1|FC2|Left pedal|Center pedal');

/** A stored tone in three bytes (bank MSB 0, bank LSB 0 for the presets and 64 for the user tones, program): first the presets, then the user tones. */
const toneGet = (d, o) => (d[o + 1] === 64 ? Math.min(P - 1 + USERS, P + d[o + 2]) : Math.min(P - 1, d[o + 2])), tonePut = (d, o, v) => { d[o] = 0; d[o + 1] = v < P ? 0 : 64; d[o + 2] = v < P ? v : v - P; };
const userName = (ctx, i) => ctx?.names?.tone?.get?.(`1:${i}`), toneLabel = (v, ctx) => (v < P ? `Preset ${num2(v + 1)} ${PIANOS[v]}` : `User ${num3(v - P + 1)}${userName(ctx, v - P) ? ` ${userName(ctx, v - P)}` : ''}`);
const toneList = (ctx) => range(P + USERS, (v) => [v, toneLabel(v, ctx)]);
const pickTone = (o) => ({ size: 3, control: 'list', max: P - 1 + USERS, options: toneList(), get: (d) => toneGet(d, o), set: (d, v) => tonePut(d, o, v), dynamic: (_d, ctx) => ({ options: toneList(ctx) }) });
const selected = (ctx, v) => { const b = [0, 0, 0]; tonePut(b, 0, v); return dt1(MODEL, ctx.deviceId, intToAddr(SELECT), b); };
const FUNCTION = { max: 8, control: 'list', ...listed('Song|Tempo|Play/Stop|Song Reset|Master Tune|Ambience Type|Pedal Assign|Tone Button Mode|MIDI Out Switch') };
/** A bank or program that the setup sends: its switch and its value; 128 is off. */
const sent = (o, from) => ({ size: 2, control: 'list', max: 128, default: 128, ...orOff(from), get: (d) => (d[o] ? d[o + 1] : 128), set: (d, v) => { d[o] = v < 128 ? 1 : 0; if (v < 128) d[o + 1] = v; } });
const S0 = A('30 00 00 00'), sAt = (s) => S0 + off(s), SELECT = sAt('02 15');
const [BUTTONS, PICK, MIDI] = [16 + 8 + 16 + 2 + 3, 16 + 8 + 16 + 2 + 3 + 12, 16 + 8 + 16 + 2 + 3 + 12 + 7];
const SETUP = build('setup', [
  [S0, 16, range(16, (i) => [i, `name${i}`, 'setup', 'Name', `Name ${i + 1}`, { min: 32, max: 127, default: 32, hidden: true }])],
  ...PEDALS.flatMap((s, i) => [['01 1B', '01 1E', '01 27', '01 2A'][i], ['01 21', '01 24', '01 2D', '01 30'][i]].map((a, k) => [sAt(a), 1, [[0, `pedal${i}${k}`, 'setup', 'Pedals', k ? `${s}, second` : s, { ...(k ? two : one(22)), help: k ? 'A second function that the pedal controls at the same time.' : 'The function of the pedal.' }]]])),
  [sAt('01 39'), 16, EQ('setup')],
  [sAt('01 55'), 2, [[0, 'ambience', 'setup', 'Ambience', 'Type', AMBIENCE], [1, 'ambLevel', 'setup', 'Ambience', 'Level', { default: 40, control: 'knob' }]]],
  [sAt('01 60'), 3, range(3, (i) => [i, `fn${i}`, 'setup', 'Function buttons', `[F${i + 1}]`, { ...FUNCTION, default: [7, 5, 0][i] }])],
  [sAt('01 64'), 12, range(4, (i) => [3 * i, `button${i}`, 'setup', 'Tone buttons', `[TONE ${i + 1}]`, { ...pickTone(BUTTONS + 3 * i), default: [0, 7, 14, 23][i], help: 'The tone that the button selects.' }])],
  [sAt('02 14'), 7, [
    [0, 'number', 'setup', 'Tone', 'Tone button', { max: 3, ...listed('1|2|3|4'), help: 'The tone button that is lit. It does not select a tone.' }],
    [1, 'tone', 'setup', 'Tone', 'Tone', {
      ...pickTone(PICK + 1), help: `Loads the tone on the ${N}. Changes on the Tone page are lost.`,
      send: (v, ctx) => [selected(ctx, v), ask(TEMP, SIZE)(ctx)],
      after: (_d, v, ctx) => (v >= P && /^Empty$/i.test(userName(ctx, v - P) ?? '') ? `User tone ${num3(v - P + 1)} is empty. The ${N} keeps its tone.` : undefined),
    }],
    [4, 'transpose', 'setup', 'Keyboard', 'Transpose', { max: 1, ...OFF_ON }], [5, 'semis', 'setup', 'Keyboard', 'Transpose value', { min: 52, max: 76, default: 64, control: 'knob', ...around(64) }],
    [6, 'width', 'setup', 'Keyboard', 'Panning Width', { max: 100, default: 100, control: 'knob', format: (v) => `${v}%`, help: 'More: low keys farther to the left and high keys farther to the right.' }],
  ]],
  [sAt('40 2F'), 7, [
    [0, 'txChannel', 'setup', 'MIDI', 'Transmit Channel', { max: 15, ...CHANNEL }], [1, 'txMsb', 'setup', 'MIDI', 'Bank MSB Sent', { ...sent(MIDI + 1, 0), help: 'Sent when this setup is selected on the unit.' }], [3, 'txLsb', 'setup', 'MIDI', 'Bank LSB Sent', { ...sent(MIDI + 3, 0), help: 'Sent when this setup is selected on the unit.' }],
    [5, 'txProgram', 'setup', 'MIDI', 'Program Change Sent', { ...sent(MIDI + 5, 1), help: 'Sent when this setup is selected on the unit.' }],
  ]],
]);
const Y0 = A('20 00 00 00'), MODE = { max: 1, ...listed('Setup|System') }, OUT = { max: 2, ...listed('A|B|A+B'), default: 2 }, NOTE88 = { max: 87, control: 'list', options: KEYS.map((s, i) => [i, s]) };
const balance = (v) => `A:${v <= 64 ? 100 : 2 * (114 - v)} B:${v >= 64 ? 100 : 2 * (v - 14)}`, delta = { min: 1, max: 127, default: 64, control: 'knob', ...around(64) };
const SYSTEM = build('system', [
  [Y0, 14, [
    [0, 'tune', 'system', 'Tuning and level', 'Master Tune', { nibbles: 4, min: 24, max: 2024, default: 1024, control: 'knob', ...TUNE }], [4, 'temper', 'system', 'Tuning and level', 'Temperament', { max: 7, ...listed('Equal|Just Major|Just Minor|Pythagorean|Kirnberger|Meantone|Werckmeister|Arabic') }],
    [5, 'temperKey', 'system', 'Tuning and level', 'Temperament Key', { max: 11, ...listed('C|C#|D|Eb|E|F|F#|G|G#|A|Bb|B') }], [6, 'volume', 'system', 'Tuning and level', 'Master Volume', { default: 127, control: 'knob' }], [7, 'gain', 'system', 'Tuning and level', 'Output Gain', { min: 52, max: 76, default: 64, control: 'knob', format: (v) => `${signed(v - 64)} dB` }],
    [8, 'eqMode', 'system', 'Settings from', 'Equalizer', MODE], [9, 'pedalMode', 'system', 'Settings from', 'Piano pedals', MODE], [10, 'footMode', 'system', 'Settings from', 'Pedals FC1 and FC2', MODE], [11, 'ambMode', 'system', 'Settings from', 'Ambience', { ...MODE, default: 1 }],
    [12, 'songVolume', 'system', 'Tuning and level', 'GM2/WAV Volume', { default: 127, control: 'knob', help: 'The level of songs.' }], [13, 'txEdit', 'system', 'MIDI', 'Tx Edit', { max: 1, default: 1, ...OFF_ON, help: 'On: the unit sends the changes you make on its panel, and they show here.' }],
  ]],
  ...split('Left pedal|Center pedal|FC1|FC2').flatMap((s, i) => [0, 1].map((k) => [Y0 + 16 + 6 * i + 3 * k, 1, [[0, `pedal${i}${k}`, 'system', 'Pedals', k ? `${s}, second` : s, { ...(k ? two : one(24)), help: k ? 'A second function that the pedal controls at the same time.' : 'The function of the pedal.' }]]])),
  [Y0 + 40, 34, [
    [0, 'songOut', 'system', 'MIDI', 'Song MIDI Output', { max: 1, ...OFF_ON }], [1, 'rx', 'system', 'MIDI', 'V-Piano Rx Channel', { max: 16, options: [...CHANNEL.options, [16, 'Off']] }], [2, 'playMode', 'system', 'Tuning and level', 'Song Play Mode', { max: 1, ...listed('One song|All songs') }],
    [3, 'touch', 'system', 'Key touch', 'Key Touch', { min: 1, max: 5, default: 3, ...listed('Super light|Light|Medium|Heavy|Super heavy', 1) }], [4, 'touchOffset', 'system', 'Key touch', 'Key Touch Offset', { min: 54, max: 73, default: 64, control: 'knob', ...around(64) }],
    [5, 'velocity', 'system', 'Key touch', 'Velocity', { control: 'knob', format: (v) => (v ? String(v) : 'Real'), help: 'Real: as you play. A number: every note has this velocity.' }], [6, 'delay', 'system', 'Key touch', 'Velocity Delay Sens', { ...delta, help: 'Less than 0: hard notes start later. More than 0: soft notes start later.' }],
    [7, 'follow', 'system', 'Key touch', 'Velocity Key Follow Sens', { ...delta, help: 'More: high keys feel heavier and low keys lighter.' }], [8, 'emotion', 'system', 'Key touch', 'Piano Emotion', { default: 20, control: 'knob', help: 'More: a stronger attack on short notes.' }],
    ...EQ('system').map(([i, ...r]) => [9 + i, ...r]),
    [25, 'ambience', 'system', 'Ambience', 'Type', { ...AMBIENCE, default: 9 }], [26, 'ambLevel', 'system', 'Ambience', 'Level', { default: 40, control: 'knob' }], [27, 'outPiano', 'system', 'Outputs', 'V-Piano Output', OUT], [28, 'outSong', 'system', 'Outputs', 'GM2/WAV Output', OUT],
    [29, 'balance', 'system', 'Outputs', 'Output Balance', { min: 14, max: 114, default: 64, control: 'knob', format: balance }], [30, 'line', 'system', 'Outputs', 'Line Out Mode', { max: 1, ...listed('Stereo|Mono') }],
    [31, 'perspective', 'system', 'Outputs', 'Sound Perspective', { max: 2, ...listed('Off|A: dry, B: ambience|Grand ambience'), help: 'For four loudspeakers.' }], [32, 'phones', 'system', 'Outputs', 'Headphone Mode', { max: 2, default: 2, ...listed('A|B|All') }], [33, 'info', 'system', 'Outputs', 'Information Type', { max: 3, default: 1, ...listed('Off|Basic|Ambience|Pedal'), help: 'What the tone screen of the unit shows.' }],
  ]],
  [Y0 + off('03 00'), 4, range(4, (i) => [i, `favorite${i}`, 'system', 'Favorite setups', `[TONE ${i + 1}]`, { max: 99, control: 'list', default: i, options: range(100, (k) => [k, `Setup ${num3(k + 1)}`]), help: 'The setup that the button selects when the buttons select setups.' }])],
  [Y0 + off('04 00'), 7, [
    [0, 'link', 'system', M.link, M.link === 'V-LINK' ? M.link : 'Switch', { max: 1, ...OFF_ON }], ...(M.link === 'V-LINK' ? [[1, 'linkMode', 'system', M.link, 'Mode', { max: 1, ...listed('Bank and program|Note') }], [2, 'linkLow', 'system', M.link, 'Lowest No.', { control: 'knob' }]] : [1, 2].map((i) => [i, `kept${i}`, 'system', M.link, `Byte ${i}`, { hidden: true }])), [3, 'linkChannel', 'system', M.link, 'Transmit Channel', { max: 15, ...CHANNEL }],
    [4, 'linkFrom', 'system', M.link, 'Lowest key', NOTE88], [5, 'linkTo', 'system', M.link, 'Highest key', { ...NOTE88, default: 87 }], [6, 'linkLocal', 'system', M.link, 'Local Switch', { max: 1, default: 1, ...OFF_ON, help: 'Off: these keys make no sound.' }],
  ]],
]);
const BUILT = { tone: TONE, setup: SETUP, system: SYSTEM };

// ------------------------------------------------------------------ valid values, names, new objects
function safe(kind, data) {
  const d = Uint8Array.from(data, (v) => v & 127);
  for (const p of BUILT[kind].params) {
    const v = p.get ? p.get(d) : p.nibbles ? range(4, (i) => d[p.offset + i] & 15).reduce((a, x) => a * 16 + x, 0) : d[p.offset], put = (x) => { if (p.set) p.set(d, x); else if (p.nibbles) range(4, (i) => { d[p.offset + i] = (x >> (12 - 4 * i)) & 15; }); else d[p.offset] = x; };
    if (v < p.min || v > p.max || (p.options && !p.options.some(([x]) => x === v))) put(p.default); else if (p.get || p.nibbles) put(v);
  }
  return d;
}
function defaults(kind) {
  const d = new Uint8Array(BUILT[kind].size);
  for (const p of BUILT[kind].params) if (p.set) p.set(d, p.default); else if (p.nibbles) range(4, (i) => { d[p.offset + i] = (p.default >> (12 - 4 * i)) & 15; }); else d[p.offset] = p.default;
  return kind === 'system' ? d : NAME.set(d, kind === 'tone' ? 'New Tone' : 'New Setup');
}
const NAME = { length: 16, get: (d) => String.fromCharCode(...d.slice(0, 16)).replace(/[\0 ]+$/, ''), set: (d, s) => { const t = String(s ?? '').replace(/[^ -~]/g, ' ').slice(0, 16).padEnd(16); for (let i = 0; i < 16; i++) d[i] = t.charCodeAt(i); return d; } };
const nameOf = (d) => NAME.get(d), isEmpty = (d) => (KNOWN ? word(d, MODEL_AT) === 0 : /^(Empty)?$/i.test(nameOf(d).trim()));

// ------------------------------------------------------------------ reading and writing
const PIECE = 128, PART = 240; // PART: the pieces that the unit sends
/** A whole tone from an address on. The curve in use is left out: the unit works it out itself. So is a piano of 0, which is none. */
const writeTone = (at, data, dev) => [...(word(data, MODEL_AT) ? [[0, CURRENT]] : [[0, MODEL_AT], [MODEL_AT + 4, CURRENT]]), [CURRENT + 176, SIZE]].flatMap(([a, z]) => range(Math.ceil((z - a) / PIECE), (i) => a + PIECE * i).map((o) => dt1(MODEL, dev, intToAddr(at + o), Array.from(data.slice(o, Math.min(z, o + PIECE))))));
/** The system ends with the master volume once more: when a pedal that works on it gets another function, the unit sets the volume to 127. */
const write = (kind, data, dev) => { const d = safe(kind, data); return kind === 'tone' ? writeTone(TEMP, d, dev) : [...BUILT[kind].parts.map((p) => dt1(MODEL, dev, intToAddr(p.address), Array.from(d.slice(p.offset, p.offset + p.size)))), ...(kind === 'system' ? [dt1(MODEL, dev, intToAddr(Y0 + 6), [d[6]])] : [])]; };
/** Keeps the user tones at power off: the unit writes all of them into its flash memory. */
const COMMAND = A('04 00 00 00'), BUSY = COMMAND + 4, keep = (dev) => dt1(MODEL, dev, intToAddr(COMMAND), [3, 0, 0, 0]);
const store = (i, d, dev) => [...writeTone(userAt(i), safe('tone', d), dev), keep(dev)];
/** Where an address belongs: {kind, a: the address as in the edit area, bank: 0 presets or 1 user tones, i}. */
function whereIs(a) {
  for (const [bank, first, n] of [[0, presetAt(0), P], [1, userAt(0), USERS]]) if (a >= first && a < first + (n << 14)) return { kind: 'tone', bank, i: (a - first) >> 14, a: TEMP + ((a - first) & 0x3fff) };
  const kind = Object.keys(BUILT).find((k) => BUILT[k].parts.some((p) => a >= p.address && a < p.address + p.size));
  return kind ? { kind, a, bank: null } : null;
}
function lay(kind, d, raw, stored = false) {
  const p = parseDt1(raw, MODEL), w = p?.ok ? overlap(kind, addrToInt(p.addr), p.data.length) : null;
  if (!w || (!stored && w.bank !== null)) return false;
  for (const x of BUILT[kind].parts) for (let i = Math.max(0, x.address - w.a); i < p.data.length && w.a + i < x.address + x.size; i++) d[x.offset + w.a + i - x.address] = p.data[i];
  return true;
}
/** As whereIs, for a message that starts before the first byte of the object. */
function overlap(kind, a, n) {
  const w = whereIs(a);
  if (w) return w.kind === kind ? w : null;
  return BUILT[kind].parts.some((p) => a < p.address + p.size && a + n > p.address) ? { kind, a, bank: null } : null;
}
const fetchParts = async (api, kind) => { const d = defaults(kind); for (const p of BUILT[kind].parts) d.set(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(p.address), p.size), p.offset); return d; };
const fetchTone = async (api, bank, i) => {
  const d = await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(bank ? userAt(i) : presetAt(i)), SIZE);
  if (isEmpty(d)) throw new Error(`User tone ${num3(i + 1)} is empty.`);
  return d;
};
const fromSyx = (kind) => (msgs) => {
  const d = defaults(kind);
  let first, n = 0;
  for (const m of msgs) {
    const p = parseDt1(m, MODEL), w = p?.ok ? overlap(kind, addrToInt(p.addr), p.data.length) : null;
    if (!w) continue;
    const id = `${w.bank}:${w.i}`; first ??= id;
    if (id === first && lay(kind, d, m, true)) n++;
  }
  return n && !(kind === 'tone' && isEmpty(d)) ? safe(kind, d) : null;
};
const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b), isData = (raw) => !!parseDt1(raw, MODEL);
const command = (raw) => { const p = parseDt1(raw, MODEL); return p?.ok && addrToInt(p.addr) === COMMAND ? p.data : null; };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
/** Waits until the flash memory is written, then reads the tone again: is it there? */
async function stored(api, _bank, i, data) {
  for (let k = 0; k < 40; k++) {
    let busy = null;
    try { busy = await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(BUSY), 2, { timeout: 1500, retries: 0 }); } catch { /* still writing */ }
    if (busy && !busy[0] && !busy[1]) break;
    await pause(500);
  }
  const d = await fetchTone(api, 1, i), want = safe('tone', data);
  return d.every((v, k) => (k >= CURRENT && k < CURRENT + 176) || v === want[k]);
}

// ------------------------------------------------------------------ simulator (demo mode, tests)
function demo(i) {
  const d = defaults('tone'), set = (k, v) => TONE.params.find((p) => p.key === k).set(d, v), [name, piano, more] = [['Demo Grand', 0, {}], ['Demo Soft Felt', 4, { hammer: -40, lift: 10 }], ['Demo Metal', 27, { cross: 45, string: 30 }], ['Demo Old Upright', 12, { unison: 60, damping: 20 }]][i % 4];
  NAME.set(d, name); if (KNOWN) set('piano', piano); else putWord(d, MODEL_AT, 0x2001 + piano); for (const [k, v] of Object.entries(more)) set(k, v);
  if (i % 4 === 1) KEYS.forEach((_, k) => set(`hammer${k}`, Math.round(-30 + (60 * k) / 87)));
  return d;
}
function curveOf(d) { // near the curves of the unit, for the picture in demo mode
  KEYS.forEach((_, k) => { const t = word(d, k < SPLIT ? off('03 46') : off('03 44')), x = (k - 44) / 44, v = t === 3 ? word(d, USER + 2 * k) - MID : Math.round([6, 9, 13][t] * 10 * (x < 0 ? -(x ** 4) * 1.6 : x ** 4 * 3)); putWord(d, CURRENT + 2 * k, MID + v); });
  return d;
}
function simulate() {
  const mem = new Map(), lie = (kind, d) => { for (const p of BUILT[kind].parts) for (let i = 0; i < p.size; i++) mem.set(p.address + i, d[p.offset + i]); };
  const presets = PIANOS.map((s, i) => { const d = defaults('tone'); putWord(d, MODEL_AT, 0x2001 + i); if (KNOWN) TONE.params.find((p) => p.key === 'piano').set(d, i); return curveOf(NAME.set(d, s)); });
  const users = range(USERS, (i) => { if (i < 4) return curveOf(demo(i)); const d = new Uint8Array(SIZE); d.set([...'Empty'].map((c) => c.charCodeAt(0))); return d; });
  const edit = presets[0].slice();
  lie('setup', NAME.set(defaults('setup'), 'Demo Setup')); lie('system', defaults('system'));
  const area = (a) => { const w = whereIs(a); return w?.kind !== 'tone' ? null : { d: w.bank === null ? edit : w.bank ? users[w.i] : presets[w.i], o: w.a - TEMP, fixed: w.bank === 0 }; };
  const select = (b) => { const v = toneGet(b, 0), d = v < P ? presets[v] : users[v - P]; if (b[0] || !d || isEmpty(d)) return; edit.set(d); b.forEach((x, i) => mem.set(SELECT + i, x)); };
  let bank = [0, 0];
  return {
    mem, presets, users, edit,
    handle(d) {
      const s = d[0] & 0xf0, mine = (d[0] & 15) === mem.get(Y0 + 41);
      if (s === 0xb0) { if (mine && (d[1] === 0 || d[1] === 32)) bank[d[1] ? 1 : 0] = d[2]; return []; }
      if (s === 0xc0) { if (mine) select([...bank, d[1]]); return []; }
      if (d[0] !== 0xf0) return null;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x39, 0x02, 1, 0, 0, 1, 0, 1, 0xf7]];
      if (!isOurs(d)) return null;
      const p = parseDt1(d, MODEL);
      if (p) {
        const a = addrToInt(p.addr), t = area(a);
        if (!p.ok) return [];
        if (a === SELECT && p.data.length === 3) { select(Array.from(p.data)); return []; }
        if (a === COMMAND && p.data[0] === 1) { users[p.data[3]] = edit.slice(); return [dt1(MODEL, d[2], intToAddr(COMMAND), [0x77, p.data[3]])]; }
        if (a === COMMAND + 10) { for (const k of range(88, (i) => i)) if (p.data[1] === 1 || (p.data[1] === 2) === (k < SPLIT)) putWord(edit, USER + 2 * k, word(edit, CURRENT + 2 * k)); return []; }
        p.data.forEach((v, i) => { if (t && !t.fixed && t.o + i < SIZE) t.d[t.o + i] = v; else if (mem.has(a + i)) mem.set(a + i, v); });
        if (t?.d === edit) curveOf(edit);
        return [];
      }
      if (d[6] !== 0x11) return [];
      const a = addrToInt(Array.from(d.slice(7, 11))), size = addrToInt(Array.from(d.slice(11, 15))), t = area(a), out = [];
      const at = (i) => (t ? t.d[t.o + i] ?? 0 : a >= COMMAND + 16 && a < COMMAND + 116 ? (isEmpty(users[a + i - COMMAND - 16]) ? 0 : 1) : mem.get(a + i) ?? 0);
      if (!t && !whereIs(a) && !(a >= COMMAND && a < COMMAND + 116)) return [];
      for (let i = 0; i < size; i += PART) out.push(dt1(MODEL, d[2], intToAddr(a + i), range(Math.min(PART, size - i), (k) => at(i + k))));
      return out;
    },
  };
}

// ------------------------------------------------------------------ messages in words, files
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
const labelOf = (w) => (w.bank === null ? { tone: 'Tone that plays', setup: 'Setup that plays', system: 'System' }[w.kind] : w.bank ? `User tone ${num3(w.i + 1)}` : `Preset tone ${num2(w.i + 1)}`);
function describe(raw) {
  const c = command(raw);
  if (c) return c[0] === 3 ? `${N}: writes the user tones into the flash memory` : c[0] === 1 ? `${N}: stores the tone that plays as user tone ${num3(c[3] + 1)}` : c[0] === 0x77 ? `${N}: user tone ${num3(c[1] + 1)} is stored` : `${N}: memory command ${hex(c)}`;
  const p = parseDt1(raw, MODEL);
  if (p) { const w = whereIs(addrToInt(p.addr)); return `${N} DT1 ${hex(p.addr)} (${p.data.length} bytes)${w ? `: ${labelOf(w)}` : ''}${p.ok ? '' : ' checksum error'}`; }
  return isOurs(raw) && raw[6] === 0x11 ? `${N} RQ1 ${hex(raw.slice(7, 11))} size ${addrToInt(Array.from(raw.slice(11, 15)))}` : null;
}
/** A SysEx file split into the objects it holds. Each user tone gets a message of its own that keeps it at power off; empty ones are left out. */
function libraryItems(msgs) {
  const items = new Map();
  for (const m of msgs) {
    if (command(m)) continue;
    const p = parseDt1(m, MODEL), w = p?.ok ? whereIs(addrToInt(p.addr)) : null, label = w ? labelOf(w) : 'Other messages';
    if (!items.has(label)) items.set(label, { key: label.toLowerCase(), label, object: w?.kind ?? null, name: '', bank: w?.bank, msgs: [] });
    items.get(label).msgs.push(m);
  }
  const out = [];
  for (const { bank, ...it } of items.values()) {
    if (it.object === 'tone' || it.object === 'setup') { const d = fromSyx(it.object)(it.msgs); if (!d) continue; it.name = nameOf(d); }
    if (bank === 1) it.msgs.push(Uint8Array.from(keep(it.msgs[0][2])));
    out.push(it);
  }
  return out;
}
/** The user tones that some messages replace. */
const replaces = (msgs) => [...new Set(msgs.flatMap((m) => { const p = parseDt1(m, MODEL), w = p?.ok ? whereIs(addrToInt(p.addr)) : null, c = command(m); return w?.bank === 1 ? [w.i] : c?.[0] === 1 ? [c[3]] : []; }))].sort((a, b) => a - b);
/** Bytes of the system or the setup that a message from elsewhere must not write: the ranges of the pedals. */
function skipOnSend(raw) {
  const p = parseDt1(raw, MODEL);
  if (!p?.ok) return null;
  const a = addrToInt(p.addr), top = p.addr[0];
  if (top === 0x01) return 'preset tones (the unit cannot change them)';
  if (top === 0x04) return KNOWN && command(raw)?.[0] === 3 ? null : 'memory commands';
  if (top === 0x02 && !KNOWN) return 'user tones (their place in the memory is not in the manual)';
  if (top === 0x20 || top === 0x30) { const own = BUILT[top === 0x20 ? 'system' : 'setup'].parts; if (p.data.some((_, i) => !own.some((x) => a + i >= x.address && a + i < x.address + x.size))) return 'settings with bytes that damage the pedal ranges'; }
  return null;
}

// ------------------------------------------------------------------ sounds of other instruments
const at = (key) => TONE.params.find((p) => p.key === key), get = (d, key) => at(key).get(d), put = (d, key, v) => at(key).set(d, v);
function toCommon(d) {
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d).trim() || 'Piano', osc: [{ on: true, wave: `rom:${KNOWN ? PIANOS[Math.max(0, Math.min(P - 1, get(d, 'piano')))] : nameOf(d).trim() || 'Piano'}`, coarse: 0, fine: 0, level: 1 }],
    voice: { mode: 'poly' }, amp: { level: 1 }, extra: { family: M.id, model: M.id, match: hashBytes([...d.slice(0, CURRENT), ...d.slice(USER)]), tone: toBase64(d) },
  };
}
function fromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === M.id && c.extra.tone) { const d = fromBase64(c.extra.tone); if (d.length === SIZE && !isEmpty(d)) { r.mapped.push('the whole sound (the same instrument)'); return { data: safe('tone', d), report: tidy(r), choices: [] }; } }
  const d = base?.length === SIZE ? safe('tone', base) : defaults('tone'), all = (c?.osc ?? []).filter((x) => x && x.on !== false && (x.level ?? 1) > 0), text = String(all[0]?.wave ?? '').replace(/^\w+:/, '');
  if (c?.name) NAME.set(d, c.name);
  const same = PIANOS.findIndex((x) => x.toLowerCase() === text.toLowerCase()), n = same >= 0 ? same : /upright/i.test(text) ? 12 : /honky/i.test(text) ? 6 : Math.max(0, nearestName(text, PIANOS)), exact = PIANOS[n].toLowerCase() === text.toLowerCase();
  if (!KNOWN) r.dropped.push('The piano itself: the V-Piano Grand keeps the piano of the tone that plays'); else put(d, 'piano', n), (exact ? r.mapped : r.approximated).push(exact ? `Piano ${PIANOS[n]}` : `${text || 'Sound'} > piano ${PIANOS[n]}`);
  if (all.length > 1) r.dropped.push(`${all.length - 1} oscillator(s): the ${N} plays one piano`);
  const cut = c?.filter?.cutoff; if (Number.isFinite(cut)) { put(d, 'hammer', clamp(100 * (Math.min(1, cut) - 0.7), -70, 30)); r.approximated.push('Filter cutoff > Hammer Hardness'); } else if (c?.filter) r.dropped.push('Filter');
  const env = c?.amp?.env; if (Number.isFinite(env?.release)) { put(d, 'damping', clamp(100 * unit(env.release, 1), 0, 100)); r.approximated.push('Release > Damping Time'); }
  if (env && ((env.attack ?? 0) > 0.05 || (env.sustain ?? 1) < 0.95)) r.dropped.push('Attack and sustain');
  if (c?.lfo?.length) r.dropped.push('LFOs');
  for (const [k, e] of Object.entries(c?.effects ?? {})) if (e && (e.level ?? 0) > 0) r.dropped.push(`Effect ${e.type || k}`);
  return { data: safe('tone', d), report: tidy(r), choices: [] };
}

// ------------------------------------------------------------------ pages
/** The settings of the 88 keys: rows of two octaves from A to G#; two rows meet between G#4 and A4, as the halves of the tuning curve do. */
const keyGrid = ({ key, min, max, cents }) => ({
  wide: true, note: `Draw the ${cents ? 'pitch' : 'amount'} for each key.${cents ? ' It works with the type User.' : ''}`,
  pattern: ({ params }) => {
    const of = new Map(params.map((p) => [p.key, p])), steps = KEYS.map((_, i) => of.get(`${key}${i}`));
    const lane = (a) => ({ label: `${KEYS[a]} to ${KEYS[Math.min(87, a + ROW - 1)]}`, kind: 'bar', min, max, zero: 0, steps: range(ROW, (i) => steps[Math.min(87, a + i)]), ...(a + ROW > 88 ? { blank: (i) => a + i > 87 } : {}), ...(cents ? { show: (v) => signed(v / 10, 1), parse: (t) => { const v = Number(String(t).replace('+', '')); return Number.isFinite(v) ? clamp(10 * v, min, max) : null; } } : {}) });
    return { length: ROW, column: 'key', stepLabel: (i) => KEYS[i].replace(/\d$/, ''), lanes: range(4, (i) => lane(ROW * i)) };
  },
});
function curvePicture({ data }) {
  const W = 600, H = 110, line = (o, cls) => svg('polyline', { points: KEYS.map((_, i) => `${(8 + (i * (W - 16)) / 87).toFixed(1)},${(H / 2 - ((word(data, o + 2 * i) - MID) / 500) * (H / 2 - 6)).toFixed(1)}`).join(' '), fill: 'none', stroke: cls, 'stroke-width': 2 });
  return svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', style: 'width:100%;max-width:760px;display:block' }, svg('title', {}, 'Tuning curve in use, A0 to C8, -50 to +50 cent'),
    svg('line', { x1: 8, x2: W - 8, y1: H / 2, y2: H / 2, stroke: 'var(--muted)', 'stroke-width': 0.5 }), svg('line', { x1: 8 + (47.5 * (W - 16)) / 87, x2: 8 + (47.5 * (W - 16)) / 87, y1: 4, y2: H - 4, stroke: 'var(--muted)', 'stroke-width': 0.5, 'stroke-dasharray': '3 3' }), line(CURRENT, 'var(--accent)'));
}
const copyCurve = {
  label: 'Copy the curve to User', title: 'Copies the tuning curve in use to the user tuning of each key', sends: false,
  run: async (api) => {
    await api.send([dt1(MODEL, api.ctx.deviceId, intToAddr(COMMAND + 10), [0, 1])]);
    const d = Uint8Array.from(api.data); d.set(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(TEMP + CURRENT), USER + 176 - CURRENT), CURRENT);
    api.setData(d); api.refresh(); api.toast('Copied. Set the types to User to change it.', 'good');
  },
};
const recall = (ctx, bank, i) => [selected(ctx, bank ? P + i : i)];
const object = (kind) => ({
  init: () => defaults(kind), params: BUILT[kind].params, size: BUILT[kind].size, cols: 3,
  receive: (raw, data) => { const d = Uint8Array.from(data); return lay(kind, d, raw) ? d : null; },
  toSyx: (d, ctx) => write(kind, d, ctx.deviceId).flat(), fromSyx: fromSyx(kind), fetch: (api) => fetchParts(api, kind),
});
const askAll = (kind) => (ctx) => BUILT[kind].parts.map((p) => ask(p.address, p.size)(ctx)), toneStep = { accept: isData, expect: Math.ceil(SIZE / PART) };
const nameSend = (a) => (d, ctx) => [dt1(MODEL, ctx.deviceId, intToAddr(a), Array.from(d.slice(0, 16)))];
const PEDAL_NOTE = `Set the range of a pedal (Min, Max) on the unit${KNOWN ? ', under 4. Pedal' : ''}.`, KEEP = KNOWN ? 'press [WRITE] on the unit.' : 'use SETUP Write on the unit.';

const def = {
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  minGap: 20,
  // a request takes up to 30 ms in the emulator, and a message that comes in that time can be lost
  gapAfter: (raw) => { if (isOurs(raw) && raw[6] === 0x11) return 60; const c = command(raw); if (c) return c[0] === 3 || c[0] === 1 ? 8000 : 100; if ((raw[0] & 0xf0) === 0xc0) return 700; const p = parseDt1(raw, MODEL); return p?.ok && addrToInt(p.addr) === SELECT ? 700 : 0; },
  speedTest: { target: { object: 'tone', label: 'Tone' } },
  describe, simulate, libraryItems, skipOnSend,
  identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === 0x39 && raw[7] === 0x02,
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok, isOwn: isOurs, isRequest: (raw) => isOurs(raw) && raw[6] === 0x11,
  sendQuestion: (msgs) => { const l = replaces(msgs).map((i) => num3(i + 1)); return l.length ? `This overwrites user tone${l.length > 1 ? `s ${l[0]}-${l.at(-1)} (${l.length})` : ` ${l[0]}`} in the memory of the ${N}.` : null; },
  fullDump: [
    { request: 'Tone that plays', ...toneStep }, { request: 'Setup that plays', accept: isData, expect: SETUP.parts.length }, { request: 'System', accept: isData, expect: SYSTEM.parts.length },
    ...range(P, (i) => ({ label: `Preset tone ${num2(i + 1)}`, entry: 'Preset tones', group: 'Preset tones', bytes: ask(presetAt(i), SIZE), ...toneStep, seconds: 0.8 })),
    ...range(USERS, (i) => ({ label: `User tone ${num3(i + 1)}`, entry: 'User tones', group: 'User tones', bytes: ask(userAt(i), SIZE), ...toneStep, silentOk: true, seconds: 0.8 })),
  ],
  // empty user tones are left out; the last one brings the message that keeps them all at power off
  afterFullDump({ results, ctx }) {
    let last = null;
    for (const r of results) {
      if (!/^User tone /.test(r.label ?? r.step?.label ?? '') || !r.messages?.length) continue;
      if (fromSyx('tone')(r.messages)) last = r; else { r.messages = []; if (r.count !== undefined) r.count = 0; }
    }
    if (last) { last.messages = [...last.messages, Uint8Array.from(keep(ctx.deviceId))]; if (last.count !== undefined) last.count = last.messages.length; }
  },
  requests: [{ label: 'Tone that plays', bytes: ask(TEMP, SIZE) }, { label: 'Setup that plays', bytes: askAll('setup') }, { label: 'System', bytes: askAll('system') }],
  unitSetup: [{ name: 'Tx Edit', value: 'ON', where: KNOWN ? '[F4 (UTILITY)], 1. System' : 'System settings', need: 'showing the changes that you make on the unit.' }],
  ...(M.coverage ? { fromDocs: true } : {}),
  coverage: M.coverage ?? 'Edits the tone that plays with all 88 keys, the setup that plays and the system settings. Reads the 28 presets and 100 user tones, and stores user tones. Stored setups have no MIDI access. Checked with its own operating system in an emulator, not on hardware.',
  objects: [
    {
      key: 'tone', page: 'Tone', icon: '♫', label: 'Tone', autoLoad: true, ...object('tone'), name: nameOf, category: () => 'ac-piano',
      nameField: { ...NAME, help: 'Up to 16 letters, digits and signs.', send: nameSend(TEMP) }, setName: (d, s) => { NAME.set(d, s); }, toCommon, fromCommon,
      sections: [['tone', 'Tone'], ['hammer', 'Hammer'], ['cross', 'Cross resonance'], ['color', 'Tone color'], ['decay', 'Decay'], ['damping', 'Damping'], ['unison', 'Unison tune'], ['stretch', 'Stretch tune'], ['soft', 'Soft pedal'], ['eq', 'Tone EQ']].map(([key, label]) => ({ key, label })),
      layout: ['Tone', 'Resonance', 'Buttons of the tone screen', ...['Hammer Hardness', 'Cross Resonance', 'Tone Color', 'Decay Time', 'Damping Time', 'Unison Tune'].flatMap((s) => [s, `${s} of each key`]), 'Stretch Tune', 'User tuning of each key', 'Soft Pedal Sense', 'Soft Pedal Sense of each key', ...ZONES].map((group) => ({ group })),
      groupInfo: {
        ...Object.fromEntries(BY_KEY.map((k) => [k.card, keyGrid(k)])), 'Stretch Tune': { note: 'The curve in use for the 88 keys, from -50 to +50 cent.', draw: curvePicture, wide: true },
        ...Object.fromEntries(ZONES.map((z, i) => [z, { ...(i ? {} : { note: 'Where zones share keys, the zone with the highest number works.' }), eq: { range: 12, db: (v) => v / 5, hz: (v) => HZ[v], qv: (v) => QS[v], bands: [{ type: 'peak', on: `eq${i}on`, freq: `eq${i}f`, gain: `eq${i}g`, q: `eq${i}q` }] } }])),
      },
      sendAll: { label: `Send to the ${N}`, memory: false, build: (d, ctx) => write('tone', d, ctx.deviceId) },
      note: 'Edits the tone that plays, heard at once.',
      actions: [copyCurve],
      generator: { exclude: ['Buttons of the tone screen', 'Stretch Tune'] },
      slots: {
        label: 'Tones', banks: [[0, 'Presets'], [1, 'User tones']], count: (b) => (b ? USERS : P), slotLabel: (b, i) => (b ? num3(i + 1) : num2(i + 1)), name: nameOf, names: (b) => (b ? null : PIANOS), autoNames: [1],
        recall: (b, i, ctx) => recall(ctx, b, i), fetch: fetchTone,
        fetchName: async (api, b, i) => nameOf(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(b ? userAt(i) : presetAt(i)), 16)),
        writable: (b) => KNOWN && b === 1, store: (_b, i, ctx, d) => store(i, d, ctx.deviceId), stored,
        note: (b) => (!KNOWN ? 'To keep a tone, store it on the unit.' : b ? 'Store writes the memory of the unit and takes some seconds. Do not switch the unit off in this time.' : ''),
      },
    },
    {
      key: 'setup', page: 'Setup', icon: '▤', label: 'Setup', mainlib: false, autoLoad: true, ...object('setup'), name: nameOf, namesFrom: ['tone'],
      nameField: { ...NAME, help: 'Up to 16 letters, digits and signs.', send: nameSend(S0) }, setName: (d, s) => { NAME.set(d, s); }, sections: [{ key: 'setup', label: 'Setup' }],
      layout: ['Tone', 'Tone buttons', 'Ambience', 'Equalizer', 'Keyboard', 'Pedals', 'Function buttons', 'MIDI'].map((group) => ({ group })),
      groupInfo: { Equalizer: { note: 'The curve shows the low and high bands as shelves.', eq: eqGraph }, Pedals: { note: PEDAL_NOTE } },
      sendAll: { label: `Send to the ${N}`, memory: false, build: (d, ctx) => write('setup', d, ctx.deviceId) },
      note: `Edits the setup that plays. To keep it, ${KEEP}`,
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, autoLoad: true, ...object('system'), sections: [{ key: 'system', label: 'System' }],
      layout: ['Tuning and level', 'Key touch', 'Settings from', 'Ambience', 'Equalizer', 'Pedals', 'Outputs', 'MIDI', 'Favorite setups', M.link].map((group) => ({ group })),
      groupInfo: { 'Settings from': { note: 'Setup: each setup brings its own settings. System: the settings on this page stay.' }, Equalizer: { note: 'The curve shows the low and high bands as shelves.', eq: eqGraph }, Pedals: { note: PEDAL_NOTE } },
      sendAll: { label: `Send to the ${N}`, memory: false, build: (d, ctx) => write('system', d, ctx.deviceId) },
      note: KNOWN ? `Used at once. To keep the settings, ${KEEP}` : 'Used at once. To keep the settings, save them on the unit.',
    },
  ],
  _test: { MODEL, BUILT, PIANOS, KEYS, CURRENT, USER, MODEL_AT, TEMP, SELECT, COMMAND, userAt, presetAt, safe, defaults, write, writeTone, store, stored, keep, command, isEmpty, fromSyx, demo, toneGet, tonePut, skipOnSend, SIZE, get, put, askAll },
};
return def;
}

export default makeVPiano(V_PIANO);
