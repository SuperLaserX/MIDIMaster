// Sonicware Liven XFM: the settings of a sound and of a pattern, with the texts of the unit's own display (system 3.0.46 in an emulator).
import * as D from './sonicware-liven-xfm-data.js';

const s8 = (v) => (v << 24) >> 24, upTo = (n) => Array.from({ length: n }, (_, i) => i), names = (...l) => l.map((t, i) => [i, t]);
const ONOFF = { options: names('Off', 'On'), control: 'switch' }, plus = (v) => (v > 0 ? `+${v}` : String(v));
const byte = (key, label, at, more) => ({ key, label, offset: at, min: 0, max: 127, ...more });
const signed = (key, label, at, n, more) => ({ key, label, offset: at, min: -n, max: n, center: 0, format: plus, get: (d) => s8(d[at]), set: (d, v) => { d[at] = v & 255; }, ...more });
const typed = (re, f) => (t) => { const m = re.exec(t); return m ? f(m) : null; };

// ---------------------------------------------------------------- algorithms: 20 bytes, what OP1..OP4 and the mixer take from OP1..OP4
const ALGO = '007f0000 00007f00 0000007f 00000000 7f000000|007f0000 00007f7f 0000007f 00000000 7f000000|00007f00 00007f00 0000007f 00000000 7f7f0000|00007f00 0000007f 00000000 00000000 7f7f0000|007f007f 00007f00 00000000 00000000 7f000000|007f7f00 0000007f 0000007f 00000000 7f000000|0000007f 0000007f 0000007f 00000000 7f7f7f00|00000000 0000007f 0000007f 00000000 7f7f7f00|007f7f7f 00000000 00000000 00000000 7f000000|00000000 00007f00 0000007f 00000000 7f7f0000|00000000 00000000 0000007f 00000000 7f7f7f00|00000000 00000000 00000000 00000000 7f7f7f7f|00007f7f 00007f7f 00000000 00000000 7f7f0000|00007f00 0000007f 0000007f 00000000 7f7f0000|00000000 00007f7f 00000000 00000000 7f7f0000|007f0000 00007f7f 00000000 00000000 7f000000'
  .split('|').map((s) => s.replace(/ /g, '').match(/../g).map((x) => parseInt(x, 16)));
const MATRIX = 0x5c, CELLS = 20, own = (i) => i < 16 && i % 5 === 0;
/** What a matrix draws: { mods: [[from, to]], carriers, fb }, its own feedbacks left out of mods. */
const drawing = (m) => ({ mods: upTo(16).filter((i) => m[i] && !own(i)).map((i) => [(i & 3) + 1, (i >> 2) + 1]), carriers: upTo(4).filter((k) => m[16 + k]).map((k) => k + 1), fb: null, ops: 4 });
export const ALGORITHMS = ALGO.map(drawing);
export const matrixOf = (d) => d.subarray(MATRIX, MATRIX + CELLS);
/** 0 to 15, or 16 for connections of your own. */
export const algorithmOf = (d) => { const m = matrixOf(d), i = ALGO.findIndex((a) => a.every((v, k) => own(k) || (v > 0) === (m[k] > 0))); return i < 0 ? 16 : i; };
/** As on the unit: every connection anew, the feedbacks at 0. */
export function setAlgorithm(d, n) { if (!ALGO[n]) return d; d.set(ALGO[n], MATRIX); d.fill(0, 0, 4); return d; }
export const ownDrawing = (d) => drawing(matrixOf(d));

// ---------------------------------------------------------------- a sound
export const feedback = (d, i) => s8(d[MATRIX + 5 * i]) * 10 + s8(d[i]);
export const setFeedback = (d, i, v) => { const t = Math.trunc(v / 10); d[MATRIX + 5 * i] = t & 255; d[i] = (v - 10 * t) & 255; };
export const ratio = (d, i) => d[0x14 + 4 * i] | (d[0x15 + 4 * i] << 8);
export const setRatio = (d, i, v) => { d[0x14 + 4 * i] = v & 255; d[0x15 + 4 * i] = v >> 8; };
const hz = (d, i) => (d[5 + 4 * i] | (d[6 + 4 * i] << 8) | (d[7 + 4 * i] << 16)) >>> 0;
const setHz = (d, i, v) => { d[5 + 4 * i] = v & 255; d[6 + 4 * i] = (v >> 8) & 255; d[7 + 4 * i] = v >> 16; };
const STAGES = ['Attack', 'Decay', 'Sustain', 'Release'], K = ['a', 'd', 's', 'r'];
const op = (i) => {
  const section = `op${i + 1}`, k = (x) => `op${i + 1}.${x}`, g = (x) => ({ section, group: `OP${i + 1} ${x}` }), snd = g('Oscillator'), env = g('Envelope'), key = g('Keyboard'), con = g('Input'), at = 4 * i;
  return [
    byte(k('level'), 'Level', 0x16 + at, { ...snd, control: 'fader', help: '63 is 0 dB, 127 is +6 dB' }),
    { key: k('fixed'), label: 'Fixed frequency', offset: 4 + at, bits: [0, 0], ...ONOFF, relayout: true, ...snd, get: (d) => d[4 + at] & 1, set: (d, v) => { d[4 + at] = (d[4 + at] & 254) | v; if (v && hz(d, i) < 10) setHz(d, i, 10); } },
    { key: k('ratio'), label: 'Ratio', offset: 0x14 + at, size: 2, min: 50, max: 3200, control: 'knob', ...snd, get: (d) => ratio(d, i), set: (d, v) => setRatio(d, i, v), format: (v) => (v / 100).toFixed(2), parse: typed(/^\s*(\d+(?:[.,]\d+)?)/, (m) => Math.round(parseFloat(m[1].replace(',', '.')) * 100)), dynamic: (d) => ({ hidden: !!(d[4 + at] & 1) }) },
    { key: k('hz'), label: 'Frequency', offset: 5 + at, size: 3, min: 10, max: 98308, control: 'knob', ...snd, get: (d) => hz(d, i), set: (d, v) => setHz(d, i, v), format: (v) => `${(v / 10).toFixed(1)} Hz`, parse: typed(/^\s*(\d+(?:[.,]\d+)?)\s*(k)?/i, (m) => Math.round(parseFloat(m[1].replace(',', '.')) * (m[2] ? 10000 : 10))), dynamic: (d) => ({ hidden: !(d[4 + at] & 1) }) },
    signed(k('detune'), 'Detune', 0x17 + at, 63, snd), byte(k('velocity'), 'Velocity', 0x70 + i, { ...snd, help: 'How much the velocity changes the level' }),
    { key: k('fb'), label: 'Feedback', offset: i, size: 1, min: -630, max: 640, center: 0, ...con, get: (d) => feedback(d, i), set: (d, v) => setFeedback(d, i, v), format: (v) => (v > 0 ? '+' : '') + (v / 10).toFixed(1), parse: typed(/^\s*([+-]?\d+(?:[.,]\d+)?)/, (m) => Math.round(parseFloat(m[1].replace(',', '.')) * 10)), help: 'Below 0 it adds odd harmonics. Above 63 it adds noise' },
    ...upTo(4).filter((n) => n !== i).map((n) => byte(k(`from${n + 1}`), `From OP${n + 1}`, MATRIX + 4 * i + n, { ...con, relayout: true })),
    ...STAGES.map((t, n) => byte(k(`t${K[n]}`), `${t} time`, 0x24 + 8 * i + n, env)), ...STAGES.map((t, n) => byte(k(`l${K[n]}`), `${t} level`, 0x28 + 8 * i + n, env)),
    signed(k('up'), 'Rising curve', 0x7c + 2 * i, 18, { ...env, help: 'Below 0 the change is fast at first, above 0 slow. 0 is a straight line' }), signed(k('down'), 'Falling curve', 0x7d + 2 * i, 18, { ...env, help: 'Below 0 the change is fast at first, above 0 slow. 0 is a straight line' }),
    byte(k('kts'), 'Time scaling', 0x74 + i, { ...env, help: 'Low notes get longer times, high notes shorter times' }), byte(k('peg'), 'Pitch envelope', 0x78 + i, { ...ONOFF, ...snd, max: 1 }),
    byte(k('pos'), 'Position', 0x4f + at, { ...key, max: 6, options: names('C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7'), control: 'list' }),
    signed(k('ldepth'), 'Left depth', 0x4c + at, 63, key), { key: k('lcurve'), label: 'Left curve', offset: 0x4e + at, bits: [0, 0], options: names('Linear', 'Exponential'), ...key, get: (d) => d[0x4e + at] & 1, set: (d, v) => { d[0x4e + at] = (d[0x4e + at] & 0xfe) | v; } },
    signed(k('rdepth'), 'Right depth', 0x4d + at, 63, key), { key: k('rcurve'), label: 'Right curve', offset: 0x4e + at, bits: [4, 4], options: names('Linear', 'Exponential'), ...key, get: (d) => (d[0x4e + at] >> 4) & 1, set: (d, v) => { d[0x4e + at] = (d[0x4e + at] & 0xef) | (v << 4); } },
  ];
};
const voice = (x) => ({ section: 'voice', group: x });
export const SOUND_PARAMS = [
  { key: 'algorithm', label: 'Algorithm', offset: MATRIX, size: 1, min: 0, max: 16, ...voice('Algorithm'), control: 'list', relayout: true, options: ALGO.map((_, i) => [i, `AL${String(i + 1).padStart(2, '0')}`]), get: algorithmOf, set: setAlgorithm,
    dynamic: (d) => (algorithmOf(d) === 16 ? { options: [...ALGO.map((_, i) => [i, `AL${String(i + 1).padStart(2, '0')}`]), [16, 'Own']] } : {}), help: 'Sets every connection anew and the feedbacks to 0' },
  ...upTo(4).map((n) => byte(`mix${n + 1}`, `OP${n + 1}`, 0x6c + n, { ...voice('Mixer'), control: 'fader', relayout: true })), signed('output', 'Output', 0x84, 63, { ...voice('Mixer'), help: '-12 dB to +12 dB' }),
  ...STAGES.map((t, n) => byte(`pt${K[n]}`, `${t} time`, 0x44 + n, voice('Pitch envelope'))), ...STAGES.map((t, n) => signed(`pl${K[n]}`, `${t} level`, 0x48 + n, 48, voice('Pitch envelope'))),
  ...upTo(4).flatMap(op),
];
export const SECTIONS = [{ key: 'voice', label: 'Sound' }, ...upTo(4).map((i) => ({ key: `op${i + 1}`, label: `OP${i + 1}` }))];
const stages = (p) => ({ times: K.map((x) => `${p}t${x}`), levels: K.map((x) => `${p}l${x}`), sustain: 2 });
export const ENVELOPES = { 'Pitch envelope': { envelope: { ...stages('p'), bipolar: true, label: 'Pitch envelope' }, note: 'For the operators with Pitch envelope on.' }, ...Object.fromEntries(upTo(4).map((i) => [`OP${i + 1} Envelope`, { envelope: { ...stages(`op${i + 1}.`), label: `OP${i + 1} envelope` } }])) };

// ---------------------------------------------------------------- names shared by the patterns and the controllers
export const ENGINES = ['X-LAB', 'XFORM', 'X-LFO', 'LIBRARY'], VOICES = ['Poly', 'Mono', 'Legato', 'Arpeggiator'];
export const FILTERS = ['Off', 'Low pass, attack and decay', 'Low pass, decay', 'Low pass, attack', 'High pass, attack and decay', 'High pass, decay', 'High pass, attack', 'Band pass, attack and decay', 'Band pass, decay', 'Band pass, attack'];
export const LFOS = ['Sine', 'Square', 'Triangle', 'Saw', 'Reverse saw', 'Random', 'Logarithmic', 'Reverse logarithmic'];
export const EFFECTS = ['Off', 'Chorus', 'Flanger', 'Send delay', 'Insert delay', 'Crush', 'Reverb', 'Mono reverb', 'Distortion', 'Low pass filter', 'High pass filter', 'Isolator', 'Tremolo'];
export const SWEEPS = ['Off', 'Up', 'Down'], CURVES = ['Linear', 'Exponential', 'Logarithmic'], UNITS = ['Off', '1 step', '2 steps', '4 steps', '8 steps', '16 steps'], MODES = ['Normal', 'Random', 'Stutter'];
export const RANGES = [...upTo(11).map((i) => [i + 1, `${i + 1} semitone${i ? 's' : ''}`]), [12, '1 octave'], [13, '2 octaves']];

export const ARPS = ['Up', 'Down', 'Up, down', 'Down, up', 'Up and down', 'Down and up', 'Random', 'Up, 2 octaves', 'Up, 3 octaves', 'Down, 2 octaves', 'Down, 3 octaves', 'As played'];
/** The arpeggios as options: a type takes ten values, the unit writes the first. A value between them stays as it is. */
export const arpOf = (v) => Math.min(ARPS.length - 1, Math.floor(v / 10));
export const arpsOf = (v) => ARPS.map((x, i) => [i === arpOf(v) ? v : 10 * i, x]);
export const STEP_NOTES = ['1/1', '1/2', '1/4 dotted', '1/4', '1/8 dotted', '1/2 triplet', '1/8', '1/16 dotted', '1/4 triplet', '1/16', '1/32'];

// ---------------------------------------------------------------- the eight knobs of an engine (the manual's table 1, texts from the display)
const count = (n) => upTo(n).map((i) => String(i + 1)), SOUNDS = count(16), BANKS = count(32), COLOURS = ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Light blue', 'Purple', 'White'];
const MIDDLE = { format: (v) => plus(v < 64 ? v - 63 : v - 64), parse: typed(/^\s*([+-]?\d+)\s*$/, (m) => Number(m[1]) + (Number(m[1]) < 0 ? 63 : 64)) };
/** As the display: "<64" to "<01" for sound 1, "01>" to "64>" for sound 2. */
const two = (n) => String(n).padStart(2, '0'), BALANCE = { format: (v) => (v < 64 ? `<${two(64 - v)}` : `${two(v - 63)}>`), parse: typed(/^\s*(?:<\s*(\d+)|(\d+)\s*>)\s*$/, (m) => (m[1] ? 64 - Math.max(1, Number(m[1])) : 63 + Math.max(1, Number(m[2])))) };
const pair = [{ label: 'Sound 1', names: SOUNDS }, { label: 'Sound 2', names: SOUNDS }], shift = [{ label: 'Bank 1', names: BANKS }, { label: 'Bank 2', names: BANKS }, { label: 'Pitch and envelope lock', names: ['Off', 'Envelope', 'Pitch', 'Pitch and envelope'] }], colour = { label: 'Colour', names: COLOURS };
const KNOBS = [
  [...pair, { label: 'Sound 1 to 2 balance', ...BALANCE }, { label: 'Colour', names: COLOURS.slice(0, 6) }, ...shift, { label: 'Tone' }], [...pair, { label: 'Switching time' }, { label: 'Delay' }, ...shift, colour],
  [...pair, { label: 'Morph rate' }, { label: 'Morph shape', format: (v) => LFOS[v >> 4] }, ...shift, colour], [{ label: 'Bank', names: BANKS }, { label: 'Sound', names: SOUNDS }, { label: 'Attack time', ...MIDDLE }, { label: 'Tone' }],
];
/** Knob n (0 to 7) of an engine: { label, names (the pattern keeps the place in the list), format, parse }, or null. */
export const engineKnob = (engine, n) => KNOBS[Math.min(KNOBS.length - 1, engine)][n] ?? null;
/** The text of a knob or controller value, 0 to 127, of it. */
export const knobText = (k, v) => (k.names ? k.names[(v * k.names.length) >> 7] : k.format ? k.format(v) : String(v));
export const knobParse = (k) => (t) => { const s = String(t).trim(), i = k.names ? k.names.findIndex((x) => x.toLowerCase() === s.toLowerCase()) : -1; return i >= 0 ? Math.ceil((i * 128) / k.names.length) : k.names ? null : k.parse ? k.parse(s) : /^\d+$/.test(s) ? Number(s) : null; };

// ---------------------------------------------------------------- a pattern: what is known of its block
const { AT } = D, list = (key, label, at, l, more) => ({ key, label, offset: at, min: 0, max: l.length - 1, options: names(...l), control: 'list', ...more });
const pat = { section: 'pattern', group: 'Pattern' }, fxg = { section: 'pattern', group: 'Effect' };
export const PATTERN_PARAMS = [
  { key: 'tempo', label: 'Tempo', offset: AT.tempo, size: 2, min: 400, max: 2500, input: 'number', ...pat, get: (d) => d[AT.tempo] | (d[AT.tempo + 1] << 8), set: (d, v) => { d[AT.tempo] = v & 255; d[AT.tempo + 1] = v >> 8; }, format: (v) => `${(v / 10).toFixed(1)} BPM`, parse: typed(/^\s*(\d+(?:[.,]\d+)?)/, (m) => Math.round(parseFloat(m[1].replace(',', '.')) * 10)) },
  byte('level', 'Pattern level', AT.level, pat), list('mode', 'Sequencer mode', AT.mode, MODES, pat),
  list('fx', 'Type', AT.fx, EFFECTS, fxg), byte('speed', 'Speed', AT.speed, fxg), byte('amount', 'Amount', AT.amount, fxg), byte('linein', 'Line in to effect', AT.lineIn, { ...fxg, format: (v) => (v ? String(v) : 'Off') }),
  ...upTo(D.TRACKS).flatMap((t) => {
    const a = AT.tracks + AT.trackSize * t, b = AT.play + AT.playSize * t, k = (x) => `t${t + 1}.${x}`, of = (group) => ({ section: `t${t + 1}`, group }), g = of('Track'), eng = of('Engine'), flt = of('Filter'), lfo = of('LFO'), swp = of('Sweep'), ply = of('Playback'), percent = { unit: '%' };
    return [
      byte(k('level'), 'Level', b + 7, { ...g, control: 'fader', help: '63 is 0 dB, 127 is +6 dB' }), signed(k('pan'), 'Pan', b + 8, 63, { ...g, format: (v) => (v ? `${v < 0 ? 'L' : 'R'}${Math.abs(v)}` : 'Centre'), parse: (x) => { const m = /^\s*(?:([lr])\s*(\d+)|([+-]?\d+)|c\w*)\s*$/i.exec(x); return m ? (m[1] ? (m[1].toLowerCase() === 'l' ? -1 : 1) * Number(m[2]) : Number(m[3] ?? 0)) : null; } }),
      byte(k('send'), 'Effect send', a + 0x1a, { ...g, format: (v) => (v ? String(v) : 'Off') }), { key: k('mute'), label: 'Mute', offset: b + 1, min: 0, max: 1, ...ONOFF, ...g, get: (d) => (d[b + 1] ? 0 : 1), set: (d, v) => { d[b + 1] = v ? 0 : 1; } },
      { ...signed(k('octave'), 'Octave', a + 0x19, 3, g), control: 'list', options: upTo(7).map((i) => [i - 3, plus(i - 3)]) }, { ...signed(k('transpose'), 'Transpose', b + 6, 12, g), control: 'list', options: upTo(25).map((i) => [i - 12, plus(i - 12)]) },
      { ...list(k('voice'), 'Voice mode', a + 0x13, VOICES, g), relayout: true }, { ...byte(k('adjust'), 'Legato speed', a + 0x14, g), dynamic: (d) => (d[a + 0x13] === 3 ? { label: 'Arpeggio', options: arpsOf(d[a + 0x14]), control: 'list' } : d[a + 0x13] ? {} : { hidden: true }) },
      byte(k('gate'), 'Release and gate', a + 0x1b, { ...g, help: 'Up to 41: a shorter gate. 42 to 84: a shorter release. From 85: a longer release' }),
      { ...list(k('engine'), 'Engine', a, ENGINES, eng), relayout: true },
      ...upTo(8).map((n) => ({ ...byte(k(`p${n + 1}`), `Parameter ${n + 1}`, a + 1 + n, eng), dynamic: (d) => { const e = engineKnob(d[a], n); return !e ? { hidden: true } : e.names ? { label: e.label, max: e.names.length - 1, options: names(...e.names), control: 'list' } : { label: e.label, ...(e.format ? { format: e.format, parse: e.parse } : {}) }; } })),
      list(k('filter'), 'Type', a + 9, FILTERS, flt), byte(k('cutoff'), 'Cutoff', a + 0xa, flt), byte(k('reso'), 'Resonance', a + 0xb, flt), signed(k('fdepth'), 'Envelope depth', a + 0xc, 63, flt), byte(k('ftime'), 'Envelope time', a + 0xd, flt),
      list(k('lfo'), 'Shape', a + 0xe, LFOS, lfo), byte(k('delay'), 'Delay', a + 0xf, lfo), byte(k('rate'), 'Rate', a + 0x10, lfo), byte(k('lpitch'), 'Pitch', a + 0x11, lfo), byte(k('lfilter'), 'Filter', a + 0x12, lfo),
      list(k('sweep'), 'Sweep', a + 0x15, SWEEPS, swp), { ...list(k('range'), 'Range', a + 0x16, [0], swp), min: 1, max: 13, options: RANGES }, list(k('curve'), 'Curve', a + 0x17, CURVES, swp), { ...byte(k('speed'), 'Speed', a + 0x18, swp), max: 31 },
      { ...byte(k('length'), 'Length', b + 2, { ...ply, input: 'number', format: (v) => `${v} step${v === 1 ? '' : 's'}`, parse: typed(/^\s*(\d+)/, (m) => Number(m[1])) }), min: 1, max: 64 }, list(k('note'), 'Step', b + 4, STEP_NOTES, { ...ply, help: 'The note length of one step' }),
      { ...byte(k('swing'), 'Swing', b + 5, { ...ply, ...percent }), max: 75 }, { ...byte(k('dice'), 'Probability', b + 0xb, { ...ply, ...percent }), min: 25, max: 100 }, list(k('random'), 'Random playback unit', b + 9, UNITS, ply), { ...byte(k('lock'), 'Parameter lock', b + 0xa, { ...ply, ...ONOFF, help: 'Off: the locks of the steps are not played' }), max: 1 },
    ];
  }),
];
export const TRACK_LAYOUT = ['Track', 'Playback', 'Engine', 'Filter', 'LFO', 'Sweep'].map((group) => ({ group }));
/** An empty pattern as the unit starts one. */
export function initPattern() {
  const d = new Uint8Array(D.PATTERN + D.VIEW), put = (at, tag, size, count) => { d.set(Array.from(tag, (c) => c.charCodeAt(0)), at); d.set([size & 255, size >> 8, 0, 0], at + 4); d[at + 12] = count & 255; d[at + 13] = count >> 8; };
  put(0, 'LMTR', D.PATTERN, 5); put(0x10, 'SEQN', 0x18, 0); d[0x18] = 100; D.setPatternName(d, 'PAT'); put(0x28, 'SQPS', 0x18, 1); d.set([0xb0, 4, 63], AT.tempo); put(0x40, 'SQPM', 0x80, 4); put(0xc0, 'SQPR', 0x40, 4); put(0x100, 'SQSD', 0x3410, 64); d[0x108] = 4;
  for (let t = 0; t < 4; t++) { const a = AT.tracks + AT.trackSize * t, b = AT.play + AT.playSize * t; d[a + 2] = 1; d[a + 3] = 63; d[a + 7] = 2; d[a + 8] = 127; d[a + 0x16] = 1; d[a + 0x18] = 10; d[a + 0x1b] = 84; d.set([6, 1, 16, 90, 9, 0, 0, 63, 0, 0, 1, 100], b); }
  for (let s = 0; s < 256; s++) { const at = AT.steps + 52 * s; d.fill(255, at, at + 52); for (let n = 0; n < 6; n++) d.set([255, 0, 16, 0], at + 4 * n); }
  return d;
}
