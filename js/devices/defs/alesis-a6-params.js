// The Alesis Andromeda A6 (OS 1.40.12): where every parameter is, what its values are called and which edit message sets it.
// Places, ranges and texts are the unit's own, read from its OS in an emulator (tools/alesis/emu, docs/devices/
// alesis-andromeda-a6.md).
//
// A program is 2048 bytes, a mix 1024, the global settings 15904 (of which the first 64 and a few near the end are settings,
// the rest tuning data). Values are bytes and 16-bit words, the high byte first. A row:
//   { key, label, group, section, pc: [page, knob] of the unit's edit message, get(d), set(d, v), wire(v), ...what it shows }
// Many amounts are kept as half of what the edit message carries (H below): the editor's value is the kept one.
// Some bytes are worked out by the unit from others when a knob is turned (an oscillator's pitch, an LFO's slopes, the
// tracking generator's slopes, an envelope loop's levels). The unit does not work them out for a program it receives, so
// this file does (derive below).

import { EFFECTS, FX_TEXTS, TRACK_CURVES } from './alesis-a6-data.js';

export const PROGRAM_SIZE = 2048, MIX_SIZE = 1024, GLOBAL_SIZE = 15904, NAME_AT = 2, NAME_LENGTH = 16;
export const STEPS = 16, CHANNELS = 16, VOICES = 16;

// ---------------------------------------------------------------- bytes
export const u16 = (d, at) => (d[at] << 8) | d[at + 1];
export const s16 = (d, at) => (u16(d, at) << 16) >> 16;
export const put16 = (d, at, v) => { d[at] = (v >> 8) & 0xff; d[at + 1] = v & 0xff; };
const put32 = (d, at, v) => { const x = v >>> 0; put16(d, at, x >>> 16); put16(d, at + 2, x & 0xffff); };
const s8 = (v) => (v << 24) >> 24;

const same = (v) => v, twice = (v) => v * 2;
const U16 = (at) => ({ at, get: (d) => u16(d, at), set: (d, v) => put16(d, at, v), wire: same });
const S16 = (at) => ({ at, get: (d) => s16(d, at), set: (d, v) => put16(d, at, v), wire: same });
const H = (at) => ({ at, get: (d) => s16(d, at), set: (d, v) => put16(d, at, v), wire: twice });
const U8 = (at) => ({ at, get: (d) => d[at], set: (d, v) => { d[at] = v & 0xff; }, wire: same });
const S8 = (at) => ({ at, get: (d) => s8(d[at]), set: (d, v) => { d[at] = v & 0xff; }, wire: same });
/** Some bits of a byte; `not`: kept the other way round (a set bit is off). */
const BITS = (at, mask, not = false) => {
  const low = Math.log2(mask & -mask);
  return { at, get: (d) => { const v = (d[at] & mask) >> low; return not ? 1 - v : v; }, set: (d, v) => { d[at] = (d[at] & ~mask & 0xff) | (((not ? 1 - v : v) << low) & mask); }, wire: same };
};
/** Bits that stand for values by a table [[value, bits], ...]. */
const CODES = (at, mask, codes) => ({ at, get: (d) => (codes.find(([, b]) => b === (d[at] & mask)) ?? codes[0])[0], set: (d, v) => { d[at] = (d[at] & ~mask & 0xff) | (codes.find(([x]) => x === v) ?? codes[0])[1]; }, wire: same });

// ---------------------------------------------------------------- what values are called
const list = (...t) => t.map((x, i) => [i, x]);
export const OFF_ON = list('-OFF-', '-ON-');
export const SOURCES = ['Offset Only', 'VOX KEY NUMBER', 'VOX KEY ON VEL', 'VOX KEY OFF VEL', 'Key Aftertouch', 'MIDI AFTERTOUCH', 'Mod Wheel', 'PITCH WHEEL', 'Ribbon Value', 'Ribbon Left', 'Ribbon Right', 'LFO 1', 'LFO 2', 'LFO 3', 'SAMPLE HOLD LVL', 'ENVELOPE 1', 'ENVELOPE 2', 'ENVELOPE 3', 'TRACK GEN STEP', 'TRACK GEN LEVEL', 'SEQ LEVEL A', 'SEQ LEVEL B', 'SEQ LEVEL C', 'ARP KEY NUMBER', 'ARP VELOCITY', 'PORTA LEVEL', 'PORTA RAW LEVEL', 'VOICE RANDOM', 'SUSTAIN PEDAL', 'FOOT SWITCH', 'CONTROL PEDAL', 'Midi Volume', 'PGM KEY NUM', 'Key Trig Rate', 'PGM KEY ON VEL', 'PGM KEY OFF VEL', 'PGM KEY DOWN', 'PGM NUMKEYS ON', 'TEMPO', 'MASTER CLOCK', 'MIDI CLOCK', 'MIDI START', 'Midi Stop', 'Midi First Clk', 'MIDI START/CONT', 'SAMPHOLD CLOCK', 'PGM KEY TRIGGER', 'EXT TRIGGER 1', 'EXT TRIGGER 2', 'Global Random',
  ...[1, 2, 3].flatMap((n) => ['ATTACK', 'DECAY 1', 'DECAY 2', 'SUSTAIN', 'RELEASE 1', 'RELEASE 2', 'END'].map((s) => `ENV ${n} ${s}`)), ...[...'ABCDEFGH'].map((c) => `MIDI CC ${c}`)].map((t, i) => [i + 1, t]);
/** The sequencer and the arpeggiator belong to the program, not to a voice: the unit offers them fewer trigger sources. */
export const PROGRAM_SOURCES = SOURCES.filter(([v]) => v === 1 || (v >= 5 && v <= 11) || (v >= 29 && v <= 45) || (v >= 47 && v <= 50) || v >= 72);
export const CURVES = list('LINEAR', 'EXP 1', 'EXP 2', 'EXP 3', 'LOG 1', 'LOG 2', 'LOG 3', 'SCURV1', 'SCURV2');
const TRIG_TYPES = list('NEGATIVE', 'BIPOLAR', 'POSITIVE', 'ABS NEGATIVE', 'ABS BIPOLAR', 'ABS POSITIVE');
const VOICE_OF = list('FIRST', 'OLDEST', 'NEWEST'), SYNC = list('LOCAL', 'CLOCK', 'MIDI');
const WAVES = list('SQUARE', 'SAW', 'TRI', 'SINE', 'RANDOM', 'NOISE');
const OSC1_DEST = list('FREQUENCY', 'SQR WAVE LVL', 'PULSE WIDTH', 'OSC2->PWM', 'OSC2->LIN FM', 'OSC2->EXP FM', 'NZEXT->PWIDTH', 'NZEXT->LIN FM', 'NZEXT->EXP FM');
const OSC2_DEST = list('FREQUENCY', 'SQR WAVE LVL', 'PULSE WIDTH', 'NZEXT->PWIDTH', 'NZEXT->EXP FM');
const LFO_DEST = list('FREQUENCY', 'DELAY', 'AMPLITUDE', 'PHASE', 'PULSE WIDTH', 'OFFSET');
const ENV_DEST = list('DELAY TIME', 'ATTACK TIME', 'DECAY 1 TIME', 'DECAY 2 TIME', 'REL 1 TIME', 'REL 2 TIME', 'ENV LEVEL', 'SUS LEVEL');
const LOOP_POINTS = [[1, 'DEL'], [2, 'ATK'], [3, 'D1'], [4, 'D2'], [5, 'SUS'], [6, 'R1']];
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteText = (n) => `${NOTES[n % 12]} ${Math.floor(n / 12) - 1}`;
export const KEYS = Array.from({ length: 128 }, (_, n) => [n, `${String(n).padStart(3, '0')} ${noteText(n)}`]);
export const OUTPUTS = list('-OFF-', 'MAIN', 'AUX');
export const MIDI_CHANNELS = Array.from({ length: 16 }, (_, i) => [i, `${i + 1}`]);
const plain = (n, from = 0) => Array.from({ length: n }, (_, i) => [i, `${i + from}`]);

// ---------------------------------------------------------------- numbers as the display writes them
const num = (t) => { const m = /[-+]?\d*\.?\d+/.exec(String(t).replace(',', '.')); return m ? Number(m[0]) : NaN; };
const fixed = (x) => { const t = x.toFixed(2); return t === '-0.00' ? '0.00' : t; };
/** A share of `full`: 100.00 at it. */
const share = (full, min, max, extra = {}) => ({ min, max, format: (v) => fixed((v / full) * 100), parse: (t) => Math.round((num(t) / 100) * full), ...extra });
// the divisors are the OS's own: they decide the last digit
const PCT = share(65535, 0, 65535), PCT15 = { ...share(32767, 0, 32768), format: (v) => fixed(Math.min(100, v / 327.67)) }, PCT15M = share(32768, 0, 32767);
const LVL = { ...PCT15, max: 32767 };
const BIP = share(32767, -32767, 32767, { center: 0 }), CTL = control(163.83);
/** Levels whose knob ends at 16384 (100.00) while new programs hold 32767, which the display shows as 100.00 too. */
function control(one) {
  return { min: -32767, max: 32767, center: 0, format: (v) => (Math.abs(v) > 16384 ? `${v < 0 ? '-' : ''}100.00 x${(Math.abs(v) / 16384).toFixed(2)}` : fixed(Math.max(-100, Math.min(100, v / one)))),
    parse: (t) => { const m = /x\s*([\d.]+)\s*$/i.exec(String(t)); return Math.round((num(t) / 100) * (m ? 16384 * Number(m[1]) : 16383)); }, help: '-100.00 to 100.00 as on the unit; "100.00 x2.00" is twice that, as in a new program (the unit shows 100.00 for it)' };
}
/** The same for amounts kept as half of what the edit message carries, some a little finer. */
const HALF = { ...BIP, format: (v) => fixed(Math.max(-100, Math.min(100, (v * 2) / 655.35))) }, HALF6 = { ...BIP, format: (v) => fixed((v * 2) / 655.36) };
const CTL4 = control(163.835);
const PAN = { min: 0, max: 65535, center: 32768, format: (v) => fixed(Math.max(-100, (v - 32768) / 327.67)), parse: (t) => Math.max(0, Math.min(65535, Math.round(num(t) * 327.67) + 32768)) };
const BIPOLAR = { ...PAN, format: (v) => fixed((v - 32768) / 327.675) };
/** Times count in steps of 2 ms: OFF, 2M ... 998M, 1.00S ... */
export const timeText = (v) => (v === 0 ? 'OFF' : v < 500 ? `${v * 2}M` : `${((v * 2) / 1000).toFixed(2)}S`);
const parseTime = (t) => { const s = String(t).trim(), n = num(s); return /^off/i.test(s) ? 0 : Math.round((/^[-+\d.,\s]+s/i.test(s) ? n * 1000 : n) / 2); };
const TIME_HELP = 'Off, milliseconds (200M) or seconds (1.50S), in steps of 2 ms';
const TIME = (min = 0, max = 65535) => ({ min, max, format: timeText, parse: parseTime, help: TIME_HELP, scale: 'log' });
const bpmText = (v) => (30000 / Math.max(50, v)).toFixed(2);
const BPM = (min) => ({ min, max: 65535, format: bpmText, parse: (t) => Math.round(30000 / num(t)), help: 'Beats per minute', scale: 'log' });
const hz = (base, digits) => ({ format: (v) => `${(base / Math.max(1, v)).toFixed(digits)}Hz`, parse: (t) => Math.round(base / num(t)), scale: 'log' });
/** The LFO rate: four digits after the point, seven where it is slower. */
export const lfoRate = (v) => { const x = 500 / Math.max(1, v); return `${x.toFixed(x > 0.21 ? 4 : 7)}Hz`; };
const kHz = (top, octaves) => ({ min: 0, max: 65535, format: (v) => `${(top * 2 ** (((v - 65535) / 65536) * octaves)).toFixed(4)}`, parse: (t) => { const x = num(t) / (/\d\s*h/i.test(String(t)) ? 1000 : 1); return Math.round((Math.log2(x / top) / octaves) * 65536 + 65535); }, help: 'kHz; 440 Hz is taken too' });
const signed = (n, help) => ({ min: -n, max: n, center: 0, ...(help ? { help } : {}) });
const TICK = { 1: '1 Tick', 2: '32nd Trip', 3: '32nd Note', 4: '16th Trip', 6: '16th Note', 8: '8th Trip', 9: 'Dot 16th', 12: '8th Note', 16: 'Qtr Trip', 18: 'Dot 8th', 24: 'Qtr Note', 32: 'Half Trip', 36: 'Dot Qtr', 48: 'Half Note', 72: 'Dot Half' };
/** A length in clock ticks, 96 to the bar. */
export function tickText(v) {
  const bars = Math.floor(v / 96), rest = v % 96, tail = rest ? TICK[rest] ?? `${rest} Ticks` : '';
  return !bars ? tail : !rest ? `${bars} Bar${bars > 1 ? 's' : ''}` : `${bars}${bars > 1 ? 'Brs' : 'Bar'}+${tail}`;
}
const TICKS = { min: 2, max: 11904, format: (v) => `${v} (${tickText(v)})`, parse: (t) => { const s = String(t).trim().toLowerCase(), m = /^(\d+)\s*(bar|br)/.exec(s), named = Object.entries(TICK).find(([, x]) => x.toLowerCase() === s); return named ? Number(named[0]) : m ? Number(m[1]) * 96 : Math.round(num(s)); }, help: 'Clock ticks: 24 a quarter note, 96 a bar', scale: 'log' };
/** A step of the sequencer or the arpeggiator: a longer one is not kept when the program is stored (one byte). */
const STEP_TICKS = { ...TICKS, max: 255 };
const o = (options, help) => ({ options, ...(help ? { help } : {}) });
const h = (spec, help) => ({ ...spec, help });

// ---------------------------------------------------------------- rows
const rows = [];
let section = '', group = '';
const at = (s, g) => { section = s; group = g; };
/** A typed text the unit can show gives a value with just that text, not the one beside it. */
const exact = (format, parse) => (t) => { const v = parse(t), n = num(t), as = (x) => num(format(x)); if (!Number.isFinite(v) || as(v) === n) return v; for (const k of [1, -1, 2, -2, 3, -3]) if (as(v + k) === n) return v + k; return v; };
function row(key, label, pc, store, spec, more = {}) {
  const r = { key, label, section, group, pc, ...store, ...spec, ...more };
  if (r.format && r.parse && !r.options) r.parse = exact(r.format, r.parse);
  rows.push(r);
  return r;
}

// Control routes: 35 of 16 bytes from byte 116. Each has an amount, most a source, an offset and a destination of their own;
// all have a second source that scales them (the CROUTE page: the knobs there act on the route chosen last).
export const ROUTES = 35, routeAt = (n) => 116 + 16 * n;
const croute = (n, knob) => (v) => [[36, 4, n], [36, knob, v]];
/** pcs: { src, lvl, ofs, dst, on }: the [page, knob] of what the route has. */
function route(n, key, name, pcs, x = {}) {
  const a = routeAt(n);
  // a filter 1 route to resonance is kept the other way round: the unit turns it over when the destination changes
  const turn = (d) => (x.inverse && d[a + 7] === 1 ? -1 : 1);
  const amount = (off) => ({ at: a + off, get: (d) => { const v = s16(d, a + off) * turn(d); return v === 0 ? 0 : v; }, set: (d, v) => put16(d, a + off, v * turn(d)) });
  const r = (k, label, pc, store, spec, more) => row(`${key}.${k}`, label, pc, store, spec, { route: name, ...more });
  if (pcs.src) r('src', 'Source', pcs.src, U8(a + 6), { options: SOURCES });
  if (pcs.lvl) r('lvl', 'Level', pcs.lvl, x.inverse ? { ...amount(0), wire: same } : S16(a), x.level ?? BIP);
  if (pcs.ofs) r('ofs', 'Offset', pcs.ofs, x.inverse ? { ...amount(2), wire: twice } : H(a + 2), HALF);
  if (pcs.dst) r('dst', 'To', pcs.dst, U8(a + 7), { options: x.dest }, x.inverse ? { set: (d, v) => { const was = turn(d); d[a + 7] = v; if (turn(d) !== was) for (const off of [0, 2]) put16(d, a + off, -s16(d, a + off)); }, wire: same } : {});
  if (pcs.on) r('on', 'On', pcs.on, BITS(a + 9, 1, true), { options: OFF_ON });
  r('csrc', 'Control', null, U8(a + 8), { options: SOURCES, help: 'A second source that scales this modulation' }, { edits: croute(n, 1) });
  r('clvl', 'Control level', null, S16(a + 4), CTL, { edits: croute(n, 2) });
  // the envelopes' own routes take no switch: it can only come with a stored program
  r('con', 'Control on', null, BITS(a + 9, 2, true), { options: OFF_ON }, n >= 30 ? { readOnly: true, edits: () => [], help: 'This route\'s control is always on' } : { edits: croute(n, 3) });
}
const three = (page, first) => [0, 1, 2].map((i) => Object.fromEntries(Object.entries(first).map(([k, c]) => [k, [page, c + i]])));

// ---- oscillators
for (const [n, page] of [[1, 15], [2, 16]]) {
  const tune = n === 1 ? 958 : 964, id = `o${n}`;
  at(`osc${n}`, 'Tune');
  row(`${id}.semi`, 'Semitones', [page, 0], S16(tune), { min: -60, max: 60, center: 0 }, { derive: `pitch${n}` });
  row(`${id}.cents`, 'Cents', [page, 1], S16(tune + 2), { min: -100, max: 100, center: 0 }, { derive: `pitch${n}` });
  row(`${id}.fine`, 'Fine', [page, 2], S16(tune + 4), { min: -100, max: 100, center: 0 }, { derive: `pitch${n}` });
  row(`${id}.onepitch`, '1 pitch', [page, 3], BITS(1939, n === 1 ? 0x20 : 0x40), h(o(OFF_ON), 'On: every key plays the same pitch'));
  if (n === 2) row('o2.sync', 'Sync', [16, 23], CODES(114, 6, [[0, 0], [1, 4], [2, 2]]), o(list('-OFF-', 'HARD', 'SOFT')));
  at(`osc${n}`, 'Waves');
  const wave = n === 1 ? { byte: 115, sin: 0x10, tri: 0x20, saw: 0xc0, pc: 21, level: 86, width: 76 } : { byte: 114, sin: 0x08, tri: 0x10, saw: 0x60, pc: 8, level: 90, width: 78 };
  row(`${id}.sin`, 'Sine', [page, wave.pc], BITS(wave.byte, wave.sin), o(OFF_ON));
  row(`${id}.tri`, 'Triangle', [page, wave.pc + 1], BITS(wave.byte, wave.tri), o(OFF_ON));
  row(`${id}.saw`, 'Saw', [page, wave.pc + 2], BITS(wave.byte, wave.saw), o(list('-OFF-', '-POS-', '-NEG-')));
  row(`${id}.sqr`, 'Square level', [page, wave.pc + 4], U16(wave.level), h(LVL, 'The unit\'s Square button sets it to 0 or 100'));
  row(`${id}.width`, 'Pulse width', [page, n === 1 ? 27 : 14], U16(wave.width), PCT);
  row(`${id}.cv`, 'CV in', [page, n === 1 ? 26 : 13], BITS(113, n === 1 ? 8 : 0x10), o(OFF_ON, 'The voltage at the CV input moves the pitch'));
  if (n === 1) {
    at('osc1', 'Osc 2 to osc 1');
    row('o1.o2lin', 'Linear FM', [15, 13], U16(62), PCT);
    row('o1.o2exp', 'Exponential FM', [15, 14], U16(64), PCT);
    row('o1.o2pwm', 'Pulse width', [15, 15], U16(60), PCT);
    row('o1.assign', 'Osc 2 FM knob', [15, 16], U8(1945), o(list('NONE', 'LINFM', 'EXPFM', 'LIN+EXP', 'PWID', 'LIN+PWID', 'EXP+PWID', 'ALL'), 'What the FM knob on the panel turns'));
    at('osc1', 'Noise / external');
    row('o1.nzsrc', 'Source', [15, 5], BITS(115, 3), o(list('WHT NZ', 'PNK NZ', 'RED NZ', 'OSC1')));
    row('o1.nzlin', 'Osc 1 linear FM', [15, 6], U16(72), PCT);
    row('o1.nzexp', 'Osc 1 exp. FM', [15, 7], U16(74), PCT);
    row('o1.nzpwm', 'Osc 1 pulse width', [15, 8], U16(70), PCT);
    row('o1.nzexp2', 'Osc 2 exp. FM', [15, 9], U16(68), PCT);
    row('o1.nzpwm2', 'Osc 2 pulse width', [15, 10], U16(66), PCT);
  }
  at(`osc${n}`, 'Modulation');
  three(page, n === 1 ? { src: 48, lvl: 63, ofs: 58, dst: 53, on: 43 } : { src: 34, lvl: 46, ofs: 42, dst: 38, on: 30 }).forEach((p, i) => route((n === 1 ? 1 : 4) + i, `${id}.m${i + 1}`, `Mod ${i + 1}`, p, { dest: n === 1 ? OSC1_DEST : OSC2_DEST }));
  if (n === 1) route(0, 'o1.fm', 'FM mod', { src: [15, 46], lvl: [15, 61], ofs: [15, 56], dst: [15, 51], on: [15, 41] }, { dest: list('OSC2->LIN FM', 'OSC2->EXP FM', 'OSC2->PWIDTH') });
  route(n === 1 ? 28 : 29, `${id}.pw`, 'PW mod', n === 1 ? { src: [15, 47], lvl: [15, 62], ofs: [15, 57], on: [15, 42] } : { src: [16, 33], lvl: [16, 45], ofs: [16, 41], on: [16, 29] }, { level: CTL4 });
  route(n === 1 ? 30 : 31, `${id}.e1`, 'Envelope 1', n === 1 ? { lvl: [15, 33], ofs: [15, 34], on: [15, 32] } : { lvl: [16, 20], ofs: [16, 21], on: [16, 19] });
}

// ---- mixer before the filters
at('mixer', 'Levels');
row('x.o1', 'Osc 1', [17, 8], U16(94), PCT15);
row('x.s1', 'Sub osc 1', [17, 9], U16(84), PCT15);
row('x.o2', 'Osc 2', [17, 10], U16(98), PCT15);
row('x.s2', 'Sub osc 2', [17, 11], U16(88), PCT15);
row('x.ring', 'Ring mod', [17, 12], U16(96), PCT15);
row('x.nz', 'Noise / external', [17, 7], U16(18), PCT15);
row('x.nzsrc', 'Noise / external source', [17, 6], { at: 110, get: (d) => (d[110] & 0x80 ? (d[111] & 3) + 1 : 0), set: (d, v) => { d[110] = (d[110] & 0x7f) | (v ? 0x80 : 0); if (v) d[111] = (d[111] & 0xfc) | (v - 1); }, wire: same }, o(list('OFF', 'WHITE', 'PINK', 'RED', 'EXTERNL')));
row('x.audin', 'Audio in', [17, 13], BITS(110, 1), o(OFF_ON));
row('x.fbk', 'Filter feedback', [17, 52], BITS(111, 4), o(OFF_ON, 'The FILTFBK switch of the mixer page'));
at('mixer', 'Modulation');
[['x.o1m', 'Osc 1', 7, 27], ['x.s1m', 'Sub osc 1', 8, 29], ['x.o2m', 'Osc 2', 9, 28], ['x.s2m', 'Sub osc 2', 10, 30], ['x.ringm', 'Ring mod', 11, 31], ['x.nzm', 'Noise / external', 12, 32]].forEach(([key, name, n, c]) => route(n, key, name, { src: [17, c], lvl: [17, c + 6], ofs: [17, c + 12], on: [17, c + 18] }));

// ---- filters
const RESONANCE = { at: 26, get: (d) => 32768 - u16(d, 26), set: (d, v) => put16(d, 26, 32768 - v), wire: (v) => 32768 - v };
for (const [n, page, freq, track] of [[1, 18, 22, 1796], [2, 19, 24, 1798]]) {
  const id = `f${n}`, c = n === 1 ? { env: 6, eofs: 7, key: 4, kofs: 5, route: 9 } : { env: 7, eofs: 8, key: 5, kofs: 6, route: 9 };
  at(`filt${n}`, 'Filter');
  row(`${id}.freq`, 'Frequency', [page, 0], U16(freq), n === 1 ? kHz(22.34823, 10) : kHz(44.6960, 11));
  row(`${id}.res`, 'Resonance', [page, 1], n === 1 ? RESONANCE : U16(36), n === 1 ? { ...PCT15, format: (v) => (Math.floor((v / 327.68) * 100 + 0.2001) / 100).toFixed(2) } : { ...PCT15, format: PCT15M.format });
  if (n === 2) row('f2.in', 'Input', [19, 4], CODES(110, 0x74, [[0, 0x04], [1, 0x44], [2, 0x20], [3, 0x14]]), o(list('*OFF*', 'MIX', 'NOTCH', 'BANDPASS'), 'What of filter 1 goes into filter 2'));
  row(`${id}.key`, 'Key tracking', [page, c.key], S16(track), BIP);
  row(`${id}.kofs`, 'Key offset', [page, c.kofs], S8(n === 1 ? 1800 : 1801), signed(127));
  if (n === 1) row('f1.cvin', 'CV in level', [18, 8], U16(20), { ...PCT15, format: PCT15M.format });
  row(`${id}.ext`, 'CV source', [page, c.route], BITS(111, n === 1 ? 0x18 : 0x60), o(list('-OFF-', 'EXT IN', 'FILTFM', 'EXT IN+FILTFM')));
  at(`filt${n}`, 'Modulation');
  three(page, { src: 18, lvl: 27, ofs: 24, dst: 21, on: 30 }).forEach((p, i) => route((n === 1 ? 13 : 16) + i, `${id}.m${i + 1}`, `Mod ${i + 1}`, p, { dest: list('FREQUENCY', 'RESONANCE'), inverse: n === 1 }));
  route(n === 1 ? 32 : 33, `${id}.e2`, 'Envelope 2', { lvl: [page, c.env], ofs: [page, c.eofs] }, { level: PCT15M });
}

// ---- mixer after the filters, the voice's output
at('post', 'Levels');
row('p.f1lp', 'Filter 1 LP', [20, 6], U16(30), PCT15);
row('p.f1hp', 'Filter 1 HP', [20, 7], U16(28), PCT15);
row('p.f1bp', 'Filter 1 BP', [20, 8], U16(32), PCT15);
row('p.f1inv', 'BP phase', [20, 9], BITS(110, 8), o(list('BP NORMAL', 'BP INVERT')));
row('p.f1mix', 'Filter 1 mix', [20, 5], H(948), HALF);
row('p.f2lp', 'Filter 2 LP', [20, 10], U16(34), PCT15);
row('p.pre', 'Pre filter', [20, 11], U16(92), h(PCT15, 'The sines and the ring modulator, past the filters'));
row('p.src', 'Pre filter source', [20, 12], BITS(113, 7), o(list('-OFF-', 'OSC1 SIN', 'OSC2 SIN', 'OSC1+OSC2 SIN', 'RING MOD', 'OSC1 SIN+RING', 'OSC2 SIN+RING', 'ALL')));
at('post', 'Voice output');
row('p.level', 'Level', [24, 0], U16(660), h(LVL, 'The program\'s level; envelope 3 plays it'));
row('p.pan', 'Pan', [24, 1], U16(950), PAN);
row('p.out', 'Program output', [24, 6], BITS(1944, 3), o(OUTPUTS));
row('p.vout', 'Voice outputs', [24, 7], BITS(1944, 0x10), o(OFF_ON, 'Each voice also leaves by its own jack on the back'));
at('post', 'Modulation');
[['p.m1', 'Filter 1 LP', 19], ['p.m2', 'Filter 1 HP', 20], ['p.m3', 'Filter 1 BP', 21], ['p.m4', 'Filter 1 mix', 22], ['p.m5', 'Filter 2 LP', 23], ['p.m6', 'Pre filter', 24]].forEach(([key, name, n], i) => route(n, key, name, { src: [20, 25 + i], lvl: [20, 31 + i], ofs: [20, 37 + i], on: [20, 43 + i] }));
route(25, 'p.m7', 'Pan', { src: [24, 8], lvl: [24, 11], ofs: [24, 10], dst: [24, 9], on: [24, 12] }, { dest: list('MAIN OUT PAN', 'AUX OUT PAN') });
route(34, 'p.e3', 'Envelope 3', {});

// ---- LFOs: 52 bytes each from byte 1116, pages 8-10
export const lfoAt = (k) => 1116 + 52 * k;
for (let k = 0; k < 3; k++) {
  const b = lfoAt(k), page = 8 + k, id = `l${k + 1}`, r = (key, ...x) => row(`${id}.${key}`, ...x);
  at(`lfo${k + 1}`, 'Wave');
  r('rate', 'Rate', [page, 10], U16(b + 16), { min: 20, max: 65535, format: lfoRate, parse: (t) => Math.round(500 / num(t)), help: 'Hz, 25 to 0.0076', scale: 'log' }, { derive: `lfo${k}` });
  r('shape', 'Shape', [page, 16], BITS(b + 32, 7), o(WAVES), { derive: `lfo${k}` });
  r('delay', 'Delay', [page, 17], U16(b + 18), TIME());
  r('phase', 'Phase', [page, 18], U16(b + 12), { min: 0, max: 65535, format: (v) => ((v / 65535) * 360).toFixed(3), parse: (t) => Math.round((num(t) / 360) * 65535), help: 'Degrees' });
  r('duty', 'Pulse width', [page, 19], U16(b + 30), { ...PCT, format: (v) => `${PCT.format(v)}%`, help: 'Square, saw and triangle' }, { derive: `lfo${k}` });
  r('offset', 'Offset', [page, 20], H(b + 20), HALF);
  r('pol', 'Polarity', [page, 21], CODES(b + 32, 0x18, [[0, 0], [1, 8], [-1, 0x10]]), o([[-1, '-NEG-'], [0, 'BI-POL'], [1, '-POS-']]));
  r('level', 'Level', [page, 22], U16(b + 14), PCT, { derive: `lfo${k}` });
  r('free', 'Free run', [page, 8], BITS(b + 32, 0x20), o(OFF_ON));
  at(`lfo${k + 1}`, 'Sync');
  r('sync', 'Sync', [page, 24], BITS(b + 33, 6), o(SYNC, 'LOCAL: its own rate. CLOCK: the program\'s tempo. MIDI: MIDI clock'));
  r('ticks', 'Period', [page, 25], U16(b + 28), TICKS);
  at(`lfo${k + 1}`, 'Trigger');
  r('trsrc', 'Source', [page, 4], U8(b + 34), o(SOURCES));
  r('trlvl', 'Level', [page, 5], H(b + 22), HALF);
  r('trpol', 'Type', [page, 6], U8(b + 35), o(TRIG_TYPES));
  r('tron', 'On', [page, 3], BITS(b + 32, 0x80, true), o(OFF_ON));
  r('trvox', 'Starts', [page, 7], BITS(b + 33, 1), o(list('ON TRIG', 'ON VOX')));
  at(`lfo${k + 1}`, 'Modulation');
  r('msrc', 'Source', [page, 12], U8(b + 36), o(SOURCES));
  r('mlvl', 'Level', [page, 15], S16(b + 24), BIP);
  r('mofs', 'Offset', [page, 14], H(b + 26), HALF);
  r('mdst', 'To', [page, 13], U8(b + 37), o(LFO_DEST));
  r('mon', 'On', [page, 11], BITS(b + 32, 0x40, true), o(OFF_ON));
}

// ---- envelopes: 88 bytes each from byte 1272, pages 21-23
export const envAt = (k) => 1272 + 88 * k;
export const ENV_STAGES = [['a', 'Attack', 1, 2, 55], ['d1', 'Decay 1', 2, 4, 56], ['d2', 'Decay 2', 3, 6, 57], ['r1', 'Release 1', 4, 12, 58], ['r2', 'Release 2', 5, 16, 59]]; // key, name, knob, time, curve
for (let k = 0; k < 3; k++) {
  const e = envAt(k), page = 21 + k, id = `e${k + 1}`, sec = `env${k + 1}`, r = (key, ...x) => row(`${id}.${key}`, ...x), loop = { derive: `env${k}` };
  // the third envelope keeps its levels from half to full
  const level = (off) => (k === 2 ? { at: e + off, get: (d) => Math.max(0, u16(d, e + off) - 0x8000), set: (d, v) => put16(d, e + off, v + 0x8000), wire: (v) => v * 2 + (v === 32767 ? 1 : 0) } : U16(e + off));
  const LEVEL = k === 2 ? PCT15M : BIPOLAR; // the first two go below zero
  at(sec, 'Stages');
  r('delay', 'Delay', [page, 0], U16(e), TIME());
  for (const [key, name, knob, time, curve] of ENV_STAGES) {
    const min = key === 'a' || key === 'r2' ? 1 : 0;
    r(key, name, [page, knob], U16(e + time), TIME(min), loop);
    r(`${key}c`, `${name} curve`, null, U8(e + curve), o(CURVES), { edits: (v, d) => [[page, knob, u16(d, e + time)], [page, 6, v]] });
  }
  r('d2l', 'Decay 2 level', [page, 7], level(8), LEVEL, loop);
  r('sus', 'Sustain level', [page, 8], level(10), LEVEL, loop);
  r('r2l', 'Release 2 level', [page, 9], level(14), LEVEL, loop);
  at(sec, 'Output');
  r('level', 'Level', [page, 11], U16(e + 20), { ...PCT, format: (v) => fixed(v / 655) });
  r('offset', 'Offset', [page, 10], H(e + 34), HALF6);
  if (k < 2) r('pol', 'Polarity', [page, 12], CODES(e + 53, 8, [[1, 8], [-1, 0]]), o([[-1, 'NEGWAV'], [1, 'POSWAV']]));
  at(sec, 'Dynamics');
  r('reset', 'Reset', [page, 42], BITS(e + 61, 0x30), o(list('NORMAL', 'LEGATO', 'REASGN', 'ANALOG')));
  r('susped', 'Sustain pedal', [page, 43], BITS(e + 53, 0x40), o(OFF_ON));
  r('keytrk', 'Key tracking', [page, 44], H(e + 40), HALF);
  r('base', 'Base key', [page, 45], U8(e + 72), { options: KEYS });
  r('lvltrk', 'Level tracking', [page, 46], H(e + 42), HALF);
  r('velmod', 'Velocity', [page, 47], H(e + 48), HALF);
  r('relmod', 'Release velocity', [page, 48], H(e + 50), HALF);
  at(sec, 'Loop');
  r('ls', 'Start', [page, 35], BITS(e + 65, 0x0f), o(LOOP_POINTS.slice(0, 5)), { ...loop, relayout: true, set: (d, v) => setLoop(d, k, v, null) });
  r('le', 'End', [page, 36], BITS(e + 65, 0x70), o(LOOP_POINTS.slice(1)), { ...loop, relayout: true, set: (d, v) => setLoop(d, k, null, v) });
  r('lcount', 'Count', [page, 37], U8(e + 54), { min: 0, max: 255, format: countText, parse: parseCount });
  r('ltype', 'Direction', [page, 38], CODES(e + 53, 0x30, [[1, 0x10], [0, 0], [-1, 0x20]]), o([[1, 'FORWRD'], [0, 'ROKROL'], [-1, 'REVERS']]));
  r('smooth', 'Smooth time', [page, 39], U16(e + 18), TIME(1), loop);
  r('smcurve', 'Smooth curve', [page, 40], U8(e + 60), o(CURVES));
  at(sec, 'Trigger');
  r('mode', 'Mode', [page, 24], BITS(e + 61, 0x0f), o(list('NORM 1', 'NORM 2', 'FRERUN', 'FR-SUS', 'SUSREL', 'MODTRG', 'MOD-TG')));
  // choosing another source switches the trigger off on the unit: On is sent again after it
  r('trsrc', 'Source', [page, 25], U8(e + 62), o(SOURCES), { edits: (v, d) => [[page, 25, v], [page, 28, d[e + 53] & 0x80 ? 0 : 1]] });
  r('trlvl', 'Level', [page, 26], H(e + 36), HALF);
  r('trpol', 'Type', [page, 27], BITS(e + 52, 7), o(TRIG_TYPES));
  r('tron', 'On', [page, 28], BITS(e + 53, 0x80, true), o(OFF_ON));
  r('resrc', 'Retrigger source', [page, 29], U8(e + 63), o(SOURCES), { edits: (v, d) => [[page, 29, v], [page, 33, d[e + 52] & 8 ? 0 : 1]] });
  r('restage', 'Retrigger stage', [page, 30], U8(e + 64), o(LOOP_POINTS));
  r('relvl', 'Retrigger level', [page, 31], H(e + 38), HALF);
  r('repol', 'Retrigger type', [page, 32], BITS(e + 52, 0x70), o(TRIG_TYPES));
  r('reon', 'Retrigger on', [page, 33], BITS(e + 52, 8, true), o(OFF_ON));
  at(sec, 'Modulation');
  for (let m = 0; m < 3; m++) {
    const mod = (key, ...x) => { r(`m${m + 1}.${key}`, ...x, { route: `Mod ${m + 1}` }); };
    mod('src', 'Source', [page, 52 + m], U8(e + 66 + m), o(SOURCES));
    mod('lvl', 'Level', [page, 61 + m], S16(e + 22 + 2 * m), BIP);
    mod('ofs', 'Offset', [page, 58 + m], H(e + 28 + 2 * m), HALF);
    mod('dst', 'To', [page, 55 + m], U8(e + 69 + m), o(ENV_DEST));
    mod('on', 'On', [page, 49 + m], BITS(e + 53, 1 << m, true), o(OFF_ON));
  }
}
function countText(v) { return v === 0 ? '-OFF-' : v === 255 ? 'INFINT' : `${v}`; }
function parseCount(t) { const s = String(t).trim(); return /^-?off/i.test(s) ? 0 : /^inf/i.test(s) ? 255 : Math.round(num(s)); }

// ---- sample and hold, tracking generator
at('shtrack', 'Sample & hold');
row('h.rate', 'Rate', [11, 15], U16(1536), { min: 5, max: 32768, ...hz(500, 2), help: 'Hz' });
row('h.src', 'Input', [11, 2], U8(1552), o(SOURCES));
row('h.lvl', 'Input level', [11, 4], S16(1544), BIP);
row('h.ofs', 'Input offset', [11, 3], H(1542), HALF);
row('h.on', 'On', [11, 5], BITS(1554, 1), o(OFF_ON));
row('h.sync', 'Sync', [11, 21], BITS(1555, 6), o(SYNC));
row('h.ticks', 'Step', [11, 22], U16(1548), TICKS);
at('shtrack', 'S&H trigger');
row('h.trsrc', 'Source', [11, 8], U8(1550), o(SOURCES));
row('h.trlvl', 'Level', [11, 9], H(1546), HALF);
row('h.trpol', 'Type', [11, 10], U8(1553), o(TRIG_TYPES));
row('h.tron', 'On', [11, 11], BITS(1554, 4, true), o(OFF_ON));
row('h.smp', 'Sample on trigger', [11, 12], BITS(1555, 8), o(OFF_ON));
row('h.vox', 'Trigger with voice', [11, 6], BITS(1555, 1), o(OFF_ON));
at('shtrack', 'S&H modulation');
row('h.msrc', 'Source', [11, 16], U8(1551), o(SOURCES));
row('h.mlvl', 'Level', [11, 18], S16(1540), BIP);
row('h.mofs', 'Offset', [11, 17], H(1538), HALF);
row('h.mon', 'On', [11, 19], BITS(1554, 2, true), o(OFF_ON));

export const TRACK = { slope: 972, y: 1036, x: 1068, type: 1105, size: 1106, points: 16 };
at('shtrack', 'Tracking generator');
row('t.src', 'Input', [13, 2], U8(1104), o(SOURCES));
row('t.lvl', 'Input level', [13, 3], S16(1100), BIP);
row('t.ofs', 'Input offset', [13, 4], H(1102), HALF);
row('t.on', 'On', [13, 6], BITS(1105, 2, true), o(OFF_ON));
row('t.quant', 'Quantize', [13, 5], BITS(1105, 1), o(OFF_ON, 'Output levels move to semitone steps'), { derive: 'track', relayout: true });
row('t.size', 'Points', [13, 7], U8(1106), { options: Array.from({ length: 15 }, (_, i) => [i + 1, `${i + 2} PTS`]) }, { derive: 'track', relayout: true });
at('shtrack', 'Tracking points');
const steps = (v) => `${Math.trunc((v * 2) / 546.1333 + Math.sign(v) * 0.01) || 0} S`;
for (let i = 0; i < TRACK.points; i++) {
  const beyond = (d) => i > d[TRACK.size], point = { route: `Point ${i + 1}`, derive: 'track' };
  row(`t.x${i + 1}`, 'Input', null, H(TRACK.x + 2 * i), HALF, { ...point, wire: twice, edits: (v, d) => [[13, 8, i], [13, 11, s16(d, TRACK.x + 2 * i) * 2]], set: (d, v) => put16(d, TRACK.x + 2 * i, clampX(d, i, v)), hiddenBy: beyond, view: (d) => rangeX(d, i) });
  row(`t.y${i + 1}`, 'Output', null, H(TRACK.y + 2 * i), HALF, { ...point, wire: twice, edits: (v) => [[13, 8, i], [13, 10, v * 2]], hiddenBy: beyond, view: (d) => (d[TRACK.type] & 1 ? { format: steps, parse: (t) => Math.round((num(t) * 546.1333) / 2) } : {}) });
}
/** A point's input stays between its neighbours', with a small gap; whole halves, so that the unit has nothing to move. */
export function rangeX(d, i) {
  const lo = i > 0 ? s16(d, TRACK.x + 2 * (i - 1)) * 2 + 0x33d : -65534, hi = i < d[TRACK.size] ? s16(d, TRACK.x + 2 * (i + 1)) * 2 - 0x33d : 65534;
  return { min: Math.min(Math.ceil(lo / 2), Math.floor(hi / 2)), max: Math.floor(hi / 2) };
}
export function clampX(d, i, v) { const { min, max } = rangeX(d, i); return Math.min(max, Math.max(min, v)); }

// ---- keyboard mode, portamento, wheels, smoothing
at('keys', 'Keyboard mode');
row('k.poly', 'Voices', [29, 2], BITS(1939, 0x80), o(list('POLY', 'MONO')));
row('k.mono', 'Mono voice', [29, 5], BITS(1939, 0x0f), { options: Array.from({ length: 16 }, (_, i) => [i, `V ${i + 1}`]) });
row('k.unison', 'Unison', [29, 3], U8(1941), o(list('-OFF-', 'STACK', ...Array.from({ length: 15 }, (_, i) => `-${i + 2}-`)), 'Voices for each key; STACK: all of them'));
row('k.detune', 'Detune', [29, 0], U8(1942), { min: 0, max: 100 });
row('k.assign', 'Voice assign', [29, 6], { ...U8(1940), get: (d) => d[1940] & 1 }, o(list('LOWEST', 'ROTARY')), { alsoGlobal: 51 });
at('keys', 'Portamento');
row('g.on', 'Portamento', [31, 7], BITS(1786, 1), o(OFF_ON));
row('g.time', 'Time', [31, 1], U16(1776), TIME(0, 15000));
row('g.curve', 'Curve', [31, 0], U8(1783), o(CURVES));
row('g.speed', 'Speed', [31, 13], BITS(1786, 0x80), o(list('OCTAVE', '1SPEED')));
row('g.mode', 'Mode', [31, 12], CODES(1786, 0x30, [[0, 0], [1, 0x10], [2, 0x20]]), o(list('NORMAL', 'LEGATO', 'LEGATO2')));
row('g.osc', 'Oscillators', [31, 10], { ...BITS(1786, 6), set: (d, v) => { d[1786] = (d[1786] & 0xf9) | (v << 1); d[1787] = v; } }, o(list('NONE', 'OSC1', 'OSC2', 'OSC1-2'), 'The unit sets Filters to the same; change that after it'));
row('g.filt', 'Filters', [31, 11], U8(1787), o(list('NONE', 'FILT1', 'FILT2', 'FLT1-2')));
row('g.start', 'Start from', [31, 15], U8(1784), o(list('LSTKEY', 'OFFSET', 'CHORD', 'OLDEST')));
row('g.startofs', 'Start offset', [31, 16], S8(1785), signed(127));
at('keys', 'Portamento modulation');
row('g.msrc', 'Source', [31, 3], U8(1782), o(SOURCES));
row('g.mlvl', 'Level', [31, 5], S16(1778), BIP);
row('g.mofs', 'Offset', [31, 4], H(1780), HALF);
row('g.mon', 'On', [31, 6], BITS(1786, 8, true), o(OFF_ON));
at('keys', 'Wheels');
const BEND = (off) => ({ at: off, get: (d) => Math.round(u16(d, off) / 100), set: (d, v) => put16(d, off, v * 100), wire: same });
row('w.up', 'Bend up', [30, 1], BEND(1808), { min: 0, max: 48, format: (v) => `+${v} ST` });
row('w.upc', 'Bend up curve', [30, 2], BITS(1813, 0xf0), o(CURVES));
row('w.down', 'Bend down', [30, 3], BEND(1810), { min: 0, max: 48, format: (v) => `-${v} ST`, parse: (t) => Math.abs(num(t)) });
row('w.downc', 'Bend down curve', [30, 4], BITS(1813, 0x0f), o(CURVES));
row('w.o1', 'Bend osc 1', [30, 5], BITS(1812, 1), o(OFF_ON));
row('w.o2', 'Bend osc 2', [30, 6], BITS(1812, 2), o(OFF_ON));
row('w.mod', 'Mod wheel range', [32, 3], U16(1832), PCT);
row('w.modc', 'Mod wheel curve', [32, 2], U8(1834), o(CURVES));
at('keys', 'Engine');
row('n.osc', 'Oscillator response', [14, 1], BITS(1907, 0x07), o(list('NORMAL', 'FAST', 'SMOOTH', 'MUSHY', 'ULTRA'), 'NORMAL (default), FAST pitch changes, SMOOTH pitch changes, MUSHY: super smooth PWM/LFO, ULTRA fast pitch changes'));
row('n.filt', 'Filter response', [14, 2], BITS(1907, 0x70), o(list('NORMAL', 'FAST', 'SLOW', 'MEDIUM', 'ULTRA'), 'NORMAL (default), FAST percussive, SLOW: warm pads, dark bass, MEDIUM percussive, ULTRA percussive'));

// ---- clock, sequencer, arpeggiator
export const CLOCK_ROWS = (base, key) => {
  row(`${key}.tempo`, 'Tempo', [5, 0], U16(base), BPM(60));
  row(`${key}.start`, 'Start', [5, 6], BITS(base + 9, 0x20), o(list('NORMAL', 'KEYDN')));
  row(`${key}.vox`, 'Modulated by', [5, 3], BITS(base + 9, 6), o(VOICE_OF, 'Which voice\'s modulation moves the tempo'));
};
at('seq', 'Clock');
CLOCK_ROWS(1568, 'c');
row('c.msrc', 'Mod source', [5, 9], U8(1574), o(SOURCES));
row('c.mlvl', 'Mod level', [5, 11], { ...U16(1570), set: (d, v) => put16(d, 1570, v === 32768 ? 32767 : v) }, { min: 0, max: 65535, format: (v) => fixed(v / 327.67), parse: (t) => Math.round(num(t) * 327.67) });
row('c.mofs', 'Mod offset', [5, 10], H(1572), HALF);
row('c.mon', 'Mod on', [5, 12], BITS(1577, 1, true), o(OFF_ON));
at('seq', 'Sequencer');
row('q.tempo', 'Tempo', [6, 4], U16(1588), BPM(50));
row('q.sync', 'Sync', [6, 13], BITS(1720, 3), o(SYNC, 'LOCAL: its own tempo. CLOCK: the program\'s tempo. MIDI: MIDI clock'));
row('q.ticks', 'Step', [6, 14], U16(1596), STEP_TICKS);
row('q.keytrig', 'Key trigger', [6, 5], BITS(1720, 0x10), o(OFF_ON));
row('q.length', 'Length', [6, 6], U8(1711), { options: Array.from({ length: 16 }, (_, i) => [i, `${i + 1} STP`]) }, { relayout: true });
row('q.loop', 'Loop type', [6, 7], S8(1712), o([[1, 'FORWRD'], [0, 'ROKROL'], [-1, 'REVERS']]));
row('q.count', 'Loop count', [6, 8], U8(1713), { min: 0, max: 255, format: countText, parse: parseCount });
row('q.legato', 'Mono legato', [6, 9], BITS(1720, 4), o(OFF_ON));
row('q.prog', 'Progressor', [6, 63], S8(1708), signed(127, 'Transposes the sequence by this at each cycle'));
row('q.pmin', 'Progressor min', [6, 64], S8(1710), signed(127));
row('q.pmax', 'Progressor max', [6, 65], S8(1709), signed(127));
at('seq', 'Steps');
/** A step's note as the display names it: C 0 is no change of the played key. */
export const stepNote = (v) => { const n = v >> 8; return `${NOTES[((n % 12) + 12) % 12]} ${Math.floor(n / 12)}`; };
const parseNote = (t) => { const m = /^\s*([a-g])\s*(#|b)?\s*(-?\d+)\s*$/i.exec(String(t)); return m ? Math.max(-32767, (NOTES.indexOf(m[1].toUpperCase()) + (m[2] === '#' ? 1 : m[2] ? -1 : 0) + 12 * Number(m[3])) * 256) : Math.round(num(t)); };
const stepRow = (i, key, label, first, store, spec) => row(`q.s${i + 1}.${key}`, label, null, store, spec, { route: `Step ${i + 1}`, step: [first, i] });
for (let i = 0; i < STEPS; i++) {
  stepRow(i, 'note', 'Note', 16, H(1598 + 2 * i), { min: -32767, max: 32767, center: 0, step: 256, format: stepNote, parse: parseNote, help: 'Steps on or off the key: C 0 is no change. Notes (D# 0)' });
  stepRow(i, 'vel', 'Velocity', 24, H(1630 + 2 * i), { min: -32767, max: 32767, center: 0, step: 512, format: velText, parse: (t) => Math.max(-32767, Math.min(32767, Math.round((num(t) - 64) * 512))), help: '0 to 127' });
  stepRow(i, 'gate', 'Gate', 32, H(1662 + 2 * i), { min: 0, max: 24997, format: (v) => gateText(v), parse: (t) => { const s = String(t), n = num(s); return Math.round((/[\d.]\s*s/i.test(s) && !/ms/i.test(s) ? n * 1000 : n) / 4); }, help: 'Milliseconds (200M) or seconds (1.50S)', scale: 'log' });
  row(`q.s${i + 1}.type`, 'Type', null, BITS(1700 + (i >> 1), i & 1 ? 0x10 : 0x01), o(list('REST', 'NOTE')), { route: `Step ${i + 1}`, step: [40, i] });
}
function velText(v) { return `${64 + (v >> 9)}`; }
function gateText(v) { const ms = v * 4; return ms < 1000 ? `${ms}M` : `${(ms / 1000).toFixed(2)}S`; }
at('seq', 'Sequencer trigger');
row('q.trsrc', 'Source', [6, 50], U8(1714), o(PROGRAM_SOURCES));
row('q.trlvl', 'Level', [6, 51], H(1592), HALF);
row('q.trpol', 'Type', [6, 52], U8(1716), o(TRIG_TYPES));
row('q.retrig', 'Retrigger', [6, 53], BITS(1720, 0x40), o(OFF_ON));
row('q.tron', 'On', [6, 49], BITS(1720, 0x20, true), o(OFF_ON));
row('q.trvox', 'Voice', [6, 54], U8(1717), o(VOICE_OF));
row('q.trmode', 'Mode', [6, 55], U8(1718), o(list('NORMAL', 'STAGE', 'ADVANC', 'RANDOM')));
at('seq', 'Sequencer modulation');
row('q.msrc', 'Source', [6, 57], U8(1715), o(SOURCES));
row('q.mlvl', 'Level', [6, 59], S16(1594), BIP);
row('q.mofs', 'Offset', [6, 58], H(1590), HALF);
row('q.mon', 'On', [6, 60], BITS(1720, 0x80, true), o(OFF_ON));
row('q.mvox', 'Voice', [6, 61], U8(1719), o(VOICE_OF));

at('arp', 'Arpeggiator');
row('a.tempo', 'Tempo', [7, 4], U16(1736), BPM(50));
row('a.sync', 'Sync', [7, 11], BITS(1749, 3), o(SYNC));
row('a.ticks', 'Step', [7, 12], U16(1744), STEP_TICKS);
row('a.length', 'Length', [7, 6], U16(1746), { min: 2, max: 65535, format: PCT.format, parse: PCT.parse, help: 'How much of a step a note sounds' });
row('a.type', 'Direction', [7, 7], U8(1754), o(list('FORWRD', 'REVERS', 'RNRINC', 'RNRCIR')));
row('a.octave', 'Octaves', [7, 8], S8(1755), signed(10));
row('a.center', 'Center', [7, 9], BITS(1749, 0x80), o(OFF_ON));
row('a.chord', 'Chord', [7, 3], BITS(1749, 0x20), o(OFF_ON));
row('a.prog', 'Progressor', [7, 28], S8(1751), signed(127, 'Transposes the arpeggio by this at each cycle'));
row('a.pmin', 'Progressor min', [7, 29], S8(1753), signed(127));
row('a.pmax', 'Progressor max', [7, 30], S8(1752), signed(127));
at('arp', 'Arpeggiator trigger');
row('a.trsrc', 'Source', [7, 15], U8(1756), o(PROGRAM_SOURCES));
row('a.trlvl', 'Level', [7, 16], H(1740), HALF);
row('a.trpol', 'Type', [7, 17], U8(1758), o(TRIG_TYPES));
row('a.retrig', 'Retrigger', [7, 18], BITS(1749, 0x10), o(OFF_ON));
row('a.tron', 'On', [7, 14], BITS(1748, 1, true), o(OFF_ON));
row('a.trvox', 'Voice', [7, 19], U8(1759), o(VOICE_OF));
row('a.trmode', 'Mode', [7, 20], U8(1760), o(list('NORMAL', 'ADVNCE')));
at('arp', 'Modulation');
row('a.msrc', 'Source', [7, 22], U8(1757), o(SOURCES));
row('a.mlvl', 'Level', [7, 24], S16(1742), BIP);
row('a.mofs', 'Offset', [7, 23], H(1738), HALF);
row('a.mon', 'On', [7, 25], BITS(1748, 2, true), o(OFF_ON));
row('a.mvox', 'Voice', [7, 26], U8(1750), o(VOICE_OF));

// ---- effects
/** The distortion level is kept as a gain from FFFFh (0) down to 1F0Ah (100); many factory programs hold 0000h, shown as 100
 * too. The unit ignores an edit whose value is the number it holds as the gain: another value goes before it. */
export const distStored = (v) => (v <= 0 ? 65535 : Math.trunc((65535 - v) * 0.87875 + 7946.11875));
export const distShown = (s) => { if (s <= 7946) return 65535; if (s === 65535) return 0; const v = Math.round(65535 - (s - 7946.11875) / 0.87875); for (const x of [v, v - 1, v + 1, v + 2]) if (x > 0 && x <= 65535 && distStored(x) === s) return x; return Math.max(1, Math.min(65535, v)); };
export function fxRows(base) { // base: where the distortion level, its type, the effects' switch are in a program or a mix
  row(`${base.key}.dist`, 'Distortion', [26, 4], { at: base.dist, get: (d) => distShown(u16(d, base.dist)), set: (d, v) => put16(d, base.dist, distStored(v)), wire: same }, { ...PCT, edits: (v) => [[26, 4, v > 0 ? v - 1 : 2], [26, 4, v]] });
  row(`${base.key}.dtype`, 'Type', [26, 5], BITS(base.type, 3), o(list('EASY', 'LIGHT', 'HEAVY', 'KILLER')));
  row(`${base.key}.main`, 'To main out', [26, 8], BITS(base.type, 0x10), o(OFF_ON));
  row(`${base.key}.dfx1`, 'To digital effect 1', [26, 6], BITS(base.type, 0x20), o(OFF_ON, 'Input 1 of the digital effect'));
  row(`${base.key}.dfx2`, 'To digital effect 2', [26, 7], BITS(base.type, 0x40), o(OFF_ON, 'Input 2 of the digital effect'));
}
at('fx', 'Analog effect');
row('x1.send', 'Send', [26, 3], U16(1896), PCT);
fxRows({ key: 'x1', dist: 1898, type: 1906 });
at('fx', 'Digital effect');
row('x2.on', 'Effects', [26, 0], U8(1938), o(OFF_ON));
row('x2.send', 'Send', [28, 20], U16(1900), PCT);
row('x2.pan', 'Send pan', [28, 21], U16(956), PAN);
at('fx', 'Send modulation');
route(27, 'x1.m', 'Analog effect', { src: [26, 10], lvl: [26, 12], ofs: [26, 11], on: [26, 9] });
route(26, 'x2.m', 'Digital effect', { src: [28, 9], lvl: [28, 15], ofs: [28, 13], dst: [28, 11], on: [28, 17] }, { dest: list('DFX SEND LEFT', 'DFX SEND RGHT', 'DFX SEND L&R', 'DFX SEND PAN') });

export const PROGRAM_ROWS = rows.splice(0);

// ---------------------------------------------------------------- a mix: 48 bytes for each of 16 channels from byte 18
export const channelAt = (c) => 18 + 48 * c;
export const channelRows = (c) => {
  const b = channelAt(c);
  at(`ch${c + 1}`, 'Program');
  row('bank', 'Bank', null, U8(b + 23), { min: 0, max: 15 });
  row('program', 'Program', null, U8(b + 24), { min: 0, max: 127 });
  row('on', 'Channel on', null, { ...BITS(b + 22, 1), set: (d, v) => { d[b + 22] = v; } }, o(OFF_ON));
  row('level', 'Level', [1, 12], U16(b + 6), LVL);
  row('pan', 'Pan', [1, 13], U16(b + 8), PAN);
  row('out', 'Output', [1, 14], U8(b + 27), o(OUTPUTS));
  row('semi', 'Semitones', [1, 15], S8(b + 28), { min: -60, max: 60, center: 0 }, { derive: 'mixpitch' });
  row('cents', 'Cents', [1, 16], S8(b + 29), { min: -100, max: 100, center: 0 }, { derive: 'mixpitch' });
  row('ticks', 'Sequencer step', [6, 14], U16(b + 32), STEP_TICKS);
  row('midi', 'MIDI channel', [1, 18], U8(b + 30), o(MIDI_CHANNELS));
  row('mono', 'Mono voice', [29, 7], U8(b + 31), { options: Array.from({ length: 16 }, (_, i) => [i, `V ${i + 1}`]) }, { help: 'Which voice a program in MONO plays' });
  row('asend', 'Analog effect', [26, 3], U16(b + 16), PCT);
  row('dsend', 'Digital effect', [28, 20], U16(b + 18), PCT);
  row('dpan', 'Digital effect pan', [28, 21], U16(b + 20), PAN);
  at(`ch${c + 1}`, 'Keyboard');
  row('lo', 'Lowest key', [1, 8], U8(b + 25), { options: KEYS });
  row('hi', 'Highest key', [1, 7], U8(b + 26), { options: KEYS });
  row('kbd', 'Keyboard', [1, 10], BITS(b + 15, 0x80), o(OFF_ON, 'The unit\'s own keys play this channel'));
  at(`ch${c + 1}`, 'Controllers');
  ['Pitch wheel', 'Mod wheel', 'Aftertouch', 'Sustain pedal', 'Footswitch', 'Control pedal', 'Ribbon'].forEach((t, i) => row(`c${i + 1}`, t, [1, 22 + i], BITS(b + 15, 1 << i), o(OFF_ON)));
  return rows.splice(0);
};
at('common', 'Clock');
CLOCK_ROWS(788, 'c');
row('c.chan', 'Modulated from channel', [5, 5], U8(844), o(MIDI_CHANNELS.map(([v, t]) => [v, `Channel ${t}`])));
at('common', 'Voices');
row('assign', 'Voice assign', [29, 6], U8(847), o(list('LOWEST', 'ROTARY')), { alsoGlobal: 51 });
at('common', 'Analog effect');
fxRows({ key: 'x1', dist: 808, type: 843 });
at('common', 'Digital effect');
row('x2.on', 'Effects', [26, 0], U8(841), o(OFF_ON));
export const MIX_ROWS = rows.splice(0);

/** Where the digital effect is in a program and in a mix: its type, then 30 bytes of its own. */
export const DFX = { program: 1908, mix: 811, slots: 30 };
export const FX_TYPES = EFFECTS.map(([name], i) => [i, name]);
/** The name and parameters of an effect: [label, kind, knob, group]. */
export const effectOf = (type) => EFFECTS[type] ?? EFFECTS[0];
const texts = Object.fromEntries(Object.entries(FX_TEXTS).map(([k, t]) => [k, t.split(',')]));
texts[28] = ['OFF', ...texts[27].slice(0, 255)];
const FX_MAX = { 6: 4, 7: 9, 8: 24, 9: 50, 10: 54, 11: 99, 12: 100, 13: 250, 14: 255, 15: 24, 16: 100, 17: 250, 18: 50, 19: 250, 24: 100, 29: 255, 30: 100, 31: 198 };
const FX_LOW = { 15: -12, 16: -50, 31: -99 }, FX_MS = { 17: 1, 18: 10, 19: 2 };
/** What the values of an effect parameter are, by its kind. */
export function fxSpec(kind, label = '') {
  if (kind <= 5) return { options: texts[kind].map((t, i) => [i, t]) };
  const unit = /\((\w+)\)$/.exec(label)?.[1], t = texts[kind], near = (x) => t.reduce((k, v, i) => (Math.abs(v - x) < Math.abs(t[k] - x) || Number.isNaN(Number(t[k])) ? i : k), 0);
  if (t) return { min: 0, max: t.length - 1, format: (v) => t[v] ?? `${v}`, parse: (x) => (/^off/i.test(String(x).trim()) ? t.indexOf('OFF') : near(num(x))), ...(unit ? { help: unit } : {}) };
  if (kind === 24) return { min: 0, max: 100, format: (v) => `${100 + 5 * v} ms`, parse: (x) => Math.round((num(x) - 100) / 5) };
  if (FX_MS[kind]) return { min: 0, max: FX_MAX[kind], format: (v) => `${v * FX_MS[kind]} ms`, parse: (x) => Math.round(num(x) / FX_MS[kind]) };
  if (kind === 29) return { min: 0, max: 255, format: (v) => (v * 0.0254).toFixed(4), parse: (x) => Math.round(num(x) / 0.0254), help: 'Hz' };
  const low = FX_LOW[kind] ?? 0;
  return { min: 0, max: FX_MAX[kind], ...(low ? { center: -low, format: (v) => `${v + low}`, parse: (x) => Math.round(num(x) - low) } : {}) };
}
/** The knobs of the effect pages send 0-4095; so many of them a step of the value. */
const STEP_OF = { 5: 1024, 6: 820, 7: 410, 8: 164, 9: 81, 10: 75, 11: 41, 12: 40, 15: 164, 16: 40, 18: 81, 20: 40, 21: 40, 22: 40, 23: 40, 24: 40, 25: 40, 26: 40, 30: 40, 31: 20 };
export const fxWire = (kind, v) => Math.min(4095, v * (kind <= 4 ? 2048 : STEP_OF[kind] ?? 16));
/** The edit message of effect parameter k: a knob of the parameter pages, or of the output page. */
export const fxEdit = (type, k, v) => { const [, kind, knob] = effectOf(type)[2][k] ?? []; return knob === undefined || knob < 0 ? [] : [[28, knob >= 100 ? 22 + knob - 100 : 25 + knob, fxWire(kind, v)]]; };
/** Another effect comes with its own starting values. */
export const setFxType = (d, at, v) => { d[at] = v; effectOf(v)[3].slice(0, DFX.slots).forEach((x, i) => { d[at + 1 + i] = x; }); };

// ---------------------------------------------------------------- the global settings (offsets of the global dump)
const CCS = (from = 0, last = 120) => [...(from ? [] : [[0, '-OFF-']]), ...Array.from({ length: last }, (_, i) => [i + 1, `CC-${i + 1}`])];
const KNOB_CC = plain(128);
const S32 = { at: 0, get: (d) => (u16(d, 0) << 16) | u16(d, 2), set: (d, v) => put32(d, 0, v) };
const G = (key, label, pc, store, spec, more) => row(key, label, pc, store, spec, more);
at('setup', 'Keyboard');
G('transp', 'Transpose', [4, 2], S8(4), signed(24));
G('velcrv', 'Velocity curve', [4, 3], U8(5), o(list('WEIGHT', 'PLASTC', 'MAX')));
G('velsens', 'Velocity sensitivity', [4, 4], U8(6), { min: 0, max: 100 });
G('txmode', 'Keys send to', [4, 5], U8(7), o(list('LOCMID', 'MIDI', 'LOCAL'), 'LOCMID: the unit and MIDI. MIDI: only MIDI. LOCAL: only the unit'));
G('chan', 'MIDI channel', [4, 6], U8(8), o(MIDI_CHANNELS, 'Of the keyboard and of Program mode'));
G('aftch', 'Aftertouch scaling', [4, 7], U8(9), { min: 0, max: 100 });
G('steal', 'Voice stealing', [4, 8], U8(58), o(OFF_ON));
G('assign', 'Voice assign', [29, 6], U8(51), o(list('LOWEST', 'ROTARY'), 'Also kept in the program or mix that is on the unit'));
at('setup', 'MIDI');
G('mixsel', 'Mix select channel', [4, 13], U8(14), o([[0, '-OFF-'], ...plain(16, 1).map(([v, t]) => [v + 1, t])], 'The MIDI channel whose program changes choose a mix'));
G('prgrx', 'Receive program change', [4, 14], U8(15), o(OFF_ON));
G('prgtx', 'Send program change', [4, 15], U8(59), o(OFF_ON));
G('bnksel', 'Bank select', [4, 16], U8(16), o(list('NORMAL', 'CC 0', 'CC32')));
G('cctx', 'Send controllers', [4, 17], U8(17), o(OFF_ON));
G('ccrx', 'Receive controllers', [4, 18], U8(18), o(OFF_ON));
G('syxrx', 'Receive SysEx', null, U8(19), o(OFF_ON, 'Changed only on the unit (GLOBAL, MIDI page, SYXRX): without it the editor cannot reach the unit'), { readOnly: true });
G('syxto', 'SysEx dumps go to', [3, 22], U8(62), o([[0, 'USER'], [1, 'HERE'], [2, 'ORIGIN'], ...Array.from({ length: 12 }, (_, i) => [i + 3, `CARD ${i + 1}`])], 'STORE, SYSEX page, RCV-TO. The editor stores in the User banks: keep USER'));
G('clkout', 'Send MIDI clock', [5, 7], U8(60), o(OFF_ON));
G('clksrc', 'Clock from', [5, 4], U8(61), o(list('LOCAL', 'MIDI')));
at('setup', 'Panel');
G('pthru', 'Knobs pass through', [4, 29], U8(28), o(list('NONE', 'MODLST', 'ALL'), 'NONE: every knob and every edit from the editor works at once. With MODLST or ALL the unit ignores most edits from MIDI'));
G('thin', 'Knob data thinning', [4, 30], U8(29), o(list('THIN', '-1-', '-2-', '-3-', '-4-', 'DENSE')));
G('nrpnrx', 'Receive panel NRPN', [4, 32], U8(32), o(OFF_ON));
G('nrpntx', 'Knobs send to', [4, 33], U8(33), o(list('LOCMID', 'MIDI', 'LOCAL')));
at('setup', 'Pedals and ribbon');
G('pedmode', 'Pedal mode', [4, 10], U8(10), o(list('- CC -', 'CCREV', '- SW -', 'SWREV'), 'A continuous pedal or a switch, each also reversed'));
G('pedcc', 'Pedal CC', [4, 25], U8(11), o(CCS()));
G('fswmode', 'Footswitch mode', [4, 11], U8(12), o(list('- SW -', 'SWREV')));
G('fswcc', 'Footswitch CC', [4, 21], U8(13), o([...CCS(), [121, 'SSHOLD'], [122, 'SSTOGL']], 'SSHOLD, SSTOGL: sequencer start and stop, held or by turns'));
G('ribcc', 'Ribbon CC', [4, 22], U8(52), o(Array.from({ length: 12 }, (_, i) => [i + 20, `C${i + 20}C${i + 52}`])));
G('riblcc', 'Ribbon left CC', [4, 23], U8(53), o(CCS()));
G('ribrcc', 'Ribbon right CC', [4, 24], U8(54), o(CCS()));
at('setup', 'Controllers for MIDI CC A to H');
[...'ABCDEFGH'].forEach((c, i) => G(`cc${c}`, `MIDI CC ${c}`, null, U8(20 + i), { options: KNOB_CC }, { edits: (v) => [[4, 26, i], [4, 27, v]] }));
at('setup', 'Tuning');
G('tune', 'Master tune', [37, 1], { ...S32, wire: same }, { min: -2048, max: 2048, center: 0, format: (v) => `${v} (${tuneHz(v)})`, parse: (t) => (/hz/i.test(t) ? Math.round((Math.log2(num(t) / 440) * 2048) / 0.3125) : Math.round(num(t))), help: 'The unit stores only 0 to 255: any other value lasts until power off and reads back wrong' });
G('bkgtune', 'Background tuning', [37, 2], { ...U16(15836) }, o(OFF_ON));
G('temptune', 'Temperature tuning', [37, 3], { ...U16(15838) }, o(OFF_ON));
at('setup', 'Other');
G('seqkbd', 'Sequencer from keyboard', [6, 11], U8(55), o(OFF_ON));
G('seqzoom', 'Sequencer zoom', [6, 10], U8(56), { options: [[0, '-OFF-'], ...Array.from({ length: 47 }, (_, i) => [i + 2, `ZM ${i + 2}`])] });
G('mixkbd', 'Mix key ranges from keyboard', [1, 9], U8(57), o(OFF_ON));
at('setup', 'Voices');
for (let v = 0; v < VOICES; v++) G(`v${v + 1}`, `Voice ${v + 1}`, null, U8(34 + v), o(OFF_ON), { edits: (x) => [[40, 26, (x ? 0x100 : 0) | v]] });
// The notes of the Chord button: 32-bit steps above the played key, ended by a negative one. A program has a place for a chord
// too (1844-1883), which this OS never uses.
export const CHORD = 14424, CHORD_NOTES = 16;
const chordStep = (d, i) => (u16(d, CHORD + 4 * i) << 16) | u16(d, CHORD + 4 * i + 2);
at('setup', 'Chord');
for (let i = 0; i < CHORD_NOTES; i++) {
  row(`chord${i + 1}`, `Added note ${i + 1}`, null, { at: CHORD + 4 * i, get: (d) => Math.max(0, Math.min(127, chordStep(d, i))), set: (d, v) => put32(d, CHORD + 4 * i, v), wire: same }, { min: 0, max: 127, format: (v) => `${noteText(60 + v)} (+${v})`, help: 'With the key C 4; in brackets the semitones above the played key' },
    { readOnly: true, edits: () => [], hiddenBy: (d) => Array.from({ length: i + 1 }, (_, k) => chordStep(d, k)).some((v) => v < 0) });
}
export const GLOBAL_ROWS = rows.splice(0);
export function tuneHz(v) { return (440 * 2 ** ((v / 2048) * 0.3125)).toFixed(2); }

// ---------------------------------------------------------------- what the unit works out itself
const f32 = Math.fround;
const nearest = (x) => Math.sign(x) * Math.floor(Math.abs(x) + 0.5);
/** An oscillator's pitch word from semitones, cents and fine. */
function pitchWord(semi, cents, fine) {
  const p = semi * 65536 + Math.trunc(f32(cents * f32(655.36))) + Math.trunc(f32(fine * f32(65.536)));
  return Math.max(-32767, Math.min(32767, nearest(f32(p / 120)))) + 0x8000;
}
export function derivePitch(d, n) { const at = 952 + 6 * n; put16(d, 78 + 2 * n, pitchWord(s16(d, at), s16(d, at + 2), s16(d, at + 4))); }
/** The three slopes an LFO's shape runs on. */
export function deriveLfo(d, k) {
  const b = lfoAt(k), shape = d[b + 32] & 7, level = u16(d, b + 14), rate = Math.max(1, u16(d, b + 16)), duty = u16(d, b + 30), div = (a, n) => Math.floor((a * 65536) / n);
  if (shape === 1) put32(d, b, div(level, rate));
  else if (shape === 2) { const x = Math.floor((duty * rate) / 65536); put32(d, b, div(level, x || rate)); if (x !== rate) put32(d, b + 4, div(level, rate - x)); } else if (shape === 3) put32(d, b + 8, Math.floor(0x1ff0000 / rate));
}
/** The tracking generator's slopes between its points. */
export function deriveTrack(d) {
  const n = d[TRACK.size], quant = d[TRACK.type] & 1, level = (i) => { const v = s16(d, TRACK.y + 2 * i) * 2; return quant ? Math.trunc(((v * 0x3c) & 0xffff8000) / 0x3c) : v; };
  for (let k = 0; k < n && k < 15; k++) {
    const dx = (s16(d, TRACK.x + 2 * (k + 1)) - s16(d, TRACK.x + 2 * k)) * 2;
    put32(d, TRACK.slope + 4 * k, dx > 0 ? Math.floor(((Math.abs(level(k + 1) - level(k)) & 0xffff) * 65536) / dx) : 0);
  }
}
/** Where an envelope's loop starts and ends as levels, for its smoothing. */
export function deriveEnv(d, k) {
  const e = envAt(k), v = (off) => u16(d, e + off), start = d[e + 65] & 15, end = (d[e + 65] >> 4) & 7;
  const d1 = v(4), d2 = v(6), r1 = v(12), a = d1 === 0 ? (d2 === 0 ? v(10) : 0xffff) : d2 === 0 ? v(10) : v(8), b = d2 ? v(10) : a, c = r1 ? v(14) : b;
  const from = start <= 2 ? 0x8000 : start === 3 ? 0xffff : start === 4 ? a : b, to = end <= 2 ? 0x8000 : end === 3 ? 0xffff : end === 4 ? a : end <= 6 ? b : c;
  if (v(18) === 0) { put16(d, e + 44, to); put16(d, e + 46, 0); return; }
  const x = from - to;
  put16(d, e + 44, x < 1 ? from : to); put16(d, e + 46, Math.abs(x));
  d[e + 52] = (d[e + 52] & 0x7f) | (x < 1 ? 0 : 0x80);
}
/** The loop's ends stay in order: moving one past the other takes it along. */
function setLoop(d, k, start, end) {
  const e = envAt(k);
  let s = d[e + 65] & 15, t = (d[e + 65] >> 4) & 7;
  if (start !== null) { s = start; if (t <= s) { if (t === 7) s = t - 1; else t = s + 1; } } else { t = end; if (t <= s) { if (s === 1) t = s + 1; else s = t - 1; } }
  d[e + 65] = (d[e + 65] & 0x80) | (t << 4) | s;
}
/** The low words of the first two routes' sources are kept a second time. */
export function deriveRoutes(d) { d[103] = d[122]; d[105] = d[138]; }
export function deriveMixPitch(d, c) {
  const b = channelAt(c), p = s8(d[b + 28]) * 65536 + Math.trunc(f32(s8(d[b + 29]) * f32(655.36)));
  put32(d, b + 2, Math.max(-32767, Math.min(32767, nearest(f32(p / 120)))));
}
const DERIVE = { pitch1: (d) => derivePitch(d, 1), pitch2: (d) => derivePitch(d, 2), track: deriveTrack, ...Object.fromEntries([0, 1, 2].flatMap((k) => [[`lfo${k}`, (d) => deriveLfo(d, k)], [`env${k}`, (d) => deriveEnv(d, k)]])) };
export const deriveFor = (kind, d) => DERIVE[kind]?.(d);
export function deriveProgram(d) { Object.values(DERIVE).forEach((f) => f(d)); deriveRoutes(d); return d; }
export function deriveMix(d) { for (let c = 0; c < CHANNELS; c++) deriveMixPitch(d, c); return d; }

/** Puts a value in a program (or mix channel, mix): with what the unit works out from it. */
export function setRow(d, r, v, c = null) {
  r.set(d, v);
  if (r.derive === 'mixpitch') deriveMixPitch(d, c); else if (r.derive) deriveFor(r.derive, d);
  if (/^(o1\.fm|o1\.m1)\.src$/.test(r.key)) deriveRoutes(d);
}
/** What the unit keeps for the value of an edit message: the way back from `wire` (the simulated unit). */
export function unwire(r, v) {
  if (r.options) return r.options.find(([x]) => r.wire(x) === v)?.[0] ?? null;
  const x = r.wire(100) === 200 ? Math.trunc(v / 2) : r.wire(100) === 100 ? v : 32768 - v;
  return Math.max(r.min, Math.min(r.max, x));
}
/** The edits [page, knob, value] that set it on the unit; the steps of the sequencer need more (alesis-a6.js). */
export const editsOf = (r, v, d) => (r.edits ? r.edits(v, d) : r.pc ? [[...r.pc, r.wire(v)]] : []);

const curveTables = TRACK_CURVES.map((t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0)));
export const curveTable = (c) => (i, falling) => u16(curveTables[c], 2 * (i + (falling ? 256 : 0)));
/** The tracking generator's points from one of the unit's nine curves: from the first point to the last, `table` its 257 levels. */
export function applyCurve(d, table) {
  const n = d[TRACK.size], X = (i) => s16(d, TRACK.x + 2 * i) * 2, Y = (i) => s16(d, TRACK.y + 2 * i) * 2;
  const x0 = X(0), xn = X(n), y0 = Y(0), yn = Y(n), dy = yn - y0;
  for (let k = 1; k < n; k++) {
    put16(d, TRACK.x + 2 * k, Math.trunc((x0 + Math.trunc((k * (xn - x0)) / n)) / 2));
    const i = Math.trunc((k << 8) / n), lift = Math.floor((table(i, dy < 0) * (Math.abs(dy) >> 1)) / 32768);
    put16(d, TRACK.y + 2 * k, Math.trunc((Math.min(y0, yn) + lift) / 2));
  }
  deriveTrack(d);
}
