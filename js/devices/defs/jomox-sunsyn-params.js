// The SunSyn's settings with its display's texts, from its OS 2.02; names as on its panel and in its menus. A single is 64
// words (jomox-sunsyn-memory.js): lo(w) and hi(w) are the bytes of word w. Settings with a controller are heard at once; the
// menus' settings have none (`QUIET`) and are heard after the memory went back.
import { programList } from '../generic/program-list.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { word, setWord, AREAS, VOICES } from './jomox-sunsyn-memory.js';

const lo = (w) => 2 * w, hi = (w) => 2 * w + 1;
export const list = (names) => names.map((n, i) => [i, n]);
const ON = list(['Off', 'On']), n3 = (v) => String(v).padStart(3, '0');
export const QUIET = 'No controller: heard after Send changes.';
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const cc = (ctx, n, v) => [0xb0 | chOf(ctx), n, v & 127];
/** A knob's byte as the unit shows it, 0-127; it keeps half steps. */
export const half = (v) => `${v >> 1}${v & 1 ? '.5' : ''}`;
const parseHalf = (t) => { const x = Number(String(t).trim().replace(',', '.')); return Number.isFinite(x) ? Math.round(x * 2) : null; };
const KNOB = { min: 0, max: 255, format: half, parse: parseHalf };

const knob = (group, key, label, w, n, help) => ({ group, key, label, offset: lo(w), ...KNOB, help: n ? help : [help, QUIET].filter(Boolean).join(' '), ...(n ? { cc: n, send: (v, ctx) => cc(ctx, n, v >> 1) } : {}) });
/** Some bits of a word. n: what the switch controller 88 says for value 0 (the others follow), or a function. */
const field = (group, key, label, w, shift, bits, options, { sw, send, help, ...more } = {}) => {
  const mask = (1 << bits) - 1, quiet = sw === undefined && !send;
  return { group, key, label, offset: lo(w), size: 2, options, ...(options === ON ? { control: 'switch' } : {}),
    get: (d) => word(d, w) >> shift & mask, set: (d, v) => setWord(d, w, word(d, w) & ~(mask << shift) & 0xffff | (v & mask) << shift),
    help: [help, quiet ? QUIET : ''].filter(Boolean).join(' '), ...(sw !== undefined ? { cc: 88, send: (v, ctx) => cc(ctx, 88, sw + v) } : send ? { send } : {}), ...more };
};
const number = (group, key, label, byte, min, max, format, help, more = {}) => ({ group, key, label, offset: byte, min, max, format, help: [help, more.send ? '' : QUIET].filter(Boolean).join(' '), ...more });
const signed = { min: -128, max: 127, signed: true, format: (v) => (v > 0 ? `+${v}` : String(v)) };

// ------------------------------------------------------------------ LFO speed: the word the unit makes of the knob, and of BPM
export const speedWord = (lfo, slow, v) => (slow ? v + 1 : lfo ? 2 * v * (v >> 2) : 2 * v * ((v >> 3) + 1));
export const speedOf = (lfo, slow, x) => { let best = 0; for (let v = 1; v < 128; v++) if (Math.abs(speedWord(lfo, slow, v) - x) < Math.abs(speedWord(lfo, slow, best) - x)) best = v; return best; };
/** From 234 on the unit's own sum runs over: 234 stops the LFO. */
export const BPM_MAX = 233;
export const bpmWord = (b) => (b ? b * 4474 + 4455 >> 12 : 0);
const LFO_AT = [{ byte: lo(0x29), word: 0x2b, delay: lo(0x2a), speed: 29, delayCc: 59, wave: 18, trig: 28 }, { byte: hi(0x29), word: 0x2c, delay: hi(0x2a), speed: 30, delayCc: 60, wave: 23, trig: 30 }];
const BPM_AT = lo(3);
const lfoMode = (d, l) => (d[l.byte] & 0x40 ? 2 : d[l.byte] & 0x20 ? 1 : 0);
const lfoSpeed = (d, n) => speedOf(n, d[LFO_AT[n].byte] >> 4 & 1, word(d, LFO_AT[n].word));

// ------------------------------------------------------------------ the names behind the numbers
export const RANGES = list(["32'", "16'", "8'", "4'", "2'"]), WAVES = list(['Saw', 'Pulse']);
export const LFO_WAVES = list(['Triangle', 'Saw down', 'Saw up', 'Square', 'S/H']);
export const KEY_MODES = list(['PoCyc', 'PoFix', 'MoRtr', 'MoLeg']);
export const CURVES = list(['lin', 'log', 'exp1', 'exp2']);
export const TARGETS = list(['VC1PI', 'VC2PI', 'RC1PI', 'RC2PI', 'VC1PW', 'VC2PW', 'VC1LV', 'VC2LV', 'NOILV', 'RC1LV', 'RC2LV', 'E1ATT', 'E1DEC', 'E1SUS', 'E1REL', 'E2ATT', 'E2DEC', 'E2SUS', 'E2REL', 'CUTOF', 'POLE1', 'POLE2', 'POLE3', 'POLE4', 'FEAMT', 'RESON', 'VEAMT', 'R1AMT', 'R2AMT', 'R3AMT', 'KYTRC', 'R4AMT']);
export const SOURCES = [['VCO 1 saw', 'VCO 1 pulse', 'RCO 1', 'ENV 1', 'VCO 1 Key', 'VCO 1 PV', 'Noise', 'LFO 1'], ['VCO 2 saw', 'VCO 2 pulse', 'RCO 2', 'ENV 2', 'VCO 2 Key', 'VCO 2 PV', 'Ext In', 'LFO 2']];
export const MODIFIERS = ['Control Elem', 'VCO 1 saw', 'VCO 2 pulse', 'ENV 1', 'ENV 2', 'RCO 1', 'LFO 1', 'LFO 2'];
/** By their stored number; on the panel they stand the other way round. */
export const DESTINATIONS = ['VCA AM', 'VCF In', 'VCF Reso', 'VCF Cutoff', 'VCO 2 PWM', 'VCO 1 PWM', 'VCO 2 FM', 'VCO 1 FM'];
/** A controller source: a controller number or one of three others, as the unit writes them. */
const CTRL = Array.from({ length: 131 }, (_, i) => [i, i === 1 ? 'MODWH' : i < 128 ? `CTRL${i}` : ['AFTER', 'PITCH', 'PRESS'][i - 128]]);

// ------------------------------------------------------------------ a single
const V1 = 'VCO 1', V2 = 'VCO 2', R1 = 'RCO 1', R2 = 'RCO 2', NOISE = 'Noise and input', PLAY = 'Glide and voices', VCF = 'Filter', E1 = 'Envelope 1', E2 = 'Envelope 2', L1 = 'LFO 1', L2 = 'LFO 2', OUT = 'Output';
const rcoWave = (group, key, w, n) => ({ group, key: `${key}.wave`, label: 'Wave', offset: lo(w), control: 'list', options: Array.from({ length: 252 }, (_, i) => [i, n3(i + 1)]), send: (v, ctx) => (v < 128 ? cc(ctx, n, v) : null), cc: n, help: 'The wave of the bank the loop starts with. A controller reaches 001-128; the others are heard after Send changes.' });
const nibble = (group, key, label, byte, shift, help) => ({ group, key, label, offset: byte, min: 0, max: 15, get: (d) => d[byte] >> shift & 15, set: (d, v) => { d[byte] = d[byte] & ~(15 << shift) & 255 | (v & 15) << shift; }, format: (v) => n3(v + 1), parse: (t) => Number(t) - 1, help: `${help} ${QUIET}` });
const env = (group, key, at, n, hint) => [['a', 'Attack'], ['d', 'Decay'], ['s', 'Sustain'], ['r', 'Release']].map(([k, label], i) => knob(group, `${key}.${k}`, label, at + i, n + i, i ? '' : hint));
const lfo = (group, n) => {
  const l = LFO_AT[n], k = `lfo${n + 1}`, bit = (shift, bits) => ({ offset: l.byte, get: (d) => d[l.byte] >> shift & (1 << bits) - 1, set: (d, v) => { d[l.byte] = d[l.byte] & ~((1 << bits) - 1 << shift) & 255 | v << shift; } });
  return [
    { group, key: `${k}.wave`, label: 'Waveform', options: LFO_WAVES, ...bit(0, 3), cc: 88, send: (v, ctx) => cc(ctx, 88, l.wave + v) },
    { group, key: `${k}.speed`, label: 'Speed', offset: 2 * l.word, size: 2, min: 0, max: 127, cc: l.speed, get: (d) => lfoSpeed(d, n), set: (d, v) => setWord(d, l.word, speedWord(n, d[l.byte] >> 4 & 1, v)),
      send: (v, ctx) => cc(ctx, l.speed, v), dynamic: (d) => (lfoMode(d, l) ? { readOnly: true, help: 'The speed comes from Sync' } : {}) },
    { group, key: `${k}.delay`, label: 'Delay', offset: l.delay, ...KNOB, get: (d) => 255 - d[l.delay], set: (d, v) => { d[l.delay] = 255 - v; }, cc: l.delayCc, send: (v, ctx) => cc(ctx, l.delayCc, v >> 1), help: 'How long after the note it comes in' },
    { group, key: `${k}.trig`, label: 'Trigger', options: ON, control: 'switch', ...bit(3, 1), cc: 88, send: (v, ctx) => cc(ctx, 88, l.trig + v), help: 'Starts again with each note' },
    { group, key: `${k}.range`, label: 'Range', options: list(['fast', 'slow']), offset: l.byte, relayout: true, get: (d) => d[l.byte] >> 4 & 1, help: `slow: the knob goes up to 3.5 Hz only. ${QUIET}`,
      set: (d, v) => { const s = lfoSpeed(d, n); d[l.byte] = d[l.byte] & ~16 | v << 4; if (!lfoMode(d, l)) setWord(d, l.word, speedWord(n, v, s)); } },
    { group, key: `${k}.sync`, label: 'Sync', options: list(['Intrl', 'BPM', 'Miclk']), offset: l.byte, relayout: true, get: (d) => lfoMode(d, l), help: `Intrl: the Speed knob. BPM: Tempo. Miclk: MIDI clock through Clkdiv. ${QUIET}`,
      set: (d, v) => { const was = lfoMode(d, l); d[l.byte] = d[l.byte] & ~0x60 | [0, 0x20, 0x40][v]; if (v === 1) { if (!d[BPM_AT]) d[BPM_AT] = 120; setWord(d, l.word, bpmWord(d[BPM_AT])); } else if (was === 1) setWord(d, l.word, speedWord(n, d[l.byte] >> 4 & 1, 64)); } },
  ];
};
const ELEMENTS = [
  { s: [0x20, 0], m: [[0x22, 8, 3]], d: [0x22, 11], amt: 0x1b }, { s: [0x21, 0], m: [[0x22, 14, 2], [0x23, 0, 1]], d: [0x23, 1], amt: 0x1c },
  { s: [0x21, 8], m: [[0x23, 4, 3]], d: [0x23, 7], amt: 0x1d }, { s: [0x22, 0], m: [[0x23, 10, 3]], d: [0x23, 13], amt: 0x1f },
];
const bitsAt = (d, [w, s], n = 3) => word(d, w) >> s & (1 << n) - 1, putBits = (d, [w, s], n, v) => setWord(d, w, word(d, w) & ~((1 << n) - 1 << s) & 0xffff | v << s);
/** An element's modifier number. */
const modifierOf = (d, n) => { let v = 0, s = 0; for (const [w, at, b] of ELEMENTS[n].m) { v |= bitsAt(d, [w, at], b) << s; s += b; } return v; };
/** A choice that can be off: its number and, in word 24, the bit that switches it off. Choosing an element by controller 75
 *  makes the unit forget its modifier with the next change, so the modifier goes along. */
const plug = (n, key, label, at, off, names, send, help) => ({ group: `Routing ${n + 1}`, key: `r${n + 1}.${key}`, label, offset: lo(at[0]), size: 2, options: [[8, 'Off'], ...list(names)], help, get: (d) => (word(d, 0x24) >> off & 1 ? 8 : bitsAt(d, at)),
  set: (d, v) => { setWord(d, 0x24, word(d, 0x24) & ~(1 << off) & 0xffff | (v === 8 ? 1 << off : 0)); if (v < 8) putBits(d, at, 3, v); }, send: (v, ctx, d) => [cc(ctx, 75, n), send(v, ctx), ...(d ? [cc(ctx, 63, 8 - modifierOf(d, n))] : [])] });
const routing = ELEMENTS.flatMap((e, n) => [
  plug(n, 's1', 'Source 1', e.s, 8 + 2 * n, SOURCES[0], (v, ctx) => cc(ctx, 31, v === 8 ? 0 : 8 - v), 'PV: the VCO of the voice before'),
  plug(n, 's2', 'Source 2', [e.s[0], e.s[1] + 3], 9 + 2 * n, SOURCES[1], (v, ctx) => cc(ctx, 62, v === 8 ? 0 : 8 - v), 'Mixed with Source 1'),
  { group: `Routing ${n + 1}`, key: `r${n + 1}.mod`, label: 'Modifier', offset: lo(e.m[0][0]), size: 2, options: list(MODIFIERS), help: 'Moves the amount besides the knob', send: (v, ctx) => [cc(ctx, 75, n), cc(ctx, 63, 8 - v)],
    get: (d) => modifierOf(d, n), set: (d, v) => { let s = 0; for (const [w, at, b] of e.m) { putBits(d, [w, at], b, v >> s & (1 << b) - 1); s += b; } } },
  plug(n, 'dst', 'Destination', e.d, n, DESTINATIONS, (v, ctx) => cc(ctx, 68, v === 8 ? 0 : v + 1)),
  knob(`Routing ${n + 1}`, `r${n + 1}.amt`, 'Amount', e.amt, 40 + n),
]);
const assign = (group, key, w, first) => [
  ...(first ? [first] : []),
  { group, key: `${key}.dst`, label: 'Destination', offset: hi(first ? w[1] : w[0]), bits: 5, options: TARGETS, help: QUIET },
  { group, key: `${key}.amt`, label: 'Amount', offset: lo(w[0]), ...signed, help: QUIET },
  { group, key: `${key}.curve`, label: 'Curve', offset: hi(first ? w[1] : w[0]), shift: 6, bits: 2, options: CURVES, help: first ? `The unit's own menu shows a new curve and does not keep it. ${QUIET}` : QUIET },
];
export const PARAMS = [
  field(V1, 'vco1.range', 'Range', 0, 8, 3, RANGES, { sw: 34 }), field(V1, 'vco1.wave', 'Waveform', 0x20, 6, 1, WAVES, { sw: 4 }),
  knob(V1, 'vco1.pw', 'Pulsewidth', 5, 25), knob(V1, 'vco1.level', 'Level', 6, 21),
  field(V1, 'restart', 'Restart', 0x22, 7, 1, ON, { help: 'VCO 1 starts its wave again with each note.' }),
  field(V2, 'vco2.range', 'Range', 1, 8, 3, RANGES, { sw: 39 }), field(V2, 'vco2.wave', 'Waveform', 0x20, 7, 1, WAVES, { sw: 6 }),
  knob(V2, 'vco2.pw', 'Pulsewidth', 4, 26), knob(V2, 'vco2.level', 'Level', 7, 22),
  { group: V2, key: 'semi', label: 'Semitones', offset: hi(0x26), min: 0, max: 15, format: (v) => `+${v}`, cc: 27, send: (v, ctx) => cc(ctx, 27, v << 3), help: 'VCO 2 above VCO 1' },
  knob(V2, 'cents', 'Cents', 0x26, 28, 'VCO 2 above VCO 1; the whole way is a semitone'), field(V2, 'sync', 'Sync', 0x21, 14, 1, ON, { sw: 0, help: 'VCO 2 starts again with VCO 1' }),
  field(R1, 'bank', 'RCOBnk', 2, 8, 3, list(['001', '002', '003', '004', '005', '006', '007']), { help: 'The wave set of both RCOs.' }), rcoWave(R1, 'rco1', 0x27, 102), knob(R1, 'rco1.level', 'Level', 9, 23),
  field(R1, 'rco1.oct', 'R1Okt', 2, 4, 2, list(['-001', '000', '001'])), { group: R1, key: 'rco1.tune', label: 'R1Tun', offset: 0, ...signed, help: `In 1/16 of a semitone. ${QUIET}` },
  nibble(R1, 'rco1.coarse', 'CseLop', hi(0x27), 4, 'How many waves the loop plays.'), nibble(R1, 'rco1.fine', 'FnLop', hi(0x27), 0, 'Fine loop.'),
  number(R1, 'fm12', 'FM1>2', hi(0x0a), 0, 250, n3, 'RCO 1 moves the pitch of RCO 2.'),
  rcoWave(R2, 'rco2', 0x28, 103), knob(R2, 'rco2.level', 'Level', 0x0a, 24),
  field(R2, 'rco2.oct', 'R2Okt', 2, 6, 2, list(['-001', '000', '001'])), { group: R2, key: 'rco2.tune', label: 'R2Tun', offset: 2, ...signed, help: `In 1/16 of a semitone. ${QUIET}` },
  nibble(R2, 'rco2.coarse', 'CseLop', hi(0x28), 4, 'How many waves the loop plays.'), nibble(R2, 'rco2.fine', 'FnLop', hi(0x28), 0, 'Fine loop.'),
  number(R2, 'rco2.start', 'Start', hi(9), 0, 251, (v) => n3(v + 1), 'The first wave of its loop.', { parse: (t) => Number(t) - 1 }), number(R2, 'rco2.loop', 'Loop', hi(8), 0, 251, (v) => n3(v + 1), '', { parse: (t) => Number(t) - 1 }),
  knob(NOISE, 'noise', 'Noise Level', 8, 20), { ...field(NOISE, 'colour', 'Colour', 0x24, 7, 1, list(['White', 'Pink']), { sw: 32, help: 'Routing always takes the pink one.' }) },
  field(NOISE, 'tomix', 'Ext In ToMix', 0x22, 6, 1, ON, { help: 'The external input into the filter.' }),
  field(PLAY, 'porta', 'Glide', 0x25, 15, 1, ON, { send: (v, ctx) => cc(ctx, 65, v ? 127 : 0) }),
  { group: PLAY, key: 'glide', label: 'Intensity', offset: hi(0x25), bits: 7, min: 0, max: 127, cc: 5, send: (v, ctx) => cc(ctx, 5, v), help: 'How slowly it glides' },
  { group: PLAY, key: 'mode', label: 'KeyMode', offset: lo(2), options: KEY_MODES, get: (d) => d[4] >> 1 & 1 | d[4] >> 2 & 2, set: (d, v) => { d[4] = d[4] & ~0x0a | (v & 1) << 1 | (v & 2) << 2; }, help: `Poly cyclic, poly fixed, mono retrigger, mono legato. ${QUIET}` },
  field(PLAY, 'unison', 'Unison', 2, 2, 1, ON),
  knob(VCF, 'cutoff', 'Cutoff', 0x13, 14), knob(VCF, 'reso', 'Resonance', 0x19, 15), knob(VCF, 'vcfEnv', 'Env Amt', 0x18, 52, 'Envelope 1'), knob(VCF, 'track', 'Key Track', 0x1e, 53),
  ...[0, 1, 2, 3].map((i) => field(VCF, `lo${i + 1}`, `Pole ${i + 1} type`, 0x20, 8 + i, 1, [[1, 'Lo'], [0, 'Hi']], { send: (v, ctx) => cc(ctx, 88, 8 + 2 * i + 1 - v) })),
  ...[0, 1, 2, 3].map((i) => knob(VCF, `pole${i + 1}`, `Pole ${i + 1}`, 0x14 + i, 55 + i, i ? '' : 'How far this pole stands from the cutoff')),
  field(VCF, 'poles', '2/4 pole', 0x20, 12, 1, list(['4 pole', '2 pole']), { sw: 16 }), knob(VCF, 'morph', 'Morph', 0x25, 61, 'Between two scenes made on the unit; it moves the filter there. A single does not keep the scenes.'),
  ...env(E1, 'e1', 0x0b, 44, 'To the filter'), field(E1, 'inv', 'Polarity', 0x21, 15, 1, list(['+', '-']), { sw: 2 }),
  ...env(E2, 'e2', 0x0f, 48, 'To the volume'), knob(E2, 'vcaEnv', 'VCA Env Amt', 0x1a, 54),
  ...lfo(L1, 0), ...lfo(L2, 1),
  { group: L1, key: 'bpm', label: 'Tempo', offset: BPM_AT, min: 0, max: BPM_MAX, control: 'number', format: (v) => (v ? n3(v) : 'Intrl'), parse: (t) => (/i/i.test(t) ? 0 : Number(t)), help: `For the LFOs with Sync on BPM. ${QUIET}`, get: (d) => Math.min(BPM_MAX, d[BPM_AT]),
    set: (d, v) => { d[BPM_AT] = v; LFO_AT.forEach((l) => { if (lfoMode(d, l) === 1) setWord(d, l.word, bpmWord(v)); }); } },
  number(L1, 'clkdiv', 'Clkdiv', hi(3), 0, 255, n3, 'For the LFOs with Sync on Miclk.', { control: 'number' }),
  ...routing,
  ...[0, 1, 2, 3].flatMap((i) => assign(`Controller ${i + 1}`, `c${i + 1}`, [0x36 + i, 4 + i], { group: `Controller ${i + 1}`, key: `c${i + 1}.src`, label: 'Controller', offset: hi(0x36 + i), control: 'list', options: CTRL, help: `AFTER: channel pressure. PITCH: the wheel. PRESS: poly pressure. ${QUIET}` })),
  ...[0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => assign(`Velocity ${i + 1}`, `v${i + 1}`, [0x2d + i])),
  knob(OUT, 'out.level', 'Level', 0x35, 0), field(OUT, 'out', 'Output', 0x35, 8, 3, Array.from({ length: 8 }, (_, i) => [i, `Out${i + 1}`])),
  { group: OUT, key: 'pan', label: 'Pan rate', offset: hi(0x35), shift: 3, bits: 5, min: 0, max: 31, cc: 10, send: (v, ctx) => cc(ctx, 10, v), help: 'How fast the sound moves between left and right' },
];
export const SECTIONS = [{ key: 'sound', label: 'Oscillators' }, { key: 'shape', label: 'Filter, envelopes, LFOs' }, { key: 'routing', label: 'Routing' }, { key: 'control', label: 'Controllers and velocity' }];
const IN = { sound: [V1, V2, R1, R2, NOISE, PLAY, OUT], shape: [VCF, E1, E2, L1, L2] };
for (const p of PARAMS) p.section = IN.sound.includes(p.group) ? 'sound' : IN.shape.includes(p.group) ? 'shape' : /^Routing/.test(p.group) ? 'routing' : 'control';
export const LAYOUT = [...IN.sound, ...IN.shape, ...[1, 2, 3, 4].map((n) => `Routing ${n}`), ...[1, 2, 3, 4].map((n) => `Controller ${n}`), ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `Velocity ${n}`)].map((group) => ({ group }));

/** The unit slides these to a new value and drops the way when the next controller comes: the whole way takes it 80 to 120 ms. */
const SLIDES = new Set([14, 15, 20, 21, 22, 23, 24, 25, 26, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
export const slideTime = (b) => ((b[0] & 0xf0) === 0xb0 && SLIDES.has(b[1]) ? 120 : 0);
const flat = (m) => (!m ? [] : Array.isArray(m[0]) ? m : [m]);
/** A single through its controllers, for the sound that is chosen on the unit. Not Morph: it puts the filter back between its scenes. */
export const singleControllers = (d, ctx) => PARAMS.filter((p) => p.send && p.key !== 'morph' && !(p.dynamic && p.dynamic(d, ctx).readOnly)).flatMap((p) => flat(p.send(readParam(d, p), ctx, d)));

// ------------------------------------------------------------------ what the unit's knobs send: controller -> [data byte, stored value]
const KNOBS = new Map(PARAMS.filter((p) => p.cc && p.cc !== 88 && !/\.wave$/.test(p.key)).map((p) => [p.cc === 5 ? 12 : p.cc, p]));
/** The single after one of the unit's knobs moved, or null. The half step the single holds stays when the knob says the same. */
export function fromKnob(d, n, v) {
  const p = KNOBS.get(n);
  if (!p) return null;
  const now = readParam(d, p);
  const next = p.max === 255 ? v << 1 : p.key === 'semi' ? v >> 3 : p.key === 'pan' ? v & 31 : v;
  if (p.max === 255 ? now >> 1 === v : now === next) return null;
  const out = Uint8Array.from(d);
  writeParam(out, p, next);
  return out;
}

// ------------------------------------------------------------------ a multi: eight voices
const voice = (v) => ({ section: `voice${v}`, group: `Voice ${v + 1}` });
const nib = (at, v) => ({ offset: at + (v >> 1), shift: 4 * (v & 1), bits: 4 });
export const MULTI_PARAMS = Array.from({ length: VOICES }, (_, v) => [
  { ...voice(v), key: `single${v + 1}`, label: 'Single', offset: v, control: 'select', ...programList({ object: 'single', count: 256, label: AREAS.singles.name, slot: (i) => [i >> 7, i & 127] }) },
  { ...voice(v), key: `channel${v + 1}`, label: 'Channel', ...nib(8, v), options: Array.from({ length: 16 }, (_, i) => [i, n3(i + 1)]) },
  { ...voice(v), key: `vol${v + 1}`, label: 'Volume', offset: 16 + v, ...KNOB },
  { ...voice(v), key: `out${v + 1}`, label: 'Output', offset: 12 + (v >> 1), shift: 4 * (v & 1), bits: 3, options: Array.from({ length: 8 }, (_, i) => [i, n3(i + 1)]) },
]).flat();

// ------------------------------------------------------------------ the settings, as read
const set = (group, key, label, w, high, more) => ({ group, key, label, offset: high ? hi(w) : lo(w), readOnly: true, ...more });
const sw = (key, label, bit) => set('Receives', key, label, 1, true, { shift: bit, bits: 1, options: ON });
const CHANNELS = { options: Array.from({ length: 16 }, (_, i) => [i, n3(i + 1)]) };
export const SETTINGS_PARAMS = [
  set('MIDI', 'tx', 'TxCh', 0, true, CHANNELS), set('MIDI', 'rx', 'RxCh', 0, false, CHANNELS), set('MIDI', 'bend', 'PBdRg', 9, false, { options: Array.from({ length: 13 }, (_, i) => [i, n3(i)]) }),
  sw('prg', 'PrgCh', 0), sw('after', 'After', 2), sw('pitch', 'Pitch', 1), sw('fix', 'FixCC', 3), sw('volume', 'Volum', 4), sw('portaOn', 'Porta', 5), sw('sysex', 'SysEx', 6), sw('local', 'LocCC', 7),
  set('Playing', 'master', 'Master tune', 5, false, { ...signed, control: 'knob' }), set('Playing', 'knobs', 'Knobs', 2, true, { shift: 5, bits: 1, options: list(['steps', 'smoth']) }),
  set('Arpeggiator', 'arp', 'Arpgi', 7, true, { shift: 5, bits: 1, options: ON }), set('Arpeggiator', 'latch', 'Latch', 7, true, { shift: 6, bits: 1, options: ON }), set('Arpeggiator', 'chord', 'Chord', 7, true, { shift: 7, bits: 1, options: ON }),
  set('Arpeggiator', 'direction', 'Direc', 7, false, { shift: 6, bits: 2, options: list(['up', 'down', 'updow']) }),
];
