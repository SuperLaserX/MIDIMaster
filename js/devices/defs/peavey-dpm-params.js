// Peavey DPM V3 and DPM 4: the controls of a program, the drum kits and the global settings. Ranges, texts and names as the units' own pages
// show them (docs/devices/peavey-dpm.md).
import { programList } from '../generic/program-list.js';
import * as D from './peavey-dpm-data.js';

const { plus, OFF_ON } = D, list = (names, from = 0) => names.map((n, i) => [i + from, n]), words = (t) => t.split('/');
const NOTES = words('C/C#/D/D#/E/F/F#/G/G#/A/A#/B'), key = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 1}`;
const clip = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
const num = (t) => { const n = parseFloat(String(t).replace(',', '.').replace('−', '-')); return Number.isFinite(n) ? n : null; };
const HZ7 = words('125Hz/250Hz/500Hz/1Khz/2Khz/4Khz/8Khz'), SHAPES = words('TRI/SAW/RAMP/SQR/RNDM'), BENDS = words('OFF/HALF/WHOLE/M3RD/THIRD/4TH/DM5TH/FIFTH/M6TH/SIXTH/M7TH/7TH/OCTVE/2OCT');
const byte = (key_, label, offset, more = {}) => ({ key: key_, label, offset, min: 0, max: 99, control: 'knob', ...more });
const both = (key_, label, offset, more = {}) => byte(key_, label, offset, { signed: true, min: -99, center: 0, format: plus, ...more });
const pick = (key_, label, offset, names, more = {}) => byte(key_, label, offset, { max: names.length - 1, options: list(names), control: 'list', ...more });
const note = (key_, label, offset, more = {}) => byte(key_, label, offset, { max: 127, options: Array.from({ length: 128 }, (_, i) => [i, key(i)]), control: 'list', ...more });
const typed = (key_, label, offset, max, more = {}) => byte(key_, label, offset, { max, control: 'number', ...more });
const nibble = (hi) => ({ get: undefined, bits: 4, shift: hi ? 4 : 0 });
const scaled = (f, back, lo, hi) => ({ format: f, parse: (t) => { const x = num(t); return x === null ? null : clip(back(x), lo, hi); } });

// ------------------------------------------------------------------ effects
const dry = { max: 100, format: (v) => (v === 0 ? 'DRY' : v >= 100 ? 'WET' : `${100 - v}:${v}`), parse: (t) => (/dry/i.test(t) ? 0 : /wet/i.test(t) ? 100 : (() => { const x = num(String(t).split(':').at(-1)); return x === null ? null : clip(x, 0, 100); })()) };
const revTime = { max: 102, format: (v) => `${(v <= 80 ? v / 10 : v - 72).toFixed(1)} s`, parse: (t) => { const x = num(t); return x === null ? null : x <= 8 ? clip(x * 10, 0, 80) : clip(x + 72, 81, 102); } };
const ms = (step, hi) => ({ max: hi, ...scaled((v) => `${((v + 1) * step).toFixed(1)} ms`, (x) => x / step - 1, 0, hi) });
const lfoHz = scaled((v) => `${(v / 10).toFixed(1)} Hz`, (x) => x * 10, 0, 99), db = { min: -12, max: 12, format: (v) => `${plus(v)} dB` };
/** What a new effect begins with on the DPM 4: its four bytes mean something else for each effect. */
const BEGIN = [[2, 2, 4, 20], [20, 20, 30, 0], [10, 5, 50, 0], [2, 0, 4, 0], [0, 5, 0, 0], [3, 0, 0, 0], [4, 30, 0, 0]];
const setType = (M, n) => (d, v) => { const at = M.fxAt.type + n, was = D.kindsOf[d[at]] ?? [], now = D.kindsOf[v] ?? []; d[at] = v; for (const slot of [0, 1]) if (now[slot] !== undefined && now[slot] !== was[slot]) d.set(BEGIN[now[slot]], 0xd4 + 8 * n + 4 * slot); };
/** [name, label, maker of the parameter, its values' place in the block of the DPM 4, in the bytes of the V3 (FX1; FX2 stands one later)]. */
const BLOCKS = [
  [['Type', 'Type', pick, ['PLATE', 'ROOM', 'HALL'], 0, 192], ['Size', 'Size', pick, words('SMALL/MEDIUM/LARGE/HUGE/SMOOTH'), 1, 194], ['Damp', 'Damp', pick, words('250Hz/500Hz/1Khz/2Khz/4Khz/8Khz/OFF'), 2, 196], ['Time', 'Time', byte, revTime, 3, 198]],
  [['TimeL', 'Time L', byte, ms(2.5, 99), 0, 200], ['TimeR', 'Time R', byte, ms(2.5, 99), 1, 202], ['Fdbak', 'Feedback', byte, {}, 2, 204]],
  [['Delay', 'Delay', byte, ms(0.5, 49), 0, 206], ['Rate', 'Rate', byte, lfoHz, 1, 208], ['Depth', 'Depth', byte, {}, 2, 210], ['Fdbak', 'Feedback', byte, {}, 3, 212]],
  [['Freq1', 'Low freq', pick, HZ7, 0, 214], ['Gain1', 'Low gain', both, db, 1, 216], ['Freq2', 'High freq', pick, HZ7, 2, 218], ['Gain2', 'High gain', both, db, 3, 220]],
  [['Type', 'Type', pick, ['Gate 1', 'Gate 2', 'Gate 3'], 0, 222], ['Density', 'Density', byte, { max: 9 }, 1, 224]],
  [['Amount', 'Amount', byte, { max: 7, ...scaled((v) => String(v + 1).padStart(2, '0'), (x) => x - 1, 0, 7) }, 0, 226]],
  [['Contour', 'Contour', both, { min: -100, max: 100 }, 1, 230], ['Freq', 'Emphasis', pick, words('1.9 kHz/2.1 kHz/2.4 kHz/2.8 kHz/3.2 kHz/3.8 kHz/4.8 kHz/6.4 kHz/9.6 kHz/19.2 kHz'), 0, 228],
    ['Freq1', 'Low freq', pick, HZ7, null, 214], ['Gain1', 'Low gain', both, db, 2, 216], ['Freq2', 'High freq', pick, HZ7, null, 218], ['Gain2', 'High gain', both, db, 3, 220]],
];
const KIND_NAMES = ['Reverb', 'Delay', 'Chorus', 'EQ', 'Gate', 'Distortion', 'Exciter'], LETTERS = ['A', 'B'];
const TOO_MUCH = 'Too much for the effect processors: the unit bypasses both effects. Choose a lighter combination.';
function effects(M) {
  const { type, config, mix } = M.fxAt, out = [], first = { section: 'fx', group: 'Effects' };
  for (const n of [0, 1]) out.push(pick(`fx${n + 1}Type`, `FX${n + 1} type`, type + n, M.fx, {
    ...first, relayout: true, ...(M.v3 ? {} : { get: (d) => d[type + n], set: setType(M, n) }), help: 'Both effects share the processors. A combination that is too heavy is bypassed.',
    after: (d) => (D.weight(d[type], d[type + 1]) > 100 ? TOO_MUCH : undefined),
  }));
  out.push(pick('fxConfig', 'Config', config, ['SERIES', 'DUAL', 'PARALLEL'], first));
  out.push(...(M.v3 ? [byte('fx1aLevel', 'FX1 A level', 189, { ...first, help: 'Used with DUAL and PARALLEL.' }), byte('fx1Level', 'FX1 level', 190, first), byte('fx2Level', 'FX2 level', 191, first)] : [byte('fx1aLevel', 'FX1 A level', 0xd1, first), byte('fx1bLevel', 'FX1 B level', 0xd2, first), byte('fx2Level', 'FX2 level', 0xd3, first)]));
  for (const n of [0, 1]) for (const slot of [0, 1]) for (const [k, rows] of BLOCKS.entries()) {
    if (slot && !D.kindsOf.some((x) => x[1] === k)) continue;
    const group = `FX${n + 1} ${LETTERS[slot]}: ${KIND_NAMES[k]}`, on = (d) => D.kindsOf[d[type + n]]?.[slot] === k, at = { section: 'fx', group, dynamic: (d) => ({ hidden: !on(d) }) };
    const id = `fx${n + 1}${LETTERS[slot].toLowerCase()}${KIND_NAMES[k]}`;
    for (const [name, label, make, arg, b4, b3] of rows) {
      const offset = M.v3 ? b3 + n : b4 === null ? null : 0xd4 + 8 * n + 4 * slot + b4; if (offset === null) continue;
      out.push(make === pick ? pick(id + name, label, offset, arg, at) : make(id + name, label, offset, { ...arg, ...at }));
    }
    out.push(byte(`${id}Mix`, 'Mix', mix + 2 * n + slot, { ...dry, ...at }));
  }
  return out;
}

// ------------------------------------------------------------------ program
const waveOptions = (M, base) => [...list(M.waves, base), ...Array.from({ length: D.RAM_WAVES }, (_, i) => [base + M.waves.length + i, `RAM wave ${i + 1}`])];
/** The 14 bytes of an envelope, as spec for the graph. */
const graph = (id, last) => ({ envelope: { times: ['T1', 'T2', 'T3', 'T4'].map((t) => id + t), levels: ['L1', 'L2', 'L3'].map((l) => id + l).concat(last ? `${id}L4` : 0), start: `${id}L0`, sustain: 2 } });
function envelope(M, n, group) {
  const id = `env${n}`, at = { section: 'env', group }, L = M.v3 && n === 4 ? 4 : 5, lv = (o) => Array.from({ length: L }, (_, i) => byte(`${id}L${i}`, `L${i}`, o + i, { ...at, control: 'fader' })), tm = (o) => [1, 2, 3, 4].map((i) => byte(`${id}T${i}`, `T${i}`, o + i - 1, at));
  if (M.v3) {
    const o = n === 4 ? 82 : 43 + 13 * (n - 1);
    return [...lv(o + 4), ...tm(o + 4 + L), both(`${id}LevVel`, 'Level Velmod', o, at), both(`${id}LevKey`, 'Level Keymod', o + 1, at), both(`${id}TimeVel`, 'Time Velmod', o + 2, at), both(`${id}TimeKey`, 'Time Keymod', o + 3, at)];
  }
  const o = 0x36 + 16 * (n - 1);
  const loops = ['OFF', ...['K', 'I'].flatMap((x) => [`0→→3${x}`, `1→→3${x}`, `2→→3${x}`, `0←→3${x}`, `1←→3${x}`, `2←→3${x}`])];
  const levels = lv(o); if (n === 4) levels[4] = { ...levels[4], readOnly: true, help: 'The unit shows it and does not let you change it.' };
  return [...levels, ...tm(o + 5), pick(`${id}Loop`, 'Loop', o + 15, loops, { ...at, help: 'K: while the key is held. I: without end.' }),
    both(`${id}VelAmp`, 'v~Amp', o + 9, at), both(`${id}KeyAmp`, 'k~Amp', o + 10, at), both(`${id}VelT1`, 'v~T1', o + 11, at), both(`${id}KeyT1`, 'k~T1', o + 12, at), both(`${id}VelT4`, 'v~T4', o + 13, at), both(`${id}KeyT4`, 'k~T4', o + 14, at)];
}
/** Two modulations of a DPM 4 block: the sources share a byte. */
const pair4 = (M, id, o, at, first = 'Mod1', second = 'Mod2') => [pick(`${id}Mod1`, first, o, M.sources, { ...at, ...nibble(true), keepNext: true }), both(`${id}Scale1`, 'Scale 1', o + 1, at), pick(`${id}Mod2`, second, o, M.sources, { ...at, ...nibble(false), keepNext: true }), both(`${id}Scale2`, 'Scale 2', o + 2, at)];
const pair3 = (M, id, o, at, name, n) => [pick(`${id}Mod${n}`, `${name}${n}`, o, M.sources, { ...at, keepNext: true }), both(`${id}Amt${n}`, `Amount ${n}`, o + 1, at)];

function program3(M) {
  const out = [], waves = waveOptions(M, 0), at = (section, group) => ({ section, group });
  for (const [n, o] of [[1, 13], [2, 25]]) {
    const a = at('osc', `Oscillator ${n}`), g = at('osc', `Oscillator ${n} level (DCA${n})`), id = `osc${n}`;
    out.push(byte(`${id}Wave`, 'Wave', o, { ...a, max: 146, options: waves, control: 'list' }), both(`${id}Coarse`, 'Coarse', o + 1, { ...a, min: -24, max: 24 }), both(`${id}Fine`, 'Fine', o + 2, a), ...pair3(M, `${id}P`, o + 3, a, 'PMod', 1), ...pair3(M, `${id}P`, o + 5, a, 'PMod', 2),
      byte(`${id}Level`, 'Level', o + 7, g), ...pair3(M, `${id}L`, o + 8, g, 'LMod', 1), ...pair3(M, `${id}L`, o + 10, g, 'LMod', 2));
  }
  const f = at('filter', 'Filter'); out.push(byte('cutoff', 'Cutoff', 38, f), byte('res', 'Res', 37, f), ...pair3(M, 'filter', 39, f, 'FMod', 1), ...pair3(M, 'filter', 41, f, 'FMod', 2));
  const o = at('filter', 'Output'), p = at('filter', 'Pan');
  out.push(byte('volume', 'Vol', 116, o), pick('bend', 'Bend', 123, BENDS.slice(0, 13), o), pick('outMode', 'Mode', 174, ['2OUTPUT', '6OUTPUT'], { ...o, relayout: true }), pick('outPair', 'Assign', 175, ['1+2', '3+4', '5+6'], { ...o, dynamic: (d) => ({ hidden: d[174] !== 1 }) }), byte('fx2Send', 'FX2 send', 176, o),
    both('pan', 'Pan', 118, p), ...pair3(M, 'pan', 119, p, 'Pmod', 1), ...pair3(M, 'pan', 121, p, 'Pmod', 2));
  for (const n of [1, 2, 3, 4]) out.push(...envelope(M, n, `Envelope ${n}`));
  for (const [n, b] of [[1, 94], [2, 105]]) {
    const a = at('lfo', `LFO${n}`), id = `lfo${n}`;
    out.push(byte(`${id}Rate`, 'Rate', b, a), pick(`${id}Shape`, 'Shape', b + 10, SHAPES, a), byte(`${id}Amount`, 'Amount', b + 3, a), byte(`${id}Delay`, 'Delay', b + 8, { ...a, ...scaled((v) => `${v * 5} ms`, (x) => x / 5, 0, 99) }), byte(`${id}Ramp`, 'Ramp', b + 9, a),
      pick(`${id}Rmod`, 'Rmod', b + 1, words('OFF/PRESS/MDWHL/ENV1/ENV2/ENV3/ENV4/FTPED/XCTRL'), { ...a, keepNext: true }), both(`${id}RmodAmt`, 'Rmod amount', b + 2, a),
      pick(`${id}Amod1`, 'Amod1', b + 4, M.sources, { ...a, keepNext: true }), both(`${id}Amod1Amt`, 'Amount 1', b + 6, a), pick(`${id}Amod2`, 'Amod2', b + 5, M.sources, { ...a, keepNext: true }), both(`${id}Amod2Amt`, 'Amount 2', b + 7, a));
  }
  out.push(pick('type', 'Program Type', 124, ['SINGLE', 'COMBI'], { ...at('combi', 'Program type'), relayout: true, help: 'COMBI: up to four programs at the same time.' }));
  for (const [i, b] of [126, 138, 150, 162].entries()) {
    const n = i + 1, id = `link${n}`, a = { ...at('combi', `Link ${n}`), dynamic: (d) => ({ hidden: d[124] !== 1 }) };
    if (i) { const l = programList({ values: Array.from({ length: 201 }, (_, v) => v), label: (v) => (v ? `P${String(v - 1).padStart(3, '0')}` : 'OFF'), slot: (v) => (v ? [Math.floor((v - 1) / 100), (v - 1) % 100] : null) }); out.push({ ...byte(`${id}Program`, 'Program', b + 10, { ...a, size: 2, max: 200, control: 'list' }), ...l, dynamic: (d, c) => ({ ...l.dynamic(d, c), ...a.dynamic(d) }) }); }
    out.push(byte(`${id}Vol`, 'Vol', b + 4, a), both(`${id}Transpose`, 'Transpose', b + 5, { ...a, min: -24, max: 24 }), both(`${id}Detune`, 'Detune', b + 7, a), byte(`${id}Delay`, 'Delay', b + 6, { ...a, ...scaled((v) => `${v * 10} ms`, (x) => x / 10, 0, 99) }), note(`${id}LoKey`, 'Low key', b, a), note(`${id}HiKey`, 'High key', b + 1, a), typed(`${id}LoVel`, 'Low velocity', b + 2, 127, a), typed(`${id}HiVel`, 'High velocity', b + 3, 127, a));
  }
  return [...out, ...effects(M)];
}
function program4(M) {
  const out = [], waves = waveOptions(M, 1), at = (section, group) => ({ section, group });
  for (const n of [0, 1]) {
    const a = at('osc', `Wave ${n + 1}`), o = 6 + 8 * n, id = `osc${n + 1}`;
    out.push(byte(`${id}Wave`, 'Wave', o, { ...a, size: 2, max: 218, options: n ? [[0, 'OFF'], ...waves] : waves, control: 'list' }), both(`${id}Coarse`, 'Coarse', o + 2, { ...a, min: -48, max: 48 }), both(`${id}Fine`, 'Fine', o + 3, a), pick(`${id}Bend`, 'Bend', o + 4, BENDS, a), ...pair4(M, id, o + 5, a));
  }
  for (const n of [0, 1]) {
    const a = at('filter', `Filter ${n + 1}`), o = 0x16 + 8 * n, id = `filter${n + 1}`;
    out.push(byte(`${id}Cutoff`, 'Cutoff', o, a), byte(`${id}Res`, 'Res', o + 1, a), note(`${id}Pivot`, 'Pivot key', o + 2, { ...a, min: 36, max: 96, options: Array.from({ length: 61 }, (_, i) => [36 + i, key(36 + i)]) }), pick(`${id}Curve`, 'Curve', o + 3, ['Linear', 'Expon'], a), both(`${id}Key`, 'k~Fc', o + 4, a), ...pair4(M, id, o + 5, a));
  }
  for (const n of [0, 1]) {
    const a = at('filter', `Amplifier ${n + 1}`), o = 0x26 + 8 * n, id = `amp${n + 1}`;
    out.push(byte(`${id}Level`, 'Level', o, a), ...pair4(M, id, o + 1, a), both(`${id}Pan`, 'Pan', o + 4, a), both(`${id}KeyPan`, 'k~Pan', o + 5, a), both(`${id}VelPan`, 'v~Pan', o + 6, a), byte(`${id}Send`, 'Fx2Snd', o + 7, a));
  }
  const o = at('filter', 'Output'); out.push(byte('volume', 'Volume', 0xc4, o), pick('porta', 'Porta / Legato', 0xc5, ['OFF', 'ON'], { ...o, control: 'switch', help: 'The unit shows this as two settings that change together.' }), byte('portaTime', 'PTime', 0xc6, o));
  for (const n of [1, 2, 3, 4]) out.push(...envelope(M, n, `Envelope ${n}`));
  for (const n of [0, 1]) {
    const a = at('lfo', `LFO${n + 1}`), b = 0x76 + 10 * n, id = `lfo${n + 1}`;
    out.push(byte(`${id}Rate`, 'Rate', b + 1, a), pick(`${id}Shape`, 'Shape', b + 2, SHAPES, a), byte(`${id}Amount`, 'Amount', b, a), byte(`${id}Delay`, 'Delay', b + 4, a), byte(`${id}Fade`, 'Fadein', b + 3, a), both(`${id}Wheel`, 'Wheel', b + 5, a),
      pick(`${id}Amod`, 'Amod', b + 9, M.sources, { ...a, keepNext: true }), both(`${id}AmodScale`, 'Amod scale', b + 6, a), pick(`${id}Rmod`, 'Rmod', b + 8, M.sources, { ...a, keepNext: true }), both(`${id}RmodScale`, 'Rmod scale', b + 7, a));
  }
  out.push(pick('type', 'Type', 0x8a, ['SINGLE', 'COMBI'], { ...at('combi', 'Program type'), relayout: true, help: 'COMBI: up to four programs at the same time.' }));
  const l = programList({ values: [255, ...Array.from({ length: 100 }, (_, i) => i)], label: (v) => (v === 255 ? 'OFF' : String(v).padStart(2, '0')), slot: (v) => (v === 255 ? null : [0, v]) });
  for (const n of [1, 2, 3, 4]) {
    const b = 0x8c + 14 * (n - 1), id = `link${n}`, a = { ...at('combi', `Link ${n}`), dynamic: (d) => ({ hidden: d[0x8a] !== 1 }) };
    out.push({ ...byte(`${id}Program`, 'Program', b, { ...a, max: 255, control: 'list' }), ...l, dynamic: (d, c) => ({ ...l.dynamic(d, c), ...a.dynamic(d) }) }, byte(`${id}Vol`, 'Vol', b + 1, a), both(`${id}Xpose`, 'Xpose', b + 6, { ...a, min: -48, max: 48 }), both(`${id}Pan`, 'Pan', b + 7, a), byte(`${id}Send`, 'Fx2snd', b + 8, a), byte(`${id}Delay`, 'Delay', b + 9, a), both(`${id}Detune`, 'Detune', b + 10, a),
      note(`${id}LoKey`, 'Low key', b + 2, a), note(`${id}HiKey`, 'High key', b + 3, a), typed(`${id}LoVel`, 'Low velocity', b + 4, 127, a), typed(`${id}HiVel`, 'High velocity', b + 5, 127, a), pick(`${id}Mod`, 'Volmod', b + 12, M.sources, { ...a, keepNext: true }), both(`${id}Scale`, 'Scale', b + 13, a));
  }
  return [...out, ...effects(M)];
}
export const SECTIONS = [{ key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Filter, output' }, { key: 'env', label: 'Envelopes' }, { key: 'lfo', label: 'LFOs' }, { key: 'fx', label: 'Effects' }, { key: 'combi', label: 'Combi' }];
export const programParams = (M) => (M.v3 ? program3(M) : program4(M));
export const programInfo = (M) => ({ ...Object.fromEntries([1, 2, 3, 4].map((n) => [`Envelope ${n}`, graph(`env${n}`, !(M.v3 && n === 4))])), 'Program type': { note: 'With SINGLE the links are not used.' } });
const LEVELS = /^Oscillator . level/;
/** The groups in the order of the controls, both oscillators before their levels. */
export const layoutOf = (params) => { const all = [...new Set(params.map((p) => p.group))], late = all.filter((x) => LEVELS.test(x)); let rest = all.filter((x) => !LEVELS.test(x)); if (late.length) rest = rest.toSpliced(rest.indexOf('Oscillator 2') + 1, 0, ...late); return rest.map((group) => ({ group })); };

// ------------------------------------------------------------------ drum kits: 10 x 32 pieces
export function kitParams(M) {
  const n = M.waves.length, waves = [[0, 'none'], ...list(M.waves, 1).filter(([v]) => v <= D.KIT_FROM || v > D.KIT_FROM + D.KITS), ...Array.from({ length: D.RAM_WAVES }, (_, i) => [(M.v3 ? D.KIT_FROM : n) + 1 + i, `RAM wave ${i + 1}`])], out = [];
  for (let k = 0; k < D.KITS; k++) for (let p = 0; p < D.PIECES; p++) {
    const o = (k * D.PIECES + p) * M.piece, id = `k${k}p${p}`, a = { section: `kit${k}`, group: `Kit ${k} piece ${p + 1}` };
    if (M.v3) out.push(byte(`${id}Wave`, 'Wave', o, { ...a, max: 137, options: waves, control: 'list' }), note(`${id}Top`, 'Top key', o + 1, a), both(`${id}Tune`, 'Tune', o + 2, { ...a, min: -36, max: 36 }), byte(`${id}Decay`, 'Decay', o + 3, a), both(`${id}Pan`, 'Pan', o + 4, a), byte(`${id}Level`, 'Level', o + 5, a), byte(`${id}Send`, 'FX2 send', o + 6, a), pick(`${id}Out`, 'Out', o + 7, ['1+2', '3+4', '5+6'], a));
    else out.push(byte(`${id}Wave`, 'Wave', o, { ...a, size: 2, max: 218, options: waves, control: 'list' }), note(`${id}Top`, 'Top key', o + 2, a), both(`${id}Coarse`, 'Coarse', o + 3, { ...a, min: -48, max: 48 }), both(`${id}Fine`, 'Fine', o + 4, a), byte(`${id}Decay`, 'Decay', o + 5, a), both(`${id}Pan`, 'Pan', o + 6, a), byte(`${id}Cutoff`, 'Cutoff', o + 7, a), byte(`${id}Level`, 'Level', o + 8, a), byte(`${id}Send`, 'FX2', o + 9, a));
  }
  return out;
}
export const KIT_SECTIONS = Array.from({ length: D.KITS }, (_, k) => ({ key: `kit${k}`, label: `KIT${k}`, rows: { match: /^Kit \d piece \d/, title: `KIT${k}`, head: 'Piece' } }));

// ------------------------------------------------------------------ global settings
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const CH = many(16, (i) => [i, String(i + 1)]);
export function globalParams(M) {
  const at = (section, group) => ({ section, group }), midi = at('midi', 'MIDI'), out = [];
  if (M.v3) {
    out.push(pick('mode', 'Mode', 0, ['OMNI', 'POLY', 'MULTI1', 'MULTI2', 'MULTI3', 'MULTI4'], midi), byte('channel', 'Channel', 1, { ...midi, max: 15, options: CH, control: 'list', help: 'Its messages use this channel. Select the same channel in the editor.' }), pick('overflow', 'Overflow', 2, ['OFF', 'ON'], { ...midi, control: 'switch' }), byte('xctrl', 'Xctrl', 12, { ...midi, min: 2, max: 31, control: 'cc' }), pick('multiOut', 'Multi output', 5, ['2OUTPUT', '6OUTPUT'], { ...midi, help: 'Not in the maker\'s text; the program uses it.' }));
    words('SYSTEMX/PEDAL/VOLUME/PROGRAMS/SUSTAIN/PRESSURE/PWHEEL/MODWHEEL').forEach((name, b) => out.push(pick(`rx${name}`, name, 3, ['IGNOR', 'RECEV'], { ...at('midi', 'Receive'), bits: 1, shift: b, control: 'switch', ...(b ? {} : { readOnly: true, help: 'Needed by the editor: change it on the unit.' }) })));
    out.push(pick('rxALLOFF', 'ALL OFF', 4, ['IGNOR', 'RECEV'], { ...at('midi', 'Receive'), bits: 1, shift: 0, control: 'switch' }));
    const t = at('tune', 'Tuning'); out.push(both('tune', 'Middle C', 9, { ...t, min: -24, max: 24 }), both('fine', 'Fine tune', 10, t), pick('velCurve', 'Velocity curve', 11, ['1', '2', '3'], t), both('view', 'View', 270, { ...t, min: -3, max: 4, help: 'The contrast of the display.' }), pick('protect', 'Protect', 271, ['OFF', 'ON'], { ...t, control: 'switch', help: 'Dumps are stored in any case.' }), pick('bypass', 'Effects bypass', 426, ['OFF', 'ON'], { ...t, control: 'switch' }),
      pick('scale', 'Scale', 272, ['EQUAL', 'JUSTMaj', 'JUSTMin', 'MEAN C', 'USER 1', 'USER 2'], t));
    for (const u of [1, 2]) for (let i = 0; i < 12; i++) out.push(both(`user${u}n${i}`, NOTES[i], 261 + 12 * u + i, at('tune', `USER ${u}`)));
    const l = programList({ values: [0, ...many(200, (i) => (Math.floor(i / 100) << 8) | (i % 100 + 1))], label: (v) => (v ? `P${String((v >> 8) * 100 + (v & 255) - 1).padStart(3, '0')}` : 'OFF'), slot: (v) => (v ? [v >> 8, (v & 255) - 1] : null) });
    for (let s = 0; s < 4; s++) for (let c = 0; c < 16; c++) { const b = 14 + 48 * s, a = at(`multi${s}`, `Channel ${c + 1}`); out.push({ ...byte(`m${s}c${c}Program`, 'Program', b + 2 * c, { ...a, size: 2, max: 0x164, control: 'list' }), ...l }, pick(`m${s}c${c}Out`, 'Output', b + 32 + c, ['P', '1+2', '3+4', '5+6'], { ...a, help: 'P: as the program says.' })); }
    out.push(byte('map', 'Program map', 297, { ...at('map', 'Program change map'), options: OFF_ON, max: 1, control: 'switch', get: (d) => (d[297] ? 1 : 0), set: (d, v) => { if (!!d[297] !== !!v) d[297] = v ? 1 : 0; }, help: 'On: a program change selects the program of this table.' }));
    const m = programList({ count: 200, label: (v) => `P${String(v).padStart(3, '0')}`, slot: (v) => [Math.floor(v / 100), v % 100] });
    for (let i = 0; i < 128; i++) out.push({ ...byte(`map${i}`, 'Program', 298 + i, { ...at('map', `Change ${i + 1}`), max: 199, control: 'list' }), ...m });
    return out;
  }
  out.push(pick('mode', 'Mode', 0, ['OMNI', 'POLY', 'MULTI'], midi), byte('channel', 'InCh', 1, { ...midi, max: 15, options: CH, control: 'list', help: 'Its messages use this channel. Select the same channel in the editor.' }), byte('outChannel', 'OutCh', 3, { ...midi, max: 15, options: CH, control: 'list' }), pick('overflow', 'Ovf', 2, ['OFF', 'ON'], { ...midi, control: 'switch' }));
  const SET = 'A settings dump always sets it to BOTH. Change it on the unit.';
  for (const [k, label, o] of [['Vol', 'Vol', 6], ['Prog', 'Prog', 7], ['Sus', 'Sustain', 8], ['Press', 'Press', 9], ['PWhl', 'PWhl', 10], ['MWhl', 'MWhl', 11]]) out.push(pick(`rx${k}`, label, o, ['OFF', 'RECV', 'XMIT', 'BOTH'], { ...at('midi', 'Filters'), readOnly: true, help: SET }));
  out.push(pick('rxSysX', 'SysX', 4, ['OFF', 'RECV'], { ...at('midi', 'Filters'), readOnly: true, help: 'Needed by the editor: change it on the unit.' }), pick('rxAllOff', 'AllOff', 12, ['OFF', 'RECV'], at('midi', 'Filters')));
  const t = at('tune', 'Tuning and keys'); out.push(both('coarse', 'Coarse', 13, { ...t, min: -12, max: 12 }), both('fine', 'Fine', 14, t), pick('kbdCurve', 'Kbdcrv', 15, ['SOFT', 'MEDM', 'FIRM'], t), pick('scale', 'Scale', 0x2a5, ['EQUAL', 'JUSTMj', 'JUSTMn', 'MEAN C'], t), both('view', 'View', 0x2a3, { ...t, min: -75, max: 0, help: 'The contrast of the display.' }));
  const e = at('tune', 'Master effects'), l = programList({ count: 100 }); out.push(pick('fxMode', 'Mode', 0x15, ['PROGRAM', 'MASTER', 'SEQUENCE', 'AUTO', 'BYPASS'], e), { ...byte('fxMaster', 'Program', 0x14, { ...e, control: 'list', help: 'Its effects are used with MASTER.' }), ...l });
  const p = at('tune', 'Pedals'); for (const n of [0, 1, 2]) out.push(pick(`foot${n + 1}`, `Ft${n + 1}`, 0x2a6 + n, words('OFF/SUSTN/+EDIT/-EDIT/+PROG/-PROG/PLAY/RECRD/PAUSE'), { ...p, keepNext: true }), pick(`pole${n + 1}`, `P${n + 1}`, 0x2a9 + n, ['+', '-'], p));
  out.push(pick('pedal', 'Pedal', 0x2ac, ['VOLUME', 'XCTRL', 'MODSRC'], p), byte('pedalCC', 'Ctrl#', 0x2ad, { ...p, min: 1, max: 120, control: 'cc' }));
  out.push(byte('multi', 'Multi', 0x1a, { ...at('multi0', 'Multi in use'), max: 9, options: many(10, (i) => [i, String(i)]), control: 'list' }));
  const m = programList({ values: [255, ...many(100, (i) => i)], label: (v) => (v === 255 ? 'OFF' : String(v).padStart(2, '0')), slot: (v) => (v === 255 ? null : [0, v]) });
  for (let s = 0; s < 10; s++) for (let c = 0; c < 16; c++) { const b = 0x1c + 32 * s, a = at(`multi${s}`, `Channel ${c + 1}`); out.push({ ...byte(`m${s}c${c}Program`, 'Program', b + c, { ...a, max: 255, control: 'list' }), ...m }, byte(`m${s}c${c}Vol`, 'Vol', b + 16 + c, { ...a, max: 127 })); }
  out.push(byte('map', 'Program map', 0x1a0, { ...at('map', 'Program change map'), size: 2, options: OFF_ON, max: 1, control: 'switch', get: (d) => (d[0x1a0] | d[0x1a1] ? 1 : 0), set: (d, v) => { if (!!(d[0x1a0] | d[0x1a1]) !== !!v) { d[0x1a0] = 0; d[0x1a1] = v ? 1 : 0; } }, help: 'On: a program change selects the program of this table.' }));
  for (let i = 0; i < 128; i++) out.push({ ...byte(`map${i}`, 'Program', 0x1a2 + 2 * i, { ...at('map', `Change ${i + 1}`), size: 2, control: 'list' }), ...l });
  return out;
}
export const globalSections = (M) => [{ key: 'midi', label: 'MIDI' }, { key: 'tune', label: M.v3 ? 'Tuning' : 'Tuning, pedals, effects' }, ...many(M.v3 ? 4 : 10, (s) => ({ key: `multi${s}`, label: M.v3 ? `MULTI${s + 1}` : `Multi ${s}`, rows: { match: /^Channel \d/, title: M.v3 ? `MULTI${s + 1}` : `Multi ${s}`, head: 'Channel' } })), { key: 'map', label: 'Program map', rows: { match: /^Change \d/, title: 'Program changes', head: 'Change' } }];
