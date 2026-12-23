// The phase-distortion tone of the Casio CZ synthesizers (CZ-101 / CZ-1000; the CZ-5000, CZ-1 and CZ-230S build on the
// same 128 bytes): the bytes, the parameters of the panel, the graph data and the translator.
//
// Everything here was read from the CZ-101 OS (Version II) by running it: every byte value was put in the edit buffer
// and the display read back (tests/casio-cz101-emu.test.js repeats it), every panel control was turned from end to end
// and the bytes it wrote recorded. docs/devices/casio-cz101.md holds the byte map.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';

export const TONE_SIZE = 128;
/** The bytes whose high four bits the CZ-1 uses for its line level and velocity settings; clear on the others. */
export const CZ1_BYTES = [16, 20, 37, 54, 73, 77, 94, 111];
/** The 128 bytes as the CZ-101 has them: without the CZ-1's level and velocity (the CZ-1 sends them so itself). */
export function plainTone(d) { const x = Uint8Array.from(d.subarray(0, TONE_SIZE)); for (const i of CZ1_BYTES) x[i] &= 15; return x; }
const clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
const ord = (n) => String(n).padStart(2, '0');

// ------------------------------------------------------------------ value tables (panel number -> byte)
/** Detune FINE 0-60: byte 2 holds it in 256ths of a semitone, a step left out at 16, 31 and 46. */
export const fineByte = (v) => 4 * (v + (v >= 16 ? 1 : 0) + (v >= 31 ? 1 : 0) + (v >= 46 ? 1 : 0));
const FINE = Array.from({ length: 61 }, (_, v) => fineByte(v));
export const fineOf = (b) => { let v = 0; while (v < 60 && FINE[v + 1] <= b) v++; return v; };
/** The vibrato numbers are kept twice: the panel number, and a 16-bit word (low byte first) the sound engine uses. The
 *  words grow like a floating-point number: about 32 steps of 1, then 16 each of 2, 4, 8, 16 and 32. */
const steps = (v) => { let w = 0; for (let k = 1; k <= v; k++) w += k < 32 ? 1 : 2 ** Math.floor((k - 16) / 16); return w; };
export const delayWord = (v) => steps(v);
export const rateWord = (v) => { let w = 1; for (let k = 1; k <= v; k++) w += k < 31 ? 1 : 2 ** Math.floor((k - 15) / 16); return 0x20 * w; };
export const depthWord = (v) => (v >= 99 ? 0x300 : steps(v + 1));
/** Key follow 0-9: the number and the byte the engine uses. */
export const DCA_FOLLOW = [0x00, 0x08, 0x11, 0x1a, 0x24, 0x2f, 0x3a, 0x45, 0x52, 0x5f];
export const DCW_FOLLOW = [0x00, 0x1f, 0x2c, 0x39, 0x46, 0x53, 0x60, 0x6e, 0x92, 0xff];

/** Envelope rates and levels 0-99 -> 7 bits (bit 7 is a flag in both). `off` / `span`: the rate's range. */
const RATE = { dca: [0, 119], dcw: [8, 119], dco: [0, 127] };
export const rateByte = (kind, v) => RATE[kind][0] + Math.floor((RATE[kind][1] * v) / 99);
export const levelByte = (kind, v) => (kind === 'dcw' ? Math.floor((127 * v) / 99) : kind === 'dca' ? (v ? v + 28 : 0) : v > 63 ? v + 4 : v);
const nearest = (f) => { const t = Array.from({ length: 100 }, (_, v) => f(v)); return (b) => { let best = 0; for (let v = 1; v < 100; v++) if (Math.abs(t[v] - b) <= Math.abs(t[best] - b)) best = v; return t[best] === b ? t.indexOf(b) : best; }; };
const RATE_OF = Object.fromEntries(Object.keys(RATE).map((k) => [k, nearest((v) => rateByte(k, v))]));
const LEVEL_OF = Object.fromEntries(Object.keys(RATE).map((k) => [k, nearest((v) => levelByte(k, v))]));
export const rateOf = (kind, b) => RATE_OF[kind](b & 0x7f);
export const levelOf = (kind, b) => LEVEL_OF[kind](b & 0x7f);

// ------------------------------------------------------------------ waves
// The first wave is bits 7-5 of the wave byte, the second bits 4-2 (bit 1: there is one); waves 6-8 are the engine's
// wave 6 with one of three windows, bits 7-6 of the next byte, which both waves share.
export const WAVES = [[1, '1 Sawtooth'], [2, '2 Square'], [3, '3 Pulse'], [4, '4 Double sine'], [5, '5 Saw pulse'], [6, '6 Resonance I (saw)'], [7, '7 Resonance II (triangle)'], [8, '8 Resonance III (trapezoid)']];
const CODE = [0, 0, 1, 2, 4, 5, 6, 6, 6];
const waveOf = (code, win) => (code >= 6 ? (win ? 5 + win : 6) : code === 3 ? 1 : CODE.indexOf(code, 1));
export const firstWave = (d, o) => waveOf(d[o] >> 5, d[o + 1] >> 6);
export const secondWave = (d, o) => { if (!(d[o] & 2)) return 0; const c = (d[o] >> 2) & 7; return c === 7 ? 1 : waveOf(c, d[o + 1] >> 6); };
function setWaves(d, o, first, second) {
  d[o] = (CODE[first] << 5) | (second ? (CODE[second] << 2) | 2 : 0) | (d[o] & 1);
  const win = first > 5 ? first - 5 : second > 5 ? second - 5 : 0;
  d[o + 1] = (d[o + 1] & 0x3f) | (win << 6);
}

// ------------------------------------------------------------------ envelopes
// 17 bytes: the end step (0-7), then rate and level of the eight steps. Rate bit 7: the step goes down (always set on the
// end step; the CZ-1 leaves it as it was there, and sounds the same either way), kept by the OS; level bit 7: the sustain step. The end step always goes to 0 whatever its level byte holds.
export const LINES = [{ n: 1, wave: 14, dcaKey: 16, dcwKey: 18, dca: 20, dcw: 37, dco: 54 }, { n: 2, wave: 71, dcaKey: 73, dcwKey: 75, dca: 77, dcw: 94, dco: 111 }];
// On the CZ-1 the high four bits of the end step and DCA key follow bytes hold the velocity and level settings.
const endOf = (d, o) => d[o] & 7;
/** The step held while the key is down (1-7), 0 for none. */
export function sustainOf(d, o) { for (let i = 0; i < endOf(d, o); i++) if (d[o + 2 + 2 * i] & 0x80) return i + 1; return 0; }
/** The direction flags, as every factory tone has them. */
export function fixDirections(d, o) {
  const end = endOf(d, o);
  let prev = 0;
  for (let i = 0; i <= end; i++) {
    const level = d[o + 2 + 2 * i] & 0x7f;
    const down = i === end || level < prev;
    d[o + 1 + 2 * i] = (d[o + 1 + 2 * i] & 0x7f) | (down ? 0x80 : 0);
    prev = level;
  }
}

const num = (min, max) => ({ min, max, format: ord });
function envelopeParams(kind, name, o, line, group) {
  const k = `${kind}${line}`;
  const ps = [
    { key: `${k}End`, label: 'End step', options: Array.from({ length: 8 }, (_, i) => [i, String(i + 1)]), relayout: true, get: (d) => endOf(d, o), set: (d, v) => { d[o] = (d[o] & 0xf0) | v; fixDirections(d, o); },
      help: 'The last step: it runs after the key is released, always to level 0.' },
    { key: `${k}Sus`, label: 'Sustain step', options: Array.from({ length: 8 }, (_, i) => [i, i ? String(i) : 'None']),
      dynamic: (d) => ({ options: Array.from({ length: endOf(d, o) + 1 }, (_, i) => [i, i ? String(i) : 'None']) }),
      get: (d) => sustainOf(d, o), set: (d, v) => { for (let i = 0; i < 8; i++) d[o + 2 + 2 * i] = (d[o + 2 + 2 * i] & 0x7f) | (i + 1 === v && v <= endOf(d, o) ? 0x80 : 0); },
      help: 'The level of this step is held while the key is down. None: the envelope runs to its end.' },
  ];
  for (let i = 0; i < 8; i++) {
    ps.push({ key: `${k}R${i + 1}`, label: `Rate ${i + 1}`, ...num(0, 99), dynamic: (d) => ({ hidden: i > endOf(d, o) }),
      get: (d) => rateOf(kind, d[o + 1 + 2 * i]), set: (d, v) => { d[o + 1 + 2 * i] = (d[o + 1 + 2 * i] & 0x80) | rateByte(kind, v); }, help: `${name} envelope, step ${i + 1}: 99 is the fastest.` });
    ps.push({ key: `${k}L${i + 1}`, label: `Level ${i + 1}`, ...num(0, 99), dynamic: (d) => ({ hidden: i >= endOf(d, o) }),
      get: (d) => levelOf(kind, d[o + 2 + 2 * i]), set: (d, v) => { d[o + 2 + 2 * i] = (d[o + 2 + 2 * i] & 0x80) | levelByte(kind, v); fixDirections(d, o); },
      help: `${name} envelope, the level step ${i + 1} goes to.${kind === 'dco' ? ' 0-63: up to about 4 semitones; 64-99: 8 to 78 semitones, 2 at a time.' : ''}` });
  }
  return ps.map((p) => ({ ...p, group }));
}

/** The graph of an envelope: its steps up to the end step, which goes to 0. */
const envelopeSpec = (k, o) => (ps, d) => {
  const end = endOf(d, o);
  const n = Array.from({ length: end + 1 }, (_, i) => i + 1);
  const sus = sustainOf(d, o);
  return { rates: n.map((i) => `${k}R${i}`), levels: n.map((i) => (i > end ? 0 : `${k}L${i}`)), start: 0, ...(sus ? { sustain: sus - 1 } : {}) };
};

export const GROUPS = {
  common: ['Lines', 'Modulation', 'Detune', 'Vibrato'],
  line: (n) => [`DCO ${n} wave`, `DCO ${n} pitch envelope`, `DCW ${n} envelope`, `DCA ${n} envelope`],
};
const at = (section, group) => (p) => ({ section, group, offset: 0, size: 1, sendKey: 'tone', ...p });

export const LINE_SELECT = [[0, '1'], [1, '2'], [2, "1+1'"], [3, "1+2'"]];
const VIB_WAVES = [[1, '1 Triangle'], [2, '2 Saw up'], [3, '3 Saw down'], [4, '4 Square']];
const VIB_CODE = [0, 0x08, 0x04, 0x20, 0x02];
/** Bits as the OS tests them: 02 first, then 04, then 20, else wave 1. */
export const vibWaveOf = (b) => (b & 0x02 ? 4 : b & 0x04 ? 2 : b & 0x20 ? 3 : 1);
const pct = (b) => { let v = b; while (v > 99) v -= 100; return v; };
const word = (d, o, w) => { d[o] = w & 0xff; d[o + 1] = w >> 8; };

export const TONE_PARAMS = [
  ...[
    { key: 'line', label: 'Line Select', options: LINE_SELECT, get: (d) => d[0] & 3, set: (d, v) => { d[0] = (d[0] & ~3) | v; }, help: "Which lines sound: 1 or 2 alone (8 notes), or two together (4 notes). 1' and 2' are the detuned copies: 1+1' is line 1 twice, 1+2' both lines." },
    { key: 'octave', label: 'Octave', options: [[-1, '-1'], [0, '0'], [1, '+1']], get: (d) => (d[0] & 8 ? -1 : d[0] & 4 ? 1 : 0), set: (d, v) => { d[0] = (d[0] & ~0x0c) | (v < 0 ? 8 : v > 0 ? 4 : 0); } },
  ].map(at('common', 'Lines')),
  ...[
    { key: 'mod', label: 'Ring / Noise', options: [[0, 'Off'], [1, 'Ring'], [2, 'Noise']], get: (d) => (d[15] & 0x20 ? 1 : d[15] & 0x18 ? 2 : 0), set: (d, v) => { d[15] = (d[15] & 0xc7) | [0, 0x20, 0x18][v]; },
      help: "The RING and NOISE buttons: ring modulation of the two lines, or noise on the pitch. Heard with 1+1' and 1+2'." },
  ].map(at('common', 'Modulation')),
  ...[
    { key: 'detSign', label: 'Direction', options: [[0, '+'], [1, '-']], get: (d) => d[1] & 1, set: (d, v) => { d[1] = v; } },
    { key: 'detOct', label: 'Octave', options: [[0, '0'], [1, '1'], [2, '2'], [3, '3']], get: (d) => Math.min(3, Math.floor(d[3] / 12)), set: (d, v) => { d[3] = v * 12 + (d[3] % 12); } },
    { key: 'detNote', label: 'Note', options: Array.from({ length: 12 }, (_, i) => [i, ord(i)]), get: (d) => d[3] % 12, set: (d, v) => { d[3] = 12 * Math.floor(d[3] / 12) + v; }, help: 'Semitones.' },
    { key: 'detFine', label: 'Fine', ...num(0, 60), get: (d) => fineOf(d[2]), set: (d, v) => { d[2] = fineByte(v); }, help: 'Sixtieths of a semitone.' },
  ].map(at('common', 'Detune')),
  ...[
    { key: 'vibWave', label: 'Wave', options: VIB_WAVES, get: (d) => vibWaveOf(d[4]), set: (d, v) => { d[4] = VIB_CODE[v]; } },
    { key: 'vibDelay', label: 'Delay', ...num(0, 99), get: (d) => pct(d[5]), set: (d, v) => { d[5] = v; word(d, 6, delayWord(v)); } },
    { key: 'vibRate', label: 'Rate', ...num(0, 99), get: (d) => pct(d[8]), set: (d, v) => { d[8] = v; word(d, 9, rateWord(v)); } },
    { key: 'vibDepth', label: 'Depth', ...num(0, 99), get: (d) => pct(d[11]), set: (d, v) => { d[11] = v; word(d, 12, depthWord(v)); } },
  ].map(at('common', 'Vibrato')),
  ...LINES.flatMap((L) => {
    const [wave, dco, dcw, dca] = GROUPS.line(L.n);
    const s = `line${L.n}`;
    const first = (d) => firstWave(d, L.wave);
    const second = (d) => secondWave(d, L.wave);
    return [
      ...[
        { key: `wave${L.n}a`, label: 'First', options: WAVES, dynamic: (d) => ({ options: second(d) > 5 ? WAVES.filter(([v]) => v < 6 || v === first(d)) : WAVES }), get: first, set: (d, v) => setWaves(d, L.wave, v, second(d)),
          help: 'The first cycle\'s wave. As on the unit, only one of the two waves can be a resonance wave (6-8).' },
        { key: `wave${L.n}b`, label: 'Second', options: [[0, '0 None'], ...WAVES], dynamic: (d) => ({ options: [[0, '0 None'], ...(first(d) > 5 ? WAVES.filter(([v]) => v < 6 || v === second(d)) : WAVES)] }), get: second, set: (d, v) => setWaves(d, L.wave, first(d), v),
          help: 'Every other cycle plays this wave (an octave lower with the first). None: the first wave alone.' },
      ].map(at(s, wave)),
      ...envelopeParams('dco', 'Pitch', L.dco, L.n, dco).map(at(s, dco)),
      ...[{ key: `dcwKey${L.n}`, label: 'Key follow', options: Array.from({ length: 10 }, (_, i) => [i, String(i)]), get: (d) => Math.min(9, d[L.dcwKey] & 15), set: (d, v) => { d[L.dcwKey] = v; d[L.dcwKey + 1] = DCW_FOLLOW[v]; }, help: 'Higher notes get duller, as with a filter: 9 the most.' }].map(at(s, dcw)),
      ...envelopeParams('dcw', 'Wave', L.dcw, L.n, dcw).map(at(s, dcw)),
      ...[{ key: `dcaKey${L.n}`, label: 'Key follow', options: Array.from({ length: 10 }, (_, i) => [i, String(i)]), get: (d) => Math.min(9, d[L.dcaKey] & 15), set: (d, v) => { d[L.dcaKey] = (d[L.dcaKey] & 0xf0) | v; d[L.dcaKey + 1] = DCA_FOLLOW[v]; }, help: 'Higher notes run through the envelope faster: 9 the most.' }].map(at(s, dca)),
      ...envelopeParams('dca', 'Amp', L.dca, L.n, dca).map(at(s, dca)),
    ];
  }),
];
export const BY_KEY = new Map(TONE_PARAMS.map((p) => [p.key, p]));

export const TONE_SECTIONS = [{ key: 'common', label: 'Common' }, { key: 'line1', label: 'Line 1' }, { key: 'line2', label: 'Line 2' }];
const stepRow = (k, follow = []) => [{ label: '', keys: [`${k}End`, `${k}Sus`, ...follow] }, { label: 'Rate', keys: Array.from({ length: 8 }, (_, i) => `${k}R${i + 1}`) }, { label: 'Level', keys: Array.from({ length: 8 }, (_, i) => `${k}L${i + 1}`) }];
export const TONE_LAYOUT = [
  ...GROUPS.common.map((group) => ({ group })),
  ...LINES.flatMap((L) => {
    const [wave, dco, dcw, dca] = GROUPS.line(L.n);
    return [{ group: wave }, { group: dcw, rows: stepRow(`dcw${L.n}`, [`dcwKey${L.n}`]), wide: true }, { group: dca, rows: stepRow(`dca${L.n}`, [`dcaKey${L.n}`]), wide: true }, { group: dco, rows: stepRow(`dco${L.n}`), wide: true }];
  }),
];
export const TONE_GROUPINFO = Object.fromEntries([
  ['Detune', { note: "Tunes the second line (1' or 2')." }],
  ['Vibrato', { note: 'Heard while the VIBRATO button (or the mod wheel, CC 1) is on.' }],
  ...LINES.flatMap((L) => {
    const [, dco, dcw, dca] = GROUPS.line(L.n);
    return [[dco, { envelope: envelopeSpec(`dco${L.n}`, L.dco) }], [dcw, { envelope: envelopeSpec(`dcw${L.n}`, L.dcw), note: 'The brightness: at 0 every wave is a sine.' }], [dca, { envelope: envelopeSpec(`dca${L.n}`, L.dca) }]];
  }),
]);

/** Write the steps of an envelope: [[rate, level], ...], the last one the end; sustain 1-7 or 0. */
export function setEnvelope(d, k, list, sustain = 0) {
  const set = (key, v) => BY_KEY.get(`${k}${key}`).set(d, clamp(v, 0, 99));
  BY_KEY.get(`${k}End`).set(d, list.length - 1);
  list.forEach(([r, l], i) => { set(`R${i + 1}`, r); set(`L${i + 1}`, i === list.length - 1 ? 0 : l); });
  BY_KEY.get(`${k}Sus`).set(d, sustain);
}
/** A plain tone: line 1, a sawtooth at full brightness, held while the key is down. The unused steps hold what the
 *  factory tones hold there. */
export function initTone() {
  const d = new Uint8Array(TONE_SIZE);
  const put = (key, v) => BY_KEY.get(key).set(d, v);
  put('vibWave', 1); put('vibDelay', 0); put('vibRate', 50); put('vibDepth', 10);
  for (const L of LINES) {
    put(`wave${L.n}a`, 1);
    put(`dcwKey${L.n}`, 0); put(`dcaKey${L.n}`, 0);
    for (const [kind, o] of [['dca', L.dca], ['dcw', L.dcw], ['dco', L.dco]]) for (let i = 0; i < 8; i++) d[o + 1 + 2 * i] = rateByte(kind, 50);
    setEnvelope(d, `dcw${L.n}`, [[99, 99], [70, 0]], 1);
    setEnvelope(d, `dca${L.n}`, [[99, 99], [70, 0]], 1);
    setEnvelope(d, `dco${L.n}`, [[0, 0]], 0);
  }
  return d;
}

// ------------------------------------------------------------------ translator (family "casio-cz")
export const FAMILY = 'casio-cz';
const r3 = (x) => Math.round(x * 1000) / 1000;
const COMMON_WAVE = [null, 'saw', 'square', 'pulse', 'sine', 'saw', 'saw', 'triangle', 'triangle'];
/** An ADSR read from an envelope's steps: up to its highest step, on to the sustain step, then to the end. */
export function adsrOf(d, k) {
  const g = (key) => BY_KEY.get(`${k}${key}`).get(d);
  const end = g('End');
  const sus = g('Sus');
  const L = Array.from({ length: end + 1 }, (_, i) => (i === end ? 0 : g(`L${i + 1}`)));
  const time = (a, b) => { let t = 0; for (let i = a; i <= b; i++) t = Math.max(t, 1 - g(`R${i + 1}`) / 99); return r3(t); };
  const last = sus ? sus - 1 : end;
  let peak = 0;
  for (let i = 1; i <= last; i++) if (L[i] > L[peak]) peak = i;
  return { peak: r3(L[peak] / 99), env: { attack: time(0, peak), decay: peak < last ? time(peak + 1, last) : 0, sustain: r3((sus ? L[last] : 0) / 99), release: sus ? time(sus, end) : time(end, end) } };
}
const linesOf = (d) => [[0], [1], [0, 0], [0, 1]][d[0] & 3];

export function toneToCommon(d) {
  const g = (key) => BY_KEY.get(key).get(d);
  const lines = linesOf(d);
  const main = LINES[lines[0]];
  const sign = g('detSign') ? -1 : 1;
  const osc = lines.flatMap((i, n) => {
    const L = LINES[i];
    const tune = n ? { coarse: sign * d[3], fine: r3(sign * (d[2] / 256) * 100) } : { coarse: 0, fine: 0 };
    const b = g(`wave${L.n}b`);
    return [{ wave: COMMON_WAVE[g(`wave${L.n}a`)], ...tune, level: 1 }, ...(b ? [{ wave: COMMON_WAVE[b], ...tune, coarse: tune.coarse - 12, level: 0.5 }] : [])];
  });
  const mod = g('mod');
  if (mod === 2 && lines.length > 1) osc.push({ wave: 'noise', level: 0.5 });
  const w = adsrOf(d, `dcw${main.n}`);
  const a = adsrOf(d, `dca${main.n}`);
  const reso = Math.max(g(`wave${main.n}a`), g(`wave${main.n}b`)) > 5;
  const pitch = adsrOf(d, `dco${main.n}`);
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: 'poly', octave: g('octave') },
    osc, ...(mod === 1 && lines.length > 1 ? { mix: { ring: 1 } } : {}),
    pitch: { lfo1: r3(g('vibDepth') / 99), ...(pitch.peak ? { envDepth: pitch.peak, env: { attack: pitch.env.attack, decay: pitch.env.decay } } : {}) },
    filter: { type: 'lpf', cutoff: w.env.sustain, resonance: reso ? 0.7 : 0, keyTrack: r3(1 - g(`dcwKey${main.n}`) / 9), envDepth: r3(w.peak - w.env.sustain), env: { ...w.env, sustain: 0 } },
    amp: { level: a.peak, env: { ...a.env, sustain: a.peak ? r3(Math.min(1, a.env.sustain / a.peak)) : 0 } },
    lfo: [{ wave: ['triangle', 'saw', 'saw', 'square'][g('vibWave') - 1], rate: r3(g('vibRate') / 99), fade: r3(g('vibDelay') / 99) }],
    extra: { family: FAMILY, model: FAMILY, tone: toBase64(d), match: hashBytes(d) },
  };
}

const rateFrom = (t, fallback) => clamp(99 * (1 - Math.max(0, Math.min(1, Number.isFinite(t) ? t : fallback))), 0, 99);
export function toneFromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.tone) { d.set(plainTone(fromBase64(c.extra.tone))); r.mapped.push('the whole tone (same family)'); return { data: d, report: r }; }
  const put = (key, v) => { const p = BY_KEY.get(key); p.set(d, v); };
  const all = (c.osc || []).filter((o) => o && o.on !== false && o.level !== 0);
  const noise = all.some((o) => o.wave === 'noise');
  const oscs = all.filter((o) => o.wave !== 'noise');
  const waveFor = (o) => {
    if (/^saw/.test(o.wave || '')) return 1;
    if (o.wave === 'supersaw') { r.approximated.push('supersaw -> two detuned sawtooths'); return 1; }
    if (o.wave === 'square') return 2;
    if (o.wave === 'pulse') { const w = o.pulseWidth ?? 0.5; return Math.abs(w - 0.5) < 0.15 ? 2 : 3; }
    if (o.wave === 'triangle' || o.wave === 'sine') { r.approximated.push(`${o.wave} -> a square wave with the brightness turned down`); return 2; }
    r.approximated.push(`${o.wave || 'unknown wave'} -> sawtooth`);
    return 1;
  };
  const soft = oscs.length > 0 && oscs.every((o) => o.wave === 'sine' || o.wave === 'triangle');
  const f = c.filter || {};
  const reso = f.type !== 'hpf' && (f.resonance ?? 0) > 0.6;
  if (oscs.length) {
    const [o1, o2] = oscs;
    const w1 = waveFor(o1);
    put('wave1b', 0);
    put('wave1a', reso ? 6 : w1);
    put('wave2b', 0);
    put('wave2a', o2 ? waveFor(o2) : w1);
    const wide = o1.wave === 'supersaw';
    put('line', o2 ? 3 : wide || noise ? 2 : 0);
    const cents = o2 ? ((Number(o2.coarse) || 0) - (Number(o1.coarse) || 0)) * 100 + ((o2.fine ?? 0) - (o1.fine ?? 0)) : wide ? 12 : 0;
    const semis = Math.min(47, Math.floor(Math.abs(cents) / 100));
    put('detSign', cents < 0 ? 1 : 0); d[3] = semis; put('detFine', clamp(fineOf(Math.min(255, Math.round(((Math.abs(cents) % 100) / 100) * 256))), 0, 60));
    r.mapped.push(o2 ? 'two oscillators, detuned' : 'one oscillator');
    if (oscs.length > 2) r.dropped.push(`oscillators 3-${oscs.length} (two lines)`);
    if (reso) r.approximated.push('resonance -> a resonance wave');
  }
  put('mod', c.mix?.ring > 0 ? 1 : noise ? 2 : 0);
  if (c.mix?.ring > 0) r.mapped.push('ring modulation');
  if (noise) r.approximated.push('noise -> noise on the second line\'s pitch');
  if (c.filter || soft) {
    const cut = f.type === 'hpf' ? 1 : f.cutoff ?? 1;
    if (f.type && f.type !== 'lpf') r.approximated.push(`${f.type} filter -> brightness (DCW)`); else r.approximated.push('filter -> brightness (DCW)');
    const top = clamp(99 * Math.min(soft ? 0.25 : 1, Math.max(0, cut + Math.max(0, f.envDepth ?? 0))), 0, 99);
    const e = f.env || {};
    const hold = clamp(99 * Math.min(soft ? 0.25 : 1, Math.max(0, cut + (f.envDepth ?? 0) * (e.sustain ?? 1))), 0, 99);
    for (const n of [1, 2]) { setEnvelope(d, `dcw${n}`, [[rateFrom(e.attack, 0), top], [rateFrom(e.decay, 0), hold], [rateFrom(e.release, 0.3), 0]], 2); if (f.keyTrack != null) put(`dcwKey${n}`, clamp(9 * (1 - Math.min(1, Math.max(0, f.keyTrack))), 0, 9)); }
  }
  const a = c.amp || {};
  if (a.env || a.level != null) {
    const e = a.env || {};
    const top = clamp(99 * (a.level ?? 1), 0, 99);
    for (const n of [1, 2]) setEnvelope(d, `dca${n}`, [[rateFrom(e.attack, 0), top], [rateFrom(e.decay, 0), clamp(top * (e.sustain ?? 1), 0, 99)], [rateFrom(e.release, 0.3), 0]], 2);
    r.mapped.push('amp envelope', 'level');
  }
  const [l] = c.lfo || [];
  if (l) {
    if (Number.isFinite(l.rate)) { put('vibRate', clamp(99 * l.rate, 0, 99)); r.mapped.push('LFO rate (vibrato)'); }
    if (Number.isFinite(l.fade)) put('vibDelay', clamp(99 * l.fade, 0, 99));
    if (l.wave) put('vibWave', /square|pulse/.test(l.wave) ? 4 : /saw/.test(l.wave) ? 2 : 1);
  }
  if (Number.isFinite(c.pitch?.lfo1)) { put('vibDepth', clamp(99 * Math.abs(c.pitch.lfo1), 0, 99)); r.mapped.push('vibrato depth (the VIBRATO button switches it)'); }
  if (Number.isFinite(c.voice?.octave)) { put('octave', clamp(c.voice.octave, -1, 1)); r.mapped.push('octave'); }
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push(`${c.voice.mode} mode (Solo is a setting of the unit, not of a tone)`);
  if (c.effects && Object.values(c.effects).some((x) => x?.level)) r.dropped.push('effects (none in a tone)');
  return { data: d, report: tidy(r) };
}
