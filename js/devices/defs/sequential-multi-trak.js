// Sequential Circuits Multi-Trak (1984): the Six-Trak's six analog voices with a velocity keyboard, chorus, split /
// stack settings and a four-sequence recorder; 100 programs (00-99). From the 2.2 ROM (z:/firmwares/Sequential/Sequential Circuits
// Multi-Trak (2.2).zip, Z80; re/sequential/multi-trak) and Trevor Blake's Multi-Trak FAQ 2.2 (the 40 parameters
// A0-D9, the MIDI modes); docs/devices/sequential-multi-trak.md, docs/devices/sequential-multi-trak-handoff.md.
//
// - SysEx (receiver 0x314F, sender 0x3331 / 0x334E): `F0 01 00 pp F7` asks, the unit answers `F0 01 09 pp <data> F7`;
//   the same sent to it stores. Each byte travels as two data bytes: the low nibble, then the high nibble shifted
//   right by one. pp < 100: program pp (19 bytes at 0x4500 + 19 * pp); 0x64: all programs and the stacks (2020
//   bytes); 0x78: the stacks (120 bytes); 0x7F: all sequences (6630 bytes).
// - A program is 19 bytes: 30 fields in an MSB-first bit stream (the widths at 0x3B4D), the 40 parameters placed by
//   the map at 0x3BC6 (fields, switch bits in fields 28 / 29, keyboard tracking in field 29 bits 4-5).
// - No parameter CCs (the CC handler 0x3092 takes 1, 7 / 36, 122-127): a program is heard after it is stored and
//   selected. MIDI must be on (mode 1, 3 or 4, set on the panel: mode 0 is MIDI off).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { voicesObject, trakPitch, trakPitchFrom } from './sequential-six-trak.js';
import { assignTracks } from './sequential-trak-sequences.js';
import { parseMultiTrak, buildMultiTrak, usedBytes, tickMsOf as clockMs, DATA, END, DEFAULT_SPEED } from './sequential-multi-trak-sequences.js';
import { stacksObject } from './sequential-multi-trak-stacks.js';

export const PROGRAM_SIZE = 19;
export const WIDTHS = [6, 5, 4, 4, 5, 5, 4, 5, 6, 4, 4, 5, 5, 7, 6, 4, 4, 5, 5, 4, 5, 6, 4, 4, 5, 5, 4, 5, 7, 6];
const START = WIDTHS.reduce((a, w, k) => { a.push(k ? a[k - 1] + WIDTHS[k - 1] : 0); return a; }, []);
/** Field f of a packed program (MSB-first bit stream, as the unpacker at 0x0C2C reads it). */
export function getField(d, f) {
  let v = 0;
  for (let b = 0; b < WIDTHS[f]; b++) { const p = START[f] + b; v = (v << 1) | ((d[p >> 3] >> (7 - (p & 7))) & 1); }
  return v;
}
export function setField(d, f, v) {
  const w = WIDTHS[f];
  for (let b = 0; b < w; b++) {
    const p = START[f] + b, bit = (v >> (w - 1 - b)) & 1, m = 0x80 >> (p & 7);
    if (bit) d[p >> 3] |= m; else d[p >> 3] &= ~m;
  }
}

// the 40 parameters A0-D9 (the FAQ's grid; number = group * 10 + column): [address, place, name, group, help]
// place (the map at 0x3BC6): a field number, [28 | 29, mask] for a switch, 'kbd' for field 29 bits 4-5
const P = [
  ['A0', 0, 'Osc Frequency', 'Oscillator', 'Coarse frequency, 0-48 semitones (the panel moves it in steps of 12; the unit stops at 48).'],
  ['A1', 1, 'Osc Fine', 'Oscillator', 'Fine tune.'], ['A2', [29, 0x02], 'Osc LFO Mod', 'Oscillator', 'The LFO moves the pitch.'],
  ['A3', [28, 0x01], 'Sawtooth', 'Waves', ''], ['A4', [28, 0x02], 'Triangle', 'Waves', ''], ['A5', [28, 0x04], 'Square', 'Waves', 'The pulse wave.'],
  ['A6', 8, 'Pulse Width', 'Waves', '32 is a square wave.'], ['A7', [29, 0x04], 'PW Mod', 'Waves', 'The LFO moves the pulse width.'],
  ['A8', 2, 'Glide', 'Oscillator', 'Portamento.'], ['A9', 12, 'Noise Mix', 'Waves', 'Oscillator against noise.'],
  ['B0', 10, 'LFO Frequency', 'LFO', '1/4 to 20 Hz.'], ['B1', 11, 'LFO Amount', 'LFO', 'Modulation depth (the mod wheel adds to it).'],
  ['B2', [29, 0x01, true], 'LFO Triangle', 'LFO', 'On: a triangle LFO (B2 and B3 are the two sides of one switch).'],
  ['B3', [29, 0x01], 'LFO Square', 'LFO', 'On: a square LFO.'],
  ['B4', 3, 'Osc Env Amount', 'Osc Envelope', 'How much the oscillator envelope moves the pitch.'], ['B5', [28, 0x08], 'Osc Env Invert', 'Osc Envelope', ''],
  ['B6', 4, 'Osc Attack', 'Osc Envelope', ''], ['B7', 5, 'Osc Decay', 'Osc Envelope', ''], ['B8', 6, 'Osc Sustain', 'Osc Envelope', ''],
  ['B9', 7, 'Osc Release', 'Osc Envelope', ''],
  ['C0', 13, 'Cutoff', 'Filter', ''], ['C1', 14, 'Resonance', 'Filter', ''], ['C2', [29, 0x08], 'Filter LFO Mod', 'Filter', ''],
  ['C3', 21, 'Filter Osc Mod', 'Filter', 'The oscillator modulates the cutoff (frequency modulation).'],
  ['C4', 16, 'Filter Env Amount', 'Filter Envelope', ''], ['C5', [28, 0x10], 'Filter Env Invert', 'Filter Envelope', ''],
  ['C6', 17, 'Filter Attack', 'Filter Envelope', ''], ['C7', 18, 'Filter Decay', 'Filter Envelope', ''], ['C8', 19, 'Filter Sustain', 'Filter Envelope', ''],
  ['C9', 20, 'Filter Release', 'Filter Envelope', ''],
  ['D0', 'kbd', 'Keyboard Tracking', 'Filter', 'Off, half or full.'], ['D1', 22, 'Velocity Amp', 'Velocity', 'Velocity to the amp peak.'],
  ['D2', 15, 'Velocity Filter', 'Velocity', 'Velocity to the filter peak.'], ['D3', 9, 'Velocity LFO', 'Velocity', 'Velocity to the LFO amount.'],
  ['D4', [28, 0x20], 'Unison', 'Voice', ''], ['D5', 23, 'Voice Volume', 'Voice', ''],
  ['D6', 24, 'Amp Attack', 'Amp Envelope', ''], ['D7', 25, 'Amp Decay', 'Amp Envelope', ''], ['D8', 26, 'Amp Sustain', 'Amp Envelope', ''],
  ['D9', 27, 'Amp Release', 'Amp Envelope', ''],
];
const OFF_ON = [[0, 'Off'], [1, 'On']];
export const PARAMS = P.map(([addr, place, label, group, help], n) => {
  const base = { key: `p${n}`, label, group, number: n, address: addr, offset: 0, size: 1, help: `${help ? help + ' ' : ''}${addr} on the panel.` };
  if (place === 'kbd') return { ...base, options: [[0, 'Off'], [1, 'Half'], [2, 'Full']], get: (d) => (getField(d, 29) >> 4) & 3, set: (d, v) => setField(d, 29, (getField(d, 29) & 0x0f) | ((v & 3) << 4)) };
  if (Array.isArray(place)) {
    const [f, mask, inv] = place;
    const on = (d) => !!(getField(d, f) & mask) !== !!inv;
    return { ...base, options: OFF_ON, get: (d) => (on(d) ? 1 : 0), set: (d, v) => { const x = !!v !== !!inv; setField(d, f, x ? getField(d, f) | mask : getField(d, f) & ~mask); } };
  }
  const max = place === 0 ? 48 : (1 << WIDTHS[place]) - 1; // the value setter at 0x1BE9 stops the coarse frequency at 48
  return { ...base, min: 0, max, control: 'knob', get: (d) => getField(d, place), set: (d, v) => setField(d, place, v) };
});
const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));

// ------------------------------------------------------------------ messages
export const requestFrame = (pp) => [0xf0, 0x01, 0x00, pp & 0x7f, 0xf7];
const enc = (bytes) => Array.from(bytes).flatMap((x) => [x & 0x0f, (x & 0xf0) >> 1]);
/** `F0 01 09 pp <each byte as its low nibble and its high nibble shifted right by one> F7`. */
export const dataFrame = (pp, bytes) => [0xf0, 0x01, 0x09, pp & 0x7f, ...enc(bytes), 0xf7];
export const programFrame = (d, pp) => dataFrame(pp, d.subarray ? d.subarray(0, PROGRAM_SIZE) : d.slice(0, PROGRAM_SIZE));
const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x01 && raw[2] === 0x09 && raw[raw.length - 1] === 0xf7 && (raw.length - 5) % 2 === 0;
export const isProgram = (raw) => isOurs(raw) && raw.length === 5 + 2 * PROGRAM_SIZE && raw[3] < 100;
export const BLOCKS = { 0x64: ['All programs and stacks', 2020], 0x78: ['Stacks', 120], 0x7f: ['All sequences', 6630], 0x7e: ['One sequence', null] };
export const isBlock = (raw, pp) => isOurs(raw) && raw[3] === pp && (BLOCKS[pp][1] == null || raw.length === 5 + 2 * BLOCKS[pp][1]);
/** The data bytes of a Multi-Trak message. */
export function decodeData(raw) {
  const out = new Uint8Array((raw.length - 5) / 2);
  for (let k = 0; k < out.length; k++) out[k] = (raw[4 + 2 * k] & 0x0f) | ((raw[5 + 2 * k] << 1) & 0xf0);
  return out;
}
export function decodeProgram(raw) {
  if (!isProgram(raw)) throw new Error('Not a Multi-Trak program message.');
  return { pp: raw[3], data: decodeData(raw) };
}

/** The basic patch (the FAQ: Program Record + 8): everything 0 but sawtooth on, cutoff 127, keyboard full, amp
 *  sustain 15, voice volume 15. */
export function initProgram() {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (const [n, v] of [[3, 1], [20, 127], [30, 2], [38, 15], [35, 15]]) BY_KEY.get(`p${n}`).set(d, v);
  return d;
}

// ------------------------------------------------------------------ translator (family "sequential-multi-trak")
const FAMILY = 'sequential-multi-trak';
const u = (n, max) => Math.round((n / max) * 1000) / 1000;
function toCommon(d) {
  const g = (n) => BY_KEY.get(`p${n}`).get(d);
  const env = (a, dec, s, r) => ({ attack: u(g(a), 31), decay: u(g(dec), 31), sustain: u(g(s), 15), release: u(g(r), 31) });
  const osc = [], pitch = trakPitch(g(0), g(1));
  if (g(3)) osc.push({ wave: 'saw', ...pitch, level: 1 });
  if (g(4)) osc.push({ wave: 'triangle', ...pitch, level: 1 });
  if (g(5)) osc.push({ wave: 'pulse', ...pitch, pulseWidth: u(g(6), 63), level: 1 });
  if (g(9) > 0) osc.push({ wave: 'noise', level: u(g(9), 31) }); // A9: 0 is no noise (the FAQ's basic patch)
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: g(34) ? 'unison' : 'poly', portamento: { on: g(8) > 0, time: u(g(8), 15) } },
    osc, pitch: g(2) ? { lfo1: u(g(11), 31) } : {},
    filter: { type: 'lpf', slope: 24, cutoff: u(g(20), 127), resonance: u(g(21), 63), keyTrack: g(30) / 2, envDepth: (g(25) ? -1 : 1) * u(g(24), 15), env: env(26, 27, 28, 29) },
    amp: { level: u(g(35), 15), env: env(36, 37, 38, 39) },
    lfo: [{ wave: g(13) ? 'square' : 'triangle', rate: u(g(10), 15) }],
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  const set = (n, v01, what) => { if (!Number.isFinite(v01)) return; const p = BY_KEY.get(`p${n}`); const max = p.max ?? (p.options ? p.options.length - 1 : 1); p.set(d, Math.max(0, Math.min(max, Math.round(v01 * max)))); if (what) r.mapped.push(what); };
  const oscs = (c.osc || []).filter((o) => o && o.on !== false);
  const waves = new Set(oscs.map((o) => o.wave));
  BY_KEY.get('p3').set(d, waves.has('saw') || waves.has('supersaw') ? 1 : 0);
  BY_KEY.get('p4').set(d, waves.has('triangle') || waves.has('sine') ? 1 : 0);
  BY_KEY.get('p5').set(d, waves.has('pulse') || waves.has('square') ? 1 : 0);
  if (oscs.length) r.mapped.push('waves (one oscillator: saw, triangle and square can sound together)');
  const pulse = oscs.find((o) => o.wave === 'pulse' || o.wave === 'square');
  if (pulse?.pulseWidth != null) set(6, pulse.pulseWidth, 'pulse width');
  const noise = oscs.find((o) => o.wave === 'noise');
  set(9, noise ? noise.level ?? 1 : 0, noise ? 'noise' : null);
  trakPitchFrom(oscs, r)?.forEach((v, n) => BY_KEY.get(`p${n}`).set(d, v));
  const f = c.filter || {};
  if (f.type && f.type !== 'lpf') r.approximated.push(`${f.type} filter -> the low-pass`);
  set(20, f.cutoff, 'cutoff'); set(21, f.resonance, 'resonance');
  if (f.keyTrack != null) set(30, f.keyTrack, 'key tracking');
  if (f.envDepth != null) { set(24, Math.abs(f.envDepth), 'filter envelope depth'); BY_KEY.get('p25').set(d, f.envDepth < 0 ? 1 : 0); }
  const fe = f.env || {};
  set(26, fe.attack, 'filter attack'); set(27, fe.decay, 'filter decay'); set(28, fe.sustain, 'filter sustain'); set(29, fe.release, 'filter release');
  const a = c.amp || {};
  set(35, a.level, 'level');
  const ae = a.env || {};
  set(36, ae.attack, 'amp attack'); set(37, ae.decay, 'amp decay'); set(38, ae.sustain, 'amp sustain'); set(39, ae.release, 'amp release');
  const v = c.voice || {};
  if (v.mode) { BY_KEY.get('p34').set(d, v.mode === 'unison' ? 1 : 0); r.mapped.push('voice mode'); if (v.mode === 'mono' || v.mode === 'legato') r.approximated.push(`${v.mode} -> poly (unison stacks six voices)`); }
  if (v.portamento) set(8, v.portamento.on === false ? 0 : v.portamento.time, 'glide');
  const [l] = c.lfo || [];
  if (l) { set(10, l.rate, 'LFO rate'); if (l.wave) { const sq = /square|pulse/.test(l.wave); BY_KEY.get('p13').set(d, sq ? 1 : 0); } }
  if (c.effects && Object.values(c.effects).some((x) => x?.level)) r.dropped.push('effects (only a chorus switch on the panel, not in the program)');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the sequences (Sequences page)
/** What the Sequences page uses (sequential-multi-trak-sequences.js holds the format). */
export const MULTITRAK_SEQUENCES = {
  model: 'Multi-Trak', count: 4, capacity: END - DATA, usedLabel: 'Bytes used', lowNote: 35, highNote: 98, ppq: 24, beatTicks: 24, tracks: 6, stacks: 0, settleMs: 1500,
  request: () => requestFrame(0x7f), isReply: (raw) => isBlock(raw, 0x7f), memoryOf: (raw) => decodeData(raw), frameOf: (mem) => dataFrame(0x7f, mem),
  parse: parseMultiTrak, build: buildMultiTrak, assign: assignTracks, tickMsOf: clockMs,
  importTickMs: (bpm) => 60000 / (bpm * 24), importSpeed: () => DEFAULT_SPEED,
  speedText: (s) => `setting ${s} (as the unit saved it)`,
  empty: () => buildMultiTrak({ sequences: [] }),
  used: usedBytes,
  note: 'Four sequences share 6560 bytes (a note takes 4 to 6). Each note keeps its voice, velocity (16 levels) and length; times are clock ticks, 24 a beat, shown at 120 BPM (the unit plays them at its own clock or MIDI clock). Each voice plays its program at its volume (Off: the voice is not used). Sequence 1 is sent selected.',
};

// ------------------------------------------------------------------ demo mode
function simulate() {
  const st = { slots: Array.from({ length: 100 }, (_, i) => { const d = initProgram(); setField(d, 13, (i * 9) % 128); return d; }), stacks: new Uint8Array(120), sequences: buildMultiTrak({ sequences: [] }) };
  return {
    state: st,
    handle(b) {
      if (b[0] !== 0xf0 || b[1] !== 0x01) return null;
      if (b.length === 5 && b[2] === 0x00) {
        const pp = b[3];
        if (pp < 100) return [programFrame(st.slots[pp], pp)];
        if (pp === 0x64) return [dataFrame(0x64, [...st.slots.flatMap((s) => Array.from(s)), ...st.stacks])];
        if (pp === 0x78) return [dataFrame(0x78, st.stacks)];
        if (pp === 0x7f) return [dataFrame(0x7f, st.sequences)];
        return null;
      }
      if (isProgram(b)) { const { pp, data } = decodeProgram(b); st.slots[pp] = data; }
      if (isBlock(b, 0x78)) st.stacks = decodeData(b);
      if (isBlock(b, 0x7f)) st.sequences = decodeData(b);
      return null;
    },
  };
}

const LAYOUT = ['Oscillator', 'Waves', 'LFO', 'Osc Envelope', 'Filter', 'Filter Envelope', 'Velocity', 'Amp Envelope', 'Voice'].map((group) => ({ group }));
const pp2 = (i) => String(i).padStart(2, '0');

export default {
  simulate,
  unitSetup: [
    { name: 'MIDI mode', value: '1, 3 or 4', where: 'Hold MIDI MODE and {turn} turn PARAMETER VALUE', need: 'everything: MIDI is off in mode 0.', required: true },
  ],
  coverage: 'Edits the Multi-Trak programs (all 40 parameters), the ten stacks and splits and the four sequences (MIDI files in and out). Reads and stores the 100 programs. Sets the MIDI mode and a program per voice. Checked with its own OS 2.2 in an emulator, not on hardware.',
  sysex: { manufacturer: [0x01], deviceIdDefault: 0 },
  minGap: 20,
  // Measure speed (generic/speedtest.js): its writes go to memory only, so the test writes program 99 (the slot Send
  // uses), kept first and put back
  speedTest: { slot: { object: 'program', bank: 0, index: 99, label: 'Program 99' } },
  recognise: (raw) => isOurs(raw) && (raw[3] < 100 || raw[3] in BLOCKS),
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x01 && raw.length >= 4 && [0x00, 0x09, 0x7b, 0x7e].includes(raw[2]),
  isRequest: (raw) => raw?.length === 5 && raw[0] === 0xf0 && raw[1] === 0x01 && raw[2] === 0x00,
  deviceIds: ['sequential-multitrak'],
  sequences: MULTITRAK_SEQUENCES,
  // the Sequences page (sequential-sequences-view.js, loaded when opened)
  pages: [{
    key: 'sequences', label: 'Sequences', icon: '♫',
    view: (root, g) => {
      let v = null;
      import('./sequential-sequences-view.js').then((m) => { v = m.sequencesView(root, g, MULTITRAK_SEQUENCES); }).catch((err) => g.error(err, 'Sequences page'));
      return { destroy: () => v?.destroy?.() };
    },
  }],
  describe: (raw) => {
    if (raw?.[0] !== 0xf0 || raw[1] !== 0x01) return null;
    if (raw.length === 5 && raw[2] === 0x00) return `Multi-Trak request: ${raw[3] < 100 ? `program ${pp2(raw[3])}` : BLOCKS[raw[3]]?.[0] ?? raw[3]}`;
    if (isProgram(raw)) return `Multi-Trak program ${pp2(raw[3])}`;
    if (isOurs(raw) && BLOCKS[raw[3]]) return `Multi-Trak ${BLOCKS[raw[3]][0].toLowerCase()}`;
    return null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isProgram(m)) { const { pp, data } = decodeProgram(m); return [{ key: String(i), label: `Program ${pp2(pp)}`, name: '', object: 'program', data, msgs: [m] }]; }
    if (isBlock(m, 0x78)) return [{ key: String(i), label: 'Stacks and splits', name: '', object: 'stacks', data: decodeData(m), msgs: [m] }];
    if (isOurs(m) && BLOCKS[m[3]]) return [{ key: String(i), label: BLOCKS[m[3]][0], name: '', msgs: [m] }];
    return [];
  }),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, layout: LAYOUT,
      name: () => '',
      notLive: true,
      warning: () => 'The Multi-Trak takes no parameter changes over MIDI: Store a program (or Send, which writes program 99) and select it to hear it. MIDI must be on (MIDI mode 1, 3 or 4 on the panel).',
      groupInfo: { Waves: { note: 'One oscillator: saw, triangle and square can sound together.' }, LFO: { note: 'B2 and B3 are one switch: triangle or square.' } },
      sendAll: { memory: true, label: 'Send (writes program 99 and selects it)', build: (data, ctx) => [programFrame(data, 99), [0xc0 | ((ctx?.channel ?? 0) & 15), 99]] },
      toSyx: (data) => programFrame(data, 99),
      fromSyx: (msgs) => { for (const m of msgs) if (isProgram(m)) return decodeProgram(m).data; return null; },
      slots: {
        label: 'Programs', banks: [[0, 'Programs']], count: 100, slotLabel: (b, i) => pp2(i), needs: 'reply',
        fetch: (api, b, i) => api.request(requestFrame(i), (raw) => isProgram(raw) && raw[3] === i, (raw) => decodeProgram(raw).data),
        store: (b, i, ctx, data) => programFrame(data, i),
        recall: (b, i, ctx) => [0xc0 | ((ctx?.channel ?? 0) & 15), i],
        writable: () => true,
        scannable: () => false, // programs have no names: no Read names
        note: () => 'Edit reads a program; Store writes the editor\'s program into the slot (selecting it plays it). Programs have no names.',
      },
      toCommon, fromCommon,
    },
    voicesObject('Multi-Trak', 1),
    stacksObject({ requestFrame, dataFrame, isBlock, decodeData }),
  ],
  requests: [
    { label: 'All programs and stacks', bytes: () => requestFrame(0x64), needs: 'reply' },
    { label: 'All sequences', bytes: () => requestFrame(0x7f), needs: 'reply' },
  ],
  fullDump: [
    ...Array.from({ length: 100 }, (_, i) => ({ label: `Program ${pp2(i)}`, bytes: () => requestFrame(i), expect: 1, timeout: 3000, seconds: 0.1,
      accept: (raw) => isProgram(raw) && raw[3] === i, entry: 'Programs' })),
    { label: 'Stacks', bytes: () => requestFrame(0x78), expect: 1, timeout: 3000, seconds: 0.2, accept: (raw) => isBlock(raw, 0x78) },
    { label: 'All sequences', bytes: () => requestFrame(0x7f), expect: 1, timeout: 15000, seconds: 5, accept: (raw) => isBlock(raw, 0x7f) },
  ],
};

export const _test = { P, BY_KEY, START, simulate };
