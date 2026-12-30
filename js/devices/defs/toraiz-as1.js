// Pioneer DJ Toraiz AS-1 (2017): a one-voice analog synth with the voice of the Prophet-6 family (two VCOs and a sub, low-pass and high-pass
// filters, two envelopes, an LFO, two digital effects), a slider, an arpeggiator and a 64-step sequencer; 1000 programs (banks U1-U5 user,
// F1-F5 factory). Everything comes from its own program 1.0.2.1 (a readable PIC32 image, run by tools/sequential/as1_emu.py) through the
// generated toraiz-as1-data.js. docs/devices/toraiz-as1.md.
//
// SysEx F0 00 40 05 00 00 01 08 10 cmd: 05 bank program, 06 and 0E ask for a program, the edit buffer and the globals; 02 bank program
// <1171 packed>, 03 <1171> and 0F <48> are the answers. 02 and 03 can also be sent; the globals change by NRPN only.
//
// A program that it takes: each value over its maximum becomes the default, a BPM under 30 becomes 120. Then an older format (byte 105 below
// 6) is brought to format 6 when the program is loaded (0x9D0261E0). The editor does the same when it reads one.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { packMS, unpackMS, nrpn, pitchOf } from './dsi-common.js';
import { globalNrpn } from './dsi-prophet6.js';
import { dsiCable, dsiControl } from './unit-setup-common.js';
import { PROGRAM, RANGE, LFO_SYNC, GLOBALS as GLOBAL_ROWS } from './toraiz-as1-data.js';

export const HEAD = [0xf0, 0x00, 0x40, 0x05, 0x00, 0x00, 0x01, 0x08, 0x10];
export const PROGRAM_SIZE = 1024;
export const FORMAT = 6;
export const STEPS = 64;
const NAME_AT = 107, NAME_LENGTH = 20, NOTE_AT = 128, VELOCITY_AT = 192, SLEW_AT = 256, BIT7 = 0x80, PACKED = 1171;
const BANKS = Array.from({ length: 10 }, (_, b) => [b, b < 5 ? `U${b + 1} (User)` : `F${b - 4} (Factory)`]);
const progLabel = (b, i) => `${b < 5 ? `U${b + 1}` : `F${b - 4}`} P${i + 1}`;
const ch = (ctx) => ctx?.channel ?? 0;

// ------------------------------------------------------------------ what the unit does to a program that it takes
export function clampProgram(d) {
  RANGE.forEach(([max, def], p) => { if (d[p] > max) d[p] = def; });
  if (d[87] < 30) d[87] = 120;
  return d;
}
const OLD_SYNC = [0, 14, 28, 42, 56, 70, 84, 98, 112, 126, 154, 168, 196, 210, 224, 238];
export function upgradeProgram(d) {
  const v = d[105];
  if (v >= FORMAT) return d;
  if (v < 2 && d[61]) d[59] = OLD_SYNC[d[59] >> 4];
  if (v < 4) d[30] = d[30] >= 128 ? 127 + ((d[30] - 127) >> 1) : 127 - Math.trunc((127 - d[30]) / 2);
  if (v < 5) { const r = Math.floor((d[24] * (d[20] < 76 ? 82 : 100 - Math.trunc((18 * (127 - d[20])) / 51))) / 100); d[24] = r > RANGE[24][0] ? RANGE[24][1] : r; }
  for (let p = 44; p < 48; p++) d[p] = 0;
  for (const [a, b] of [[48, 57], [97, 103]]) for (let p = a; p <= b; p++) d[p] = RANGE[p][1];
  const length = sequenceLength(d);
  if (length) d[95] = length - 1;
  d.fill(0, SLEW_AT, SLEW_AT + STEPS);
  d[105] = FORMAT;
  return d;
}

// ------------------------------------------------------------------ parameters
const HELP = {
  17: 'Semitones.', 27: 'The level of this program.', 46: 'The button that switches the two effects on and off.', 50: 'For the BBD Delay with Clock Sync on, Sync Time sets the time.',
  54: 'Works with the BBD Delay only.', 56: 'The delay time of the BBD Delay when Clock Sync is on.', 59: 'With Sync on, the rate follows the clock: one note value for each 14 steps.',
  14: 'Works when Glide is on.', 92: 'The step length of the arpeggiator and the sequencer.',
};
const FX_NAMES = { 44: [null, ['Time', 'Feedback'], ['Drive', 'Tone'], ['Tune', 'Key Follow']], 45: [null, ...Array(4).fill(['Rate', 'Depth'])] };
const RING_MOD = 3;
const shape = (v) => (v === 0 ? 'Triangle' : v === 127 ? 'Saw' : v === 254 ? 'Pulse' : v < 127 ? `Tri-Saw ${v}` : `Saw-Pulse ${v - 127}`);
const signed = (v) => (v > 127 ? `+${v - 127}` : String(v - 127));
const parseShape = (t) => { const m = /^\s*(tri\w*|saw|pulse)?\s*-?\s*(saw|pulse)?\s*(\d*)\s*$/i.exec(String(t)); if (!m) return null; const [, a, b, n] = m, x = Number(n || 0);
  return !a ? x : /^tri/i.test(a) ? x : /^pulse/i.test(a) ? 254 : b ? 127 + x : 127; };
const parseSigned = (t) => { const m = /^\s*([+-]?\d+)\s*$/.exec(String(t)); return m ? Number(m[1]) + 127 : null; };
const sectionOf = (g) => (/^(Oscillator|Mixer|Glide)/.test(g) ? 'osc' : /(Filter|Envelope)/.test(g) ? 'filter' : /^Effect/.test(g) ? 'fx' : /^(LFO|Modulation|Aftertouch|Slider)/.test(g) ? 'mod' : g === 'Sequencer' ? 'seq' : 'perf');
function dynamicOf(p) {
  if (p === 59) return (d) => (d[61] ? { format: (v) => `${LFO_SYNC[Math.floor(v / 14)] ?? LFO_SYNC.at(-1)} (${v})` } : {});
  if (p < 50 || p > 53) return null;
  const type = p % 2 ? 45 : 44, k = p < 52 ? 0 : 1;
  return (d) => { const n = FX_NAMES[type][d[type]]; return { label: n ? n[k] : `Parameter ${k + 1}`, ...(p === 52 && d[44] === RING_MOD ? { format: (v) => (v ? 'On' : 'Off') } : {}) }; };
}
const KIND = { shape: { format: shape, parse: parseShape }, bi: { format: signed, parse: parseSigned }, n: {} };
export const MAIN_PARAMS = PROGRAM.filter((r) => r[6] !== 'steps').map(([byte, number, group, label, , max, kind]) => {
  const p = { key: `p${byte}`, label, group, offset: byte, size: 1, number: byte, nrpn: number, section: sectionOf(group), get: (d) => d[byte], set: (d, v) => { d[byte] = v; } };
  if (HELP[byte]) p.help = HELP[byte];
  if (Array.isArray(kind)) { p.options = kind.map((t, v) => [v, t]); if (kind.length === 2 && kind[0] === 'Off') p.control = 'switch'; }
  else Object.assign(p, { min: byte === 87 ? 30 : 0, max, control: 'knob' }, KIND[kind]);
  const dynamic = dynamicOf(byte);
  return dynamic ? { ...p, dynamic } : p;
});

// ------------------------------------------------------------------ the sequence: 64 steps of one note
// 128 + step: the note, bit 7 = tie (from step 2). 192 + step: the velocity (0 = rest), bit 7 = step in use: the sequence ends at the first
// step without it (0x9D035720). 256 + step: slew to the next step. Byte 95 holds the length too (minus 1); the unit's own Length sets both.
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (v) => `${NOTES[v % 12]}${Math.floor(v / 12)}`; // from C0, as its display writes them
const parseNote = (t) => {
  const m = /^\s*([A-Ga-g])\s*([#b]?)\s*(\d+)\s*$/.exec(String(t));
  if (!m) return /^\s*\d+\s*$/.test(String(t)) ? Number(t) : null;
  const n = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12 * Number(m[3]);
  return n >= 0 && n <= 127 ? n : null;
};
export const sequenceLength = (d) => { for (let s = 0; s < STEPS; s++) if (!(d[VELOCITY_AT + s] & BIT7)) return s; return STEPS; };
export function setSequenceLength(d, length) {
  for (let s = 0; s < STEPS; s++) d[VELOCITY_AT + s] = (d[VELOCITY_AT + s] & 0x7f) | (s < length ? BIT7 : 0);
  d[95] = length - 1;
  return d;
}
export const LENGTH_PARAM = {
  key: 'seqLength', label: 'Length', group: 'Sequencer', offset: 95, size: 1, number: 95, section: 'seq', min: 1, max: STEPS, control: 'knob', relayout: true, help: 'The number of steps. A length of 63 plays as 64.',
  format: (v) => (v === 1 ? '1 step' : `${v} steps`), get: (d) => Math.max(1, sequenceLength(d)), set: (d, v) => { setSequenceLength(d, v); },
  send: (v, ctx, d) => [...nrpn(ch(ctx), 170, d[95]), ...Array.from({ length: STEPS }, (_, s) => nrpn(ch(ctx), VELOCITY_AT + s + 128, d[VELOCITY_AT + s])).flat()],
};
const bits = (at, mask) => ({ offset: at, size: 1, number: at, nrpn: at + 128, group: 'Steps', section: 'seq',
  get: (d) => (mask === BIT7 ? d[at] >> 7 : d[at] & mask), set: (d, v) => { d[at] = mask === BIT7 ? (d[at] & 0x7f) | (v ? BIT7 : 0) : (d[at] & ~mask & 0xff) | (v & mask); } });
export const STEP_PARAMS = Array.from({ length: STEPS }, (_, s) => [
  { key: `s${s + 1}n`, label: `Step ${s + 1} Note`, ...bits(NOTE_AT + s, 0x7f), min: 0, max: 127, control: 'knob', format: noteName, parse: parseNote },
  { key: `s${s + 1}v`, label: `Step ${s + 1} Velocity`, ...bits(VELOCITY_AT + s, 0x7f), min: 0, max: 127, control: 'knob', format: (v) => (v ? String(v) : 'Rest'), parse: (t) => (/^\s*rest\s*$/i.test(String(t)) ? 0 : /^\s*\d+\s*$/.test(String(t)) ? Number(t) : null) },
  { key: `s${s + 1}t`, label: `Step ${s + 1} Tie`, ...bits(NOTE_AT + s, BIT7), options: [[0, 'Off'], [1, 'Tie']] },
  { key: `s${s + 1}g`, label: `Step ${s + 1} Slew`, ...bits(SLEW_AT + s, 1), options: [[0, 'Off'], [1, 'On']] },
]).flat();
export const PARAMS = [...MAIN_PARAMS, LENGTH_PARAM, ...STEP_PARAMS];
/** Starts or stops the sequence (NRPN 168): not stored. */
export const seqPlay = (on, ctx) => nrpn(ch(ctx), 168, on ? 1 : 0);

const SECTIONS = [{ key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Filters & Envelopes' }, { key: 'mod', label: 'Modulation' }, { key: 'fx', label: 'Effects' }, { key: 'perf', label: 'Arp & Clock' }, { key: 'seq', label: 'Sequencer' }];
const LAYOUT = [...['Oscillator 1', 'Oscillator 2', 'Mixer', 'Glide', 'Low-pass Filter', 'High-pass Filter', 'Filter Envelope', 'Amp Envelope', 'LFO', 'Modulation', 'Aftertouch', 'Slider', 'Effects', 'Effect 1', 'Effect 2', 'Clock', 'Arpeggiator', 'Misc', 'Sequencer'].map((group) => ({ group })), { group: 'Steps', wide: true }];
const envelope = (a, d, s, r) => ({ envelope: { keys: { attack: `p${a}`, decay: `p${d}`, sustain: `p${s}`, release: `p${r}` } } });
const GROUP_INFO = {
  'Filter Envelope': envelope(35, 37, 39, 41), 'Amp Envelope': envelope(36, 38, 40, 42),
  Slider: { note: 'How far the slider moves each of these.' }, Aftertouch: { note: 'Amount applies to each target that is on.' }, Modulation: { note: 'The filter envelope and oscillator 2 move each target that is on.' },
  Steps: { wide: true, note: 'Tie holds the note of the step before. Slew glides to the next step. The steps after Length are dimmed.', pattern: ({ data, params }) => {
    const by = new Map(params.map((p) => [p.key, p])), lane = (k) => Array.from({ length: STEPS }, (_, s) => by.get(`s${s + 1}${k}`));
    const flag = (label, k, name) => ({ label, kind: 'bar', min: 0, max: 1, zero: 0, names: { 1: name }, steps: lane(k) });
    return { length: STEPS, end: sequenceLength(data), stepLabel: (i) => String(i + 1), lanes: [{ label: 'Note', kind: 'bar', min: 0, max: 127, zero: 0, steps: lane('n') }, { label: 'Velocity', kind: 'bar', min: 0, max: 127, zero: 0, names: { 0: 'Rest' }, steps: lane('v') }, flag('Tie', 't', 'Tie'), flag('Slew', 'g', 'On')] };
  } },
};
export const GENERATOR = {
  parts: [['osc', 'Oscillators', ['Oscillator 1', 'Oscillator 2']], ['mixer', 'Mixer', ['Mixer']], ['glide', 'Glide', ['Glide']], ['filters', 'Filters', ['Low-pass Filter', 'High-pass Filter']], ['filterEnv', 'Filter Envelope', ['Filter Envelope']], ['ampEnv', 'Amp Envelope', ['Amp Envelope']],
    ['lfo', 'LFO', ['LFO']], ['mod', 'Modulation', ['Modulation']], ['aftertouch', 'Aftertouch', ['Aftertouch']], ['slider', 'Slider', ['Slider']], ['fx', 'Effects', ['Effects', 'Effect 1', 'Effect 2']], ['arp', 'Arpeggiator & Clock', ['Arpeggiator', 'Clock']], ['misc', 'Misc', ['Misc']], ['seq', 'Sequencer', ['Sequencer', 'Steps']],
  ].map(([key, label, groups]) => ({ key, label, groups })),
  shorter: true,
};

// ------------------------------------------------------------------ globals
const CABLE = 'The unit takes and sends SysEx on this port only. After a change here, use the other port.';
const GLOBAL_HELP = { 8: CABLE, 7: 'Off: the unit ignores notes, controllers and program changes from MIDI.', 47: 'Sends the notes of the arpeggiator and the sequencer to MIDI.' };
export const GLOBALS = GLOBAL_ROWS.map(([i, number, group, label, , , texts]) => ({ key: `g${i}`, label, group, offset: i, size: 1, number: i, nrpn: number, options: texts.map((t, v) => [v, t]), ...(GLOBAL_HELP[i] ? { help: GLOBAL_HELP[i] } : {}), get: (d) => d[i], set: (d, v) => { d[i] = v; } }));
export const GLOBAL_COUNT = GLOBAL_ROWS.length;
const initGlobals = () => { const d = new Uint8Array(GLOBAL_COUNT); for (const r of GLOBAL_ROWS) d[r[0]] = r[4]; return d; };

// ------------------------------------------------------------------ messages
const message = (...b) => [...HEAD, ...b, 0xf7];
export const requestProgram = (bank, prog) => message(0x05, bank & 15, prog & 0x7f);
export const requestEdit = () => message(0x06);
export const requestGlobals = () => message(0x0e);
export const requestIdentity = () => [0xf0, 0x7e, ...HEAD.slice(1), 0x06, 0x01, 0xf7]; // it does not answer the standard request
const sendable = (d) => { const x = Uint8Array.from(d.slice(0, PROGRAM_SIZE)); x[105] = FORMAT; return packMS(x); };
export const programFrame = (d, bank, prog) => message(0x02, bank & 15, prog & 0x7f, ...sendable(d));
export const editFrame = (d) => message(0x03, ...sendable(d));
const isOwn = (raw) => !!raw && HEAD.every((x, i) => raw[i] === x);
const kind = (raw, cmd, size) => isOwn(raw) && raw[9] === cmd && raw.length === size && raw[size - 1] === 0xf7;
export const isProgram = (raw) => kind(raw, 0x02, PACKED + 13);
export const isEdit = (raw) => kind(raw, 0x03, PACKED + 11);
export const isGlobals = (raw) => kind(raw, 0x0f, GLOBAL_COUNT + 11);
const isRequest = (raw) => kind(raw, 0x05, 13) || kind(raw, 0x06, 11) || kind(raw, 0x0e, 11);
export function decodeProgram(raw) {
  const own = isProgram(raw);
  if (!own && !isEdit(raw)) throw new Error('This is not a Toraiz AS-1 program message.');
  const data = upgradeProgram(clampProgram(unpackMS(raw.slice(own ? 12 : 10, -1), PROGRAM_SIZE)));
  return own ? { bank: raw[10], prog: raw[11], data } : { data };
}
export const decodeGlobals = (raw) => Uint8Array.from(raw.slice(10, 10 + GLOBAL_COUNT));
/** Every other message with its header (update, name, test and unknown commands) stays in the editor. */
const neverSend = (raw) => (isOwn(raw) && !(isProgram(raw) || isEdit(raw) || isRequest(raw)) ? 'this message can change the firmware or the memory of the unit' : null);
const printable = (c) => (c >= 32 && c < 127 ? c : 32);
export const nameOf = (d) => String.fromCharCode(...Array.from(d.slice(NAME_AT, NAME_AT + NAME_LENGTH), printable)).trimEnd();
export function setName(d, text) { const t = String(text).padEnd(NAME_LENGTH); for (let i = 0; i < NAME_LENGTH; i++) d[NAME_AT + i] = printable(t.charCodeAt(i)); return d; }
/** Its own Basic Program: the default of each byte. The length byte is set to the steps in use. */
export function initProgram() { const d = new Uint8Array(PROGRAM_SIZE); RANGE.forEach(([, def], p) => { d[p] = def; }); d[95] = sequenceLength(d) - 1; return d; }

export const isIdentity = (raw) => raw?.[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && HEAD.slice(1).every((x, i) => raw[5 + i] === x);
const IDENTITY = [0xf0, 0x7e, 0x7f, 0x06, 0x02, ...HEAD.slice(1), 0x01, 0x00, 0x00, 0x01, 0x00, 0x02, 0xf7];

// ------------------------------------------------------------------ translator
const FAMILY = 'toraiz-as1';
const u = (n, max) => Math.round((n / max) * 1000) / 1000;
const OSC = [[0, 3, 7], [1, 4, 8]], FILTER_ENV = [35, 37, 39, 41], AMP_ENV = [36, 38, 40, 42], ADSR = ['attack', 'decay', 'sustain', 'release'], LFO_WAVES = ['triangle', 'saw-down', 'saw', 'square', 'random'];
function toCommon(d) {
  const env = (at) => Object.fromEntries(ADSR.map((k, i) => [k, u(d[at[i]], 127)]));
  const osc = OSC.flatMap(([f, sh, lv], i) => (d[lv] ? [{ wave: d[sh] < 64 ? 'triangle' : d[sh] < 191 ? 'saw' : 'pulse', level: u(d[lv], 127), coarse: d[f] - 24, fine: i ? Math.round(((d[2] - 127) / 127) * 50) : 0 }] : []));
  if (d[10]) osc.push({ wave: 'noise', level: u(d[10], 127) });
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d), voice: { mode: 'mono', glide: d[16] ? u(d[14], 127) : 0 }, osc,
    filter: { type: 'lpf', cutoff: u(d[19], 164), resonance: u(d[20], 255), envDepth: (d[29] - 127) / 127, env: env(FILTER_ENV) }, amp: { level: u(d[27], 127), env: env(AMP_ENV) },
    lfo: [{ rate: u(d[59], 255), depth: u(d[63], 255), wave: LFO_WAVES[d[62]] }],
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d.slice(0, PROGRAM_SIZE)), match: hashBytes(d.slice(0, PROGRAM_SIZE)) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  const set = (p, x, what) => { if (!Number.isFinite(x)) return; d[p] = Math.max(0, Math.min(RANGE[p][0], Math.round(x))); if (what) r.mapped.push(what); };
  if (c.name) setName(d, c.name);
  const on = (c.osc || []).filter((o) => o && o.on !== false), tones = on.filter((o) => o.wave !== 'noise'), noise = on.find((o) => o.wave === 'noise');
  OSC.forEach(([f, sh, lv], i) => {
    const o = tones[i];
    if (!o) { set(lv, 0); return; }
    set(sh, { triangle: 0, sine: 0, saw: 127, pulse: 254, square: 254 }[o.wave] ?? 127, `oscillator ${i + 1}`);
    if (o.wave === 'square') set(5 + i, 127);
    set(lv, (o.level ?? 1) * 127);
    const { coarse, fine } = pitchOf(o);
    if (coarse != null) set(f, 24 + coarse);
    if (i && fine != null) set(2, 127 + (fine / 50) * 127);
    if (o.wave === 'sine') r.approximated.push(`oscillator ${i + 1}: sine -> triangle`);
  });
  set(10, noise ? (noise.level ?? 0.5) * 127 : 0, noise ? 'noise' : null);
  if (c.voice?.mode === 'poly') r.approximated.push('voices: poly -> mono');
  const f = c.filter || {};
  set(19, (f.cutoff ?? 1) * 164, 'cutoff'); set(20, (f.resonance ?? 0) * 255, 'resonance');
  if (f.envDepth != null) set(29, 127 + f.envDepth * 127, 'filter envelope depth');
  for (const [at, e, w] of [[FILTER_ENV, f.env, 'filter'], [AMP_ENV, c.amp?.env, 'amp']]) if (e) ADSR.forEach((k, i) => { if (e[k] != null) set(at[i], e[k] * 127, `${w} ${k}`); });
  if (c.amp?.level != null) set(27, c.amp.level * 127, 'level');
  if (c.voice?.glide) { set(16, 1); set(14, c.voice.glide * 127, 'glide'); } else set(16, 0);
  const lfo = Array.isArray(c.lfo) ? c.lfo[0] : c.lfo;
  if (lfo?.rate != null) set(59, lfo.rate * 255, 'LFO rate');
  if (lfo?.depth != null) set(63, lfo.depth * 255, 'LFO depth');
  if (LFO_WAVES.includes(lfo?.wave)) set(62, LFO_WAVES.indexOf(lfo.wave), 'LFO wave');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode
function simulate() {
  const st = { edit: initProgram(), slots: new Map(), globals: initGlobals() };
  const slot = (b, p) => st.slots.get(`${b}:${p}`) ?? setName(initProgram(), `Program ${progLabel(b, p)}`);
  return {
    state: st,
    handle(b) {
      if (requestIdentity().every((x, i) => b[i] === x)) return [IDENTITY];
      if (kind(b, 0x05, 13)) return [programFrame(slot(b[10], b[11]), b[10], b[11])];
      if (kind(b, 0x06, 11)) return [editFrame(st.edit)];
      if (kind(b, 0x0e, 11)) return [message(0x0f, ...st.globals)];
      if (isProgram(b)) { const x = decodeProgram(b); st.slots.set(`${x.bank}:${x.prog}`, x.data); st.edit = Uint8Array.from(x.data); }
      else if (isEdit(b)) st.edit = decodeProgram(b).data;
      return null;
    },
  };
}

const describe = (raw) => {
  if (isProgram(raw)) return `Toraiz AS-1 program ${progLabel(raw[10], raw[11])} ${nameOf(decodeProgram(raw).data)}`;
  if (isEdit(raw)) return `Toraiz AS-1 edit buffer ${nameOf(decodeProgram(raw).data)}`;
  if (isIdentity(raw)) return 'Toraiz AS-1 identity';
  return isGlobals(raw) ? 'Toraiz AS-1 global settings' : isRequest(raw) ? `Toraiz AS-1 ${{ 5: 'program', 6: 'edit buffer', 14: 'global settings' }[raw[9]]} request` : null;
};
const answer = (b, i) => (raw) => isProgram(raw) && raw[10] === b && raw[11] === i;
const read = (api, b, i) => api.request(requestProgram(b, i), answer(b, i), (raw) => decodeProgram(raw).data);
const MENU = '[GLOBAL SETTING] screen';

export default {
  simulate,
  unitSetup: [dsiCable('MIDI Sysex Cable', 'MIDI or USB, the port in use', MENU), dsiControl('MIDI Control Enble', MENU, 'Play and notes from this editor.')],
  coverage: 'Edits the programs live: all settings of the unit\'s own pages, the 64-step sequence and the name. Reads the 1000 programs and stores into the user banks. Also the global settings and Quick Programs. Checked with the unit\'s own program 1.0.2.1 in an emulator, not on hardware.',
  sysex: { manufacturer: HEAD.slice(1, 4), deviceIdDefault: 0 },
  identity: false, // it answers only its own request (requestIdentity)
  minGap: 15, neverSend,
  recognise: (raw) => isProgram(raw) || isEdit(raw),
  isOwn, isRequest, describe,
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (!isProgram(m) && !isEdit(m)) return [];
    const r = decodeProgram(m);
    return [{ key: String(i), label: r.bank != null ? `Program ${progLabel(r.bank, r.prog)}` : 'Edit buffer', name: nameOf(r.data), object: 'program', data: r.data, msgs: [m] }];
  }),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, layout: LAYOUT, sections: SECTIONS, groupInfo: GROUP_INFO, name: nameOf,
      nameField: { length: NAME_LENGTH, help: '20 characters, ASCII 32-126', get: nameOf, set: (d, t) => setName(Uint8Array.from(d), t), send: (d, ctx) => Array.from({ length: NAME_LENGTH }, (_, i) => nrpn(ch(ctx), 236 + i, d[NAME_AT + i])).flat() },
      request: requestEdit, match: isEdit, decode: (raw) => decodeProgram(raw).data,
      sendParam: (p, v, data, ctx) => (p.nrpn == null ? null : nrpn(ch(ctx), p.nrpn, data[p.offset])),
      sendAll: { label: 'Send to the edit buffer', memory: false, build: editFrame },
      actions: [
        { label: 'Play sequence', title: 'Starts the sequence on the unit', run: (api) => api.send(seqPlay(true, api.ctx)) },
        { label: 'Stop sequence', title: 'Stops the sequence on the unit', run: (api) => api.send(seqPlay(false, api.ctx)) },
      ],
      toSyx: editFrame, fromSyx: (msgs) => { const m = msgs.find((x) => isProgram(x) || isEdit(x)); return m ? decodeProgram(m).data : null; },
      slots: {
        label: 'Programs', banks: BANKS, count: 100, slotLabel: progLabel, needs: 'reply', fetch: read, fetchName: async (api, b, i) => nameOf(await read(api, b, i)),
        store: (b, i, ctx, data) => programFrame(data, b, i), recall: (b, i, ctx) => [[0xb0 | (ch(ctx) & 15), 0x20, b], [0xc0 | (ch(ctx) & 15), i]], writable: (b) => b < 5,
        note: () => 'Store writes into the user banks U1-U5 and the unit then loads that program. The factory banks F1-F5 are read only here.',
      },
      toCommon, fromCommon, generator: GENERATOR,
    },
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_COUNT, init: initGlobals, params: GLOBALS, cols: 2, layout: ['Tuning', 'MIDI', 'Controls', 'System', 'Quick Programs'].map((group) => ({ group })),
      groupInfo: { 'Quick Programs': { note: 'The program that each key of its keyboard selects.' } }, name: () => '', request: requestGlobals, match: isGlobals, decode: decodeGlobals,
      sendParam: (p, v, data, ctx) => globalNrpn(ch(ctx), p.nrpn, v), warning: () => 'The unit takes its global settings only one at a time: each change here goes out at once.',
    },
  ],
  requests: [{ label: 'Edit buffer', bytes: requestEdit, needs: 'reply' }, { label: 'Globals', bytes: requestGlobals, needs: 'reply' }, { label: 'Identity request (Toraiz AS-1)', bytes: requestIdentity, needs: 'reply' }],
  fullDump: [
    ...BANKS.flatMap(([b, label]) => Array.from({ length: 100 }, (_, i) => ({ label: `Program ${progLabel(b, i)}`, bytes: () => requestProgram(b, i), expect: 1, timeout: 3000, seconds: 0.4, accept: answer(b, i), entry: label }))),
    { label: 'Globals', bytes: requestGlobals, expect: 1, timeout: 3000, seconds: 0.1, accept: isGlobals },
  ],
};

export const _test = { shape, simulate, toCommon, fromCommon, IDENTITY };
