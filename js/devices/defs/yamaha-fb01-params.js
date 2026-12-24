// Yamaha FB-01: the parameters of a voice (64 bytes), a configuration (160 bytes) and the settings the unit keeps
// apart. What each byte does was read in the ROM and watched in the unit's own OS (tools/yamaha/check_fb01.mjs: the
// sound chip's registers after each change). The configuration's texts are the FB-01's own pages; it has no page for a
// voice's sound, so those labels are Yamaha's names for the chip's settings. docs/devices/yamaha-fb01.md.

import { ROM_VOICES } from './yamaha-fb01-fw.js';

const opts = (l) => l.map((t, i) => [i, t]);
const ON_OFF = opts(['OFF', 'ON']);
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 2}`; // as Limit/L shows it: C-2 .. G8
const NOTES = Array.from({ length: 128 }, (_, n) => [n, noteName(n)]);
export const LFO_WAVES = ['Saw', 'Square', 'Triangle', 'Noise (S/H)'];
export const PMD_SOURCES = ['OFF', 'TOUCH', 'WHEEL', 'BREATH', 'FOOT'];

// ------------------------------------------------------------------ voice
/** First byte of each operator's block: OP4 (with the feedback) comes first. */
export const OP_AT = { 1: 0x28, 2: 0x20, 3: 0x18, 4: 0x10 };
/** The chip's frequency ratio of a Multiple and an Inharmonic (DT2) setting. */
export const DT2 = [1, 1.41, 1.57, 1.73];
export const ratio = (mul, dt2) => (mul || 0.5) * DT2[dt2];
const ratioText = (mul, dt2) => ratio(mul, dt2).toFixed(2);

function voiceParams() {
  const ps = [];
  const P = (key, label, offset, group, section, extra) => ps.push({ key, label, offset, group, section, ...extra });
  const V = 'voice';
  for (let i = 0; i < 7; i++) P(`name${i + 1}`, `Name character ${i + 1}`, i, 'Voice', V, { min: 0, max: 255, hidden: true });
  const res = (o, bits, shift = 0) => P(`res${o.toString(16)}${shift ? `_${shift}` : ''}`, `Reserved ${o.toString(16).toUpperCase().padStart(2, '0')}h`, o, 'Reserved', V, { min: 0, max: (1 << bits) - 1, bits, shift, hidden: true, readOnly: true });
  P('code', 'User Code', 0x07, 'Voice', V, { min: 0, max: 255, input: 'number', help: 'Kept with the voice; the FB-01 does nothing with it (0 in every ROM voice).' });
  P('transpose', 'Transpose', 0x0f, 'Voice', V, { signed: true, min: -128, max: 127, format: signed, help: 'Semitones.' });
  P('alg', 'Algorithm', 0x0c, 'Algorithm', V, { bits: 3, options: Array.from({ length: 8 }, (_, i) => [i, String(i + 1)]) });
  P('fb', 'Feedback', 0x0c, 'Algorithm', V, { bits: 3, shift: 3, min: 0, max: 7, help: 'OP4 into itself.' });
  for (let op = 1; op <= 4; op++) P(`op${op}_on`, `OP${op}`, 0x0b, 'Algorithm', V, { bits: 1, shift: 7 - op, options: ON_OFF, help: `Operator ${op} plays. Stored with the voice.` });
  P('lfw', 'Wave', 0x0e, 'LFO', V, { bits: 2, shift: 5, options: opts(LFO_WAVES) });
  P('lfs', 'Speed', 0x08, 'LFO', V, { bits: 7, shift: 1, min: 0, max: 127 }); // the OS drops bit 0
  P('amd', 'AMD', 0x09, 'LFO', V, { bits: 7, min: 0, max: 127, help: 'Amplitude modulation depth.' });
  P('pmd', 'PMD', 0x0a, 'LFO', V, { bits: 7, min: 0, max: 127, help: 'Pitch modulation depth while PMD Control is OFF; a controller sets the depth otherwise.' });
  P('sync', 'LFO Sync', 0x0a, 'LFO', V, { bits: 1, shift: 7, options: ON_OFF, help: 'Restart the LFO at each note.' });
  P('load', 'LFO Load', 0x09, 'LFO', V, { bits: 1, shift: 7, options: ON_OFF, help: 'ON: the voice sets the unit\'s one LFO (wave, speed, AMD, PMD), which all instruments share. OFF: the LFO stays as it is.' });
  P('pms', 'Pitch Sens', 0x0d, 'LFO', V, { bits: 3, shift: 4, options: opts(['0', '±5 cents', '±10 cents', '±20 cents', '±50 cents', '±100 cents', '±400 cents', '±700 cents']) });
  P('ams', 'Amp Sens', 0x0d, 'LFO', V, { bits: 2, options: opts(['0', '23.9 dB', '47.8 dB', '95.6 dB']), help: 'For the operators with Level Control ON.' });
  const comb = 'Goes to the instrument when the voice is selected and Combine is ON (Configuration page).';
  P('mono', 'Mode', 0x3a, 'Play mode', V, { bits: 1, shift: 7, options: opts(['POLY', 'MONO']), help: comb });
  P('port', 'Port Time', 0x3a, 'Play mode', V, { bits: 7, min: 0, max: 127, help: `Portamento time, 0 off. ${comb}` });
  P('pmdc', 'PMD Control', 0x3b, 'Play mode', V, { bits: 3, shift: 4, options: opts(PMD_SOURCES), help: comb });
  P('bend', 'Bender', 0x3b, 'Play mode', V, { bits: 4, min: 0, max: 12, help: `Pitch bend range, semitones. ${comb}` });
  for (const op of [1, 2, 3, 4]) {
    const b = OP_AT[op];
    const s = `op${op}`;
    const O = (key, label, at, g, extra) => P(`${s}_${key}`, label, b + at, `OP${op} ${g}`, s, extra);
    O('mul', 'Multiple', 3, 'Frequency', { bits: 4, options: Array.from({ length: 16 }, (_, i) => [i, i ? String(i) : '0.5']), relayout: true, dynamic: (d) => ({ help: `Ratio with DT2: ${ratioText(d[b + 3] & 15, d[b + 6] >> 6)}.` }) });
    O('dt2', 'Inharmonic (DT2)', 6, 'Frequency', { bits: 2, shift: 6, options: DT2.map((x, i) => [i, `${i} (x${x.toFixed(2)})`]), relayout: true });
    O('dt1', 'Detune (DT1)', 3, 'Frequency', { bits: 3, shift: 4, options: opts(['0', '+1', '+2', '+3', '-0', '-1', '-2', '-3']) });
    O('tl', 'Total Level', 0, 'Level', { bits: 7, min: 0, max: 127, help: 'Attenuation: 0 is the loudest, 127 silent.' });
    O('adj', 'Level Adjust', 2, 'Level', { bits: 4, min: 0, max: 15, help: 'Added to Total Level (softer).' });
    O('vel', 'Velocity', 1, 'Level', { bits: 3, shift: 4, min: 0, max: 7, help: 'Velocity to level.' });
    O('car', 'Level Control', 5, 'Level', { bits: 1, shift: 7, options: ON_OFF, help: 'ON for carriers: the instrument\'s Out Level, volume and the LFO\'s AMD reach this operator.' });
    O('ar', 'AR', 4, 'EG', { bits: 5, min: 0, max: 31, help: 'Attack rate.' });
    O('d1r', 'D1R', 5, 'EG', { bits: 5, min: 0, max: 31, help: 'First decay rate.' });
    O('sl', 'D1L', 7, 'EG', { bits: 4, shift: 4, min: 0, max: 15, help: 'First decay level: 0 is the loudest.' });
    O('d2r', 'D2R', 6, 'EG', { bits: 5, min: 0, max: 31, help: 'Second decay rate, while the key is held.' });
    O('rr', 'RR', 7, 'EG', { bits: 4, min: 0, max: 15, help: 'Release rate.' });
    O('arv', 'AR Velocity', 5, 'EG', { bits: 2, shift: 5, min: 0, max: 3, help: 'Velocity to attack rate.' });
    // the two bits of the curve sit in two bytes: +1 bit 7 (which end is softer), +3 bit 7 (linear, exponential)
    O('klt', 'Level Scaling', 1, 'Key scaling', {
      size: 3, min: 0, max: 3, options: opts(['High notes softer, linear', 'Low notes softer, linear', 'High notes softer, steep', 'Low notes softer, steep']),
      get: (d) => (d[b + 1] >> 7) | ((d[b + 3] >> 7) << 1),
      set: (d, v) => { d[b + 1] = (d[b + 1] & 0x7f) | ((v & 1) << 7); d[b + 3] = (d[b + 3] & 0x7f) | ((v & 2) << 6); },
      bytes: [b + 1, b + 3],
    });
    O('kld', 'Scaling Depth', 2, 'Key scaling', { bits: 4, shift: 4, min: 0, max: 15 });
    O('krs', 'Rate Scaling', 4, 'Key scaling', { bits: 2, shift: 6, min: 0, max: 3, help: 'Faster envelopes on higher notes.' });
    // bits the OS passes to no register, or the chip has no use for; 0 in every ROM voice
    P(`${s}_r0`, 'Reserved', b, 'Reserved', V, { bits: 1, shift: 7, min: 0, max: 1, hidden: true, readOnly: true });
    P(`${s}_r1`, 'Reserved', b + 1, 'Reserved', V, { bits: 4, min: 0, max: 15, hidden: true, readOnly: true });
    P(`${s}_r4`, 'Reserved', b + 4, 'Reserved', V, { bits: 1, shift: 5, min: 0, max: 1, hidden: true, readOnly: true });
    P(`${s}_r6`, 'Reserved', b + 6, 'Reserved', V, { bits: 1, shift: 5, min: 0, max: 1, hidden: true, readOnly: true });
  }
  res(0x08, 1); res(0x0b, 3); res(0x0b, 1, 7); res(0x0c, 2, 6); res(0x0d, 2, 2); res(0x0d, 1, 7); res(0x0e, 5); res(0x0e, 1, 7); res(0x3b, 1, 7);
  for (let o = 0x30; o < 0x3a; o++) res(o, 8);
  for (let o = 0x3c; o < 0x40; o++) res(o, 8);
  return ps;
}
export const VOICE = voiceParams();

// ------------------------------------------------------------------ configuration
export const instAt = (i) => 0x20 + 16 * i;
export const PARTS = 8;
/** The 48 voices of bank b (0-6) as options: number and name (user banks 1-2: the names read from the unit). */
export const voiceOptions = (b, names) => Array.from({ length: 48 }, (_, v) => {
  const name = b >= 2 ? ROM_VOICES[b - 2]?.[v] : names?.get?.(`${b}:${v}`);
  return [v, `${v + 1}${name ? ` ${String(name).trim()}` : ''}`];
});
export const BANKS = [[0, '1 (user)'], [1, '2 (user)'], [2, '3'], [3, '4'], [4, '5'], [5, '6'], [6, '7']];

function configParams() {
  const ps = [];
  const C = 'common';
  const P = (key, label, offset, group, section, extra) => ps.push({ key, label, offset, group, section, ...extra });
  for (let i = 0; i < 8; i++) P(`name${i + 1}`, `Name character ${i + 1}`, i, 'Configuration', C, { min: 0, max: 127, sys: i, hidden: true });
  P('combine', 'Combine', 8, 'Configuration', C, { sys: 8, options: ON_OFF, help: 'ON: selecting a voice also sets its instrument\'s Bender, Port Time, Mode and PMD from the voice.' });
  P('receive', 'Receive', 13, 'Configuration', C, { sys: 13, options: opts(['ALL', 'EVEN', 'ODD']), help: 'The notes it plays: all, even or odd note numbers (two FB-01s sharing one part).' });
  P('lfw', 'Wave', 12, 'LFO', C, { sys: 12, options: opts(LFO_WAVES) });
  P('lfs', 'Speed', 9, 'LFO', C, { sys: 9, min: 0, max: 127 });
  P('amd', 'AMD', 10, 'LFO', C, { sys: 10, min: 0, max: 127, help: 'Amplitude modulation depth.' });
  P('pmd', 'PMD', 11, 'LFO', C, { sys: 11, min: 0, max: 127, help: 'Pitch modulation depth.' });
  for (let o = 14; o < 32; o++) P(`res${o}`, 'Reserved', o, 'Configuration', C, { min: 0, max: 127, hidden: true, readOnly: true });
  for (let i = 0; i < PARTS; i++) {
    const b = instAt(i);
    const s = `inst${i}`;
    const I = (key, label, at, g, extra) => P(`i${i + 1}_${key}`, label, b + at, `Inst ${i + 1} ${g}`, s, { inst: i, par: at, ...extra });
    // the eight notes are shared: the unit gives an instrument no more than the others leave
    I('notes', 'Notes', 0, 'Assign', { options: Array.from({ length: 9 }, (_, n) => [n, String(n)]), help: 'How many of the 8 notes this instrument gets: no more than the others leave. 0: it is silent.', after: (d) => { d[b] = Math.min(d[b], freeNotes(d, i)); } });
    I('ch', 'MIDI Ch', 1, 'Assign', { options: Array.from({ length: 16 }, (_, n) => [n, String(n + 1)]) });
    I('low', 'Limit Low', 3, 'Assign', { options: NOTES, after: (d) => { d[b + 2] = Math.max(d[b + 2], d[b + 3]); } });
    I('high', 'Limit High', 2, 'Assign', { options: NOTES, after: (d) => { d[b + 3] = Math.min(d[b + 3], d[b + 2]); } });
    I('bank', 'Voice Bank', 4, 'Voice', { options: BANKS, picks: true, relayout: true });
    I('voice', 'Voice', 5, 'Voice', { options: voiceOptions(-1), picks: true, dynamic: (d, ctx) => ({ options: voiceOptions(d[b + 4], ctx?.names?.voice) }), help: 'Names of banks 1 and 2 show once read (Voice page, Read names).' });
    I('level', 'Out Level', 8, 'Function', { min: 0, max: 127 });
    I('octave', 'Octave', 7, 'Function', { options: opts(['-2', '-1', '0', '+1', '+2']) });
    I('detune', 'Detune', 6, 'Function', { signed: true, bits: 7, min: -64, max: 63, format: signed });
    // the byte's top two bits; the unit's own keys write 0, 64 and 127
    I('pan', 'Stereo', 9, 'Function', { options: [[0, 'L'], [0x40, 'LR'], [0x7f, 'R']], get: (d) => [0, 0x40, 0x40, 0x7f][(d[b + 9] >> 5) & 3], set: (d, v) => { d[b + 9] = v; } });
    I('lfo', 'LFO', 10, 'Function', { options: [[0, 'ON'], [1, 'OFF']], get: (d) => (d[b + 10] ? 1 : 0), set: (d, v) => { d[b + 10] = v; } });
    I('bend', 'Bender', 12, 'Voice function', { min: 0, max: 12, help: 'Pitch bend range, semitones.' });
    I('port', 'Port Time', 11, 'Voice function', { min: 0, max: 127, help: 'Portamento time, 0 off.' });
    I('mode', 'Mode', 13, 'Voice function', { options: opts(['POLY', 'MONO']) });
    I('pmd', 'PMD', 14, 'Voice function', { options: opts(PMD_SOURCES), help: 'The controller of the pitch modulation depth.' });
    P(`i${i + 1}_res`, 'Reserved', b + 15, `Inst ${i + 1} Function`, s, { min: 0, max: 127, hidden: true, readOnly: true });
  }
  return ps;
}
/** The notes the other instruments leave for instrument i. */
export const freeNotes = (d, i) => Math.max(0, 8 - Array.from({ length: PARTS }, (_, k) => (k === i ? 0 : d[instAt(k)])).reduce((a, b) => a + b, 0));
/** Each instrument's notes as the unit takes them from a dump: in order, while some of the 8 are left. */
export function shareNotes(d) {
  let left = 8;
  for (let i = 0; i < PARTS; i++) { d[instAt(i)] = Math.min(d[instAt(i)], left); left -= d[instAt(i)]; }
  return d;
}
export const CONFIG = configParams();

// ------------------------------------------------------------------ settings outside a configuration
// [parameter number, ...]: the unit takes them and reports none of them
export const SYSTEM = [
  { key: 'tune', label: 'Tuning', offset: 0, sys: 0x23, group: 'Master', signed: true, bits: 7, min: -64, max: 63, format: signed },
  { key: 'level', label: 'Master Level', offset: 1, sys: 0x24, group: 'Master', min: 0, max: 127, help: 'The FB-01 has no page for it.' },
  { key: 'protect', label: 'Protect', offset: 2, sys: 0x21, group: 'Memory and MIDI', options: ON_OFF, help: 'Memory protect. Store switches it OFF first.' },
  { key: 'sysch', label: 'System Ch', offset: 3, sys: 0x20, group: 'Memory and MIDI', options: Array.from({ length: 16 }, (_, n) => [n, String(n + 1)]), after: (_d, v) => `Now set SysEx device ID on the Connect page to ${v}, or the FB-01 no longer answers.` },
];
