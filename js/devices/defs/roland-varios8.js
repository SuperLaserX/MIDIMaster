// Roland VariOS-8 1.20: the polyphonic synthesizer program of the VariOS (VPD-01, patches in VA.prj).
//
// A patch is three blocks (217 bytes): Common, Effect and Tone; every byte below is in the manual's MIDI Implementation
// and was written to and read from the program itself (docs/devices/roland-varios.md). What the program does with them:
//   - Pitch LFO Depth (00 15) and SUB OSC (02 06, 02 29) are kept as even values;
//   - Filter Type (02 4B) is set by a DT1, but the program always answers 0. The editor keeps "Not known" after a read
//     and then leaves the type of the unit alone.

import { COMMON_MODEL, unit, emptyReport } from '../../core/mainlib/common.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { effectKind } from '../../core/mainlib/aliases.js';
import { optionFeatures, featureIds, placeFeatureReported, hashBytes, clamp, tidy } from './translate-helpers.js';
import { layout, param, nameParams, variosDef, NOT_READ, V } from './roland-varios.js';
import { VARIOS8_FW } from './roland-varios-fw.js';

const COMMON = 0, EFFECT = 1, TONE = 2;
const lay = layout([{ id: COMMON, size: 0x25 }, { id: EFFECT, size: 0x50 }, { id: TONE, size: 0x64 }]);
lay.tempo = 0x10;
lay.unread = lay.part(TONE).offset + 0x4b;

const WAVES = ['SAW', 'SQR', 'TRI', 'SINE', 'RAMP', 'JUNO', 'HQ-SAW', 'HQ-SQR', 'NOISE'];
const LFO_WAVES = ['SINE', 'TRI', 'SAW', 'SQR', 'RND', 'TAP', 'S&H', 'CHAOS'];
const MODS = ['MIX', 'RING', 'FM', 'ENV RING', 'OSC SYNC'];
const EVEN = 'The VariOS-8 keeps even values only';
const c = (at, key, section, group, label, ui, def, more) => param(lay, COMMON, at, key, section, group, label, ui, def, more);
const e = (at, key, group, label, ui, def, more) => param(lay, EFFECT, at, key, 'fx', group, label, ui, def, more);
const t = (at, key, section, group, label, ui, def, more) => param(lay, TONE, at, key, section, group, label, ui, def, more);
/** The four times and levels of an envelope at `at`. */
const adsr = (at, key, section, group, [a, d, s, r]) => [['Attack', a], ['Decay', d], ['Sustain', s], ['Release', r]].map(([label, def], i) => t(at + i, `${key}${label[0]}`, section, group, label, V.amount, def));
/** An LFO: wave, rate, delay, fade in, key sync from `at`. */
const lfo = (at, key, section, group) => [
  t(at, `${key}Wave`, section, group, 'Waveform', V.list(LFO_WAVES), 1, { help: 'TAP: trapezoid. S&H: sample and hold. RND: random' }), t(at + 1, `${key}Rate`, section, group, 'Rate', V.amount, 80),
  t(at + 2, `${key}Delay`, section, group, 'Delay', V.amount, 0), t(at + 3, `${key}Fade`, section, group, 'Fade In', V.amount, 0),
  t(at + 4, `${key}Sync`, section, group, 'Key Sync', V.onOff, 0, { help: 'ON: the LFO starts again with each key' }),
];
const depth = (at, key, section, group, label, def = 64) => t(at, key, section, group, label, V.depth, def);
const oscMain = (n) => {
  const b = n === 1 ? 0 : 0x23, k = `o${n}`, g = `OSC ${n}`;
  return [
    c(0x18 + n, `${k}On`, 'main', g, 'Switch', V.onOff, 1),
    t(b, `${k}Wave`, 'main', g, 'Waveform', V.list(WAVES), 0), t(b + 1, `${k}Level`, 'main', g, 'Level', V.amount, n === 1 ? 110 : 0),
    t(b + 2, `${k}Impact`, 'main', g, 'Impact', { min: 0, max: 40, format: (v) => (v / 10).toFixed(1) }, 0, { help: 'How sharp the attack of the oscillator is' }),
    t(b + 3, `${k}Coarse`, 'main', g, 'Coarse Tune', V.offset(16, 112, 64), 64, { help: 'In semitones' }), t(b + 4, `${k}Fine`, 'main', g, 'Fine Tune', V.offset(14, 114, 64), 64, { help: 'In cents' }),
    t(b + 5, `${k}Pw`, 'main', g, 'PW', V.depth, 64, { help: 'The shape of the wave. No effect on HQ-SAW' }),
    t(b + 6, `${k}Sub`, 'main', g, 'SUB OSC', V.amount, 0, { help: `More low end. No effect on HQ-SAW, HQ-SQR and NOISE. ${EVEN}` }),
  ];
};
const oscMod = (n) => {
  const b = n === 1 ? 0 : 0x23, k = `o${n}`, s = `osc${n}`;
  const envelope = (at, key, group, def) => [depth(b + at, `${k}${key}Depth`, s, group, 'Depth'), ...adsr(b + at + 1, `${k}${key}`, s, group, def)];
  return [
    ...lfo(b + 7, `${k}Lfo`, s, 'LFO'),
    depth(b + 0x0c, `${k}LfoPitch`, s, 'LFO', 'Pitch Depth'), depth(b + 0x0d, `${k}LfoPw`, s, 'LFO', 'PW Depth'), depth(b + 0x0e, `${k}LfoSub`, s, 'LFO', 'SUB OSC Depth'), depth(b + 0x0f, `${k}LfoLevel`, s, 'LFO', 'Level Depth'),
    ...envelope(0x10, 'Pitch', 'Pitch envelope', [0, 40, 0, 0]), ...envelope(0x15, 'PwEnv', 'PW envelope', [0, 40, 0, 0]), ...envelope(0x1a, 'SubEnv', 'SUB OSC envelope', [0, 40, 0, 0]),
    ...adsr(b + 0x1f, `${k}Amp`, s, 'Level envelope', [0, 64, 127, 0]),
  ];
};

const params = [
  ...nameParams(lay, COMMON),
  ...oscMain(1), ...oscMain(2),
  t(0x46, 'mod', 'main', 'Modulator', 'Type', V.list(MODS), 0, { help: 'RING, FM: OSC 2 acts on OSC 1. ENV RING: the envelope of OSC 2 sets the volume of OSC 1. OSC SYNC: OSC 1 follows OSC 2' }),
  t(0x47, 'hpf', 'main', 'HPF', 'Frequency', V.amount, 0),
  c(0x1b, 'tvfOn', 'main', 'TVF', 'Switch', V.onOff, 1),
  t(0x4b, 'slope', 'main', 'TVF', 'Filter Type', { options: [[0, '-12 dB/oct'], [1, '-24 dB/oct'], [NOT_READ, 'Not known']] }, 1, {
    help: 'The VariOS-8 takes this setting, but never reports it. After a read it is "Not known": the VariOS-8 keeps the type it has until you choose one here',
    send: (v, ctx, data) => (v === NOT_READ ? [] : filterSend(v, ctx, data)),
  }),
  t(0x48, 'cutoff', 'main', 'TVF', 'Frequency', V.amount, 127), t(0x49, 'reso', 'main', 'TVF', 'Resonance', V.amount, 0),
  t(0x4a, 'keyFollow', 'main', 'TVF', 'Key Follow', { min: 44, max: 84, format: (v) => (v > 64 ? `+${(v - 64) * 10}` : String((v - 64) * 10)) }, 64),
  c(0x1c, 'tvaOn', 'main', 'TVA', 'Switch', V.onOff, 1), t(0x5f, 'level', 'main', 'TVA', 'Level', V.amount, 100), ...adsr(0x60, 'amp', 'main', 'TVA', [0, 64, 127, 10]),
  c(0x0d, 'solo', 'main', 'Keyboard', 'Solo', V.onOff, 0, { help: 'ON: one note at a time' }),
  c(0x0e, 'portaOn', 'main', 'Keyboard', 'Portamento', V.onOff, 0), c(0x0f, 'portaTime', 'main', 'Keyboard', 'Portamento Time', V.amount, 30),
  c(0x12, 'velocity', 'main', 'Keyboard', 'Velocity Sens', V.depth, 96),
  c(0x13, 'bendUp', 'main', 'Bender', 'Bend Range Up', { min: 0, max: 48 }, 2, { help: 'In semitones' }), c(0x14, 'bendDown', 'main', 'Bender', 'Bend Range Down', { min: 0, max: 48 }, 2, { help: 'In semitones' }),
  c(0x15, 'bendLfo', 'main', 'Bender', 'Pitch LFO Depth', V.amount, 32, { help: `The pitch LFO depth of OSC 1 and 2. ${EVEN}` }),
  c(0x20, 'arpOn', 'main', 'Arpeggio', 'Switch', V.onOff, 0), c(0x21, 'arpMode', 'main', 'Arpeggio', 'Mode', V.list(['UP', 'DOWN', 'UP&DOWN', 'RANDOM']), 0),
  c(0x22, 'arpOctave', 'main', 'Arpeggio', 'Octave Range', V.offset(61, 67, 64), 64), c(0x10, 'tempo', 'main', 'Arpeggio', 'Tempo', V.tempo, 120, { help: 'Used while Clock Source on the Setup page is INT' }),
  ...oscMod(1), ...oscMod(2),
  ...lfo(0x4e, 'fLfo', 'tvf', 'LFO'), depth(0x4c, 'fLfoFreq', 'tvf', 'LFO', 'Frequency Depth'), depth(0x4d, 'fLfoReso', 'tvf', 'LFO', 'Resonance Depth'),
  depth(0x53, 'fEnvDepth', 'tvf', 'Frequency envelope', 'Depth'), ...adsr(0x54, 'fEnv', 'tvf', 'Frequency envelope', [0, 64, 64, 10]), depth(0x58, 'fEnvVelo', 'tvf', 'Frequency envelope', 'Velocity Sens'),
  depth(0x59, 'rEnvDepth', 'tvf', 'Resonance envelope', 'Depth'), ...adsr(0x5a, 'rEnv', 'tvf', 'Resonance envelope', [0, 64, 64, 10]), depth(0x5e, 'rEnvVelo', 'tvf', 'Resonance envelope', 'Velocity Sens'),

  c(0x1d, 'mfxOn', 'fx', 'Switches and sends', 'Multi effects', V.bypass, 0), c(0x1e, 'choOn', 'fx', 'Switches and sends', 'Chorus', V.bypass, 0), c(0x1f, 'revOn', 'fx', 'Switches and sends', 'Reverb', V.bypass, 0),
  c(0x16, 'mfxSend', 'fx', 'Switches and sends', 'MFX Send', V.amount, 127), c(0x17, 'choSend', 'fx', 'Switches and sends', 'Chorus Send', V.amount, 0), c(0x18, 'revSend', 'fx', 'Switches and sends', 'Reverb Send', V.amount, 40),
  e(0x00, 'mfxCho', 'Switches and sends', 'MFX to Chorus', V.amount, 0), e(0x01, 'mfxRev', 'Switches and sends', 'MFX to Reverb', V.amount, 0),
  e(0x10, 'ringFreq', 'Ring modulator', 'Frequency', V.amount, 60), e(0x11, 'ringBal', 'Ring modulator', 'Balance', V.balance, 0),
  e(0x20, 'eqLowF', 'Equalizer', 'Low Freq', V.lowFreq, 6), e(0x21, 'eqLowG', 'Equalizer', 'Low Gain', V.gain, 15), e(0x22, 'eqMidF', 'Equalizer', 'Mid Freq', V.midFreq, 13), e(0x23, 'eqMidG', 'Equalizer', 'Mid Gain', V.gain, 15), e(0x24, 'eqHighF', 'Equalizer', 'High Freq', V.highFreq, 1), e(0x25, 'eqHighG', 'Equalizer', 'High Gain', V.gain, 15),
  e(0x12, 'psGrade', 'Pitch shifter', 'Grade', { min: 0, max: 4, format: (v) => String(v + 1) }, 2, { help: 'Higher: more natural, with more delay' }), e(0x13, 'psCoarse', 'Pitch shifter', 'Coarse', V.offset(0, 24, 12), 12, { help: 'In semitones' }),
  e(0x14, 'psFine', 'Pitch shifter', 'Fine', { min: 0, max: 100, format: (v) => (v > 50 ? `+${2 * v - 100}` : String(2 * v - 100)) }, 50, { help: 'In cents' }), e(0x15, 'psBal', 'Pitch shifter', 'Balance', V.balance, 0),
  e(0x16, 'phManual', 'Phaser', 'Manual', V.amount, 64), e(0x17, 'phRate', 'Phaser', 'Rate', V.rate, 9), e(0x18, 'phDepth', 'Phaser', 'Depth', V.amount, 64), e(0x19, 'phReso', 'Phaser', 'Resonance', V.amount, 20), e(0x1a, 'phMix', 'Phaser', 'Mix Level', V.amount, 0),
  e(0x1b, 'dlyTime', 'Delay', 'Time', V.delayTime, 30), e(0x1c, 'dlyFb', 'Delay', 'Feedback', V.feedback, 64), e(0x1d, 'dlyLevel', 'Delay', 'Level', V.amount, 0), e(0x1e, 'dlyLow', 'Delay', 'Low Damp', V.damp, 36), e(0x1f, 'dlyHigh', 'Delay', 'High Damp', V.damp, 30),
  e(0x30, 'choType', 'Chorus', 'Type', V.list(['CHORUS', 'FLANGER']), 0), e(0x31, 'choRate', 'Chorus', 'Rate', V.rate, 11), e(0x32, 'choDepth', 'Chorus', 'Depth', V.amount, 50), e(0x33, 'choFb', 'Chorus', 'Feedback', V.feedback, 49), e(0x34, 'choPre', 'Chorus', 'Pre Delay', V.chorusDelay, 40),
  e(0x40, 'revLow', 'Reverb', 'Low Time', V.reverbTime, 26, { help: 'The steps of the program: 0.31 to 0.46 s, then 2 s' }), e(0x41, 'revHigh', 'Reverb', 'High Time', V.reverbTime, 24), e(0x42, 'revPre', 'Reverb', 'Pre Delay', V.reverbDelay, 20), e(0x43, 'revDensity', 'Reverb', 'Density', { min: 0, max: 99 }, 80),
  e(0x44, 'revSize', 'Reverb', 'Room Size', V.roomSize, 30), e(0x45, 'revLowDamp', 'Reverb', 'Low Damp', V.damp, 36), e(0x46, 'revHighDamp', 'Reverb', 'High Damp', V.damp, 28), e(0x47, 'revPost', 'Reverb', 'Post HC Freq', V.postFreq, 17), e(0x48, 'revChorus', 'Reverb', 'Chorus', V.amount, 0, { help: 'Modulation of the reverb' }),
];
const filterSend = param(lay, TONE, 0x4b, 'x', '', '', '', {}).send;
const P = new Map(params.map((p) => [p.key, p]));

// ------------------------------------------------------------------ Head Library
// The program's own names are the V-Synth's (HQ-SQR, TAP), so its names stand for both.
const NAMING = 'roland-vsynth-xt', ID = 'roland-varios-8', FAMILY = 'roland-varios';
const OSC_IDS = featureIds('osc-wave', P.get('o1Wave').options, NAMING), OSC_FEATS = optionFeatures('osc-wave', P.get('o1Wave').options, NAMING);
const LFO_IDS = featureIds('lfo-wave', P.get('fLfoWave').options, NAMING), LFO_FEATS = optionFeatures('lfo-wave', P.get('fLfoWave').options, NAMING);
const bi = (v) => (v - 64) / 63, fromBi = (x) => clamp(64 + (x ?? 0) * 63, 1, 127), u7 = (x) => clamp((x ?? 0) * 127, 0, 127);

function toCommon(d) {
  const g = (k) => readParam(d, P.get(k));
  const env = (k) => ({ attack: unit(g(`${k}A`)), decay: unit(g(`${k}D`)), sustain: unit(g(`${k}S`)), release: unit(g(`${k}R`)) });
  const osc = [1, 2].map((n) => ({
    on: !!g(`o${n}On`), wave: OSC_IDS[g(`o${n}Wave`)], coarse: g(`o${n}Coarse`) - 64, fine: g(`o${n}Fine`) - 64, level: g(`o${n}On`) ? unit(g(`o${n}Level`)) : 0,
    pulseWidth: bi(g(`o${n}Pw`)), pwmDepth: bi(g(`o${n}LfoPw`)),
  }));
  const mod = MODS[g('mod')];
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: g('solo') ? 'mono' : 'poly', portamento: { on: !!g('portaOn'), time: unit(g('portaTime')) }, bendUp: g('bendUp'), bendDown: g('bendDown') },
    osc, mix: { balance: osc[1].level - osc[0].level, ring: /RING/.test(mod), crossMod: mod === 'FM' ? 0.5 : 0, sync: mod === 'OSC SYNC' },
    pitch: { envDepth: bi(g('o1PitchDepth')), lfo1: bi(g('o1LfoPitch')), env: { attack: unit(g('o1PitchA')), decay: unit(g('o1PitchD')) }, target: 'osc1+2' },
    ...(g('tvfOn') ? { filter: {
      type: 'lpf', ...(g('slope') === NOT_READ ? {} : { slope: g('slope') ? 24 : 12 }), cutoff: unit(g('cutoff')), resonance: unit(g('reso')), keyTrack: (g('keyFollow') - 64) / 20,
      lfo1: bi(g('fLfoFreq')), envDepth: bi(g('fEnvDepth')), env: env('fEnv'),
    } } : {}),
    amp: { level: unit(g('level')), lfo1: bi(g('o1LfoLevel')), env: env('amp'), pan: 'off' },
    lfo: [{ wave: LFO_IDS[g('o1LfoWave')], rate: unit(g('o1LfoRate')), fade: unit(g('o1LfoFade')) }],
    effects: {
      ...(g('choOn') && g('choSend') ? { modulation: { type: P.get('choType').options[g('choType')][1], level: unit(g('choSend')) } } : {}),
      ...(g('mfxOn') && g('dlyLevel') ? { delay: { type: 'delay', time: unit(g('dlyTime'), 105), feedback: Math.abs(2 * g('dlyFb') - 98) / 98, level: unit(g('dlyLevel')) } } : {}),
      ...(g('revOn') && g('revSend') ? { reverb: { type: 'hall', level: unit(g('revSend')) } } : {}),
    },
    extra: { family: FAMILY, model: ID, match: hashBytes(d.subarray(12)) },
  };
}

function fromCommon(src, base) {
  const d = Uint8Array.from(base), r = emptyReport(), choices = [];
  const set = (k, v, what) => { if (v === undefined || v === null || Number.isNaN(v)) return; writeParam(d, P.get(k), v); if (what) r.mapped.push(what); };
  const env = (k, x, what) => { if (!x) return; set(`${k}A`, u7(x.attack), what); set(`${k}D`, u7(x.decay), what); if (x.sustain !== undefined) set(`${k}S`, u7(x.sustain), what); if (x.release !== undefined) set(`${k}R`, u7(x.release), what); };
  const v = src.voice || {};
  if (v.mode) { set('solo', v.mode === 'poly' || v.mode === 'unison' ? 0 : 1, 'Solo'); if (v.mode === 'unison') r.dropped.push('Unison (the VariOS-8 has no unison mode)'); }
  if (v.portamento) { set('portaOn', v.portamento.on ? 1 : 0, 'Portamento'); set('portaTime', u7(v.portamento.time), 'Portamento'); }
  if (v.bendUp !== undefined) set('bendUp', clamp(v.bendUp, 0, 48), 'Bend range'); if (v.bendDown !== undefined) set('bendDown', clamp(v.bendDown, 0, 48), 'Bend range');
  const list = src.osc || [];
  if (list.length > 2) r.dropped.push(`Oscillators 3 to ${list.length} (the VariOS-8 has two)`);
  for (const n of [1, 2]) {
    const o = list[n - 1];
    if (!o) { if (list.length) { set(`o${n}On`, 0); set(`o${n}Level`, 0); } continue; }
    set(`o${n}On`, o.on === false || o.level === 0 ? 0 : 1);
    if (o.wave) set(`o${n}Wave`, placeFeatureReported(r, choices, `OSC ${n} wave`, 'osc-wave', o.wave, OSC_FEATS, 'saw', { param: `o${n}Wave` }));
    const semis = typeof o.coarse === 'number' ? o.coarse + 12 * (v.octave || 0) : 12 * (v.octave || 0);
    set(`o${n}Coarse`, clamp(64 + semis, 16, 112), `OSC ${n} tuning`);
    if (o.fine !== undefined) set(`o${n}Fine`, clamp(64 + o.fine, 14, 114), `OSC ${n} tuning`);
    const bal = src.mix?.balance ?? 0;
    set(`o${n}Level`, u7(o.level ?? (n === 1 ? Math.min(1, 1 - bal) : Math.min(1, 1 + bal)) * 0.87), `OSC ${n} level`);
    if (o.pulseWidth !== undefined) set(`o${n}Pw`, fromBi(o.pulseWidth), `OSC ${n} pulse width`);
    if (o.pwmDepth !== undefined) set(`o${n}LfoPw`, fromBi(o.pwmDepth), `OSC ${n} pulse width`);
  }
  const m = src.mix || {}, kinds = [m.sync && 'OSC SYNC', m.ring && 'RING', m.crossMod > 0 && 'FM'].filter(Boolean);
  set('mod', Math.max(0, MODS.indexOf(kinds[0])), kinds.length ? 'Modulator' : null);
  if (kinds.length > 1) r.dropped.push(`${kinds.slice(1).join(', ')} (the VariOS-8 has one modulator)`);
  if (src.pitch) for (const n of src.pitch.target === 'osc2' ? [2] : [1, 2]) {
    if (src.pitch.envDepth !== undefined) set(`o${n}PitchDepth`, fromBi(src.pitch.envDepth), 'Pitch envelope');
    if (src.pitch.env) { set(`o${n}PitchA`, u7(src.pitch.env.attack), 'Pitch envelope'); set(`o${n}PitchD`, u7(src.pitch.env.decay), 'Pitch envelope'); set(`o${n}PitchS`, 0); }
    if (src.pitch.lfo1 !== undefined) set(`o${n}LfoPitch`, fromBi(src.pitch.lfo1), 'Pitch LFO');
  }
  const f = src.filter;
  if (f && f.type === 'hpf') {
    set('tvfOn', 0); set('hpf', u7(f.cutoff), 'High-pass filter');
    if (f.resonance || f.envDepth || f.lfo1) r.dropped.push('Resonance, envelope and LFO of the high-pass filter (the HPF has a frequency only)');
  } else if (f) {
    set('tvfOn', 1); set('hpf', 0);
    if (f.type && f.type !== 'lpf') r.approximated.push(`Filter ${f.type} → low pass`);
    set('slope', f.slope === undefined || f.slope >= 18 ? 1 : 0, 'Filter type');
    set('cutoff', u7(f.cutoff ?? 1), 'Cutoff'); set('reso', u7(f.resonance), 'Resonance');
    if (f.keyTrack !== undefined) set('keyFollow', clamp(64 + f.keyTrack * 20, 44, 84), 'Key follow');
    if (f.envDepth !== undefined) set('fEnvDepth', fromBi(f.envDepth), 'Filter envelope');
    if (f.lfo1 !== undefined) set('fLfoFreq', fromBi(f.lfo1), 'Filter LFO');
    env('fEnv', f.env, 'Filter envelope');
  }
  if (src.amp) { if (src.amp.level !== undefined) set('level', u7(src.amp.level), 'Level'); env('amp', src.amp.env, 'Amp envelope'); if (src.amp.lfo1 !== undefined) { set('o1LfoLevel', fromBi(src.amp.lfo1), 'Level LFO'); set('o2LfoLevel', fromBi(src.amp.lfo1)); } }
  const l = src.lfo?.[0];
  if (l) for (const [i, k] of ['o1Lfo', 'o2Lfo', 'fLfo'].entries()) { // the shared LFO becomes the LFO of each part
    if (l.wave) set(`${k}Wave`, i ? d[P.get('o1LfoWave').offset] : placeFeatureReported(r, choices, 'LFO wave', 'lfo-wave', l.wave, LFO_FEATS, 'triangle', { param: 'o1LfoWave' }));
    if (l.rate !== undefined) set(`${k}Rate`, u7(l.rate), 'LFO rate'); if (l.fade !== undefined) set(`${k}Fade`, u7(l.fade), 'LFO fade');
  }
  if (src.lfo?.[1]?.rate !== undefined && src.lfo[1].target) r.dropped.push('LFO 2');
  const x = src.effects || {};
  set('mfxOn', x.delay ? 1 : 0); set('choOn', x.modulation ? 1 : 0); set('revOn', x.reverb ? 1 : 0);
  if (x.modulation) {
    const kind = effectKind(x.modulation.type);
    set('choType', kind === 'flanger' ? 1 : 0); set('choSend', u7(x.modulation.level ?? 0.6), 'Chorus');
    if (kind !== 'chorus' && kind !== 'flanger') r.approximated.push(`${x.modulation.type} → CHORUS`);
  }
  if (x.delay) { set('mfxSend', 127); set('dlyTime', clamp((x.delay.time ?? 0.35) * 105, 0, 105), 'Delay'); set('dlyFb', clamp(49 + (x.delay.feedback ?? 0.3) * 49, 0, 98), 'Delay'); set('dlyLevel', u7(x.delay.level ?? 0.4), 'Delay'); }
  if (x.reverb) set('revSend', u7(x.reverb.level ?? 0.4), 'Reverb');
  if (src.tone && (src.tone.bass || src.tone.treble)) r.dropped.push('Tone controls');
  return { data: d, report: tidy(r), ...(choices.length ? { choices } : {}) };
}

// ------------------------------------------------------------------ the definition
const def = variosDef({
  program: 'VariOS-8', file: 'VPD-01', folder: 'VA.prj', lay, FW: VARIOS8_FW, mfx: 37, clockInt: 1, seconds: 1.2,
  safe: [[COMMON, 0, 0x25], [TONE, 0, 0x47], [TONE, 0x4e, 5], [TONE, 0x54, 5], [TONE, 0x5a, 10], [EFFECT, 0, 2]], params, toCommon, fromCommon,
  clockHelp: 'INT: the arpeggio runs at the patch tempo. MIDI: it follows MIDI clock',
  sections: [{ key: 'main', label: 'Main' }, { key: 'osc1', label: 'OSC 1 modulation' }, { key: 'osc2', label: 'OSC 2 modulation' }, { key: 'tvf', label: 'TVF modulation' }, { key: 'fx', label: 'Effects' }],
  groupInfo: { Equalizer: { eq: { range: 15, bands: [{ type: 'lowshelf', freq: 'eqLowF', gain: 'eqLowG', label: 'Low' }, { type: 'peak', freq: 'eqMidF', gain: 'eqMidG', q: 1, label: 'Mid' }, { type: 'highshelf', freq: 'eqHighF', gain: 'eqHighG', label: 'High' }] } } },
  note: 'Edits the patch that plays now (the temporary patch): you hear each change at once. The multi effects run in the order ring modulator, equalizer, pitch shifter, phaser, delay.',
  slotNote: 'The filter type is not reported: it stays as the VariOS-8 has it until you choose one.',
  coverage: 'Edits the setup, the temporary patch and the 128 user patches of the VariOS-8 program, version 1.20. Opens its .p00 patch files. Checked against the program in an emulator, not on hardware. The filter type can be set but not read. It is not an editor for the VariOS\'s own program (sampling and playback).',
  generator: {
    parts: [{ key: 'osc', label: 'Oscillators', groups: ['OSC 1', 'OSC 2', 'Modulator'] }, { key: 'filter', label: 'Filter', groups: ['HPF', 'TVF'] }, { key: 'amp', label: 'TVA', groups: ['TVA'] }, { key: 'play', label: 'Keyboard and bender', groups: ['Keyboard', 'Bender'] }, { key: 'arp', label: 'Arpeggio', groups: ['Arpeggio'] },
      { key: 'osc1', label: 'OSC 1 modulation', sections: ['osc1'] }, { key: 'osc2', label: 'OSC 2 modulation', sections: ['osc2'] }, { key: 'tvf', label: 'TVF modulation', sections: ['tvf'] }, { key: 'fx', label: 'Effects', sections: ['fx'] }],
    range: (p) => (p.key === 'slope' ? { values: [0, 1] } : null),
  },
  demos: [
    ['Demo Pad', { o1Wave: 5, o2Wave: 0, o2Level: 90, o2Fine: 72, cutoff: 70, reso: 20, fEnvDepth: 90, fEnvA: 60, ampA: 50, ampR: 70, choOn: 1, choSend: 90, revOn: 1 }],
    ['Demo Bass', { o1Wave: 1, o1Coarse: 52, o1Sub: 80, cutoff: 40, reso: 45, fEnvDepth: 100, fEnvD: 40, fEnvS: 0, solo: 1, portaOn: 1 }],
    ['Demo Sync', { o2Level: 60, mod: 4, o1PitchDepth: 100, o1PitchD: 60, cutoff: 110, mfxOn: 1, dlyLevel: 50 }],
    ['Demo Arp', { o1Wave: 1, cutoff: 60, reso: 60, ampD: 40, ampS: 0, arpOn: 1, arpMode: 2, arpOctave: 66, tempo: 132 }],
  ],
});
export default def;
