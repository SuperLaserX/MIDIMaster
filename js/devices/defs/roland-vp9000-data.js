// What the Roland VP-9000 holds, as its own OS 1.12 has it (no DOM, no MIDI traffic): the areas, their parameters with ranges, defaults and
// texts, all compared with the OS's tables (tests/roland-vp9000-emu.test.js, docs/devices/roland-vp9000.md).
//
//   00 00 00 00  system (writable to 22h)      01 0n 00 00  sampling template n (0-15), 27 bytes
//   10 00 00 00  performance common, 120       11 00 p0 00  part p (0-5), 113       12 0p kk 00  phrase map of part p, key k (0-11), 28
//   20+(n>>7) n&127 00 00  settings of sample n (0-1023), 59       30+(n>>7) n&127 00 00  its wave, 29 (the first 8 writable)
//
// It is the VariOS's own program with more of everything, so the texts both have come from there (roland-varios-base.js).
import { readParam, writeParam, readText } from '../../core/model/memmap.js';
import { dt1, parseDt1 } from '../../core/midi/roland.js';
import { programList } from '../generic/program-list.js';
import { noteName } from './roland-vsynthxt.js';
import { ccLabel } from './roland-vsynthxt-ui.js';
import varios, { MODEL, CONTROLLERS, effectParam } from './roland-varios-base.js';

export { MODEL };
export const SAMPLES = 1024, PARTS = 6, KEYS = 12, VOICES = 6, TEMPLATES = 16;
export const COMMON = 0x78, PART = 0x71, KEY = 0x1c, SAMPLE = 0x3b, WAVE = 0x1d, SYSTEM = 0x23, TEMPLATE = 0x1b;
export const PARTBLOCK = PART + KEYS * KEY, PERF = COMMON + PARTS * PARTBLOCK, S = 2, W = S + SAMPLE, SOUND = W + WAVE;
export const NOWAVE = 'NO WAVE DATA---';
export const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
export const sampleNo = (n) => String(n + 1);
export const sampleList = programList({ object: 'sample', count: SAMPLES, label: sampleNo, slot: (v) => [v >> 7, v & 127] });
const [vPerf, vSample, vSystem] = varios.objects, E = varios._test.EFFECTS;
/** Range and texts of a parameter that the VariOS has too. */
const like = (o, key) => { const p = o.params.find((x) => x.key === key), out = {}; for (const k of ['options', 'min', 'max', 'format', 'control', 'nibbles']) if (p[k] !== undefined) out[k] = p[k]; return out; };
const plus = (v) => (v > 0 ? `+${v}` : String(v)), list = (names) => ({ options: names.map((n, i) => [i, n]) }), onOff = { options: [[0, 'OFF'], [1, 'ON']], control: 'switch' }, amount = { min: 0, max: 127 };
const centre = (max, c, unitText = '') => ({ min: 0, max, format: (v) => `${plus(v - c)}${unitText}` }), depth = centre(127, 64), pan = like(vPerf, 'p0_pan'), notes = { min: 0, max: 127, format: noteName };
export const bits7 = (d, o, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 128 + d[o + i]; return v; };
export const put7 = (d, o, n, v) => { for (let i = n - 1; i >= 0; i--) { d[o + i] = v % 128; v = Math.floor(v / 128); } };
const wide = (o, n) => ({ bytes: n, get: (d) => bits7(d, o, n), set: (d, v) => put7(d, o, n, v) });
export const lenOf = (p) => p.bytes || p.nibbles || 1;
export const setText = (d, at, n, text) => { const s = String(text).replace(/[^ -~]/g, ' ').slice(0, n).padEnd(n); for (let i = 0; i < n; i++) d[at + i] = s.charCodeAt(i); };
const set1 = (ctx, addr, d, from, n) => dt1(MODEL, ctx.deviceId, addr, Array.from(d.slice(from, from + n)));

// ------------------------------------------------------------------ system
const sys = (at, key, group, label, ui, help) => ({ key, section: 'system', group, label, offset: at, at, ...ui, ...(help ? { help } : {}), send: (_v, ctx, d) => set1(ctx, [0, 0, 0, at], d, at, lenOf(ui)) });
export const systemParams = [
  sys(0x00, 'tune', 'Tuning', 'Master Tune', like(vSystem, 'tune'), 'The pitch of A4'), sys(0x1c, 'transpose', 'Tuning', 'Transpose', centre(11, 5), 'Semitones added to each note received'), sys(0x1d, 'octave', 'Tuning', 'Octave Shift', centre(6, 3), 'Octaves added to each note received'),
  sys(0x04, 'attenuation', 'Output', 'Master Attenuation', like(vSystem, 'attenuation'), 'Lowers all outputs'), sys(0x20, 'digital', 'Output', 'Digi Out Sample Rate', list(['32kHz', '44.1kHz', '48kHz'])),
  sys(0x05, 'mfxOn', 'Effects', 'Multi-FX', onOff), sys(0x06, 'choOn', 'Effects', 'Chorus', onOff), sys(0x07, 'revOn', 'Effects', 'Reverb', onOff),
  sys(0x11, 'control', 'MIDI', 'Control Channel', like(vSystem, 'control'), 'Messages on this channel act on all parts. Choose a channel that no part uses'), sys(0x08, 'remain', 'MIDI', 'Remain', onOff),
  sys(0x21, 'panic', 'MIDI', 'Panic Key', { ...wide(0x21, 2), options: [[0, 'OFF'], ...range(128, (n) => [n + 1, noteName(n)])] }, 'This note stops all sounds, on every channel'), sys(0x1e, 'remote', 'MIDI', 'Remote Keyboard', onOff),
  sys(0x1f, 'txEdit', 'MIDI', 'Tx Edit Data', onOff, 'ON: what you change on the unit shows here at once'), sys(0x1a, 'txProgram', 'MIDI', 'Tx Program Change', onOff), sys(0x1b, 'txBank', 'MIDI', 'Tx Bank Select', onOff),
  ...[['rxProgram', 'Program Change'], ['rxBank', 'Bank Select'], ['rxControl', 'Control Change'], ['rxMod', 'Modulation'], ['rxVolume', 'Volume'], ['rxHold', 'Hold1/2'], ['rxBend', 'Bender'], ['rxTouch', 'Aftertouch']].map(([k, t], i) => sys(9 + i, k, 'Receive switches', `Rx ${t}`, onOff, i ? undefined : 'ON: Play in the list of samples works')),
  sys(0x12, 'pvSound', 'Preview', 'Sound Mode', list(['SINGLE', 'ALL'])), sys(0x13, 'pvTrigger', 'Preview', 'Trigger Mode', list(['MOMENTARY', 'LATCH'])), ...range(PARTS, (i) => sys(0x14 + i, `pvPart${i}`, 'Preview', `Part ${i + 1}`, onOff)),
];
export const initSystem = () => Uint8Array.from([1, 1, 3, 0, 60, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 15, 1, 0, 1, 1, 1, 1, 1, 1, 0, 0, 5, 3, 0, 0, 1, 0, 0]);

// ------------------------------------------------------------------ sampling templates
const tpl = (at, key, group, label, ui, help, dynamic) => ({ key, group, label, offset: at, at, ...ui, ...(help ? { help } : {}), ...(dynamic ? { dynamic } : {}) });
const only = (type) => (d) => ({ hidden: !!d && d[0x0f] !== type }), dB = (from, to) => ({ min: 0, max: to - from, format: (v) => `${plus(v + from)} dB` });
export const templateParams = [
  tpl(0x06, 'type', 'Input', 'Sampling Type', list(['STEREO', 'MONO M', 'MONO L', 'MONO R'])), tpl(0x07, 'input', 'Input', 'Input Select', list(['REAR', 'FRONT', 'OPTICAL', 'COAXIAL', 'RESAMPLE'])), tpl(0x0b, 'gain', 'Input', 'Pre Gain', dB(-12, 24)),
  tpl(0x08, 'trigger', 'Start', 'Trigger Mode', list(['MANUAL', 'MIDI', 'LEVEL'])), tpl(0x09, 'level', 'Start', 'Trigger Level', amount), tpl(0x0a, 'pre', 'Start', 'Pre Trigger', { min: 0, max: 100 }),
  tpl(0x0d, 'countIn', 'Start', 'Count In', { min: 0, max: 2, control: 'list', options: range(3, (i) => [i, String(i)]) }), tpl(0x0e, 'metronome', 'Start', 'Metronome Mode', list(['OFF', 'REC', 'ALWAYS'])), tpl(0x0c, 'root', 'Start', 'Original Pitch', notes, 'The key that plays the sample at its own pitch'),
  tpl(0x0f, 'fx', 'Pre effect', 'Type', list(['OFF', 'COMP', 'LIMTR', 'NS']), 'Compressor, limiter or noise suppressor before the recording'),
  tpl(0x10, 'compSustain', 'Pre effect', 'Sustain', amount, '', only(1)), tpl(0x11, 'compAttack', 'Pre effect', 'Attack', amount, '', only(1)), tpl(0x12, 'compTone', 'Pre effect', 'Tone', centre(100, 50), '', only(1)), tpl(0x13, 'compLevel', 'Pre effect', 'Level', dB(0, 24), '', only(1)),
  tpl(0x14, 'limThreshold', 'Pre effect', 'Threshold', dB(-60, 0), '', only(2)), tpl(0x15, 'limRelease', 'Pre effect', 'Release', amount, '', only(2)), tpl(0x16, 'limRatio', 'Pre effect', 'Ratio', list(['1.5:1', '2:1', '4:1', '100:1']), '', only(2)), tpl(0x17, 'limTone', 'Pre effect', 'Tone', centre(100, 50), '', only(2)), tpl(0x18, 'limLevel', 'Pre effect', 'Level', dB(0, 24), '', only(2)),
  tpl(0x19, 'nsThreshold', 'Pre effect', 'Threshold', dB(-60, 0), '', only(3)), tpl(0x1a, 'nsRelease', 'Pre effect', 'Release Time', amount, '', only(3)),
];
export function initTemplate(n = 0) { const d = Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0, 0, 64, 0, 12, 60, 0, 1, 0, 0, 0, 50, 0, 12, 0, 0, 50, 0, 0, 0]); setText(d, 0, 6, `TMPL${n + 1}`); return d; }

// ------------------------------------------------------------------ performance: common, six parts, a phrase map of 12 keys for each
export const partAt = (i) => COMMON + i * PARTBLOCK, keyAt = (i, k) => partAt(i) + PART + k * KEY;
const common = (at, key, section, group, label, ui, more = {}) => ({ key, section, group, label, offset: at, at, ...ui, ...more, send: more.send || ((_v, ctx, d) => set1(ctx, [0x10, 0, 0, at], d, at, lenOf(ui))) });
const FX = [['mfx', 'Multi effects'], ['chorus', 'Chorus'], ['reverb', 'Reverb']];
export const FXPARAM = /^(mfx|chorus|reverb)\d/;
/** A new type comes with that type's start values: the unit itself changes the type only. */
function setType(kind, d, type) {
  const e = E[kind]; if (d[e.at] === type) return; d[e.at] = type;
  for (let n = 1; n <= e.count; n++) { const s = effectParam(kind, n, type); d[e.at + n] = s.hidden ? 0 : s.default ?? 0; }
}
const effect = ([kind, group]) => { const e = E[kind]; return [
  common(e.at, `${kind}Type`, 'fx', group, 'Type', list(e.names), { get: (d) => d[e.at], set: (d, v) => setType(kind, d, v), help: 'A new type starts with its usual settings', send: (_v, ctx, d) => set1(ctx, [0x10, 0, 0, e.at], d, e.at, e.count + 1) }),
  ...range(e.count, (i) => common(e.at + 1 + i, `${kind}${i + 1}`, 'fx', group, `Parameter ${i + 1}`, amount, { dynamic: (d) => effectParam(kind, i + 1, d ? d[e.at] : 0) }))]; };
const DEPTHS = ['Formant', 'Time', 'Pitch', 'Level', 'Groove', 'LFO Rate', 'LFO Formant', 'LFO Pitch', 'LFO Level', 'LFO Pan'], BEND = ['Formant', 'Time', 'Level', 'LFO Rate', 'LFO Formant', 'LFO Pitch', 'LFO Level', 'LFO Pan', 'Groove'];
const SOURCES = [['c1', 'Knob C1', 0x14], ['c2', 'Knob C2', 0x1e], ['c3', 'Knob C3', 0x28], ['vc', 'VC controller', 0x32], ['mod', 'Modulation', 0x3c], ['aft', 'Aftertouch', 0x46]];
const HOLD = list(['OFF', 'PAUSE', 'LOOP', 'EVENT STEP', 'STEP DIRECTION', 'POLY/SOLO', 'LOCK LEGATO', 'HOLD', 'LOOP HOLD STEP']), OUTPUT = list(['MAIN', 'M-FX', 'DIR1', 'DIR2']);
const OUTHELP = 'MAIN: no multi effects. M-FX: with multi effects. DIR1, DIR2: the DIRECT outputs, no effects';
/** The keys a phrase map uses: 12 from the start key, or only the white or the black ones (tables of the OS at D4C454). */
const STEPS = [range(12, (i) => i), [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19], [1, 3, 6, 8, 10, 13, 15, 18, 20, 22, 25, 27]];
export const mapNote = (d, i, k) => 12 * d[partAt(i) + 0x61] + STEPS[d[partAt(i) + 0x60]][k];
function partParams(i) {
  const base = partAt(i), section = `part${i}`;
  const p = (at, key, group, label, ui, more = {}) => ({ key: `p${i}_${key}`, section, group, label, offset: base + at, at, part: i, ...ui, ...more, send: (_v, ctx, d) => set1(ctx, [0x11, 0, i << 4, at], d, base + at, lenOf(ui)) });
  return [
    p(0x00, 'sample', 'Sample', 'Sample', { ...wide(base, 2), control: 'list', ...sampleList }, { help: 'Bank select and program change on the part\'s channel select it too' }), p(0x03, 'channel', 'Sample', 'Receive Channel', { options: range(16, (n) => [n, String(n + 1)]) }),
    p(0x02, 'note', 'Sample', 'Receive Note Sw', onOff), p(0x5f, 'map', 'Sample', 'Keyboard Map', list(['NORMAL', 'EVENT', 'PHRASE MAP']), { help: `NORMAL: the whole sample at the pitch of each key. EVENT: a slice of it on each key. PHRASE MAP: 12 keys with a sample each, on the page Map ${i + 1}` }),
    common(0x62 + i, `p${i}_reserve`, section, 'Sample', 'Voice Reserve', { min: 0, max: VOICES }, { part: i, help: `Voices kept for this part. All parts together: ${VOICES}`, dynamic: (d) => ({ max: VOICES - range(PARTS, (n) => (n === i ? 0 : d?.[0x62 + n] ?? 0)).reduce((a, b) => a + b, 0) }) }),
    p(0x13, 'tempoSync', 'Sample', 'Tempo Sync', onOff, { help: 'ON: plays at the master tempo. OFF: at the tempo of the sample' }),
    p(0x04, 'level', 'Level and tuning', 'Level', amount), p(0x05, 'pan', 'Level and tuning', 'Pan', pan), p(0x06, 'coarse', 'Level and tuning', 'Coarse Tune', centre(24, 12), { help: 'Semitones' }), p(0x07, 'fine', 'Level and tuning', 'Fine Tune', centre(100, 50), { help: 'Cents' }), p(0x08, 'octave', 'Level and tuning', 'Octave Shift', centre(6, 3)),
    p(0x09, 'pitchSync', 'Level and tuning', 'Pitch Sync', onOff, { help: 'ON: the master coarse and fine tune act on this part' }),
    p(0x0a, 'keyLow', 'Level and tuning', 'Key Range Lower', notes, { dynamic: (d) => ({ max: d ? d[base + 0x0b] : 127 }) }), p(0x0b, 'keyHigh', 'Level and tuning', 'Key Range Upper', notes, { dynamic: (d) => ({ min: d ? d[base + 0x0a] : 0 }) }),
    p(0x0c, 'output', 'Output', 'Output Assign', OUTPUT, { help: OUTHELP }), p(0x0d, 'mfxSend', 'Output', 'Multi-FX Send', amount), p(0x0e, 'choSend', 'Output', 'Chorus Send', amount), p(0x0f, 'revSend', 'Output', 'Reverb Send', amount),
    p(0x10, 'rxProgram', 'Receive switches', 'Rx Program Change', onOff), p(0x11, 'rxVolume', 'Receive switches', 'Rx Volume', onOff), p(0x12, 'rxHold', 'Receive switches', 'Rx Hold1/2', onOff),
    p(0x5d, 'grooveTime', 'Groove', 'Timing Depth', amount, { help: 'Groove Sw is on the Common page' }), p(0x5e, 'grooveLevel', 'Groove', 'Level Depth', amount),
    p(0x60, 'mapAssign', 'Phrase map', 'Map Assign', list(['CHROMATIC', 'WHITE', 'BLACK']), { help: 'The keys that play the 12 samples of the phrase map' }),
    p(0x61, 'mapStart', 'Phrase map', 'Start Key', { options: range(9, (n) => [n, `C ${n - 1}`]) }, { dynamic: (d) => ({ options: range(9, (n) => [n, `${d?.[base + 0x60] === 2 ? 'C#' : 'C'} ${n - 1}`]) }) }),
    p(0x5b, 'bendUp', 'Pitch bend', 'Bend Range Up', { min: 0, max: 12 }, { help: 'Semitones' }), p(0x5c, 'bendDown', 'Pitch bend', 'Bend Range Down', { min: 0, max: 48, format: (v) => String(v ? -v : 0) }, { help: 'Semitones' }), ...BEND.map((n, k) => p(0x52 + k, `bend${k}`, 'Pitch bend', n, depth)),
    ...SOURCES.flatMap(([key, group, from]) => DEPTHS.map((n, k) => p(from + k, `${key}${k}`, group, n, depth))),
    p(0x50, 'hold1', 'Hold pedals', 'Hold 1', HOLD, { help: 'What controller 64 does' }), p(0x51, 'hold2', 'Hold pedals', 'Hold 2', HOLD, { help: 'What controller 69 does' }),
  ];
}
function mapParams(i, k) {
  const base = keyAt(i, k), group = `Key ${k + 1}`, m = (at, key, label, ui, more = {}) => ({ key: `p${i}m${k}_${key}`, section: `map${i}`, group, label, offset: base + at, at, part: i, mapKey: k, ...ui, ...more, send: (_v, ctx, d) => set1(ctx, [0x12, i, k, at], d, base + at, lenOf(ui)) });
  return [
    { key: `p${i}m${k}_note`, section: `map${i}`, group, label: 'Plays on', offset: base, size: 1, readOnly: true, generator: false, derived: true, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, d ? noteName(mapNote(d, i, k)) : '']] }) },
    m(0x00, 'sample', 'Sample', { ...wide(base, 2), control: 'list', ...sampleList }), m(0x02, 'level', 'Level', amount), m(0x03, 'pan', 'Pan', pan), m(0x04, 'coarse', 'Coarse Tune', centre(24, 12)), m(0x05, 'fine', 'Fine Tune', centre(100, 50)), m(0x06, 'octave', 'Octave Shift', centre(6, 3)), m(0x07, 'pitchSync', 'Pitch Sync', onOff),
    m(0x08, 'output', 'Output Assign', OUTPUT), m(0x09, 'mfxSend', 'Multi-FX Send', amount), m(0x0a, 'choSend', 'Chorus Send', amount), m(0x0b, 'revSend', 'Reverb Send', amount), m(0x0c, 'tempoSync', 'Tempo Sync', onOff),
  ];
}
const cc = { options: CONTROLLERS.map((n, i) => [i, ccLabel(n)]) }, outputMode = like(vPerf, 'C1out');
export const perfParams = [
  common(0x4c, 'tempo', 'common', 'Tempo and tuning', 'Master Tempo', like(vPerf, 'tempo'), { help: 'Used while Clock Source is INT' }), common(0x50, 'clock', 'common', 'Tempo and tuning', 'Clock Source', list(['INT', 'MIDI']), { help: 'MIDI: follows MIDI clock' }),
  common(0x55, 'coarse', 'common', 'Tempo and tuning', 'Master Coarse Tune', centre(24, 12), { help: 'Semitones, for the parts with Pitch Sync ON' }), common(0x56, 'fine', 'common', 'Tempo and tuning', 'Master Fine Tune', centre(100, 50), { help: 'Cents, for the parts with Pitch Sync ON' }),
  common(0x51, 'click', 'common', 'Metronome', 'Metronome Sw', onOff), common(0x52, 'clickLevel', 'common', 'Metronome', 'Metronome Volume', { min: 1, max: 8 }), common(0x54, 'beats', 'common', 'Metronome', 'Numerator', { options: range(16, (i) => [i, String(i + 1)]) }), common(0x53, 'beatType', 'common', 'Metronome', 'Denominator', list(['2', '4', '8', '16'])),
  common(0x61, 'groove', 'common', 'Groove', 'Groove Sw', onOff), common(0x60, 'grooveTemplate', 'common', 'Groove', 'Groove Template', list(['16BEAT SWING1', '16BEAT SWING2', '8BEAT SWING1', '8BEAT SWING2'])), common(0x5f, 'grooveStart', 'common', 'Groove', 'Start Trigger', list(['MIDI START', ...range(6, (i) => `NOTE(PART ${i + 1})`), 'NOTE(CUR PART)']), { help: 'What starts the count of the beats' }),
  common(0x57, 'knobs', 'common', 'Knobs', 'Knob Control', list(['MULTI PART', 'CURRENT PART']), { help: 'The parts that the knobs act on' }),
  ...[['C1', 0x58], ['C2', 0x5a], ['C3', 0x5c]].flatMap(([n, a]) => [common(a, `${n}cc`, 'common', 'Knobs', `${n} Assign`, cc, { help: 'The controller of this knob' }), common(a + 1, `${n}out`, 'common', 'Knobs', `${n} Output Mode`, outputMode, { help: 'INT: to the unit itself. MIDI: to MIDI OUT' })]),
  common(0x5e, 'VCcc', 'common', 'Knobs', 'VC Assign', cc, { help: 'The controller received as VC. VC has no knob' }),
  ...effect(FX[0]), common(0x21, 'mfxOut', 'fx', 'Effect output', 'Multi-FX Output Assign', list(['MAIN', 'DIR1', 'DIR2'])), common(0x22, 'mfxLevel', 'fx', 'Effect output', 'Multi-FX Master Level', amount), common(0x23, 'mfxCho', 'fx', 'Effect output', 'Multi-FX to Chorus', amount), common(0x24, 'mfxRev', 'fx', 'Effect output', 'Multi-FX to Reverb', amount),
  common(0x30, 'choLevel', 'fx', 'Effect output', 'Chorus Master Level', amount), common(0x31, 'choRev', 'fx', 'Effect output', 'Chorus to Reverb', amount), common(0x4b, 'revLevel', 'fx', 'Effect output', 'Reverb Master Level', amount), ...effect(FX[1]), ...effect(FX[2]),
  ...range(PARTS, partParams).flat(), ...range(PARTS, (i) => range(KEYS, (k) => mapParams(i, k))).flat(2),
];
const COMMON_INIT = { 0x22: 127, 0x30: 127, 0x4b: 127, 0x4c: 2, 0x4d: 14, 0x4e: 14, 0x52: 5, 0x53: 1, 0x54: 3, 0x55: 12, 0x56: 50, 0x58: 13, 0x59: 3, 0x5a: 14, 0x5b: 3, 0x5c: 15, 0x5d: 3, 0x5e: 16, 0x5f: 7 };
export function initPerf() {
  const d = new Uint8Array(PERF);
  for (const [kind, type] of [['mfx', 1], ['chorus', 2], ['reverb', 0]]) { d[E[kind].at] = 255; setType(kind, d, type); }
  for (const [k, v] of Object.entries(COMMON_INIT)) d[k] = v; setText(d, 0x68, 16, 'NEW PERFORMANCE');
  for (let i = 0; i < PARTS; i++) {
    const b = partAt(i); d.set([0, i, 1, i, 100, 64, 12, 50, 3, 1, 0, 127, 0, 127, 0, 0, 1, 1, 1, 0], b); d.fill(64, b + 0x14, b + 0x5b); d.set([1, 1], b + 0x50); d.set([2, 2, 127, 0, 0, 0, 4], b + 0x5b);
    for (const a of [0x16, 0x1f, 0x28, 0x2c, 0x43]) d[b + a] = 127; // C1 pitch, C2 time, C3 formant and groove, modulation LFO pitch
    setText(d, b + 0x62, 15, NOWAVE); for (let k = 0; k < KEYS; k++) { d.set([0, 0, 100, 64, 12, 50, 3, 1, 0, 127], keyAt(i, k)); setText(d, keyAt(i, k) + 0x0d, 15, NOWAVE); }
  }
  return d;
}
export const perfName = (d) => readText(d, 0x68, 16);

// ------------------------------------------------------------------ a sample: number (2 bytes), settings (20...), wave (30...)
const smp = (at, key, group, label, ui, help) => ({ key, section: 'sample', group, label, offset: S + at, at, ...ui, ...(help ? { help } : {}) });
const wav = (at, key, label, ui, help, readOnly = false) => ({ ...smp(0, key, 'Wave', label, ui, help), section: 'wave', offset: W + at, at, ...(readOnly ? { readOnly, generator: false } : {}) });
const big = (at, n) => ({ ...wide(W + at, n), min: 0, max: 128 ** n - 1, input: 'number' }), vs = (key) => like(vSample, key);
export const sampleParams = [
  { key: 'number', section: 'sample', group: 'Playback', label: 'Sample', offset: 0, control: 'list', ...wide(0, 2), ...sampleList, readOnly: true, generator: false, help: 'Choose another one with Edit in the list of samples' },
  smp(0x25, 'keyAssign', 'Playback', 'Key Assign', vs('keyAssign')), smp(0x26, 'playback', 'Playback', 'Playback Mode', list(['RETRIGGER', 'TIME SYNC', 'SINGLE EVENT']), 'RETRIGGER: each key starts the sample again. TIME SYNC: a new key joins at the point where the first one plays. SINGLE EVENT: each key plays to the next event'),
  smp(0x27, 'trigger', 'Playback', 'Trigger Mode', vs('trigger'), 'GATE: plays while the key is held. TRIGGER: a key starts it, the next one stops it. DRUM: plays to its end'), smp(0x24, 'loop', 'Playback', 'Loop Sw', onOff), smp(0x28, 'quantize', 'Playback', 'Trigger Quantize', onOff),
  smp(0x29, 'robot', 'Playback', 'Robot Voice', onOff, 'Takes the melody out, so that the keys give the pitch. For samples with Encode Type SOLO'), smp(0x2a, 'vibrato', 'Playback', 'Vibrato Keep Sw', onOff), smp(0x2b, 'sens', 'Playback', 'Encode Event Sens', amount, 'How many events the unit finds the next time it encodes the sample'),
  smp(0x00, 'gain', 'Level', 'Wave Gain', vs('gain')), smp(0x18, 'levelLfo', 'Level', 'LFO Depth', depth), smp(0x19, 'velocity', 'Level', 'Velocity', vs('velocity'), 'REAL: as played. A number: always this velocity'), smp(0x1a, 'curve', 'Level', 'Velocity Curve', vs('curve')), smp(0x1b, 'fadeIn', 'Level', 'Fade In', vs('fadeIn')), smp(0x1c, 'fadeOut', 'Level', 'Fade Out', vs('fadeOut')),
  smp(0x01, 'lfoWave', 'LFO', 'Waveform', vs('lfoWave')), smp(0x03, 'lfoRate', 'LFO', 'Rate', amount), smp(0x04, 'lfoOffset', 'LFO', 'Offset', vs('lfoOffset'), 'Percent'), smp(0x05, 'lfoDelay', 'LFO', 'Delay Time', amount), smp(0x06, 'lfoFade', 'LFO', 'Fade Time', amount), smp(0x07, 'lfoFadeMode', 'LFO', 'Fade Mode', vs('lfoFadeMode')), smp(0x02, 'lfoTrig', 'LFO', 'Key Trigger', onOff), smp(0x08, 'lfoSync', 'LFO', 'External Sync', vs('lfoSync')),
  smp(0x09, 'pitchOn', 'Pitch', 'Pitch Control', onOff, 'OFF: controllers do not change the pitch'), smp(0x0a, 'pitchKey', 'Pitch', 'Key Follow', vs('pitchKey')), smp(0x0b, 'pitchLfo', 'Pitch', 'LFO Depth', depth), smp(0x0c, 'pitchRandom', 'Pitch', 'Random Depth', vs('pitchRandom'), 'Cents'),
  smp(0x0d, 'timeOn', 'Time', 'Time Control', onOff, 'OFF: controllers do not change the speed'), smp(0x0e, 'timeKey', 'Time', 'Key Follow', vs('timeKey')), smp(0x0f, 'human', 'Time', 'Human Feel', { min: 0, max: 7 }),
  smp(0x10, 'formantOn', 'Formant', 'Formant Control', onOff, 'For samples with Encode Type SOLO'), smp(0x11, 'formantKey', 'Formant', 'Key Follow', vs('formantKey')), smp(0x12, 'formantLfo', 'Formant', 'LFO Depth', depth),
  smp(0x13, 'panMode', 'Pan', 'Pan Control', vs('panMode')), smp(0x14, 'panKey', 'Pan', 'Key Follow', vs('panKey')), smp(0x15, 'panRandom', 'Pan', 'Random Depth', { min: 0, max: 63 }), smp(0x16, 'panAlt', 'Pan', 'Alternate Pan', pan), smp(0x17, 'panLfo', 'Pan', 'LFO Depth', pan),
  smp(0x1d, 'porta', 'Portamento', 'Portamento', onOff), smp(0x1e, 'portaMode', 'Portamento', 'Mode', vs('portaMode')), smp(0x1f, 'portaType', 'Portamento', 'Type', vs('portaType')), smp(0x20, 'portaStart', 'Portamento', 'Start', vs('portaStart')), smp(0x21, 'portaTime', 'Portamento', 'Time', amount), smp(0x22, 'portaFormant', 'Portamento', 'Formant', onOff), smp(0x23, 'portaSpeed', 'Portamento', 'Speed', onOff, 'Portamento Time Sw'),
  wav(0x00, 'tempo', 'Original Tempo', { ...wide(W, 4), min: 200000, max: 2500000, input: 'number', format: (v) => `${(v / 10000).toFixed(4)} BPM`, parse: (t) => { const v = parseFloat(t); return Number.isFinite(v) ? Math.round(v * 10000) : null; } }, 'The tempo of the sample itself. Tempo Sync works from it'),
  wav(0x05, 'beats', 'Original Numerator', { options: range(16, (i) => [i + 1, String(i + 1)]) }), wav(0x04, 'beatType', 'Original Denominator', list(['2', '4', '8', '16'])), wav(0x06, 'root', 'Original Pitch', notes, 'The key that plays the sample at its own pitch'), wav(0x07, 'rootFine', 'Original Fine Tune', centre(100, 50), 'Cents'),
  wav(0x08, 'stereo', 'Sample Type', vs('stereo'), '', true), wav(0x09, 'encode', 'Encode Type', vs('encode'), '', true), wav(0x14, 'length', 'Number of Samples', big(0x14, 4), '', true), wav(0x12, 'events', 'Number of Events', big(0x12, 2), '', true), wav(0x0a, 'loopStart', 'Loop Start', big(0x0a, 4), '', true), wav(0x0e, 'loopEnd', 'Loop End', big(0x0e, 4), '', true),
  wav(0x18, 'key', 'Original Key', vs('key'), '', true), wav(0x19, 'tuning', 'Original Tune', vs('tuning'), '', true),
];
export const WRITABLE = sampleParams.filter((p) => !p.readOnly);
const SMP_INIT = [0, 0, 0, 92, 2, 0, 0, 0, 0, 1, 12, 64, 0, 1, 5, 0, 1, 5, 64, 1, 7, 0, 64, 64, 64]; // the OS's own defaults
export function initSound(n = 0) {
  const d = new Uint8Array(SOUND); put7(d, 0, 2, n); d.set(SMP_INIT, S); d[S + 0x2b] = 64; setText(d, S + 0x2c, 15, NOWAVE);
  put7(d, W, 4, 1200000); d.set([1, 4, 60, 50], W + 4); d.set([1, 1, 3, 0], W + 0x19); return d;
}
export const numberOf = (d) => d[0] * 128 + d[1], soundName = (d) => readText(d, S + 0x2c, 15);
export const sampleAddr = (n, at = 0) => [0x20 + (n >> 7), n & 127, 0, at], waveAddr = (n, at = 0) => [0x30 + (n >> 7), n & 127, 0, at];
/** The parameters that differ, as DT1s. */
export function changes(n, from, to, dev) {
  const params = WRITABLE.filter((p) => readParam(from, p) !== readParam(to, p));
  return { params, messages: params.map((p) => dt1(MODEL, dev, p.offset >= W ? waveAddr(n, p.at) : sampleAddr(n, p.at), Array.from(to.slice(p.offset, p.offset + lenOf(p))))) };
}

// ------------------------------------------------------------------ messages
/** Where a DT1 of this unit belongs: { kind, n (part, template, sample), k (key), at, data }. */
export function where(raw) {
  const p = parseDt1(raw, MODEL); if (!p?.ok) return null; const [a, b, c, at] = p.addr, { data } = p, end = at + data.length;
  if (!a && !b && !c && end <= 128) return { kind: 'system', at, data }; if (a === 1 && b < TEMPLATES && !c && at < TEMPLATE) return { kind: 'template', n: b, at, data };
  if (a === 0x10 && !b && !c && at < COMMON) return { kind: 'common', at, data }; if (a === 0x11 && !b && !(c & 15) && c >> 4 < PARTS && at < PART) return { kind: 'part', n: c >> 4, at, data };
  if (a === 0x12 && b < PARTS && c < KEYS && at < KEY) return { kind: 'map', n: b, k: c, at, data };
  if (a >= 0x20 && a < 0x28 && !c && at < SAMPLE) return { kind: 'sample', n: (a & 7) * 128 + b, at, data }; if (a >= 0x30 && a < 0x38 && !c && at < WAVE) return { kind: 'wave', n: (a & 7) * 128 + b, at, data };
  return null;
}
export const isPerf = (w) => w?.kind === 'common' || w?.kind === 'part' || w?.kind === 'map', isSound = (w) => w?.kind === 'sample' || w?.kind === 'wave';
export const put = (d, at, size, bytes) => { if (size > 0) d.set(bytes.subarray(0, size), at); return d; };
export const perfPut = (d, w) => (w.kind === 'common' ? put(d, w.at, COMMON - w.at, w.data) : w.kind === 'part' ? put(d, partAt(w.n) + w.at, PART - w.at, w.data) : put(d, keyAt(w.n, w.k) + w.at, KEY - w.at, w.data));
export const soundPut = (d, w) => (w.kind === 'sample' ? put(d, S + w.at, SAMPLE - w.at, w.data) : put(d, W + w.at, WAVE - w.at, w.data));
/** The data as runs of the addresses that can be written: [[offset, count]], the names not. */
export function runsOf(params, from, to) {
  const has = new Uint8Array(to); for (const p of params) if (!p.readOnly && p.offset < to) has.fill(1, p.offset, p.offset + lenOf(p));
  const out = []; for (let i = from; i < to; i++) if (has[i]) { const j = i; while (i < to && has[i]) i++; out.push([j, i - j]); } return out;
}
const COMMON_RUNS = runsOf(perfParams, 0, COMMON), PART_RUNS = runsOf(perfParams, COMMON, COMMON + PART).map(([o, n]) => [o - COMMON, n]);
/** The DT1s of a whole performance. The unit limits each address by what it holds at that moment, so the voice reserves go to 0 and the key
 *  ranges open first. names: with the names too, which the unit does not take (for files). */
export function writePerf(d, dev, names = false) {
  const m = (addr, from, n) => dt1(MODEL, dev, addr, Array.from(d.slice(from, from + n))), out = [dt1(MODEL, dev, [0x10, 0, 0, 0x62], range(PARTS, () => 0))];
  for (const [o, n] of COMMON_RUNS) out.push(m([0x10, 0, 0, o], o, n)); if (names) out.push(m([0x10, 0, 0, 0x68], 0x68, 16));
  for (let i = 0; i < PARTS; i++) {
    const b = partAt(i); out.push(dt1(MODEL, dev, [0x11, 0, i << 4, 0x0a], [0, 127])); for (const [o, n] of PART_RUNS) out.push(m([0x11, 0, i << 4, o], b + o, n)); if (names) out.push(m([0x11, 0, i << 4, 0x62], b + 0x62, 15));
    for (let k = 0; k < KEYS; k++) out.push(m([0x12, i, k, 0], keyAt(i, k), names ? KEY : 0x0d));
  }
  return out;
}
/** Copies the settings of a sample by name from another unit's data; a value out of range goes to the nearest one. */
export function copySettings(to, from, params) {
  for (const p of WRITABLE) { const q = params.find((x) => x.key === p.key); if (!q || p.section !== 'sample') continue; const v = readParam(from, q), vals = p.options?.map(([x]) => x); writeParam(to, p, vals ? Math.max(Math.min(...vals), Math.min(Math.max(...vals), v)) : Math.max(p.min, Math.min(p.max, v))); }
}
export const variosSettings = vSample.params;
