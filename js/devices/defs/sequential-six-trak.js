// Sequential Circuits Six-Trak (1984): six-voice analog synthesizer (one oscillator, 4-pole low-pass, three
// envelopes, LFO) with a six-track sequencer and 100 programs. The panel: a two-digit display, PARAMETER and VALUE
// numbers, one knob; the 36 program parameters are printed on the panel by number.
//
// Everything here comes from the v1.1 ROM (z:/firmwares/Sequential Circuits Six-Trak v1.1.zip, a Z80 image; the
// omni-off and "(9)" builds hold the same tables) and David Barnhart's parameter chart; docs/devices/
// sequential-six-trak.md, docs/devices/sequential-six-trak-handoff.md.
//
// - SysEx (the receiver at 0x1686): `F0 01 00 pp F7` asks for program pp (0-99), the unit answers
//   `F0 01 05 pp <16 bytes as 32 nibbles, low first> F7`; the same message sent to it stores program pp (a memory
//   checksum follows). `F0 01 00 7F F7` asks for the sequencer memory (`F0 01 05 7F ...`; sending that back restarts
//   the unit).
// - A program is 16 bytes: 27 fields in one bit stream, LSB first (the width table at 0x38A2), the 36 parameters
//   placed by the table at 0x387E (25 fields, the ten switches and the keyboard amount in two flag fields).
// - Live edits: parameter n is CC n + 2, the value left-justified in 7 bits (the chart; the unit takes them once
//   CONTROL RECORD + 4 is pressed after power-up).

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';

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
  [0, 0, 'OSC Frequency', 'Oscillator coarse frequency (semitones).'], [1, 1, 'OSC Fine', 'Oscillator fine tune.'],
  [2, 2, 'Glide Rate', 'Glide (portamento) rate.'], [3, [26, 0x02], 'OSC LFO Mod', 'The LFO moves the pitch.'],
  [4, 3, 'OSC Env Amount', 'How much the oscillator envelope moves the pitch.'], [5, [25, 0x08], 'OSC Env Invert', 'Inverts the oscillator envelope.'],
  [6, 4, 'OSC Env Attack', ''], [7, 5, 'OSC Env Decay', ''], [8, 6, 'OSC Env Sustain', ''], [9, 7, 'OSC Env Release', ''],
  [10, [25, 0x01], 'Sawtooth', 'Sawtooth wave on.'], [11, [25, 0x02], 'Triangle', 'Triangle wave on.'], [12, [25, 0x04], 'Pulse', 'Pulse wave on.'],
  [13, 8, 'Pulse Width', ''], [14, [26, 0x04], 'Pulse LFO Mod', 'The LFO moves the pulse width.'],
  [15, 9, 'LFO Frequency', ''], [16, 10, 'LFO Amount', 'The LFO amount of the program (the mod wheel adds to it).'],
  [17, [26, 0x01], 'LFO Square', 'Off: triangle; on: square.'], [18, 11, 'OSC / Noise Mix', 'Oscillator against noise.'],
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
  return { ...base, min: 0, max: (1 << w) - 1, bits: w, control: 'knob', get: (d) => getField(d, place), set: (d, v) => setField(d, place, v) };
});
const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));

// ------------------------------------------------------------------ messages
export const HEADER = [0xf0, 0x01];
export const requestFrame = (pp) => [0xf0, 0x01, 0x00, pp & 0x7f, 0xf7];
/** A program message: `F0 01 05 pp <16 bytes as nibbles, low first> F7` (what the unit sends, and stores). */
export function programFrame(d, pp) {
  const out = [0xf0, 0x01, 0x05, pp & 0x7f];
  for (let k = 0; k < PROGRAM_SIZE; k++) out.push(d[k] & 15, d[k] >> 4);
  out.push(0xf7);
  return out;
}
export const isProgram = (raw) => raw?.length === 37 && raw[0] === 0xf0 && raw[1] === 0x01 && (raw[2] === 0x05 || raw[2] === 0x08) && raw[3] < 100 && raw[36] === 0xf7;
export const isSequence = (raw) => raw?.length > 37 && raw[0] === 0xf0 && raw[1] === 0x01 && raw[2] === 0x05 && raw[3] === 0x7f;
/** {pp, data} of a program message. */
export function decodeProgram(raw) {
  if (!isProgram(raw)) throw new Error('Not a Six-Trak program message.');
  const d = new Uint8Array(PROGRAM_SIZE);
  for (let k = 0; k < PROGRAM_SIZE; k++) d[k] = (raw[4 + 2 * k] & 15) | ((raw[5 + 2 * k] & 15) << 4);
  return { pp: raw[3], data: d };
}
/** The live CC for a parameter change: CC n + 2, the value left-justified in 7 bits. */
export function liveMessage(p, v, ctx) {
  return [0xb0 | ((ctx?.channel ?? 0) & 15), p.cc, (v << (7 - p.bits)) & 0x7f];
}

/** A plain sawtooth program, every switch off but the saw, the filter half open, the envelopes simple. */
export function initProgram() {
  const d = new Uint8Array(PROGRAM_SIZE);
  const set = (n, v) => BY_KEY.get(`p${n}`).set(d, v);
  for (const [n, v] of [[0, 24], [1, 15], [10, 1], [13, 32], [15, 8], [18, 31], [19, 64], [21, 0], [25, 15], [32, 15], [33, 4], [34, 15], [28, 2]]) set(n, v);
  return d;
}

// ------------------------------------------------------------------ demo mode
function simulate() {
  const st = { slots: Array.from({ length: 100 }, (_, i) => { const d = initProgram(); setField(d, 12, (i * 9) % 128); setField(d, 0, (i * 5) % 64); return d; }), sequence: new Uint8Array(3388) };
  return {
    state: st,
    handle(b) {
      if (b[0] !== 0xf0 || b[1] !== 0x01) return null;
      if (b.length === 5 && b[2] === 0x00) {
        if (b[3] === 0x7f) return [[0xf0, 0x01, 0x05, 0x7f, ...Array.from(st.sequence).flatMap((x) => [x & 15, x >> 4]), 0xf7]];
        return b[3] < 100 ? [programFrame(st.slots[b[3]], b[3])] : null;
      }
      if (isProgram(b)) { const { pp, data } = decodeProgram(b); st.slots[pp] = data; return null; }
      if (b.length === 4 && b[2] === 0x7f) return [[0xf0, 0x01, 0x7f, 0xf7]];
      return null;
    },
  };
}

// ------------------------------------------------------------------ translator (family "sequential-six-trak")
const FAMILY = 'sequential-six-trak';
const u = (n, max) => Math.round((n / max) * 1000) / 1000;
function toCommon(d) {
  const g = (n) => BY_KEY.get(`p${n}`).get(d);
  const env = (a, dec, s, r) => ({ attack: u(g(a), 15), decay: u(g(dec), 15), sustain: u(g(s), 15), release: u(g(r), 15) });
  const osc = [];
  if (g(10)) osc.push({ wave: 'saw', level: 1 });
  if (g(11)) osc.push({ wave: 'triangle', level: 1 });
  if (g(12)) osc.push({ wave: 'pulse', pulseWidth: u(g(13), 63), level: 1 });
  if (g(18) < 31) osc.push({ wave: 'noise', level: u(31 - g(18), 31) });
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
  set(18, noise ? 1 - (noise.level ?? 1) : 1, noise ? 'noise' : null);
  if (oscs.filter((o) => o.wave !== 'noise').some((o) => o.coarse)) r.dropped.push('oscillator transpose per oscillator (one oscillator)');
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

export default {
  simulate,
  coverage: 'Edits the Six-Trak programs (all 36 parameters), reads and stores the 100 programs, reads the sequencer memory, and keeps them in the Branch Library.',
  sysex: { manufacturer: [0x01], deviceIdDefault: 0 },
  minGap: 20,
  recognise: (raw) => isProgram(raw) || isSequence(raw),
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x01 && raw.length >= 4 && [0x00, 0x05, 0x08, 0x7f].includes(raw[2]),
  isRequest: (raw) => raw?.length === 5 && raw[0] === 0xf0 && raw[1] === 0x01 && raw[2] === 0x00,
  deviceIds: ['sequential-sixtrak'],
  describe: (raw) => {
    if (raw?.[0] !== 0xf0 || raw[1] !== 0x01) return null;
    if (raw.length === 5 && raw[2] === 0x00) return raw[3] === 0x7f ? 'Six-Trak request: sequencer memory' : `Six-Trak request: program ${String(raw[3]).padStart(2, '0')}`;
    if (isProgram(raw)) return `Six-Trak program ${String(raw[3]).padStart(2, '0')}`;
    if (isSequence(raw)) return 'Six-Trak sequencer memory (sending it restarts the unit)';
    if (raw.length === 4 && raw[2] === 0x7f) return 'Six-Trak acknowledge';
    return null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isProgram(m)) { const { pp, data } = decodeProgram(m); return [{ key: String(i), label: `Program ${String(pp).padStart(2, '0')}`, name: '', object: 'program', data, msgs: [m] }]; }
    if (isSequence(m)) return [{ key: String(i), label: 'Sequencer memory', name: '', msgs: [m] }];
    return [];
  }),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, layout: LAYOUT,
      name: () => '',
      groupInfo: { Waves: { note: 'One oscillator: saw, triangle and pulse can sound together.' } },
      warning: () => 'The Six-Trak takes parameter changes only after CONTROL RECORD + 4 (once after power-up).',
      sendParam: (p, v, data, ctx) => liveMessage(BY_KEY.get(p.key) || p, v, ctx),
      toSyx: (data) => programFrame(data, 0),
      fromSyx: (msgs) => { for (const m of msgs) if (isProgram(m)) return decodeProgram(m).data; return null; },
      slots: {
        label: 'Programs', banks: [[0, 'Programs']], count: 100, slotLabel: (b, i) => String(i).padStart(2, '0'), needs: 'reply',
        fetch: (api, b, i) => api.request(requestFrame(i), (raw) => isProgram(raw) && raw[3] === i, (raw) => decodeProgram(raw).data),
        store: (b, i, ctx, data) => programFrame(data, i),
        recall: (b, i, ctx) => [0xc0 | ((ctx?.channel ?? 0) & 15), i],
        writable: () => true,
        note: () => 'Edit reads a program; Store writes the editor\'s program into the slot (the unit stores what it receives). Programs have no names.',
      },
      toCommon, fromCommon,
    },
  ],
  requests: [{ label: 'Sequencer memory', bytes: () => requestFrame(0x7f), needs: 'reply' }],
  fullDump: [
    ...Array.from({ length: 100 }, (_, i) => ({ label: `Program ${String(i).padStart(2, '0')}`, bytes: () => requestFrame(i), expect: 1, timeout: 3000, seconds: 0.1,
      accept: (raw) => isProgram(raw) && raw[3] === i, ...(i === 0 ? { entry: 'Programs' } : {}) })),
    { label: 'Sequencer memory', bytes: () => requestFrame(0x7f), expect: 1, timeout: 8000, seconds: 3, accept: isSequence },
  ],
};

export const _test = { P, BY_KEY, START, simulate };
