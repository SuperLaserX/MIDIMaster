// What the bytes of an Ensoniq ASR-X sound, drum kit, track setup and system block mean, and how the unit shows them: names, ranges
// and value texts are the parameter tables of its own software 2.67 (docs/devices/ensoniq-asrx.md). The blocks are those of the MR
// units, whose module gives the sizes, places, effects and value helpers (ensoniq-mr-params.js); a wave, bank or list of its own is here.
import { programList } from '../generic/program-list.js';
import { CHORUS, REVERB, TUNINGS, CONTROLLERS, CATEGORIES, GM_ALIAS } from './ensoniq-mr-fw.js';
import { WAVES, SOUNDS, REVERBS } from './ensoniq-asrx-fw.js';
import * as MR from './ensoniq-mr-params.js';

export * from './ensoniq-mr-params.js';
const { shown, plusMinus, signed, num, list, upTo, DIVISIONS, TRACK, KEY_LIST, OFF_ON, CONTROL, bend, put16, s16, layerAt, keyName, PARTS, PART, KEYS, FIRST_KEY, KEY_AT, KEY_SIZE, FX, COUNT, LAYERS, INSERT, waveValue, setWave } = MR;
export const SYSTEM_SIZES = [170, 64]; // software 2.67, 1.12
export const RAM = [0, 1], SCRATCH = 126;

const sign = (v) => (v > 0 ? `+${v}` : String(v)), three = (v) => String(v).padStart(3, '0');
const pan = (v) => (v ? `${v < 0 ? 'Left -' : 'Right +'}${String(Math.abs(v)).padStart(2, '0')}` : 'Center');

// ------------------------------------------------------------------ the insert effect: the MR units', two texts apart
const typo = (o) => (o.format && /^29% <L/.test(o.format(45)) ? { ...o, format: (v) => (v === 45 ? o.format(v).replace('29%', '19%') : o.format(v)), parse: (t) => (/^\s*19%/.test(t) && !/>/.test(t) ? 45 : o.parse(t)) } : o);
const insert = (o, common) => MR.insertParams(o, common).map((p) => (p.dynamic ? { ...p, dynamic: (d, ctx) => typo(p.dynamic(d, ctx) ?? {}) } : p));

// ------------------------------------------------------------------ waves: the unit's own and those of the expansion boards it takes
const OWN = Object.entries(WAVES).map(([c, text]) => [c, text.split('|').map((x) => [parseInt(x.slice(0, 7), 16), x.slice(7)])]);
export const CLASSES = { rack: [...OWN, ...MR.CLASSES.rack.slice(MR.BUILT_IN.rack)] };
export const BUILT_IN = OWN.length;
const waveIndex = new Map(), waveNames = new Map();
CLASSES.rack.forEach(([, w], c) => w.forEach(([v, n]) => { if (!waveIndex.has(v)) { waveIndex.set(v, c); waveNames.set(v, n); } }));
export const classOf = (v) => waveIndex.get(v) ?? -1;
export const waveName = (v) => waveNames.get(v) ?? `Wave ${v >>> 16} (${(v & 0xffff).toString(16).padStart(4, '0')})`;

// ------------------------------------------------------------------ a sound
export const SOURCES = ['Off', 'Full Amt', 'LFO', 'Stepped', 'Smoothed', 'Env1', 'Env2', 'Env3', 'Velocity', 'Vel+Press', 'MIDI Key#', 'Keyboard', 'Pressure', 'PitchWhl', 'ModWheel', 'Whl+Press', 'FootPedal', 'Sustain', 'Sostenuto', 'SysCTRL1', 'SysCTRL2', 'SysCTRL3', 'SysCTRL4', 'PatchSel'];
export const FILTERS = ['2PoleLP/2PoleHP', '3PoleLP/1PoleHP', '2PoleLP/2PoleLP', '3PoleLP/1PoleLP', 'Resonant2LP/2LP', 'Resonant2BP/2BP', 'FilterBypass'];
export const LFO_WAVES = ['Triangle', 'Sine+Tri', 'Sine', 'Pos-Tri', 'Pos-Sine', 'Sawtooth', 'Square', 'Pos-Saw', 'Pos-Ramp'];
const CURVES = ['QuickRise', 'Convex1', 'Convex2', 'Convex3', 'Linear', 'Concave1', 'Concave2', 'Concave3', 'Concave4', 'LateRise'];
const EIGHTHS = ['-2', '-15/8', '-7/4', '-13/8', '-3/2', '-11/8', '-5/4', '-9/8', 'Invert', '-7/8', '-3/4', '-5/8', '-1/2', '-3/8', '-1/4', '-1/8', 'Off', '1/8', '1/4', '3/8', '1/2', '5/8', '3/4', '7/8', 'Normal', '9/8', '5/4', '11/8', '3/2', '13/8', '7/4', '15/8', '2'];
const KEYTRACK = TRACK.map(([v], i) => [v, EIGHTHS[i]]);
const BUSES = list(['Insert', 'Chorus', 'LightReverb', 'MediumReverb', 'WetReverb', 'Dry']);
const envName = ['pitch', 'filter', 'volume'];
export const envGroup = (n, e) => `Layer ${n + 1} Env${e} (${envName[e - 1]})`;
/** Bank 1 of these units' choices is not offered by the panel: shown only where a sound or kit has it. */
const withNow = (all, v, text) => (all.some(([x]) => x === v) ? all : [...all, [v, text(v)]]);

function layerParams(n) {
  const at = layerAt(n), out = [], classes = CLASSES.rack, there = (d) => n < d[COUNT];
  const add = (key, label, group, o, more) => {
    const dyn = more.dynamic;
    out.push({ key: `l${n + 1}${key}`, label, group, section: `layer${n + 1}`, layer: n, ...(o === null ? {} : { offset: at + o }), ...more, dynamic: (d, ctx) => (there(d) ? dyn?.(d, ctx) ?? { hidden: false } : { hidden: true }) });
  };
  const src = (key, label, group, o) => add(key, label, group, o, { size: 1, options: list(SOURCES) });
  const amt = (key, label, group, o) => add(key, label, group, o, signed(-127, 127));
  let G = 'Layer';
  add('on', 'Layer Enable', G, 0x0a, { size: 1, options: OFF_ON });
  add('vol', 'Volume', G, 0x15, { size: 1, bits: 8, signed: true, ...shown((v) => `${sign(v)}dB`, -72, 14) }); add('pan', 'Pan', G, 0x16, { size: 1, bits: 8, signed: true, ...shown(pan, -64, 63) });
  add('bus', 'FX Bus', G, 0x1d, { size: 1, options: BUSES.slice(0, 5), help: 'Used when the sound\'s own bus is Default.' });
  add('delay', 'Delay', G, 0x13, { size: 2, bits: 16, min: 0, max: 9999, get: (d) => (d[at + 0x13] << 8) | d[at + 0x14], set: (d, v) => put16(d, at + 0x13, v), spot: () => at + 0x13, help: 'Between the key and the layer.' });
  add('mono', 'Voice Mode', G, 0x19, { size: 1, options: [[0, 'Poly'], [1, 'Mono']] }); add('glide', 'Glide Mode', G, 0x1a, { size: 1, options: OFF_ON }); add('glidetime', 'Glide Time', G, 0x1b, num(0, 127));
  add('group', 'Key Group Assign', G, 0x1c, { size: 1, options: [[0, 'Off'], ...upTo(16).map((v) => [v + 1, String(v + 1)])], help: 'Layers of one group cut each other off, as a closed hi-hat the open one.' });
  add('bend', 'PitchBend Enable', G, 0x65, { size: 1, shift: 0, bits: 1, options: OFF_ON }); add('sustain', 'Sustain Pedal', G, 0x65, { size: 1, shift: 1, bits: 1, options: OFF_ON });
  G = 'When it plays';
  add('low', 'Key Range Lo', G, 0x10, { size: 1, options: KEY_LIST }); add('high', 'Key Range Hi', G, 0x0f, { size: 1, options: KEY_LIST });
  add('vlow', 'Vel Range Lo', G, 0x12, num(0, 127)); add('vhigh', 'Vel Range Hi', G, 0x11, num(0, 127));
  add('trig', 'TriggerKey', G, 0x0e, { size: 1, options: [[0x90, 'NoteOn'], [0x80, 'NoteOff']] });
  add('ctl', 'TriggerCtrl', G, 0x0b, { size: 1, options: upTo(121).map((v) => [v, CONTROL(v)]), help: 'The layer plays only while this controller is within the two limits.' });
  add('clow', 'TriggerCtrlLo', G, 0x0d, num(0, 127)); add('chigh', 'TriggerCtrlHi', G, 0x0c, num(0, 127));
  G = 'Wave';
  add('class', 'Class', G, null, { min: -1, max: classes.length - 1, options: list(classes.map(([c]) => c)), get: (d) => classOf(waveValue(d, at)), set: (d, c) => { if (c >= 0 && c !== classOf(waveValue(d, at))) setWave(d, at, classes[c][1][0][0]); }, spans: () => [[at + 0x4c, 4]], relayout: true, help: 'EXP: waves of an expansion board.',
    dynamic: (d) => (classOf(waveValue(d, at)) < 0 ? { options: [[-1, 'Own samples'], ...list(classes.map(([c]) => c))] } : {}) });
  add('wave', 'Wave', G, null, { min: 0, max: 0xffffffff, options: classes[0][1], get: (d) => waveValue(d, at), set: (d, v) => setWave(d, at, v), spans: () => [[at + 0x4c, 4]],
    dynamic: (d) => { const v = waveValue(d, at), c = classOf(v); return { options: c < 0 ? [[v, waveName(v)]] : classes[c][1] }; } });
  add('back', 'PlayMode', G, 0x50, { size: 1, options: [[0, 'Forward'], [1, 'Backward']] });
  add('shift', 'WaveShift', G, 0x51, { size: 1, bits: 8, signed: true, min: -64, max: 63 }); add('shiftmode', 'WaveShift Mode', G, 0x52, { size: 1, options: list(['Off', 'Shift All', 'Stretch', 'Pick One', 'Shift Vel']), help: 'Which part of the wave\'s samples each key plays.' });
  add('start', 'StartToEnd Index', G, 0x53, num(0, 127)); src('startsrc', 'IndxModSrc', G, 0x54); amt('startamt', 'Index ModAmt', G, 0x55);
  G = 'Pitch';
  add('semi', 'SemitoneTuning', G, 0x17, { size: 1, bits: 8, signed: true, ...shown((v) => `${sign(v)}st`, -64, 63) }); add('fine', 'Fine Tuning', G, 0x18, { size: 1, bits: 8, signed: true, ...plusMinus(-127, 127) });
  add('track', 'Keybd Track', G, 0x32, { size: 1, bits: 8, signed: true, options: [...KEYTRACK, [17, 'PitchTbl']] });
  amt('pitchenv', 'Env1PitchModAmt', G, 0x30); add('pitchlfo', 'LFO Pitch ModAmt', G, 0x31, num(0, 127));
  src('pitchsrc', 'PtchModSrc', G, 0x33); amt('pitchamt', 'Pitch ModAmt', G, 0x34); add('pitchrange', 'Pitch ModRange', G, 0x35, { size: 1, ...shown((v) => `${v}st`, 0, 64) });
  G = 'Filter';
  add('filter', 'Mode', G, 0x37, { size: 1, options: list(FILTERS), relayout: true }); add('link', 'Link', G, 0x38, { size: 1, options: [[0, 'Independent'], [1, 'FLT2 uses FLT1']] });
  for (const [f, o] of [[1, 0x39], [2, 0x42]]) {
    G = `Filter ${f}`;
    add(`fc${f}`, 'Filter Cutoff', G, o, num(0, 127)); add(`q${f}`, 'Resonance (Q)', G, o + 1, num(0, 50, { help: 'Heard with the two Resonant modes.' })); add(`fc${f}env`, 'Env2CutoffModAmt', G, o + 2, num(0, 127));
    src(`fc${f}src`, 'Cut ModSrc', G, o + 3); amt(`fc${f}amt`, 'Cutoff ModAmt', G, o + 4);
    add(`fc${f}key`, 'Keybd Track', G, o + 5, { size: 1, bits: 8, signed: true, options: KEYTRACK }); add(`fc${f}break`, 'TrackBreakpoint', G, o + 6, { size: 1, options: KEY_LIST });
  }
  G = 'Amplitude';
  src('ampsrc', 'Vol ModSrc', G, 0x58); amt('ampamt', 'Volume ModAmt', G, 0x59); src('pansrc', 'Pan ModSrc', G, 0x5a); amt('panamt', 'Pan ModAmt', G, 0x5b);
  add('roll', 'Rolloff Mode', G, 0x5e, { size: 1, options: list(['Off', 'Below', 'Above']), help: 'Quieter below or above the key.' }); add('rollkey', 'Roll Breakpoint', G, 0x5d, { size: 1, options: KEY_LIST }); add('slope', 'Roll Slope', G, 0x5c, num(0, 127));
  for (const [e, o] of [[1, 0x6c], [2, 0x80], [3, 0x94]]) {
    G = envGroup(n, e);
    ['t0', 'l1', 't1', 'l2', 't2', 'l3', 't3', 'l4', 't4'].forEach((k, i) => add(`e${e}${k}`, ['Attack Time (1)', 'Attack Level (1)', 'Ramp Time (2)', 'Ramp Level (2)', 'Ramp Time (3)', 'Ramp Level (3)', 'Decay Time (4)', 'Sustain Level (4)', 'Release Time (5)'][i], G, o + 1 + i, num(0, k[0] === 't' ? 99 : 127)));
    add(`e${e}mode`, 'Envelope Mode', G, o + 13, { size: 1, options: list(['Normal', 'Finish', 'Repeat']), help: 'Finish: plays to its end after the key is let go. Repeat: starts again from the peak while it is held.' });
    add(`e${e}lev`, 'VelLevels ModAmt', G, o + 10, num(0, 127)); add(`e${e}att`, 'VelAtckTimeModAmt', G, o + 11, num(0, 99)); add(`e${e}curve`, 'Vel Curve', G, o + 14, { size: 1, options: list(CURVES) });
    add(`e${e}key`, 'Keybd TimeScaling', G, o + 12, num(0, 99)); amt(`e${e}rel`, 'VelRelTimModAmt', G, o);
  }
  G = 'LFO and noise';
  add('lfowave', 'LFO Shape', G, 0xa8, { size: 1, options: list(LFO_WAVES) }); add('lforate', 'LFO Rate', G, 0xaa, num(0, 99)); add('lfosync', 'LFO Sync', G, 0xb2, { size: 1, options: list(DIVISIONS), help: 'Normal: the rate. Else a note of the tempo.' });
  add('lfodepth', 'LFO Depth', G, 0xa9, num(0, 127)); add('lfodelay', 'LFO Delay Time', G, 0xab, num(0, 99)); add('lfophase', 'LFO Start Phase', G, 0xac, num(0, 127)); add('lforetrig', 'LFO Key Restart', G, 0xb1, { size: 1, options: OFF_ON });
  src('lfodsrc', 'DpthModSrc', G, 0xad); amt('lfodamt', 'LFODepth ModAmt', G, 0xae); src('lforsrc', 'RateModSrc', G, 0xaf); amt('lforamt', 'LFO Rate ModAmt', G, 0xb0);
  add('noise', 'NoiseSource Rate', G, 0x61, num(0, 127)); add('noisesync', 'Noise Sync', G, 0x67, { size: 1, options: list(DIVISIONS) });
  return out;
}

const PREFS = list(['None', 'DEMO-SND', 'USER-SND', 'USER&DEMO']);
export function soundParams() {
  const own = (key, label, offset, more) => ({ key, label, group: 'Sound', section: 'sound', offset, size: 1, ...more });
  return [
    { key: 'layers', label: 'Layers', group: 'Sound', section: 'sound', get: (d) => d[COUNT], options: upTo(LAYERS).map((v) => [v + 1, String(v + 1)]), set: MR.setLayers, relayout: true, whole: true, help: 'Layers added start as a copy of the last one.' },
    own('bus', 'Alt Bus', 0x1d, { options: list(['Default', 'Chorus', 'LightReverb', 'MediumReverb', 'WetReverb', 'Dry']), help: 'Default: the FX Bus of each layer.' }),
    own('category', 'SoundFinder', 0x23, { shift: 0, bits: 6, options: list(CATEGORIES) }), own('pref', 'FinderPref', 0x23, { shift: 6, bits: 2, options: PREFS }),
    own('alias', 'GM Alias', 0x20, { options: list(GM_ALIAS), help: 'The General MIDI sound it stands for.' }),
    own('tuning', 'PitchTbl', 0x18, { options: list(TUNINGS) }), own('bendup', 'Pitch Bend Up', 0x19, { bits: 8, signed: true, options: bend(true) }), own('benddown', 'Pitch Bend Down', 0x1a, { bits: 8, signed: true, options: bend(false) }),
    own('held', 'PitchBendMode', 0x21, { options: [[0, 'Normal'], [1, 'Held']], help: 'Held: bends only the keys held down.' }), own('restrike', 'RestrikeLimt', 0x22, { options: [[0, 'Default'], ...upTo(16).map((v) => [v + 1, String(v + 1)])], help: 'How many voices a layer keeps for one key struck again.' }),
    ...insert({ at: INSERT + 0x16, mod: INSERT + 8, none: true, which: MR.soundInsert, set: MR.setSoundInsert, mix: [['inmix', 'Input Mix', INSERT + 0x14, 20], ['inrev', 'GlobalReverb Amt', INSERT + 0x13, ''], ['incho', 'Chorus Mix', INSERT + 0x12, 20]] }, { section: 'effect', whole: true }),
    ...upTo(LAYERS).flatMap(layerParams),
  ];
}

// ------------------------------------------------------------------ sounds by bank and number
const NAMES = Object.fromEntries(Object.entries(SOUNDS).map(([b, t]) => [b, t.split('|')]));
export const bankLabel = (b) => (RAM.includes(b) ? `RAM${three(b)}` : b === SCRATCH ? 'ScratchPad' : `${b < 23 ? 'ROM' : b < 96 ? 'EXP' : 'CRD'}${b < 23 ? String(b).padStart(2, '0') : three(b)}`);
/** Names of a bank's sounds as the unit holds them ('' an empty place), or null for memory and boards. The first argument is the MR modules'. */
export const romNames = (_keys, bank) => NAMES[bank] ?? null;
export const ROM_BANKS = () => Object.keys(NAMES).map(Number);
const plain = (n) => String(n).replace(/^\*/, '').trim();
export function soundName(_keys, bank, n, ctx) {
  if (bank === SCRATCH) return n === 0 ? 'ScratchPad' : '';
  return NAMES[bank] ? plain(NAMES[bank][n] ?? '') : ctx?.names?.sound?.get?.(`${bank}:${n}`) || ctx?.names?.kit?.get?.(`${bank}:${n}`) || '';
}
const BANKS = [...RAM, 8, 9, 10, ...upTo(12).map((i) => i + 23), SCRATCH].map((b) => [b, bankLabel(b)]);
const programs = new Map();
export function programOptions(bank, ctx) {
  const rom = NAMES[bank];
  if (rom && programs.has(bank)) return programs.get(bank);
  const out = upTo(bank === SCRATCH ? 1 : 128).map((n) => [n, soundName(null, bank, n, ctx)]).filter(([, t]) => t || !rom).map(([n, t]) => [n, `${three(n)} ${t}`.trim()]);
  if (rom) programs.set(bank, out);
  return out;
}
function bankAndProgram(o, add) {
  add('bank', 'Bank', { offset: o, size: 1, options: BANKS, relayout: true, spans: () => [[o, 2]], dynamic: (d) => ({ options: withNow(BANKS, d[o], bankLabel) }),
    after: (d) => { const all = programOptions(d[o], null); if (all.length && !all.some(([n]) => n === d[o + 1])) d[o + 1] = all[0][0]; } });
  add('program', 'Sound', { offset: o + 1, size: 1, spans: () => [[o, 2]], ...programList({ object: 'sound', count: 128 }), dynamic: (d, ctx) => ({ options: withNow(programOptions(d[o], ctx), d[o + 1], (v) => `${three(v)} (empty)`) }) });
}

// ------------------------------------------------------------------ a drum kit
const PAD_BUSES = BUSES.filter(([v]) => v !== 1);
export function kitParams(base = 0) {
  return [
    ...(base ? [] : [{ key: 'category', label: 'Kit Category', group: 'Kit', offset: 0x18, size: 1, shift: 0, bits: 6, options: list(CATEGORIES) }, { key: 'pref', label: 'Kit Attributes', group: 'Kit', offset: 0x18, size: 1, shift: 6, bits: 2, options: PREFS }]),
    ...upTo(KEYS).flatMap((k) => {
      const o = base + KEY_AT + k * KEY_SIZE, note = FIRST_KEY + k, out = [];
      const add = (key, label, more) => out.push({ key: `k${key}${note}`, label, group: `Pad ${keyName(note)}`, ...more });
      bankAndProgram(o, add);
      add('vol', 'Pad Volume', { offset: o + 3, size: 1, bits: 8, signed: true, ...shown((v) => `${sign(v)}dB`, -50, 14) }); add('pan', 'Pad Pan', { offset: o + 2, size: 1, bits: 8, signed: true, ...shown(pan, -64, 63) });
      add('bus', 'FX Bus', { offset: o + 5, size: 1, options: PAD_BUSES, dynamic: (d) => ({ options: withNow(PAD_BUSES, d[o + 5], () => 'Default') }) }); add('tune', 'Tuning Shift', { offset: o + 4, size: 1, bits: 8, signed: true, ...shown((v) => `${sign(v)}st`, -64, 63) });
      return out;
    }),
  ];
}

// ------------------------------------------------------------------ the tracks (a performance)
const TRACK_BUSES = [[-1, 'Prog'], ...PAD_BUSES];
const biased = (show = sign, min = -64, max = 63) => ({ size: 1, bias: 64, ...shown(show, min, max) });
const RECV = [['ProgramChngeRecv', 0x32, 0], ['Bank Select Recv', 0x32, 1], ['Data Entry Recv', 0x32, 2], ['Pitch Bend Recv', 0x32, 3], ['Mod Wheel(1)Recv', 0x32, 4], ['FootPedal(4)Recv', 0x32, 5], ['Volume(7)Recv', 0x32, 6], ['Pan(10)Recv', 0x32, 7], ['Expressn(11)Recv', 0x33, 0], ['Sustain/SostRecv', 0x33, 1], ['SysCTRL1 Recv', 0x33, 2], ['SysCTRL2 Recv', 0x33, 3], ['SysCTRL3 Recv', 0x33, 4], ['SysCTRL4 Recv', 0x33, 5]];
export const REVERB_AT = 0x3ca, CHORUS_AT = 0x3a6;
export const reverbOf = (d) => REVERBS.findIndex(([, v]) => v.every((x, i) => s16(d, REVERB_AT + 2 * i) === x));
export const setReverb = (d, i) => REVERBS[i]?.[1].forEach((x, k) => put16(d, REVERB_AT + 2 * k, x));
export function perfParams() {
  const out = [];
  for (let t = 0; t < PARTS; t++) {
    const base = PART * t;
    const add = (key, label, o, more, group = 'Track') => out.push({ key: `p${t + 1}${key}`, label, group, section: `part${t + 1}`, ...(o === null ? {} : { offset: base + o, size: 1 }), ...more });
    add('on', 'Enable', 0x53, { options: list(['Off', 'On', 'Mute', 'Solo']) });
    bankAndProgram(base + 0x2d, (key, label, more) => add(key, label, null, more));
    add('channel', 'MIDI Channel', 0x2c, { options: upTo(16).map((v) => [v, String(v + 1).padStart(2, '0')]), dynamic: (d) => (d[base + 0x2c] === 16 ? { options: [...upTo(16).map((v) => [v, String(v + 1).padStart(2, '0')]), [16, 'Stak']] } : {}) });
    add('vol', 'Track Volume', 0x30, num(0, 127)); add('mix', 'Mix (Expression)', 0x51, num(0, 127)); add('polarity', 'Vol/MixPolarity', 0x33, { shift: 6, bits: 1, options: [[0, '+Pos'], [1, '-Neg']], help: '-Neg: the track gets quieter as the controller goes up, to cross-fade with another.' });
    add('pan', 'Track Pan', 0x31, biased(pan)); add('bus', 'FX Bus', 0x50, { bits: 8, signed: true, options: TRACK_BUSES, dynamic: (d) => ({ options: withNow(TRACK_BUSES, (d[base + 0x50] << 24) >> 24, () => 'Default') }), help: 'Prog: as the sound has it.' });
    add('out', 'TrackMIDIOut', 0x54, { options: [[0, 'Disable'], [1, 'Enable']] });
    let G = 'Pitch';
    add('oct', 'Octave Shift', 0x3a, biased((v) => `${sign(v)}oct`, -4, 4), G); add('semi', 'Semitone Shift', 0x34, biased((v) => `${sign(v)}st`), G); add('fine', 'Fine Tuning', 0x35, { bits: 8, signed: true, ...shown(MR.cents, -128, 127) }, G);
    add('bendup', 'Pitch Bend Up', 0x45, { bits: 8, signed: true, options: bend(true, ['Prog', 'Sys']) }, G); add('benddown', 'Pitch Bend Down', 0x46, { bits: 8, signed: true, options: bend(false, ['Prog', 'Sys']) }, G);
    add('tuning', 'PitchTbl', 0x44, { options: list(['Prog', 'Sys', ...TUNINGS]) }, G); add('glide', 'Glide Mode', 0x4e, { options: list(['Prog', 'Off', 'On']) }, G); add('glidetime', 'Glide Time', 0x4f, biased(), G);
    G = 'Sound';
    add('delay', 'Delay Offset', 0x47, shown((v) => `${v ? '+' : ''}${MR.DELAYS[v]}ms`, 0, 127), G); add('sync', 'SyncLFO&Noise', 0x48, { options: list(['Prog', ...DIVISIONS]) }, G);
    for (const [k, l, o] of [['lforate', 'Normal LFO Rates', 0x37], ['lfodepth', 'LFO Depth', 0x38], ['lfodelay', 'LFO Delay Time', 0x39], ['aa', 'Amp Env Attack', 0x3d], ['ad', 'Amp Env Decay', 0x3e], ['ar', 'Amp Env Release', 0x3f], ['cutoff', 'Filter Cutoff', 0x3b]]) add(k, l, o, biased(), G);
    add('q', 'Filter Resonance', 0x3c, biased(sign, -51, 50), G);
    for (const [k, l, o] of [['fa', 'Filt Env Attack', 0x40], ['fd', 'Filt Env Decay', 0x41], ['fr', 'Filt Env Release', 0x42], ['vel', 'Amp&Filt Env Vel', 0x43]]) add(k, l, o, biased(), G);
    G = 'Keys and velocity';
    const range = upTo(88).map((i) => [21 + i, keyName(21 + i)]);
    add('low', 'Key Range Lo', 0x49, { options: range }, G); add('high', 'Key Range Hi', 0x4a, { options: range }, G); add('vlow', 'VelocityRange Lo', 0x4b, num(0, 127), G); add('vhigh', 'VelocityRange Hi', 0x4c, num(0, 127), G);
    add('velmode', 'VelocityMode', 0x52, shown((v) => (v ? `Fix ${three(v)}` : 'Normal'), 0, 127), G); add('pressure', 'PressureMode', 0x4d, { bits: 8, signed: true, options: list(['Off', 'Auto', 'Channel', 'Key'], -1) }, G);
    for (const [label, o, bit] of RECV) add(`r${o - 0x32}${bit}`, label, o, { shift: bit, bits: 1, options: OFF_ON }, 'MIDI receive');
  }
  const S = FX + 0x32, at = (n) => S + 2 * n + 1, E = { section: 'effects' }; // the low byte of a shell parameter
  out.push({ key: 'control', label: 'InsertCntrlTrack', group: 'Insert effect', ...E, offset: 0x19, size: 1, options: [[0, 'Off'], ...upTo(16).map((v) => [v + 1, String(v + 1).padStart(2, '0')])], help: 'The track whose sound brings its own insert effect.' });
  out.push(...insert({ at: FX + 0x72, mod: FX + 4, words: true, which: MR.perfInsert, set: MR.setPerfInsert, mix: [['inmix', 'Input Mix', at(13), 20], ['inrev', 'GlobalReverb Amt', at(6), ''], ['incho', 'Chorus Mix', at(4), 20]] }, E));
  const fx = (key, label, group, offset, spec, more) => out.push({ key, label, group, ...E, word: true, offset, size: 1, ...MR.effectValue(spec), ...more });
  const word = (key, label, group, offset, spec) => out.push({ key, label, group, ...E, ...MR.effectValue(spec), get: (d) => s16(d, offset), set: (d, v) => put16(d, offset, v), spot: () => offset });
  let G = 'Global reverb';
  const kinds = REVERBS.map(([n], i) => [i, `${String(i + 1).padStart(2, '0')} ${n}`]);
  out.push({ key: 'reverb', label: 'Global Reverb', group: G, ...E, min: -1, max: 7, options: kinds, get: reverbOf, set: setReverb, relayout: true, spans: () => [[REVERB_AT, 12]], dynamic: (d) => ({ options: reverbOf(d) < 0 ? [[-1, 'Own values'], ...kinds] : kinds }) });
  fx('light', 'LightReverb Amt', G, at(8), ['', 0, 63, '']); fx('medium', 'MedReverb Amt', G, at(9), ['', 32, 95, '']); fx('wet', 'WetReverb Amt', G, at(10), ['', 64, 127, '']); fx('return', 'Return Level', G, at(26), ['', 0, 127, '']);
  REVERB[3].forEach((p, i) => word(`rev${i}`, p[0], G, REVERB_AT + 2 * i, p));
  G = 'Global chorus, not on the panel';
  fx('chomix', 'Input Mix', G, at(5), ['', 0, 127, 20]); fx('chorev', 'GlobalReverb Amt', G, at(7), ['', 0, 127, '']);
  CHORUS[3].forEach((p, i) => word(`cho${i}`, p[0], G, CHORUS_AT + 2 * i, p));
  return out;
}

// ------------------------------------------------------------------ the system
export const PANEL_ONLY = 'Changed on the unit only.';
export function systemParams() {
  const out = [], add = (key, label, group, offset, more) => out.push({ key, label, group, offset, size: 1, ...more });
  const bit = (key, label, group, b, more) => add(key, label, group, 0x17, { shift: b, bits: 1, options: OFF_ON, ...more });
  const newer = { dynamic: (d) => ({ hidden: d.length <= 0x40 }) }; // not in software 1.12, whose block is 64 bytes
  let G = 'Pitch';
  add('bendup', 'Pitch Bend Up', G, 9, { bits: 8, signed: true, options: bend(true) }); add('benddown', 'Pitch Bend Down', G, 8, { bits: 8, signed: true, options: bend(false) });
  add('bendmode', 'PitchBendMode', G, 0x1a, { options: list(['Prog', 'Normal', 'Held']), help: 'Held: bends only the keys held down.' }); add('fine', 'Fine Tuning', G, 0x0a, { bits: 8, signed: true, ...shown(MR.cents, -128, 127) }); add('tuning', 'PitchTbl', G, 0x0b, { options: list(TUNINGS) });
  G = 'Pads and system';
  add('touch', 'Touch Curve', G, 0x1c, { options: list(['Table-1', 'Table-2', 'Table-3', 'Table-4', 'Fixed 64', 'Fixed127']) }); add('patchsel', 'Patch Selects', G, 0x1d, { options: list(['Live', 'Held']) });
  const FOOT = list(['Unused', 'Sustain', 'Sostenuto', 'SysCTRL1', 'SysCTRL2', 'SysCTRL3', 'SysCTRL4', 'Play/Stop', 'PlayTop/Stop', 'RecPlay/Stop', 'Record', 'Stop', 'Rewind', 'FastForward', 'Mute', 'Step Advance']);
  add('footL', 'FtSw L', G, 0x1f, { options: FOOT }); add('footR', 'FtSw R', G, 0x20, { options: FOOT });
  bit('autobus', 'AutoSelect FXBus', G, 5, { help: 'On: a sound chosen brings its FX bus.' }); bit('reset', 'Track ParamReset', G, 3, { help: 'On: a sound chosen for a track starts with the track\'s settings at their normal values.' });
  add('zero', 'Auto-Zero Cross', G, 0x34, { options: OFF_ON }); add('playfx', 'Playlist FX Load', G, 0x27, { shift: 4, bits: 1, options: OFF_ON, ...newer });
  add('scsi', 'SCSI Device ID', G, 0x40, { options: upTo(8).map((v) => [v, String(v)]), ...newer }); add('scsiterm', 'SCSI Termination', G, 0x41, { options: OFF_ON, ...newer });
  G = 'MIDI';
  add('local', 'Pads Play Local', G, 0x35, { options: [[0, 'On'], [1, 'Off']] }); add('localch', 'Local Off Channel', G, 0x12, { options: upTo(16).map((v) => [v, String(v + 1).padStart(2, '0')]) });
  add('clock', 'ClockSource', G, 0x0e, { options: [[0, 'Internal'], [1, 'MIDI']] }); add('sendclock', 'Xmit MIDI Clocks', G, 0x26, { options: OFF_ON });
  bit('pc', 'Bank&ProgChgRecv', G, 2); bit('resetctl', 'ResetControlRecv', G, 6); bit('notesoff', 'AllNotesOff Recv', G, 0);
  add('device', 'SysEx Device ID', G, 0x18, { options: upTo(128).map((v) => [v, three(v)]), readOnly: true, help: `${PANEL_ONLY} The number on the Connect page must be the same.` });
  for (let i = 0; i < 4; i++) add(`ctrl${i + 1}`, `CTRL${i + 1}`, G, 0x13 + i, { options: list(CONTROLLERS.slice(0, 120).map((x) => x.replace(/ *#/, ' #'))) });
  G = 'Resampling';
  add('source', 'Source', G, 0x29, { options: list(['MainOut', 'Input+MainOut', 'Input+Insert', 'Input Dry']) }); add('inbus', 'In Bus', G, 0x2a, { options: list(['Off', 'Insert', 'LightReverb', 'MediumReverb', 'WetReverb', 'Dry']) });
  add('recmode', 'Rec Mode', G, 0x2b, { options: list(['Stereo', 'Left Mono', 'Right Mono']) });
  out.push({ key: 'rectime', label: 'Record Time', group: G, size: 2, bits: 16, ...shown((v) => (v < 100 ? `${(v / 10).toFixed(1)}sec` : `${v - 90}sec`), 5, 9999), get: (d) => (d[0x2e] << 8) | d[0x2f], set: (d, v) => put16(d, 0x2e, v), spot: () => 0x2e, help: 'The unit goes no further than its memory allows.' });
  add('pretrig', 'Pre-TriggerTime', G, 0x30, shown((v) => `${v}ms`, 0, 99)); add('trigmode', 'Trig Mode', G, 0x31, { options: list(['Manual', 'Threshold', 'Note Event']) }); add('trig', 'Trig', G, 0x32, { options: upTo(12).map((v) => [v, String(v + 1)]), help: 'Where the X stands on the unit\'s level meter.' });
  add('normal', 'Auto-Normalize', G, 0x33, { options: OFF_ON });
  G = 'Not on the panel';
  bit('sysex', 'SysEx Recv', G, 1, { readOnly: true, help: 'Off stops everything between this editor and the unit, so it is not changed here.' });
  add('foot2L', 'FtSw 2L', G, 0x21, { options: FOOT }); add('foot2R', 'FtSw 2R', G, 0x22, { options: FOOT }); add('press', 'Press Threshold', G, 0x1e, { options: list(['Soft', 'Med', 'Firm', 'Hard']) });
  add('pedal', 'CVPedal', G, 0x23, { options: list(['Volume #007', 'ModPedal #004', 'SysCTRL1', 'SysCTRL2', 'SysCTRL3', 'SysCTRL4']) }); add('pedalmin', 'CVPedal Min Amt', G, 0x24, num(0, 127)); add('pedalmax', 'CVPedal Max Amt', G, 0x25, num(0, 127));
  add('aux', 'AuxToMainOuts', G, 0x1b, { options: list(['Never', 'Always', 'Auto']) }); ['Insert FX Out', 'GlobalChorusOut', 'GlobalReverbOut', 'Dry FX Bus Out'].forEach((l, i) => add(`out${i}`, l, G, 0x27, { shift: i, bits: 1, options: [[0, 'Main'], [1, 'Aux']] }));
  add('protect', 'Write Protect', G, 0x11, { options: [[0, 'Off'], [1, 'Prompt']] }); add('rewind', 'Rewind Sound', G, 0x28, { options: OFF_ON });
  return out;
}
