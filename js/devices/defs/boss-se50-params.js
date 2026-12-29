// Boss SE-50: its 28 algorithms and their settings, from the MIDI implementation in its owner's manual (docs/devices/boss-se-50.md).
//
// Patch data here = the 118 bytes of the unit's messages: 0 algorithm, 1 effect on / off (only in the patch that plays), then the parameters
// 1 to 51, two bytes each (one bit, seven bits) from byte 2, the name of 12 characters from byte 104, and two bytes that are always 0.
// A delay time and the pitch limits of MIDI control are 16-bit numbers in two parameters, the high one first.

import { programList } from '../generic/program-list.js';

export const SIZE = 118, USERS = 100, NAME = 0x68, CHARS = 12, SYSTEM_SIZE = 130, REFRESH = 0x75;
const upTo = (n) => Array.from({ length: n }, (_, i) => i), list = (a) => ({ options: a.map((t, i) => [i, t]) }), knob = (max, f) => ({ min: 0, max, format: f });
const signed = (v) => (v > 0 ? `+${v}` : String(v)), ms = (by, from = 0) => (v) => `${from + v * by} ms`, dB = (v) => `${signed(v - 12)} dB`;
/** The manual names the ends of a filter's range and the number of its steps. */
const between = (n, first, last) => upTo(n).map((i) => (i === 0 ? first : i === n - 1 ? last : `Step ${i + 1}`));
const FREQS = [250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000];
export const KINDS = {
  p: knob(100, String), t: knob(199, (v) => `${((v + 1) / 10).toFixed(1)} s`), d1: knob(200, ms(1)), d2: knob(200, ms(2)), d6: knob(60, ms(1)), d7: knob(100, ms(1)), e: list(['1: upper range', '2: middle to high', '3: flat', '4: middle to low']),
  h: knob(9, (v) => ((v + 1) / 10).toFixed(1)), g: knob(24, dB), l: list([...between(10, '500 Hz', '12 kHz'), 'Thru']), L: list([...between(11, '500 Hz', '16 kHz'), 'Thru']), H: list(['Thru', ...between(11, '30 Hz', '1 kHz')]),
  f: list(FREQS.map((n) => (n < 1000 ? `${n} Hz` : `${n / 1000} kHz`))), pan: knob(100, (v) => (v === 50 ? 'Center' : `L ${100 - v} R ${v}`)), gt: knob(79, ms(5, 5)), g2: knob(39, ms(5, 5)), deg: knob(180, (v) => `${v} deg`),
  c: knob(48, (v) => signed(v - 24)), c2: knob(24, (v) => signed(v - 12)), fine: knob(50, (v) => signed(2 * v - 50)), s1: knob(152, ms(5)), s2: knob(114, ms(5)), s3: knob(76, ms(5)), s4: knob(38, ms(5)), s5: knob(120, ms(5)),
  am: list(['1', '2', '3', '4']), m2: list(['1', '2']), m3: list(['1', '2', '3']), on: list(['Off', 'On']), gm: list(['Normal', 'Reverse', 'Left to right', 'Right to left']), w: list(['Triangle', 'Sine']), q: list(['Triangle', 'Square']), sp: list(['Slow', 'Fast']),
  od: list(['OD, turbo off', 'OD, turbo on', 'DS, turbo off', 'DS, turbo on']), cm: list(['Mono', 'Stereo 1', 'Stereo 2']), ld: list(['1: large tube amplifier', '2: small built-in amplifier']), r: list(['2:1', '5:1', '10:1', '20:1']), out: list(['Mono + mono', 'Stereo mix']),
};
export const MS = (max) => ({ min: 0, max, format: (v) => `${v} ms` });

// "head: parameter label kind, ..." for each effect. A kind with a number after T is a delay time: two parameters, up to so many ms.
const LEVEL = 'Level p', REV = '2 Time t, 3 Pre-delay d2, 4 Early reflections e, 5 Early delay d2, 6 Early level p, 7 HF damp h, 9 Low EQ g, 10 High EQ g, 11 Low-pass l, 12 High-pass H, 13 Level p';
const EQ = (a) => `${a} Low EQ g, ${a + 1} Mid frequency f, ${a + 2} Mid EQ g, ${a + 3} High EQ g`, SMALL = (a) => `${a} Time t, ${a + 1} Pre-delay d1, ${a + 2} Low-pass l, ${a + 3} Level p`, CHO = (a) => `${a} Pre-delay d6, ${a + 1} Rate p, ${a + 2} Depth p`;
const TAPS = (max) => [0, 1, 2, 3, 4].map((i) => { const a = [2, 9, 15, 21, 27][i]; return `Delay ${i + 1}: ${a} Time T${max(i)}, ${a + 2} Feedback p, ${a + 3} Pan pan, ${a + 4} Level p`; }).concat('Filter: 32 Low-pass l, 33 High-pass H', 'Direct: 36 Left p, 37 Right p', `Master: 40 ${LEVEL}`);
const SIDE = (a, first) => `${first}, ${a + 7} Low-pass L, ${a + 8} High-pass H, ${a + 9} Input level p, ${a + 10} Effect level p, ${a + 11} Direct level p`;
const OUT = (o, d, m) => [`Output: ${o} Mode out`, `Direct: ${d} Left p, ${d + 1} Right p`, `Master: ${m} Left p, ${m + 1} Right p`];
const REV2 = (a, b) => `${a} Time t, ${a + 1} Pre-delay d1, ${a + 2} HF damp h, ${b} Low-pass l, ${b + 1} High-pass H, ${b + 2} Level p`;
const PS = [['s1', 2, 7], ['s2', 9], ['s3', 15], ['s4', 21]].map(([k, a, fb], i) => `Pitch ${i + 1}: ${a} Mode m3, ${a + 1} Pitch c, ${a + 2} Fine fine, ${a + 3} Pre-delay ${k}, ${a + 4} Pan pan, ${fb ? `${fb} Feedback p, ` : ''}${a + (fb ? 6 : 5)} Level p`);
const LIM = 'Limiter: 2 Threshold p, 3 Ratio r, 4 Release p, 5 Level p', ENH = 'Enhancer: 9 Sensitivity p, 10 Low mix p, 11 High mix p', NS = (a) => `Noise suppressor: ${a} Threshold p, ${a + 1} Release p`;
const PHASER = '2 Mode am, 3 Rate p, 4 Depth p, 5 Manual p, 6 Resonance p', CH = (a, b) => `${EQ(a)}, ${a + 4} Suppressor threshold p, ${a + 5} Suppressor release p, ${b} Reverb send p, ${b + 1} Delay send p, ${b + 2} Chorus send p, ${b + 3} Pan pan, ${b + 4} Level p`;
const TAPS3 = (l, r, c, max) => [`Delay left: ${l} Time T${max}, ${l + 2} Level p`, `Delay right: ${r} Time T${max}, ${r + 2} Level p`, `Delay center: ${c} Time T${max}, ${c + 2} Feedback p, ${c + 3} Level p`];
// [name, effects in the order of the signal, on / off bits of parameter 1 (from bit 7 down), MIDI control: its parameters [source, target, min, max] and targets]
const ALL = [
  ['Hall 1', [`Reverb: ${REV}`, `Direct: 15 ${LEVEL}`, `Master: 21 ${LEVEL}`]],
  ['Hall 2', ['Reverb: 2 Time t, 3 Pre-delay d2, 4 HF damp h, 9 Low EQ g, 10 High EQ g, 11 Low-pass l, 12 High-pass H, 13 Level p', `Direct: 15 ${LEVEL}`, `Master: 21 ${LEVEL}`]],
  ['Room', [`Reverb: ${REV}`, `Direct: 15 ${LEVEL}`, `Master: 21 ${LEVEL}`]],
  ['Plate', ['Reverb: 2 Time t, 3 Pre-delay d2, 4 HF damp h, 9 Low EQ g, 10 High EQ g, 11 Low-pass l, 12 High-pass H, 13 Level p', `Direct: 15 ${LEVEL}`, `Master: 21 ${LEVEL}`]],
  ['Ambience', ['Ambience: 2 Mode am, 3 Pre-delay d2, 4 Early reflections e, 5 Early delay d2, 6 Early level p, 9 Low EQ g, 10 High EQ g, 11 Low-pass l, 12 High-pass H, 13 Level p', `Direct: 15 ${LEVEL}`, `Master: 21 ${LEVEL}`]],
  ['Gate Reverb', ['Gate reverb: 2 Mode gm, 3 Gate time gt, 4 Pre-delay d1, 5 Low EQ g, 6 High EQ g, 9 Low-pass l, 10 High-pass H, 11 Level p', `Direct: 15 ${LEVEL}`, `Master: 21 ${LEVEL}`]],
  ['Stereo Reverb', [`Reverb: ${REV.replaceAll('d2', 'd1')}`, `Direct: 15 ${LEVEL}`, `Master: 21 ${LEVEL}`]],
  ['Multi Delay', TAPS((i) => 600 - 100 * i)], ['Tap Delay', TAPS(() => 2000)],
  ['Stereo Delay', [`Delay left: ${SIDE(2, '2 Time T680, 4 Feedback p, 5 Cross feedback p')}`, `Delay right: ${SIDE(14, '15 Time T680, 17 Feedback p, 18 Cross feedback p')}`, `Master: 27 ${LEVEL}`]],
  ['Space Chorus', ['Chorus: 2 Mode m3, 3 Wave w, 4 Pre-delay d1, 5 Rate p, 6 Depth p, 7 Diffusion p, 8 Level p', `Direct: 9 ${LEVEL}`, `Master: 15 ${LEVEL}`], null, [21, 27, 32, 36], ['Chorus rate', 'Chorus level', 'Master level']],
  ['Pitch Shifter', [...PS, 'Filter: 27 Low-pass l, 28 High-pass H', 'Direct: 32 Left p, 33 Right p', `Master: 36 ${LEVEL}`], null, [40, 42, 44, 46], ['Pitch 1 fine/1225', 'Master level']],
  ['Stereo Pitch Shifter', [`Pitch left: ${SIDE(2, '2 Pitch c2, 3 Fine fine, 4 Pre-delay s5, 5 Feedback p, 6 Cross feedback p')}`, `Pitch right: ${SIDE(14, '15 Stereo link on, 16 Pitch c2, 17 Fine fine, 18 Pre-delay s5, 19 Feedback p, 20 Cross feedback p')}`, `Master: 27 ${LEVEL}`], null, [32, 36, 40, 42], ['Pitch left fine/625', 'Master level']],
  ['Stereo Flanger', ['Flanger: 2 Mode m2, 3 Rate p, 4 Depth p, 5 Manual p, 6 Resonance p, 7 Phase deg', 'Gate: 9 Gate on, 10 Rate p', `Master: 15 ${LEVEL}`], null, [21, 27, 32, 36], ['Flanger rate', 'Gate on / off/1', 'Gate on / off, trigger/1', 'Gate rate', 'Master level']],
  ['Stereo Phaser', [`Phaser: ${PHASER}, 7 Phase deg`, `Master: 9 ${LEVEL}`], null, [15, 21, 27, 32], ['Phaser rate', 'Phaser depth', 'Master level']],
  ['Vocoder', ['Vocoder: 2 Character 1 p, 3 Character 2 p, 4 Character 3 p, 5 Character 4 p, 9 Character 5 p, 10 Character 6 p, 11 Character 7 p, 12 High frequency mix p', `Chorus: ${CHO(15)}`, 'Noise suppressor: 21 Threshold p', `Master: 27 ${LEVEL}`]],
  ['Rotary', ['Rotary: 2 Drive p, 3 Speed sp, 4 Low rate slow p, 5 Low rate fast p, 6 High rate slow p, 7 High rate fast p, 9 Low rise time p, 10 High rise time p, 11 Low level p, 12 High level p, 13 Separation p', 'Noise suppressor: 15 Threshold p', `Master: 21 ${LEVEL}`], null, [27, 32, 36, 40], ['Rotary drive', 'Rotary speed/1', 'Rotary speed, trigger/1', 'Master level']],
  ['Keyboard Multi 1', [`Equalizer: ${EQ(2)}, 6 Low-pass L, 7 Level g`, 'Delay: 9 Time T800, 11 Feedback p, 12 Level p', `Chorus: ${CHO(15)}`, 'Reverb: 21 Time t, 22 Pre-delay d7, 23 Low-pass L, 24 Level p', `Master: 27 ${LEVEL}`], ['Equalizer', 'Delay', 'Chorus', 'Reverb'], [32, 36, 40, 42], ['Delay level', 'Chorus rate', 'Reverb level', 'Master level']],
  ['Keyboard Multi 2', [`Phaser: ${PHASER}, 7 Step p`, `Equalizer: ${EQ(9)}, 13 Level g`, `Chorus: ${CHO(15)}`, `Reverb: ${SMALL(21)}`, `Master: 27 ${LEVEL}`], ['Phaser', 'Equalizer', 'Chorus', 'Reverb'], [32, 36, 40, 42], ['Phaser rate', 'Phaser depth', 'Phaser step', 'Chorus rate', 'Reverb level', 'Master level']],
  ['Rhodes', [`Equalizer: ${EQ(2)}, 6 Low-pass l, 7 Level g`, 'Phaser: 9 Rate p, 10 Depth p, 11 Manual p, 12 Resonance p', `${NS(15)}, 17 Level p`, `Chorus: ${CHO(21)}`, 'Panning: 27 Rate p, 28 Depth p, 29 Wave q', `Reverb: ${SMALL(32)}`, `Master: 36 ${LEVEL}`], ['Equalizer', 'Phaser', 'Chorus', 'Panning', 'Reverb'], [40, 42, 44, 46], ['Phaser rate', 'Phaser depth', 'Suppressor level', 'Chorus rate', 'Panning rate', 'Panning depth', 'Reverb level', 'Master level']],
  ['Guitar Multi', ['Compressor: 2 Sustain p, 3 Attack p, 4 Level p', 'Overdrive: 9 Mode od, 10 Drive p, 11 Level p', `Equalizer: ${EQ(15)}, 19 Level g`, `${NS(21)}, 23 Level p`, 'Delay: 27 Time T1200, 29 Feedback p, 30 Level p', 'Chorus: 32 Mode cm, 33 Rate p, 34 Depth p, 35 Feedback p', `Reverb: ${SMALL(36)}`, 'Line driver: 40 Mode ld', `Master: 42 ${LEVEL}`], ['Compressor', 'Overdrive', 'Equalizer', 'Delay', 'Chorus', 'Reverb', 'Line driver'], [44, 46, 48, 50], ['Overdrive drive', 'Suppressor level', 'Delay level', 'Chorus rate', 'Reverb level', 'Master level']],
  ['Vocal Multi', [LIM, ENH, NS(15), 'Delay: 21 Time T1200, 23 Feedback p, 24 Level p', `Chorus: ${CHO(27)}`, `Reverb: ${SMALL(32)}`, `Master: 36 ${LEVEL}`], ['Limiter', 'Enhancer', 'Delay', 'Chorus', 'Reverb'], [40, 42, 44, 46], ['Delay level', 'Chorus rate', 'Reverb level', 'Master level']],
  ['Stereo Enhancer', [LIM, ENH, NS(15), `Master: 21 ${LEVEL}`], ['Limiter', 'Enhancer', 'Noise suppressor']],
  ['2ch Mixer', [`Channel 1: ${CH(2, 9)}`, `Channel 2: ${CH(15, 21)}`, `Reverb: ${SMALL(27)}`, ...TAPS3(32, 36, 40, 1200), 'Delay filter: 44 Low-pass l', 'Chorus: 46 Pre-delay d6, 48 Rate p, 49 Depth p', `Master: 50 ${LEVEL}`]],
  ['Reverb 1 + Reverb 2', [`Reverb 1: ${REV2(2, 9)}`, `Reverb 2: ${REV2(15, 21)}`, ...OUT(27, 32, 36)]],
  ['Gate Reverb + Reverb', ['Gate reverb: 2 Gate time g2, 3 Pre-delay d1, 4 Low-pass l, 5 High-pass H, 6 Level p', `Reverb: ${REV2(9, 15)}`, ...OUT(21, 27, 32)]],
  ['Chorus + Reverb', [`Chorus: ${CHO(2)}, 5 Level p`, 'Reverb: 9 Time t, 10 Pre-delay d1, 11 HF damp h, 12 Low EQ g, 13 High EQ g, 15 Low-pass l, 16 High-pass H, 17 Level p', ...OUT(21, 27, 32)]],
  ['Delay + Reverb', [...TAPS3(2, 9, 15, 800), 'Delay filter: 21 Low-pass l', 'Reverb: 27 Time t, 28 Pre-delay d1, 29 HF damp h, 30 Low EQ g, 31 High EQ g, 32 Low-pass l, 33 High-pass H, 34 Level p', ...OUT(36, 40, 42)]],
];
/** settings: {head, label, par, kind, max (delay times)}; switches: [head, bit]; control: {at: [source, target, min, max], targets: [[name, top, wide]]}. */
export const ALGOS = ALL.map(([name, effects, switches, at, targets], n) => ({
  n, name, heads: effects.map((e) => e.split(': ')[0]), switches: (switches ?? []).map((h, i) => [h, 7 - i]),
  settings: effects.flatMap((e) => { const cut = e.indexOf(': '), head = e.slice(0, cut); return e.slice(cut + 2).split(', ').map((x) => { const [, par, label, kind] = /^(\d+) (.+) (\S+)$/.exec(x), t = /^T(\d+)$/.exec(kind); return { head, label, par: Number(par), kind: t ? 'T' : kind, max: t ? Number(t[1]) : 0 }; }); }),
  control: at ? { at, targets: targets.map((t) => { const [label, top] = t.split(/\/(?=\d)/); return { label, top: Number(top ?? 100), wide: Number(top) > 255 }; }) } : null,
}));
export const PRESETS = ['Hall 1', 'Hall 2', 'Room', 'Plate', 'Ambience', 'Gate Reverb', 'St. Reverb', 'Multi Delay', 'Tap Delay', 'Stereo Delay', 'Space Chorus', 'Pitch Shifter', 'St. P. Shifter', 'St. Flanger', 'St. Phaser', 'Vocoder', 'Rotary', 'Keyboard 1', 'Keyboard 2', 'Rhodes', 'Guitar Multi', 'Vocal Multi', 'St. Enhancer', '2ch Mixer', 'Rev1 + Rev2', 'Gate Rev + Rev', 'Chorus + Rev', 'Delay + Reverb'];

// ------------------------------------------------------------------ bytes
export const algorithm = (d) => ALGOS[d[0]] ?? ALGOS[0];
export const par = (d, k) => ((d[2 * k] & 1) << 7) | d[2 * k + 1], setPar = (d, k, v) => { d[2 * k] = (v >> 7) & 1; d[2 * k + 1] = v & 127; };
const word = (d, k) => (par(d, k) << 8) | par(d, k + 1), setWord = (d, k, v) => { setPar(d, k, v >> 8); setPar(d, k + 1, v & 255); };
export const viewOf = (s) => (s.kind === 'T' ? MS(s.max) : KINDS[s.kind]), topOf = (s) => { const v = viewOf(s); return v.options ? v.options.length - 1 : v.max; };
export const valueOf = (s, d) => (s.kind === 'T' ? word(d, s.par) : par(d, s.par)), putValue = (s, d, v) => (s.kind === 'T' ? setWord : setPar)(d, s.par, v);
export const isOn = (d, head) => { const x = algorithm(d).switches.find(([h]) => h === head); return !x || !!(par(d, 1) & (1 << x[1])); };
export const setOn = (d, head, on) => { const x = algorithm(d).switches.find(([h]) => h === head); if (x) setPar(d, 1, (par(d, 1) & ~(1 << x[1])) | (on ? 1 << x[1] : 0)); };
const code = (c) => (c >= 32 && c <= 127 ? c : 32);
export const nameOf = (d) => String.fromCharCode(...Array.from(d.slice(NAME, NAME + CHARS), (c) => (c === 127 ? 32 : code(c)))).trimEnd();
export const setName = (d, t) => { const s = String(t ?? ''); for (let i = 0; i < CHARS; i++) d[NAME + i] = i < s.length ? code(s.charCodeAt(i)) : 32; return d; };

// ------------------------------------------------------------------ MIDI control
export const SOURCES = ['Off', 'Aftertouch', 'Pitch bend', ...upTo(32).map((i) => `CC ${i}`), ...upTo(32).map((i) => `CC ${64 + i}`)];
export const targetOf = (d) => { const c = algorithm(d).control; return c ? c.targets[Math.min(par(d, c.at[1]), c.targets.length - 1)] : null; };
const pitch = (t) => t.top > 255, limit = (d, k) => { const c = algorithm(d).control, t = targetOf(d); return !c ? 0 : pitch(t) ? word(d, c.at[k]) : par(d, c.at[k]); };
const setLimit = (d, k, v) => { const c = algorithm(d).control, t = targetOf(d); if (pitch(t)) setWord(d, c.at[k], v); else setPar(d, c.at[k], v); };
/** The highest number of a limit: 2450 and 1250 for a pitch (0 is the lowest pitch), else 100 or 1. */
const highest = (t) => (pitch(t) ? 2 * t.top : t.top);
const limitView = (t) => (pitch(t) ? { min: 0, max: highest(t), format: (v) => `${signed(2 * v - highest(t))} cents` } : t.top === 1 ? { min: 0, max: 1, format: (v) => (/speed/.test(t.label) ? ['Slow', 'Fast'] : ['Off', 'On'])[v] } : { min: 0, max: 100, format: String });

// ------------------------------------------------------------------ whole patches (start values: our own)
const START = { t: 19, d1: 20, d2: 10, d6: 10, d7: 20, h: 6, g: 12, l: 10, L: 11, f: 4, pan: 50, gt: 39, g2: 39, c: 24, c2: 12, fine: 25, out: 1, r: 1, deg: 90 };
function begin(a, s) {
  if (s.kind === 'T') return Math.min(s.max, /left/.test(s.head) ? 300 : /right/.test(s.head) ? 450 : /^Delay (\d)$/.test(s.head) ? 100 * Number(s.head.at(-1)) : 400);
  if (s.kind !== 'p') return START[s.kind] ?? 0; const l = s.label;
  if (s.head === 'Noise suppressor' || /^Suppressor/.test(l)) return l === 'Level' ? 100 : /[tT]hreshold/.test(l) ? 0 : 20;
  if (/Feedback/.test(l)) return /Cross/.test(l) ? 0 : 25; if (/Master|Direct/.test(s.head) || /Input|Direct/.test(l)) return 100; if (/^Delay [2-5]$/.test(s.head) && l === 'Level') return 0; if (/^Pitch [2-4]$/.test(s.head)) return 0;
  return /Rate|rate|Mix|mix|send|Attack|Step/.test(l) ? 30 : 50;
}
/** The effects of the multi algorithms that start switched on. */
const FIRST = /^(Equalizer|Chorus|Reverb|Delay|Limiter|Enhancer|Noise suppressor)$/;
export function start(d, n) {
  const a = ALGOS[n]; d[0] = n; d.fill(0, 2, NAME); d.fill(0, NAME + CHARS); for (const s of a.settings) putValue(s, d, begin(a, s));
  for (const [h] of a.switches) setOn(d, h, FIRST.test(h)); aim(d, 0); return d;
}
export function blank(n = 0) { const d = new Uint8Array(SIZE); d[1] = 1; setName(d, 'Init'); return start(d, n); }
function aim(d, t) { const c = algorithm(d).control; if (!c) return; for (const k of [2, 3]) { setPar(d, c.at[k], 0); if (c.targets.some(pitch)) setPar(d, c.at[k] + 1, 0); } setPar(d, c.at[1], t); setLimit(d, 3, highest(targetOf(d))); }
/** Each value in its range. A parameter that the manual does not name keeps what the unit sent. */
export function fit(src) {
  const d = Uint8Array.from({ length: SIZE }, (_, i) => (src[i] ?? 0) & 127); if (d[0] >= ALGOS.length) d[0] = 0; d[1] = 1; for (let k = 1; k < 52; k++) d[2 * k] &= 1; d.fill(0, NAME + CHARS);
  for (let i = NAME; i < NAME + CHARS; i++) d[i] = code(d[i]);
  const a = algorithm(d), c = a.control; for (const s of a.settings) if (valueOf(s, d) > topOf(s)) putValue(s, d, topOf(s));
  if (c) { if (par(d, c.at[0]) >= SOURCES.length) setPar(d, c.at[0], 0); if (par(d, c.at[1]) >= c.targets.length) setPar(d, c.at[1], 0); for (const k of [2, 3]) { const top = highest(targetOf(d)); if (limit(d, k) > top) setLimit(d, k, top); } }
  return d;
}

// ------------------------------------------------------------------ parameters of the page. pars: the unit's parameters that a change sends
const params = [], all = [];
for (const a of ALGOS) {
  const own = (d) => (d[0] === a.n ? {} : { hidden: true }), key = (k) => `a${a.n}_${k}`;
  for (const [h, bit] of a.switches) params.push({ key: key(`on${bit}`), label: 'Effect', section: 'fx', group: h, offset: 2, ...KINDS.on, algo: a.n, pars: [1], relayout: true, dynamic: own, get: (d) => (par(d, 1) >> bit) & 1, set: (d, v) => setPar(d, 1, (par(d, 1) & ~(1 << bit)) | (v << bit)) });
  for (const s of a.settings) params.push({ key: key(s.par), label: s.label, section: 'fx', group: s.head, offset: 2 * s.par, ...viewOf(s), algo: a.n, setting: s, pars: s.kind === 'T' ? [s.par, s.par + 1] : [s.par], dynamic: own, get: (d) => valueOf(s, d), set: (d, v) => putValue(s, d, v) });
}
const ctl = (d) => algorithm(d).control, onCtl = (view) => (d) => (ctl(d) ? view(d) : { hidden: true });
const CTL = { section: 'ctl', group: 'MIDI control', generator: false, whole: true };
all.push(
  { key: 'algorithm', label: 'Algorithm', section: 'fx', group: 'Algorithm', offset: 0, options: ALGOS.map((a) => [a.n, a.name]), control: 'list', relayout: true, generator: false, whole: true, set: (d, v) => { if (d[0] !== v) start(d, v); }, help: 'Another algorithm starts with its own settings' },
  ...params,
  { ...CTL, key: 'ctlSource', label: 'Controller', offset: 4, options: SOURCES.map((t, i) => [i, t]), control: 'list', get: (d) => (ctl(d) ? par(d, ctl(d).at[0]) : 0), set: (d, v) => { if (ctl(d)) setPar(d, ctl(d).at[0], v); }, dynamic: onCtl(() => ({})) },
  { ...CTL, key: 'ctlTarget', label: 'Moves', offset: 4, options: upTo(8).map((i) => [i, String(i)]), control: 'list', relayout: true, get: (d) => (ctl(d) ? par(d, ctl(d).at[1]) : 0), set: (d, v) => { if (ctl(d) && v < ctl(d).targets.length) aim(d, v); }, dynamic: onCtl((d) => ({ options: ctl(d).targets.map((t, i) => [i, t.label]) })) },
  ...[[2, 'ctlMin', 'Minimum', 'The value at the lowest position'], [3, 'ctlMax', 'Maximum', 'The value at the highest position. Below Minimum it works the other way round']].map(([k, key, label, help]) => ({ ...CTL, key, label, help, offset: 4, min: 0, max: 2450, get: (d) => limit(d, k), set: (d, v) => { if (ctl(d)) setLimit(d, k, v); }, dynamic: onCtl((d) => limitView(targetOf(d))) })),
);
export const PARAMS = all, SECTIONS = [{ key: 'fx', label: 'Effects' }, { key: 'ctl', label: 'MIDI control' }];

// ------------------------------------------------------------------ system: the program map and the range of the SHIFT jack
export const patchLabel = (v) => String(v + 1);
const PROGRAMS = { ...programList({ object: 'patch', count: USERS + PRESETS.length, label: (v) => (v < USERS ? patchLabel(v) : `${patchLabel(v)} ${PRESETS[v - USERS]}`), slot: (v) => (v < USERS ? [0, v] : null) }), control: 'list' };
export const SYSTEM_PARAMS = [
  { key: 'first', label: 'First patch', group: 'Foot switch', section: 'set', offset: 128, ...PROGRAMS, help: 'A switch at the SHIFT jack goes from here' },
  { key: 'last', label: 'Last patch', group: 'Foot switch', section: 'set', offset: 129, ...PROGRAMS, help: 'to here, then starts again' },
  ...upTo(128).map((i) => ({ key: `map_${i}`, label: `Program ${i + 1}`, group: `Program changes ${32 * (i >> 5) + 1}-${32 * (i >> 5) + 32}`, section: 'map', offset: i, ...PROGRAMS })),
];
export const SYSTEM_SECTIONS = [{ key: 'set', label: 'Settings' }, { key: 'map', label: 'Program map' }];
export const initSystem = () => Uint8Array.from({ length: SYSTEM_SIZE }, (_, i) => (i < 128 ? i : i === 128 ? 0 : 127));
export const fitSystem = (src) => Uint8Array.from({ length: SYSTEM_SIZE }, (_, i) => (src[i] ?? i) & 127);

// ------------------------------------------------------------------ messages
export const MODEL = 0x37;
const build = (ctx, cmd, body) => [0xf0, 0x41, (ctx?.deviceId ?? 0) & 15, MODEL, cmd, ...body, (128 - (body.reduce((s, x) => s + x, 0) & 127)) & 127, 0xf7];
export const dt1 = (ctx, at, data) => build(ctx, 0x12, [...at, ...data]), rq1 = (ctx, at, n) => build(ctx, 0x11, [...at, 0, n >> 7, n & 127]);
const PLAYS = [2, 0, 0], user = (n) => [3, n, 0], REDRAW = (ctx) => dt1(ctx, [2, 0, REFRESH], [0]);
export const askUser = (ctx, n) => rq1(ctx, user(n), SIZE), SYSTEM_ASKS = (ctx) => [rq1(ctx, [0, 0, 0], 128), rq1(ctx, [0, 1, 0], 2)];
/** The whole patch, to be heard: its last byte asks for the change of sound. */
export const playMessages = (d, ctx) => [dt1(ctx, PLAYS, fit(d))];
export const storeMessage = (d, ctx, n) => { const x = fit(d); x[1] = 0; return dt1(ctx, user(n), x); };
export const systemMessages = (d, ctx) => { const x = fitSystem(d); return [dt1(ctx, [0, 0, 0], x.slice(0, 128)), dt1(ctx, [0, 1, 0], x.slice(128))]; };
/** One changed setting, always with both bytes of its parameters, then the request to change the sound. */
export const changeMessages = (p, d, ctx) => (p.whole ? playMessages(d, ctx) : [dt1(ctx, [2, 0, 2 * p.pars[0]], fit(d).slice(2 * p.pars[0], 2 * p.pars.at(-1) + 2)), REDRAW(ctx)]);
export const nameMessages = (d, ctx) => [dt1(ctx, [2, 0, NAME], fit(d).slice(NAME, NAME + CHARS)), REDRAW(ctx)];
