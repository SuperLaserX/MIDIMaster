// Sequential Circuits Six-Trak (1984): six-voice analog synthesizer (one oscillator, 4-pole low-pass, three
// envelopes, LFO) with a six-track sequencer and 100 programs. The panel: a two-digit display, PARAMETER and VALUE
// numbers, one knob; the 36 program parameters are printed on the panel by number.
//
// Everything here comes from the v1.1 ROM (z:/firmwares/Sequential/Sequential Circuits Six-Trak v1.1.zip, a Z80 image; the
// omni-off and "(9)" builds hold the same tables) and David Barnhart's parameter chart; docs/devices/
// sequential-six-trak.md, docs/devices/sequential-six-trak-handoff.md.
//
// - SysEx (the receiver at 0x1686): `F0 01 00 pp F7` asks for program pp (0-99), the unit answers
//   `F0 01 05 pp <16 bytes as 32 nibbles, low first> F7`; the same message sent to it stores program pp (a memory
//   checksum follows). `F0 01 00 7F F7` asks for the sequencer memory (`F0 01 05 7F ...`; sending that back restarts
//   the unit).
// - A program is 16 bytes: 27 fields in one bit stream, LSB first (the width table at 0x38A2), the 36 parameters
//   placed by the table at 0x387E (25 fields, the ten switches and the keyboard amount in two flag fields).
// - Live edits: parameter n is CC n + 2, the value left-justified in 7 bits (the chart). The unit takes them after
//   CONTROL RECORD + 4, or after `F0 01 7E F7`, which the editor sends first.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { pitchFields, semisOf } from './dsi-common.js';
import { programList } from '../generic/program-list.js';
import { parseTrak, buildTrak, assignTracks, SPEEDS, bpmOf, tickMsOf, MEMORY_BYTES, TICKS_A_BEAT, MAX_LAYOUT, memoryBytes, ringBytes } from './sequential-trak-sequences.js';

export const PROGRAM_SIZE = 16;
// [field widths] in the order of the bit stream (0x38A2 after its count byte)
export const WIDTHS = [6, 5, 4, 4, 4, 4, 4, 4, 6, 4, 5, 5, 7, 6, 4, 4, 4, 4, 4, 6, 4, 4, 4, 4, 4, 6, 6];
const START = WIDTHS.reduce((a, w, k) => { a.push(k ? a[k - 1] + WIDTHS[k - 1] : 0); return a; }, []);
/** Field f of a packed program (LSB-first bit stream). */
export function getField(d, f) {
  let v = 0;
  for (let b = 0; b < WIDTHS[f]; b++) { const p = START[f] + b; if (d[p >> 3] & (1 << (p & 7))) v |= 1 << b; }
  return v;
}
export function setField(d, f, v) {
  for (let b = 0; b < WIDTHS[f]; b++) {
    const p = START[f] + b;
    if ((v >> b) & 1) d[p >> 3] |= 1 << (p & 7); else d[p >> 3] &= ~(1 << (p & 7));
  }
}

// the 36 parameters in the unit's numbering: [number, place (field number, or [flag field, mask]), panel text, help]
// (the table at 0x387E: < 0x80 a field, 0x8x / 0xCx a flag in field 25 / 26, 0xF0 the keyboard amount)
const P = [
  [0, 0, 'OSC Frequency', 'Oscillator coarse frequency, 0-48 semitones (the unit stops at 48).'], [1, 1, 'OSC Fine', 'Oscillator fine tune, upwards only: 3.125 cents a step, 0 is in tune.'],
  [2, 2, 'Glide Rate', 'Glide (portamento) rate.'], [3, [26, 0x02], 'OSC LFO Mod', 'The LFO moves the pitch.'],
  [4, 3, 'OSC Env Amount', 'How much the oscillator envelope moves the pitch.'], [5, [25, 0x08], 'OSC Env Invert', 'Inverts the oscillator envelope.'],
  [6, 4, 'OSC Env Attack', ''], [7, 5, 'OSC Env Decay', ''], [8, 6, 'OSC Env Sustain', ''], [9, 7, 'OSC Env Release', ''],
  [10, [25, 0x01], 'Sawtooth', 'Sawtooth wave on.'], [11, [25, 0x02], 'Triangle', 'Triangle wave on.'], [12, [25, 0x04], 'Pulse', 'Pulse wave on.'],
  [13, 8, 'Pulse Width', ''], [14, [26, 0x04], 'Pulse LFO Mod', 'The LFO moves the pulse width.'],
  [15, 9, 'LFO Frequency', ''], [16, 10, 'LFO Amount', 'The LFO amount of the program (the mod wheel adds to it).'],
  [17, [26, 0x01], 'LFO Square', 'Off: triangle; on: square.'], [18, 11, 'OSC / Noise Mix', 'Noise mixed into the oscillator (0: none).'],
  [19, 12, 'Cutoff', 'Filter cutoff.'], [20, 13, 'Resonance', ''], [21, 14, 'Filter Env Amount', ''],
  [22, [25, 0x10], 'Filter Env Invert', 'Inverts the filter envelope.'], [23, 15, 'Filter Attack', ''], [24, 16, 'Filter Decay', ''],
  [25, 17, 'Filter Sustain', ''], [26, 18, 'Filter Release', ''], [27, [26, 0x08], 'Filter LFO Mod', 'The LFO moves the cutoff.'],
  [28, 'kbd', 'Keyboard Amount', 'Filter keyboard tracking: 0 off, 1 half, 2 full (as the unit shows 0-2).'],
  [29, 19, 'Filter Tri Mod', 'The oscillator\'s triangle moves the cutoff (audio rate).'],
  [30, 21, 'Amp Attack', ''], [31, 22, 'Amp Decay', ''], [32, 23, 'Amp Sustain', ''], [33, 24, 'Amp Release', ''],
  [34, 20, 'Voice Volume', ''], [35, [25, 0x20], 'Unison', 'All six voices on one note.'],
];
const GROUP = (n) => (n <= 2 || n === 3 || n === 4 || n === 5 ? 'Oscillator' : n <= 9 ? 'Osc Envelope' : n <= 14 ? 'Waves' : n <= 17 ? 'LFO'
  : n === 18 ? 'Mixer' : n <= 22 || n >= 27 && n <= 29 ? 'Filter' : n <= 26 ? 'Filter Envelope' : n <= 33 ? 'Amp Envelope' : 'Voice');
/** CC n + 2 with the value left-justified in 7 bits (the chart). */
const ccOf = (n) => n + 2;
export const PARAMS = P.map(([n, place, label, help]) => {
  const base = { key: `p${n}`, label, group: GROUP(n), help: `${help ? help + ' ' : ''}Parameter ${n} on the panel; CC ${ccOf(n)}.`.trim(), number: n, cc: ccOf(n), offset: 0, size: 1 };
  if (place === 'kbd') {
    return { ...base, min: 0, max: 2, bits: 2, get: (d) => (getField(d, 26) >> 4) & 3, set: (d, v) => setField(d, 26, (getField(d, 26) & 0x0f) | ((v & 3) << 4)) };
  }
  if (Array.isArray(place)) {
    const [f, mask] = place;
    return { ...base, options: [[0, 'Off'], [1, 'On']], bits: 1, get: (d) => (getField(d, f) & mask ? 1 : 0), set: (d, v) => setField(d, f, v ? getField(d, f) | mask : getField(d, f) & ~mask) };
  }
  const w = WIDTHS[place];
  // the OS clamps the oscillator frequency to 48 (four octaves: the parameter code at 0x15F8 compares with 0x30)
  const max = n === 0 ? 48 : (1 << w) - 1;
  return { ...base, min: 0, max, bits: w, control: 'knob', get: (d) => getField(d, place), set: (d, v) => setField(d, place, v) };
});
const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));

// ------------------------------------------------------------------ messages
export const HEADER = [0xf0, 0x01];
export const requestFrame = (pp) => [0xf0, 0x01, 0x00, pp & 0x7f, 0xf7];
/** A program message: `F0 01 05 pp <16 bytes as nibbles, low first> F7` (what the unit sends, and stores); the MAX
 *  sends 08 where the Six-Trak sends 05 (each takes both). */
export function programFrame(d, pp, product = 0x05) {
  const out = [0xf0, 0x01, product, pp & 0x7f];
  for (let k = 0; k < PROGRAM_SIZE; k++) out.push(d[k] & 15, d[k] >> 4);
  out.push(0xf7);
  return out;
}
export const isProgram = (raw) => raw?.length === 37 && raw[0] === 0xf0 && raw[1] === 0x01 && (raw[2] === 0x05 || raw[2] === 0x08) && raw[3] < 100 && raw[36] === 0xf7;
export const isSequence = (raw) => raw?.length > 37 && raw[0] === 0xf0 && raw[1] === 0x01 && (raw[2] === 0x05 || raw[2] === 0x08) && raw[3] === 0x7f;
/** {pp, data} of a program message. */
export function decodeProgram(raw) {
  if (!isProgram(raw)) throw new Error('Not a Six-Trak program message.');
  const d = new Uint8Array(PROGRAM_SIZE);
  for (let k = 0; k < PROGRAM_SIZE; k++) d[k] = (raw[4 + 2 * k] & 15) | ((raw[5 + 2 * k] & 15) << 4);
  return { pp: raw[3], data: d };
}
/** `F0 01 7E F7`: the unit takes parameter changes from now on (what CONTROL RECORD + 4 does; the receiver at 0x1742
 *  sets 0x40F3 / 0x40F4 and clears 0x40FA-0x40FC). Checked in the emulator: CCs are ignored before it. */
export const ENABLE_PARAMS = [0xf0, 0x01, 0x7e, 0xf7];
let enabledAt = -Infinity;
/** The live CC for a parameter change: CC n + 2, the value left-justified in 7 bits; the enable first when it has not
 *  been sent in the last 30 s (the unit forgets it at power-up). */
export function liveMessage(p, v, ctx, now = Date.now(), needsEnable = true) {
  const cc = [0xb0 | ((ctx?.channel ?? 0) & 15), p.cc, (v << (7 - p.bits)) & 0x7f];
  if (!needsEnable) return cc;
  if (now - enabledAt < 30000) { enabledAt = now; return cc; }
  enabledAt = now;
  return [ENABLE_PARAMS, cc];
}

/** A plain sawtooth program, every switch off but the saw, the filter half open, the envelopes simple. */
export function initProgram() {
  const d = new Uint8Array(PROGRAM_SIZE);
  const set = (n, v) => BY_KEY.get(`p${n}`).set(d, v);
  for (const [n, v] of [[0, 24], [1, 0], [10, 1], [13, 32], [15, 8], [18, 0], [19, 64], [21, 0], [25, 15], [32, 15], [33, 4], [34, 15], [28, 2]]) set(n, v);
  return d;
}

// ------------------------------------------------------------------ the models
// Six-Trak: 100 programs in RAM, the sequencer memory 0x4AC0-0x4AFB + 0x4B00-0x57FF (3388 bytes).
// MAX: programs 0-79 are ROM presets (0x2BAA + 16 * pp; its receiver writes only 80-99, at 0x4480 + 16 * (pp - 80)),
// the memory dump 0x45C0-0x47FF + 0x8000-0x87FF (2624 bytes); product 08 (receiver 0x0ED6, sender 0x10B4).
export const MODELS = {
  sixtrak: { id: 'sequential-sixtrak', name: 'Six-Trak', product: 0x05, firstWritable: 0, sequenceBytes: 3388, needsEnable: true },
  max: { id: 'sequential-max', name: 'MAX', product: 0x08, firstWritable: 80, sequenceBytes: 2624, needsEnable: false },
};

// ------------------------------------------------------------------ the Six-Trak's sequencer memory (Sequences page)
const memoryFrame = (product, mem) => [0xf0, 0x01, product, 0x7f, ...Array.from(mem).flatMap((x) => [x & 15, x >> 4]), 0xf7];
function memoryOf(raw) {
  const out = new Uint8Array((raw.length - 5) / 2);
  for (let k = 0; k < out.length; k++) out[k] = (raw[4 + 2 * k] & 15) | ((raw[5 + 2 * k] & 15) << 4);
  return out;
}
/** What the Sequences page uses (js/devices/defs/sequential-trak-sequences.js holds the format). */
export const SIXTRAK_SEQUENCES = {
  model: 'Six-Trak', count: 2, capacity: (0x5800 - 0x4b00) / 2, lowNote: 36, highNote: 97, ppq: TICKS_A_BEAT, beatTicks: TICKS_A_BEAT, tracks: 6, stacks: 2, settleMs: 8000,
  request: () => requestFrame(0x7f), isReply: (raw) => isSequence(raw) && raw[2] === 0x05 && raw.length === 5 + 2 * MEMORY_BYTES,
  memoryOf, frameOf: (mem) => memoryFrame(0x05, mem),
  parse: parseTrak, build: buildTrak, assign: assignTracks, tickMsOf,
  importSpeed: (bpm) => SPEEDS.reduce((a, s) => (Math.abs(bpmOf(s) - bpm) < Math.abs(bpmOf(a) - bpm) ? s : a)),
  speedText: (s) => `about ${Math.round(bpmOf(s))} BPM (speed ${s})`,
  empty: () => buildTrak({ sequences: [{ events: [] }, { events: [] }], stacks: [] }),
  used: (p) => p.sequences.reduce((a, s) => a + (s.valid ? s.events.length + s.fillers + 1 : 0), 0),
  note: 'Two sequences of six one-voice tracks share 1664 events (a key down and a key up are one each); a tick is about a 96th of a beat at the sequence\'s speed (6.9 ms at speed 256), which the unit saves when it stops. Each track plays its program at its volume (Off: the track is not used). The two stacks are kept in the same memory. After a load the unit restarts, so the page reads it back a few seconds later.',
};

// ------------------------------------------------------------------ the MAX's sequencer memory (Sequences page)
// The Six-Trak's sequencer (the same 2-byte events, sequence blocks and playback) in other RAM: blocks 0x45C0 /
// 0x45D2, no stacks, the events from 0x45E4 to 0x47FF and on from 0x8000 to 0x87FF (MAX_LAYOUT; checked against the
// demo the ROM copies in at a cold start, 0x0119, and by playback in the board model: tools/sequential/check_max_seq.mjs).
// The speed control steps by 16 from 64 to 1024 and shows speed / 16 - 3 (1-61: 0x1237-0x1263). The MAX's timer is
// fixed hardware, its period not in the ROM: times are shown at the Six-Trak's rate (an estimate).
export const MAX_SPEEDS = Array.from({ length: 61 }, (_, k) => 64 + 16 * k);
export const MAX_SEQUENCES = {
  model: 'MAX', count: 2, capacity: ringBytes(MAX_LAYOUT) / 2, lowNote: 36, highNote: 97, ppq: TICKS_A_BEAT, beatTicks: TICKS_A_BEAT, tracks: 6, stacks: 0, settleMs: 8000,
  request: () => requestFrame(0x7f), isReply: (raw) => isSequence(raw) && raw[2] === 0x08 && raw.length === 5 + 2 * memoryBytes(MAX_LAYOUT),
  memoryOf, frameOf: (mem) => memoryFrame(0x08, mem),
  parse: (mem) => parseTrak(mem, MAX_LAYOUT), build: (spec) => buildTrak(spec, MAX_LAYOUT), assign: assignTracks, tickMsOf,
  importSpeed: (bpm) => MAX_SPEEDS.reduce((a, s) => (Math.abs(bpmOf(s) - bpm) < Math.abs(bpmOf(a) - bpm) ? s : a)),
  speedText: (s) => `${s / 16 - 3} on the MAX (${s}; about ${Math.round(bpmOf(s))} BPM at the Six-Trak's rate)`,
  empty: () => buildTrak({ sequences: [{ events: [] }, { events: [] }], stacks: [] }, MAX_LAYOUT),
  used: (p) => p.sequences.reduce((a, s) => a + (s.valid ? s.events.length + s.fillers + 1 : 0), 0),
  note: 'Two sequences of six one-voice tracks share 1294 events (a key down and a key up are one each), stored as the Six-Trak stores them. Each track plays its program at its volume (Off: the track is not used). The MAX\'s timer is not in its ROM, so times and tempos are estimates at the Six-Trak\'s rate. After a load the unit restarts, so the page reads it back a few seconds later.',
};

// ------------------------------------------------------------------ demo mode
function simulate(model = MODELS.sixtrak) {
  // the Six-Trak's demo memory: a bass line on track 1 and a chord on tracks 2-4 at about 124 BPM
  const demo = () => {
    const ev = [];
    [36, 36, 43, 41].forEach((note, i) => { ev.push({ tick: i * 24, track: 0, note, down: true }, { tick: i * 24 + 18, track: 0, note, down: false }); });
    [60, 64, 67].forEach((note, t) => { ev.push({ tick: 0, track: t + 1, note, down: true }, { tick: 84, track: t + 1, note, down: false }); });
    return buildTrak({ sequences: [{ events: ev.map((e) => ({ ...e, tick: e.tick * 4 })), length: 384, speed: 352 }, { events: [] }], stacks: [] });
  };
  const st = { slots: Array.from({ length: 100 }, (_, i) => { const d = initProgram(); setField(d, 12, (i * 9) % 128); setField(d, 0, (i * 5) % 49); return d; }), sequence: model === MODELS.sixtrak ? demo() : new Uint8Array(model.sequenceBytes) };
  return {
    state: st,
    handle(b) {
      if (b[0] !== 0xf0 || b[1] !== 0x01) return null;
      if (b.length === 5 && b[2] === 0x00) {
        if (b[3] === 0x7f) return [[0xf0, 0x01, model.product, 0x7f, ...Array.from(st.sequence).flatMap((x) => [x & 15, x >> 4]), 0xf7]];
        return b[3] < 100 ? [programFrame(st.slots[b[3]], b[3], model.product)] : null;
      }
      if (isProgram(b)) { const { pp, data } = decodeProgram(b); if (pp >= model.firstWritable) st.slots[pp] = data; return null; }
      if (isSequence(b) && b.length === 5 + 2 * model.sequenceBytes) { st.sequence = memoryOf(b); return null; }
      if (b.length === 4 && b[2] === 0x7f) return [[0xf0, 0x01, 0x7f, 0xf7]];
      return null;
    },
  };
}

// ------------------------------------------------------------------ translator (family "sequential-six-trak")
const FAMILY = 'sequential-six-trak';
const u = (n, max) => Math.round((n / max) * 1000) / 1000;
// The pitch (Six-Trak, MAX, Multi-Trak): at frequency 24 a key plays its own pitch; fine adds 8/256 half step a step
// (docs/devices/sequential-six-trak.md, "Pitch in the common model").
const KEY_AT = 24, FINE_STEPS = 32;
/** The common pitch of the one oscillator from its frequency and fine values. */
export const trakPitch = (freq, fine) => pitchFields(Math.min(48, freq) - KEY_AT + fine / FINE_STEPS);
/** [frequency, fine] for a common sound's oscillators, with the report; null when it has none that sounds a note. */
export function trakPitchFrom(oscs, r) {
  const notes = oscs.filter((o) => o.wave !== 'noise');
  if (!notes.length) return null;
  const semis = semisOf(notes[0]) ?? 0;
  let steps = Math.round((KEY_AT + semis) * FINE_STEPS);
  const top = 48 * FINE_STEPS + FINE_STEPS - 1, octave = 12 * FINE_STEPS;
  if (steps < 0 || steps > top) r.approximated.push('pitch moved by octaves (two octaves around the key)');
  while (steps < 0) steps += octave;
  while (steps > top) steps -= octave;
  if (notes.some((o) => Math.abs((semisOf(o) ?? 0) - semis) > 0.02)) r.dropped.push('the pitch of the other oscillators (one oscillator)');
  r.mapped.push('pitch');
  return [Math.floor(steps / FINE_STEPS), steps % FINE_STEPS];
}
function toCommon(d) {
  const g = (n) => BY_KEY.get(`p${n}`).get(d);
  const env = (a, dec, s, r) => ({ attack: u(g(a), 15), decay: u(g(dec), 15), sustain: u(g(s), 15), release: u(g(r), 15) });
  const osc = [], pitch = trakPitch(g(0), g(1));
  if (g(10)) osc.push({ wave: 'saw', ...pitch, level: 1 });
  if (g(11)) osc.push({ wave: 'triangle', ...pitch, level: 1 });
  if (g(12)) osc.push({ wave: 'pulse', ...pitch, pulseWidth: u(g(13), 63), level: 1 });
  if (g(18) > 0) osc.push({ wave: 'noise', level: u(g(18), 31) }); // 0 is no noise (the Multi-Trak's A9, the same parameter: its basic patch has 0)
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: g(35) ? 'unison' : 'poly', portamento: { on: g(2) > 0, time: u(g(2), 15) } },
    osc, pitch: g(3) ? { lfo1: u(g(16), 31) } : {},
    filter: { type: 'lpf', slope: 24, cutoff: u(g(19), 127), resonance: u(g(20), 63), keyTrack: g(28) / 2, envDepth: (g(22) ? -1 : 1) * u(g(21), 15), env: env(23, 24, 25, 26) },
    amp: { level: u(g(34), 15), env: env(30, 31, 32, 33) },
    lfo: [{ wave: g(17) ? 'square' : 'triangle', rate: u(g(15), 15) }],
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  const set = (n, v01, what) => { if (!Number.isFinite(v01)) return; const p = BY_KEY.get(`p${n}`); p.set(d, Math.max(0, Math.min(p.max ?? 1, Math.round(v01 * (p.max ?? 1))))); if (what) r.mapped.push(what); };
  const oscs = (c.osc || []).filter((o) => o && o.on !== false);
  const waves = new Set(oscs.map((o) => o.wave));
  BY_KEY.get('p10').set(d, waves.has('saw') || waves.has('supersaw') ? 1 : 0);
  BY_KEY.get('p11').set(d, waves.has('triangle') || waves.has('sine') ? 1 : 0);
  BY_KEY.get('p12').set(d, waves.has('pulse') || waves.has('square') ? 1 : 0);
  if (oscs.length) r.mapped.push('waves (one oscillator: saw, triangle and pulse can sound together)');
  if (waves.has('sine')) r.approximated.push('sine -> triangle');
  const pulse = oscs.find((o) => o.wave === 'pulse' || o.wave === 'square');
  if (pulse?.pulseWidth != null) set(13, pulse.pulseWidth, 'pulse width');
  const noise = oscs.find((o) => o.wave === 'noise');
  set(18, noise ? noise.level ?? 1 : 0, noise ? 'noise' : null);
  trakPitchFrom(oscs, r)?.forEach((v, n) => BY_KEY.get(`p${n}`).set(d, v));
  const f = c.filter || {};
  if (f.type && f.type !== 'lpf') r.approximated.push(`${f.type} filter -> the low-pass`);
  set(19, f.cutoff, 'cutoff'); set(20, f.resonance, 'resonance');
  if (f.keyTrack != null) set(28, f.keyTrack, 'key tracking');
  if (f.envDepth != null) { set(21, Math.abs(f.envDepth), 'filter envelope depth'); BY_KEY.get('p22').set(d, f.envDepth < 0 ? 1 : 0); }
  const fe = f.env || {};
  set(23, fe.attack, 'filter attack'); set(24, fe.decay, 'filter decay'); set(25, fe.sustain, 'filter sustain'); set(26, fe.release, 'filter release');
  const a = c.amp || {};
  set(34, a.level, 'level');
  const ae = a.env || {};
  set(30, ae.attack, 'amp attack'); set(31, ae.decay, 'amp decay'); set(32, ae.sustain, 'amp sustain'); set(33, ae.release, 'amp release');
  const v = c.voice || {};
  if (v.mode) { BY_KEY.get('p35').set(d, v.mode === 'unison' ? 1 : 0); r.mapped.push('voice mode'); if (v.mode === 'mono' || v.mode === 'legato') r.approximated.push(`${v.mode} -> poly (no mono mode; unison stacks six voices)`); }
  if (v.portamento) set(2, v.portamento.on === false ? 0 : v.portamento.time, 'glide');
  const [l] = c.lfo || [];
  if (l) { set(15, l.rate, 'LFO rate'); if (l.wave) BY_KEY.get('p17').set(d, /square|pulse/.test(l.wave) ? 1 : 0); }
  if (c.effects && Object.values(c.effects).some((x) => x?.level)) r.dropped.push('effects (the Six-Trak has none)');
  return { data: d, report: tidy(r) };
}

const LAYOUT = ['Oscillator', 'Waves', 'Mixer', 'Osc Envelope', 'Filter', 'Filter Envelope', 'Amp Envelope', 'LFO', 'Voice'].map((group) => ({ group }));

// ------------------------------------------------------------------ the MIDI modes and the six voices
// Checked in the board model for both OSes: the MIDI mode messages set the mode byte (0x40F7 Six-Trak, 0x408D MAX):
// CC 125 omni on -> 0 (Multi-Trak: 1), CC 127 poly -> 3, CC 126 mono -> 4 (CC 124 omni off keeps poly / mono); `F0 01 7B ch F7` sets mode 4 with basic
// channel ch (0x4387). In mode 4 voice n (1-6) plays on channel ch + n - 1 and a program change there loads that
// program into voice n only. The unit has no message that reports the mode: this object is the editor's.
export const MULTI_SIZE = 8; // [0] mode, [1] basic channel 0-10, [2..7] the program of voice 1-6
const modeOptions = (omni) => [[omni, 'Omni (mode 1)'], [3, 'Poly (mode 3)'], [4, 'Multi: a voice per channel (mode 4)']];
/** firstWritable: the MAX's user programs start at 80 (slot bank 1), the ROM presets 00-79 are bank 0. */
function multiParams(omni, firstWritable = 0) {
  const ps = [
    { key: 'mode', label: 'MIDI Mode', group: 'MIDI', section: 'common', offset: 0, size: 1, options: modeOptions(omni),
      help: 'Omni: every channel plays all six voices; Poly: the basic channel only; Multi: voice 1 on the basic channel, voice 2 on the next, and so on, each with its own program.' },
    { key: 'base', label: 'Basic Channel', group: 'MIDI', section: 'common', offset: 1, size: 1, options: Array.from({ length: 11 }, (_, c) => [c, String(c + 1)]),
      help: 'The channel of voice 1 in Multi mode (voices 2-6 follow on the next channels).' },
  ];
  for (let i = 0; i < 6; i++) {
    ps.push({ key: `prog${i}`, label: 'Program', group: `Voice ${i + 1}`, section: `v${i + 1}`, offset: 2 + i, size: 1,
      ...programList({ object: 'program', count: 100, slot: (v) => (firstWritable && v >= firstWritable ? [1, v - firstWritable] : [0, v]) }),
      help: `The program voice ${i + 1} plays in Multi mode (a program change on its channel).` });
    ps.push({ key: `ch${i}`, label: 'Channel', group: `Voice ${i + 1}`, section: `v${i + 1}`, offset: 1, size: 1, sendKey: 'base',
      options: Array.from({ length: 11 }, (_, c) => [c + i, String(c + i + 1)]), // voice i follows the basic channel (1-11)
      get: (d) => d[1] + i, set: (d, v) => { d[1] = Math.max(0, Math.min(10, v - i)); },
      help: 'Voices follow on consecutive channels: setting one moves the basic channel.' });
  }
  return ps;
}
function multiMessage(p, v, d, ctx) {
  const ch = (ctx?.channel ?? 0) & 15;
  if (p.key === 'mode') return v === 4 ? [0xf0, 0x01, 0x7b, d[1] & 15, 0xf7] : [0xb0 | ch, v === 3 ? 127 : 125, 0];
  if (p.key === 'base' || p.sendKey === 'base') return d[0] === 4 ? [0xf0, 0x01, 0x7b, d[1] & 15, 0xf7] : null;
  const i = Number(p.key.slice(4));
  return [0xc0 | ((d[1] + i) & 15), d[2 + i]];
}

// the Voices object in the Head Library: a performance of six parts (a voice each), kept whole within the family
const VFAMILY = 'sequential-trak-voices';
function voicesToCommon(d) {
  return {
    model: COMMON_MODEL, kind: 'performance', keyMode: d[0] === 4 ? 'multi' : 'single',
    parts: Array.from({ length: 6 }, (_, i) => ({ on: true, channel: (d[1] + i) & 15, program: d[2 + i] })),
    extra: { family: VFAMILY, model: VFAMILY, voices: toBase64(d), match: hashBytes(d) },
  };
}
function voicesFromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === VFAMILY && c.extra.voices) {
    d.set(fromBase64(c.extra.voices).subarray(0, MULTI_SIZE));
    r.mapped.push('the MIDI mode, the basic channel and the six programs (same family)');
    return { data: d, report: r };
  }
  if (c.keyMode === 'multi') { d[0] = 4; r.mapped.push('Multi mode (mode 4)'); }
  const parts = (c.parts || []).slice(0, 6);
  if (typeof parts[0]?.channel === 'number') { d[1] = Math.max(0, Math.min(10, parts[0].channel)); r.mapped.push('basic channel (part 1)'); }
  parts.forEach((p, i) => { if (typeof p?.program === 'number') { d[2 + i] = Math.max(0, Math.min(99, p.program)); r.mapped.push(`voice ${i + 1} program`); } });
  if (parts.some((p, i) => i && typeof p?.channel === 'number' && p.channel !== ((d[1] + i) & 15))) r.approximated.push('channels: voices 2-6 follow voice 1 on the next channels');
  if ((c.parts || []).length > 6) r.dropped.push(`parts 7-${c.parts.length} (six voices)`);
  return { data: d, report: tidy(r) };
}

/** The Voices object (the MIDI channels page) of a Six-Trak, MAX or Multi-Trak: `omni` is the mode CC 125 sets
 *  (0 on the Six-Trak and MAX, 1 on the Multi-Trak, whose mode 0 is MIDI off). */
export function voicesObject(N, omni, firstWritable = 0) {
  return {
    key: 'voices', page: 'Voices', icon: '▦', label: 'Voices', size: MULTI_SIZE,
    init: () => Uint8Array.of(omni, 0, 0, 1, 2, 3, 4, 5), params: multiParams(omni, firstWritable), cols: 3,
    namesFrom: ['program'], // the voices' program lists show the program names, where the unit has them
    sections: [{ key: 'common', label: 'MIDI' }, ...[1, 2, 3, 4, 5, 6].map((n) => ({ key: `v${n}`, label: `Voice ${n}` }))],
    name: () => '',
    sendParam: (p, v, data, ctx) => multiMessage(p, v, data, ctx),
    toCommon: voicesToCommon, fromCommon: voicesFromCommon,
    note: `The ${N} reports none of this: the editor keeps it and sends each change (MIDI mode messages, F0 01 7B ch F7, program changes).`,
    multi: {
      page: 'MIDI channels', label: 'Voices', count: 6, section: (i) => `v${i + 1}`, partLabel: (i) => `Voice ${i + 1}`,
      columns: [{ label: 'Program', params: ['Program'], role: 'patch' }, { label: 'MIDI channel', params: ['Channel'], role: 'channel' }],
      mode: { param: 'MIDI Mode', value: 4, note: 'Each voice plays its own program on its own channel only in Multi mode (MIDI mode 4).', button: 'Multi mode' },
      note: 'Voice 1 plays on the basic channel, voices 2-6 on the next five; a program change on a voice\'s channel loads its program.',
    },
  };
}

/** The editor of one model (MODELS.sixtrak, MODELS.max): the same program, its own product byte and memory. */
export function trakDefinition(model) {
  const N = model.name;
  const pp2 = (i) => String(i).padStart(2, '0');
  const rom = (i) => i < model.firstWritable;
  const slotOf = (b, i) => (b ? model.firstWritable + i : i);
  return {
    simulate: () => simulate(model),
    coverage: `Edits the ${N} programs (all 36 parameters). Reads ${model.firstWritable ? `the 100 programs (80 ROM presets, 20 user programs) and stores the user programs` : 'and stores the 100 programs'}. Reads the sequencer memory. Checked with its own OS in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x01], deviceIdDefault: 0 },
    minGap: 20,
    // Measure speed (generic/speedtest.js): its edit buffer cannot be read, so the test writes user program 99, kept
    // first and put back
    speedTest: { slot: model.firstWritable ? { object: 'program', bank: 1, index: 99 - model.firstWritable, label: 'Program 99' } : { object: 'program', bank: 0, index: 99, label: 'Program 99' } },
    recognise: (raw) => isProgram(raw) || isSequence(raw),
    isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x01 && raw.length >= 4 && [0x00, 0x05, 0x08, 0x7f].includes(raw[2]),
    isRequest: (raw) => raw?.length === 5 && raw[0] === 0xf0 && raw[1] === 0x01 && raw[2] === 0x00,
    deviceIds: [model.id],
    describe: (raw) => {
      if (raw?.[0] !== 0xf0 || raw[1] !== 0x01) return null;
      if (raw.length === 5 && raw[2] === 0x00) return raw[3] === 0x7f ? `${N} request: sequencer memory` : `${N} request: program ${pp2(raw[3])}`;
      if (isProgram(raw)) return `${raw[2] === 0x08 ? 'MAX' : 'Six-Trak'} program ${pp2(raw[3])}`;
      if (isSequence(raw)) return `${raw[2] === 0x08 ? 'MAX' : 'Six-Trak'} sequencer memory (sending it restarts the unit)`;
      if (raw.length === 4 && raw[2] === 0x7f) return `${N} acknowledge`;
      return null;
    },
    libraryItems: (msgs) => msgs.flatMap((m, i) => {
      if (isProgram(m)) { const { pp, data } = decodeProgram(m); return [{ key: String(i), label: `Program ${pp2(pp)}`, name: '', object: 'program', data, msgs: [m] }]; }
      if (isSequence(m)) return [{ key: String(i), label: 'Sequencer memory', name: '', msgs: [m] }];
      return [];
    }),
    objects: [
      {
        key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, layout: LAYOUT,
        name: () => '',
        groupInfo: { Waves: { note: 'One oscillator: saw, triangle and pulse can sound together.' } },
        // the Six-Trak needs F0 01 7E F7 before it takes CCs; the MAX (no panel) takes them at once (both checked in the board model)
        sendParam: (p, v, data, ctx) => liveMessage(BY_KEY.get(p.key) || p, v, ctx, Date.now(), model.needsEnable),
        toSyx: (data) => programFrame(data, Math.max(0, model.firstWritable), model.product),
        fromSyx: (msgs) => { for (const m of msgs) if (isProgram(m)) return decodeProgram(m).data; return null; },
        // the MAX: bank 0 = the ROM presets 00-79 (read only), bank 1 = the user programs 80-99; the Six-Trak: one bank
        slots: {
          label: 'Programs',
          banks: model.firstWritable ? [[0, 'ROM presets'], [1, 'User']] : [[0, 'Programs']],
          count: (b) => (model.firstWritable ? (b ? 100 - model.firstWritable : model.firstWritable) : 100),
          slotLabel: (b, i) => pp2(slotOf(b, i)), needs: 'reply',
          fetch: (api, b, i) => { const pp = slotOf(b, i); return api.request(requestFrame(pp), (raw) => isProgram(raw) && raw[3] === pp, (raw) => decodeProgram(raw).data); },
          store: (b, i, ctx, data) => programFrame(data, slotOf(b, i), model.product),
          recall: (b, i, ctx) => [0xc0 | ((ctx?.channel ?? 0) & 15), slotOf(b, i)],
          writable: (b) => !rom(slotOf(b, 0)),
          scannable: () => false, // programs have no names: no Read names
          note: () => (model.firstWritable
            ? `Edit reads a program; programs 00-${pp2(model.firstWritable - 1)} are ROM presets (read only): Store writes ${pp2(model.firstWritable)}-99. Programs have no names.`
            : 'Edit reads a program; Store writes the editor\'s program into the slot (the unit stores what it receives). Programs have no names.'),
        },
        toCommon, fromCommon,
      },
      voicesObject(N, 0, model.firstWritable),
    ],
    requests: [{ label: 'Sequencer memory', bytes: () => requestFrame(0x7f), needs: 'reply' }],
    fullDump: [
      ...Array.from({ length: 100 }, (_, i) => ({ label: `Program ${pp2(i)}`, bytes: () => requestFrame(i), expect: 1, timeout: 3000, seconds: 0.1,
        accept: (raw) => isProgram(raw) && raw[3] === i, entry: !model.firstWritable ? 'Programs' : i < model.firstWritable ? 'ROM presets' : 'User programs' })),
      { label: 'Sequencer memory', bytes: () => requestFrame(0x7f), expect: 1, timeout: 8000, seconds: 3, accept: isSequence },
    ],
    ...(model.sequences ? {
      sequences: model.sequences,
      // the Sequences page (loaded when opened so the definition needs no UI code)
      pages: [{
        key: 'sequences', label: 'Sequences', icon: '♫',
        view: (root, g) => {
          let v = null;
          import('./sequential-sequences-view.js').then((m) => { v = m.sequencesView(root, g, model.sequences); }).catch((err) => g.error(err, 'Sequences page'));
          return { destroy: () => v?.destroy?.() };
        },
      }],
    } : {}),
  };
}

MODELS.sixtrak.sequences = SIXTRAK_SEQUENCES;
MODELS.max.sequences = MAX_SEQUENCES;
export default trakDefinition(MODELS.sixtrak);

export const _test = { P, BY_KEY, START, simulate };
