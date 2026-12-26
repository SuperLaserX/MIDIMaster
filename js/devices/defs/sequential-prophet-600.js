// Sequential Circuits Prophet-600 (1982): six-voice analog synthesizer, two oscillators a voice (A with sync), a
// mixer, 4-pole low-pass, two ADSRs, LFO, Poly-Mod, glide and unison; 100 programs (00-99) and a sequencer. The first
// synthesizer with MIDI. From its original Z80 OS (re/sequential/prophet-600/fw/p600.bin, 8 KB) and the z80Patch_t
// layout in GliGli's P600 firmware (its import.c reads the original programs); docs/devices/sequential-prophet-600.md,
// docs/devices/sequential-prophet-600-handoff.md.
//
// - SysEx (the receiver at 0x0DCD): `F0 01 00 pp F7` asks for program pp (0-99), the unit answers
//   `F0 01 02 pp <16 bytes as 32 nibbles, low first> F7`; the same message sent to it stores program pp (at 0x31C0 +
//   16 * pp). `F0 01 00 7F F7` asks for the sequencer memory (0x21F4-0x27FF, 1548 bytes), `F0 01 02 7F ...` loads it.
// - A program is 16 bytes, LSB first: the 22 knobs in the widths at 0x1FE8 (packed from the edit buffer 0x2028 by
//   0x1835), then the 16 switches (0x2085, 0x2086).
// - No parameter CCs (the CC handler takes the mod wheel and 123-127): a program is heard after it is stored and
//   selected. The OS plays both oscillator frequencies up to 48 semitones (the handlers at 0x06B1 / 0x06C4); the
//   panel stores 49-63 at the top of the knob (factory programs hold them).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';

export const PROGRAM_SIZE = 16;
export const PRODUCT = 0x02;
export const SEQUENCE_BYTES = 0x2800 - 0x21f4; // 1548
// the knob fields in program order (z80Patch_t), [key, width, label, group, help]
const KNOBS = [
  ['pwA', 7, 'Pulse Width', 'Oscillator A', 'The width of the square wave.'],
  ['pmodFilEnv', 4, 'Filter Env', 'Poly-Mod', 'Source amount: the filter envelope.'],
  ['lfoFreq', 4, 'Frequency', 'LFO', 'The LFO rate.'],
  ['pmodOscB', 7, 'Osc B', 'Poly-Mod', 'Source amount: oscillator B.'],
  ['lfoAmt', 5, 'Initial Amount', 'LFO', 'The LFO depth (the mod wheel adds to it).'],
  ['freqB', 6, 'Frequency', 'Oscillator B', 'In semitones: 0-48 (49-63, which the panel stores at the top of the knob, sound as 48).'],
  ['freqA', 6, 'Frequency', 'Oscillator A', 'In semitones: 0-48 (49-63, which the panel stores at the top of the knob, sound as 48).'],
  ['fineB', 7, 'Fine', 'Oscillator B', 'Tunes oscillator B up from oscillator A\'s pitch.'],
  ['mixer', 6, 'Osc A / Osc B', 'Mixer', '0 is oscillator A only, 63 oscillator B only.'],
  ['cutoff', 7, 'Cutoff', 'Filter', ''],
  ['reso', 6, 'Resonance', 'Filter', ''],
  ['filEnvAmt', 4, 'Envelope Amount', 'Filter', ''],
  ['filRel', 4, 'Release', 'Filter Envelope', ''],
  ['filSus', 4, 'Sustain', 'Filter Envelope', ''],
  ['filDec', 4, 'Decay', 'Filter Envelope', ''],
  ['filAtk', 4, 'Attack', 'Filter Envelope', ''],
  ['ampRel', 4, 'Release', 'Amplifier Envelope', ''],
  ['ampSus', 4, 'Sustain', 'Amplifier Envelope', ''],
  ['ampDec', 4, 'Decay', 'Amplifier Envelope', ''],
  ['ampAtk', 4, 'Attack', 'Amplifier Envelope', ''],
  ['glide', 4, 'Glide', 'Glide / Unison', 'Portamento time.'],
  ['pwB', 7, 'Pulse Width', 'Oscillator B', 'The width of the square wave.'],
];
// the switches, bits 112-127 (0x2085 bits 0-7, then 0x2086 bits 0-7): [key, label, group, help, options]
const SWITCHES = [
  ['pulseA', 'Square', 'Oscillator A', 'The pulse wave (its width: Pulse Width).'],
  ['pulseB', 'Square', 'Oscillator B', 'The pulse wave (its width: Pulse Width).'],
  ['trackFull', 'Keyboard Full', 'Filter', 'The cutoff follows the keyboard fully.'],
  ['trackHalf', 'Keyboard Half', 'Filter', 'The cutoff follows the keyboard by half.'],
  ['lfoShape', 'Shape', 'LFO', 'The LFO wave.', [[0, 'Square'], [1, 'Triangle']]],
  ['lfoPitch', 'Freq', 'LFO', 'Destination: the oscillators\' pitch.'],
  ['lfoPW', 'PW', 'LFO', 'Destination: the pulse widths.'],
  ['lfoFil', 'Filter', 'LFO', 'Destination: the cutoff.'],
  ['sawA', 'Sawtooth', 'Oscillator A', ''],
  ['triA', 'Triangle', 'Oscillator A', ''],
  ['syncA', 'Sync', 'Oscillator A', 'Oscillator A synced to oscillator B.'],
  ['sawB', 'Sawtooth', 'Oscillator B', ''],
  ['triB', 'Triangle', 'Oscillator B', ''],
  ['pmodFreqA', 'Freq A', 'Poly-Mod', 'Destination: oscillator A\'s pitch.'],
  ['pmodFil', 'Filter', 'Poly-Mod', 'Destination: the cutoff.'],
  ['unison', 'Unison', 'Glide / Unison', 'All six voices on one note.'],
];
export const WIDTHS = [...KNOBS.map((k) => k[1]), ...SWITCHES.map(() => 1)];
const START = WIDTHS.reduce((a, w, k) => { a.push(k ? a[k - 1] + WIDTHS[k - 1] : 0); return a; }, []);
/** Field f of a packed program (one bit stream, LSB first, as the packer at 0x1835 writes it). */
export function getField(d, f) {
  let v = 0;
  for (let b = 0; b < WIDTHS[f]; b++) { const p = START[f] + b; v |= ((d[p >> 3] >> (p & 7)) & 1) << b; }
  return v;
}
export function setField(d, f, v) {
  for (let b = 0; b < WIDTHS[f]; b++) {
    const p = START[f] + b, m = 1 << (p & 7);
    if ((v >> b) & 1) d[p >> 3] |= m; else d[p >> 3] &= ~m;
  }
}

const OFF_ON = [[0, 'Off'], [1, 'On']];
export const PARAMS = [
  ...KNOBS.map(([key, w, label, group, help], f) => ({
    key, label, group, number: f, offset: 0, size: 1, min: 0, max: (1 << w) - 1, control: 'knob',
    help: help || undefined, get: (d) => getField(d, f), set: (d, v) => setField(d, f, v),
  })),
  ...SWITCHES.map(([key, label, group, help, options], k) => {
    const f = KNOBS.length + k;
    return { key, label, group, number: f, offset: 0, size: 1, options: options || OFF_ON, control: 'switch', help: help || undefined, get: (d) => getField(d, f), set: (d, v) => setField(d, f, v) };
  }),
];
const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));

// ------------------------------------------------------------------ messages
export const requestFrame = (pp) => [0xf0, 0x01, 0x00, pp & 0x7f, 0xf7];
const nibbles = (bytes) => Array.from(bytes).flatMap((x) => [x & 0x0f, x >> 4]);
/** `F0 01 02 pp <each byte as two nibbles, low first> F7` (the sender at 0x0E48 / 0x0E65). */
export const dataFrame = (pp, bytes) => [0xf0, 0x01, PRODUCT, pp & 0x7f, ...nibbles(bytes), 0xf7];
export const programFrame = (d, pp) => dataFrame(pp, d.subarray ? d.subarray(0, PROGRAM_SIZE) : d.slice(0, PROGRAM_SIZE));
const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x01 && raw[2] === PRODUCT && raw[raw.length - 1] === 0xf7 && (raw.length - 5) % 2 === 0;
export const isProgram = (raw) => isOurs(raw) && raw.length === 5 + 2 * PROGRAM_SIZE && raw[3] < 100;
export const isSequence = (raw) => isOurs(raw) && raw[3] === 0x7f && raw.length === 5 + 2 * SEQUENCE_BYTES;
export function decodeData(raw) {
  const out = new Uint8Array((raw.length - 5) / 2);
  for (let k = 0; k < out.length; k++) out[k] = (raw[4 + 2 * k] & 0x0f) | ((raw[5 + 2 * k] & 0x0f) << 4);
  return out;
}
export function decodeProgram(raw) {
  if (!isProgram(raw)) throw new Error('Not a Prophet-600 program message.');
  return { pp: raw[3], data: decodeData(raw) };
}

/** A basic patch: oscillator A sawtooth, filter open, amp sustain full, keyboard full. */
export function initProgram() {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (const [k, v] of [['sawA', 1], ['cutoff', 127], ['ampSus', 15], ['trackFull', 1], ['pwA', 64], ['pwB', 64], ['lfoShape', 1]]) BY_KEY.get(k).set(d, v);
  return d;
}

// ------------------------------------------------------------------ translator (family "sequential-prophet-600")
const FAMILY = 'sequential-prophet-600';
const u = (n, max) => Math.round((n / max) * 1000) / 1000;
const KEY_AT = 12; // the frequency at which a key plays its own pitch (docs/devices/sequential-prophet-600.md)
function toCommon(d) {
  const g = (k) => BY_KEY.get(k).get(d);
  const env = (a, dec, s, r) => ({ attack: u(g(a), 15), decay: u(g(dec), 15), sustain: u(g(s), 15), release: u(g(r), 15) });
  const mixB = g('mixer') / 63;
  const osc = (x, lvl) => {
    const o = [];
    if (g(`saw${x}`)) o.push({ wave: 'saw', level: lvl });
    if (g(`tri${x}`)) o.push({ wave: 'triangle', level: lvl });
    if (g(`pulse${x}`)) o.push({ wave: 'pulse', pulseWidth: u(g(`pw${x}`), 127), level: lvl });
    return o.map((w) => ({ ...w, coarse: Math.min(48, g(`freq${x}`)) - KEY_AT }));
  };
  const lfoTargets = { pitch: !!g('lfoPitch'), pulseWidth: !!g('lfoPW'), filter: !!g('lfoFil') };
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: g('unison') ? 'unison' : 'poly', portamento: { on: g('glide') > 0, time: u(g('glide'), 15) } },
    osc: [...osc('A', Math.round((1 - mixB) * 1000) / 1000).map((o) => ({ ...o, sync: !!g('syncA') })), ...osc('B', Math.round(mixB * 1000) / 1000).map((o) => ({ ...o, fine: Math.round((g('fineB') / 127) * 50) }))],
    pitch: lfoTargets.pitch ? { lfo1: u(g('lfoAmt'), 31) } : {},
    filter: { type: 'lpf', slope: 24, cutoff: u(g('cutoff'), 127), resonance: u(g('reso'), 63), keyTrack: (g('trackFull') ? 1 : 0) + (g('trackHalf') ? 0.5 : 0), envDepth: u(g('filEnvAmt'), 15), env: env('filAtk', 'filDec', 'filSus', 'filRel') },
    amp: { env: env('ampAtk', 'ampDec', 'ampSus', 'ampRel') },
    lfo: [{ wave: g('lfoShape') ? 'triangle' : 'square', rate: u(g('lfoFreq'), 15), depth: u(g('lfoAmt'), 31), targets: lfoTargets }],
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  const set = (k, v01, what) => { if (!Number.isFinite(v01)) return; const p = BY_KEY.get(k); const max = p.max ?? 1; p.set(d, Math.max(0, Math.min(max, Math.round(v01 * max)))); if (what) r.mapped.push(what); };
  const oscs = (c.osc || []).filter((o) => o && o.on !== false && o.wave !== 'noise');
  // the first two oscillators become A and B; a wave each (saw, triangle and square can sound together)
  ['A', 'B'].forEach((x, i) => {
    const o = oscs[i];
    for (const w of ['saw', 'tri', 'pulse']) BY_KEY.get(`${w}${x}`).set(d, 0);
    if (!o) return;
    const w = /saw/.test(o.wave) ? 'saw' : /tri|sine/.test(o.wave) ? 'tri' : /pulse|square/.test(o.wave) ? 'pulse' : 'saw';
    BY_KEY.get(`${w}${x}`).set(d, 1);
    if (w === 'pulse' && o.pulseWidth != null) set(`pw${x}`, o.pulseWidth);
    if (Number.isFinite(o.coarse)) BY_KEY.get(`freq${x}`).set(d, Math.max(0, Math.min(48, Math.round(KEY_AT + o.coarse))));
    if (x === 'B' && Number.isFinite(o.fine)) set('fineB', Math.max(0, o.fine) / 50);
    r.mapped.push(`oscillator ${x} wave`);
  });
  if ((c.osc || []).some((o) => o?.wave === 'noise')) r.dropped.push('noise (the Prophet-600 has none)');
  if (oscs.length > 2) r.dropped.push(`oscillators 3-${oscs.length}`);
  if (oscs.length >= 2) { const a = oscs[0].level ?? 1, b = oscs[1].level ?? 1; set('mixer', a + b > 0 ? b / (a + b) : 0.5, 'mixer'); }
  else if (oscs.length === 1) BY_KEY.get('mixer').set(d, 0);
  const f = c.filter || {};
  if (f.type && f.type !== 'lpf') r.approximated.push(`${f.type} filter -> the low-pass`);
  set('cutoff', f.cutoff, 'cutoff'); set('reso', f.resonance, 'resonance');
  if (f.keyTrack != null) { BY_KEY.get('trackFull').set(d, f.keyTrack >= 0.75 ? 1 : 0); BY_KEY.get('trackHalf').set(d, f.keyTrack >= 0.25 && f.keyTrack < 0.75 ? 1 : 0); r.mapped.push('key tracking'); }
  if (f.envDepth != null) { set('filEnvAmt', Math.abs(f.envDepth), 'filter envelope depth'); if (f.envDepth < 0) r.approximated.push('a negative filter envelope -> positive'); }
  const fe = f.env || {};
  set('filAtk', fe.attack, 'filter attack'); set('filDec', fe.decay, 'filter decay'); set('filSus', fe.sustain, 'filter sustain'); set('filRel', fe.release, 'filter release');
  const ae = c.amp?.env || {};
  set('ampAtk', ae.attack, 'amp attack'); set('ampDec', ae.decay, 'amp decay'); set('ampSus', ae.sustain, 'amp sustain'); set('ampRel', ae.release, 'amp release');
  const v = c.voice || {};
  if (v.mode) { BY_KEY.get('unison').set(d, v.mode === 'unison' ? 1 : 0); r.mapped.push('voice mode'); if (v.mode === 'mono' || v.mode === 'legato') r.approximated.push(`${v.mode} -> poly (unison stacks six voices)`); }
  if (v.portamento) set('glide', v.portamento.on === false ? 0 : v.portamento.time, 'glide');
  const [l] = c.lfo || [];
  if (l) { set('lfoFreq', l.rate, 'LFO rate'); if (l.depth != null) set('lfoAmt', l.depth, 'LFO depth'); if (l.wave) BY_KEY.get('lfoShape').set(d, /square|pulse/.test(l.wave) ? 0 : 1); }
  if (c.effects && Object.values(c.effects).some((x) => x?.level)) r.dropped.push('effects (the Prophet-600 has none)');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the sequencer memory (0x21F4-0x27FF)
// Two sequences in a ring of 2-byte events at 0x2200-0x27FF, each recording starting where the other ends. Header:
// starts (0x21F4, 0x21F6), ends (0x21F8, 0x21FA: the address after the end event), speeds (0x21FC, 0x21FE: added to a
// 16-bit tick count every 5 ms interrupt; 0x0100 = as recorded). Events [time, key]: time = interrupts since the
// previous event (the recorder at 0x0134 / 0x116F gives the first one 0, and playback at 0x0FAC starts with it);
// key bits 0-5 the key (MIDI note - 35, as sent at 0x11FE), bit 7 down; 0x41 adds 255 interrupts, 0x42 ends (playback
// loops to the start, the end's time being the tail after the last event).
export const SEQ_BASE = 0x21f4;
const RING = 0x2200, RING_END = 0x2800;
export const SEQ_EVENTS = (RING_END - RING) / 2; // 768
export const TICK_MS = 5; // the 8253 at 2 MHz, 10000 counts (schematic SD600-3: "INTERRUPT CLOCK 5 MSEC")
const word = (m, a) => m[a - SEQ_BASE] | (m[a + 1 - SEQ_BASE] << 8);
const setWord = (m, a, v) => { m[a - SEQ_BASE] = v & 255; m[a + 1 - SEQ_BASE] = (v >> 8) & 255; };
/** The OS's own check of a sequence pointer (0x163F): inside the ring, even. */
export const validPointer = (a) => a >= RING && a < RING_END && !(a & 1);
/**
 * The two sequences of a sequencer memory: [{ label, start, end, speed, valid, events: [{ tick, key, note, down }],
 * length (ticks to the end event), fillers, ended }] (ticks of 5 ms at speed 0x0100).
 */
export function parseSequences(mem) {
  return [0, 1].map((n) => {
    const start = word(mem, SEQ_BASE + 2 * n), end = word(mem, SEQ_BASE + 4 + 2 * n), speed = word(mem, SEQ_BASE + 8 + 2 * n);
    const seq = { label: `Sequence ${n + 1}`, start, end, speed, valid: validPointer(start), events: [], length: 0, fillers: 0, ended: false, tickMs: (TICK_MS * 0x100) / (speed || 0x100) };
    if (!seq.valid) return seq;
    let a = start, tick = 0;
    for (let k = 0; k < SEQ_EVENTS; k++) {
      const t = k ? mem[a - SEQ_BASE] : 0, c = mem[a + 1 - SEQ_BASE];
      a += 2;
      if (a >= RING_END) a = RING;
      tick += t;
      if (c & 0x40) {
        if (c & 1) { seq.fillers++; continue; }
        seq.ended = true;
        break;
      }
      seq.events.push({ tick, key: c & 0x3f, note: (c & 0x3f) + 35, down: !!(c & 0x80) });
    }
    seq.length = tick;
    return seq;
  });
}
/** The 2-byte events of one sequence: [{ tick, note | key, down }] (sorted by tick), ending at `length` ticks. */
export function sequenceEvents(events, length = 0) {
  const ev = [...events].sort((x, y) => x.tick - y.tick);
  const out = [];
  let at = ev.length ? ev[0].tick : 0;
  const delay = (tick) => { let d = Math.max(0, tick - at); while (d > 255) { out.push(255, 0x41); d -= 255; } at = tick; return d; };
  ev.forEach((e, k) => {
    const key = e.key ?? keyOf(e.note);
    const d = k ? delay(e.tick) : 0;
    out.push(d, (e.down ? 0x80 : 0) | key);
  });
  const endAt = Math.max(length, ev.length ? ev[ev.length - 1].tick : 0);
  out.push(ev.length ? delay(endAt) : 0, 0x42);
  return out;
}
/** A MIDI note as the unit's key: note - 35, folded into 0-63 by octaves (as the MIDI input at 0x0D6B does). */
export function keyOf(note) {
  let k = note - 35;
  while (k < 0) k += 12;
  while (k > 63) k -= 12;
  return k;
}
/**
 * A sequencer memory holding `seqs` ([{ events, length, speed }], two at most): sequence 1 from the start of the
 * ring, sequence 2 after it. Throws when they do not fit in the 768 events.
 */
export function buildSequences(seqs) {
  const mem = new Uint8Array(SEQUENCE_BYTES);
  const bodies = [0, 1].map((n) => sequenceEvents(seqs[n]?.events || [], seqs[n]?.length || 0));
  const used = (bodies[0].length + bodies[1].length) / 2;
  if (used > SEQ_EVENTS) throw new Error(`The two sequences need ${used} events; the Prophet-600 holds ${SEQ_EVENTS}.`);
  let a = RING;
  bodies.forEach((b, n) => {
    setWord(mem, SEQ_BASE + 2 * n, a);
    mem.set(b, a - SEQ_BASE);
    a += b.length;
    setWord(mem, SEQ_BASE + 4 + 2 * n, a);
    setWord(mem, SEQ_BASE + 8 + 2 * n, seqs[n]?.speed || 0x100);
  });
  return mem;
}
/** What the Sequences page uses. */
export const SEQUENCES = {
  model: 'Prophet-600', tickMs: TICK_MS, capacity: SEQ_EVENTS, count: 2, lowNote: 35, highNote: 98, ppq: 96, tracks: 0,
  tickMsOf: (speed) => (TICK_MS * 0x100) / (speed || 0x100), importSpeed: () => 0x100,
  empty: () => buildSequences([{ events: [] }, { events: [] }]),
  used: (p) => p.sequences.reduce((a, s) => a + (s.valid ? s.events.length + s.fillers + 1 : 0), 0),
  request: () => requestFrame(0x7f), isReply: (raw) => isSequence(raw),
  memoryOf: (raw) => decodeData(raw), frameOf: (mem) => dataFrame(0x7f, mem),
  parse: parseSequences, build: buildSequences,
  note: 'Two sequences share 768 events (a key down and a key up are one each). The unit plays the first event at once and loops at the end; the Speed knob scales the time (0x0100 = as recorded, about 5 ms a tick). Sending: the original OS can lose bytes of a load this long, so the page reads the memory back and says whether it arrived whole.',
};

// ------------------------------------------------------------------ demo mode
function simulate() {
  // a short arpeggio in sequence 1 (C minor, 8 notes of 100 ms, then a rest), sequence 2 empty
  const arp = [48, 51, 55, 60, 63, 60, 55, 51].flatMap((note, i) => [{ tick: i * 24, note, down: true }, { tick: i * 24 + 20, note, down: false }]);
  const st = { slots: Array.from({ length: 100 }, (_, i) => { const d = initProgram(); BY_KEY.get('cutoff').set(d, (i * 9) % 128); return d; }), sequence: buildSequences([{ events: arp, length: 240 }, { events: [] }]) };
  return {
    state: st,
    handle(b) {
      if (b[0] !== 0xf0 || b[1] !== 0x01) return null;
      if (b.length === 5 && b[2] === 0x00) {
        if (b[3] < 100) return [programFrame(st.slots[b[3]], b[3])];
        if (b[3] === 0x7f) return [dataFrame(0x7f, st.sequence)];
        return null;
      }
      if (isProgram(b)) { const { pp, data } = decodeProgram(b); st.slots[pp] = data; }
      else if (isSequence(b)) st.sequence = decodeData(b);
      return null;
    },
  };
}

// the panel, left to right
const LAYOUT = ['Poly-Mod', 'LFO', 'Oscillator A', 'Oscillator B', 'Mixer', 'Filter', 'Filter Envelope', 'Amplifier Envelope', 'Glide / Unison'].map((group) => ({ group }));
const pp2 = (i) => String(i).padStart(2, '0');

export default {
  simulate,
  coverage: 'Edits the Prophet-600 programs (all 22 knobs and 16 switches). Reads and stores the 100 programs and the sequencer memory. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x01], deviceIdDefault: 0 },
  minGap: 20,
  // Measure speed (generic/speedtest.js): its writes go to memory only, so the test writes program 99 (the slot Send
  // uses), kept first and put back
  speedTest: { slot: { object: 'program', bank: 0, index: 99, label: 'Program 99' } },
  recognise: (raw) => isProgram(raw) || isSequence(raw),
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x01 && raw.length >= 4 && [0x00, PRODUCT].includes(raw[2]),
  isRequest: (raw) => raw?.length === 5 && raw[0] === 0xf0 && raw[1] === 0x01 && raw[2] === 0x00,
  deviceIds: ['sequential-prophet600'],
  describe: (raw) => {
    if (raw?.[0] !== 0xf0 || raw[1] !== 0x01) return null;
    if (raw.length === 5 && raw[2] === 0x00) return `Prophet-600 request: ${raw[3] < 100 ? `program ${pp2(raw[3])}` : raw[3] === 0x7f ? 'sequencer memory' : raw[3]}`;
    if (isProgram(raw)) return `Prophet-600 program ${pp2(raw[3])}`;
    if (isSequence(raw)) return 'Prophet-600 sequencer memory';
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
      notLive: true,
      warning: () => 'The Prophet-600 takes no parameter changes over MIDI: Store a program (or Send, which writes program 99) and select it to hear it.',
      groupInfo: { Mixer: { note: 'One knob: oscillator A at 0, oscillator B at 63.' }, 'Poly-Mod': { note: 'Sources: the filter envelope and oscillator B; destinations: oscillator A\'s pitch and the cutoff.' } },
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
  ],
  requests: [
    { label: 'Sequencer memory', bytes: () => requestFrame(0x7f), needs: 'reply' },
  ],
  sequences: SEQUENCES,
  // the Sequences page (loaded when opened so the definition needs no UI code)
  pages: [{
    key: 'sequences', label: 'Sequences', icon: '♫',
    view: (root, g) => {
      let v = null;
      import('./sequential-sequences-view.js').then((m) => { v = m.sequencesView(root, g, SEQUENCES); }).catch((err) => g.error(err, 'Sequences page'));
      return { destroy: () => v?.destroy?.() };
    },
  }],
  fullDump: [
    ...Array.from({ length: 100 }, (_, i) => ({ label: `Program ${pp2(i)}`, bytes: () => requestFrame(i), expect: 1, timeout: 3000, seconds: 0.1,
      accept: (raw) => isProgram(raw) && raw[3] === i, entry: 'Programs' })),
    { label: 'Sequencer memory', bytes: () => requestFrame(0x7f), expect: 1, timeout: 10000, seconds: 2, accept: (raw) => isSequence(raw) },
  ],
};

export const _test = { KNOBS, SWITCHES, START, BY_KEY, simulate, word };
