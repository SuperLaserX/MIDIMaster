// Elektron Machinedrum: every setting of a kit and of the global slots with the unit's own texts and ranges
// (OS 1.63), and the message that changes it on the unit.
import { MACHINES, CONTROLLERS } from './elektron-md-data.js';
import { KIT, GLOBAL, msg, globalDump } from './elektron-md-format.js';

export const TRACKS = ['01-BD', '02-SD', '03-HT', '04-MT', '05-LT', '06-CP', '07-RS', '08-CB', '09-CH', '10-OH', '11-RC', '12-CC', '13-M1', '14-M2', '15-M3', '16-M4'];
/** The keys that play the tracks in the unit's default key map; the editor's own row numbers. */
export const NOTES = [36, 38, 40, 41, 43, 45, 47, 48, 50, 52, 53, 55, 57, 59, 60, 62];
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
const signed = (v) => (v > 64 ? `+${v - 64}` : String(v - 64));
const list = (...t) => t.map((x, i) => [i, x]);

// ---------------------------------------------------------------- what a unit's editor state holds
const states = new WeakMap();
/** base: the base channel (null: none, undefined: not read), slots shown and in use; one per connected unit. */
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x ?? states;
  if (!states.has(key)) states.set(key, { base: undefined, map: null, global: 0, kit: null, pattern: null, song: null, extended: null });
  return states.get(key);
}

// ---------------------------------------------------------------- machines
const byId = new Map(MACHINES.map(([id, name, params, defaults, kinds]) => [id, {
  id, name, params: params.split(',').map((x) => x || null), defaults: defaults.match(/../g).map((x) => parseInt(x, 16)), kinds: [...kinds].map((x) => parseInt(x, 16)),
}]));
const NONE = { ...byId.get(0), name: 'GND---' };
export const machine = (id) => byId.get(id) ?? NONE;
const USER = (id) => id >= 0x80, MK2 = (id) => id >= 0xa4;
export const machineText = (id) => { const m = byId.get(id); return m ? `${m.name}${MK2(id) ? ' (MKII)' : USER(id) ? ' (UW)' : ''}` : `GND--- (${id})`; };
export const MACHINE_OPTIONS = MACHINES.map(([id]) => [id, machineText(id)]);
const isMid = (id) => id >= 0x60 && id < 0x70, ALL = 0x70, EIGHT = 0x71;
const family = (id) => (isMid(id) ? 'mid' : id === ALL || id === EIGHT ? String(id) : 'sound');
const EFFECTS = ['AMD', 'AMF', 'EQF', 'EQG', 'FLTF', 'FLTW', 'FLTQ', 'SRR'], ROUTING = ['DIST', 'VOL', 'PAN', 'DEL', 'REV', 'LFOS', 'LFOD', 'LFOM'];
const MID2 = ['CC1D', 'CC1V', 'CC2D', 'CC2V', 'CC3D', 'CC3V', 'CC4D', 'CC4V'], MID3 = ['CC5D', 'CC5V', 'CC6D', 'CC6V', 'PCHG', 'LFOS', 'LFOD', 'LFOM'];
const PAIRS = range(8, 1).flatMap((n) => [`P${n} TRACK`, `P${n} PAR`]);
/** What the unit puts in parameters 8-23 for a new machine. */
const FILL = {
  sound: [0, 0, 64, 64, 0, 127, 0, 0, 0, 127, 64, 0, 0, 64, 0, 0], mid: [0, 64, 0, 64, 0, 64, 0, 64, 0, 64, 0, 64, 0, 64, 0, 0],
  [ALL]: Array(16).fill(64), [EIGHT]: range(8).flatMap((n) => [n, 0]),
};
/** The name of parameter i (0-23) of a machine, as on the unit; null: the machine has none there. */
export function paramName(id, i) {
  if (i < 8) return machine(id).params[i] ?? null;
  if (isMid(id)) return i < 16 ? MID2[i - 8] : MID3[i - 16];
  if (id === EIGHT) return PAIRS[i - 8];
  return i < 16 ? EFFECTS[i - 8] : ROUTING[i - 16];
}
const HELP = {
  PTCH: 'Pitch', DEC: 'Decay time', RAMP: 'Pitch sweep amount', RDEC: 'Pitch sweep decay', STRT: 'Start: click, or the sample\'s start point', NOIS: 'Noise', HARM: 'Harmonics', CLIP: 'Clipping',
  SNAP: 'Attack snap', TONE: 'Tone', DAMP: 'Damping', HPF: 'High pass filter', LPF: 'Low pass filter', HP: 'High pass filter', MTAL: 'Metallic tone', GAP: 'Gap between the pulses', MOD: 'FM amount', MFRQ: 'FM frequency', MDEC: 'FM decay', MFB: 'FM feedback', FB: 'Feedback',
  RTRG: 'Retrigger', RTIM: 'Retrigger time', BEND: 'Pitch bend', HOLD: 'Hold time', BRR: 'Bit rate reduction', END: 'Sample end point', TUNE: 'Tuning', HARD: 'Hardness', TENS: 'Tension', RING: 'Ringing',
  AMD: 'Amplitude modulation depth', AMF: 'Amplitude modulation frequency', EQF: 'EQ frequency', EQG: 'EQ gain', FLTF: 'Filter base frequency', FLTW: 'Filter width', FLTQ: 'Filter resonance', SRR: 'Sample rate reduction',
  DIST: 'Distortion', VOL: 'Volume of the machine', PAN: 'Pan', DEL: 'Send to the Rhythm Echo', REV: 'Send to the Gate Box', LFOS: 'LFO speed', LFOD: 'LFO depth', LFOM: 'Mix of the LFO\'s two shapes: 0 SHP1, 127 SHP2',
  N2: 'A second note, in semitones from the first', N3: 'A third note, in semitones from the first', LEN: 'Note length', VEL: 'Velocity', PB: 'Pitch bend', MW: 'Mod wheel', AT: 'Aftertouch', PCHG: 'Program change sent', NOTE: 'The note sent',
  MLEV: 'Level of the main mix recorded', MBAL: 'Balance of the main mix recorded', ILEV: 'Level of the inputs recorded', IBAL: 'Balance of the inputs recorded', RATE: 'Sample rate of the recording',
};
const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteText = (v) => `${KEYS[v % 12]}${Math.floor(v / 12) - 2}`;
const NOTE_LIST = range(128).map((v) => [v, noteText(v)]);
const CC_LIST = CONTROLLERS.map((t, v) => [v, v === 0 ? t : v === 1 ? `${t} (0)` : /^\d+$/.test(t) ? t : `${t} (${v})`]);
const PROGRAMS = range(128).map((v) => [v, v ? String(v) : 'OFF']);
const TRACK_LIST = TRACKS.map((t, i) => [i, t]);
const targets = (id) => range(24).map((i) => [i, paramName(id, i) ?? '-']);
const COMMON = { min: 0, max: 127, options: undefined, format: undefined, hidden: false, readOnly: false, help: undefined, control: undefined };
/** How parameter i of a machine is shown: { label, options | min, max, format, hidden, help }; tracks: the kit's machine of a track. */
export function paramView(id, i, valueBefore = 0, machineOf = () => 0) {
  const label = paramName(id, i);
  if (!label) return { ...COMMON, label: `Parameter ${i + 1}`, hidden: true };
  const out = { ...COMMON, label, help: HELP[label] };
  if (isMid(id)) {
    if (label === 'NOTE') return { ...out, options: NOTE_LIST };
    if (label === 'N2' || label === 'N3') return { ...out, format: (v) => (v === 64 ? 'OFF' : signed(v)) };
    if (label === 'LEN') return { ...out, format: (v) => `${v}/32` };
    if (label === 'PB') return { ...out, format: signed };
    if (/^CC\dD$/.test(label)) return { ...out, options: CC_LIST, help: 'The controller this pair sends' };
    if (/^CC\dV$/.test(label)) return { ...out, help: 'The value it sends' };
    if (label === 'PCHG') return { ...out, options: PROGRAMS };
    return out;
  }
  if (id === ALL) return { ...out, format: signed, help: i < 8 ? 'Moves this synthesis parameter of all tracks' : 'Moves this parameter of all tracks' };
  if (id === EIGHT) {
    if (i < 8) return { ...out, help: 'Sets the parameter selected below' };
    if (i % 2 === 0) return { ...out, options: TRACK_LIST };
    return { ...out, options: targets(machineOf(valueBefore)) };
  }
  const kind = i < 8 ? machine(id).kinds[i] : [3, 1, 3, 5, 3, 3, 1, 1, 1, 1, 5, 1, 1, 3, 3, 1][i - 8];
  return kind & 4 ? { ...out, format: signed } : out;
}

// ---------------------------------------------------------------- kit
const at = { p: (t, i) => KIT.params + 24 * t + i, lfo: (t, i) => KIT.lfo + 36 * t + i };
export const machineOf = (d, t) => (d[KIT.machine + 4 * t + 2] << 8) | d[KIT.machine + 4 * t + 3];
/** Another machine on a track, as the unit does it: the synthesis values of the machine; the effects too when `pages` is 1, everything when it is 2. */
export function setMachine(d, t, id, pages = null) {
  const was = machineOf(d, t), all = pages ?? (family(was) === family(id) ? 0 : 2);
  d.set([0, 0, id >> 8, id & 255], KIT.machine + 4 * t);
  const m = machine(id), fx = { 120: 1, 121: 0, 122: 2, 123: 3 }[id];
  for (let i = 0; i < 8; i++) d[at.p(t, i)] = id === EIGHT ? d[at.p([0, 1, 2, 3, 4, 5, 7, 0][i], 0)] : fx === undefined ? m.defaults[i] : d[KIT.fx + 8 * fx + i];
  if (all) FILL[family(id)].slice(0, 8 * all).forEach((v, i) => { d[at.p(t, 8 + i)] = v; });
  if (id === ALL) d[at.lfo(t, 0)] = 16; else if (d[at.lfo(t, 0)] === 16) d[at.lfo(t, 0)] = t;
  return all;
}
const CC_BASE = [16, 40, 72, 96];
/** The controller message of a track's parameter (0-23) or level (24); nothing when the unit's base channel is not known or off. */
export function trackCc(ctx, t, i, v) {
  const { base } = stateOf(ctx);
  return base === undefined || base === null ? null : [0xb0 | ((base + (t >> 2)) & 15), i === 24 ? 8 + (t & 3) : CC_BASE[t & 3] + i, v];
}
const SHAPES1 = list('Triangle', 'Saw, falling', 'Square', 'Decay, straight', 'Decay, curved', 'Steps'), SHAPES2 = list('Triangle, inverted', 'Saw, rising', 'Square, inverted', 'Rise, straight', 'Rise, curved', 'Steps, inverted');
const lfo = (t, i, key, label, rest) => ({ key: `t${t}.${key}`, label, group: 'LFO', section: `t${t}`, offset: at.lfo(t, i), ...rest, send: (v) => msg(0x62, (t << 3) | i, v) });
const pos = [[0xff, '-'], ...TRACK_LIST];
const GROUP = (i) => (i < 8 ? 'Synthesis' : i < 16 ? 'Effects' : i < 21 ? 'Routing' : 'LFO');
const trackParams = (t) => [
  {
    key: `t${t}.machine`, label: 'Machine', group: 'Machine', section: `t${t}`, offset: KIT.machine + 4 * t, size: 4, options: MACHINE_OPTIONS,
    help: 'A new machine starts with its own synthesis values, as on the unit. ROM and RAM machines need the UW version.',
    set: (d, v) => { if (v !== machineOf(d, t)) stateOf(d).pages = setMachine(d, t, v); },
    send: (v, _ctx, d) => msg(0x5b, t, v & 127, v >> 7, stateOf(d).pages ?? 0),
  },
  { key: `t${t}.level`, label: 'Level', group: 'Machine', section: `t${t}`, offset: KIT.level + t, min: 0, max: 127, send: (v, ctx) => trackCc(ctx, t, 24, v) },
  ...range(24).map((i) => ({
    key: `t${t}.p${i}`, label: paramName(1, i) ?? `Parameter ${i + 1}`, group: GROUP(i), section: `t${t}`, offset: at.p(t, i), min: 0, max: 127,
    dynamic: (d) => paramView(machineOf(d, t), i, d[at.p(t, i - 1)], (x) => machineOf(d, Math.min(15, x))),
    send: (v, ctx) => trackCc(ctx, t, i, v),
  })),
  lfo(t, 0, 'lfoTrack', 'TRACK', { options: TRACK_LIST, help: 'The track the LFO moves', dynamic: (d) => (d[at.lfo(t, 0)] === 16 ? { options: [...TRACK_LIST, [16, 'ALL']] } : { options: TRACK_LIST }) }),
  lfo(t, 1, 'lfoParam', 'PARAM', { options: targets(1), help: 'The parameter it moves', dynamic: (d) => ({ options: targets(d[at.lfo(t, 0)] > 15 ? ALL : machineOf(d, d[at.lfo(t, 0)])) }) }),
  lfo(t, 2, 'shape1', 'SHP1', { options: SHAPES1 }), lfo(t, 3, 'shape2', 'SHP2', { options: SHAPES2 }),
  lfo(t, 4, 'update', 'UPDTE', { options: list('FREE', 'TRIG', 'HOLD'), help: 'FREE: runs on. TRIG: starts again with each trig. HOLD: each trig takes one value and keeps it' }),
  { key: `t${t}.trig`, label: 'TRIG POS', group: 'Trig and mute', section: `t${t}`, offset: KIT.trig + t, options: pos, help: 'A track that is played whenever this one is', send: (v) => msg(0x65, t, v & 127) },
  { key: `t${t}.mute`, label: 'MUTE POS', group: 'Trig and mute', section: `t${t}`, offset: KIT.mute + t, options: pos, help: 'A track that is cut off whenever this one plays', send: (v) => msg(0x66, t, v & 127) },
];
const FX_HELP = { LEV: 'Level', MOD: 'Modulation depth', MFRQ: 'Modulation frequency', FB: 'Feedback', FLTF: 'Filter frequency', FLTW: 'Filter width', MONO: 'Mono to stereo', DVOL: 'Dry volume', PRED: 'Pre-delay', DEC: 'Decay', DAMP: 'Damping', HP: 'High pass filter', LP: 'Low pass filter', GATE: 'Gate time', LF: 'Low shelf frequency', LG: 'Low shelf gain', HF: 'High shelf frequency', HG: 'High shelf gain', PF: 'Peak frequency', PG: 'Peak gain', PQ: 'Peak width', GAIN: 'Gain', ATCK: 'Attack', REL: 'Release', TRHD: 'Threshold', RTIO: 'Ratio', KNEE: 'Knee', OUTG: 'Output gain', MIX: 'Dry / compressed mix', TIME: 'Echo time, in steps of the tempo' };
export const FX = [
  ['Rhythm Echo', 1, 0x5d, 'TIME,MOD,MFRQ,FB,FLTF,FLTW,MONO,LEV'], ['Gate Box', 0, 0x5e, 'DVOL,PRED,DEC,DAMP,HP,LP,GATE,LEV'],
  ['EQ', 2, 0x5f, 'LF,LG,HF,HG,PF,PG,PQ,GAIN'], ['Dynamix', 3, 0x60, 'ATCK,REL,TRHD,RTIO,KNEE,HP,OUTG,MIX'],
];
const fxParams = FX.flatMap(([group, block, id, names]) => names.split(',').map((label, i) => ({
  key: `fx${block}.${i}`, label, group, section: 'fx', offset: KIT.fx + 8 * block + i, min: 0, max: 127, help: FX_HELP[label],
  ...(['LG', 'HG', 'PG', 'GAIN'].includes(label) ? { format: signed } : {}), send: (v) => msg(id, i, v),
})));
export const KIT_PARAMS = [...TRACKS.flatMap((_, t) => trackParams(t)), ...fxParams];
const kitParam = new Map(KIT_PARAMS.map((p) => [p.key, p]));
export const kitCell = (t, col) => kitParam.get(`t${t}.${col}`) ?? null;

// ---------------------------------------------------------------- names: 16 characters, the end is a zero byte
const SPECIAL = { 0x5b: 'Å', 0x5c: 'Ä', 0x5d: 'Ö' };
export const NAME_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZÅÄÖ 0123456789+-=&/().!?';
export function nameOf(d) {
  let s = '';
  for (let i = 0; i < 16 && d[i] && d[i] < 0x7f; i++) s += SPECIAL[d[i]] ?? String.fromCharCode(d[i]);
  return s.trimEnd();
}
export function putName(d, text) {
  const back = { Å: 0x5b, Ä: 0x5c, Ö: 0x5d }, t = [...String(text ?? '').toUpperCase()].filter((c) => NAME_CHARS.includes(c)).slice(0, 16);
  for (let i = 0; i < 16; i++) d[i] = i < t.length ? back[t[i]] ?? t[i].charCodeAt(0) : 0;
  return d;
}
export const nameField = (send) => ({ length: 16, chars: NAME_CHARS, upper: true, get: nameOf, set: putName, help: '16 characters: capitals, digits and + - = & / ( ) . ! ?', ...(send ? { send } : {}) });

const hex = (t) => t.match(/../g).map((x) => parseInt(x, 16));
/** The unit's own NEW KIT: no machine on any track. */
export function newKit() {
  const d = new Uint8Array(KIT.size);
  putName(d, 'NEW KIT');
  for (let t = 0; t < 16; t++) {
    d[KIT.level + t] = 100;
    d.set([64, 64], at.p(t, 0)); d.set(FILL.sound, at.p(t, 8));
    d.set([t, 0, 0, 4, 0], at.lfo(t, 0)); d.set([2, 0x9a], at.lfo(t, 30));
  }
  d.set(hex('00004000007f7f6020002000007f0060404040404040407f7f7f7f7f7f7f0000'), KIT.fx);
  d.fill(0xff, KIT.trig);
  return d;
}

// ---------------------------------------------------------------- global
const PATTERNS = range(128).map((n) => patternText(n));
export function patternText(n) { return `${'ABCDEFGH'[n >> 4]}${String((n & 15) + 1).padStart(2, '0')}`; }
const KEY_OPTIONS = [[0xff, '-'], ...TRACK_LIST, ...PATTERNS.map((t, i) => [0x10 + i, t]), [0x90, 'STRT'], [0x91, 'STOP']];
const G = GLOBAL, flag = (key, label, bit, texts, help) => ({ key, label, group: 'Sync', section: 'settings', offset: G.flags, shift: bit, bits: 1, options: texts, help });
const OUTPUTS = list('A', 'B', 'C', 'D', 'E', 'F', 'MAIN'), ON = list('OFF', 'ON');
export const GLOBAL_PARAMS = [
  { key: 'base', label: 'BASE CHANNEL', group: 'Control', section: 'settings', offset: G.base, options: [[0x7f, '--'], ...range(13).map((v) => [v, `${v + 1}-${v + 4}`])], help: 'Four channels: tracks 1-4 on the first, 5-8 on the second and so on. Notes come in on the first. With "--" the unit takes no notes and no controllers.' },
  { key: 'local', label: 'LOCAL CTRL', group: 'Control', section: 'settings', offset: G.local, options: ON },
  { key: 'pcIn', label: 'PRG CHANGE IN', group: 'Control', section: 'settings', offset: G.prg, shift: 0, bits: 1, options: ON, help: 'A program change selects the pattern' },
  { key: 'pcOut', label: 'PRG CHANGE OUT', group: 'Control', section: 'settings', offset: G.prg, shift: 1, bits: 1, options: ON },
  { key: 'pcCh', label: 'PRG CHANGE CHANNEL', group: 'Control', section: 'settings', offset: G.prg, shift: 2, bits: 5, options: [[0, 'BASE'], ...range(16, 1).map((v) => [v, String(v)])] },
  { key: 'knob', label: 'MKII KNOB RESOLUTION', group: 'Control', section: 'settings', offset: G.knob, options: list('24', '32') },
  { key: 'extended', label: 'Mode', group: 'Control', section: 'settings', offset: G.extended, options: list('CLASSIC', 'EXTENDED'), help: 'EXTENDED: a pattern brings its kit. CLASSIC: the kit stays when the pattern changes' },
  { key: 'tempo', label: 'Tempo', group: 'Sync', section: 'settings', offset: G.tempo, get: (d) => d[G.tempo] * 128 + d[G.tempo + 1], set: (d, v) => { d[G.tempo] = v >> 7; d[G.tempo + 1] = v & 127; }, min: 720, max: 7200, control: 'number', format: (v) => (v / 24).toFixed(1), parse: (t) => Math.round(Number(t) * 24), help: 'BPM', send: (v) => msg(0x61, v >> 7, v & 127) },
  { key: 'tempoIn', label: 'TEMPO IN', group: 'Sync', section: 'settings', offset: G.flags, shift: 0, bits: 4, options: list('INTERNAL', 'EXTERNAL'), help: 'EXTERNAL: follows MIDI clock' },
  flag('ctrlIn', 'CTRL IN', 4, [[0, 'ON'], [1, 'OFF']], 'Start, Stop and Continue from outside'), flag('tempoOut', 'TEMPO OUT', 5, ON, 'Sends MIDI clock'), flag('ctrlOut', 'CTRL OUT', 6, ON, 'Sends Start, Stop and Continue'),
  ...TRACKS.map((t, i) => ({ key: `out${i}`, label: t, group: 'Outputs', section: 'settings', offset: G.out + i, options: OUTPUTS, send: (v) => msg(0x5c, i, v) })),
  ...['A', 'B'].flatMap((x, n) => [['DEST', [...TRACK_LIST, [16, '---']], 'The track an audio trigger on the input plays'], ['GATE', null, 'How long a trigger is held off after one'], ['SENS', null, 'Sensitivity'], ['VMIN', null, 'Lowest velocity'], ['VMAX', null, 'Highest velocity']]
    .map(([label, options, help], i) => ({ key: `trig${x}${i}`, label, group: `Trig in ${x}`, section: 'settings', offset: G.trig + 2 * i + n, ...(options ? { options } : { min: 0, max: 127 }), help }))),
  { key: 'mapMode', label: 'TRIG', group: 'Key map', section: 'settings', offset: G.mapMode, options: list('GATE', 'STRT', 'QUE'), help: 'How a key that is mapped to a pattern plays it' },
  ...range(128).map((n) => ({
    key: `key${n}`, label: `Key ${n}`, group: 'Keys', section: 'map', offset: G.map + n, options: KEY_OPTIONS,
    // a track has one key: the last one set
    set: (d, v) => { if (v < 16) for (let k = 0; k < 128; k++) if (d[G.map + k] === v) d[G.map + k] = 0xff; d[G.map + n] = v; },
  })),
];
export const DEFAULT_MAP = range(128).map((n) => { const w = NOTES.indexOf(n); if (w >= 0) return w; let k = 0; for (let x = 64; x < n; x++) if (!KEYS[x % 12].includes('#')) k++; return n >= 64 && !KEYS[n % 12].includes('#') && k < 16 ? 0x10 + k : 0xff; });
export function newGlobal() {
  const d = new Uint8Array(G.size);
  d.fill(6, 0, 16);
  d.set(DEFAULT_MAP, G.map);
  d.set([0, 0, 3000 >> 7, 3000 & 127, 1, 0, 1, 16, 16, 1, 1, 0, 0, 0, 0, 127, 127, 0, 1], G.base);
  return d;
}
/** A global setting changed: the slot as it is now, then load it, so the unit uses it. */
export const sendGlobal = (d, ctx) => { const st = stateOf(ctx); return [Array.from(globalDump(st.global, d)), msg(0x56, st.global)]; };
/** What the editor needs of the global slot in use: the base channel, the tracks' keys, the mode. */
export function useGlobal(ctx, d) {
  const st = stateOf(ctx), b = d[G.base];
  st.base = b > 12 ? null : b;
  st.map = TRACKS.map((_, t) => { let n = null; for (let k = 0; k < 128; k++) if (d[G.map + k] === t) n = k; return n; });
  st.extended = d[G.extended] === 1;
  return st;
}
