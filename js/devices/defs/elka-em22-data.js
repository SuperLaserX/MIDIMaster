// The Elka EM-22's presets and programs: every byte with the text and the numbers its display gives them, read from its OS 3.1 (parameter
// names A0DF, kinds in the byte before each name, value tables A6E2-AB0D). docs/devices/elka-em22.md.
import { paramRange } from '../../core/model/memmap.js';
import { noteName } from '../../core/music.js';
import { programList } from '../generic/program-list.js';

export const PRESET = 75, PROGRAM = 16, ROMS = 64, INTERNAL = 32, PROGRAMS = 16, NAME_AT = 64;
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const two = (v) => String(v).padStart(2, '0');
const signed = (v) => (v > 0 ? `+${v}` : String(v));

// ------------------------------------------------------------------ the numbers it shows for a stored value
const WF_B = [0, 0, 1, 1, 2, 2, 3, 4, 4, 5, 6, 6, 7, 7, 8, 8], SEMI = [0, 0, 1, 2, 3, 4, 5, 6, 6, 7, 8, 9, 10, 11, 12, 12];
export const SHOWN = {
  amount: (v) => (v < 28 ? v >> 1 : v <= 100 ? v - 14 : 86 + ((v - 100) >> 1)), // 0-127 as 0-99
  pulse: (v) => (v <= 30 ? v >> 1 : v <= 33 ? (v + 1) >> 1 : (v + 2) >> 1), // 0-63 as 0-32
  half: (v) => (v + 1) >> 1, // 0-31 as 0-16
  saw: (v) => WF_B[v], semi: (v) => SEMI[v], plain: (v) => v,
  balance: (v) => (v < 32 ? v - 31 : v - 32),
  key: (v) => Math.max(1, Math.min(61, v - 1)), // 0-63 as 1-61
};
const knob = (kind, max, more = {}) => ({ min: 0, max, format: (v) => String(SHOWN[kind](v)), ...more });
const amount = (more) => knob('amount', 127, more), half = (more) => knob('half', 31, more), kvs = (more) => knob('plain', 7, more);
const opts = (...names) => ({ options: names.map((n, i) => [i, n]) });
const ENV = opts('1 Envelope 1', '2 Envelope 2'), POL = opts('-1', '+1'), PITCH_POL = opts('-1', '+1', '-+');
const RANGE = opts("1 (16')", "2 (8')", "3 (4')", "4 (2')"), KEYFOL = opts('1', '2', '3', '4'), WAVES = opts('1 Sine', '2 Sawtooth', '3 Square', '4 Random');
/** Two stored values shown as one number: read as the first of them, left as it is until it is changed. */
const folded = (offset, options, canon) => ({ options, get: (d) => canon(d[offset]), set: (d, v) => { d[offset] = v; } });

// ------------------------------------------------------------------ a preset: settings 1-60, in the unit's order
export const G = { d1: 'DCO 1', d2: 'DCO 2', mix: 'DCO mix', lfo: 'LFO', e1: 'Envelope 1', e2: 'Envelope 2', vca: 'VCA and chorus', vcf: 'VCF' };
const VEL = 'Key velocity sensitivity.';
const dco = (n) => {
  const s = (k) => `${k}${n}`;
  return [
    ...(n === 2 ? [[s('source'), 'Source', (o) => folded(o, [[0, '1 Waves'], [1, '2 Noise 1'], [3, '3 Noise 2']], (v) => (v === 2 ? 1 : v)), 'WAV/NS1/NS2']] : []),
    [s('pulse'), 'Wave A: Square to Pulse', knob('pulse', 63, { help: '0 is off, 1 a square, 32 the thinnest pulse.' }), 'WF A SQ~PUL'],
    [s('saw'), 'Wave B: Saw to Triangle', knob('saw', 15, { help: '0 is off, 1 a sawtooth, 8 a triangle.' }), 'WF B SW~TRI'],
    [s('pwm'), 'Wave A: LFO PWM', half(), 'WFA LFO PWM'],
    [s('vib'), 'Vibrato Depth', amount(), 'VIB LFO DEP'],
    [s('range'), 'Range', RANGE, 'RN 16 8 4 2'],
    [s('tune'), 'Tune', knob('semi', 15, { help: 'Semitones.' }), 'TUNE S/TONE'],
    ...(n === 2 ? [['detune', 'Detune', half(), 'DETUNE']] : []),
    [s('penv'), 'Pitch Envelope', ENV, 'P.ENV:E1/E2'],
    [s('ppol'), 'Pitch Env Polarity', PITCH_POL, 'P.ENV:POLTY'],
    [s('pdep'), 'Pitch Env Depth', amount(), 'P.ENV:DEPTH'],
  ].map(([k, label, more, unit]) => [G[`d${n}`], k, label, more, unit === 'DETUNE' ? unit : `DCO${n} ${unit}`]);
};
const env = (n) => [
  ['a', 'Attack', amount({ help: 'A speed: 99 is the fastest.' }), 'ATTACK a'], ['d', 'Decay 1', amount({ help: 'A speed: 99 is the fastest.' }), 'DECAY 1 d1'],
  ['b', 'Breakpoint', amount(), 'BREAKPNT b'], ['c', 'Decay 2', amount({ help: 'A speed: 99 is the fastest.' }), 'DECAY 2 d2'],
  ['s', 'Sustain', amount(), 'SUSTAIN s'], ['r', 'Release', amount({ help: 'A speed: 99 is the fastest.' }), 'RELEASE r'],
  ['v', 'Velocity to Attack', kvs({ help: VEL }), 'ATTACK KVS'], ['k', 'Key Follow', KEYFOL, 'KEY FOL[TR]'],
].map(([k, label, more, unit]) => [G[`e${n}`], `${k}${n}`, label, more, `ENV${n} ${unit}`]);
const LIST = [
  ...dco(1), ...dco(2),
  [G.mix, 'sync', 'Sync', opts('0 Off', '1 On'), 'DCO SYNC OFF=0'],
  [G.mix, 'xmod', 'Cross Mod to Cutoff', amount(), 'DCO XMOD CUTOFF'],
  [G.mix, 'bal', 'Balance', knob('balance', 63, { format: (v) => signed(SHOWN.balance(v)), help: '+31 is DCO 1 alone, -31 DCO 2 alone.' }), 'DCO BALANCE'],
  [G.mix, 'balEnv', 'Balance Envelope', ENV, 'DCO ENV BAL 1/2'], [G.mix, 'balPol', 'Balance Env Polarity', POL, 'DCO ENV BAL POL.'],
  [G.mix, 'balDep', 'Balance Env Depth', amount(), 'DCO ENV BAL DEP.'], [G.mix, 'balVel', 'Velocity to Balance Env', kvs({ help: VEL }), 'DCO ENV BAL KVS'],
  [G.lfo, 'lfoWave', 'Wave', WAVES, 'LFO SI SW SQ RND'], [G.lfo, 'lfoRate', 'Frequency', amount(), 'LFO FREQUENCY'], [G.lfo, 'lfoDelay', 'Delay Time', amount(), 'LFO DELAY TIME'],
  [G.lfo, 'lfoTouch', 'Aftertouch Depth', amount(), 'LFO 2nd TCH DEP'],
  ...env(1), ...env(2),
  [G.vca, 'chorus', 'Chorus', (o) => folded(o, [[0, '0 Off'], [1, '1'], [3, '2']], (v) => (v === 2 ? 1 : v)), 'CHORUS  OFF/1/2'],
  [G.vca, 'vcaVel', 'Velocity to Envelope 1', kvs({ help: VEL }), 'VCA ENV1:KVS'], [G.vca, 'vcaLfo', 'LFO Depth', amount(), 'VCA LFO MOD DEP.'], [G.vca, 'volume', 'Volume', half(), 'VCA VOLUME'],
  [G.vcf, 'cutoff', 'Cutoff', amount(), 'VCF CUTOFF'], [G.vcf, 'reso', 'Resonance', amount(), 'VCF RESONANCE'], [G.vcf, 'fKey', 'Key Follow', amount(), 'VCF KEY FOLLOW'],
  [G.vcf, 'fLfo', 'LFO Depth', amount(), 'VCF LFO MOD DEP.'], [G.vcf, 'fEnv', 'Envelope', ENV, 'VCF ENV1 / ENV2'], [G.vcf, 'fPol', 'Envelope Polarity', POL, 'VCF ENV:POLARITY'],
  [G.vcf, 'fDep', 'Envelope Level', amount(), 'VCF ENV:LEVEL'], [G.vcf, 'fVel', 'Velocity Sensitivity', kvs(), 'VCF KEY VEL SENS'], [G.vcf, 'fTouch', 'Aftertouch Depth', half(), 'VCF 2nd TCH SENS'],
];
const make = (offset, number, group, key, label, more, unit) => {
  const m = typeof more === 'function' ? more(offset) : more;
  return { key, label, group, offset, size: 1, number, unitText: unit, ...m, help: `${m.help ? `${m.help} ` : ''}EM-22: ${number} ${unit}.` };
};
export const PARAMS = LIST.map(([group, key, label, more, unit], i) => make(i, i + 1, group, key, label, more, unit));

const topOf = (p) => (p.set ? 3 : paramRange(p).max);
const TOPS = PARAMS.map(topOf);
/** A preset the unit can play: each setting in its range, a printable name, the end mark behind it. Bytes 60-63 have no use and stay. */
export function tidyPreset(b) {
  const d = Uint8Array.from({ length: PRESET }, (_, i) => (b[i] ?? 0) & 127);
  TOPS.forEach((top, i) => { d[i] = Math.min(d[i], top); });
  for (let i = NAME_AT; i < NAME_AT + 10; i++) if (d[i] < 32) d[i] = 32;
  d[NAME_AT + 10] = 0;
  return d;
}
export const nameOf = (d) => String.fromCharCode(...d.slice(NAME_AT, NAME_AT + 10)).trimEnd();
export function setName(d, text) { for (let i = 0; i < 10; i++) d[NAME_AT + i] = i < text.length ? text.charCodeAt(i) & 127 : 32; return d; }
/** Our own start sound: a sawtooth, the filter half open, a plain envelope. */
export function initPreset() {
  const d = new Uint8Array(PRESET), o = {
    saw1: 2, range1: 1, penv1: 1, ppol1: 1, saw2: 2, range2: 1, penv2: 1, ppol2: 1, bal: 63, balEnv: 1, balPol: 1, lfoRate: 60, a1: 127, d1: 60, b1: 127, c1: 40, s1: 127, r1: 80, a2: 127, d2: 60, b2: 90, c2: 40, s2: 60, r2: 80,
    volume: 25, cutoff: 80, fKey: 64, fEnv: 1, fPol: 1, fDep: 30,
  };
  for (const p of PARAMS) if (o[p.key] != null) d[p.offset] = o[p.key];
  d.fill(127, 60, 64);
  return setName(d, 'INIT');
}

// ------------------------------------------------------------------ a program: two presets, and settings 64-75
/** The names of the 64 presets in its ROM (OS 3.1), for the lists. */
export const ROM_NAMES = ['PIANO 1', 'PIANO 2', 'PIANO 3', 'EL PIANO 1', 'EL PIANO 2', 'EL PIANO 3', 'MET PIANO', 'P CHORUS', 'HARPSICH', 'HONKY TONK', 'CLAV', 'SYN CLAV', 'CELESTE', 'GLOKENSPL', 'MARIMBA', 'BANJO',
  'VIBES', 'J GUITAR 1', 'J GUITAR 2', 'GUITAR 1', 'GUITAR 2', 'GUITAR 3', 'HARP 1', 'HARP 2', 'SITAR', 'BASS 1', 'BASS 2', 'SLAP BASS', 'SYN BASS', 'BRASS 1', 'BRASS 2', 'BRASSFIFTH',
  'SYN BRASS', 'STAB BRASS', 'BRASS ENS', 'DUALCLARIN', 'SAX 1', 'SAX 2', 'FLUTE', 'ACCORDION', 'HARMONICA', 'STRINGS 1', 'STRINGS 2', 'STRINGS 3', 'STRINGORCH', 'ORGAN 1', 'ORGAN 2', 'PIPE ORGAN',
  'CIAK', 'VOCAL 1', 'VOCAL 2', 'GTR SOLO', 'SYN LEAD', 'FILT WAVE', 'TOMS', 'TIMPANI', 'GHOSTS', 'SOUNDTRACK', 'WAVEAURA', 'CHURCHBELL', 'XMAS BELLS', 'SOFTENS', 'SPATIAL', 'JUMP'];
/** Number 1-96 as the unit counts: 1-64 its ROM, 65-96 its own memory. slot: [bank, index]. */
export const slotOf = (v) => (v <= ROMS ? [1, v - 1] : [0, v - ROMS - 1]);
export const presetLabel = (v) => (v <= ROMS ? `${two(v)} ${ROM_NAMES[v - 1]}` : two(v));
const presets = () => programList({ object: 'preset', values: upTo(ROMS + INTERNAL).map((i) => i + 1), label: presetLabel, slot: slotOf });
const odd = (n) => (n ? 2 * n - 1 : 0), CHANNELS = (from) => upTo(17).slice(from).map((n) => [odd(n), n ? String(n) : '0 (omni)']);
const chanOf = (v) => odd(SHOWN.half(Math.min(31, v)));
export const P = { sound1: 0, sound2: 1, balance: 2, sysex: 6, pc: 7, ch2: 8, ch1: 9, mode: 12, split: 15 };
const ON = { ...opts('0 Off', '1 On'), control: 'switch' };
const pr = (offset, number, section, group, key, label, more, unit) => ({ ...make(offset, number, group, key, label, more, unit), section, ...(number ? {} : { help: more.help }) });
export const PG = { sounds: 'Sounds', split: 'Split', play: 'Playing', midi: 'MIDI' };
export const PROGRAM_PARAMS = [
  pr(0, 0, 's1', 'Sound 1', 'sound1', 'Preset', { ...presets(), help: 'The upper line of the display. All six voices; five with the split on.' }),
  pr(9, 69, 's1', 'Sound 1', 'ch1', 'MIDI Channel', { ...folded(9, CHANNELS(0), chanOf), help: 'Also the channel for program changes and SysEx. Omni: a split goes by the key position.' }, 'LEFT  SPLIT/FULL'),
  pr(1, 0, 's2', 'Sound 2', 'sound2', 'Preset', { ...presets(), help: 'The lower line of the display. One voice, with the split on.' }),
  pr(8, 70, 's2', 'Sound 2', 'ch2', 'MIDI Channel', { ...folded(8, CHANNELS(1), (v) => Math.max(1, chanOf(v))), help: 'With the split on. If it is the same as the other channel, the unit takes the next one.' }, 'RIGHT SPLIT POLY'),
  pr(15, 0, 'all', PG.split, 'split', 'Split', { ...ON, help: 'Off: sound 1 on its own.' }),
  pr(12, 66, 'all', PG.split, 'mode', 'Mode', { ...folded(12, [[0, '0 Sound 2 above the split'], [1, '1 Sound 2 below the split'], [3, '2 Sound 2 on the highest key']], (v) => (v === 2 ? 1 : v)), help: 'With two channels, 1 changes them over.' }, 'MODE'),
  pr(13, 65, 'all', PG.split, 'point', 'Key Position', { ...folded(13, upTo(63).slice(2).map((r) => [r, `${SHOWN.key(r)} (${noteName(r + 35)})`]), (v) => Math.max(2, Math.min(62, v))), help: 'The first key above the split, with the channel on omni. With two channels the channels decide.' }, 'KEY  POSITION'),
  pr(2, 0, 'all', PG.split, 'balance', 'Balance', { min: 0, max: 127, help: 'With the split on: 0 sound 1, 64 both, 127 sound 2.' }),
  pr(14, 64, 'all', PG.play, 'porta', 'Portamento Time', knob('plain', 7, { help: '0 is off.' }), 'PORT. TIME 0=OFF'),
  pr(11, 67, 'all', PG.play, 'wheelVib', 'Wheel Vibrato Depth', amount(), 'WHEEL L. VIB DEP'),
  pr(10, 68, 'all', PG.play, 'bend', 'Wheel Pitch Depth', knob('semi', 15, { help: 'Semitones.' }), 'WHEEL PITCH DEP.'),
  pr(7, 71, 'all', PG.midi, 'pc', 'Program Change', { ...ON, help: 'Off: program changes from here do nothing while this program plays.' }, 'MIDI PROG.CHANGE'),
  pr(5, 73, 'all', PG.midi, 'touch', 'Aftertouch', ON, 'MIDI 2nd TOUCH'),
  pr(4, 74, 'all', PG.midi, 'wheel', 'Wheels', { ...ON, help: 'Pitch bend and modulation.' }, 'MIDI WHEEL'),
  pr(3, 75, 'all', PG.midi, 'pedals', 'Pedals', { ...ON, help: 'Volume and sustain (CC 7, 64).' }, 'PEDALS   EFFECTS'),
];
const PTOPS = [96, 96, 127, 1, 1, 1, 1, 1, 31, 31, 15, 127, 3, 63, 7, 1];
/** Byte 6 (SYSTEM EXCLUSIVE) is stored with a program, but the unit does not use it when it loads one: it stays as it is. */
export function tidyProgram(b) {
  const d = Uint8Array.from(PTOPS, (top, i) => Math.min((b[i] ?? 0) & 127, top));
  d[0] ||= 1; d[1] ||= 1;
  return d;
}
export const initProgram = () => Uint8Array.from([1, 26, 64, 1, 1, 1, 1, 1, 3, 1, 3, 40, 0, 20, 0, 0]);
