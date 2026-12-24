// Yamaha V50: parameters outside the 4-operator voice, with the words of the unit's own screens: the 32 effects, the
// performance (eight instruments and its effect), the settings (RAM 2280h-22BFh), the program change table, the song setup
// and the rhythm machine. Values and limits read from the V1.03 program and its screens in the emulator
// (tools/yamaha/check_v50.mjs); docs/devices/yamaha-v50.md.

import { PRESET_VOICES, PRESET_PERFORMANCES } from './yamaha-v50-presets.js';
import { INSTRUMENTS, NOTE0 } from './yamaha-v50-rhythm.js';

export const opts = (l, from = 0) => l.map((t, i) => [i + from, t]);
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NAMES[n % 12]}${Math.floor(n / 12) - 2}`;
const NOTES = Array.from({ length: 128 }, (_, n) => [n, noteName(n)]);
export const signed = (v) => `${v > 0 ? '+' : ''}${v}`;
export const two = (n) => String(n).padStart(2, '0');
const OFFON = opts(['off', 'on']);
const chans = (last) => [...Array.from({ length: 16 }, (_, c) => [c, String(c + 1)]), [16, last]];
const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i));
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));

// ------------------------------------------------------------------ the 32 effects (program ROM IC712, 8D60h and on)
const TIME = ['0.3', '0.4', '0.5', '0.6', '0.7', '0.8', '0.9', '1.0', '1.1', '1.2', '1.3', '1.4', '1.5', '1.6', '1.7', '1.8', '1.9', '2.0', '2.2', '2.4', '2.6', '2.8', '3.0', '3.2', '3.4', '3.6', '3.8', '4.0', '4.5', '5.0', '5.5', '6.0', '6.5', '7.0', '8.0', '9.0', '10.0'].map((x) => `${x} sec`);
const LPF = [...['1.25', '1.6', '2.0', '2.5', '3.15', '4.0', '5.0', '6.0', '7.0', '8.0', '9.0', '10.0', '11.0', '12.0'].map((x) => `${x} kHz`), 'thru'];
const HPF = ['thru', ...[160, 250, 315, 400, 500, 630, 800, 1000].map((x) => `${x} Hz`)];
const step = (n, by, dec = 0) => ['0.1 ms', ...seq(n - 1, (i) => `${((i + 1) * by).toFixed(dec)} ms`)];
const TABLES = {
  T: TIME, L: LPF, H: HPF, D: step(51, 1), M: step(76, 4), S: step(39, 4), F: step(101, 0.5, 1),
  G: seq(100, (i) => `${i}%`), P: seq(101, (i) => `${i}%`), Z: seq(28, (i) => ((i + 5) / 10).toFixed(1)),
  Q: seq(13, (i) => `${signed(2 * i - 12)} dB`), B: seq(13, String),
};
const REV = 'Time:T LPF:L Delay:D', GATE = 'Size:Z LPF:L Delay:D', FBG = 'Size:Z LPF:L FB Gain:G', T1 = 'Bril:B Delay:M FB Gain:G';
/** [name, the three parameters and their value tables, the values the V50 sets when the effect is chosen]. */
export const EFFECTS = [
  ['off', '', [0, 0, 0]],
  ['Reverb Hall', REV, [20, 4, 29]], ['Reverb Room', REV, [12, 4, 20]], ['Reverb Plate', REV, [15, 5, 10]],
  ['Delay', 'Time:M FB Delay:M FB Gain:G', [25, 25, 20]], ['Delay L/R', 'Lch Dly:M Rch Dly:M FB Gain:G', [32, 64, 0]],
  ['Stereo Echo', 'Lch Dly:S Rch Dly:S FB Gain:G', [30, 32, 36]], ['Distortion Rev.', 'Time:T Dist.:P Reverb:P', [20, 100, 50]],
  ['Distortion Echo', 'Time:M FB Gain:G Dist.:P', [75, 32, 100]], ['Gate Reverb', GATE, [21, 13, 20]], ['Reverse Gate', GATE, [21, 13, 20]],
  ['Early Ref', GATE, [19, 13, 20]], ['Tone Control 1', 'Low:Q Middle:Q High:Q', [7, 6, 5]],
  ['Delay & Reverb', 'RevTime:T Delay:S FB Gain:G', [16, 38, 70]], ['Delay L/R & Rev.', 'RevTime:T Lch Dly:S Rch Dly:S', [12, 19, 38]],
  ['Dist. & Delay', 'Time:M FB Gain:G Dist.:P', [75, 0, 100]], ['Church', REV, [24, 6, 48]], ['Club', REV, [15, 8, 20]], ['Stage', REV, [19, 5, 10]],
  ['Bath Room', REV, [12, 11, 16]], ['Metal', REV, [19, 14, 10]], ['Tunnel', 'RevTime:T Delay:M FB Gain:G', [0, 38, 70]],
  ['Doubler 1', 'DlyTime:F HPF:H LPF:L', [20, 0, 6]], ['Doubler 2', 'Lch Dly:F Rch Dly:F LPF:L', [32, 64, 6]],
  ['Feed Back Gate', FBG, [21, 13, 48]], ['F. Back Reverse', FBG, [21, 13, 48]], ['Feed Back E/R', FBG, [19, 13, 48]],
  ['Delay & Tone1', T1, [8, 38, 0]], ['Dly L/R & Tone1', T1, [8, 74, 48]], ['Tone Control 2', 'HPF:H Middle:Q LPF:L', [1, 6, 12]],
  ['Delay & Tone2', T1, [1, 50, 48]], ['Dly L/R & Tone2', T1, [2, 50, 48]], ['Distortion', 'Dist.:P HPF:H LPF:L', [100, 0, 7]],
].map(([name, p, def]) => ({ name, def, params: p ? p.split(/(?<=:[A-Z]) /).map((x) => { const [label, t] = x.split(':'); return { label, values: TABLES[t] }; }) : [] }));
/** What the effect does, for the shared model. */
export const effectKind = (n) => (n === 0 ? null : [12, 22, 23, 29, 32].includes(n) ? 'other' : [4, 5, 6, 8, 15, 27, 28, 30, 31].includes(n) ? 'delay' : 'reverb');
/** A new effect with the values the V50 gives it. */
export function setEffect(d, at, v) { if (d[at] !== v) { d[at] = v; d.set(EFFECTS[v].def, at + 4); } }
/** The seven effect bytes at `at`: number, balance, output level, stereo mix, three parameters. */
export function effectParams(at, prefix, section) {
  const g = 'Effect';
  const used = (d) => d[at] > 0;
  return [
    { key: `${prefix}_no`, label: 'Select', offset: at, min: 0, max: 32, group: g, section, relayout: true, options: EFFECTS.map((e, i) => [i, i ? `${i}: ${e.name}` : 'off']), set: (d, v) => setEffect(d, at, v), help: 'A new effect starts with its own values, as on the unit.' },
    { key: `${prefix}_bal`, label: 'Balance', offset: at + 1, min: 0, max: 99, group: g, section, format: (v) => `${v}%`, dynamic: (d) => ({ hidden: !used(d) }) },
    { key: `${prefix}_out`, label: 'OutLevel', offset: at + 2, min: 0, max: 100, group: g, section, format: (v) => `${v}%`, dynamic: (d) => ({ hidden: !used(d) }) },
    { key: `${prefix}_mix`, label: 'StereoMix', offset: at + 3, min: 0, max: 1, group: g, section, options: OFFON, dynamic: (d) => ({ hidden: !used(d) }) },
    ...[0, 1, 2].map((k) => ({
      key: `${prefix}_p${k + 1}`, label: `Parameter ${k + 1}`, offset: at + 4 + k, min: 0, max: 100, group: g, section, options: opts(TABLES.P),
      dynamic: (d) => { const p = EFFECTS[d[at]]?.params[k]; return p ? { label: p.label, max: p.values.length - 1, options: opts(p.values) } : { hidden: true }; },
    })),
  ];
}

// ------------------------------------------------------------------ voices and performances by bank and number
const nameOf = (ctx, object, bank, v) => ctx?.names?.[object]?.get?.(`${bank}:${v}`);
/** The voices of a bank as the V50 numbers them (letter: I, C, P); its own names once read on the Voice page. */
export const voiceOptions = (letter, ctx) => seq(100, (v) => {
  const name = letter === 'P' ? PRESET_VOICES[v] : letter === 'I' ? nameOf(ctx, 'voice', 0, v) : null;
  return [v, `${letter}${two(v)}${name ? ` ${String(name).trim()}` : ''}`];
});
export const perfOptions = (letter, ctx) => seq(100, (v) => {
  const name = letter === 'P' ? PRESET_PERFORMANCES[v] : letter === 'I' ? nameOf(ctx, 'performance', 0, v) : null;
  return [v, `${letter}${two(v)}${name ? ` ${String(name).trim()}` : ''}`];
});

// ------------------------------------------------------------------ performance: PCED 110, then the "8073PE" bytes 0-22
export const PARTS = 8;
export const PERF_SIZE = 133;
export const PERF_FX = 126;
const total = (d, but) => seq(PARTS, (k) => (k === but ? 0 : d[k * 12])).reduce((a, b) => a + b, 0);
/** Notes of a whole performance as the V50 takes them: 16 in all, in order. */
export function shareNotes(d) {
  let left = 16;
  for (let i = 0; i < PARTS; i++) { d[i * 12] = Math.min(d[i * 12], left); left -= d[i * 12]; }
  return d;
}
/**
 * What the V50 makes of the notes: reserved 1 where there are Max Notes; in DVA, the
 * 16 shared equally where some are reserved, and no more than 16 reserved.
 */
export function noteRules(d) {
  for (let i = 0, left = 16; i < PARTS && d[97] === 2; i++) { d[110 + 2 * i] = Math.min(d[110 + 2 * i], left + 1); left -= Math.max(0, d[110 + 2 * i] - 1); }
  const on = seq(PARTS, (i) => i).filter((i) => d[110 + 2 * i]).length;
  for (let i = 0; i < PARTS; i++) if (d[97] === 2) d[i * 12] = d[110 + 2 * i] ? Math.floor(16 / on) : 0; else d[110 + 2 * i] = d[i * 12] ? 1 : 0;
  return d;
}
export const MICROTUNE = ['Octave', 'Full Kbd', '1:Equal', '2:Pure(major)', '3:Pure(minor)', '4:Mean tone', '5:Pythagorean', '6:Werckmeister', '7:Kirnberger', '8:Vallotti&young', '9:1/4 Shift eql', '10:1/4 Tone', '11:1/8 Tone'];
function perfParams() {
  const ps = [];
  for (let i = 0; i < PARTS; i++) {
    const b = i * 12;
    const P = (o, key, label, extra) => ps.push({ key: `p${i + 1}_${key}`, label, offset: b + o, min: 0, group: `Instrument ${i + 1}`, section: `part${i}`, ...extra });
    P(0, 'notes', 'Max Notes', { max: 16, options: opts(seq(17, String)), dynamic: (d) => ({ hidden: d[97] === 2 }), after: (d) => { if (d[97] !== 2) d[b] = Math.min(d[b], 16 - Math.min(16, total(d, i))); noteRules(d); }, help: 'How many of the 16 notes it gets: no more than the others leave. 0: it is silent.' });
    ps.push({ key: `p${i + 1}_res`, label: 'Reserved notes', offset: 110 + 2 * i, min: 0, max: 17, group: `Instrument ${i + 1}`, section: `part${i}`, options: opts(['off', ...seq(17, String)]), dynamic: (d) => ({ hidden: d[97] !== 2 }), after: noteRules, help: 'AssignMode DVA: the notes kept for this instrument. off: it is silent.' });
    P(3, 'ch', 'Receive Ch', { max: 16, options: chans('omn') });
    P(1, 'bank', 'Voice bank', { max: 1, options: opts(['INT', 'PRESET']), relayout: true });
    P(2, 'voice', 'Voice No.', { max: 99, options: voiceOptions('P'), dynamic: (d, ctx) => ({ options: voiceOptions('IP'[d[b + 1] & 1], ctx) }) });
    P(8, 'vol', 'Volume', { max: 99 });
    P(9, 'out', 'Output', { max: 3, options: opts(['off', 'L', 'R', 'L+R']) });
    ps.push({ key: `p${i + 1}_fx`, label: 'Effect', offset: 111 + 2 * i, min: 0, max: 1, group: `Instrument ${i + 1}`, section: `part${i}`, options: OFFON, help: 'Whether the instrument goes through the effect.' });
    P(6, 'detune', 'Detune', { max: 14, format: (v) => signed(v - 7) });
    P(7, 'shift', 'NoteShift', { max: 48, format: (v) => signed(v - 24) });
    P(4, 'low', 'Limit low', { max: 127, options: NOTES });
    P(5, 'high', 'Limit high', { max: 127, options: NOTES });
    P(10, 'lfo', 'LFO', { max: 3, options: opts(['off', '1', '2', 'vib']) });
    P(11, 'micro', 'MicroTune', { max: 1, options: OFFON });
  }
  const C = (o, key, label, max, group, extra = {}) => ps.push({ key, label, offset: o, min: 0, max, group, section: 'common', ...extra });
  C(97, 'assign', 'AssignMode', 2, 'Performance', { options: opts(['normal', 'alternate', 'DVA']), relayout: true, after: (d) => { if (d[97] !== 2) shareNotes(d); noteRules(d); }, help: 'DVA: the V50 shares its 16 notes out as they are played.' });
  C(96, 'mictun', 'Micro tune', 12, 'Performance', { options: opts(MICROTUNE), relayout: true, help: 'For the instruments with MicroTune on. Octave and Full Kbd are your own tables.' });
  C(99, 'mickey', 'Micro tune key', 11, 'Performance', { options: opts(NAMES), dynamic: (d) => ({ hidden: ![3, 4, 5, 6].includes(d[96]) }) });
  C(98, 'pfm', 'PFM effect', 12, 'Performance', { options: opts(['off', ...[1, 2, 3, 4].flatMap((n) => [`delay${n}`, `pan${n}`, `chord${n}`])]), help: 'A delay, pan or chord of the pages P.Effect 1-4.' });
  for (let i = 0; i < 10; i++) C(100 + i, `name${i + 1}`, `Name character ${i + 1}`, 127, 'Performance', { hidden: true });
  ps.push(...effectParams(PERF_FX, 'efct', 'common'));
  return ps;
}
export const PERFORMANCE = perfParams();
/** One instrument with all 16 notes on channel 1, as the V50's Init. */
export function initPerf(name = 'INIT PERF ') {
  const d = new Uint8Array(PERF_SIZE);
  for (let i = 0; i < PARTS; i++) { d.set([i ? 0 : 16, 1, i, i, 0, 127, 7, 24, 99, 3, 0, 0], i * 12); d[110 + 2 * i] = i ? 0 : 1; d[111 + 2 * i] = 1; }
  d[96] = 2;
  for (let i = 0; i < 10; i++) d[100 + i] = name.charCodeAt(i) || 32;
  d[PERF_FX + 2] = 100;
  return d;
}
export const PERF_REC = 97;
/** Performance -> its 97 bytes in the V50's memory. */
export function packPerf(d) {
  const m = new Uint8Array(PERF_REC);
  const dva = d[97] === 2;
  for (let i = 0; i < PARTS; i++) {
    const b = i * 12, o = i * 8, n = d[b] & 31;
    m[o] = ((d[b + 9] & 3) << 5) | ((d[b + 1] & 1) << 4) | (n & 15);
    m[o + 1] = d[b + 2]; m[o + 2] = ((d[b + 10] & 3) << 5) | (d[b + 3] & 31);
    m[o + 3] = d[b + 4]; m[o + 4] = d[b + 5]; m[o + 5] = d[b + 6];
    m[o + 6] = ((d[b + 11] & 1) << 6) | (d[b + 7] & 63); m[o + 7] = d[b + 8];
    if (n & 16) m[93 + (i >> 1)] |= i & 1 ? 1 : 4;
    m[76 + i] = (dva ? d[110 + 2 * i] & 31 : n ? 1 : 0) | ((d[111 + 2 * i] & 1) << 6);
  }
  const [type, set] = d[98] ? [((d[98] - 1) % 3) + 1, Math.floor((d[98] - 1) / 3)] : [0, 0];
  m[64] = (d[96] & 15) | (set << 4);
  m[65] = ((d[99] & 15) << 3) | (type << 1) | (d[97] & 1);
  for (let i = 0; i < 10; i++) m[66 + i] = d[100 + i];
  for (let i = 0; i < 7; i++) m[84 + i] = d[PERF_FX + i];
  m[92] = dva ? 1 : 0;
  return m;
}
/** The 97 bytes -> the performance. */
export function unpackPerf(m) {
  const d = new Uint8Array(PERF_SIZE);
  for (let i = 0; i < PARTS; i++) {
    const b = i * 12, o = i * 8;
    d[b] = (m[o] & 15) | (m[93 + (i >> 1)] & (i & 1 ? 1 : 4) ? 16 : 0);
    d[b + 1] = (m[o] >> 4) & 1; d[b + 2] = m[o + 1] & 127; d[b + 9] = (m[o] >> 5) & 3;
    d[b + 3] = m[o + 2] & 31; d[b + 10] = (m[o + 2] >> 5) & 3;
    d[b + 4] = m[o + 3]; d[b + 5] = m[o + 4]; d[b + 6] = m[o + 5];
    d[b + 7] = m[o + 6] & 63; d[b + 11] = (m[o + 6] >> 6) & 1; d[b + 8] = m[o + 7];
    d[110 + 2 * i] = m[76 + i] & 31; d[111 + 2 * i] = (m[76 + i] >> 6) & 1;
  }
  d[96] = m[64] & 15; d[97] = m[92] & 1 ? 2 : m[65] & 1; d[99] = (m[65] >> 3) & 15;
  const type = (m[65] >> 1) & 3;
  d[98] = type ? ((m[64] >> 4) & 3) * 3 + type : 0;
  for (let i = 0; i < 10; i++) d[100 + i] = m[66 + i];
  for (let i = 0; i < 7; i++) d[PERF_FX + i] = m[84 + i];
  return d;
}

// ------------------------------------------------------------------ settings: RAM 2280h-22BFh ("8976S0" 27, "8023S0" 9, "8073S0" 28)
export const SYSTEM_SIZE = 64;
export const MESSAGE = 11;
export const TEXT = 36;
const G = opts(['off', 'norm', ...seq(16, (i) => `G${i + 1}`)]);
const DENT = { 1: 'Mod.W', 2: 'BC', 4: 'FC', 5: 'Por.T', 6: 'D.Ent', 7: 'Vol.', 8: 'Bal.', 10: 'Pan', 11: 'Exp.' };
function systemParams() {
  const ps = [];
  const P = (o, key, label, max, group, extra = {}) => ps.push({ key, label, offset: o, min: 0, max, group, ...extra });
  P(0, 'tune', 'Tune', 127, 'Setup', { format: (v) => signed(v - 64) });
  P(9, 'combine', 'Combine', 1, 'Setup', { options: OFFON });
  P(60, 'synthvol', 'Synth Vol', 99, 'Setup');
  P(34, 'fixvel', 'FixedVelocity', 127, 'Setup', { options: [[0, 'off'], ...seq(127, (i) => [i + 1, String(i + 1)])], help: 'Every key plays with this velocity.' });
  P(62, 'velcurve', 'VelCurve', 7, 'Setup', { options: opts(['norm', 'curve1', 'curve2', 'curve3', 'curve4', 'curve5', 'flat', 'revers']) });
  P(32, 'ctrlreset', 'Controller Reset', 1, 'Setup', { options: opts(['hold', 'reset']), help: 'What the controllers do when a voice or performance is selected.' });
  P(35, 'egdamp', 'EG Damp', 3, 'Setup', { options: opts(['veryslow', 'slow', 'medium', 'fast']) });
  P(63, 'voicedamp', 'Voice Damp', 1, 'Setup', { options: OFFON });
  P(27, 'midi', 'Midi', 1, 'MIDI', { options: OFFON, help: 'off: the V50 no longer hears the editor.' });
  P(1, 'rch', 'BasicRch', 16, 'MIDI', { options: chans('omn') });
  P(2, 'tch', 'KbdTch', 15, 'MIDI', { options: chans('').slice(0, 16) });
  P(28, 'local', 'Local', 1, 'MIDI', { options: OFFON });
  P(7, 'device', 'Device No.', 17, 'MIDI', { options: [[0, 'off'], ...seq(16, (i) => [i + 1, String(i + 1)]), [17, 'all']], help: 'For the editor\'s messages: the same as MIDI channel on the Connect page, or all. off shuts the editor out.' });
  P(3, 'pgm', 'Pgm Change', 4, 'MIDI', { options: opts(['off', 'common', 'individual', 'direct', 'TrnsFilter']) });
  P(4, 'cc', 'Cont.Change', 17, 'MIDI', { options: G });
  P(5, 'bend', 'PitchBend', 17, 'MIDI', { options: G });
  P(29, 'touch', 'A.Touch', 17, 'MIDI', { options: G });
  P(6, 'noteon', 'Note on/off', 2, 'MIDI', { options: opts(['all', 'odd', 'even']) });
  P(30, 'dentry', 'D.EntryAssign', 31, 'MIDI', { options: seq(32, (i) => [i, `${i} (${DENT[i] ?? 'undef'})`]), help: 'The control change the data entry slider sends.' });
  P(8, 'protint', 'Mem Protect INT', 1, 'Memory protect', { options: OFFON, help: 'Store switches it off.' });
  P(33, 'protcard', 'Mem Protect CARD', 1, 'Memory protect', { options: OFFON });
  for (const o of [10, 31, 61]) P(o, `res${o}`, 'Not used', 127, 'Setup', { hidden: true, readOnly: true, help: o === 31 ? 'The card\'s bank: the V50 clears it at power on.' : 'The V50 does not use it.' });
  for (let i = 0; i < 16; i++) P(MESSAGE + i, `msg${i + 1}`, `Message ${i + 1}`, 127, 'Texts', { hidden: true });
  for (let i = 0; i < 24; i++) P(TEXT + i, `txt${i + 1}`, `Text ${i + 1}`, 127, 'Texts', { hidden: true });
  return ps;
}
export const SYSTEM = systemParams();
export function initSystem() {
  const d = new Uint8Array(SYSTEM_SIZE);
  d.set([64, 16, 0, 1, 1, 1, 0, 1, 0, 1, 0, ...[...'<Good morning!!>'].map((c) => c.charCodeAt(0)), 1, 1, 1, 7, 0, 1, 0, 0, 2]);
  d.fill(32, TEXT, TEXT + 24);
  d[60] = 99;
  return d;
}

// ------------------------------------------------------------------ program change table ("8976S1"): 128 x (bank, number)
export const PGM_BANKS = ['INT voice', 'CARD voice', 'PRESET voice', 'INT performance', 'CARD performance', 'PRESET performance'];
const pgmOptions = (bank, ctx) => (bank < 3 ? voiceOptions('ICP'[bank], ctx) : perfOptions('ICP'[bank - 3], ctx));
export const PROGRAMS = seq(128, (n) => n).flatMap((n) => {
  const base = { min: 0, group: `PGM ${n + 1}`, section: `p${n >> 5}` };
  return [
    { ...base, key: `pgm${n + 1}_bank`, label: 'Bank', offset: 2 * n, max: 5, options: opts(PGM_BANKS), relayout: true },
    { ...base, key: `pgm${n + 1}_no`, label: 'Number', offset: 2 * n + 1, max: 99, options: voiceOptions('I'), dynamic: (d, ctx) => ({ options: pgmOptions(d[2 * n], ctx) }) },
  ];
});
export const initPrograms = () => Uint8Array.from(seq(128, (n) => (n < 100 ? [0, n] : [2, n - 100])).flat());

// ------------------------------------------------------------------ song setup ("8073SQ", 26 bytes)
export const SONG_SIZE = 26;
export const SONG_NAME = 4;
export const BEATS = [...[1, 2, 3, 4].map((n) => [n, 4]), ...seq(8, (i) => [i + 1, 8]), ...seq(16, (i) => [i + 1, 16])];
export const tempoOf = (d) => (d[3] & 127) | ((d[2] & 1) << 7);
export const setTempo = (d, v) => { d[3] = v & 127; d[2] = v >> 7; };
const rhythmOf = (d) => (d[24] & 127) | ((d[25] & 1) << 7);
const setRhythmOf = (d, v) => { d[24] = v & 127; d[25] = v >> 7; };
function songParams() {
  const ps = [];
  const P = (o, key, label, group, extra) => ps.push({ key, label, offset: o, min: 0, group, ...extra });
  P(3, 'tempo', 'Tempo', 'Song', { min: 30, max: 240, get: tempoOf, set: setTempo, options: seq(211, (i) => [i + 30, String(i + 30)]) });
  P(1, 'beat', 'Time', 'Song', { max: 27, options: BEATS.map(([n, d], i) => [i, `${n}/${d}`]) });
  for (let i = 0; i < 8; i++) P(SONG_NAME + i, `name${i + 1}`, `Name character ${i + 1}`, 'Song', { max: 127, hidden: true });
  P(0, 'setup', 'Own setup', 'Sound', { max: 1, options: OFFON, relayout: true, help: 'on: selecting the song on the V50 asks "with SETUP ?" (this sound and rhythm come with it) or "Song only ?".' });
  const own = (more) => (d, ctx) => (d[0] ? more?.(d, ctx) ?? {} : { hidden: true });
  P(20, 'mode', 'Mode', 'Sound', { max: 1, options: opts(['SINGLE', 'PERFORMANCE']), relayout: true, dynamic: own() });
  P(21, 'bank', 'Bank', 'Sound', { max: 2, options: opts(['INT', 'CARD', 'PRESET']), relayout: true, dynamic: own() });
  P(22, 'number', 'Number', 'Sound', { max: 99, options: voiceOptions('I'), dynamic: own((d, ctx) => ({ options: (d[20] ? perfOptions : voiceOptions)('ICP'[d[21]] ?? 'I', ctx) })) });
  P(23, 'rmode', 'Rhythm', 'Sound', { max: 1, options: opts(['pattern', 'song']), relayout: true, dynamic: own() });
  P(24, 'rnumber', 'Rhythm number', 'Sound', { max: 199, get: rhythmOf, set: setRhythmOf, options: patternOptions, dynamic: own((d) => ({ options: d[23] ? seq(8, (i) => [i, `Song ${i + 1}`]) : patternOptions })) });
  for (let i = 0; i < 8; i++) P(12 + i, `tch${i + 1}`, `Track ${i + 1} Tch`, 'Tracks', { max: 16, options: chans('off') });
  for (const [o, k, t] of [[2, 'tempohi', 'Tempo, high part'], [25, 'rnumberhi', 'Rhythm number, high part']]) P(o, k, t, 'Song', { max: 1, hidden: true, readOnly: true });
  return ps;
}
export const patternOptions = [...seq(100, (i) => [i, `INT ${two(i)}`]), ...seq(100, (i) => [i + 100, `PRESET ${two(i)}`])];
export const SONG = songParams();
export const initSong = () => Uint8Array.from([0, 3, 0, 120, ...[...'NewSong '].map((c) => c.charCodeAt(0)), 0, 1, 2, 3, 4, 5, 6, 7, 0, 0, 0, 0, 0, 0]);

// ------------------------------------------------------------------ sequencer settings ("8073SS", 33 bytes, RAM 22C4h)
export const SEQ_SIZE = 33;
const SEQ_USED = [
  [2, 'click', 'Click', ['off', 'Rec', 'Play/Rec', 'Always']], [3, 'sync', 'Sync', ['int', 'MIDI']],
  [4, 'rch', 'Rch', [...seq(16, (i) => String(i + 1)), 'omn', 'Kbd']], [5, 'at', 'A.T', ['off', 'on']], [6, 'vel', 'Vel', ['off', 'on']],
  [26, 'recmode', 'Rec mode', ['Realtime', 'Step', 'Punch']], [27, 'cond', 'Condition', ['Overdub', 'Replace']],
];
export const SEQUENCER = [
  ...SEQ_USED.map(([o, key, label, l]) => ({ key, label, offset: o, min: 0, max: l.length - 1, group: o < 26 ? 'Setup' : 'Recording', options: opts(l), ...(key === 'rch' ? { help: 'The channel recorded into a track.' } : key === 'at' ? { help: 'Record after touch.' } : key === 'vel' ? { help: 'Record velocity.' } : {}) })),
  ...seq(SEQ_SIZE, (o) => o).filter((o) => !SEQ_USED.some(([x]) => x === o)).map((o) => ({ key: `s${o}`, label: `Byte ${o}`, offset: o, min: 0, max: 127, group: 'Setup', hidden: true, readOnly: true, help: 'The selected song (Song setup page) and the step recorder; the V50 takes neither here.' })),
];
export const initSequencer = () => Uint8Array.from([0, 120, 1, 0, 17, 1, 1, 0, 3, 2, ...[...'NewSong '].map((c) => c.charCodeAt(0)), 0, 1, 2, 3, 4, 5, 6, 7, 0, 0, 0, 0, 0, 0, 0]);

// ------------------------------------------------------------------ rhythm settings (RAM 22E5h-22F3h, 15 bytes)
export const RHYTHM_SIZE = 15;
const RATE = ['1/4', '1/6', '1/8', '1/12', '1/16', '1/24', '1/32'];
export const RHYTHM = [
  [0, 'rvol', 'R.Vol', 99, 'Rhythm'], [1, 'refct', 'Efct', ['off', 'on', 'mix'], 'Rhythm'], [9, 'assign', 'Assign', ['PRESET1', 'PRESET2', 'PRESET3', 'USER 1', 'USER 2'], 'Rhythm', 'Which instrument each key plays.'],
  [2, 'kbd', 'KBD', ['RHY', 'SYN'], 'Rhythm', 'What the keyboard plays in the rhythm pages.'],
  [4, 'rrch', 'Rch', [...seq(16, (i) => String(i + 1)), 'omn'], 'MIDI'], [5, 'rtch', 'Tch', [...seq(16, (i) => String(i + 1)), 'off'], 'MIDI'], [6, 'rvel', 'Vel', ['off', 'on'], 'MIDI'],
  [12, 'play', 'Plays', ['pattern', 'song'], 'Selected'], [10, 'ptn', 'Pattern', null, 'Selected'], [11, 'rsong', 'Song', seq(8, (i) => String(i + 1)), 'Selected'],
  [3, 'quant', 'P.REC quantize', [...RATE, 'off'], 'Recording'], [7, 'rclick', 'Click', ['rec', 'play'], 'Recording'], [8, 'rbeat', 'Beat', RATE, 'Recording'], [13, 'rec', 'Rec', ['Real', 'Step'], 'Recording'],
].map(([offset, key, label, v, group, help]) => ({
  key, label, offset, min: 0, max: key === 'ptn' ? 199 : Array.isArray(v) ? v.length - 1 : v, group, ...(key === 'ptn' ? { options: patternOptions } : Array.isArray(v) ? { options: opts(v) } : {}), ...(help ? { help } : {}),
})).concat([{ key: 'r14', label: 'Not used', offset: 14, min: 0, max: 127, group: 'Rhythm', hidden: true, readOnly: true, help: 'The V50 does not use it.' }]);
export const initRhythm = () => Uint8Array.from([99, 0, 0, 4, 9, 9, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
/** "8073RS" (16 bytes) -> the 15: the Assign byte comes in two halves. */
export const rhythmFromWire = (b) => Uint8Array.from([...b.slice(0, 9), ((b[9] & 1) << 7) | b[10], ...b.slice(11, 16)]);

// ------------------------------------------------------------------ instruments ("8073RI", 183 bytes): 61 volumes, pans, notes
export const KIT_SIZE = 183;
export const PANS = ['L3', 'L2', 'L1', 'C', 'R1', 'R2', 'R3'];
export const KIT = INSTRUMENTS.flatMap((name, i) => {
  const base = { min: 0, group: name, section: `i${Math.floor(i / 16)}` };
  return [
    { ...base, key: `vol${i}`, label: 'Volume', offset: i, max: 15 }, { ...base, key: `pan${i}`, label: 'Pan', offset: 61 + i, max: 6, options: opts(PANS) },
    { ...base, key: `note${i}`, label: 'MIDI note', offset: 122 + i, max: 127, options: NOTES },
  ];
});
export const initKit = () => Uint8Array.from([...Array(61).fill(12), ...Array(61).fill(3), ...seq(61, (i) => NOTE0 + i)]);

// ------------------------------------------------------------------ USER 1 / USER 2 ("8073K0", "8073K1"): the instrument of 61 keys
export const KEYS_SIZE = 122;
export const KEYS = [0, 1].flatMap((u) => seq(61, (k) => ({
  key: `u${u + 1}_${k}`, label: noteName(36 + k), offset: 61 * u + k, min: 0, max: 61, group: `${noteName(36 + 12 * Math.floor(k / 12))} -`, section: `u${u}`, options: opts([...INSTRUMENTS, 'none']),
})));
export const initKeys = () => Uint8Array.from([...seq(61, (i) => i), ...seq(61, (i) => i)]);
