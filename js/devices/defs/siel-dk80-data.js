// Siel DK-80: the 36 bytes of a program, its messages and the sequencer memory, as the unit's own program (ROM E000 and D000)
// reads and writes them (docs/devices/siel-dk80.md). A program holds two voices, A and B, and the settings both share.
import { sequencer, keyName } from './siel-sequencer.js';
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const NAME = 'DK-80', SIZE = 36, PROGRAMS = 100, SEQ_SIZE = 1377, SEQ_AT = 0x229f, SEQ = 100, SEQ_OUT = 95;
const pad2 = (n) => String(n).padStart(2, '0');
export const progName = (n) => pad2(n);

// ------------------------------------------------------------------ messages
const ID = 0x21;
/** Programs 0-99, and 100: the sequencer memory. */
export const request = (n) => [0xf0, ID, 0x00, n, 0xf7];
export const isOurs = (b) => b[0] === 0xf0 && b[1] === ID && (b[2] === 0 || b[2] === 2) && b[b.length - 1] === 0xf7;
export const isRequest = (b) => isOurs(b) && b[2] === 0 && b.length === 5 && b[3] <= SEQ;
const isData = (b, size) => isOurs(b) && b[2] === 2 && b.length === 6 + 2 * size && b.subarray(5, -1).every((x) => x < 16);
export const isProgram = (b) => isData(b, SIZE) && b[3] < PROGRAMS;
export const isSequence = (b) => isData(b, SEQ_SIZE) && b[3] === SEQ;
const wrap = (n, flag, bytes) => { const m = new Uint8Array(6 + 2 * bytes.length); m.set([0xf0, ID, 2, n, flag]); bytes.forEach((v, i) => { m[5 + 2 * i] = v & 15; m[6 + 2 * i] = v >> 4; }); m[m.length - 1] = 0xf7; return m; };
const unwrap = (m) => Uint8Array.from({ length: (m.length - 6) / 2 }, (_, i) => m[5 + 2 * i] | (m[6 + 2 * i] << 4));
export const programMessage = (n, d) => wrap(n, 0, d.subarray(0, SIZE));
export const programOf = (m) => unwrap(m);
// the unit sends its sequencer memory from the last byte to the first; here it runs from the first
export const sequenceMessage = (d) => wrap(SEQ, 1, Uint8Array.from(d).reverse());
export const sequenceOf = (m) => unwrap(m).reverse();

// ------------------------------------------------------------------ places in the program
const lo = (i) => [(d) => d[i] & 15, (d, v) => { d[i] = (d[i] & 0xf0) | v; }];
const hi = (i) => [(d) => d[i] >> 4, (d, v) => { d[i] = (d[i] & 15) | (v << 4); }];
const bits = (i, at, n = 1, plus = 0) => { const m = (1 << n) - 1; return [(d) => ((d[i] >> at) & m) + plus, (d, v) => { d[i] = (d[i] & ~(m << at)) | (((v - plus) & m) << at); }]; };
const not = ([get, set]) => [(d) => 1 - get(d), (d, v) => set(d, 1 - v)];
const byte = (i) => [(d) => Math.min(61, d[i]), (d, v) => { d[i] = v; }];
/** Cutoff: 0 to 75 in steps of 2, 76 to 99 in steps of 4. */
const cutoff = (i) => [(d) => (d[i] <= 0x96 ? d[i] >> 1 : Math.min(99, 75 + ((d[i] - 0x96) >> 2))), (d, v) => { d[i] = v <= 75 ? 2 * v : 0x9a + 4 * (v - 76); }];
const SAW = [[0xbf, 0x47], [0xf0, 0x7b], [0x00, 0xbf]]; // what the unit puts in the place of the square levels for saw 16', 8', 4'
const waveOf = (s) => bits(35, 2 * s, 2), footOf = (s) => bits(35, 4 + 2 * s, 2, 1);
const fill = (d, s, pair) => { [d[2 * s], d[2 * s + 1]] = pair; };
/** The unit puts new values into the levels when the wave changes. */
const wave = (s) => { const [get, set] = waveOf(s); return [(d) => Math.min(2, get(d)), (d, v) => { set(d, v); if (v === 2) { const f = Math.min(3, footOf(s)[0](d)); footOf(s)[1](d, f); fill(d, s, SAW[f - 1]); } else fill(d, s, [0xff, 0xff]); }]; };
const foot = (s) => { const [get, set] = footOf(s); return [(d) => Math.min(3, get(d)), (d, v) => { set(d, v); fill(d, s, SAW[v - 1]); }]; };

export const ON_OFF = [[0, 'Off'], [1, 'On']];
const G = (s, n) => `${n} ${'AB'[s]}`, pick = (...t) => ({ options: t, control: 'list' }), sw = { options: ON_OFF, control: 'switch' }, k15 = { min: 0, max: 15 }, level = { ...k15, twice: true };
/** [number on the panel, label, place for the voice, look, help]; the number also gives the controller. */
const VOICE = [
  ['Oscillator', [
    [62, 'Waves', wave, { ...pick([0, 'Off'], [1, 'Square'], [2, 'Saw']), relayout: true, help: 'A new wave sets the levels of the square wave to 15.' }],
    [63, 'Saw foot', foot, { ...pick([1, '16\''], [2, '8\''], [3, '4\'']), only: 2 }],
    [64, 'Square 16\'', (s) => lo(2 * s), { ...k15, only: 1 }], [65, 'Square 8\'', (s) => hi(2 * s), { ...k15, only: 1 }],
    [66, 'Square 4\'', (s) => lo(1 + 2 * s), { ...k15, only: 1 }], [67, 'Square 2\'', (s) => hi(1 + 2 * s), { ...k15, only: 1 }],
    [61, 'Split', (s) => byte(31 - s), { min: 0, max: 61 }],
  ]],
  ['Amplifier', [
    [11, 'Attack', (s) => lo(7 + 2 * s), k15], [12, 'Decay', (s) => hi(7 + 2 * s), k15], [13, 'Break point', (s) => hi(14 + s), level],
    [14, 'Slope', (s) => lo(6 + 2 * s), k15], [15, 'Sustain', (s) => lo(14 + s), level], [16, 'Release', (s) => hi(6 + 2 * s), k15],
    [17, 'Dynamics', (s) => bits(34, s ? 2 : 6), { ...sw, help: 'The key velocity changes the volume.' }], [18, 'Damper pedal', (s) => bits(34, 4 + s), { ...sw, help: 'This voice follows the damper pedal.' }],
  ]],
  ['Filter', [
    [71, 'Cutoff', (s) => cutoff(28 + s), { min: 0, max: 99, help: '0: no sound.' }], [72, 'Resonance', (s) => (s ? lo : hi)(21), k15], [75, 'Envelope', (s) => (s ? lo : hi)(18), { ...k15, help: 'How much the filter envelope opens the filter.' }],
    [73, 'Key track', (s) => bits(33, 2 * s, 2), pick([0, 'Off'], [1, 'Half'], [2, 'Full'])], [74, 'Trigger', (s) => bits(33, 6 + s, 1, 1), { ...pick([1, 'Single'], [2, 'Multi']), help: 'Single: the envelope starts again only after all keys were up. Multi: it starts with every key.' }],
    [31, 'Attack', (s) => lo(11 + 2 * s), k15], [32, 'Decay', (s) => hi(11 + 2 * s), k15], [33, 'Break point', (s) => hi(16 + s), level],
    [34, 'Slope', (s) => lo(10 + 2 * s), k15], [35, 'Sustain', (s) => lo(16 + s), level], [36, 'Release', (s) => hi(10 + 2 * s), k15],
    [37, 'Dynamics', (s) => bits(34, s ? 3 : 7), { ...sw, help: 'The key velocity changes the filter envelope.' }],
  ]],
  ['LFO to filter', [
    [46, 'Waves', (s) => bits(33, 4 + s, 1, 1), pick([1, 'Triangle'], [2, 'Square'])], [41, 'Frequency', (s) => (s ? hi : lo)(5), k15], [43, 'Initial level', (s) => (s ? lo : hi)(24), k15], [42, 'Final level', (s) => (s ? lo : hi)(25), k15],
    [44, 'Delay time', (s) => (s ? lo : hi)(27), k15], [45, 'Delay mode', (s) => bits(32, 2 + s, 1, 1), 'delay'],
  ]],
  ['LFO to pitch', [
    [51, 'Frequency', (s) => (s ? hi : lo)(4), k15], [53, 'Initial level', (s) => (s ? lo : hi)(22), k15], [52, 'Final level', (s) => (s ? lo : hi)(23), k15],
    [54, 'Delay time', (s) => (s ? lo : hi)(26), k15], [55, 'Delay mode', (s) => bits(34, s, 1, 1), 'delay'],
  ]],
  ['Output', [
    [81, 'Chorus', (s) => not(bits(32, s)), sw], [82, 'Volume', (s) => (s ? lo : hi)(20), k15],
  ]],
];
const DELAY = { ...pick([1, 'Manual'], [2, 'Auto']), help: 'Auto: the level moves from the initial to the final level in the delay time. Manual: it moves when Depth is on.' };
const SPLIT = [
  { format: (v) => (v === 0 ? 'Silent' : v === 61 ? 'All keys' : `Below ${keyName(36 + v)}`), help: 'Voice A plays the keys below this one. 61: all keys.' },
  { format: (v) => (v === 0 ? 'All keys' : v === 61 ? 'Silent' : `From ${keyName(36 + v)}`), help: 'Voice B plays this key and the keys above it. 0: all keys.' },
];
const CC = { 1: 10, 2: 8, 3: 1, 4: -2, 5: -6, 6: -11, 7: -14, 8: -19 }; // controller = number on the panel + this
/** Controller of a setting, by its number on the panel. */
export const ccOf = (num) => num + CC[Math.floor(num / 10)];
const make = (s) => VOICE.flatMap(([group, list]) => list.map(([num, label, at, look, more]) => {
  const { only, ...look2 } = look === 'delay' ? DELAY : look, [get, set] = at(s);
  return { key: `${'ab'[s]}${num}`, label, num, voice: s, group: G(s, group), offset: 0, get, set, ...look2, ...(num === 61 ? SPLIT[s] : {}), ...more, ...(only ? { visible: (d) => waveOf(s)[0](d) === only, dynamic: (d) => ({ hidden: waveOf(s)[0](d) !== only }) } : {}) };
}));
const both = (num, label, [get, set], look) => ({ key: `p${num}`, label, num, voice: null, group: 'Both voices', offset: 0, get, set, ...look });
export const PARAMS = [
  ...make(0), ...make(1),
  both(21, 'Interval', lo(19), { min: 0, max: 11, unit: ' semitones', help: 'How far voice B is above voice A.' }), both(22, 'Fine tune', hi(32), { ...k15, help: 'Voice B goes down, about 3 cents a step: a quarter tone at 15.' }), both(23, 'Noise', hi(19), k15),
];
export const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));
export const GROUPS = [0, 1].map((s) => VOICE.map(([g]) => G(s, g)));

export const channel = (ctx) => (ctx?.channel ?? 0) & 15;
const cc = (ctx, n, v) => Uint8Array.from([0xb0 | channel(ctx), n, v & 127]);
export const selectVoice = (ctx, s) => cc(ctx, 68, s ? 127 : 0);
/** Break points and sustains: while the unit has a 0 there (many of its factory programs do) each value lands one too high, until a 15
 *  went through; then all is as it should be. From a controller it makes 1 of a 0: only a program that is stored keeps the 0. */
const say = (ctx, p, d, careful) => { const v = p.get(d); return (!p.twice || !careful ? [v] : v === 15 ? [15, 14, 15] : [15, v]).map((x) => cc(ctx, ccOf(p.num), x)); };
/** Settings of a program that hold such a 0. */
export const zeros = (d) => PARAMS.filter((p) => p.twice && !p.get(d)).map((p) => p.key);
/** One setting: the voice first (the unit changes the voice that its VOICE button shows). careful: the unit has a 0 there. */
export const valueMessages = (ctx, p, d, careful = false) => [selectVoice(ctx, p.voice ?? 0), ...say(ctx, p, d, careful)];
/** The whole program as controllers. The unit takes the settings of a voice only while its wave is not off: that comes last. */
export function editMessages(ctx, d) {
  const shared = PARAMS.filter((p) => p.voice === null).flatMap((p) => say(ctx, p, d, true));
  return [0, 1].flatMap((s) => {
    const w = BY_KEY.get(`${'ab'[s]}62`), now = w.get(d), rest = PARAMS.filter((p) => p.voice === s && p !== w && (!p.visible || p.visible(d)));
    return [selectVoice(ctx, s), cc(ctx, ccOf(62), now || 1), ...rest.flatMap((p) => say(ctx, p, d, true)), ...(now ? [] : [cc(ctx, ccOf(62), 0)]), ...(s ? shared : [])];
  });
}
/** The same sound with only the values that the unit's own settings can make. */
export function tidy(d) { const e = Uint8Array.from(d.subarray(0, SIZE)); for (const p of PARAMS) if (!['62', '63'].includes(String(p.num)) && (!p.visible || p.visible(e))) p.set(e, Math.min(p.options ? p.options.at(-1)[0] : p.max, p.get(e))); return e; }
/** Every setting of both the same? (a cutoff between two steps counts as the nearest one, hidden settings do not count) */
export const sameSound = (a, b) => PARAMS.every((p) => (p.visible && !p.visible(a) && !p.visible(b)) || heard(p, a) === heard(p, b));
const heard = (p, d) => (p.twice ? Math.max(1, p.get(d)) : p.get(d));

/** A plain saw on both voices, over the whole keyboard. */
export function initProgram() {
  const d = new Uint8Array(SIZE), put = (o) => { for (const [k, v] of Object.entries(o)) for (const s of 'ab') { const p = BY_KEY.get(s + k); p.set(d, v); } };
  put({ 63: 2, 62: 2, 11: 0, 12: 8, 13: 12, 14: 8, 15: 12, 16: 4, 17: 1, 18: 1, 71: 80, 72: 0, 75: 4, 73: 1, 74: 2, 31: 0, 32: 8, 33: 8, 34: 8, 35: 6, 36: 4, 37: 0, 46: 1, 41: 8, 43: 0, 42: 0, 44: 0, 45: 2, 51: 8, 53: 0, 52: 0, 54: 0, 55: 2, 81: 0, 82: 12 });
  BY_KEY.get('a61').set(d, 61); BY_KEY.get('b61').set(d, 0); BY_KEY.get('p21').set(d, 0); BY_KEY.get('p22').set(d, 3); BY_KEY.get('p23').set(d, 0);
  return d;
}

// ------------------------------------------------------------------ the sequencer
export { PPQ, LOW, HIGH, HEAD, keyName } from './siel-sequencer.js';
export const { readSequence, writeSequence, emptySequence } = sequencer(NAME, SEQ_AT, SEQ_SIZE);
