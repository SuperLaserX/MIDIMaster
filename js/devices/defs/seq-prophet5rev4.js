// Sequential Prophet-5 Rev4 and Prophet-10 Rev4 (2020): five (ten) voice analog polys with two VCOs a voice, the Rev 1/2
// (SSI 2140) and Rev 3 (CEM 3320) filters, two envelopes, LFO, wheel-mod and poly mod, the Vintage knob, aftertouch,
// unison with chord memory; with OS 2.0 a ten-voice unit (a Prophet-10, or a Prophet-5 with the voice expansion)
// stacks or splits two programs (layer A points to the program it plays as layer B). 400 programs: groups 1-5 user,
// 1-5 factory, each 5 banks of 8; 20-character names (stored, never shown on the three-digit display); 63 alternative
// tunings. Everything here comes from its own Main OS 2.1.0 (an Analog Devices loader stream for an ADSP-SC57x; the
// ARM Cortex-A5 program is readable: re/sequential/prophet5rev4, tools/sequential/p5r4_ldr.py) through the generated
// seq-prophet5rev4-data.js (tools/sequential/p5r4_extract.mjs): each parameter's range, default, CC and every text its
// LED display shows; names from the User's Guide 1.3, the MIDI Implementation 1.4 and the OS 2.0 / 2.1.0 addenda.
// docs/devices/seq-prophet5rev4.md.
//
// SysEx (F0 01 32 ...; the Prophet-10 too): 05 group program request (group 0-9: 0-4 user, 5-9 factory; program 0-39 =
// bank * 8 + program), 06 edit buffer request, 0E globals request; 02 group program <152 packed> a program (written to
// its slot, user or factory, and then played), 03 <152> the edit buffer of the layer the panel edits, 4E group program
// writes that edit buffer into a slot, 0F the globals (sent only: 29 bytes, the low byte of each); 04 <prog> <48 nibbles>
// imports an original Prophet-5 program (not used here). A program is 99 bytes (128 in a dump, the rest zeros); the
// receiver reads 147 of the 152 packed bytes and waits for all 152 before it acts. Parameter changes: NRPN 0-98 layer
// A, 99-197 layer B (the value is taken at CC 38), CC (to the panel's layer); globals NRPN 4096-4111. Identity: F0 7E
// ch 06 02 01 32 (33 = Prophet-10) 01 00 00 <2> <1> <0> F7.
//
// What the OS does with a program it receives (run in unicorn: tools/sequential/p5r4_emu.py, check_p5r4.mjs): Mode
// (89) other than Stack / Split becomes Normal (0), and stays Normal on a five-voice unit; a program of an older format
// (92 below 3, or 60 / 255) takes the defaults of the stack / split bytes (88-91, 94-96), below 4 also of the velocity
// and aftertouch amounts (97, 98); 92 becomes 4; every value over its maximum becomes its default (0x2003D00C). The
// editor does the same when it reads a program, and always sends format 4.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { DSI, packMS, unpackMS, nrpn, isIdentityRequest } from './dsi-common.js';
import { programList } from '../generic/program-list.js';
import { LISTS, NOTES, PROGRAM, KEPT, NAME_DEFAULT_BYTES, GLOBALS as GLOBAL_ROWS } from './seq-prophet5rev4-data.js';
import { TUNING_SIZE, TUNING_SLOTS, TUNING_PARAMS, TUNING_LAYOUT, TUNING_PRESETS, tuningInit, isTuning, decodeTuning, tuningName, setTuningName,
  tuningMessages, tuningItem, tuningToCommon, tuningFromCommon } from './seq-prophet5rev4-tuning.js';
import { dsiCable, dsiParam, dsiControl } from './unit-setup-common.js';

// a tuning is sent twice: the OS reads its last byte from the copy before (seq-prophet5rev4-tuning.js)
const TWICE = { twice: true };

export const ID = 0x32;
export const ID_P10 = 0x33;
export const PROGRAM_SIZE = 99;
const DUMP_BYTES = 133; // 19 packed groups of 7: the 99 parameters, zeros to the dump's 128 and the last group's 5
export const FORMAT = 4;
export const NAME_AT = 65;
export const NAME_LENGTH = 20;
const MODE = 89, FORMAT_AT = 92;
export const LAYER_B = 99; // layer B's NRPNs: the parameter + 99
const GROUPS = Array.from({ length: 10 }, (_, b) => [b, b < 5 ? `User ${b + 1}` : `Factory ${b - 4}`]);
/** A program's number as the Prophet-5 shows it: group, bank, program (F for the factory set). */
export const progLabel = (b, i) => `${b < 5 ? '' : 'F'}${(b % 5) + 1}${(i >> 3) + 1}${(i & 7) + 1}`;
const ch = (ctx) => ctx?.channel ?? 0;
const RANGE = new Map([...PROGRAM.map(([p, , , , def, max]) => [p, { def, max }]), ...KEPT.map(([p, , max, def]) => [p, { def, max }])]);
for (let i = 0; i < NAME_LENGTH; i++) RANGE.set(NAME_AT + i, { def: NAME_DEFAULT_BYTES[i], max: 127 });
const def = (p) => RANGE.get(p).def;

// ------------------------------------------------------------------ what the OS does to a program it takes
/** A received program as the Prophet-5 keeps it (0x2003CEF4, 0x2003D00C); `voices`: 5 on a unit without the voice
 *  expansion (Mode then stays Normal). */
export function takeProgram(src, { voices = 10 } = {}) {
  const d = new Uint8Array(PROGRAM_SIZE);
  d.set(src.subarray ? src.subarray(0, PROGRAM_SIZE) : src.slice(0, PROGRAM_SIZE));
  if (!(voices === 10 && (d[MODE] === 2 || d[MODE] === 3))) d[MODE] = 0;
  const f = d[FORMAT_AT];
  if (f < 3 || f === 0xff || f === 0x3c) for (const p of [88, 96, 89, 90, 91, 94, 95]) d[p] = def(p);
  if (f < 4) { d[97] = def(97); d[98] = def(98); }
  d[FORMAT_AT] = FORMAT;
  for (let p = 0; p < PROGRAM_SIZE; p++) if (d[p] > RANGE.get(p).max) d[p] = def(p);
  return d;
}

// ------------------------------------------------------------------ parameters
const HELP = {
  'Oscillator A/Frequency': 'Shown as the note the Prophet-5 displays while the knob turns (b = flat, _ = natural).',
  'Oscillator B/Frequency': 'Shown as the note the Prophet-5 displays; it depends on Keyboard and Lo Freq.',
  'Oscillator B/Fine': 'Tunes Oscillator B up by nearly a semitone.',
  'Filter/Rev': 'The filter: Rev 1/2 (SSI 2140) or Rev 3 (CEM 3320); it also changes the filter envelope\'s shape.',
  'Filter/Q Compensation': 'Keeps the low end at high resonance. Used when the global Q Compensation is Per Program; the panel sets 0, 16 ... 112 with program buttons 1-8 while REV is held.',
  'Vintage/Vintage': 'Adds the pitch drift and voice-to-voice differences of the original Prophet-5s.',
  'Wheel-Mod/Source Mix': 'The mix of LFO (left) and noise (right) that wheel-mod applies.',
  'Aftertouch/Amount': 'How far aftertouch goes (OS 2.1.0): set with AFTERTOUCH held and the bank / group buttons.',
  'Velocity/Amount': 'How far velocity goes (OS 2.1.0): set with VELOCITY held and the bank / group buttons.',
  'Envelopes/Release': 'The RELEASE switch: Off makes both envelopes\' release short (a footswitch then gives the programmed release).',
  'Unison/Voices': 'Voices stacked in unison (up to 5 in a stack or split); Chord plays the chord in memory, Poly Unison two voices a note (ten voices).',
  'Unison/Detune': 'The program button that lights while UNISON is held: 1 = least, 8 = most.',
  'Keyboard/Key Priority': 'Set with the KEYBOARD button held and the bank / group buttons.',
  'Keyboard/Pitch Wheel Range': 'Semitones up and down.',
  'Stack / Split/Mode': 'Stack or Split plays a second program as layer B (ten voices: a Prophet-10, or a Prophet-5 with the voice expansion). A five-voice Prophet-5 keeps Normal.',
  'Stack / Split/Layer B Group': 'The group of the program layer B plays. Layer B is a pointer: edits to that program change the stack or split.',
  'Stack / Split/Layer B Program': 'The bank and program (bank 1-5, program 1-8) of the program layer B plays.',
  'Stack / Split/Split Point': 'Layer B plays from this key up. Set on the panel with a key held, PRESET held and the bank button.',
  'Stack / Split/Layer A Volume': 'With Layer B Volume, the balance set with PRESET held and the Master Volume knob.',
  'Stack / Split/Layer B Volume': 'With Layer A Volume, the balance set with PRESET held and the Master Volume knob.',
  'Program/Format Version': 'The program format: the Prophet-5 updates older ones (below 4) when it loads them; the editor does the same.',
};
const CHORD_HELP = 'The chord memorized with Unison (hold a chord, press UNISON): semitones above its lowest note, - = none. Voices must be Chord.';
const sectionOf = (group) => (/^(Oscillator|Mixer|Glide)/.test(group) ? 'osc' : /(Filter|Envelope)/.test(group) ? 'filter'
  : /^(LFO|Wheel-Mod|Poly Mod|Aftertouch|Velocity|Vintage)/.test(group) ? 'mod' : 'perf');
const noteText = (t, v) => `${t} (${v})`;
const chordNote = (v) => (v === 127 ? '-' : v === 0 ? '0' : `+${v}`);
const layerGroupText = (v) => (v < 5 ? `User ${v + 1}` : v < 10 ? `Factory ${v - 4}` : 'Factory 1 (10)');
const layerProgText = (v) => `${(v >> 3) + 1}${(v & 7) + 1}${v >= 40 ? ' (none)' : ''}`;
export const MAIN_PARAMS = PROGRAM.map(([byte, n, label, group, d0, max, kind, a]) => {
  const p = { key: `p${byte}`, label, group, offset: byte, size: 1, number: byte, nrpn: n, section: sectionOf(group) };
  const help = HELP[`${group}/${label}`] || (group === 'Chord Memory' ? CHORD_HELP : null);
  if (help) p.help = help;
  if (kind === 'L') {
    p.options = LISTS[a].map((t, v) => [v, t]);
    if (LISTS[a].length === 2 && LISTS[a][0] === 'Off') p.control = 'switch'; // the panel's lit buttons
  } else if (kind === 'a') Object.assign(p, { min: 0, max, control: 'knob', format: (v) => noteText(NOTES.a[v], v) });
  else if (kind === 'b') {
    Object.assign(p, { min: 0, max, control: 'knob', format: (v) => noteText(NOTES.b[v], v) });
    p.dynamic = (d) => {
      const list = d[12] ? (d[11] ? NOTES.bLo : NOTES.b) : (d[11] ? NOTES.bFreeLo : NOTES.bFree);
      return { format: (v) => noteText(list[v], v) };
    };
  } else if (kind === 'q') Object.assign(p, { min: 0, max, control: 'knob', format: (v) => `${v} (button ${(v >> 4) + 1})` });
  else if (kind === 'c') Object.assign(p, { min: 0, max, control: 'knob', format: chordNote });
  else if (kind === 'v') p.options = Array.from({ length: max + 1 }, (_, v) => [v, layerGroupText(v)]);
  // layer B's program: the numbers with the names read for that group's slots
  else if (kind === 'w') Object.assign(p, programList({ object: 'program', count: max + 1, label: layerProgText, bankOf: (d) => (d[90] >= 10 ? 5 : d[90]) }));
  else Object.assign(p, { min: 0, max, control: 'knob' });
  if (byte === FORMAT_AT) p.readOnly = true;
  return { ...p, get: (d) => d[byte], set: (d, v) => { d[byte] = v; } };
});
// stored and passed to the voice processor, never shown or read by the Main OS: typed values
export const KEPT_PARAMS = KEPT.map(([byte, n, max, d0, label, what]) => ({
  key: `p${byte}`, label, group: 'Program', offset: byte, size: 1, number: byte, nrpn: n, section: 'perf', min: 0, max, input: 'number', help: what,
  get: (d) => d[byte], set: (d, v) => { d[byte] = v; },
}));
export const PARAMS = [...MAIN_PARAMS, ...KEPT_PARAMS];
const SECTIONS = [{ key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Filter & Envelopes' }, { key: 'mod', label: 'Modulation' },
  { key: 'perf', label: 'Unison, Keyboard & Layers' }];
const LAYOUT = ['Oscillator A', 'Oscillator B', 'Mixer', 'Glide', 'Filter', 'Filter Envelope', 'Amplifier Envelope', 'Envelopes', 'LFO', 'Wheel-Mod',
  'Poly Mod', 'Aftertouch', 'Velocity', 'Vintage', 'Unison', 'Chord Memory', 'Keyboard', 'Stack / Split', 'Program'].map((group) => ({ group }));
const KEY = (group, label) => MAIN_PARAMS.find((p) => p.group === group && p.label === label)?.key;
const envelope = (group) => ({ envelope: { keys: { attack: KEY(group, 'Attack'), decay: KEY(group, 'Decay'), sustain: KEY(group, 'Sustain'), release: KEY(group, 'Release') } } });
// the Generator page (generic/generator.js): parts as the Program page's cards (the release switch with the amp
// envelope); the chord memory's intervals are generated as a list (a value between two intervals means nothing)
export const GENERATOR = {
  parts: [
    ['osc', 'Oscillators', ['Oscillator A', 'Oscillator B']], ['mixer', 'Mixer', ['Mixer']], ['glide', 'Glide', ['Glide']], ['filter', 'Filter', ['Filter']],
    ['filterEnv', 'Filter Envelope', ['Filter Envelope']], ['ampEnv', 'Amp Envelope & Release', ['Amplifier Envelope', 'Envelopes']],
    ['lfo', 'LFO & Wheel-Mod', ['LFO', 'Wheel-Mod']], ['polyMod', 'Poly Mod', ['Poly Mod']], ['touch', 'Aftertouch & Velocity', ['Aftertouch', 'Velocity']],
    ['unison', 'Unison & Chord', ['Unison', 'Chord Memory']], ['keys', 'Keyboard & Vintage', ['Keyboard', 'Vintage']], ['layers', 'Stack / Split', ['Stack / Split']],
  ].map(([key, label, groups]) => ({ key, label, groups })),
  discrete: ['Chord Memory'],
  shorter: true,
};
const GROUP_INFO = {
  'Filter Envelope': envelope('Filter Envelope'), 'Amplifier Envelope': envelope('Amplifier Envelope'),
  'Chord Memory': { note: 'The chord Unison plays when Voices is Chord.' },
  'Stack / Split': { note: 'Ten voices only (a Prophet-10, or a Prophet-5 with the voice expansion).' },
};

// ------------------------------------------------------------------ globals: the reply's 29
const LOW_BYTE = 'A calibration value the Prophet-5 measures itself. Its globals dump carries only the low byte, and it has no NRPN.';
export const GLOBALS = GLOBAL_ROWS.map(([i, n, label, group, , max, texts, where]) => {
  const p = { key: `g${i}`, label, group, offset: i, size: 1, number: i, nrpn: n };
  if (texts) p.options = texts.map((t, v) => [v, t]);
  else Object.assign(p, { min: 0, max: 255, input: 'number', format: (v) => `${v} (low byte)` });
  if (i === 11) Object.assign(p, { control: 'list', help: 'The alternative tuning played (its slot: see the Alt Tunings page); Normal = equal temperament.' });
  if (n == null) {
    p.readOnly = true;
    p.help = group === 'Calibration' ? (texts ? 'Set in CV calibration (GLOBALS held, program button 5). No NRPN.' : LOW_BYTE)
      : `Set on the panel (Globals row ${where}): it has no NRPN.`;
  }
  return { ...p, get: (d) => d[i], set: (d, v) => { d[i] = v; } };
});
export const GLOBAL_COUNT = GLOBAL_ROWS.length;
const initGlobals = () => Uint8Array.from(GLOBAL_ROWS.map((r) => r[4] & 0xff));

// ------------------------------------------------------------------ messages
const dumpBytes = (d) => { const x = new Uint8Array(DUMP_BYTES); x.set(d.subarray ? d.subarray(0, PROGRAM_SIZE) : d.slice(0, PROGRAM_SIZE)); x[FORMAT_AT] = FORMAT; return x; };
export const requestProgram = (group, prog) => [0xf0, DSI, ID, 0x05, group & 15, prog & 0x7f, 0xf7];
export const requestEdit = () => [0xf0, DSI, ID, 0x06, 0xf7];
export const requestGlobals = () => [0xf0, DSI, ID, 0x0e, 0xf7];
export const programFrame = (d, group, prog) => [0xf0, DSI, ID, 0x02, group & 15, prog & 0x7f, ...packMS(dumpBytes(d)), 0xf7];
export const editFrame = (d) => [0xf0, DSI, ID, 0x03, ...packMS(dumpBytes(d)), 0xf7];
/** Writes the edit buffer of the panel's layer into a slot (and plays it). */
export const writeEdit = (group, prog) => [0xf0, DSI, ID, 0x4e, group & 15, prog & 0x7f, 0xf7];
/** Selects the layer the panel edits (CC 80, in a stack or split program only): Get / Send then use that layer. */
export const selectLayer = (c, layer) => [0xb0 | (c & 15), 80, layer ? 127 : 0];
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID && raw[raw.length - 1] === 0xf7;
export const isProgram = (raw) => ours(raw) && raw[3] === 0x02 && raw.length === 6 + 152 + 1;
export const isEdit = (raw) => ours(raw) && raw[3] === 0x03 && raw.length === 4 + 152 + 1;
export const isGlobals = (raw) => ours(raw) && raw[3] === 0x0f && raw.length === 4 + 40 + 1;
/** A program or edit buffer message as the Prophet-5 takes it. */
export function decodeProgram(raw, opts) {
  if (isProgram(raw)) return { group: raw[4], prog: raw[5], data: takeProgram(unpackMS(raw.slice(6, -1), PROGRAM_SIZE), opts) };
  if (isEdit(raw)) return { data: takeProgram(unpackMS(raw.slice(4, -1), PROGRAM_SIZE), opts) };
  throw new Error('Not a Prophet-5 program message.');
}
/** The globals reply: one byte each (the low byte), packed (0x20034594). */
export const decodeGlobals = (raw) => unpackMS(raw.slice(4, -1), GLOBAL_COUNT);
export const nameOf = (d) => String.fromCharCode(...Array.from(d.subarray(NAME_AT, NAME_AT + NAME_LENGTH), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
export function setName(d, text) {
  const t = String(text).padEnd(NAME_LENGTH).slice(0, NAME_LENGTH);
  for (let i = 0; i < NAME_LENGTH; i++) { const c = t.charCodeAt(i); d[NAME_AT + i] = c >= 32 && c < 127 ? c : 32; }
  return d;
}
/** The OS's Basic Program: every parameter's default from its range table ("Basic Program", then zeros). */
export function initProgram() {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (const [p, r] of RANGE) d[p] = r.def;
  return d;
}

// ------------------------------------------------------------------ identity (0x20034C1C, state "[")
const isIdentity = (raw) => raw?.[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === DSI && (raw[6] === ID || raw[6] === ID_P10);
const identityReply = (c, p10 = false) => [0xf0, 0x7e, c & 0x7f, 0x06, 0x02, DSI, p10 ? ID_P10 : ID, 0x01, 0x00, 0x00, 2, 1, 0, 0xf7];

// ------------------------------------------------------------------ translator (family "seq-prophet5rev4")
const FAMILY = 'seq-prophet5rev4';
const u = (n, max) => Math.round((n / max) * 1000) / 1000;
const semi = (v) => (Math.min(v, 96) >> 1) - 24; // the frequency knob in semitones (0x2002F18C), 0 = C_2 (value 48)
function toCommon(d) {
  const env = (a, dc, s, r) => ({ attack: u(d[a], 127), decay: u(d[dc], 127), sustain: u(d[s], 127), release: u(d[r], 127) });
  const osc = [];
  if (d[14]) osc.push({ wave: d[3] ? 'saw' : d[4] ? 'pulse' : 'saw', level: u(d[14], 127), semitone: semi(d[0]), cents: 0 });
  if (d[15]) osc.push({ wave: d[5] ? 'saw' : d[6] ? 'triangle' : d[7] ? 'pulse' : 'saw', level: u(d[15], 127), semitone: semi(d[1]), cents: Math.round((d[2] / 127) * 90) });
  if (d[16]) osc.push({ wave: 'noise', level: u(d[16], 127) });
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d),
    voice: { mode: d[52] ? 'mono' : 'poly', glide: u(d[13], 127) },
    osc,
    filter: { type: 'lpf', cutoff: u(d[17], 127), resonance: u(d[18], 127), envDepth: u(d[40], 127), env: env(43, 45, 47, 49) },
    amp: { level: 1, env: env(44, 46, 48, 50) },
    lfo: [{ rate: u(d[21], 127), depth: u(d[22], 127), wave: d[24] ? 'triangle' : d[23] ? 'saw' : d[25] ? 'square' : 'triangle' }],
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d.subarray(0, PROGRAM_SIZE)), match: hashBytes(d.subarray(0, PROGRAM_SIZE)) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  const set = (p, x, what) => { if (!Number.isFinite(x)) return; d[p] = Math.max(0, Math.min(RANGE.get(p).max, Math.round(x))); if (what) r.mapped.push(what); };
  if (c.name) setName(d, c.name);
  const oscs = (c.osc || []).filter((o) => o && o.on !== false && o.wave !== 'noise').slice(0, 2);
  // [frequency, level, waves: saw, triangle (B only), square]
  [[0, 14, 3, null, 4], [1, 15, 5, 6, 7]].forEach(([f, lv, saw, tri, sq], i) => {
    const o = oscs[i];
    for (const p of [saw, tri, sq]) if (p != null) set(p, 0);
    if (!o) { set(lv, 0); return; }
    const w = o.wave;
    if (w === 'triangle' || w === 'sine') { if (tri != null) set(tri, 1); else set(saw, 1); if (w === 'sine' || tri == null) r.approximated.push(`oscillator ${i + 1}: ${w} -> ${tri != null ? 'triangle' : 'sawtooth'}`); }
    else if (w === 'pulse' || w === 'square') set(sq, 1);
    else set(saw, 1);
    r.mapped.push(`oscillator ${i + 1}`);
    set(lv, (o.level ?? 1) * 127);
    if (o.semitone != null) set(f, Math.max(0, Math.min(48, 24 + o.semitone)) * 2);
    if (i && o.cents != null && o.cents > 0) set(2, (o.cents / 90) * 127);
  });
  const noise = (c.osc || []).find((o) => o?.wave === 'noise');
  set(16, noise ? (noise.level ?? 1) * 127 : 0, noise ? 'noise' : null);
  const f = c.filter || {};
  set(17, (f.cutoff ?? 1) * 127, 'cutoff'); set(18, (f.resonance ?? 0) * 127, 'resonance');
  if (f.envDepth != null) set(40, Math.max(0, f.envDepth) * 127, 'filter envelope amount');
  if (f.envDepth < 0) r.approximated.push('a negative filter envelope amount -> none');
  for (const [keys, e, w] of [[[43, 45, 47, 49], f.env, 'filter'], [[44, 46, 48, 50], c.amp?.env, 'amp']]) {
    if (e) ['attack', 'decay', 'sustain', 'release'].forEach((s, i) => { if (e[s] != null) set(keys[i], e[s] * 127, `${w} ${s}`); });
  }
  if (c.voice?.mode === 'mono') set(52, 1, 'mono (unison)');
  if (c.voice?.glide != null) set(13, c.voice.glide * 127, 'glide');
  const lfo = Array.isArray(c.lfo) ? c.lfo[0] : c.lfo;
  if (lfo) {
    if (lfo.rate != null) set(21, lfo.rate * 127, 'LFO rate');
    if (lfo.depth != null) set(22, lfo.depth * 127, 'LFO depth');
    const w = lfo.wave;
    if (w) { set(23, w === 'saw' || w === 'saw-down' ? 1 : 0); set(24, w === 'triangle' || w === 'sine' ? 1 : 0); set(25, w === 'square' ? 1 : 0); r.mapped.push('LFO wave'); }
  }
  d[FORMAT_AT] = FORMAT;
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the edit buffer's layer (live changes and Get / Send)
const unit = { layer: 0 };
const nrpnOf = (p) => (p.nrpn == null ? null : p.nrpn + (unit.layer ? LAYER_B : 0));
const wait = (ms) => new Promise((res) => setTimeout(res, ms));

// ------------------------------------------------------------------ demo mode
function simulate() {
  const st = { edit: [initProgram(), initProgram()], layer: 0, slots: new Map(), globals: initGlobals(), tunings: new Map() };
  const slot = (b, p) => st.slots.get(`${b}:${p}`) || (() => { const d = initProgram(); setName(d, `Program ${progLabel(b, p)}`); return d; })();
  return {
    state: st,
    handle(b) {
      if (isIdentityRequest(b)) return [identityReply(0x7f)];
      if (b?.[0] >> 4 === 0xb && b[1] === 80) { if (st.edit[0][MODE] >= 2) st.layer = b[2] ? 1 : 0; return null; }
      if (isTuning(b)) { const { slot: t, data } = decodeTuning(b); if (t >= 1) { st.tunings.set(t, data); st.globals[11] = t <= TUNING_SLOTS ? t : 0; } return null; }
      if (!ours(b)) return null;
      if (b[3] === 0x05) return [programFrame(slot(b[4], b[5]), b[4], b[5])];
      if (b[3] === 0x06) return [editFrame(st.edit[st.layer])];
      if (b[3] === 0x0e) return [[0xf0, DSI, ID, 0x0f, ...packMS([...st.globals, 0, 0, 0, 0, 0, 0]), 0xf7]];
      if (b[3] === 0x4e) st.slots.set(`${b[4]}:${b[5]}`, Uint8Array.from(st.edit[st.layer]));
      if (isProgram(b)) { const { group, prog, data } = decodeProgram(b); st.slots.set(`${group}:${prog}`, data); st.edit[0] = Uint8Array.from(data); st.layer = 0; }
      if (isEdit(b)) st.edit[st.layer] = decodeProgram(b).data;
      return null;
    },
  };
}

const describe = (raw) => {
  if (isTuning(raw)) { const { slot, data } = decodeTuning(raw); return `Prophet-5 alternative tuning ${slot} ${tuningName(data)}`; }
  if (!ours(raw)) return null;
  if (isProgram(raw)) return `Prophet-5 program ${progLabel(raw[4], raw[5])} ${nameOf(decodeProgram(raw).data)}`;
  if (isEdit(raw)) return `Prophet-5 edit buffer ${nameOf(decodeProgram(raw).data)}`;
  return { 0x05: 'Prophet-5 program request', 0x06: 'Prophet-5 edit buffer request', 0x0e: 'Prophet-5 globals request', 0x0f: 'Prophet-5 globals',
    0x4e: 'Prophet-5 write edit buffer', 0x04: 'Prophet-5 original program import' }[raw[3]] ?? null;
};

export default {
  simulate,
  unitSetup: [dsiCable('MIDI SysEx', 'MIDI (Mdi) or USB, the port in use', 'GLOBALS, item 6'),
    { ...dsiControl('MIDI Control', 'GLOBALS, item 5', 'everything: with it off the unit takes no MIDI from here.'), required: true },
    dsiParam('Param Rcv', 'NRPN (nrn)', 'GLOBALS, item 4')],
  coverage: 'Edits the Prophet-5 and Prophet-10 Rev4 programs: all 77 parameters with the ranges, defaults and LED texts of its own OS 2.1.0 (both oscillators with the notes the display shows, mixer, glide, the Rev 1/2 and Rev 3 filters with Q compensation, both envelopes and the release switch, LFO, wheel-mod, poly mod, vintage, aftertouch and velocity with their amounts, unison with its voices, detune and chord memory, key priority, pitch wheel range, stack / split with layer B, split point and layer volumes) and the 20-character name, live by NRPN to layer A or B; reads the 400 programs (user and factory groups) and stores the 200 user ones, taking older program formats as the OS updates them; layer B of stack and split programs; the 29 globals; writes the 63 alternative tunings (MIDI Tuning Standard); keeps them in the Branch Library; the Generator page (genetics: mix, morph, mutate, random; the morpher with a pad; the patch maker).',
  sysex: { manufacturer: [DSI], deviceIdDefault: 0 },
  identity: isIdentity,
  describeIdentity: (raw) => (isIdentity(raw) ? `${raw[6] === ID_P10 ? 'Prophet-10' : 'Prophet-5'} Rev4 (main OS ${raw[10]}.${raw[11]}.${raw[12]})` : null),
  minGap: 15,
  sendItems: true, // the Branch Library sends each tuning item twice even when a whole entry is selected (librarian.js)
  recognise: (raw) => isProgram(raw) || isEdit(raw) || isTuning(raw),
  isOwn: (raw) => (raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID) || isTuning(raw),
  isRequest: (raw) => ours(raw) && [0x05, 0x06, 0x0e].includes(raw[3]),
  describe,
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isProgram(m) || isEdit(m)) { const r = decodeProgram(m); return [{ key: String(i), label: r.group != null ? `Program ${progLabel(r.group, r.prog)}` : 'Edit buffer', name: nameOf(r.data), object: 'program', data: r.data, msgs: [m] }]; }
    // a tuning goes twice to be taken whole (the editor's .syx holds it twice: one item)
    if (isTuning(m)) { const it = tuningItem(msgs, i, TWICE); return it ? [it] : []; }
    return [];
  }),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, layout: LAYOUT, sections: SECTIONS, groupInfo: GROUP_INFO,
      name: nameOf, namesFrom: ['program'],
      nameField: { length: NAME_LENGTH, help: '20 characters, ASCII 32-126 (stored with the program; the Prophet-5 shows only its number)', get: nameOf, set: (d, t) => setName(Uint8Array.from(d), t),
        send: (d, ctx) => Array.from({ length: NAME_LENGTH }, (_, i) => nrpn(ch(ctx), NAME_AT + i + (unit.layer ? LAYER_B : 0), d[NAME_AT + i])).flat() },
      target: {
        label: 'Layer', title: 'The layer the editor edits: B exists in stack and split programs (ten voices). Get, Send and live changes go to it; the panel is switched to it (CC 80).',
        options: () => [[0, 'Layer A'], [1, 'Layer B']], value: () => unit.layer, set: (v) => { unit.layer = Number(v) ? 1 : 0; },
      },
      warning: () => (unit.layer ? 'Layer B: only in a stack or split program on a ten-voice unit. The Prophet-5 is switched to layer B (CC 80) before Get and Send.' : null),
      fetch: async (api) => {
        api.send(selectLayer(ch(api.ctx), unit.layer));
        await wait(30);
        return api.request(requestEdit(), isEdit, (raw) => decodeProgram(raw).data);
      },
      match: isEdit, decode: (raw) => decodeProgram(raw).data,
      sendParam: (p, v, data, ctx) => { const n = nrpnOf(p); return n == null || p.readOnly ? null : nrpn(ch(ctx), n, data[p.offset]); },
      sendAll: { label: 'Send to the edit buffer', build: (data, ctx) => [selectLayer(ch(ctx), unit.layer), editFrame(data)] },
      toSyx: (data) => editFrame(data),
      fromSyx: (msgs) => { for (const m of msgs) if (isProgram(m) || isEdit(m)) return decodeProgram(m).data; return null; },
      slots: {
        label: 'Programs', banks: GROUPS, count: 40, slotLabel: progLabel, needs: 'reply',
        fetch: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => decodeProgram(raw).data),
        fetchName: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => nameOf(decodeProgram(raw).data)),
        store: (b, i, ctx, data) => programFrame(data, b, i),
        recall: (b, i, ctx) => [[0xb0 | (ch(ctx) & 15), 0x00, 0], [0xb0 | (ch(ctx) & 15), 0x20, b], [0xc0 | (ch(ctx) & 15), i]],
        writable: (b) => b < 5,
        note: () => 'Edit reads a program; Store writes the editor\'s program into a user group (1-5) and the Prophet-5 then plays it; Play selects it (bank select CC 32 = group, then the program change). The factory groups are read only here.',
      },
      toCommon, fromCommon,
      generator: GENERATOR,
    },
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_COUNT, init: initGlobals, params: GLOBALS, cols: 2,
      layout: ['Tuning', 'MIDI', 'Keyboard', 'Pedals', 'Voices', 'Calibration'].map((group) => ({ group })),
      name: () => '',
      request: () => requestGlobals(), match: isGlobals, decode: decodeGlobals,
      sendParam: (p, v, data, ctx) => (p.nrpn != null && !p.readOnly ? nrpn(ch(ctx), p.nrpn, v) : null),
      warning: () => 'The Prophet-5 sends its globals on request and takes them as NRPN changes: each change here is sent as one. Voice Limit, Voice Allocation and the calibration values are set on the unit only.',
    },
    {
      key: 'tuning', page: 'Alt Tunings', icon: '♯', label: 'Alternative tuning', size: TUNING_SIZE, init: tuningInit, params: TUNING_PARAMS, cols: 4, layout: TUNING_LAYOUT,
      name: tuningName, notLive: true,
      nameField: { length: 16, help: '16 characters, ASCII 32-126 (the Prophet-5 shows only the tuning\'s number)', get: tuningName, set: (d, t) => setTuningName(Uint8Array.from(d), t) },
      warning: () => 'The Prophet-5 cannot send its alternative tunings back. Send writes this tuning into the chosen slot (1-63) and selects it as Alt Tuning; set Alt Tuning to Normal on the Global page to play in equal temperament again.',
      groupInfo: {
        Slot: { note: 'Sent twice: the Prophet-5 reads the end of a tuning from the first copy.' },
        'Alt Tuning': { note: 'Each key\'s pitch as a note and cents above it (MIDI Tuning Standard: 1/16384 of a semitone). Middle C is note 60.' },
      },
      sendAll: { label: 'Send to the slot', title: 'Writes this tuning into its slot (1-63) on the Prophet-5 and selects it. The tuning goes out twice: from the first copy the Prophet-5 keeps all but the very end (a tiny part of the top key\'s pitch), and the second copy completes it.',
        build: (data) => tuningMessages(data, TWICE) },
      actions: TUNING_PRESETS.map(([label, title, make]) => ({ label, title: `${title} (not sent until you press Send to the slot)`, run: (api) => api.setData(make(api.data)) })),
      toSyx: (data) => tuningMessages(data, TWICE).flat(),
      fromSyx: (msgs) => { for (const m of msgs) if (isTuning(m)) return decodeTuning(m).data; return null; },
      patchKinds: ['tuning', 'microtuning', 'microtune-oct', 'microtune-full', 'temperament'],
      toCommon: tuningToCommon, fromCommon: tuningFromCommon,
    },
  ],
  requests: [
    { label: 'Edit buffer', bytes: () => requestEdit(), needs: 'reply' },
    { label: 'Globals', bytes: () => requestGlobals(), needs: 'reply' },
  ],
  fullDump: [
    ...GROUPS.flatMap(([b, label]) => Array.from({ length: 40 }, (_, i) => ({ label: `Program ${progLabel(b, i)}`, bytes: () => requestProgram(b, i), expect: 1, timeout: 3000, seconds: 0.2,
      accept: (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, entry: label }))),
    { label: 'Globals', bytes: () => requestGlobals(), expect: 1, timeout: 3000, seconds: 0.1, accept: isGlobals },
  ],
};

export const _test = { RANGE, simulate, toCommon, fromCommon, identityReply, unit, describe };
