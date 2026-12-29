// Marion Systems MSR-2 (1994): what its two programs hold and how their messages look. Mainframe MSR 1.09, voice module ASM 1.13.
// Every number, offset, range and text comes from the parameter tables of the two programs, and was compared with the display
// in an emulator (docs/devices/marion-msr2.md, tests/marion-msr2*.test.js).
import { named, writeParam } from '../../core/model/memmap.js';
import { programChoices } from '../generic/program-list.js';

export const HEAD = [0xf0, 0x00, 0x00, 0x59, 0x01], MODULE = 1, FRAME = 0, ALL_UNITS = 0x7f, EDIT = -1;
export const PRESET = 164, LAYER = 64, SYSTEM = 80, TABLE = 256, CURVE = 128, SUPER = 390, SETUP = 24;
export const PRESETS = 200, ROM = 200, LAYERS = 100, FIRST_LAYER = 400, SUPERS = 50, ELEMENTS = 4, CHANNELS = 16, MATRIX = 10, MESSAGES = 50;

// ------------------------------------------------------------------ messages
/** A number travels as 14 bits, a byte as two halves: its top bit, then the other seven. */
const word = (n) => [(n >> 7) & 127, n & 127];
const halves = (d) => Array.from(d).flatMap((v) => [v >> 7, v & 127]);
const joined = (b) => Uint8Array.from({ length: b.length >> 1 }, (_, i) => ((b[2 * i] & 1) << 7) | b[2 * i + 1]);
export const unitOf = (ctx) => (ctx?.deviceId ?? ALL_UNITS) & 127;
const build = (part, unit, ...b) => [...HEAD, part, unit, ...b.flat(), 0xf7];
export const CMD = { command: 2, data: 3, ask: 4 };
export const KIND = { system: 0, preset: 1, layer: 2, tuning: 3, map: 4, curve: 5, name: 6, value: 7 };
export const FRAME_KIND = { single: 0, setup: 1, super: 2 };
/** Messages of the voice module. The system settings alone carry no number. */
export const ask = (ctx, kind, n = 0) => build(MODULE, unitOf(ctx), CMD.ask, kind, word(n));
export const write = (ctx, kind, n, data) => build(MODULE, unitOf(ctx), CMD.data, kind, kind === KIND.system ? [] : word(n), halves(data));
export const single = (ctx, num, v) => build(MODULE, unitOf(ctx), CMD.data, KIND.value, word(num), word(v));
/** The program of the current channel into the edit buffer, when another one is there. */
export const follow = (ctx) => build(MODULE, unitOf(ctx), CMD.command, 0x1f, word(EDIT));
/** Program n (0-499) on a MIDI channel (0-15). */
export const program = (ctx, ch, n) => build(MODULE, unitOf(ctx), CMD.command, 5, 0x40 | ch, word(n));
/** Messages of the mainframe: they go to every unit number (its own is on its MIDI page). */
export const frameAsk = (kind, n) => build(FRAME, ALL_UNITS, CMD.ask, kind, n === undefined ? [] : word(n));
export const frameWrite = (kind, n, data) => build(FRAME, ALL_UNITS, CMD.data, kind, n === null ? [] : word(n), halves(data));
export const frameSingle = (num, v) => build(FRAME, ALL_UNITS, CMD.data, FRAME_KIND.single, word(num), word(v));

export const isOwn = (raw) => raw?.length > 9 && HEAD.every((b, i) => raw[i] === b) && raw[5] <= 1;
/** {part, unit, cmd, kind, n, data} of a message; data: the bytes that it carries. */
export function parse(raw) {
  if (!isOwn(raw)) return null;
  const [part, unit, cmd, kind] = raw.slice(5, 9), body = Array.from(raw.slice(9, -1)), m = { part, unit, cmd, kind, n: null, data: null };
  const plain = part === MODULE ? kind === KIND.system : kind === FRAME_KIND.setup;
  if (cmd !== CMD.data && cmd !== CMD.ask) return m;
  if (!(plain && cmd === CMD.data) && body.length > 1) { const n = (body[0] << 7) | body[1]; m.n = n > 8191 ? n - 16384 : n; }
  if (cmd !== CMD.data) return m;
  const b = plain ? body : body.slice(2);
  if (part === MODULE ? kind === KIND.value : kind === FRAME_KIND.single) { const v = (b[0] << 7) | b[1]; m.value = v > 8191 ? v - 16384 : v; } else m.data = joined(b);
  return m;
}
const SIZES = { [KIND.system]: SYSTEM, [KIND.preset]: PRESET, [KIND.layer]: LAYER, [KIND.tuning]: TABLE, [KIND.map]: TABLE, [KIND.curve]: CURVE, [KIND.name]: 12 };
/** The data of one kind in a message, or null. */
export const dataOf = (raw, kind) => { const m = parse(raw); return m?.part === MODULE && m.cmd === CMD.data && m.kind === kind && m.data?.length === SIZES[kind] ? m.data : null; };
export const frameData = (raw, kind) => { const m = parse(raw), size = kind === FRAME_KIND.setup ? SETUP : SUPER; return m?.part === FRAME && m.cmd === CMD.data && m.kind === kind && m.data?.length >= size ? m.data.slice(0, size) : null; };

// ------------------------------------------------------------------ texts of the unit
const list = (text) => named(text.split('|'));
const OFF_ON = list('Off|On'), WAVES = 'Sine|Triangle|UpSaw|DownSaw|Square|Random|Sample Src';
const signed = (v) => (v > 0 ? `+${v}` : `${v}`);
export const SOURCES = 'Off|VCA ENV|VCF ENV|GEN ENV|LFO1|LFO2|VIBRATO|RAMP1|RAMP2|C NOTE|VOICE|RANDOM|VEL|RVEL|PRES|BEND|CTRL1|CTRL2|CTRL3|CTRL4|CTRL5|PEDAL1|PEDAL2|PEDAL3|NOTE'.split('|');
export const DESTINATIONS = 'HRO1frq|HRO1 pw|HRO1shp|HRO2frq|HRO2 pw|HRO2shp|HRO mix|VCF FM|VCF frq|VCF res|VCA vol|Pan|VCA dly|VCA atk|VCA dec|VCA rel|VCA amp|VCF dly|VCF atk|VCF dec|VCF rel|VCF amp|GEN dly|GEN atk|GEN dec|GEN rel|GEN amp|LFO1spd|LFO1amp|LFO2spd|LFO2amp|PORT rt|EXT amt'.split('|');
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** The unit calls key 0 C0; from key 120 it has no room for the octave and shows "~". */
export const keyName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12)}`;
const first = (words, n) => [...words.map((w, i) => [i - words.length, w]), ...Array.from({ length: n }, (_, i) => [i, `${i + 1}`])];

const TRIGGERS = 'Note|PED1|PED2|PED3|VCA atk|VCA hld|VCA dec|VCA sus|VCA rel|VCF atk|VCF hld|VCF dec|VCF sus|VCF rel|GEN atk|GEN hld|GEN dec|GEN sus|GEN rel';
const top = { shift: 7, bits: 1 }, low = { shift: 0, bits: 7 };
const T = {
  level: { min: 0, max: 99 }, amount: { signed: true, min: -99, max: 99, format: signed }, seven: { min: 0, max: 127 }, onoff: { options: OFF_ON },
  sync: { options: list('Off|Soft|Med|Hard') }, wave: { options: list('Off|Pulse|Wave|Both') }, ext: { options: list('Noise|External') }, poles: { options: [[0, '2'], [1, '4']] },
  track: { options: list('Off|1/4|1/2|Full') }, envTrig: { ...low, options: list('Note|PED1|PED2|PED3|LFO1|LFO2') }, trig: { ...low, options: list(TRIGGERS) }, trigMode: { ...top, options: list('Single|Multi') },
  lfo: { options: list(WAVES) }, vibrato: { options: list(WAVES).slice(0, 6) }, source: { options: named(SOURCES) }, dest: { options: named(DESTINATIONS) },
  mode: { ...low, options: list('Dynamic|Reassign|Rotate|ReassignRob|RotateRob|Monophonic|Unison 2|Unison 4') }, mono: { ...top, options: list('Low Note|High Note') },
  sustain: { options: list('Off|PED1|PED2|PED3') }, porta: { options: list('Fixed|Variable|Exponential') }, topBit: { ...top, options: OFF_ON }, nextBit: { shift: 6, bits: 1, options: OFF_ON },
  velCurve: { signed: true, options: first(['Off', 'Global', 'User'], 4) }, tuning: { signed: true, options: first(['Equal', 'Global'], 4) },
  sysCurve: { signed: true, options: first(['Off', 'User'], 4) }, sysTuning: { signed: true, options: first(['Equal'], 4) }, mapUse: { signed: true, options: first(['Off'], 4) },
  key: { min: 0, max: 127, format: keyName }, bend: { min: 0, max: 12, format: (v) => (v ? `+/-${v}` : '0'), unit: '' },
  follow: { signed: true, options: [[-2, 'PRST'], [-1, 'MIDI'], ...Array.from({ length: 128 }, (_, i) => [i, `${i}`])] },
  octave: { signed: true, min: -5, max: 5, format: signed }, semis: { signed: true, min: -12, max: 12, format: signed },
};
const field = (key, num, offset, group, section, label, type, more) => ({ key, num, offset, group, section, label, ...(typeof type === 'string' ? T[type] : type), ...more });

// ------------------------------------------------------------------ a preset
const P = (num, offset, group, section, label, type, help) => field(`p${num}`, num, offset, group, section, label, type, help ? { help } : null);
const hro = (n, a, o) => [
  P(a, o, `HRO ${n}`, 'osc', 'Frequency', 'amount'), n === 1 ? P(13, 0x0e, 'HRO 1', 'osc', 'Sync', 'sync') : P(20, 0x18, 'HRO 2', 'osc', 'Detune', 'amount'), P(a + 2, o + 6, `HRO ${n}`, 'osc', 'Wave', 'wave'),
  P(a + 3, o + 5, `HRO ${n}`, 'osc', 'Shape', 'amount'), P(a + 4, o + 3, `HRO ${n}`, 'osc', 'Width', 'level'),
  P(a + 5, o + 1, `HRO ${n}`, 'osc', 'Frequency by LFO 1', 'amount'), P(a + 6, o + 4, `HRO ${n}`, 'osc', 'Pulse width by LFO 2', 'amount'),
];
const env = (name, a, o) => { const G = `${name} envelope`, S = 'env'; return [
  P(a + 4, o, G, S, 'Delay', 'level'), P(a, o + 1, G, S, 'Attack', 'level'), P(a + 5, o + 2, G, S, 'Hold', 'level'), P(a + 1, o + 3, G, S, 'Decay', 'level'), P(a + 2, o + 4, G, S, 'Sustain', 'level'), P(a + 3, o + 5, G, S, 'Release', 'level'),
  P(a + 6, o + 6, G, S, 'Amplitude', 'level'), P(a + 7, o + 7, G, S, 'Amplitude by velocity', 'amount'), P(a + 8, o + 8, G, S, 'Trigger', 'envTrig'), P(a + 9, o + 8, G, S, 'Trigger mode', 'trigMode'),
]; };
const lfo = (n, a, o) => { const G = `LFO ${n}`, S = 'lfo'; return [
  P(a, o + 2, G, S, 'Wave', 'lfo'), P(a + 1, o, G, S, 'Rate', 'level'), P(a + 2, o + 4, G, S, 'Amplitude', 'level'), P(a + 3, o + 1, G, S, 'Rate by pressure', 'amount'), P(a + 4, o + 5, G, S, `Amplitude by ramp ${n}`, 'amount'),
  P(a + 5, o + 6, G, S, 'Trigger', 'trig'), P(a + 7, o + 6, G, S, 'Trigger mode', 'trigMode'), P(a + 6, o + 3, G, S, 'Retrigger', 'level'), P(a + 8, o + 9, G, S, 'Delay', 'level'), P(a + 9, o + 8, G, S, 'Sample source', 'source', 'Used by the wave Sample Src'),
]; };
const ramp = (n, a, o) => [P(a, o + 1, `Ramp ${n}`, 'lfo', 'Trigger', 'trig'), P(a + 1, o + 1, `Ramp ${n}`, 'lfo', 'Trigger mode', 'trigMode'), P(a + 2, o, `Ramp ${n}`, 'lfo', 'Rate', 'level')];
export const PRESET_PARAMS = [
  ...hro(1, 12, 0x0c), ...hro(2, 19, 0x16),
  P(26, 0x20, 'Mix', 'osc', 'HRO 1 and 2 mix', 'amount'), P(27, 0x35, 'Mix', 'osc', 'Ext. signal', 'ext'), P(28, 0x36, 'Mix', 'osc', 'Ext. amount', 'level'),
  P(29, 0x21, 'VCF', 'filter', 'Frequency', 'level'), P(31, 0x24, 'VCF', 'filter', 'Resonance', 'level'), P(30, 0x25, 'VCF', 'filter', 'Poles', 'poles'), P(32, 0x22, 'VCF', 'filter', 'Frequency by VCF envelope', 'amount'), P(33, 0x23, 'VCF', 'filter', 'Frequency by pressure', 'amount'), P(34, 0x27, 'VCF', 'filter', 'Frequency by LFO 2', 'amount'), P(35, 0x26, 'VCF', 'filter', 'Frequency by note', 'track'),
  P(46, 0x2c, 'FM', 'filter', 'Amount', 'level'), P(47, 0x2d, 'FM', 'filter', 'By GEN envelope', 'amount'), P(48, 0x2e, 'FM', 'filter', 'By pressure', 'amount'),
  P(49, 0x29, 'VCA', 'filter', 'Level by VCA envelope', 'level'), P(50, 0x2b, 'VCA', 'filter', 'Pan', 'amount'), P(51, 0x28, 'VCA', 'filter', 'MIDI volume', 'topBit'), P(52, 0x28, 'VCA', 'filter', 'MIDI pan', 'nextBit'),
  ...env('VCF', 36, 0x4c), ...env('VCA', 53, 0x40), ...env('GEN', 63, 0x58), ...lfo(1, 73, 0x64), ...lfo(2, 83, 0x70), ...ramp(1, 93, 0x38), ...ramp(2, 96, 0x3a),
  P(99, 0x9d, 'Voices', 'play', 'Mode', 'mode'), P(100, 0x9d, 'Voices', 'play', 'Mono play', 'mono'), P(101, 0x37, 'Voices', 'play', 'Sustain pedal', 'sustain'),
  P(102, 0x3c, 'Portamento', 'play', 'Rate', 'level'), P(103, 0x3e, 'Portamento', 'play', 'Mode', 'porta'), P(104, 0x3d, 'Portamento', 'play', 'By velocity', 'amount'), P(105, 0x3f, 'Portamento', 'play', 'Legato', 'onoff'),
  P(106, 0x9b, 'MIDI and tuning', 'play', 'Velocity curve', 'velCurve'), P(107, 0x9a, 'MIDI and tuning', 'play', 'Tuning', 'tuning'), P(109, 0xa0, 'MIDI and tuning', 'play', 'Low key', 'key'), P(110, 0xa1, 'MIDI and tuning', 'play', 'High key', 'key'),
  P(111, 0x9f, 'MIDI and tuning', 'play', 'Bend range', 'bend'), P(112, 0x9e, 'MIDI and tuning', 'play', 'Global vibrato', 'onoff'),
  ...Array.from({ length: MATRIX }, (_, i) => [['src', 114, 0, 'Source', 'source'], ['dst', 115, 2, 'Destination', 'dest'], ['amt', 116, 1, 'Amount', 'amount']].map(([k, num, o, label, type]) => field(`m${i}${k}`, num, 0x7c + 3 * i + o, `Modulation ${i + 1}`, 'mod', label, type, { index: [113, i] }))).flat(),
];
export const PRESET_SECTIONS = [['osc', 'Oscillators'], ['filter', 'Filter and output'], ['env', 'Envelopes'], ['lfo', 'LFOs and ramps'], ['play', 'Voices and MIDI'], ['mod', 'Modulation']].map(([key, label]) => ({ key, label, ...(key === 'mod' ? { rows: { match: /^Modulation \d+$/, title: 'Modulation', head: 'Line' } } : {}) }));

// ------------------------------------------------------------------ programs in lists: presets 0-399 and layers 400-499
export const programText = (ctx) => (v) => {
  if (v < 0) return 'None';
  const map = v < FIRST_LAYER ? ctx?.names?.preset : ctx?.names?.layer, name = map?.get?.(v < PRESETS ? `ram:${v}` : v < FIRST_LAYER ? `rom:${v - PRESETS}` : `layer:${v - FIRST_LAYER}`);
  return name ? `${v} ${String(name).trim()}` : `${v}`;
};
const programs = (from, to) => { const values = Array.from({ length: to - from + 1 }, (_, i) => from + i), make = (ctx) => programChoices(null, { values, label: programText(ctx) }); return { size: 2, signed: from < 0, options: make(null), dynamic: (_d, ctx) => ({ options: make(ctx) }) }; };
const PROGRAM = programs(0, 499), SOUND = programs(-1, 399);

// ------------------------------------------------------------------ a layer: up to four presets
export const LAYER_PARAMS = Array.from({ length: ELEMENTS }, (_, i) => {
  const o = 12 + 12 * i, E = (num, at, label, type) => field(`e${i}n${num}`, num, o + at, `Preset ${i + 1}`, 'layer', label, type, { index: [132, i] });
  return [E(135, 0x0a, 'Preset', SOUND), E(133, 0, 'Low key', 'key'), E(134, 1, 'High key', 'key'), E(136, 6, 'Low velocity', 'seven'), E(137, 7, 'High velocity', 'seven'), E(139, 2, 'Volume', 'follow'), E(140, 3, 'Pan', 'follow'), E(141, 8, 'Transpose', 'semis'), E(142, 4, 'Octave', 'octave'), E(138, 5, 'Fine tune', 'amount')];
}).flat();

// ------------------------------------------------------------------ the settings of the module
const S = (num, offset, group, label, type, more) => field(`s${num}`, num, offset, group, 'main', label, type, more);
const wide = (t) => ({ ...t, size: 2 }), cc = (from, to) => ({ options: Array.from({ length: to - from + 1 }, (_, i) => [from + i, `${from + i}`]) });
export const bit = (at, i) => ({ options: OFF_ON, get: (d) => (d[at + (i >> 3)] >> (7 - (i & 7))) & 1, set: (d, v) => { const m = 0x80 >> (i & 7); d[at + (i >> 3)] = (d[at + (i >> 3)] & ~m) | (v ? m : 0); } });
export const SYSTEM_PARAMS = [
  S(153, 1, 'MIDI', 'MIDI mode', { options: list('Multi|Omni|Poly|Mono') }), S(118, 0x0a, 'MIDI', 'Current channel', wide({ options: Array.from({ length: 16 }, (_, i) => [i, `${i + 1}`]) }), { help: 'The channel of the modes Omni, Poly and Mono, and the one whose program the Preset page edits' }),
  S(157, 0x46, 'MIDI', 'Receive program change', 'onoff'), S(161, 0x4a, 'MIDI', 'Bank size', { options: [[0, '100'], [1, '128']] }), S(162, 0x4b, 'MIDI', 'Bank select', 'onoff', { help: 'Controller 32 selects the bank' }), S(160, 0x47, 'MIDI', 'Patch map in use', 'mapUse'), S(156, 0x48, 'MIDI', 'Overflow', { options: list('Off|Send|Receive') }, { help: 'Two modules share their voices: one sends the notes that it cannot play' }), S(180, 0, 'MIDI', 'Unit ID', { options: Array.from({ length: 16 }, (_, i) => [i, `${i}`]) }, { help: 'With two modules on one MIDI port, give each its own. Then set the SysEx device ID on the Connect page' }),
  S(145, 0x0c, 'Pitch', 'Transpose', wide(T.semis), { help: 'For the channels that have Transpose on (page MIDI channels)' }), S(146, 0x12, 'Pitch', 'Fine tune', wide(T.amount)), S(159, 0x39, 'Pitch', 'Tuning', 'sysTuning', { help: 'For presets that say Global' }), S(158, 0x38, 'Pitch', 'Velocity curve', 'sysCurve', { help: 'For presets that say Global' }),
  S(147, 0x3c, 'Vibrato', 'Wave', 'vibrato'), S(148, 0x3a, 'Vibrato', 'Rate', 'level'), S(149, 0x3e, 'Vibrato', 'Amplitude', 'level'), S(150, 0x3b, 'Vibrato', 'Rate by pressure', 'amount'), S(151, 0x3f, 'Vibrato', 'Amplitude by CTRL1', 'amount'),
  ...Array.from({ length: 5 }, (_, i) => S(170 + i, 2 + i, 'Controller numbers', `CTRL${i + 1}`, cc(1, 31))), ...Array.from({ length: 3 }, (_, i) => S(175 + i, 7 + i, 'Controller numbers', `PED${i + 1}`, cc(64, 79))),
  ...Array.from({ length: CHANNELS }, (_, i) => [field(`c${i}prog`, 117, 0x14 + 2 * i, `Channel ${i + 1}`, `ch${i}`, 'Program', PROGRAM, { channel: i }), field(`c${i}on`, 155, 0x36, `Channel ${i + 1}`, `ch${i}`, 'On', bit(0x36, i), { index: [154, i], help: 'In the MIDI mode Multi' }), field(`c${i}tr`, 144, 0x0e, `Channel ${i + 1}`, `ch${i}`, 'Transpose', bit(0x0e, i), { index: [143, i], help: 'This channel follows the setting Transpose' })]).flat(),
];
export const SYSTEM_SECTIONS = [{ key: 'main', label: 'Module' }, ...Array.from({ length: CHANNELS }, (_, i) => ({ key: `ch${i}`, label: `Channel ${i + 1}` }))];

// ------------------------------------------------------------------ patch maps, tunings, the velocity curve
const sixteen = (i) => `${i & ~15} to ${(i & ~15) + 15}`;
export const MAP_PARAMS = Array.from({ length: 128 }, (_, i) => ({ key: `t${i}`, num: 165, index: [164, i], offset: 2 * i, group: sixteen(i), label: `Program change ${i}`, ...PROGRAM }));
const three = (n) => String(n).padStart(3, '0');
/** A pitch: the key in the top 7 bits, 512 steps of a semitone below. */
export const pitchText = (v) => `${three(v >> 9)}.${three(v & 511)}`;
const pitchValue = (t) => { const m = /^\s*(\d{1,3})(?:[.,](\d{1,3}))?\s*$/.exec(t); return m ? (Math.min(127, Number(m[1])) << 9) | Math.min(511, Number(m[2] ?? 0)) : NaN; };
export const TUNING_PARAMS = Array.from({ length: 128 }, (_, i) => ({ key: `t${i}`, index: [167, i], offset: 2 * i, size: 2, group: 'Pitch of each key', label: `${NOTES[i % 12]}${Math.floor(i / 12) - 1}`, min: 0, max: 65535, input: 'number', format: pitchText, parse: pitchValue }));
export const CURVE_PARAMS = Array.from({ length: 128 }, (_, i) => ({ key: `t${i}`, num: 179, index: [178, i], offset: i, group: sixteen(i), label: `Velocity ${i}`, min: 0, max: 127, input: 'number' }));

// ------------------------------------------------------------------ the mainframe and its superpatches
const PORTS = { options: list('MIDI #1|MIDI #2') }, mix = { min: 0, max: 24 }, eq = { signed: true, min: -12, max: 12, format: signed };
const OUTS = ['Module 1 left', 'Module 1 right', 'Module 2 left', 'Module 2 right', 'External left', 'External right'], HZ = ['63 Hz', '125 Hz', '250 Hz', '500 Hz', '1 kHz', '2 kHz', '4 kHz'];
const sound = (mixAt, eqAt, more) => [...OUTS.map((label, i) => ({ key: `mix${i}`, num: 16 + i, offset: mixAt + i, group: 'Mixer', label, ...mix, ...more })), ...HZ.map((label, i) => ({ key: `eq${i}`, num: 22 + i, offset: eqAt + i, group: 'Equalizer', label, ...eq, control: 'fader', ...more }))];
export const SETUP_PARAMS = [
  ...sound(0x10, 0x08),
  { key: 'f38', num: 38, offset: 0, group: 'MIDI', label: 'MIDI channel', size: 2, options: Array.from({ length: 16 }, (_, i) => [i, `${i + 1}`]) }, { key: 'f39', num: 39, offset: 4, group: 'MIDI', label: 'MIDI port', ...PORTS, help: 'The port on which the mainframe listens' }, { key: 'f40', num: 40, offset: 6, group: 'MIDI', label: 'Unit ID', options: Array.from({ length: 16 }, (_, i) => [i, `${i}`]) },
  { key: 'f29', num: 29, offset: 0x0f, group: 'MIDI', label: 'Superpatch control', signed: true, options: [[-1, 'Song Select'], ...Array.from({ length: 121 }, (_, i) => [i, `Controller ${i}`])], help: 'The message that selects a superpatch' },
  { key: 'f41', num: 41, offset: 0x16, group: 'Modules', label: 'Module 1 listens to', ...PORTS }, { key: 'f42', num: 42, offset: 0x17, group: 'Modules', label: 'Module 2 listens to', ...PORTS },
  { key: 'f43', num: 43, offset: 7, group: 'Display', label: 'View angle', signed: true, min: -10, max: 10, format: signed },
];
export const KINDS = ['Off', 'Continue', 'Stop', 'Start', 'Song Sel', 'Prog Chg'];
const KIND_LIST = [...KINDS.map((t, i) => [i - 6, t]), ...Array.from({ length: 121 }, (_, i) => [i, `Controller ${i}`])], TO = [...Array.from({ length: 16 }, (_, i) => [i, `Module, channel ${i + 1}`]), ...Array.from({ length: 16 }, (_, i) => [i - 16, `MIDI OUT, channel ${i + 1}`])];
export const SUPER_PARAMS = [
  ...[0, 1].flatMap((m) => Array.from({ length: CHANNELS }, (_, i) => ({ key: `m${m}c${i}`, offset: 0x1a + 0x20 * m + 2 * i, group: `Module ${m + 1}`, section: 'programs', label: `Channel ${i + 1}`, ...PROGRAM }))),
  ...sound(0x0a, 0x12, { section: 'mixer' }), ...[0, 1].map((m) => ({ key: `port${m}`, offset: 0x10 + m, group: 'Modules', section: 'mixer', label: `Module ${m + 1} listens to`, ...PORTS })),
  ...[0, 1].flatMap((m) => Array.from({ length: MESSAGES }, (_, i) => { const o = 0x5a + 150 * m + 3 * i, base = { group: `Message ${i + 1} of module ${m + 1}`, section: `msg${m}` }; return [{ key: `g${m}x${i}k`, offset: o, ...base, label: 'Message', signed: true, options: KIND_LIST }, { key: `g${m}x${i}c`, offset: o + 1, ...base, label: 'To', signed: true, options: TO }, { key: `g${m}x${i}v`, offset: o + 2, ...base, label: 'Value', min: 0, max: 127, input: 'number' }]; })).flat(),
];
export const SUPER_SECTIONS = [{ key: 'programs', label: 'Programs' }, { key: 'mixer', label: 'Mixer and EQ' }, ...[1, 2].map((m) => ({ key: `msg${m - 1}`, label: `Messages of module ${m}`, rows: { match: /^Message \d+/, title: `Messages of module ${m}`, head: 'Message' } }))];

// ------------------------------------------------------------------ names and starting values (our own)
export const nameOf = (d, n = 12) => String.fromCharCode(...d.slice(0, n)).replace(/[^ -~]/g, ' ').trimEnd();
export const putName = (d, t, n = 12) => { for (let i = 0; i < n; i++) { const c = t.charCodeAt(i); d[i] = c >= 32 && c < 127 ? c : 32; } return d; };
export const fill = (d, params, values) => { const by = new Map(params.map((p) => [p.key, p])); for (const [k, v] of Object.entries(values)) writeParam(d, by.get(k), v); return d; };
export const initPreset = (name = 'Init') => fill(putName(new Uint8Array(PRESET), name), PRESET_PARAMS, {
  p14: 2, p21: 2, p20: 6, p16: 50, p23: 50, p29: 70, p30: 1, p32: 30, p35: 3, p49: 99, p51: 1, p52: 1, p36: 2, p37: 45, p38: 50, p39: 25, p42: 99, p53: 0, p54: 40, p55: 90, p56: 20, p59: 99, p60: 40, p63: 10, p64: 30, p65: 50, p66: 20, p69: 99,
  p73: 1, p74: 40, p75: 99, p83: 1, p84: 25, p85: 99, p99: 0, p101: 1, p106: -2, p107: -2, p110: 127, p111: 2, p112: 1,
});
export function initLayer(name = 'Init layer') { const d = putName(new Uint8Array(LAYER), name); for (let i = 0; i < ELEMENTS; i++) fill(d, LAYER_PARAMS, { [`e${i}n135`]: i ? -1 : 0, [`e${i}n134`]: 127, [`e${i}n137`]: 127, [`e${i}n139`]: 127, [`e${i}n140`]: 64 }); return d; }
export function initSystem() {
  const d = new Uint8Array(SYSTEM); fill(d, SYSTEM_PARAMS, { s157: 1, s161: 1, s162: 1, s160: -1, s159: -1, ...Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`s${170 + i}`, i + 1])), ...Object.fromEntries([0, 1, 2].map((i) => [`s${175 + i}`, 64 + i])) });
  d.fill(0xff, 0x0e, 0x10); d.fill(0xff, 0x36, 0x38); return d;
}
export const initMap = () => Uint8Array.from({ length: TABLE }, (_, i) => (i & 1 ? i >> 1 : 0));
export const initTuning = () => Uint8Array.from({ length: TABLE }, (_, i) => (i & 1 ? 0 : i));
export const initCurve = () => Uint8Array.from({ length: CURVE }, (_, i) => i);
export function initSuper(name = 'Init') { const d = putName(new Uint8Array(SUPER), name, 10); d.fill(24, 0x0a, 0x10); for (let i = 0; i < 2 * MESSAGES; i++) { d[0x5a + 3 * i] = 0xfa; d[0x5a + 3 * i + 2] = 127; } return d; }
export function initSetup() { const d = new Uint8Array(SETUP); d.fill(24, 0x10, 0x16); return d; }
