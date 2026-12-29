// Oberheim TEO-5 (2024): five analog voices with two oscillators (triangle, saw and pulse at once), through-zero X-Mod, sync,
// sub oscillator, noise, the 12 dB SEM state-variable filter, two DADSR envelopes, two LFOs, a 16-slot mod matrix, an effect and
// a reverb, unison with a chord memory, an arpeggiator and a 64-step sequencer of five note lanes; 16 user and 16 factory banks
// of 16 programs, 64 alternative tunings. Keyboard and desktop module take the same messages (the module's identity is 5B).
// Everything here comes from its own Main OS 1.1.0.4 (an ADSP-SC57x like the Sequential Take 5's; its ARM program and its two
// SHARC+ programs are readable) through the generated oberheim-teo5-data.js, and was run in it (tools/oberheim/teo5_emu.py,
// check_teo5.mjs). docs/devices/oberheim-teo-5.md.
//
// SysEx F0 10 5A ... (the OS also takes 01 for 10): 05 bank program request (bank 0-15 user, 16-31 factory; program 0-15), 06
// edit buffer request, 0E globals request; 02 bank program <4688 packed> a program (written to the flash as it comes), 03 <4688>
// the edit buffer, 0F the globals (27 packed, sent only); F0 7E <id> 08 01 a MIDI Tuning Standard bulk dump into alternative
// tuning 1-64. Parameter changes: NRPN = the parameter (0-909), globals 4096-4122, 4198 the sequencer's play / stop (the guide's
// 4188 does nothing), 4199 record.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { packMS, unpackMS, nrpn, isIdentityRequest } from './dsi-common.js';
import { LISTS, PROGRAM, KEPT, NAME_DEFAULTS, SEQ_LENGTH, SEQ_DEFAULTS, GLOBALS as GLOBAL_ROWS } from './oberheim-teo5-data.js';
import { TUNING_NAMES } from './seq-take5-data.js';
import { TUNING_SIZE, TUNING_PARAMS as OB6_TUNING_PARAMS, TUNING_LAYOUT, TUNING_PRESETS, tuningInit, isTuning, decodeTuning, tuningName, setTuningName,
  tuningMessages, tuningItem, tuningToCommon as ob6TuningToCommon, tuningFromCommon as ob6TuningFromCommon } from './oberheim-ob6-tuning.js';
import { dsiSysex, dsiCable, dsiControl, dsiParam } from './unit-setup-common.js';

export const MAKER = 0x10, ID = 0x5a, MODULE = 0x5b;
/** The parameters of a program (the edit buffer's 910 words; the flash and the dumps carry one byte each). */
export const PROGRAM_SIZE = 910;
const DUMP_BYTES = 4102, PACKED = 4688; // 4096 bytes in 586 packed groups
const NAME_AT = 159, NAME_LENGTH = 20, STEPS = 64, LANES = 5, LENGTH = 189, SEQ_AT = 190;
const VERSION = 0, CUTOFF = 34, STATE = 38, BPM = 157, SCALE = 155;
/** The 16-bit values: the low byte's parameter -> its high byte's (0x8942B7B0: 34, 38). */
export const HIGH = { [CUTOFF]: CUTOFF + 1, [STATE]: STATE + 1 };
const BANKS = Array.from({ length: 32 }, (_, b) => [b, `${b < 16 ? 'User' : 'Factory'} ${(b % 16) + 1}`]);
const two = (n) => String(n).padStart(2, '0');
export const progLabel = (b, i) => `${b < 16 ? 'U' : 'F'}${two((b % 16) + 1)}-${two(i + 1)}`;
const ch = (ctx) => ctx?.channel ?? 0;

// ------------------------------------------------------------------ the OS's ranges (0x8942B7DC)
const RANGE = Array.from({ length: PROGRAM_SIZE }, (_, p) => (p >= SEQ_AT ? { max: 255, def: SEQ_DEFAULTS[p - SEQ_AT] } : { max: 255, def: 0 }));
for (const r of PROGRAM) RANGE[r[0]] = { max: r[3], def: r[4] };
for (const [p, max, def] of KEPT) RANGE[p] = { max, def };
RANGE[LENGTH] = { max: SEQ_LENGTH[0], def: SEQ_LENGTH[1] };
NAME_DEFAULTS.forEach((def, i) => { RANGE[NAME_AT + i] = { max: 126, def }; });
export const wordOf = (d, p) => (HIGH[p] != null ? d[p] | (d[HIGH[p]] << 8) : d[p]);
export function setWord(d, p, v) { d[p] = v & 0xff; if (HIGH[p] != null) d[HIGH[p]] = (v >> 8) & 0xff; return d; }

// ------------------------------------------------------------------ what the OS does to a program it takes
/** The words from a dump's bytes: one each, the 16-bit values put together (0x8941BEC8). */
function toWords(d) {
  const w = Array.from({ length: PROGRAM_SIZE }, (_, p) => d[p] ?? 0);
  for (const [lo, hi] of Object.entries(HIGH)) w[lo] |= w[hi] << 8;
  return w;
}
/** The clamp 0x8941B8B0: a value over its maximum becomes its default, a BPM under 30 too. */
function clampWords(w) {
  for (let p = 0; p < PROGRAM_SIZE; p++) if (w[p] > RANGE[p].max || (p === BPM && w[p] < 30)) w[p] = RANGE[p].def;
  return w;
}
/** Bytes as a dump carries them: the 16-bit values split (0x8941BE88). */
function toBytes(w) {
  const d = Uint8Array.from(w, (v) => v & 0xff);
  for (const [lo, hi] of Object.entries(HIGH)) d[hi] = (w[lo] >> 8) & 0xff;
  return d;
}
/** A received edit buffer (03): put together and clamped. */
export const clampProgram = (d) => toBytes(clampWords(toWords(d)));
/** A program loaded from the flash (0x8940D478): an older format (parameter 0 under 3) brought up to date, then clamped.
 *  Under 2 the overdrive is the TEO-5's; under 3 Mod 8's amount gets the curve x * x / 128. */
export function loadProgram(d) {
  const w = toWords(d), format = w[VERSION];
  if (format === 0) for (const p of [64, 65]) w[p] = w[p] ? 1 : 0;
  if (format <= 1) w[49] = 1;
  if (format <= 2) w[128] = (((w[128] - 127) ** 2) >> 7) + 127;
  w[VERSION] = 3;
  return toBytes(clampWords(w));
}

// ------------------------------------------------------------------ parameters
const HELP = {
  'Osc 1/Detune': 'Fine tuning, about 49 cents down or up.', 'Osc 2/Detune': 'Fine tuning, about 49 cents down or up.',
  'Osc 1/Sync 2-1': 'Osc 1 restarts with every cycle of Osc 2 (hard sync).', 'Osc 1/X-Mod': 'Osc 2\'s triangle modulates the frequency of Osc 1 (through-zero FM).',
  'Osc 1/Key On': 'The oscillator follows the keyboard.', 'Osc 2/Key On': 'The oscillator follows the keyboard.',
  'Osc 2/Filter Bypass': 'Osc 2 goes straight to the amplifier, past the filter.',
  'Filter/State': 'Mixes low-pass (0), notch (middle) and high-pass (511). Bandpass replaces the notch.', 'Filter/Bandpass': 'The middle of State is a band-pass, not a notch.',
  'Envelopes/Env Routing': 'The ENV ROUTING button: where Env 1 and Env 2 go.', 'Envelopes/Env Repeat': 'These envelopes start again at their end.',
  'Envelopes/Env 1 Destination': 'Where Env 1 goes as the aux envelope.',
  'Effects/Time': 'With Clock Sync on and a delay type, Sync Rate sets the time instead.',
  'Effects/Fback/Misc': 'Ring Mod: 0 turns pitch tracking off. Rotating speaker: Off, Slow, Fast.',
  'Misc/Overdrive Mix': 'The voicing of the overdrive: the Sequential Take 5\'s or the TEO-5\'s.', 'Misc/Pan': '127 = centre.',
  'Misc/Scale': 'An alternative tuning for this program, or the global one.',
  'Reverb/Reverb Select': 'What the reverb section runs. Off = no reverb, even with Reverb On. The TEO-5 has no control for it.',
  'Unison/Voices': 'Voices stacked in unison. Chord plays the chord memory.',
  'Chord Memory/Note 1': 'Semitones above the lowest note of the chord, - = none.',
  'Keyboard/Low Split -1 Oct': 'The keys below Split Key play 1 octave lower.', 'Keyboard/Low Split -2 Oct': 'The keys below Split Key play 2 octaves lower.',
  'Clock/BPM': 'The tempo of the arpeggiator, the sequencer, the synced LFOs and the delay.',
  'Arpeggiator/Relatch': 'With Hold, a new chord replaces the held one.',
};
const WAVES = [[7, 9, 11], [8, 10, 12]];
const FX_RING = 10, FX_ROTARY = 11, FX_SYNC = LISTS[PROGRAM.find((r) => r[0] === 48)[6]];
const signed = (v) => (v > 127 ? `+${v - 127}` : String(v - 127));
const detune = (v) => (v < 32 ? String(v - 31) : v === 32 ? '0' : `+${v - 32}`);
const number = (t) => { const m = /^\s*([+-]?\d+)/.exec(String(t)); return m ? Number(m[1]) : null; };
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 1}`;
const parseNote = (t) => {
  const m = /^\s*([A-Ga-g])\s*([#b]?)\s*(-?\d+)\s*$/.exec(String(t));
  if (!m) return /^\s*\d+\s*$/.test(String(t)) ? Number(t) : null;
  const v = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12 * (Number(m[3]) + 1);
  return v >= 0 && v <= 127 ? v : null;
};
const LOWEST_KEY = 41; // the 44 keys start at F2 (the default split key, 19, is middle C)
/** The Scale's texts: the OS shows the number and the name of the tuning it holds (named here as the published set). */
const scaleText = (n) => `${n}. ${n === 1 ? 'Equal Temperament' : TUNING_NAMES[n - 2]}`;
const sectionOf = (g) => (/^(Osc|Mixer|Glide)/.test(g) ? 'osc' : /^(Filter|Envelope)/.test(g) ? 'filter' : /^(LFO|Mod)/.test(g) ? 'mod' : /^(Effects|Reverb|Misc)/.test(g) ? 'fx' : 'perf');
function dynamicOf(p) { // the display 0x8941211C
  if (p === 45) return (d) => (d[47] && d[43] >= 1 && d[43] <= 4 ? { format: () => `${FX_SYNC[d[48]]} (Sync Rate)` } : {});
  if (p === 46) return (d) => (d[43] === FX_RING ? { format: (v) => (v ? 'On' : 'Off') } : d[43] === FX_ROTARY ? { format: (v) => (v === 0 ? 'Off' : v === 1 ? 'Slow' : 'Fast') } : {});
  return null;
}
export const MAIN_PARAMS = PROGRAM.map(([byte, label, group, max, , kind, list]) => {
  const p = { key: `p${byte}`, label, group, offset: byte, size: HIGH[byte] != null ? 2 : 1, number: byte, nrpn: byte, section: sectionOf(group),
    get: (d) => wordOf(d, byte), set: (d, v) => { setWord(d, byte, v); } };
  const help = HELP[`${group}/${label}`] || (group === 'Chord Memory' ? HELP['Chord Memory/Note 1'] : null);
  if (help) p.help = help;
  if (kind === 'L') {
    p.options = LISTS[list].map((t, v) => [v, byte === SCALE && v ? scaleText(v) : t.replace(/ +/g, ' ')]);
    if (LISTS[list].length === 2 && LISTS[list][0] === 'Off' && byte !== 51) p.control = 'switch';
  } else {
    Object.assign(p, { min: byte === BPM ? 30 : 0, max, control: 'knob' });
    if (kind === 'm') Object.assign(p, { format: signed, parse: (t) => { const n = number(t); return n == null ? null : Math.max(0, Math.min(max, n + 127)); } });
    if (kind === 'd') Object.assign(p, { format: detune, parse: (t) => { const n = number(t); return n == null ? null : Math.max(0, Math.min(max, n > 0 ? n + 32 : n + 31)); } });
    if (kind === 'c') p.format = (v) => (v === 127 ? '-' : v ? `+${v}` : '0');
    if (kind === 'k') Object.assign(p, { format: (v) => noteName(LOWEST_KEY + v), parse: (t) => { const n = parseNote(t); return n == null ? null : Math.max(0, Math.min(max, n - LOWEST_KEY)); } });
  }
  // the OS keeps an oscillator's last waveform on (0x8941B6BC)
  const waves = WAVES.find((w) => w.includes(byte));
  if (waves) Object.assign(p, { help: 'Waveforms can sound together. The last one stays on.', set: (d, v) => { d[byte] = v || waves.every((o) => o === byte || !d[o]) ? 1 : 0; } });
  const dyn = dynamicOf(byte);
  if (dyn) p.dynamic = dyn;
  return p;
});
const KEPT_NOTES = {
  0: ['Format', 'The format number of the program: the TEO-5 sets it to 3 when it loads one.'],
  179: ['Editor Byte', 'A byte the OS names "Editor Byte" and never reads (the factory programs hold 1-9 there).'],
  188: ['Seq On', 'A switch the OS stores but never reads: Play and Stop start and end the sequencer.'],
};
export const KEPT_PARAMS = KEPT.map(([byte, max]) => ({
  key: `k${byte}`, label: KEPT_NOTES[byte]?.[0] ?? `Unused ${byte}`, group: 'Kept as read', offset: byte, size: 1, number: byte, nrpn: byte, section: 'perf', min: 0, max,
  control: 'knob', readOnly: true, help: KEPT_NOTES[byte]?.[1] ?? 'The OS itself names this byte "Unused"; its sound programs do not read it.', get: (d) => d[byte], set: (d, v) => { d[byte] = v; },
}));

// ------------------------------------------------------------------ the sequence: 64 steps of five note lanes
export const noteAt = (k, s) => 270 + 64 * k + s;
export const velocityAt = (k, s) => 590 + 64 * k + s;
export const restAt = (k, s) => SEQ_AT + 8 * k + (s >> 3);
export const tieAt = (k, s) => 230 + 8 * k + (s >> 3);
const bit = (s) => 1 << (s & 7);
export const isRest = (d, k, s) => !!(d[restAt(k, s)] & bit(s));
export const isTie = (d, k, s) => !!(d[tieAt(k, s)] & bit(s));
export const sequenceLength = (d) => Math.max(1, Math.min(STEPS, d[LENGTH]));
/** A lane as the sequencer plays it (0x8941F02C): a step starts its note unless its rest bit is set or its velocity is 0;
 *  it sounds through every following step whose tie bit is set on the step before. [{step, note, velocity, steps}] */
export function laneNotes(d, k) {
  const len = sequenceLength(d), out = [];
  for (let s = 0; s < len; s++) {
    if (s > 0 && isTie(d, k, s - 1)) continue;
    if (isRest(d, k, s) || !d[velocityAt(k, s)]) continue;
    let n = 1;
    while (s + n < len && isTie(d, k, s + n - 1)) n++;
    out.push({ step: s, note: d[noteAt(k, s)], velocity: d[velocityAt(k, s)], steps: n });
  }
  return out;
}
const KINDS = { n: 'Note', v: 'Velocity', r: 'Rest', t: 'Tie' };
const CARD = { n: 'Step Notes', v: 'Step Velocities', r: 'Step Rests', t: 'Step Ties' };
export const STEP_PARAMS = [];
for (let k = 0; k < LANES; k++) {
  for (let s = 0; s < STEPS; s++) {
    for (const [kind, at] of [['n', noteAt], ['v', velocityAt], ['r', restAt], ['t', tieAt]]) {
      const b = at(k, s), flag = kind === 'r' || kind === 't';
      STEP_PARAMS.push({ key: `s${s + 1}${kind}${k + 1}`, label: `Step ${s + 1} ${KINDS[kind]} ${k + 1}`, group: CARD[kind], offset: b, size: 1, number: b, nrpn: b, section: 'seq',
        ...(flag ? { options: [[0, '-'], [1, KINDS[kind]]], get: (d) => (d[b] & bit(s) ? 1 : 0), set: (d, v) => { d[b] = v ? d[b] | bit(s) : d[b] & ~bit(s); } }
          : { min: 0, max: 127, control: 'knob', get: (d) => d[b] & 0x7f, set: (d, v) => { d[b] = v; },
            ...(kind === 'n' ? { format: (v) => `${noteName(v)} (${v})`, parse: parseNote } : { format: (v) => (v ? String(v) : 'Off') }) }) });
    }
  }
}
export const LENGTH_PARAM = { key: 'seqLength', label: 'Length', group: 'Sequencer', offset: LENGTH, size: 1, number: LENGTH, nrpn: LENGTH, section: 'perf', min: 1, max: STEPS, control: 'knob', relayout: true,
  help: 'Steps the sequencer plays.', get: (d) => sequenceLength(d), set: (d, v) => { d[LENGTH] = v; } };
export const PARAMS = [...MAIN_PARAMS, LENGTH_PARAM, ...STEP_PARAMS, ...KEPT_PARAMS];
const SECTIONS = [{ key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Filter & Envelopes' }, { key: 'mod', label: 'LFOs & Mod Matrix' }, { key: 'fx', label: 'Effects & Misc' },
  { key: 'perf', label: 'Unison, Arp & Keyboard' }, { key: 'seq', label: 'Sequencer' }];
const LAYOUT = [...new Set(PROGRAM.map((r) => r[2])), 'Sequencer', 'Kept as read'].map((group) => ({ group })).concat(Object.values(CARD).map((group) => ({ group, wide: true })));
const KEY = (group, label) => MAIN_PARAMS.find((p) => p.group === group && p.label === label)?.key;
const envelope = (group) => ({ envelope: { keys: { attack: KEY(group, 'Attack'), decay: KEY(group, 'Decay'), sustain: KEY(group, 'Sustain'), release: KEY(group, 'Release') } } });
const stepLanes = (kind) => ({
  wide: true,
  pattern: ({ data, params }) => {
    const byKey = new Map(params.map((p) => [p.key, p]));
    const values = kind === 'n' || kind === 'v';
    return { length: STEPS, end: sequenceLength(data), stepLabel: (i) => String(i + 1), lanes: Array.from({ length: LANES }, (_, k) => ({ label: `${KINDS[kind]} ${k + 1}`, kind: 'bar', min: 0,
      max: values ? 127 : 1, zero: 0, ...(values ? (kind === 'v' ? { names: { 0: 'Off' } } : {}) : { names: { 1: KINDS[kind] } }), steps: Array.from({ length: STEPS }, (__, s) => byKey.get(`s${s + 1}${kind}${k + 1}`)) })) };
  },
});
const GROUP_INFO = {
  'Envelope 1': envelope('Envelope 1'), 'Envelope 2': envelope('Envelope 2'),
  'Step Notes': { ...stepLanes('n'), note: 'Five note lanes, one per voice. Steps after Length are dimmed.' },
  'Step Velocities': { ...stepLanes('v'), note: 'Off: the lane plays nothing on that step.' },
  'Step Rests': { ...stepLanes('r'), note: 'Rest: the lane plays nothing on that step.' },
  'Step Ties': { ...stepLanes('t'), note: 'Tie: the note holds on into the next step.' },
  'Chord Memory': { note: 'The chord Unison plays when Voices is Chord.' },
  'Kept as read': { note: 'Bytes the TEO-5 stores but does not use: kept as they are.' },
};
export const GENERATOR = {
  parts: [['osc', 'Oscillators', ['Osc 1', 'Osc 2']], ['mixer', 'Mixer', ['Mixer']], ['glide', 'Glide & Bend', ['Glide & Bend']], ['filter', 'Filter', ['Filter']],
    ['env', 'Envelopes', ['Envelope 1', 'Envelope 2', 'Envelopes']], ['lfo', 'LFOs', ['LFO 1', 'LFO 2']], ['mod', 'Mod Matrix', ['Mod Matrix']], ['fx', 'Effects', ['Effects', 'Reverb']],
    ['unison', 'Unison & Chord', ['Unison', 'Chord Memory']], ['arp', 'Arpeggiator & Clock', ['Arpeggiator', 'Clock']], ['misc', 'Keyboard & Misc', ['Keyboard', 'Misc']],
    ['seq', 'Sequencer', ['Sequencer', ...Object.values(CARD)]]].map(([key, label, groups]) => ({ key, label, groups })),
  shorter: true,
};

// ------------------------------------------------------------------ globals: the dump's 27
export const GLOBALS = GLOBAL_ROWS.map(([i, label, group, , , texts]) => ({ key: `g${i}`, label, group, offset: i, size: 1, number: i, nrpn: 4096 + i, options: texts.map((t, v) => [v, i === 21 ? scaleText(v + 1) : t]),
  ...(i === 7 ? { help: 'NRPN lets the editor change sounds live.' } : i === 6 ? { help: 'NRPN shows a knob turned on the TEO-5 here.' } : i === 21 ? { help: 'The tuning for programs whose Scale is Use Global.' } : {}),
  get: (d) => d[i], set: (d, v) => { d[i] = v; } }));
export const GLOBAL_COUNT = GLOBAL_ROWS.length;
const initGlobals = () => { const d = new Uint8Array(GLOBAL_COUNT); for (const r of GLOBAL_ROWS) d[r[0]] = r[4]; return d; };

// ------------------------------------------------------------------ messages
const HEAD = [0xf0, MAKER, ID];
export const requestProgram = (bank, prog) => [...HEAD, 0x05, bank & 31, prog & 15, 0xf7];
export const requestEdit = () => [...HEAD, 0x06, 0xf7];
export const requestGlobals = () => [...HEAD, 0x0e, 0xf7];
const sendable = (d) => { const b = new Uint8Array(DUMP_BYTES); b.set(Uint8Array.from(d).subarray(0, PROGRAM_SIZE)); return b; };
export const programFrame = (d, bank, prog) => [...HEAD, 0x02, bank & 31, prog & 15, ...packMS(sendable(d)), 0xf7];
export const editFrame = (d) => [...HEAD, 0x03, ...packMS(sendable(d)), 0xf7];
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === MAKER && raw[2] === ID && raw[raw.length - 1] === 0xf7;
export const isProgram = (raw) => ours(raw) && raw[3] === 0x02 && raw.length === 7 + PACKED;
export const isEdit = (raw) => ours(raw) && raw[3] === 0x03 && raw.length === 5 + PACKED;
export const isGlobals = (raw) => ours(raw) && raw[3] === 0x0f && raw.length === 5 + 32;
/** A program or edit buffer message as the TEO-5 takes it. */
export function decodeProgram(raw) {
  if (isProgram(raw)) return { bank: raw[4], prog: raw[5], data: loadProgram(unpackMS(raw.slice(6, -1), PROGRAM_SIZE)) };
  if (isEdit(raw)) return { data: clampProgram(unpackMS(raw.slice(4, -1), PROGRAM_SIZE)) };
  throw new Error('Not a TEO-5 program message.');
}
export const globalsFrame = (g) => [...HEAD, 0x0f, ...packMS(Uint8Array.from([...Array.from(g).slice(0, GLOBAL_COUNT), 0])), 0xf7];
export const decodeGlobals = (raw) => unpackMS(raw.slice(4, -1), GLOBAL_COUNT);
export const nameOf = (d) => String.fromCharCode(...Array.from(d.subarray(NAME_AT, NAME_AT + NAME_LENGTH), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
export function setName(d, text) {
  const t = String(text).padEnd(NAME_LENGTH).slice(0, NAME_LENGTH);
  for (let i = 0; i < NAME_LENGTH; i++) { const c = t.charCodeAt(i); d[NAME_AT + i] = c >= 32 && c < 127 ? c : 32; }
  return d;
}
/** The OS's Basic Program (0x8941B630), named as an empty slot's (0x8940D3E0). */
export const initProgram = (_ctx, n = 1) => { const w = RANGE.map((r) => r.def); w[VERSION] = 3; w[CUTOFF + 1] = 0; w[STATE + 1] = 0; return setName(toBytes(w), `Basic P${n}`); };
export const nrpnReceive = (ctx) => nrpn(ch(ctx), 4103, 2);
export const playSequence = (ctx, on) => nrpn(ch(ctx), 4198, on ? 1 : 0);
const isIdentity = (raw) => raw?.[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === MAKER && (raw[6] === ID || raw[6] === MODULE);

/** The TEO-5's own knobs (MIDI Param Send = NRPN): 99, 98, 6, 38 -> the data with the change, else null. */
const heard = { n: null, msb: 0 };
function receiveNrpn(raw, d, limit, at, set) {
  if ((raw[0] & 0xf0) !== 0xb0) return null;
  const [, c, v] = raw;
  if (c === 99) { heard.n = v << 7; heard.msb = 0; } else if (c === 98 && heard.n != null) heard.n = (heard.n & ~0x7f) | v;
  else if (c === 6) heard.msb = v << 7;
  else if (c === 38 && heard.n != null && heard.n >= at && heard.n < at + limit) { const out = Uint8Array.from(d); set(out, heard.n - at, heard.msb | v); return out; }
  return null;
}

// ------------------------------------------------------------------ translator (family "oberheim-teo5")
const FAMILY = 'oberheim-teo5';
const u = (v, max) => Math.round((v / max) * 1000) / 1000;
const WAVE_NAMES = ['triangle', 'saw', 'pulse'];
export function toCommon(d) {
  const env = (i) => ({ attack: u(d[81 + i], 255), decay: u(d[83 + i], 255), sustain: u(d[85 + i], 127), release: u(d[87 + i], 255) });
  const osc = [], octaves = 12 * (d[156] - 2); // Frequency 0 plays the key's own pitch
  for (const i of [0, 1]) {
    const on = WAVES[i].map((p, k) => (d[p] ? WAVE_NAMES[k] : null)).filter(Boolean);
    const wave = on.includes('saw') ? 'saw' : on[0] ?? 'saw';
    const pw = d[5 + i], isPulse = wave === 'pulse';
    osc.push({ wave: isPulse && pw < 2 ? 'square' : wave, on: !!d[13 + i], level: d[13 + i] ? u(d[15 + i], 127) : 0, coarse: d[1 + i] + octaves,
      fine: Math.round((d[3 + i] < 32 ? d[3 + i] - 31 : d[3 + i] - 32) * 1.59), ...(isPulse ? { pulseWidth: u(127 - pw, 254) } : {}), ...(i === 0 && d[27] ? { sync: true } : {}) });
  }
  if (d[17]) osc.push({ wave: 'square', level: u(d[18], 127), coarse: d[1] + octaves - 12, sub: true });
  if (d[19]) osc.push({ wave: 'noise', level: u(d[21], 127) });
  const routing = d[89], state = wordOf(d, STATE);
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d),
    voice: { mode: d[97] ? 'unison' : 'poly', portamento: { on: !!d[31], time: u(d[22], 127) }, bendUp: d[32], bendDown: d[33] }, osc,
    filter: { type: state > 383 ? 'hpf' : state > 128 ? (d[37] ? 'bpf' : 'notch') : 'lpf', slope: 12, cutoff: u(wordOf(d, CUTOFF), 1023), resonance: u(d[36], 255), keyTrack: u(d[40], 127),
      envDepth: routing ? u(d[76], 127) : u(d[75] - 127, 127), env: env(routing ? 1 : 0) },
    amp: { level: u(d[93], 127), env: routing === 2 ? { attack: 0, decay: 0, sustain: 1, release: 0 } : env(1) },
    lfo: [0, 1].map((i) => ({ wave: ['triangle', 'saw', 'saw-down', 'square', 'sample-hold'][d[62 + i]], rate: u(d[58 + i], 255), depth: Math.abs(d[60 + i] - 127) / 127 })),
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d.subarray(0, PROGRAM_SIZE)), match: hashBytes(d.subarray(0, PROGRAM_SIZE)) },
  };
}
export function fromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  const set = (p, x, what) => { if (!Number.isFinite(x)) return; setWord(d, p, Math.max(p === BPM ? 30 : 0, Math.min(RANGE[p].max, Math.round(x)))); if (what) r.mapped.push(what); };
  if (c.name) setName(d, c.name);
  const list = (c.osc || []).filter((o) => o && o.wave !== 'noise' && !o.sub).slice(0, 2);
  const semisOf = (s) => (Number.isFinite(s.coarse) ? s.coarse : Number.isFinite(s.semitone) ? s.semitone : 0);
  // Frequency only goes up: a lower oscillator takes both down with Transpose
  const down = Math.min(2, Math.max(0, Math.ceil(-Math.min(...list.filter((s) => s.on !== false).map(semisOf), 0) / 12)));
  set(156, 2 - down);
  for (const i of [0, 1]) {
    const s = list[i];
    set(13 + i, s && s.on !== false ? 1 : 0);
    if (!s || s.on === false) continue;
    const w = s.wave, wave = w === 'triangle' || w === 'sine' ? 0 : w === 'square' || w === 'pulse' ? 2 : 1;
    WAVES[i].forEach((p, k) => { d[p] = k === wave ? 1 : 0; });
    if (w === 'sine') r.approximated.push(`Osc ${i + 1}: sine -> triangle`);
    else if (!['triangle', 'saw', 'supersaw', 'square', 'pulse'].includes(w)) r.approximated.push(`Osc ${i + 1}: ${w} -> sawtooth`);
    set(5 + i, w === 'pulse' ? 127 - (s.pulseWidth ?? 0.5) * 254 : 0);
    set(15 + i, (s.level ?? 1) * 127, `Osc ${i + 1}`);
    let want = semisOf(s) + 12 * down;
    while (want < 0) want += 12;
    while (want > 63) want -= 12;
    set(1 + i, want);
    const steps = Math.max(-31, Math.min(31, Math.round((Number.isFinite(s.fine) ? s.fine : Number.isFinite(s.cents) ? s.cents : 0) / 1.59)));
    set(3 + i, steps > 0 ? 32 + steps : 31 + steps);
  }
  if (list[0]?.sync) set(27, 1, 'sync');
  const sub = (c.osc || []).find((o) => o?.sub), noise = (c.osc || []).find((o) => o?.wave === 'noise');
  set(17, sub ? 1 : 0, sub ? 'sub oscillator' : null); if (sub) set(18, (sub.level ?? 0.5) * 127);
  set(19, noise ? 1 : 0, noise ? 'noise' : null); if (noise) set(21, (noise.level ?? 0.5) * 127);
  const f = c.filter || {};
  set(CUTOFF, (f.cutoff ?? 1) * 1023, 'cutoff'); set(36, (f.resonance ?? 0) * 255, 'resonance');
  const type = { lpf: [0, 0], notch: [256, 0], bpf: [256, 1], hpf: [511, 0] }[f.type ?? 'lpf'];
  if (type) { set(STATE, type[0], 'filter type'); set(37, type[1]); } else r.approximated.push(`filter ${f.type} -> low-pass`);
  if (f.keyTrack != null) set(40, f.keyTrack * 127, 'key tracking');
  set(89, 0); // Env 1 to the filter, Env 2 to the amplifier
  if (f.envDepth != null) set(75, 127 + f.envDepth * 127, 'filter envelope depth');
  for (const [i, e, w] of [[0, f.env, 'filter'], [1, c.amp?.env, 'amp']]) {
    if (e) [['attack', 81, 255], ['decay', 83, 255], ['sustain', 85, 127], ['release', 87, 255]].forEach(([s, p, m]) => { if (e[s] != null) set(p + i, e[s] * m, `${w} ${s}`); });
  }
  if (c.amp?.level != null) set(93, c.amp.level * 127, 'level');
  if (['mono', 'unison', 'legato'].includes(c.voice?.mode)) set(97, 1, 'mono (unison)');
  const glide = c.voice?.portamento ?? (c.voice?.glide ? { on: true, time: c.voice.glide } : null);
  if (glide?.on) { set(31, 1); set(22, (glide.time ?? 0.5) * 127, 'glide'); set(23, (glide.time ?? 0.5) * 127); }
  if (Number.isFinite(c.voice?.bendUp)) set(32, c.voice.bendUp, 'bend range');
  if (Number.isFinite(c.voice?.bendDown)) set(33, c.voice.bendDown);
  (Array.isArray(c.lfo) ? c.lfo : c.lfo ? [c.lfo] : []).slice(0, 2).forEach((lfo, i) => {
    if (lfo.rate != null) set(58 + i, lfo.rate * 255, `LFO ${i + 1} rate`);
    if (lfo.depth != null) set(60 + i, 127 + lfo.depth * 127, `LFO ${i + 1} depth`);
    const shape = { triangle: 0, sine: 0, saw: 1, 'saw-down': 2, square: 3, 'sample-hold': 4, random: 4 }[lfo.wave];
    if (shape != null) set(62 + i, shape, `LFO ${i + 1} shape`);
  });
  return { data: d, report: tidy(r) };
}

// tunings: the Take 5's receiver (0x89409214: 400 bytes counted, 401 read), so each goes out twice (oberheim-ob6-tuning.js)
const TWICE = { twice: true };
const TFAMILY = 'oberheim-teo5-tuning';
const tuningToCommon = (dd) => { const c = ob6TuningToCommon(dd); return { ...c, extra: { ...c.extra, family: TFAMILY, model: TFAMILY } }; };
const tuningFromCommon = (c, base) => {
  const mine = c?.extra?.family === TFAMILY;
  const res = ob6TuningFromCommon(mine ? { ...c, extra: { ...c.extra, family: 'oberheim-ob6' } } : c, base);
  if (mine && c.extra.tuning) { const src = fromBase64(c.extra.tuning); if (src[0] >= 1 && src[0] <= 64) res.data[0] = src[0]; }
  return res;
};
const TUNING_PARAMS = OB6_TUNING_PARAMS.map((p) => (p.key === 'slot'
  ? { ...p, options: Array.from({ length: 64 }, (_, i) => [i + 1, `Scale ${scaleText(i + 2)}`]), help: 'The alternative tuning this one replaces on the TEO-5. Sending it also selects it as the global Scale.' }
  : p));

// ------------------------------------------------------------------ demo mode
function simulate() {
  const st = { edit: initProgram(), slots: new Map(), globals: initGlobals(), tunings: Array.from({ length: 64 }, () => tuningInit()), n: null, msb: 0, bank: 0, playing: false };
  const slot = (b, p) => st.slots.get(`${b}:${p}`) || initProgram(null, p + 1);
  const change = (n, v) => {
    if (n < PROGRAM_SIZE) { if (st.globals[7] === 2 && v <= RANGE[n].max) setWord(st.edit, n, v); } else if (n >= 4096 && n < 4096 + GLOBAL_COUNT) { if (v <= GLOBAL_ROWS.find((r) => r[0] === n - 4096)[3]) st.globals[n - 4096] = v; } else if (n === 4198) st.playing = !!v;
  };
  return {
    state: st,
    handle(b) {
      if (isIdentityRequest(b)) return [[0xf0, 0x7e, 0x7f, 0x06, 0x02, MAKER, ID, 0x01, 0, 0, 1, 1, 0, 0xf7]];
      if ((b[0] & 0xf0) === 0xb0) {
        if (b[1] === 99) st.n = b[2] << 7; else if (b[1] === 98) st.n = (st.n & ~0x7f) | b[2]; else if (b[1] === 6) st.msb = b[2] << 7; else if (b[1] === 38 && st.n != null) change(st.n, st.msb | b[2]); else if (b[1] === 32) st.bank = b[2] & 31;
        return null;
      }
      if ((b[0] & 0xf0) === 0xc0) { st.edit = loadProgram(slot(st.bank, b[1] & 15)); return null; }
      if (isTuning(b)) { const { slot: t, data } = decodeTuning(b); if (t >= 1 && t <= 64) { st.tunings[t - 1] = data; st.globals[21] = t; } return null; }
      if (!ours(b)) return null;
      if (b[3] === 0x05) return [programFrame(slot(b[4], b[5]), b[4], b[5])];
      if (b[3] === 0x06) return [editFrame(st.edit)];
      if (b[3] === 0x0e) return [globalsFrame(st.globals)];
      if (isProgram(b)) st.slots.set(`${b[4]}:${b[5]}`, unpackMS(b.slice(6, -1), PROGRAM_SIZE));
      if (isEdit(b)) st.edit = decodeProgram(b).data;
      return null;
    },
  };
}

const describe = (raw) => {
  if (isTuning(raw)) { const { slot, data } = decodeTuning(raw); return `TEO-5 alternative tuning ${slot} ${tuningName(data)}`; }
  if (!ours(raw)) return null;
  if (isProgram(raw)) return `TEO-5 program ${progLabel(raw[4], raw[5])} ${nameOf(decodeProgram(raw).data)}`;
  if (isEdit(raw)) return `TEO-5 edit buffer ${nameOf(decodeProgram(raw).data)}`;
  return { 0x05: 'TEO-5 program request', 0x06: 'TEO-5 edit buffer request', 0x0e: 'TEO-5 globals request', 0x0f: 'TEO-5 globals' }[raw[3]] ?? null;
};
const at = (b, i) => (raw) => isProgram(raw) && raw[4] === b && raw[5] === i;

export default {
  simulate,
  unitSetup: [dsiSysex('GLOBAL, item 21', 'MIDI Sysex On'), dsiCable('MIDI Sysex Cable', 'MIDI or USB, the port in use', 'GLOBAL, item 22'),
    { ...dsiControl('MIDI Control On', 'GLOBAL, item 20', 'everything: with it off the TEO-5 takes no MIDI from here.'), required: true },
    { ...dsiParam('MIDI Param Receive', 'NRPN', 'GLOBAL, item 19'), more: 'The Receive NRPN button on the Program page sets it.' },
    { name: 'MIDI Param Send', value: 'NRPN', where: 'GLOBAL, item 18', need: 'showing the TEO-5\'s knobs on the page.' }],
  coverage: 'Edits TEO-5 programs live: every parameter, the 64-step sequence and the name. Reads the 512 programs, stores into the user banks. Also the globals and the alternative tunings. For the keyboard and the module. Checked with its own OS 1.1.0.4 in an emulator, not on hardware.',
  sysex: { manufacturer: [MAKER], deviceIdDefault: 0 },
  identity: isIdentity,
  describeIdentity: (raw) => (isIdentity(raw) ? `TEO-5${raw[6] === MODULE ? ' Module' : ''} (main OS ${raw[10]}.${raw[11]}.${raw[12]})` : null),
  minGap: 15,
  sendItems: true,
  recognise: (raw) => isProgram(raw) || isEdit(raw) || isTuning(raw),
  isOwn: (raw) => (raw?.[0] === 0xf0 && raw[1] === MAKER && raw[2] === ID) || isTuning(raw),
  isRequest: (raw) => ours(raw) && [0x05, 0x06, 0x0e].includes(raw[3]),
  describe,
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isProgram(m) || isEdit(m)) { const r = decodeProgram(m); return [{ key: String(i), label: r.bank != null ? `Program ${progLabel(r.bank, r.prog)}` : 'Edit buffer', name: nameOf(r.data), object: 'program', data: r.data, msgs: [m] }]; }
    if (isTuning(m)) { const it = tuningItem(msgs, i, TWICE); return it ? [it] : []; }
    return [];
  }),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, layout: LAYOUT, sections: SECTIONS, groupInfo: GROUP_INFO,
      name: nameOf,
      nameField: { length: NAME_LENGTH, help: '20 characters, ASCII 32-126', get: nameOf, set: (d, t) => setName(Uint8Array.from(d), t),
        send: (d, ctx) => Array.from({ length: NAME_LENGTH }, (_, i) => nrpn(ch(ctx), NAME_AT + i, d[NAME_AT + i])).flat() },
      request: () => requestEdit(), match: isEdit, decode: (raw) => decodeProgram(raw).data,
      sendParam: (p, v, data, ctx) => (p.readOnly ? null : nrpn(ch(ctx), p.nrpn, wordOf(data, p.offset))),
      receive: (raw, d) => receiveNrpn(raw, d, PROGRAM_SIZE, 0, (o, p, v) => { if (v <= RANGE[p].max) setWord(o, p, v); }),
      sendAll: { memory: false, label: 'Send to the edit buffer', build: (data) => editFrame(data) },
      warning: () => 'Live changes need MIDI Param Receive set to NRPN on the TEO-5 (Receive NRPN sets it) and MIDI Control On.',
      actions: [
        { label: 'Receive NRPN', title: "Sets the TEO-5's MIDI Param Receive to NRPN, so it takes the editor's live changes", run: (api) => api.send(nrpnReceive(api.ctx)) },
        { label: 'Play', title: 'Starts the sequencer (NRPN 4198)', run: (api) => api.send(playSequence(api.ctx, true)) },
        { label: 'Stop', title: 'Stops the sequencer', run: (api) => api.send(playSequence(api.ctx, false)) },
      ],
      toSyx: (data) => editFrame(data),
      fromSyx: (msgs) => { for (const m of msgs) if (isProgram(m) || isEdit(m)) return decodeProgram(m).data; return null; },
      slots: {
        label: 'Programs', banks: BANKS, count: 16, slotLabel: progLabel, needs: 'reply',
        fetch: (api, b, i) => api.request(requestProgram(b, i), at(b, i), (raw) => decodeProgram(raw).data),
        fetchName: (api, b, i) => api.request(requestProgram(b, i), at(b, i), (raw) => nameOf(decodeProgram(raw).data)),
        store: (b, i, ctx, data) => programFrame(data, b, i),
        recall: (b, i, ctx) => [[0xb0 | (ch(ctx) & 15), 0x20, b], [0xc0 | (ch(ctx) & 15), i]],
        writable: (b) => b < 16,
        note: () => 'Edit reads a program; Store writes the editor\'s program into a user bank; Play selects it (bank select CC 32, then the program change). The factory banks are read only.',
      },
      toCommon, fromCommon, generator: GENERATOR,
    },
    {
      key: 'tuning', page: 'Alt Tunings', icon: '♯', label: 'Alternative tuning', size: TUNING_SIZE, init: tuningInit, params: TUNING_PARAMS, cols: 4, layout: TUNING_LAYOUT,
      name: tuningName,
      nameField: { length: 16, help: '16 characters, ASCII 32-126 (the TEO-5 shows it in the Scale menus)', get: tuningName, set: (d, t) => setTuningName(Uint8Array.from(d), t) },
      notLive: true,
      warning: () => 'The TEO-5 cannot send its alternative tunings back. Send writes this tuning into the selected slot and selects it as the global Scale.',
      groupInfo: {
        Slot: { note: 'Sent twice: the TEO-5 reads the end of a tuning from the first copy.' },
        'Alt Tuning': { note: 'Each key\'s pitch as a note and cents above it. Middle C is note 60.' },
      },
      sendAll: { memory: true, label: 'Send to the slot', title: 'Writes this tuning into its slot on the TEO-5 and selects it. It goes out twice: the second copy completes the pitch of the top key.', build: (data) => tuningMessages(data, TWICE) },
      actions: TUNING_PRESETS.map(([label, title, make]) => ({ label, title: `${title} (not sent until you press Send to the slot)`, run: (api) => api.setData(make(api.data)) })),
      toSyx: (data) => tuningMessages(data, TWICE).flat(),
      fromSyx: (msgs) => { for (const m of msgs) if (isTuning(m)) return decodeTuning(m).data; return null; },
      patchKinds: ['tuning', 'microtuning', 'microtune-oct', 'microtune-full', 'temperament'],
      toCommon: tuningToCommon, fromCommon: tuningFromCommon,
    },
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_COUNT, init: initGlobals, params: GLOBALS, cols: 2,
      layout: ['Tuning', 'MIDI', 'Keyboard', 'Pedals', 'Global'].map((group) => ({ group })),
      name: () => '',
      request: () => requestGlobals(), match: isGlobals, decode: decodeGlobals,
      sendParam: (p, v, data, ctx) => nrpn(ch(ctx), p.nrpn, v),
      receive: (raw, d) => receiveNrpn(raw, d, GLOBAL_COUNT, 4096, (o, g, v) => { o[g] = v; }),
      warning: () => 'The TEO-5 sends its globals on request and takes them as NRPN changes: each change here is sent as one.',
    },
  ],
  requests: [{ label: 'Edit buffer', bytes: () => requestEdit(), needs: 'reply' }, { label: 'Globals', bytes: () => requestGlobals(), needs: 'reply' }],
  fullDump: [
    ...BANKS.flatMap(([b, label]) => Array.from({ length: 16 }, (_, i) => ({ label: `Program ${progLabel(b, i)}`, bytes: () => requestProgram(b, i), expect: 1, timeout: 3000, seconds: 0.3, accept: at(b, i), entry: label }))),
    { label: 'Globals', bytes: () => requestGlobals(), expect: 1, timeout: 3000, seconds: 0.1, accept: isGlobals },
  ],
};

export const _test = { RANGE, simulate, tuningToCommon, tuningFromCommon };
