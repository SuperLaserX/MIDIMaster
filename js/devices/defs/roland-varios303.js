// Roland VariOS 303 1.20: the bass line program of the VariOS (VPD-02, patches in VB.prj): one voice with a filter, an
// accent and six patterns of sixteen steps in every patch.
//
// A patch is nine blocks (560 bytes): Common, Effect, Tone and Pattern 1-6; every byte below is in the manual's MIDI
// Implementation and was written to and read from the program itself (docs/devices/roland-varios.md). Tuning, Cutoff,
// Resonance, Env Mod, Decay and Accent go through tables of the program, so some neighbouring values are one value there
// (FW.keep in roland-varios-fw.js): it answers the lower one.

import { COMMON_MODEL, unit, emptyReport } from '../../core/mainlib/common.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { effectKind } from '../../core/mainlib/aliases.js';
import { optionFeatures, featureIds, placeFeatureReported, hashBytes, clamp, tidy } from './translate-helpers.js';
import { dt1, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { layout, param, nameParams, variosDef, MODEL, V } from './roland-varios.js';
import { VARIOS303_FW } from './roland-varios-fw.js';

const COMMON = 0x10, EFFECT = 0x11, TONE = 0x12, PATTERN = 0x13, PATTERNS = 6, STEPS = 16, PATTERN_SIZE = 5 * STEPS;
const lay = layout([{ id: COMMON, size: 0x18 }, { id: EFFECT, size: 0x30 }, { id: TONE, size: 8 }, ...Array.from({ length: PATTERNS }, (_, i) => ({ id: PATTERN + i, size: PATTERN_SIZE }))]);
lay.tempo = 0x0d;

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B', 'TIE'], TIE = 12;
const c = (at, key, group, label, ui, def, more) => param(lay, COMMON, at, key, 'main', group, label, ui, def, more);
const e = (at, key, section, group, label, ui, def, more) => param(lay, EFFECT, at, key, section, group, label, ui, def, more);
const t = (at, key, label, ui, def, more) => param(lay, TONE, at, key, 'main', 'Sound', label, ui, def, more);
const LANES = [['note', 'Note', V.list(NOTES), 0], ['slide', 'Slide', V.onOff, 0], ['octave', 'Octave', V.list(['-1', '0', '+1']), 1], ['accent', 'Accent', V.onOff, 0], ['mute', 'Mute', V.onOff, 0]];
const COARSE = 'The VariOS 303 has fewer steps than the knob and keeps the next lower one';

const params = [
  ...nameParams(lay, COMMON),
  t(0, 'wave', 'Waveform', V.list(['SAW', 'SQR']), 0),
  t(1, 'tuning', 'Tuning', V.depth, 64, { help: `One octave up or down. ${COARSE}` }), t(2, 'cutoff', 'Cutoff Freq', V.amount, 48, { help: COARSE }), t(3, 'reso', 'Resonance', V.amount, 80, { help: COARSE }),
  t(4, 'envMod', 'Env Mod', V.amount, 72, { help: `How far the envelope opens the filter. ${COARSE}` }), t(5, 'decay', 'Decay', V.amount, 56, { help: COARSE }), t(6, 'accent', 'Accent', V.amount, 72, { help: `The strength of the accents in the patterns. ${COARSE}` }),
  t(7, 'volume', 'Volume', V.amount, 100),
  c(0x12, 'run', 'Pattern play', 'Pattern', V.list(['OFF', 'ON', 'RUN']), 0, { help: 'OFF: the keyboard plays notes. ON: a key starts the pattern, key off stops it. RUN: the pattern plays now' }),
  c(0x13, 'select', 'Pattern play', 'Pattern Number', V.list(['1', '2', '3', '4', '5', '6']), 0),
  c(0x14, 'shift', 'Pattern play', 'Pattern Shift', V.onOff, 0, { help: 'ON: a key moves the pattern up or down, C4 is the pitch as written' }),
  c(0x0d, 'tempo', 'Pattern play', 'Tempo', V.tempo, 128, { help: 'Used while Clock Source on the Setup page is INT' }),
  c(0x0f, 'bendUp', 'Bender', 'Bend Range Up', { min: 0, max: 48 }, 2, { help: 'In semitones' }), c(0x10, 'bendDown', 'Bender', 'Bend Range Down', { min: 0, max: 48 }, 2, { help: 'In semitones' }),

  e(0x10, 'compOn', 'fx', 'Compressor', 'Switch', V.onOff, 0), e(0x11, 'compRatio', 'fx', 'Compressor', 'Ratio', V.list(['1.5:1', '2:1', '4:1', '100:1']), 2), e(0x12, 'compThres', 'fx', 'Compressor', 'Threshold', { min: 0, max: 60, format: (v) => `${v - 60} dB` }, 40),
  e(0x13, 'compAttack', 'fx', 'Compressor', 'Attack Time', V.amount, 20), e(0x14, 'compRelease', 'fx', 'Compressor', 'Release Time', V.amount, 40), e(0x15, 'compGain', 'fx', 'Compressor', 'Gain', { min: 0, max: 72, format: (v) => `${v > 60 ? '+' : ''}${v - 60} dB` }, 60),
  e(0x16, 'distOn', 'fx', 'Overdrive / distortion', 'Switch', V.onOff, 0), e(0x17, 'distMode', 'fx', 'Overdrive / distortion', 'Mode', V.list(['OD', 'DS']), 0, { help: 'OD: overdrive. DS: distortion' }), e(0x18, 'drive', 'fx', 'Overdrive / distortion', 'Drive', V.amount, 40),
  e(0x19, 'eqLowF', 'fx', 'Equalizer', 'Low Freq', V.lowFreq, 6), e(0x1a, 'eqLowG', 'fx', 'Equalizer', 'Low Gain', V.gain, 15), e(0x1b, 'eqMidF', 'fx', 'Equalizer', 'Mid Freq', V.midFreq, 13), e(0x1c, 'eqMidG', 'fx', 'Equalizer', 'Mid Gain', V.gain, 15), e(0x1d, 'eqHighF', 'fx', 'Equalizer', 'High Freq', V.highFreq, 1), e(0x1e, 'eqHighG', 'fx', 'Equalizer', 'High Gain', V.gain, 15),
  e(0x1f, 'choMode', 'fx', 'Chorus', 'Mode', V.list(['CHORUS', 'FLANGER']), 0), e(0x20, 'choRate', 'fx', 'Chorus', 'Rate', V.rate, 11), e(0x23, 'choLevel', 'fx', 'Chorus', 'Mod Level', V.amount, 0), e(0x21, 'choDepth', 'fx', 'Chorus', 'Depth', V.amount, 50), e(0x22, 'choFb', 'fx', 'Chorus', 'Feedback', V.feedback, 49),
  c(0x11, 'dlyOn', 'Delay', 'Switch', V.onOff, 0, { section: 'fx' }), e(0x2a, 'dlyTime', 'fx', 'Delay', 'Time', V.delayTime, 38), e(0x2b, 'dlyBal', 'fx', 'Delay', 'Balance', V.balance, 50), e(0x00, 'dlyLevel', 'fx', 'Delay', 'Level', V.amount, 50), e(0x2c, 'dlyFb', 'fx', 'Delay', 'Feedback', V.feedback, 64),

  ...Array.from({ length: PATTERNS }, (_, n) => LANES.flatMap(([key, label, ui, def], l) => Array.from({ length: STEPS }, (_, s) => param(lay, PATTERN + n, l * STEPS + s, `p${n + 1}${key}${s + 1}`, `p${n + 1}`, `Pattern ${n + 1}`, `Step ${s + 1} ${label}`, ui, def)))).flat(),
];
const P = new Map(params.map((p) => [p.key, p]));
const patternAt = (n) => lay.part(PATTERN + n).offset;

const copyPattern = {
  label: 'Copy pattern', title: 'Copy the steps of one pattern into another pattern of this patch',
  run: async (api) => {
    const list = Array.from({ length: PATTERNS }, (_, i) => ({ value: String(i), label: `Pattern ${i + 1}` }));
    const r = await api.form('Copy a pattern', [{ key: 'from', label: 'From', type: 'select', value: '0', options: list }, { key: 'to', label: 'To', type: 'select', value: '1', options: list }], 'Copy', 'The steps of the second pattern are replaced.');
    if (!r || r.from === r.to) return;
    const d = copied(api.data, Number(r.from), Number(r.to)), to = Number(r.to);
    api.setData(d);
    api.send([dt1(MODEL, api.ctx.deviceId, intToAddr(addrToInt([0x10, 0, PATTERN + to, 0])), Array.from(d.slice(patternAt(to), patternAt(to) + PATTERN_SIZE)))]);
    api.toast(`Pattern ${Number(r.from) + 1} copied to pattern ${to + 1}`, 'good', 2000);
  },
};
export const copied = (data, from, to) => { const d = Uint8Array.from(data); d.set(d.slice(patternAt(from), patternAt(from) + PATTERN_SIZE), patternAt(to)); return d; };

// ------------------------------------------------------------------ Head Library: the voice as one saw or square
// oscillator into a low-pass filter with a decay envelope; the patterns are left out of the shared model.
const ID = 'roland-varios-303', FAMILY = 'roland-varios';
const WAVE_IDS = featureIds('osc-wave', P.get('wave').options, ID), WAVE_FEATS = optionFeatures('osc-wave', P.get('wave').options, ID);
const u7 = (x) => clamp((x ?? 0) * 127, 0, 127), TUNE_STEPS = 63 / 12;

function toCommon(d) {
  const g = (k) => readParam(d, P.get(k));
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: 'mono', bendUp: g('bendUp'), bendDown: g('bendDown') },
    osc: [{ on: true, wave: WAVE_IDS[g('wave')], coarse: Math.round((g('tuning') - 64) / TUNE_STEPS), fine: 0, level: 1 }],
    mix: { balance: -1, ring: false, crossMod: 0, sync: false },
    filter: { type: 'lpf', slope: 12, cutoff: unit(g('cutoff')), resonance: unit(g('reso')), envDepth: unit(g('envMod')), env: { attack: 0, decay: unit(g('decay')), sustain: 0, release: 0 } },
    amp: { level: unit(g('volume')), env: { attack: 0, decay: 1, sustain: 1, release: 0 }, pan: 'off' },
    effects: {
      ...(g('distOn') ? { modulation: { type: g('distMode') ? 'distortion' : 'overdrive', level: unit(g('drive')) } } : g('choLevel') ? { modulation: { type: P.get('choMode').options[g('choMode')][1], level: unit(g('choLevel')) } } : {}),
      ...(g('dlyOn') ? { delay: { type: 'delay', time: unit(g('dlyTime'), 105), feedback: Math.abs(2 * g('dlyFb') - 98) / 98, level: unit(g('dlyLevel')) } } : {}),
    },
    extra: { family: FAMILY, model: ID, match: hashBytes(d.subarray(12)) },
  };
}

function fromCommon(src, base) {
  const d = Uint8Array.from(base), r = emptyReport(), choices = [];
  const set = (k, v, what) => { if (v === undefined || v === null || Number.isNaN(v)) return; writeParam(d, P.get(k), v); if (what) r.mapped.push(what); };
  const v = src.voice || {}, list = src.osc || [];
  if (v.mode === 'poly' || v.mode === 'unison') r.approximated.push('Polyphonic → one voice');
  if (v.bendUp !== undefined) set('bendUp', clamp(v.bendUp, 0, 48), 'Bend range'); if (v.bendDown !== undefined) set('bendDown', clamp(v.bendDown, 0, 48), 'Bend range');
  if (v.portamento?.on) r.dropped.push('Portamento (the VariOS 303 slides in its patterns only)');
  // the louder oscillator plays
  const bal = src.mix?.balance ?? 0, loud = (o, i) => (o.on === false ? -1 : o.level ?? (i ? 1 + bal : 1 - bal));
  const best = list.map((o, i) => [loud(o, i), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1])[0]?.[1] ?? -1, o = list[best];
  if (o) {
    if (o.wave) set('wave', placeFeatureReported(r, choices, 'Waveform', 'osc-wave', o.wave, WAVE_FEATS, 'saw', { param: 'wave' }));
    const semis = (typeof o.coarse === 'number' ? o.coarse : 0) + (o.fine || 0) / 100;
    set('tuning', clamp(64 + semis * TUNE_STEPS, 1, 127), 'Tuning');
    if (Math.abs(semis) > 12) r.approximated.push('Tuning limited to one octave');
    if (list.length > 1) r.dropped.push(`Oscillator ${list.map((_, i) => i + 1).filter((n) => n !== best + 1).join(', ')} (the VariOS 303 has one)`);
  }
  const f = src.filter;
  if (f) {
    if (f.type && f.type !== 'lpf') r.approximated.push(`Filter ${f.type} → low pass`);
    set('cutoff', u7(f.cutoff ?? 1), 'Cutoff'); set('reso', u7(f.resonance), 'Resonance');
    if (f.envDepth !== undefined) { set('envMod', u7(Math.max(0, f.envDepth)), 'Filter envelope'); if (f.envDepth < 0) r.dropped.push('Negative filter envelope'); }
    if (f.env?.decay !== undefined) set('decay', u7(f.env.decay), 'Decay');
    if (f.env?.attack > 0.1 || f.env?.sustain > 0.1) r.dropped.push('Attack and sustain of the filter envelope');
  }
  if (src.amp?.level !== undefined) set('volume', u7(src.amp.level), 'Volume');
  if (src.lfo?.length) r.dropped.push('LFO');
  const x = src.effects || {};
  if (x.modulation) {
    const kind = effectKind(x.modulation.type), text = String(x.modulation.type);
    if (/dist|drive|fuzz/i.test(text)) { set('distOn', 1, 'Distortion'); set('distMode', /over|od/i.test(text) ? 0 : 1); set('drive', u7(x.modulation.level ?? 0.5)); }
    else { set('choMode', kind === 'flanger' ? 1 : 0); set('choLevel', u7(x.modulation.level ?? 0.5), 'Chorus'); if (kind !== 'chorus' && kind !== 'flanger') r.approximated.push(`${text} → CHORUS`); }
  }
  if (x.delay) { set('dlyOn', 1, 'Delay'); set('dlyTime', clamp((x.delay.time ?? 0.35) * 105, 0, 105)); set('dlyFb', clamp(49 + (x.delay.feedback ?? 0.3) * 49, 0, 98)); set('dlyLevel', u7(x.delay.level ?? 0.4)); }
  if (x.reverb) r.dropped.push('Reverb');
  return { data: d, report: tidy(r), ...(choices.length ? { choices } : {}) };
}

// ------------------------------------------------------------------ the definition
const steps = {
  note: 'Each step is a sixteenth note. Note is the pitch, or TIE: the step before goes on. Octave moves the note one octave down or up. Slide glides from the step before. Accent plays the step louder. Mute silences it.',
  wide: true, steps: { lanes: { Note: 'Note', Octave: 'Octave', Slide: 'Slide', Accent: 'Accent', Mute: 'Mute' }, zero: { Octave: 1 }, hints: { Note: 'TIE is the top value' } },
};
/** The steps of a pattern as parameter values: [note, octave (-1, 0, 1), marks 'a' accent, 's' slide, 'm' mute]. */
const line = (n, list) => Object.fromEntries(list.flatMap(([note, octave, marks = ''], s) => [[`p${n}note${s + 1}`, note], [`p${n}octave${s + 1}`, octave + 1], [`p${n}accent${s + 1}`, +marks.includes('a')], [`p${n}slide${s + 1}`, +marks.includes('s')], [`p${n}mute${s + 1}`, +marks.includes('m')]]));
const RUNNER = [[0, 0, 'a'], [0, 0], [0, 1], [3, 0, 's'], [0, 0], [TIE, 0], [7, 0, 'a'], [0, 0, 'm'], [0, 0, 'a'], [0, 1, 's'], [10, 0], [0, 0], [5, 0, 'a'], [3, 0, 's'], [0, 0], [0, 0, 'm']];
const OCTAVES = Array.from({ length: STEPS }, (_, s) => [s >= 12 ? 5 : 0, s % 2 ? 1 : 0, s % 4 === 2 ? 'a' : '']);

const def = variosDef({
  program: 'VariOS 303', file: 'VPD-02', folder: 'VB.prj', lay, FW: VARIOS303_FW, mfx: 35, clockInt: 0, seconds: 1.6,
  safe: [[COMMON, 0, 0x18], [TONE, 0, 2], [TONE, 5, 3], [EFFECT, 0, 1], ...Array.from({ length: PATTERNS }, (_, i) => [PATTERN + i, 0, PATTERN_SIZE])],
  // a store stops a running pattern: the VariOS 303 turns RUN into ON, in the temporary patch and in the stored one
  whenStored: (d) => { if (d[0x12] === 2) d[0x12] = 1; return d; },
  slotNote: 'A store stops the pattern: RUN becomes ON.',
  params, toCommon, fromCommon,
  clockHelp: 'INT: the patterns run at the patch tempo. MIDI: they follow MIDI clock',
  sections: [{ key: 'main', label: 'Sound' }, { key: 'fx', label: 'Effects' }, ...Array.from({ length: PATTERNS }, (_, i) => ({ key: `p${i + 1}`, label: `Pattern ${i + 1}` }))],
  groupInfo: {
    ...Object.fromEntries(Array.from({ length: PATTERNS }, (_, i) => [`Pattern ${i + 1}`, steps])),
    Equalizer: { eq: { range: 15, bands: [{ type: 'lowshelf', freq: 'eqLowF', gain: 'eqLowG', label: 'Low' }, { type: 'peak', freq: 'eqMidF', gain: 'eqMidG', q: 1, label: 'Mid' }, { type: 'highshelf', freq: 'eqHighF', gain: 'eqHighG', label: 'High' }] } },
  },
  actions: [copyPattern],
  note: 'Edits the patch that plays now (the temporary patch): you hear each change at once. Every patch has its own six patterns. The effects run in the order compressor, overdrive or distortion, equalizer, chorus, delay.',
  coverage: 'Edits the setup, the temporary patch with its six patterns, and the 128 user patches of the VariOS 303 program, version 1.20. Opens its .p00 patch files. Checked against the program in an emulator, not on hardware. It is not an editor for the VariOS\'s own program (sampling and playback).',
  generator: {
    parts: [{ key: 'sound', label: 'Sound', groups: ['Sound', 'Bender'] }, { key: 'play', label: 'Pattern play', groups: ['Pattern play'] }, { key: 'fx', label: 'Effects', sections: ['fx'] }, ...Array.from({ length: PATTERNS }, (_, i) => ({ key: `p${i + 1}`, label: `Pattern ${i + 1}`, sections: [`p${i + 1}`] }))],
    exclude: (p) => p.key === 'run', // a result must not start or stop the pattern
  },
  demos: [
    ['Demo Line', { ...line(1, RUNNER), ...line(2, OCTAVES), distOn: 1 }],
    ['Demo Square', { wave: 1, cutoff: 36, reso: 104, envMod: 104, ...line(1, OCTAVES), ...line(2, RUNNER), dlyOn: 1, tempo: 136 }],
  ],
});
export default def;
