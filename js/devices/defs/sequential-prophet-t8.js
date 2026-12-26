// Sequential Circuits Prophet-T8 (1983): eight analog voices (two oscillators, the Prophet filter, two envelopes with a
// second release), a 76-key velocity and pressure keyboard, split / double / unison, a sequencer; 128 programs (left
// L11-L88 = 0-63, right R11-R88 = 64-127), each linked to a program of the other side.
// From the 3.6 ROMs (z:/firmwares/Sequential/SCI Prophet T8 v3.6.zip: MAIN, a Z80 image; MSB / LSB, the Z8002 "Final" processor;
// re/sequential/prophet-t8) and Sequential's "Prophet-T8 MIDI Implementation" (document MIDI-9, 1983: the program bit
// map); docs/devices/sequential-prophet-t8.md.
//
// - SysEx (the Z80's parser 0x1525, sender 0x15A0): `F0 01 00 pp F7` asks for program pp (0-127), the T8 answers
//   `F0 01 03 pp <32 bytes, each as its low nibble then its high nibble> F7`; the same message stores program pp
//   (32 bytes at 0x2000 + 32 pp, 0x4000 for 64-127: 0x1615). `F0 01 07 nn <4 nibbles> F7` sets entry nn of the
//   temperament (below); `F0 01 7F F7` clears two flags (0x6133 bits 6 / 7).
// - The temperament: 12 signed words, one per pitch class (C = 0 ... B = 11), in 1/128 semitone; the Z80 (0x153B)
//   stores the nibbles, least significant first, at 0xE5A0 + 2 nn, the Final processor (Z8002) reads them at C5A0
//   when a key starts a voice and adds them to the oscillator CVs (tools/sequential/z8000_dis.mjs, check_t8.mjs).
// - A program: 32 bytes; bit 7 of each a switch, bits 0-4 / 0-5 / 0-6 a knob; the split key, program volume and link
//   program are spread over bit 6 of several bytes (MIDI-9).
// - No parameter changes over MIDI: a program is heard after it is stored and selected. Program changes are taken
//   only after RECORD + 1 on the panel (off at power-up).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { pitchFields, semisOf } from './dsi-common.js';

export const PROGRAM_SIZE = 32;
const OFF_ON = [[0, 'Off'], [1, 'On']];

// [byte, key, label, group, width (knob bits), help, centre of a bipolar knob (the value the OS turns into 0 in the
// table it expands for the Final processor, read in the emulator: tools/sequential/check_t8.mjs)]
const KNOBS = [
  [0x08, 'freqA', 'Frequency', 'Oscillator A', 6, '1-semitone steps over four octaves (the manual).'],
  [0x09, 'pwA', 'Pulse Width', 'Oscillator A', 7],
  [0x0b, 'freqB', 'Frequency', 'Oscillator B', 6, '1-semitone steps over four octaves (the manual).'],
  [0x0d, 'fineB', 'Fine', 'Oscillator B', 7],
  [0x0c, 'pwB', 'Pulse Width', 'Oscillator B', 7],
  [0x03, 'mixA', 'Osc A', 'Mixer', 6],
  [0x02, 'mixB', 'Osc B', 'Mixer', 6],
  [0x01, 'noise', 'Noise', 'Mixer', 6],
  [0x0e, 'cutoff', 'Cutoff', 'Filter', 7],
  [0x00, 'resonance', 'Resonance', 'Filter', 7],
  [0x14, 'filtEnvAmt', 'Envelope Amount', 'Filter', 7],
  [0x0f, 'filtKbd', 'Keyboard Amount', 'Filter', 7],
  [0x13, 'filtAtk', 'Attack', 'Filter Envelope', 5],
  [0x12, 'filtDec', 'Decay', 'Filter Envelope', 5],
  [0x11, 'filtSus', 'Sustain', 'Filter Envelope', 7],
  [0x10, 'filtRel', 'Release', 'Filter Envelope', 5],
  [0x1e, 'filtRel2', 'Second Release', 'Filter Envelope', 5, 'The release time the SECOND RELEASE switch or footswitch selects.'],
  [0x1c, 'ampAtk', 'Attack', 'Amplifier Envelope', 5],
  [0x1b, 'ampDec', 'Decay', 'Amplifier Envelope', 5],
  [0x1a, 'ampSus', 'Sustain', 'Amplifier Envelope', 7],
  [0x19, 'ampRel', 'Release', 'Amplifier Envelope', 5],
  [0x1f, 'ampRel2', 'Second Release', 'Amplifier Envelope', 5, 'The release time the SECOND RELEASE switch or footswitch selects.'],
  [0x18, 'velRate', 'Atk/Dec Env Rate', 'Velocity', 6, 'Key-down velocity on the attack and decay rates of both envelopes.'],
  [0x15, 'velRel', 'Rel Env Rate', 'Velocity', 6, 'Key-release velocity on the release rates of both envelopes.'],
  [0x16, 'velFilt', 'Filter Env Peak', 'Velocity', 6, 'Velocity on the filter envelope\'s depth; bipolar, 0 in the middle (the OS hands the Final processor 2 v - 64).', 32],
  [0x17, 'velAmp', 'Amp Env Peak', 'Velocity', 6, 'Velocity on the amplifier envelope\'s depth; bipolar, 0 in the middle (the OS hands the Final processor 2 v - 64).', 32],
  [0x06, 'lfoFreq', 'Frequency', 'LFO-Mod', 5, '0.005 to 40 Hz (the manual).'],
  [0x0a, 'lfoAmt', 'Initial Amount', 'LFO-Mod', 7],
  [0x07, 'pmFilt', 'Filter Env', 'Poly-Mod', 7, 'Bipolar, 0 in the middle (the OS hands the Final processor v - 64; the manual: it can be set negative).', 64],
  [0x04, 'pmOscB', 'Osc B', 'Poly-Mod', 6],
  [0x05, 'prAmt', 'Amount', 'Pressure-Mod', 7, 'Bipolar, 0 in the middle (the OS hands the Final processor (v - 64) / 2; the manual: rotated negative it moves the destinations down).', 64],
  [0x1d, 'glide', 'Glide', 'Keyboard', 5],
];
const SWITCHES = [
  [0x0c, 'sawA', 'Sawtooth', 'Oscillator A'], [0x0b, 'triA', 'Triangle', 'Oscillator A'], [0x15, 'pulseA', 'Pulse', 'Oscillator A'], [0x0d, 'sync', 'Sync', 'Oscillator A'],
  [0x16, 'sawB', 'Sawtooth', 'Oscillator B'], [0x1a, 'triB', 'Triangle', 'Oscillator B'], [0x19, 'pulseB', 'Pulse', 'Oscillator B'], [0x18, 'loB', 'Lo Freq', 'Oscillator B'], [0x17, 'kbdB', 'Keyboard', 'Oscillator B'],
  [0x1b, 'adr', 'ADR', 'Amplifier Envelope', 'No sustain: after the decay the envelopes go to their release, the key held or not.'],
  [0x14, 'lfoSaw', 'Sawtooth', 'LFO-Mod'], [0x13, 'lfoTri', 'Triangle', 'LFO-Mod'], [0x12, 'lfoSquare', 'Square', 'LFO-Mod'],
  [0x11, 'lfoFreqA', 'Freq A', 'LFO-Mod'], [0x10, 'lfoFreqB', 'Freq B', 'LFO-Mod'], [0x0f, 'lfoPw', 'PW A-B', 'LFO-Mod'], [0x0e, 'lfoFilt', 'Filter', 'LFO-Mod'],
  [0x07, 'wheel', 'Mod Wheel', 'LFO-Mod', 'The mod wheel adds to the LFO-Mod amount (MIDI-9: ENA WHEEL).'],
  [0x0a, 'pmFreqA', 'Freq A', 'Poly-Mod'], [0x09, 'pmPwA', 'PW A', 'Poly-Mod'], [0x08, 'pmFiltDest', 'Filter', 'Poly-Mod'],
  [0x06, 'prFreqA', 'Freq A', 'Pressure-Mod'], [0x05, 'prFreqB', 'Freq B', 'Pressure-Mod'], [0x04, 'prPw', 'PW', 'Pressure-Mod'], [0x03, 'prFilt', 'Filter', 'Pressure-Mod'],
  [0x02, 'prAmp', 'Amp', 'Pressure-Mod'], [0x01, 'prLfoAmt', 'LFO Amount', 'Pressure-Mod'], [0x00, 'prLfoFreq', 'LFO Freq', 'Pressure-Mod'],
  [0x1e, 'single', 'Single', 'Keyboard'], [0x1c, 'double', 'Double', 'Keyboard'], [0x1d, 'split', 'Split', 'Keyboard'], [0x1f, 'unison', 'Unison', 'Keyboard'],
];
// values spread over bit 6 of several bytes, most significant first (MIDI-9: S7-S0, P3-P0, L5-L0)
export const SPREAD = {
  splitKey: [0x01, 0x02, 0x03, 0x06, 0x08, 0x0b, 0x10, 0x12],
  progVolume: [0x15, 0x16, 0x17, 0x18],
  link: [0x19, 0x1b, 0x1c, 0x1d, 0x1e, 0x1f],
};
const getSpread = (d, bytes) => bytes.reduce((v, b) => (v << 1) | ((d[b] >> 6) & 1), 0);
function setSpread(d, bytes, v) { bytes.forEach((b, i) => { const bit = (v >> (bytes.length - 1 - i)) & 1; d[b] = (d[b] & ~0x40) | (bit << 6); }); }

// the 76 keys as the T8 numbers them (0-75 = MIDI notes 33-108; C3 = 60)
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const KEYS = Array.from({ length: 76 }, (_, k) => [k, `${NOTE[(k + 33) % 12]}${Math.floor((k + 33) / 12) - 2}`]);
export const progName = (pp) => `${pp < 64 ? 'L' : 'R'}${((pp & 63) >> 3) + 1}${(pp & 7) + 1}`;
const PROGRAMS64 = Array.from({ length: 64 }, (_, i) => [i, `${(i >> 3) + 1}${(i & 7) + 1}`]);

export const PARAMS = [
  ...KNOBS.map(([b, key, label, group, w, help, centre]) => ({ key, label, group, number: b, offset: b, size: 1, min: 0, max: (1 << w) - 1, control: 'knob', ...(help ? { help } : {}),
    ...(centre ? { centre, format: (v) => (v === centre ? '0' : v > centre ? `+${v - centre}` : String(v - centre)) } : {}),
    get: (d) => d[b] & ((1 << w) - 1), set: (d, v) => { d[b] = (d[b] & ~((1 << w) - 1)) | (v & ((1 << w) - 1)); } })),
  ...SWITCHES.map(([b, key, label, group, help]) => ({ key, label, group, number: 0x100 + b, offset: b, size: 1, options: OFF_ON, control: 'switch', ...(help ? { help } : {}),
    get: (d) => (d[b] >> 7) & 1, set: (d, v) => { d[b] = (d[b] & 0x7f) | ((v ? 1 : 0) << 7); } })),
  { key: 'splitKey', label: 'Split Key', group: 'Keyboard', number: 0x200, offset: 1, size: 18, options: KEYS,
    help: 'The key the split starts at: the T8\'s key number 0-75, MIDI note - 33 (its MIDI in subtracts 33, 0x1483; its MIDI out adds 33, 0x0C3A). Bit 6 of eight bytes (MIDI-9 S7-S0).', get: (d) => getSpread(d, SPREAD.splitKey), set: (d, v) => setSpread(d, SPREAD.splitKey, v) },
  { key: 'progVolume', label: 'Program Volume', group: 'Keyboard', number: 0x201, offset: 0x15, size: 4, min: 0, max: 15, control: 'knob',
    help: 'Bit 6 of four bytes (MIDI-9 P3-P0).', get: (d) => getSpread(d, SPREAD.progVolume), set: (d, v) => setSpread(d, SPREAD.progVolume, v) },
  { key: 'link', label: 'Link Program', group: 'Keyboard', number: 0x202, offset: 0x19, size: 7, options: PROGRAMS64,
    help: 'The program of the other side that LINK selects with this one (bit 6 of six bytes: MIDI-9 L5-L0).', get: (d) => getSpread(d, SPREAD.link), set: (d, v) => setSpread(d, SPREAD.link, v) },
];
const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));

// ------------------------------------------------------------------ messages
export const requestFrame = (pp) => [0xf0, 0x01, 0x00, pp & 0x7f, 0xf7];
/** `F0 01 03 pp <each byte as its low nibble, then its high nibble> F7`. */
export const programFrame = (d, pp) => [0xf0, 0x01, 0x03, pp & 0x7f, ...Array.from(d.subarray ? d.subarray(0, PROGRAM_SIZE) : d.slice(0, PROGRAM_SIZE)).flatMap((x) => [x & 15, x >> 4]), 0xf7];
export const isProgram = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x01 && raw[2] === 0x03 && raw.length === 5 + 2 * PROGRAM_SIZE && raw[raw.length - 1] === 0xf7;
export function decodeProgram(raw) {
  if (!isProgram(raw)) throw new Error('Not a Prophet-T8 program message.');
  const d = new Uint8Array(PROGRAM_SIZE);
  for (let k = 0; k < PROGRAM_SIZE; k++) d[k] = (raw[4 + 2 * k] & 15) | ((raw[5 + 2 * k] & 15) << 4);
  return { pp: raw[3], data: d };
}

/** A plain program: oscillator A sawtooth at the key's own pitch (frequency 0, fine 0), filter open, the amplifier envelope held, single mode, full volume. */
export function initProgram() {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (const [k, v] of [['sawA', 1], ['mixA', 63], ['cutoff', 127], ['ampSus', 127], ['filtSus', 127], ['single', 1], ['progVolume', 15], ['pwA', 64], ['pwB', 64]]) BY_KEY.get(k).set(d, v);
  return d;
}

// ------------------------------------------------------------------ translator (family "sequential-prophet-t8")
const FAMILY = 'sequential-prophet-t8';
const FINE_B = 1 / 64; // oscillator B's fine tune: half steps a step, upwards (2 CV steps of 128 a half step, from the Final processor)
const u = (n, max) => Math.round((n / max) * 1000) / 1000;
function toCommon(d) {
  const g = (k) => BY_KEY.get(k).get(d);
  const env = (a, dec, s, r) => ({ attack: u(g(a), 31), decay: u(g(dec), 31), sustain: u(g(s), 127), release: u(g(r), 31) });
  const osc = [];
  for (const [side, saw, tri, pulse, pw, mix] of [['A', 'sawA', 'triA', 'pulseA', 'pwA', 'mixA'], ['B', 'sawB', 'triB', 'pulseB', 'pwB', 'mixB']]) {
    const level = u(g(mix), 63), pitch = pitchFields(Math.min(48, g(`freq${side}`)) + (side === 'B' ? g('fineB') * FINE_B : 0)); // 0: a key plays its own pitch (the manual's concert tuning)
    if (g(saw)) osc.push({ wave: 'saw', ...pitch, level, osc: side });
    if (g(tri)) osc.push({ wave: 'triangle', ...pitch, level, osc: side });
    if (g(pulse)) osc.push({ wave: 'pulse', ...pitch, pulseWidth: u(g(pw), 127), level, osc: side });
  }
  if (g('noise')) osc.push({ wave: 'noise', level: u(g('noise'), 63) });
  const lfoWave = g('lfoSquare') ? 'square' : g('lfoSaw') ? 'saw' : 'triangle';
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: g('unison') ? 'unison' : 'poly', portamento: { on: g('glide') > 0, time: u(g('glide'), 31) } },
    osc, ...(g('sync') ? { pitch: { sync: true } } : {}),
    filter: { type: 'lpf', slope: 24, cutoff: u(g('cutoff'), 127), resonance: u(g('resonance'), 127), keyTrack: u(g('filtKbd'), 127), envDepth: u(g('filtEnvAmt'), 127), env: env('filtAtk', 'filtDec', 'filtSus', 'filtRel') },
    amp: { level: u(g('progVolume'), 15), env: env('ampAtk', 'ampDec', 'ampSus', 'ampRel') },
    lfo: [{ wave: lfoWave, rate: u(g('lfoFreq'), 31) }],
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  const set = (k, v01, what) => { if (!Number.isFinite(v01)) return; const p = BY_KEY.get(k); p.set(d, Math.max(0, Math.min(p.max, Math.round(v01 * p.max)))); if (what) r.mapped.push(what); };
  const on = (k, v) => BY_KEY.get(k).set(d, v ? 1 : 0);
  let low = false;
  const oscs = (c.osc || []).filter((o) => o && o.on !== false && o.wave !== 'noise');
  const sides = [oscs.filter((o, i) => (o.osc ?? (i === 0 ? 'A' : 'B')) === 'A'), oscs.filter((o, i) => (o.osc ?? (i === 0 ? 'A' : 'B')) !== 'A')];
  [['A', 'sawA', 'triA', 'pulseA', 'pwA', 'mixA'], ['B', 'sawB', 'triB', 'pulseB', 'pwB', 'mixB']].forEach(([side, saw, tri, pulse, pw, mix], n) => {
    const list = sides[n];
    const waves = new Set(list.map((o) => o.wave));
    on(saw, waves.has('saw') || waves.has('supersaw')); on(tri, waves.has('triangle') || waves.has('sine')); on(pulse, waves.has('pulse') || waves.has('square'));
    const p = list.find((o) => o.wave === 'pulse' || o.wave === 'square');
    if (p?.pulseWidth != null) set(pw, p.pulseWidth);
    const semis = list.map(semisOf).find((v) => v != null);
    if (semis != null) { // B has a fine tune, A half steps only
      const step = side === 'B' ? FINE_B : 1, steps = Math.max(0, Math.min(49 / step - 1, Math.round(semis / step)));
      BY_KEY.get(`freq${side}`).set(d, Math.floor(steps * step));
      if (side === 'B') BY_KEY.get('fineB').set(d, steps % (1 / step));
      else if (Math.abs(semis - Math.round(semis)) > 0.02) r.approximated.push('fine tune of oscillator A (half steps only)');
      if (semis < 0) low = true;
    }
    set(mix, list.length ? Math.max(...list.map((o) => o.level ?? 1)) : 0, list.length ? `oscillator ${side}` : null);
  });
  if (low) r.approximated.push('pitch below the key (the T8 starts at the key\'s own pitch)');
  const noise = (c.osc || []).find((o) => o?.wave === 'noise');
  set('noise', noise ? noise.level ?? 1 : 0, noise ? 'noise' : null);
  if (c.pitch?.sync != null) { on('sync', c.pitch.sync); r.mapped.push('sync'); }
  const f = c.filter || {};
  if (f.type && f.type !== 'lpf') r.approximated.push(`${f.type} filter -> the low-pass`);
  set('cutoff', f.cutoff, 'cutoff'); set('resonance', f.resonance, 'resonance');
  if (f.keyTrack != null) set('filtKbd', Math.max(0, Math.min(1, f.keyTrack)), 'key tracking');
  if (f.envDepth != null) set('filtEnvAmt', Math.max(0, Math.min(1, f.envDepth)), 'filter envelope depth');
  const fe = f.env || {};
  set('filtAtk', fe.attack, 'filter attack'); set('filtDec', fe.decay, 'filter decay'); set('filtSus', fe.sustain, 'filter sustain'); set('filtRel', fe.release, 'filter release');
  const a = c.amp || {};
  set('progVolume', a.level, 'level');
  const ae = a.env || {};
  set('ampAtk', ae.attack, 'amp attack'); set('ampDec', ae.decay, 'amp decay'); set('ampSus', ae.sustain, 'amp sustain'); set('ampRel', ae.release, 'amp release');
  const v = c.voice || {};
  if (v.mode) { on('unison', v.mode === 'unison'); r.mapped.push('voice mode'); }
  if (v.portamento) set('glide', v.portamento.on === false ? 0 : v.portamento.time, 'glide');
  const [l] = c.lfo || [];
  if (l) { set('lfoFreq', l.rate, 'LFO rate'); if (l.wave) { on('lfoSquare', /square|pulse/.test(l.wave)); on('lfoSaw', /saw|ramp/.test(l.wave)); on('lfoTri', /tri|sine/.test(l.wave)); } }
  if (c.effects && Object.values(c.effects).some((x) => x?.level)) r.dropped.push('effects (none on the T8)');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ temperament (F0 01 07 nn + 4 nibbles)
// From the 3.6 ROMs, run in the board model (tools/sequential/t8_board.mjs, check_t8.mjs "temperament"):
// - The Z80 (SysEx 0x153B) takes nn and four nibbles, least significant first, and stores the two bytes at
//   0xE5A0 + 2 nn (low byte first; only the address's low byte is added to, so nn 48-127 wrap to 0xE500-0xE59F).
// - The Final processor (Z8002; its code at 0x0182-0x01AC and 0x01D4-0x01EA) reads the word at C5A0 + 2 s (its side
//   of the common RAM; EXB puts the Z80's byte order right) when a key starts a voice, s = (key + 9) mod 12 with key
//   0 = A (MIDI note 33): s is the pitch class, C = 0 ... B = 11. It adds the word to the voice's oscillator A CV
//   and, when Osc B's Keyboard switch is on, to oscillator B's. Those CVs rise 128 a semitone (key << 7, the
//   frequency knobs << 7; the 14-bit DAC), so the unit is 1/128 semitone (0.78 cents); the sum is held to the
//   DAC's 0-3FFF, so beyond +-16383 every note is at a limit. The filter's keyboard tracking does not use it.
// - Entries 0-11 only: 12-47 land in RAM neither processor reads (0xE5B8-0xE5FF), 48-127 in the oscillator tuning
//   tables of voices 6-8 (0xE500-0xE59F) until the next TUNE. The editor sends 0-11.
// - The Final processor clears it at power-on (C000-C7FF): equal temperament. The T8 has no request or dump of it.
export const TEMPERAMENT_SIZE = 24;
export const PITCH_CLASSES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const TEMP_LIMIT = 16383;
export const STEPS_PER_CENT = 128 / 100;
/** `F0 01 07 nn <the 16-bit value as 4 nibbles, least significant first> F7`. */
export const temperamentFrame = (n, v) => [0xf0, 0x01, 0x07, n & 0x7f, v & 15, (v >> 4) & 15, (v >> 8) & 15, (v >> 12) & 15, 0xf7];
export const isTemperament = (raw) => raw?.length === 9 && raw[0] === 0xf0 && raw[1] === 0x01 && raw[2] === 0x07 && raw[3] < 12 && raw[8] === 0xf7;
export function decodeTemperament(raw) {
  const w = (raw[4] & 15) | ((raw[5] & 15) << 4) | ((raw[6] & 15) << 8) | ((raw[7] & 15) << 12);
  return { n: raw[3], value: w & 0x8000 ? w - 0x10000 : w };
}
const tempGet = (d, n) => { const w = d[2 * n] | (d[2 * n + 1] << 8); return w & 0x8000 ? w - 0x10000 : w; };
const tempSet = (d, n, v) => { d[2 * n] = v & 0xff; d[2 * n + 1] = (v >> 8) & 0xff; };
const centsText = (v) => `${v > 0 ? '+' : ''}${((v * 100) / 128).toFixed(1)} cents`;
export const TEMP_PARAMS = PITCH_CLASSES.map((name, n) => ({
  key: `t${n}`, label: name, group: 'Temperament', number: 0x300 + n, offset: 2 * n, size: 2, littleEndian: true, signed: true,
  min: -TEMP_LIMIT, max: TEMP_LIMIT, control: 'number', format: centsText, send: (v) => temperamentFrame(n, v),
  help: `Every ${name} on the keyboard, in 1/128 of a semitone (128 = one semitone up, -64 = a quarter tone down).`,
}));
/** Temperaments as cents from equal temperament, C to B (editor presets, not in the T8). */
const PRESETS = [
  ['Equal', 'Equal temperament: all 0, as the T8 starts', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  ['Just (C)', '5-limit just intonation on C', [0, 11.73, 3.91, 15.64, -13.69, -1.96, -9.78, 1.96, 13.69, -15.64, 17.6, -11.73]],
  ['Pythagorean (C)', 'Pure fifths from E flat to G sharp', [0, 13.69, 3.91, -5.87, 7.82, -1.96, 11.73, 1.96, 15.64, 5.87, -3.91, 9.78]],
  ['Meantone (C)', 'Quarter-comma meantone, E flat to G sharp', [0, -23.95, -6.84, 10.26, -13.69, 3.42, -20.53, -3.42, -27.37, -10.26, 6.84, -17.11]],
  ['Werckmeister III', 'Werckmeister III (1691)', [0, -9.78, -7.82, -5.87, -9.78, -1.96, -11.73, -3.91, -7.82, -11.73, -3.91, -7.82]],
];
export function temperamentFromCents(cents) {
  const d = new Uint8Array(TEMPERAMENT_SIZE);
  cents.forEach((c, n) => tempSet(d, n, Math.max(-TEMP_LIMIT, Math.min(TEMP_LIMIT, Math.round(c * STEPS_PER_CENT)))));
  return d;
}
const temperamentFrames = (d) => PITCH_CLASSES.map((_, n) => temperamentFrame(n, tempGet(d, n)));
function temperamentFromMsgs(msgs) {
  const own = msgs.filter(isTemperament);
  if (!own.length) return null;
  const d = new Uint8Array(TEMPERAMENT_SIZE);
  for (const m of own) { const { n, value } = decodeTemperament(m); tempSet(d, n, value); }
  return d;
}
// Head Library: a temperament is shared as each key's pitch in cents above C-2 (kind 'tuning', as the Yamaha micro
// tunings): MIDI note n at 100 n + its pitch class's cents.
const TFAMILY = 'sequential-prophet-t8';
function temperamentToCommon(d) {
  const cents = Array.from({ length: 128 }, (_, n) => Math.round((n * 100 + (tempGet(d, n % 12) * 100) / 128) * 100) / 100);
  return { model: COMMON_MODEL, kind: 'tuning', cents, extra: { family: TFAMILY, model: TFAMILY, temperament: toBase64(d), match: hashBytes(d) } };
}
function temperamentFromCommon(c) {
  const r = emptyReport();
  if (c?.extra?.family === TFAMILY && c.extra.temperament) { r.mapped.push('the whole temperament (same family)'); return { data: fromBase64(c.extra.temperament).slice(0, TEMPERAMENT_SIZE), report: r }; }
  if (Array.isArray(c?.cents) && c.cents.length >= 72) {
    // the T8 repeats one octave: the source's octave from C3 (MIDI notes 60-71)
    const d = temperamentFromCents(PITCH_CLASSES.map((_, k) => (Number.isFinite(c.cents[60 + k]) ? c.cents[60 + k] - (60 + k) * 100 : 0)));
    r.approximated.push('each note of the octave from C3, repeated over the keyboard, to the nearest 1/128 semitone');
    return { data: d, report: tidy(r) };
  }
  r.dropped.push('no tuning in the source: equal temperament');
  return { data: new Uint8Array(TEMPERAMENT_SIZE), report: r };
}

// ------------------------------------------------------------------ demo mode
function simulate() {
  const st = { slots: Array.from({ length: 128 }, (_, i) => { const d = initProgram(); BY_KEY.get('cutoff').set(d, (i * 9) % 128); return d; }), temperament: new Uint8Array(TEMPERAMENT_SIZE) };
  return {
    state: st,
    handle(b) {
      if (b[0] !== 0xf0 || b[1] !== 0x01) return null;
      if (b.length === 5 && b[2] === 0x00) return [programFrame(st.slots[b[3] & 127], b[3] & 127)];
      if (isProgram(b)) { const { pp, data } = decodeProgram(b); st.slots[pp] = data; return []; } // taken, no answer
      if (isTemperament(b)) { const { n, value } = decodeTemperament(b); tempSet(st.temperament, n, value); return []; }
      return null;
    },
  };
}

const LAYOUT = ['Oscillator A', 'Oscillator B', 'Mixer', 'Filter', 'Filter Envelope', 'Amplifier Envelope', 'Velocity', 'LFO-Mod', 'Poly-Mod', 'Pressure-Mod', 'Keyboard'].map((group) => ({ group }));

export default {
  simulate,
  unitSetup: [
    { name: 'MIDI program changes', value: 'on', where: 'RECORD + 1', need: 'Play.', more: 'The T8 turns them off at every power-on.' },
  ],
  coverage: 'Edits the Prophet-T8 programs (every knob and switch, split key, program volume and link) and the temperament. Reads and stores the 128 programs (L11-R88). Checked with its own OS 3.6 in emulators, not on hardware.',
  sysex: { manufacturer: [0x01], deviceIdDefault: 0 },
  minGap: 20,
  // Measure speed (generic/speedtest.js): its writes go to memory only, so the test writes R88 (the program Send uses),
  // kept first and put back
  speedTest: { slot: { object: 'program', bank: 1, index: 63 } },
  recognise: (raw) => isProgram(raw) || isTemperament(raw),
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x01 && raw.length >= 4 && [0x00, 0x03, 0x07, 0x7f].includes(raw[2]),
  isRequest: (raw) => raw?.length === 5 && raw[0] === 0xf0 && raw[1] === 0x01 && raw[2] === 0x00,
  deviceIds: ['sequential-prophett8'],
  describe: (raw) => {
    if (raw?.[0] !== 0xf0 || raw[1] !== 0x01) return null;
    if (raw.length === 5 && raw[2] === 0x00) return `Prophet-T8 request: program ${progName(raw[3])}`;
    if (isProgram(raw)) return `Prophet-T8 program ${progName(raw[3])}`;
    if (isTemperament(raw)) { const { n, value } = decodeTemperament(raw); return `Prophet-T8 temperament ${PITCH_CLASSES[n]} ${value} (${centsText(value)})`; }
    if (raw[2] === 0x07) return `Prophet-T8 temperament entry ${raw[3]} (outside C-B)`;
    return null;
  },
  libraryItems: (msgs) => {
    const items = msgs.flatMap((m, i) => {
      if (isProgram(m)) { const { pp, data } = decodeProgram(m); return [{ key: String(i), label: `Program ${progName(pp)}`, name: '', object: 'program', data, msgs: [m] }]; }
      return [];
    });
    const t = temperamentFromMsgs(msgs); // the temperament's messages (one per note of the octave) as one item
    if (t) items.push({ key: 'temperament', label: 'Temperament', name: '', object: 'temperament', data: t, msgs: msgs.filter(isTemperament) });
    return items;
  },
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, layout: LAYOUT,
      name: () => '',
      notLive: true,
      warning: () => 'The T8 takes no parameter changes over MIDI: Store a program (or Send, which writes R88) and select it to hear it. Program changes from MIDI need RECORD + 1 on the panel first (off at power-up).',
      groupInfo: {
        Keyboard: { note: 'Single, Double and Split are the keyboard modes; the split key and link program travel with the program.' },
        'Pressure-Mod': { note: 'The pressure amount and the destinations it moves.' },
      },
      sendAll: { memory: true, label: 'Send (writes R88 and selects it)', build: (data, ctx) => [programFrame(data, 127), [0xc0 | ((ctx?.channel ?? 0) & 15), 127]] },
      toSyx: (data) => programFrame(data, 127),
      fromSyx: (msgs) => { for (const m of msgs) if (isProgram(m)) return decodeProgram(m).data; return null; },
      slots: {
        label: 'Programs', banks: [[0, 'Left (L11-L88)'], [1, 'Right (R11-R88)']], count: 64, slotLabel: (b, i) => progName(64 * b + i), needs: 'reply',
        fetch: (api, b, i) => api.request(requestFrame(64 * b + i), (raw) => isProgram(raw) && raw[3] === 64 * b + i, (raw) => decodeProgram(raw).data),
        store: (b, i, ctx, data) => programFrame(data, 64 * b + i),
        recall: (b, i, ctx) => [0xc0 | ((ctx?.channel ?? 0) & 15), 64 * b + i],
        writable: () => true,
        scannable: () => false, // programs have no names
        note: () => 'Edit reads a program; Store writes the editor\'s program into the slot; Play selects it (with MIDI program changes on: RECORD + 1). Programs have no names.',
      },
      toCommon, fromCommon,
    },
    {
      key: 'temperament', page: 'Temperament', icon: '♯', label: 'Temperament', size: TEMPERAMENT_SIZE, init: () => new Uint8Array(TEMPERAMENT_SIZE), params: TEMP_PARAMS, cols: 4,
      layout: [{ group: 'Temperament', wide: true, rows: [0, 3, 6, 9].map((k) => ({ label: '', keys: TEMP_PARAMS.slice(k, k + 3).map((p) => p.key) })) }],
      name: () => '',
      warning: () => 'The T8 cannot send its temperament back and forgets it when switched off (it starts in equal temperament). Each change is sent as you make it and applies from the next note played.',
      groupInfo: { Temperament: { note: 'The tuning of each note of the octave, in 1/128 of a semitone (about 0.8 cents), the same in every octave. It moves both oscillators (Oscillator B only with its Keyboard switch on).' } },
      sendAll: { memory: true, label: 'Send all 12', title: 'Send every note of the temperament to the T8', build: (d) => temperamentFrames(d) },
      actions: PRESETS.map(([label, title, cents]) => ({ label, title: `${title} (not sent until you press Send all 12)`, run: (api) => api.setData(temperamentFromCents(cents)) })),
      toSyx: (d) => temperamentFrames(d).flat(),
      fromSyx: (msgs) => temperamentFromMsgs(msgs),
      patchKinds: ['temperament', 'microtuning', 'microtune-oct', 'microtune-full'], // the Yamaha micro tunings (kind 'tuning') load into it
      toCommon: temperamentToCommon, fromCommon: temperamentFromCommon,
    },
  ],
  requests: [{ label: 'Program L11', bytes: () => requestFrame(0), needs: 'reply' }],
  fullDump: Array.from({ length: 128 }, (_, i) => ({ label: `Program ${progName(i)}`, bytes: () => requestFrame(i), expect: 1, timeout: 3000, seconds: 0.1,
    accept: (raw) => isProgram(raw) && raw[3] === i, entry: i < 64 ? 'Left programs' : 'Right programs' })),
};

export const _test = { BY_KEY, KNOBS, SWITCHES, PRESETS, simulate, toCommon, fromCommon, temperamentToCommon, temperamentFromCommon, temperamentFromMsgs };
