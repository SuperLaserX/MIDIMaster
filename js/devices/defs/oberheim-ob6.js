// Oberheim OB-6 (2016, built by Sequential on the Prophet-6 platform): a six-voice analog poly (two VCOs and a sub per
// voice, noise, the SEM-style 2-pole state-variable filter with its mode knob and band-pass switch, filter and
// loudness envelopes, an LFO, X-Mod, aftertouch, two digital effects (A: 10 types, B: 14 with the reverbs), analog
// distortion, unison with chord memory, an arpeggiator and a 64-step sequencer of up to six notes a step); 1000
// programs (banks 0-4 user, 5-9 factory), 16 alternative tunings. Everything here comes from its own Main OS 1.8.0 (a
// readable PIC32MZ image: re/sequential/ob6; the Prophet-6's OS at other addresses) through the generated
// oberheim-ob6-data.js (tools/sequential/ob6_extract.mjs): each parameter's NRPN, range, default and the LED texts the
// OB-6 shows; names from the Operation Manual 1.2 and the OS 1.6.6 addendum. docs/devices/oberheim-ob6.md.
//
// SysEx (F0 01 2E ...): 05 bank program request, 06 edit buffer request, 0E globals request; 02 bank program <1171
// packed> a program, 03 <1171> the edit buffer, 0F the globals (25 bytes, sent only); F0 7E <id> 08 01 a MIDI Tuning
// Standard bulk dump into one of the 16 alternative tunings (taken, never sent). Parameter changes: NRPN, program
// 0-1023, globals 1024-1050.
//
// What the OS does with a program it receives (run in unicorn: tools/sequential/ob6_emu.py, check_ob6.mjs): every value
// over its maximum becomes its default and a BPM under 30 becomes 120 (0x9D0B0274); a program dump (02) is then written
// to its slot in the flash and loaded from there, which turns Hold off and sets 105 to 0 (0x9D0A9EA8; the OB-6 has no
// format upgrades); an edit buffer dump (03) is only clamped. The editor does the same with what it reads.
//
// The sequence is the Prophet-6's: the OB-6 OS runs the same sequencer code (0x9D0B7E74 start, 0x9D0B7EC0 length,
// 0x9D0B8248 step, 0x9D0B84CC clock and gate, 0x9D0B8068 next step), so its model is imported from dsi-prophet6.js and
// held to the OB-6's own sequencer in unicorn (check_ob6.mjs): a note byte's bit 7 is lane 1's tie, a velocity byte's
// bit 7 marks lane 1's steps in use.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { DSI, packMS, unpackMS, nrpn, isIdentityRequest } from './dsi-common.js';
import { noteAt, velocityAt, sequenceLength, sequenceCycle, setSequenceLength, readSequence, playback, STEP_PARAMS as P6_STEPS } from './dsi-prophet6.js';
import { LISTS, PROGRAM, KEPT, NAME_DEFAULT, LFO_SYNC, SEQ_DEFAULTS, GLOBALS as GLOBAL_ROWS } from './oberheim-ob6-data.js';
import { TUNING_SIZE, TUNING_PARAMS, TUNING_LAYOUT, TUNING_PRESETS, tuningInit, tuningFrame, isTuning, decodeTuning, tuningName, setTuningName, tuningToCommon, tuningFromCommon } from './oberheim-ob6-tuning.js';
import { DSI_SIX_SETUP } from './unit-setup-common.js';

export { noteAt, velocityAt, sequenceLength, sequenceCycle, setSequenceLength, readSequence, playback };
export const ID = 0x2e;
export const PROGRAM_SIZE = 1024;
export const PARAM_COUNT = 896;
const NAME_AT = 107;
const NAME_LENGTH = 20;
const SEQ_AT = 128;
const STEPS = 64;
const HOLD = 94;
const FORMAT = 105;
const BANKS = Array.from({ length: 10 }, (_, b) => [b, b < 5 ? `User ${b}` : `Factory ${b - 5}`]);
const progLabel = (b, i) => `${b}${String(i).padStart(2, '0')}`;
const ch = (ctx) => ctx?.channel ?? 0;
const RANGE = new Map([...PROGRAM.map(([p, , , , def, max]) => [p, { def, max }]), ...KEPT.map(([p, , max, def]) => [p, { def, max }])]);
for (let i = 0; i < NAME_LENGTH; i++) RANGE.set(NAME_AT + i, { def: NAME_DEFAULT.padEnd(NAME_LENGTH).charCodeAt(i), max: 127 });
SEQ_DEFAULTS.forEach((def, i) => RANGE.set(SEQ_AT + i, { def, max: 255 }));

// ------------------------------------------------------------------ what the OS does to a program it takes
/** A received program's values: over the maximum -> the default, BPM under 30 -> 120 (0x9D0B0274). Bytes 896-1023 are
 *  not parameters: kept as they come. */
export function clampProgram(d) {
  for (let p = 0; p < PARAM_COUNT; p++) { const r = RANGE.get(p); if (r && d[p] > r.max) d[p] = r.def; }
  if (d[87] < 30) d[87] = 120;
  return d;
}
/** What the program load (0x9D0A9EA8) does after reading a program from the flash: Hold off, 105 = 0. */
export function loadProgram(d) {
  d[HOLD] = 0;
  d[FORMAT] = 0;
  return d;
}

// ------------------------------------------------------------------ parameters
const HELP = {
  'VCO 2/Detune': 'Fine tuning of VCO 2, a quarter tone up or down: 127 = in tune.',
  'VCO 1/Shape': 'Sawtooth to pulse.', 'VCO 2/Shape': 'Triangle to sawtooth to pulse.',
  'Filter/Mode': 'The mode knob: low-pass (0) through notch (middle) to high-pass (255). BP switches to band-pass.',
  'Filter Envelope/Amount': '127 = none; above opens the filter, below closes it.',
  'Aftertouch/Amount': '127 = none; above or below moves the destinations up or down.',
  'X-Mod/Filter Env': '127 = none; how much the filter envelope modulates the X-Mod destinations.',
  'X-Mod/VCO 2': '127 = none; how much VCO 2 modulates the X-Mod destinations.',
  'LFO/Frequency': 'With LFO Sync on, the rate follows the clock: the OB-6 shows the note value (frequency / 14).',
  'Effect A/Sync Time': 'The delay time when Clk Sync is on and the type is a delay (BBD, DDL).', 'Effect B/Sync Time': 'The delay time when Clk Sync is on and the type is a delay (BBD, DDL).',
  'Effects/Distortion': 'The analog distortion (hold EFFECT and turn MIX on the OB-6).',
  'Unison/Voices': 'Voices stacked in unison; CHD plays the chord in memory.',
  'Unison/Detune': 'The detune knob next to UNISON: random drift of every voice, or the spread of the unison voices.',
  'Chord Memory/Note 1': 'The chord memorized with Unison (hold a chord, press UNISON): semitones above its lowest note, - = none. Set by playing it; it has no NRPN, so a change here goes with the whole program (Send to the edit buffer).',
  'Arpeggiator/Hold': 'The HOLD button: the OB-6 turns it off when it loads a program.',
  'Sequencer/Record': 'The RECORD button: On starts step recording on the OB-6, Off stops it. Not a sound setting.',
  'Sequencer/Seq On/Off': 'Stored, but the OB-6 does not act on it: the sequence starts with PLAY (Play sequence above).',
  'Program/Format Version': 'Always 0 on the OB-6.',
  'Output/Prgm Vol': 'The prgm vol knob.', 'Wheels/Whl Range': 'The pitch wheel\'s range in semitones (hold WHL RANGE).',
};
const FX_PARAMS = [null, ['Delay Time', 'Feedback'], ['Delay Time', 'Feedback'], ['Rate', 'Depth'], ['Rate', 'Depth'], ['Rate', 'Depth'], ['Rate', 'Depth'],
  ['Frequency', 'Pitch Tracking'], ['Rate', 'Depth'], ['Rate', 'Depth'], ['Time', 'Early Reflections'], ['Time', 'Early Reflections'], ['Time', 'Early Reflections'], ['Decay', 'Tone']];
const RING_MOD = 7;
// stored with an NRPN, but nothing in OS 1.8.0 reads it (no display, no action in 0x9D0B04C8, no reader): shown, not edited
const NOT_ACTED_ON = new Set([93]);
const chordNote = (v) => (v === 127 ? '-' : v === 0 ? '0' : `+${v}`);
const sectionOf = (group) => (/^(VCO|Mixer|Portamento)/.test(group) ? 'osc' : /(Filter|Envelope)/.test(group) ? 'filter'
  : /^(LFO|X-Mod|Aftertouch)/.test(group) ? 'mod' : /^(Effect|Output)/.test(group) ? 'fx' : 'perf');
function dynamicOf(group, label) {
  if (group === 'LFO' && label === 'Frequency') return (d) => (d[61] ? { format: (v) => `${LFO_SYNC[Math.min(17, Math.floor(v / 14))].trim()} (${v})` } : {});
  const fx = { 'Effect A': 44, 'Effect B': 45 }[group];
  if (fx != null && /^Parameter [12]$/.test(label)) {
    const k = label.endsWith('1') ? 0 : 1;
    return (d) => {
      const names = FX_PARAMS[d[fx]];
      return { label: names ? `${label} (${names[k]})` : label, ...(k === 1 && d[fx] === RING_MOD ? { format: (v) => (v ? 'On' : 'Off') } : {}) };
    };
  }
  return null;
}
export const MAIN_PARAMS = PROGRAM.map(([byte, n, label, group, def, max, kind, a]) => {
  const p = { key: `p${byte}`, label, group, offset: byte, size: 1, number: byte, nrpn: n, section: sectionOf(group) };
  const help = HELP[`${group}/${label}`] || (group === 'Chord Memory' ? HELP['Chord Memory/Note 1'] : null);
  if (help) p.help = help;
  if (kind === 'L') {
    p.options = LISTS[a].map((t, v) => [v, t]);
    if (LISTS[a].length === 2 && LISTS[a][0] === 'Off') p.control = 'switch'; // the panel's lit buttons
  } else Object.assign(p, { min: byte === 87 ? 30 : 0, max, control: 'knob', ...(kind === 'c' ? { format: chordNote } : {}) });
  if (byte === FORMAT || NOT_ACTED_ON.has(byte)) p.readOnly = true;
  const dyn = dynamicOf(group, label);
  if (dyn) p.dynamic = dyn;
  return { ...p, get: (d) => d[byte], set: (d, v) => { d[byte] = v; } };
});

// ------------------------------------------------------------------ the sequence: 64 steps of up to 6 notes (the Prophet-6's)
export const STEP_PARAMS = P6_STEPS.map((p) => ({ ...p }));
const LENGTH = velocityAt(0, 0);
export const LENGTH_PARAM = {
  key: 'seqLength', label: 'Length', group: 'Sequencer', offset: LENGTH, size: 1, number: LENGTH, section: 'perf', min: 0, max: STEPS, control: 'knob', relayout: true,
  help: 'Steps in use. A length of 63 also steps through a silent 64th step (the OB-6 counts 63 like 64).',
  get: sequenceLength, set: (d, v) => { setSequenceLength(d, v); },
  // lane 1's 64 velocity bytes, each by its NRPN
  send: (v, ctx, d) => Array.from({ length: STEPS }, (_, s) => nrpn(ch(ctx), velocityAt(0, s) + 128, d[velocityAt(0, s)])).flat(),
};
// the Sequencer card: the length and the record switch first, then the byte the OS stores without acting on it
const SEQ_CARD = [95, 93].map((b) => MAIN_PARAMS.find((p) => p.offset === b));
export const PARAMS = [...MAIN_PARAMS.filter((p) => !SEQ_CARD.includes(p)), LENGTH_PARAM, ...SEQ_CARD, ...STEP_PARAMS];
// Seq Play/Stop: the manual's control NRPN 1088, not stored (0x9D09E81C: 0 stops, else starts, with the Seq Jack on Normal)
export const seqPlay = (on, ctx) => nrpn(ch(ctx), 1088, on ? 1 : 0);
const SECTIONS = [{ key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Filter & Envelopes' }, { key: 'mod', label: 'Modulation' }, { key: 'fx', label: 'Effects & Output' },
  { key: 'perf', label: 'Unison, Arp & Clock' }, { key: 'seq', label: 'Sequencer' }];
const LAYOUT = ['VCO 1', 'VCO 2', 'Mixer', 'Portamento', 'Filter', 'Filter Envelope', 'Loudness Envelope', 'LFO', 'X-Mod', 'Aftertouch',
  'Effects', 'Effect A', 'Effect B', 'Output', 'Unison', 'Chord Memory', 'Wheels', 'Clock', 'Arpeggiator', 'Sequencer', 'Program'].map((group) => ({ group }))
  .concat(['Step Notes', 'Step Velocities'].map((group) => ({ group, wide: true })));
const KEY = (group, label) => MAIN_PARAMS.find((p) => p.group === group && p.label === label)?.key;
const envelope = (group) => ({ envelope: { keys: { attack: KEY(group, 'Attack'), decay: KEY(group, 'Decay'), sustain: KEY(group, 'Sustain'), release: KEY(group, 'Release') } } });
const stepKey = (s, kind, k = '') => `s${s + 1}${kind}${k}`;
const stepLanes = (kind) => ({
  wide: true,
  pattern: ({ data, params }) => {
    const byKey = new Map(params.map((p) => [p.key, p]));
    const lane = (kd, k) => Array.from({ length: STEPS }, (__, s) => byKey.get(stepKey(s, kd, k)));
    const lanes = Array.from({ length: 6 }, (_, k) => (kind === 'n'
      ? { label: `Note ${k + 1}`, kind: 'bar', min: 0, max: 127, zero: 0, steps: lane('n', k + 1) }
      : { label: `Velocity ${k + 1}`, kind: 'bar', min: 0, max: 127, zero: 0, ...(k === 0 ? { names: { 0: 'Rest' } } : {}), steps: lane('v', k + 1) }));
    if (kind === 'n') lanes.unshift({ label: 'Tie', kind: 'bar', min: 0, max: 1, zero: 0, names: { 1: 'Tie' }, steps: lane('tie') });
    return { length: STEPS, end: sequenceLength(data), stepLabel: (i) => String(i + 1), lanes };
  },
});
// the Generator page (generic/generator.js): parts as the Program page's cards; Hold (the OB-6 turns it off when it loads
// a program) and Record (the RECORD button: it would start step recording) are left alone; the chord memory has no
// NRPN, so it is generated as a list (the morpher then sends the whole program once, half way, not at every step)
export const GENERATOR = {
  parts: [
    ['osc', 'Oscillators', ['VCO 1', 'VCO 2']], ['mixer', 'Mixer', ['Mixer']], ['portamento', 'Portamento', ['Portamento']],
    ['filter', 'Filter', ['Filter']], ['filterEnv', 'Filter Envelope', ['Filter Envelope']], ['ampEnv', 'Loudness Envelope', ['Loudness Envelope']],
    ['lfo', 'LFO', ['LFO']], ['xmod', 'X-Mod', ['X-Mod']], ['aftertouch', 'Aftertouch', ['Aftertouch']], ['fx', 'Effects', ['Effects', 'Effect A', 'Effect B']],
    ['unison', 'Unison & Chord', ['Unison', 'Chord Memory']], ['arp', 'Arpeggiator & Clock', ['Arpeggiator', 'Clock']], ['misc', 'Output & Wheels', ['Output', 'Wheels']],
    ['seq', 'Sequencer', ['Sequencer', 'Step Notes', 'Step Velocities']],
  ].map(([key, label, groups]) => ({ key, label, groups })),
  exclude: [`p${HOLD}`, 'p95'],
  discrete: ['Chord Memory'],
  shorter: true,
};
const GROUP_INFO = {
  'Filter Envelope': envelope('Filter Envelope'), 'Loudness Envelope': envelope('Loudness Envelope'),
  'Step Notes': { ...stepLanes('n'), note: 'Up to six notes a step (Unison plays Note 1 only). Tie holds the notes of the step before. Steps after Length are dimmed.' },
  'Step Velocities': { ...stepLanes('v'), note: 'Off: no note in that lane; Velocity 1 Rest: the step plays nothing.' },
  'Chord Memory': { note: 'The chord Unison plays when Voices is CHD.' },
};

// ------------------------------------------------------------------ globals: the reply's 25
const POLY_CHAIN_SLAVE = 18;
export const GLOBALS = GLOBAL_ROWS.map(([i, n, label, group, , , texts]) => {
  const p = { key: `g${i}`, label, group, offset: i, size: 1, number: i, nrpn: n };
  p.options = texts.map((t, v) => [v, t]);
  // not displayed, not kept over power-off: set by another OB-6 whose MIDI Out is Poly Chain (NRPN 1045)
  if (i === POLY_CHAIN_SLAVE) Object.assign(p, { readOnly: true, help: 'On while another OB-6 plays this one over Poly Chain: it switches this on with its MIDI Out (NRPN 1045). Not shown on the OB-6 and Off after power-on.' });
  return { ...p, get: (d) => d[i], set: (d, v) => { d[i] = v; } };
});
export const GLOBAL_COUNT = GLOBAL_ROWS.length;
const initGlobals = () => Uint8Array.from(GLOBAL_ROWS.map((r) => r[4]));
/** A global's NRPN with the value's LSB (CC 38) before its MSB (CC 6). The OS's parser (0x9D0A6944) posts a value at
 *  each of the two: CC 6 first would set the global to (0 << 7) | the LSB of the NRPN before, for a moment; for MIDI
 *  Channel that moves the channel the OB-6 listens on before the right value arrives, for Param Rcv it can turn NRPN
 *  reception off. LSB first posts the right value at once (globals are under 128; a value over the maximum, from an
 *  MSB left at 1 by a program parameter, is ignored and CC 6 then sets it). */
export const globalNrpn = (c, number, v) => [[0xb0 | (c & 15), 0x63, number >> 7], [0xb0 | (c & 15), 0x62, number & 0x7f], [0xb0 | (c & 15), 0x26, v & 0x7f], [0xb0 | (c & 15), 0x06, v >> 7]];

// ------------------------------------------------------------------ messages
const first = (d) => (d.subarray ? d.subarray(0, PROGRAM_SIZE) : d.slice(0, PROGRAM_SIZE));
export const requestProgram = (bank, prog) => [0xf0, DSI, ID, 0x05, bank & 15, prog & 0x7f, 0xf7];
export const requestEdit = () => [0xf0, DSI, ID, 0x06, 0xf7];
export const requestGlobals = () => [0xf0, DSI, ID, 0x0e, 0xf7];
const sendable = (d) => { const x = Uint8Array.from(first(d)); x[FORMAT] = 0; return x; };
export const programFrame = (d, bank, prog) => [0xf0, DSI, ID, 0x02, bank & 15, prog & 0x7f, ...packMS(sendable(d)), 0xf7];
export const editFrame = (d) => [0xf0, DSI, ID, 0x03, ...packMS(sendable(d)), 0xf7];
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID && raw[raw.length - 1] === 0xf7;
export const isProgram = (raw) => ours(raw) && raw[3] === 0x02 && raw.length === 6 + 1171 + 1;
export const isEdit = (raw) => ours(raw) && raw[3] === 0x03 && raw.length === 4 + 1171 + 1;
export const isGlobals = (raw) => ours(raw) && raw[3] === 0x0f && (raw.length === 5 + GLOBAL_COUNT || raw.length === 5 + 2 * GLOBAL_COUNT);
/** A program or edit buffer message as the OB-6 takes it: a program clamped, stored and loaded (Hold off), an edit
 *  buffer only clamped. */
export function decodeProgram(raw) {
  if (isProgram(raw)) return { bank: raw[4], prog: raw[5], data: loadProgram(clampProgram(unpackMS(raw.slice(6, -1), PROGRAM_SIZE))) };
  if (isEdit(raw)) return { data: clampProgram(unpackMS(raw.slice(4, -1), PROGRAM_SIZE)) };
  throw new Error('Not an OB-6 program message.');
}
/** The globals reply: one byte each (OS 1.8.0) or LS / MS nibbles (the manual's 50 nibbles). */
export function decodeGlobals(raw) {
  const d = new Uint8Array(GLOBAL_COUNT);
  if (raw.length === 5 + GLOBAL_COUNT) d.set(raw.slice(4, 4 + GLOBAL_COUNT));
  else for (let i = 0; i < GLOBAL_COUNT; i++) d[i] = (raw[4 + 2 * i] & 15) | ((raw[5 + 2 * i] & 15) << 4);
  return d;
}
export const nameOf = (d) => String.fromCharCode(...Array.from(d.subarray(NAME_AT, NAME_AT + NAME_LENGTH), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
export function setName(d, text) {
  const t = String(text).padEnd(NAME_LENGTH).slice(0, NAME_LENGTH);
  for (let i = 0; i < NAME_LENGTH; i++) { const c = t.charCodeAt(i); d[NAME_AT + i] = c >= 32 && c < 127 ? c : 32; }
  return d;
}
/** The OS's Basic Program: every parameter's default from its range table (0x9D0AF500). */
export function initProgram() {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (const [p, { def }] of RANGE) d[p] = def;
  setName(d, NAME_DEFAULT);
  return d;
}

// ------------------------------------------------------------------ identity: F0 7E ch 06 02 01 2E 01 00 00 <major> <minor> <patch> F7 (0x9D0BB3EC)
const isIdentity = (raw) => raw?.[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === DSI && raw[6] === ID;
const identityReply = (c) => [0xf0, 0x7e, c & 0x7f, 0x06, 0x02, DSI, ID, 0x01, 0x00, 0x00, 1, 8, 0, 0xf7];

// ------------------------------------------------------------------ translator (family "oberheim-ob6")
const FAMILY = 'oberheim-ob6';
const u = (n, max) => Math.round((n / max) * 1000) / 1000;
const VCO1_WAVE = (v) => (v < 128 ? 'saw' : 'pulse'); // VCO 1's shape: sawtooth -> pulse
const VCO2_WAVE = (v) => (v < 64 ? 'triangle' : v < 191 ? 'saw' : 'pulse'); // VCO 2's shape: triangle -> sawtooth -> pulse
function toCommon(d) {
  const env = (a, dc, s, r) => ({ attack: u(d[a], 127), decay: u(d[dc], 127), sustain: u(d[s], 127), release: u(d[r], 127) });
  const osc = [[0, 3, 7, VCO1_WAVE], [1, 4, 8, VCO2_WAVE]].filter(([, , lv]) => d[lv]).map(([f, sh, lv, wave], i) => ({ wave: wave(d[sh]), level: u(d[lv], 127), semitone: d[f] - 24, cents: i ? Math.round(((d[2] - 127) / 127) * 50) : 0 }));
  if (d[10]) osc.push({ wave: 'noise', level: u(d[10], 127) });
  const type = d[26] ? 'bpf' : d[23] < 96 ? 'lpf' : d[23] > 160 ? 'hpf' : 'notch';
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d),
    voice: { mode: d[84] ? 'mono' : 'poly', glide: d[16] ? u(d[14], 127) : 0 }, osc,
    filter: { type, slope: 12, cutoff: u(d[19], 255), resonance: u(d[20], 255), envDepth: (d[29] - 127) / 127, env: env(35, 37, 39, 41) },
    amp: { level: u(d[27], 127), env: env(36, 38, 40, 42) },
    lfo: [{ rate: u(d[59], 255), depth: u(d[63], 255), wave: ['sine', 'saw', 'saw-down', 'square', 'random'][d[62]] }],
    extra: { family: FAMILY, model: FAMILY, program: toBase64(first(d)), match: hashBytes(first(d)) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  const set = (p, x, what) => { if (!Number.isFinite(x)) return; d[p] = Math.max(p === 87 ? 30 : 0, Math.min(RANGE.get(p).max, Math.round(x))); if (what) r.mapped.push(what); };
  if (c.name) setName(d, c.name);
  const oscs = (c.osc || []).filter((o) => o && o.on !== false && o.wave !== 'noise').slice(0, 2);
  [[0, 3, 7], [1, 4, 8]].forEach(([f, sh, lv], i) => {
    const o = oscs[i];
    if (!o) { set(lv, 0); return; }
    const shape = i === 0 ? { saw: 0, pulse: 255, square: 255, triangle: 0, sine: 0 } : { triangle: 0, sine: 0, saw: 127, pulse: 254, square: 254 };
    set(sh, shape[o.wave] ?? (i === 0 ? 0 : 127), `VCO ${i + 1}`);
    if (o.wave === 'square') set(5 + i, 127);
    set(lv, (o.level ?? 1) * 127);
    if (o.semitone != null) set(f, 24 + o.semitone);
    if (i && o.cents != null) set(2, 127 + (o.cents / 50) * 127);
    if (o.wave === 'sine' || (i === 0 && o.wave === 'triangle')) r.approximated.push(`VCO ${i + 1}: ${o.wave} -> ${i === 0 ? 'sawtooth' : 'triangle'}`);
  });
  const noise = (c.osc || []).find((o) => o?.wave === 'noise');
  if (noise) set(10, (noise.level ?? 0.5) * 127, 'noise');
  const f = c.filter || {};
  set(19, (f.cutoff ?? 1) * 255, 'cutoff'); set(20, (f.resonance ?? 0) * 255, 'resonance');
  if (f.type) { set(23, { lpf: 0, notch: 127, hpf: 255, bpf: 0 }[f.type] ?? 0, 'filter mode'); set(26, f.type === 'bpf' ? 1 : 0); }
  if (f.slope && f.slope !== 12) r.approximated.push(`filter slope ${f.slope} dB -> 12 dB (the OB-6's 2-pole filter)`);
  if (f.envDepth != null) set(29, 127 + f.envDepth * 127, 'filter envelope depth');
  for (const [keys, e, w] of [[[35, 37, 39, 41], f.env, 'filter'], [[36, 38, 40, 42], c.amp?.env, 'loudness']]) {
    if (e) ['attack', 'decay', 'sustain', 'release'].forEach((s, i) => { if (e[s] != null) set(keys[i], e[s] * 127, `${w} ${s}`); });
  }
  if (c.amp?.level != null) set(27, c.amp.level * 127, 'level');
  if (c.voice?.mode === 'mono') set(84, 1, 'mono (unison)');
  if (c.voice?.glide) { set(16, 1); set(14, c.voice.glide * 127, 'portamento'); }
  const lfo = Array.isArray(c.lfo) ? c.lfo[0] : c.lfo;
  if (lfo) { if (lfo.rate != null) set(59, lfo.rate * 255, 'LFO rate'); if (lfo.depth != null) set(63, lfo.depth * 255, 'LFO depth'); }
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode
function simulate() {
  const st = { edit: initProgram(), slots: new Map(), globals: initGlobals(), tunings: Array.from({ length: 16 }, () => tuningInit()) };
  const slot = (b, p) => st.slots.get(`${b}:${p}`) || (() => { const d = initProgram(); setName(d, `Program ${progLabel(b, p)}`); return d; })();
  return {
    state: st,
    handle(b) {
      if (isIdentityRequest(b)) return [identityReply(0x7f)];
      if (isTuning(b)) { const { slot: t, data } = decodeTuning(b); if (t >= 1) { st.tunings[t - 1] = data; st.globals[14] = t; } return null; }
      if (!ours(b)) return null;
      if (b[3] === 0x05) return [programFrame(slot(b[4], b[5]), b[4], b[5])];
      if (b[3] === 0x06) return [editFrame(st.edit)];
      if (b[3] === 0x0e) return [[0xf0, DSI, ID, 0x0f, ...Array.from(st.globals, (x) => x & 0x7f), 0xf7]];
      if (isProgram(b)) { const { bank, prog, data } = decodeProgram(b); st.slots.set(`${bank}:${prog}`, data); }
      if (isEdit(b)) st.edit = decodeProgram(b).data;
      return null;
    },
  };
}

const describe = (raw) => {
  if (isTuning(raw)) { const { slot, data } = decodeTuning(raw); return `OB-6 alternative tuning ${slot} ${tuningName(data)}`; }
  if (!ours(raw)) return null;
  if (isProgram(raw)) return `OB-6 program ${progLabel(raw[4], raw[5])} ${nameOf(decodeProgram(raw).data)}`;
  if (isEdit(raw)) return `OB-6 edit buffer ${nameOf(decodeProgram(raw).data)}`;
  return { 0x05: 'OB-6 program request', 0x06: 'OB-6 edit buffer request', 0x0e: 'OB-6 globals request', 0x0f: 'OB-6 globals' }[raw[3]] ?? null;
};

export default {
  simulate,
  unitSetup: DSI_SIX_SETUP,
  coverage: 'Edits the OB-6 programs: all 95 named parameters with the ranges, defaults and LED texts of its own OS 1.8.0 (both VCOs, mixer, portamento, the state-variable filter with its mode knob and band-pass switch, both envelopes, LFO, X-Mod, aftertouch, both effects with their sync times, distortion, unison and its chord memory, clock, arpeggiator and hold, the record switch), the 64-step sequence of six note lanes with ties, rests, velocities and its length as step grids, read as the OS\'s own sequencer plays it, and the 20-character name, live by NRPN; starts and stops the sequence; reads and stores the 1000 programs (writes to the user banks); the 25 globals including MPE, Vintage and the poly chain state; writes the 16 alternative tunings (MIDI Tuning Standard); keeps them in the Branch Library; the Generator page (genetics: mix, morph, mutate, random; the morpher with a pad; the patch maker).',
  sysex: { manufacturer: [DSI], deviceIdDefault: 0 },
  identity: isIdentity,
  describeIdentity: (raw) => (isIdentity(raw) ? `OB-6 (main OS ${raw[10]}.${raw[11]}.${raw[12]})` : null),
  minGap: 15,
  recognise: (raw) => isProgram(raw) || isEdit(raw) || isTuning(raw),
  isOwn: (raw) => (raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID) || isTuning(raw),
  isRequest: (raw) => ours(raw) && [0x05, 0x06, 0x0e].includes(raw[3]),
  describe,
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isProgram(m) || isEdit(m)) { const r = decodeProgram(m); return [{ key: String(i), label: r.bank != null ? `Program ${progLabel(r.bank, r.prog)}` : 'Edit buffer', name: nameOf(r.data), object: 'program', data: r.data, msgs: [m] }]; }
    if (isTuning(m)) { const t = decodeTuning(m); return [{ key: String(i), label: `Alt tuning ${t.slot}`, name: tuningName(t.data), object: 'tuning', data: t.data, msgs: [m] }]; }
    return [];
  }),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, layout: LAYOUT, sections: SECTIONS, groupInfo: GROUP_INFO,
      name: nameOf,
      nameField: { length: NAME_LENGTH, help: '20 characters, ASCII 32-126', get: nameOf, set: (d, t) => setName(Uint8Array.from(d), t),
        send: (d, ctx) => Array.from({ length: NAME_LENGTH }, (_, i) => nrpn(ch(ctx), 236 + i, d[NAME_AT + i])).flat() },
      request: () => requestEdit(), match: isEdit, decode: (raw) => decodeProgram(raw).data,
      sendParam: (p, v, data, ctx) => (p.nrpn == null ? null : nrpn(ch(ctx), p.nrpn, data[p.offset])),
      sendAll: { label: 'Send to the edit buffer', build: (data) => editFrame(data) },
      actions: [
        { label: 'Play sequence', title: 'Starts the sequence (Seq Play/Stop, NRPN 1088; the Seq Jack must be Normal)', run: (api) => api.send(seqPlay(true, api.ctx)) },
        { label: 'Stop sequence', title: 'Stops the sequence (NRPN 1088)', run: (api) => api.send(seqPlay(false, api.ctx)) },
      ],
      toSyx: (data) => editFrame(data),
      fromSyx: (msgs) => { for (const m of msgs) if (isProgram(m) || isEdit(m)) return decodeProgram(m).data; return null; },
      slots: {
        label: 'Programs', banks: BANKS, count: 100, slotLabel: progLabel, needs: 'reply',
        fetch: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => decodeProgram(raw).data),
        fetchName: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => nameOf(decodeProgram(raw).data)),
        store: (b, i, ctx, data) => programFrame(data, b, i),
        recall: (b, i, ctx) => [[0xb0 | (ch(ctx) & 15), 0x20, b], [0xc0 | (ch(ctx) & 15), i]],
        writable: (b) => b < 5,
        note: () => 'Edit reads a program; Store writes the editor\'s program into a user bank (0-4); Play selects it (bank select CC 32, then the program change). Banks 5-9 are the factory programs.',
      },
      toCommon, fromCommon,
      generator: GENERATOR,
    },
    {
      key: 'tuning', page: 'Alt Tunings', icon: '♯', label: 'Alternative tuning', size: TUNING_SIZE, init: tuningInit, params: TUNING_PARAMS, cols: 4, layout: TUNING_LAYOUT,
      name: tuningName,
      nameField: { length: 16, help: '16 characters, ASCII 32-126 (the OB-6 shows only the tuning\'s number)', get: tuningName, set: (d, t) => setTuningName(Uint8Array.from(d), t) },
      notLive: true,
      warning: () => 'The OB-6 cannot send its alternative tunings back. Send writes this tuning into the chosen slot (1-16) and selects it as Alt Tuning; set Alt Tuning to Normal on the Global page to play in equal temperament again.',
      groupInfo: { 'Alt Tuning': { note: 'Each key\'s pitch as a note and cents above it (MIDI Tuning Standard: 1/16384 of a semitone). Middle C is note 60.' } },
      sendAll: { label: 'Send to the slot', title: 'Writes this tuning into its slot (1-16) on the OB-6 and selects it', build: (data) => tuningFrame(data) },
      actions: TUNING_PRESETS.map(([label, title, make]) => ({ label, title: `${title} (not sent until you press Send to the slot)`, run: (api) => api.setData(make(api.data)) })),
      toSyx: (data) => tuningFrame(data),
      fromSyx: (msgs) => { for (const m of msgs) if (isTuning(m)) return decodeTuning(m).data; return null; },
      patchKinds: ['tuning', 'microtuning', 'microtune-oct', 'microtune-full', 'temperament'],
      toCommon: tuningToCommon, fromCommon: tuningFromCommon,
    },
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_COUNT, init: initGlobals, params: GLOBALS, cols: 2,
      layout: ['Tuning', 'MIDI', 'Keyboard', 'Pedals', 'Global', 'MPE'].map((group) => ({ group })),
      name: () => '',
      request: () => requestGlobals(), match: isGlobals, decode: decodeGlobals,
      sendParam: (p, v, data, ctx) => (p.nrpn != null && !p.readOnly ? globalNrpn(ch(ctx), p.nrpn, v) : null),
      warning: () => 'The OB-6 sends its globals on request and takes them as NRPN changes: each change here is sent as one.',
    },
  ],
  requests: [
    { label: 'Edit buffer', bytes: () => requestEdit(), needs: 'reply' },
    { label: 'Globals', bytes: () => requestGlobals(), needs: 'reply' },
  ],
  fullDump: [
    ...BANKS.flatMap(([b, label]) => Array.from({ length: 100 }, (_, i) => ({ label: `Program ${progLabel(b, i)}`, bytes: () => requestProgram(b, i), expect: 1, timeout: 3000, seconds: 0.2,
      accept: (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, entry: label }))),
    { label: 'Globals', bytes: () => requestGlobals(), expect: 1, timeout: 3000, seconds: 0.1, accept: isGlobals },
  ],
};

export const _test = { RANGE, simulate, toCommon, fromCommon, identityReply };
