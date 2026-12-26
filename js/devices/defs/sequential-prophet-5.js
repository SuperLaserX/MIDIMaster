// Sequential Circuits Prophet-5 Rev 3 (1980-84): five-voice analog synthesizer, two oscillators a voice (A with sync,
// B with a low-frequency mode), mixer with noise, 4-pole low-pass, two ADSRs, LFO, Poly-Mod and Wheel-Mod; 40 programs
// (Rev 3.0-3.2) or 120 (Rev 3.3: three files of 40). docs/devices/sequential-prophet-5.md.
//
// - A program is 24 bytes, as the OS keeps it (Rev 3.0 OS V8.1: 0C00 + 24 x program, the edit buffer at 10E0): byte n
//   bits 0-6 = knob n in the order the OS scans them (pot muxes 2, 1, 0: FILT ATTACK ... OSC B FINE), bit 7 = switch n
//   for n = 0-21 (gathered into the program latches U335 / U334 / U333 at 1080-1082 when a program loads, 0x07DD; put
//   back when one is stored, 0x0800); bytes 22-23 bit 7: no switch, no latch output (kept as read).
// - Tape (every Rev 3; sequential-prophet-5-tape.js): the 40 programs (or one bank of 8) as audio, both ways.
// - MIDI (Rev 3.2 / 3.3 with Sequential's MIDI kit, OS 10.x; its OS is not published, so from SCI's MIDI
//   implementation sheet and SysEx description, the factory dumps and Tauntek's 10.6 notes): `F0 01 00 pp` asks for
//   program pp (0-119), the unit answers `F0 01 01 pp <24 bytes as 48 nibbles, low first>` (10.5 without F7; 10.6
//   with); the same message stores program pp. Program change 0-39 (64-103 in Scale mode) selects within the file
//   shown; notes 36-96, pitch bend, 123-127 notes off. No parameter messages.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { fromRev4 } from './seq-prophet5-convert.js';

export const PROGRAM_SIZE = 24;
export const PROGRAMS = 120; // Rev 3.3 (Rev 3.0-3.2: the first 40)
export const FILE_SIZE = 40;
export const FILES = ['A', 'B', 'C'];
/** A program's name as the unit's MIDI documents give it: file A-C, bank 1-5, program 1-8 ("A11" ... "C58"). */
export const programLabel = (pp) => `${FILES[Math.floor(pp / FILE_SIZE)] ?? '?'}${Math.floor((pp % FILE_SIZE) / 8) + 1}${(pp % 8) + 1}`;
/** Bank-program as the panel shows it (bank 1-5, program 1-8) within a file. */
export const panelLabel = (pp) => `${Math.floor((pp % FILE_SIZE) / 8) + 1}-${(pp % 8) + 1}`;

// the knobs: byte n bits 0-6, in the OS's scan order (pot mux 2: pot_16-23, mux 1: pot_8-15, mux 0: pot_0-7), [key, label, group, help]
const KNOBS = [
  ['filtAtk', 'Attack', 'Filter Envelope'],
  ['filtDec', 'Decay', 'Filter Envelope'],
  ['filtSus', 'Sustain', 'Filter Envelope'],
  ['filtRel', 'Release', 'Filter Envelope', 'With the RELEASE switch off, the OS plays a short release instead (unless the release footswitch is held).'],
  ['ampAtk', 'Attack', 'Amplifier'],
  ['ampDec', 'Decay', 'Amplifier'],
  ['ampSus', 'Sustain', 'Amplifier'],
  ['ampRel', 'Release', 'Amplifier', 'With the RELEASE switch off, the OS plays a short release instead (unless the release footswitch is held).'],
  ['cutoff', 'Cutoff', 'Filter'],
  ['filtEnvAmt', 'Envelope Amount', 'Filter'],
  ['mixB', 'Osc B', 'Mixer'],
  ['pwB', 'Pulse Width', 'Oscillator B', 'The width of the pulse wave (about 64 is square).'],
  ['mixA', 'Osc A', 'Mixer'],
  ['pwA', 'Pulse Width', 'Oscillator A', 'The width of the pulse wave (about 64 is square).'],
  ['noise', 'Noise', 'Mixer'],
  ['reso', 'Resonance', 'Filter'],
  ['glide', 'Glide', 'Miscellaneous', 'Portamento time.'],
  ['lfoFreq', 'Frequency', 'LFO', 'About 0.04 Hz to 20 Hz.'],
  ['wmodMix', 'Source Mix', 'Wheel-Mod', 'What the mod wheel sends: 0 the LFO, 127 noise.'],
  ['pmodOscB', 'Osc B', 'Poly-Mod', 'Source amount: oscillator B.'],
  ['pmodEnv', 'Filter Env', 'Poly-Mod', 'Source amount: the filter envelope.'],
  ['freqA', 'Frequency', 'Oscillator A', 'In semitones over four octaves: the OS plays half the value, at most 48 (values 97-127 play as 48).'],
  ['freqB', 'Frequency', 'Oscillator B', 'In semitones over four octaves: the OS plays half the value, at most 48. With Lo Freq on it takes the whole value (0-108 semitones lower down; 109-127 play as 108).'],
  ['fineB', 'Fine', 'Oscillator B', 'Raises oscillator B by up to about a semitone (the OS adds twice the value to its pitch voltage).'],
];
// the switches: byte n bit 7 (n = 0-21), the panel switch of the same latch bit, [key, label, group, help]
const SWITCHES = [
  ['pulseA', 'Pulse', 'Oscillator A'],
  ['sawA', 'Sawtooth', 'Oscillator A'],
  ['sync', 'Sync', 'Oscillator A', 'Oscillator A synced to oscillator B.'],
  ['sawB', 'Sawtooth', 'Oscillator B'],
  ['triB', 'Triangle', 'Oscillator B'],
  ['pulseB', 'Pulse', 'Oscillator B'],
  ['kbdB', 'Keyboard', 'Oscillator B', 'Oscillator B follows the keyboard (off: a fixed pitch, for a drone or with Lo Freq as a second LFO).'],
  ['unison', 'Unison', 'Miscellaneous', 'All five voices on the lowest note held.'],
  ['pmodFreqA', 'Freq A', 'Poly-Mod', 'Destination: oscillator A\'s pitch.'],
  ['pmodPwA', 'PW A', 'Poly-Mod', 'Destination: oscillator A\'s pulse width.'],
  ['pmodFilt', 'Filter', 'Poly-Mod', 'Destination: the cutoff.'],
  ['lfoSaw', 'Sawtooth', 'LFO'],
  ['lfoTri', 'Triangle', 'LFO'],
  ['lfoSqr', 'Square', 'LFO'],
  ['filtKbd', 'Keyboard', 'Filter', 'The cutoff follows the keyboard.'],
  ['release', 'Release', 'Miscellaneous', 'Off: both envelopes end with a short release (the OS sets it; the release footswitch brings the knobs back).'],
  ['wmodFreqA', 'Freq A', 'Wheel-Mod', 'Destination: oscillator A\'s pitch.'],
  ['wmodFreqB', 'Freq B', 'Wheel-Mod', 'Destination: oscillator B\'s pitch.'],
  ['wmodPwA', 'PW A', 'Wheel-Mod', 'Destination: oscillator A\'s pulse width.'],
  ['wmodPwB', 'PW B', 'Wheel-Mod', 'Destination: oscillator B\'s pulse width.'],
  ['wmodFilt', 'Filter', 'Wheel-Mod', 'Destination: the cutoff.'],
  ['loFreqB', 'Lo Freq', 'Oscillator B', 'Oscillator B as a low-frequency oscillator (about 0.4 Hz to 30 Hz).'],
];
export const KNOB_KEYS = KNOBS.map((k) => k[0]);
export const SWITCH_KEYS = SWITCHES.map((k) => k[0]);

const OFF_ON = [[0, 'Off'], [1, 'On']];
/** Semitones the OS plays for a frequency knob (0x0384-0x039F): half the value, at most 48; Lo Freq: the value. */
export const freqSemis = (v, lo = false) => (lo ? Math.min(v & 0x7f, 108) : Math.min((v & 0x7f) >> 1, 48));
const semisText = (s) => `${s} st`;

export const PARAMS = [
  ...KNOBS.map(([key, label, group, help], n) => {
    const p = { key, label, group, number: n, offset: n, size: 1, bits: 7, min: 0, max: 127, control: 'knob', help: help || undefined };
    if (key === 'freqA') p.format = (v) => semisText(freqSemis(v));
    if (key === 'freqB') p.dynamic = (d) => ({ format: (v) => (d[21] & 0x80 ? `${freqSemis(v, true)} (Lo)` : semisText(freqSemis(v))) });
    return p;
  }),
  ...SWITCHES.map(([key, label, group, help], n) => ({ key, label, group, number: 24 + n, offset: n, size: 1, shift: 7, bits: 1, options: OFF_ON, control: 'switch', help: help || undefined })),
  // bytes 22-23 bit 7: no panel switch and no latch output (U333 bits 6-7 are not connected); OS V8.1 only copies them
  { key: 'spare22', label: 'Byte 22 bit 7', group: 'Kept as read', number: 46, offset: 22, size: 1, shift: 7, bits: 1, options: OFF_ON, readOnly: true, help: 'No switch uses it (the OS copies it with the program, nothing else). Tauntek\'s OS 10.6 keeps its Uni1 mode in one of these two bits.' },
  { key: 'spare23', label: 'Byte 23 bit 7', group: 'Kept as read', number: 47, offset: 23, size: 1, shift: 7, bits: 1, options: OFF_ON, readOnly: true, help: 'No switch uses it (the OS copies it with the program, nothing else). Tauntek\'s OS 10.6 keeps its Uni1 mode in one of these two bits.' },
];
export const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));
export const get = (d, key) => { const p = BY_KEY.get(key); return p.shift === 7 ? (d[p.offset] >> 7) & 1 : d[p.offset] & 0x7f; };
export function set(d, key, v) {
  const p = BY_KEY.get(key);
  if (p.shift === 7) d[p.offset] = (d[p.offset] & 0x7f) | ((v ? 1 : 0) << 7);
  else d[p.offset] = (d[p.offset] & 0x80) | (Math.max(0, Math.min(127, Math.round(v))) & 0x7f);
}

// ------------------------------------------------------------------ messages
export const requestFrame = (pp) => [0xf0, 0x01, 0x00, pp & 0x7f, 0xf7];
const nibbles = (bytes) => Array.from(bytes).flatMap((x) => [x & 0x0f, (x >> 4) & 0x0f]);
/** `F0 01 01 pp <each byte as two nibbles, low first> F7` (stores program pp; the unit's own dump has the same bytes). */
export const programFrame = (d, pp) => [0xf0, 0x01, 0x01, pp & 0x7f, ...nibbles(Array.from(d).slice(0, PROGRAM_SIZE)), 0xf7];
const isHead = (raw, k = 0) => raw[k] === 0xf0 && raw[k + 1] === 0x01 && raw[k + 2] === 0x01 && raw[k + 3] < PROGRAMS;
const nibblesOk = (raw, k) => { for (let j = 0; j < 48; j++) if (raw[k + 4 + j] > 0x0f) return false; return true; };
/** A program dump: 52 bytes (OS 10.5 sends no F7) or 53 with F7. */
export const isProgram = (raw) => !!raw && (raw.length === 53 ? raw[52] === 0xf7 : raw.length === 52) && isHead(raw) && nibblesOk(raw, 0);
export function decodeData(raw, k = 0) {
  const out = new Uint8Array(PROGRAM_SIZE);
  for (let j = 0; j < PROGRAM_SIZE; j++) out[j] = (raw[k + 4 + 2 * j] & 0x0f) | ((raw[k + 5 + 2 * j] & 0x0f) << 4);
  return out;
}
export function decodeProgram(raw) {
  if (!isProgram(raw)) throw new Error('Not a Prophet-5 program message.');
  return { pp: raw[3], data: decodeData(raw) };
}
/**
 * Every program dump in raw bytes (a .syx file or a capture), with or without F7 after each: OS 10.5 leaves it out,
 * so captures hold dumps back to back, or closed by the next F0. [{ pp, data }].
 */
export function splitDumps(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  const out = [];
  for (let k = 0; k + 52 <= b.length; k++) {
    if (!isHead(b, k) || !nibblesOk(b, k)) continue;
    out.push({ pp: b[k + 3], data: decodeData(b, k) });
    k += 51;
  }
  return out;
}

/** A basic patch: oscillator A sawtooth, filter open, amp sustain full, release on. */
export function initProgram() {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (const [k, v] of [['sawA', 1], ['mixA', 127], ['cutoff', 127], ['filtSus', 127], ['ampSus', 127], ['ampRel', 20], ['filtRel', 20], ['pwA', 64], ['pwB', 64], ['freqA', 24], ['freqB', 24], ['kbdB', 1], ['release', 1], ['lfoFreq', 64], ['lfoTri', 1]]) set(d, k, v);
  return d;
}

// ------------------------------------------------------------------ translator (family "sequential-prophet-5")
const FAMILY = 'sequential-prophet-5';
const u = (n, max = 127) => Math.round((n / max) * 1000) / 1000;
function toCommon(d) {
  const g = (k) => get(d, k);
  const env = (p) => ({ attack: u(g(`${p}Atk`)), decay: u(g(`${p}Dec`)), sustain: u(g(`${p}Sus`)), release: u(g(`${p}Rel`)) });
  const osc = [];
  const lvlA = u(g('mixA')), lvlB = u(g('mixB'));
  const coarseA = freqSemis(g('freqA')) - 24, coarseB = g('loFreqB') ? null : freqSemis(g('freqB')) - 24;
  if (g('sawA')) osc.push({ wave: 'saw', level: lvlA, coarse: coarseA, sync: !!g('sync') });
  if (g('pulseA')) osc.push({ wave: 'pulse', pulseWidth: u(g('pwA')), level: lvlA, coarse: coarseA, sync: !!g('sync') });
  if (coarseB != null) {
    const b = { level: lvlB, coarse: coarseB, fine: Math.round((g('fineB') / 127) * 100), keyTrack: g('kbdB') ? 1 : 0 };
    if (g('sawB')) osc.push({ wave: 'saw', ...b });
    if (g('triB')) osc.push({ wave: 'triangle', ...b });
    if (g('pulseB')) osc.push({ wave: 'pulse', pulseWidth: u(g('pwB')), ...b });
  }
  if (g('noise')) osc.push({ wave: 'noise', level: u(g('noise')) });
  const lfoWave = g('lfoSqr') ? 'square' : g('lfoTri') ? 'triangle' : g('lfoSaw') ? 'saw' : 'triangle';
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: g('unison') ? 'unison' : 'poly', portamento: { on: g('glide') > 0, time: u(g('glide')) } },
    osc,
    filter: { type: 'lpf', slope: 24, cutoff: u(g('cutoff')), resonance: u(g('reso')), keyTrack: g('filtKbd') ? 1 : 0, envDepth: u(g('filtEnvAmt')), env: env('filt') },
    amp: { env: env('amp') },
    lfo: [{ wave: lfoWave, rate: u(g('lfoFreq')), depth: 0, targets: { pitch: !!(g('wmodFreqA') || g('wmodFreqB')), pulseWidth: !!(g('wmodPwA') || g('wmodPwB')), filter: !!g('wmodFilt') } }],
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base?.length === PROGRAM_SIZE ? base : initProgram());
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  if (c.extra?.family === 'seq-prophet5rev4' && c.extra.program) {
    const x = fromRev4(fromBase64(c.extra.program)); d.set(x.data);
    r.mapped.push('the whole program, value for value'); r.dropped.push(...x.dropped); return { data: d, report: r };
  }
  const put = (k, v01, what) => { if (!Number.isFinite(v01)) return; set(d, k, Math.max(0, Math.min(127, Math.round(v01 * 127)))); if (what) r.mapped.push(what); };
  const oscs = (c.osc || []).filter((o) => o && o.on !== false && o.wave !== 'noise');
  for (const k of ['sawA', 'pulseA', 'sawB', 'triB', 'pulseB', 'sync']) set(d, k, 0);
  ['A', 'B'].forEach((x, i) => {
    const o = oscs[i];
    if (!o) { put(`mix${x}`, 0); return; }
    const w = /saw/.test(o.wave) ? 'saw' : /tri|sine/.test(o.wave) ? (x === 'B' ? 'tri' : 'saw') : /pulse|square/.test(o.wave) ? 'pulse' : 'saw';
    set(d, `${w}${x}`, 1);
    if (x === 'A' && /tri|sine/.test(o.wave)) r.approximated.push('oscillator A triangle -> sawtooth (A has sawtooth and pulse)');
    if (w === 'pulse' && o.pulseWidth != null) put(`pw${x}`, o.pulseWidth);
    put(`mix${x}`, o.level ?? 1);
    if (Number.isFinite(o.coarse)) set(d, `freq${x}`, 2 * Math.max(0, Math.min(48, Math.round(o.coarse + 24))));
    if (x === 'A' && o.sync) set(d, 'sync', 1);
    if (x === 'B' && Number.isFinite(o.fine)) put('fineB', Math.max(0, o.fine) / 100);
    r.mapped.push(`oscillator ${x}`);
  });
  if (oscs.length > 2) r.dropped.push(`oscillators 3-${oscs.length}`);
  const noise = (c.osc || []).find((o) => o?.wave === 'noise');
  put('noise', noise ? noise.level ?? 1 : 0, noise ? 'noise' : null);
  const f = c.filter || {};
  if (f.type && f.type !== 'lpf') r.approximated.push(`${f.type} filter -> the low-pass`);
  put('cutoff', f.cutoff, 'cutoff'); put('reso', f.resonance, 'resonance');
  if (f.keyTrack != null) { set(d, 'filtKbd', f.keyTrack >= 0.5 ? 1 : 0); r.mapped.push('key tracking'); }
  if (f.envDepth != null) { put('filtEnvAmt', Math.abs(f.envDepth), 'filter envelope depth'); if (f.envDepth < 0) r.approximated.push('a negative filter envelope -> positive'); }
  const fe = f.env || {}, ae = c.amp?.env || {};
  put('filtAtk', fe.attack, 'filter attack'); put('filtDec', fe.decay, 'filter decay'); put('filtSus', fe.sustain, 'filter sustain'); put('filtRel', fe.release, 'filter release');
  put('ampAtk', ae.attack, 'amp attack'); put('ampDec', ae.decay, 'amp decay'); put('ampSus', ae.sustain, 'amp sustain'); put('ampRel', ae.release, 'amp release');
  if (fe.release != null || ae.release != null) set(d, 'release', 1);
  const v = c.voice || {};
  if (v.mode) { set(d, 'unison', v.mode === 'unison' ? 1 : 0); r.mapped.push('voice mode'); if (v.mode === 'mono' || v.mode === 'legato') r.approximated.push(`${v.mode} -> poly (unison stacks five voices)`); }
  if (v.portamento) put('glide', v.portamento.on === false ? 0 : v.portamento.time, 'glide');
  const [l] = c.lfo || [];
  if (l) {
    put('lfoFreq', l.rate, 'LFO rate');
    if (l.wave) { set(d, 'lfoSaw', /saw|ramp/.test(l.wave) ? 1 : 0); set(d, 'lfoSqr', /square|pulse/.test(l.wave) ? 1 : 0); set(d, 'lfoTri', /saw|ramp|square|pulse/.test(l.wave) ? 0 : 1); }
    const t = l.targets || {};
    if (t.pitch != null) { set(d, 'wmodFreqA', t.pitch ? 1 : 0); set(d, 'wmodFreqB', t.pitch ? 1 : 0); }
    if (t.pulseWidth != null) { set(d, 'wmodPwA', t.pulseWidth ? 1 : 0); set(d, 'wmodPwB', t.pulseWidth ? 1 : 0); }
    if (t.filter != null) set(d, 'wmodFilt', t.filter ? 1 : 0);
    r.mapped.push('LFO (on the mod wheel)');
  }
  if (c.effects && Object.values(c.effects).some((x) => x?.level)) r.dropped.push('effects (the Prophet-5 has none)');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode
function simulate() {
  const st = { slots: Array.from({ length: PROGRAMS }, (_, i) => { const d = initProgram(); set(d, 'cutoff', (i * 11) % 128); set(d, 'reso', (i * 7) % 128); return d; }) };
  return {
    state: st,
    handle(b) {
      if (b[0] !== 0xf0 || b[1] !== 0x01) return null;
      if (b.length === 5 && b[2] === 0x00 && b[3] < PROGRAMS) return [programFrame(st.slots[b[3]], b[3])];
      if (isProgram(b)) { const { pp, data } = decodeProgram(b); st.slots[pp] = data; }
      return null;
    },
  };
}

// the panel, left to right
const LAYOUT = ['Poly-Mod', 'LFO', 'Wheel-Mod', 'Oscillator A', 'Oscillator B', 'Mixer', 'Filter', 'Filter Envelope', 'Amplifier', 'Miscellaneous', 'Kept as read'].map((group) => ({ group }));
const SEND_SLOT = 39; // A58: the last program of the first file

const describe = (raw) => {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x01) return null;
  if (raw.length === 5 && raw[2] === 0x00) return `Prophet-5 request: program ${raw[3] < PROGRAMS ? programLabel(raw[3]) : raw[3]}`;
  if (isProgram(raw)) return `Prophet-5 program ${programLabel(raw[3])}`;
  return null;
};

export default {
  simulate,
  unitSetup: [
    { name: 'RECORD switch', value: 'Enable', where: 'on the back panel', need: 'Store.' },
    { name: 'MIDI program changes', value: 'on', where: 'RECORD + 1', need: 'Play.' },
  ],
  coverage: 'Edits the Prophet-5 Rev 3 programs (all 24 knobs and 22 switches). Reads and stores the 120 programs of a unit with Sequential\'s MIDI kit. Makes and reads its cassette tapes (WAV).',
  sysex: { manufacturer: [0x01], deviceIdDefault: 0 },
  minGap: 30,
  // Measure speed (generic/speedtest.js): its writes go to memory only, so the test writes the program Send uses (A58),
  // kept first and put back
  speedTest: { slot: { object: 'program', bank: Math.floor(SEND_SLOT / FILE_SIZE), index: SEND_SLOT % FILE_SIZE } },
  recognise: (raw) => isProgram(raw),
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x01 && raw.length >= 4 && (raw[2] === 0x00 || raw[2] === 0x01) && raw[3] < PROGRAMS,
  isRequest: (raw) => raw?.length === 5 && raw[0] === 0xf0 && raw[1] === 0x01 && raw[2] === 0x00,
  deviceIds: ['sequential-prophet5'],
  describe,
  libraryItems: (msgs) => msgs.flatMap((m, i) => splitDumps(m).map(({ pp, data }, k) => ({ key: `${i}.${k}`, label: `Program ${programLabel(pp)}`, name: '', object: 'program', data, msgs: [programFrame(data, pp)] }))),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, layout: LAYOUT,
      name: () => '',
      notLive: true,
      warning: () => 'The Prophet-5 takes no parameter changes over MIDI: Store a program (needs Sequential\'s MIDI kit and the back-panel RECORD switch on Enable) and select it to hear it, or put programs on tape (Tape page).',
      groupInfo: {
        'Kept as read': { note: 'Two bits no switch uses: kept as they came.' },
        'Wheel-Mod': { note: 'The mod wheel sends the LFO and noise (Source Mix) to the switched destinations.' },
        'Poly-Mod': { note: 'Sources: the filter envelope and oscillator B; destinations: oscillator A\'s pitch and pulse width, the cutoff.' },
      },
      sendAll: { memory: true, label: `Send (writes program ${programLabel(SEND_SLOT)} and selects it)`, needs: 'sysex', build: (data, ctx) => [programFrame(data, SEND_SLOT), [0xc0 | ((ctx?.channel ?? 0) & 15), SEND_SLOT]] },
      toSyx: (data) => programFrame(data, SEND_SLOT),
      fromSyx: (msgs) => { for (const m of msgs) { const [x] = splitDumps(m); if (x) return x.data; } return null; },
      slots: {
        label: 'Programs', banks: FILES.map((f, i) => [i, `File ${f}`]), count: FILE_SIZE, slotLabel: (b, i) => programLabel(b * FILE_SIZE + i), needs: 'reply',
        fetch: (api, b, i) => { const pp = b * FILE_SIZE + i; return api.request(requestFrame(pp), (raw) => isProgram(raw) && raw[3] === pp, (raw) => decodeProgram(raw).data); },
        store: (b, i, ctx, data) => programFrame(data, b * FILE_SIZE + i),
        recall: (b, i, ctx) => [0xc0 | ((ctx?.channel ?? 0) & 15), i],
        writable: () => true,
        scannable: () => false, // programs have no names
        note: () => 'Edit reads a program; Store writes it (the RECORD switch on the back must be on Enable). Play sends program change 0-39, which selects in the file the unit shows. Rev 3.0-3.2 units have file A only. OS 10.5 ends its answers without F7, which browsers drop: reading needs Tauntek\'s OS 10.6 or an interface that closes the message.',
      },
      toCommon, fromCommon,
    },
  ],
  pages: [{
    key: 'p5-tape', label: 'Tape', icon: '⏺',
    view: (root, g) => {
      let v = null;
      import('./sequential-prophet-5-tape-page.js').then((m) => { v = m.tapePage(root, g); }).catch((err) => g.error(err, 'Tape page'));
      return { destroy: () => v?.destroy?.() };
    },
  }],
  fullDump: Array.from({ length: PROGRAMS }, (_, pp) => ({
    label: `Program ${programLabel(pp)}`, bytes: () => requestFrame(pp), expect: 1, timeout: 2000, seconds: 0.1,
    accept: (raw) => isProgram(raw) && raw[3] === pp, entry: `File ${FILES[Math.floor(pp / FILE_SIZE)]}`,
    ...(pp >= FILE_SIZE ? { optional: true, group: 'Files B and C (Rev 3.3)' } : {}),
  })),
  fullDumpPace: 'Each program is asked for in turn (about 0.1 s each). A unit on OS 10.5 answers without F7, which browsers drop, so nothing arrives; OS 10.6 or an interface that closes the message works. Any Rev 3 can put its programs on tape instead (Tape page).',
};

export const _test = { KNOBS, SWITCHES, simulate, toCommon, fromCommon, SEND_SLOT };
