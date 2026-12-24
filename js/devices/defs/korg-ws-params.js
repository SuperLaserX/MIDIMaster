// Korg Wavestation family: every setting of its records with the number of its change message (SysEx function 41), names, texts and
// ranges as the units show them (OS EX 3.19, A/D 1.25, SR 1.15; the SR shortens some texts). docs/devices/korg-wavestation.md.
//
//   no      the change's number; at: { part, osc, point, fx } what is chosen on the unit first (messages())
//   pre     what must be set before it: (d) => [[number, value]]
//   PLUS    changes whose value travels one higher

import { programList } from '../generic/program-list.js';
import { TIMES, UNITS, oscAt, isRam, SIZE, M } from './korg-ws-codec.js';
import { WAVES, TEXTS, EFFECTS, MACROS, RATES } from './korg-ws-data.js';

const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const named = (a, first = 0) => a.map((t, i) => [i + first, t]);
const two = (n) => String(n).padStart(2, '0');
const s8 = (v) => (v << 24) >> 24;
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** Key 60 is C4 on the unit. */
export const noteName = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 1}`;

export const PLUS = new Set([0x05, 0x1d, 0x1e, 0x2f, 0x38, 0x49, 0x4a, 0xb2, 0xbb, 0xbc, 0xbe, 0xdd, 0xe1, 0xe5, 0xec, 0xf0, 0x10a, 0x14b, 0x183, 0x184, 0x1ad]);
/** The change that chooses what the next ones are about. */
const CHOOSE = { part: 0x38, osc: 0x4f, point: 0xc1, fx: 0x10a };
/** How much higher a change's value travels: 1 for PLUS; effect types (2-57 in a record) count from 0. */
const shift = (no) => (PLUS.has(no) ? 1 : no === 0x102 || no === 0x103 ? -2 : 0);
export const change = (ch, no, v) => M.param(ch, no, v + shift(no));
export const fromWire = (no, wire) => wire - shift(no);
/** The messages of p at value v in d: what it is about, then the value. where: more choices (a patch's part). */
export function messages(ch, p, v, d, where = {}) {
  const no = typeof p.no === 'function' ? p.no(d) : p.no;
  if (no === undefined) return [];
  const at = { ...where, ...p.at };
  return [...Object.keys(CHOOSE).filter((k) => at[k] !== undefined).map((k) => change(ch, CHOOSE[k], at[k])), ...(p.pre?.(d) ?? []).map(([n, x]) => change(ch, n, x)), change(ch, no, v)];
}

// ------------------------------------------------------------------ banks
/** A bank in a record: two bits beside the number and two more in another byte. Banks 0-3 stand for themselves. */
const CODES = [0, 1, 2, 3, 6, 4, 5, 7, 8, 9, 10, 11];
export const bankCode = (b) => CODES[b] ?? 0;
export const bankOf = (code) => Math.max(0, CODES.indexOf(code));
export const bankOptions = (u) => u.banks.map(([t], b) => [b, t]);

// ------------------------------------------------------------------ lists
export const SOURCES = ['LINEAR KEYBOARD', 'CENTERED KEYBOARD', 'LINEAR VELOCITY', 'EXPONENTIAL VELOCITY', 'LFO 1', 'LFO 2', 'ENV 1', 'AFTERTOUCH', 'AFTERTOUCH+MOD WHEEL', 'MOD WHEEL', 'MIDI 1', 'MIDI 2', 'MOD PEDAL'];
const SHAPES = ['TRIANGLE', 'SQUARE', 'SAWTOOTH', 'RAMP', 'RANDOM'];
const AMP_MACROS = ['DEFAULT', 'PIANO', 'ORGAN', 'ORGAN RELEASE', 'BRASS', 'STRING', 'CLAV', 'DRUM', 'RAMP', 'ON', 'OFF'];
const BENDS = ['OFF', 'SEMITONE', 'WHOLETONE', 'MINOR 3RD', 'MAJOR 3RD', 'PERFECT 4TH', 'DIMINISHED 5TH', 'PERFECT 5TH', 'MINOR 6TH', 'MAJOR 6TH', 'DOMINANT 7TH', 'MAJOR 7TH', 'OCTAVE'];
export const SCALES = ['EQUAL TEMP 1', 'EQUAL TEMP 2', 'PURE MAJOR', 'PURE MINOR', ...list(12, (i) => `USER ${i + 1}`)];
export const LOOPS = ['OFF', '0->3', '1->3', '2->3', '0<->3', '1<->3', '2<->3'];
const OFF_ON = ['OFF', 'ON'], ABLE = ['DISABLE', 'ENABLE'];
const REPEATS = { format: (v) => (v === 0 ? 'OFF' : v === 127 ? 'INF' : String(v)), parse: (t) => (/^off$/i.test(t.trim()) ? 0 : /^inf/i.test(t.trim()) ? 127 : Number(t)) };
const FX_BUS = ['BUS-A', ...list(99, (i) => `${99 - i}/${i + 1}`), 'BUS-B', 'BUS-C', 'C + D', 'BUS-D', 'ALL', 'PATCH'];
const CONTROLLERS = { 0: 'OFF', 1: 'MODULATION WHEEL', 2: 'BREATH CONTROLLER', 4: 'FOOT CONTROLLER', 5: 'PORTAMENTO TIME', 7: 'MAIN VOLUME', 8: 'BALANCE', 10: 'PAN', 11: 'EXPRESSION', 12: 'EFFECTS CONTROLLER', 64: 'DAMPER PEDAL', 65: 'PORTAMENTO', 66: 'SOSTENUTO', 67: 'SOFT PEDAL', 69: 'HOLD 2', 91: 'EXT EFFECTS DEPTH', 92: 'TREMOLO DEPTH', 93: 'CHORUS DEPTH', 94: 'CELESTE DEPTH', 95: 'PHASER DEPTH' };
const controllers = (bend) => [...list(96, (v) => [v, CONTROLLERS[v] ? (v ? `${v} ${CONTROLLERS[v]}` : 'OFF') : String(v)]), ...(bend ? [[96, 'PITCH BEND']] : [])];
const channels = list(16, (i) => [i, String(i + 1)]);

// ------------------------------------------------------------------ waves
/** The first ROM wave; the numbers below it are the bank's wave sequences. */
export const FIRST_WAVE = 32;
export const waveCount = (u) => (u.waves ?? WAVES.length) + (u.inputs ? 2 : 0);
export const waveText = (u, n) => (n - FIRST_WAVE < (u.waves ?? WAVES.length) ? WAVES[n - FIRST_WAVE] : `Analog input ${n - FIRST_WAVE - WAVES.length + 1}`);
/** The waves of the ROM (for a card: by number only). */
export const waveOptions = (u, rom) => list(waveCount(u), (i) => [FIRST_WAVE + i, rom ? `${FIRST_WAVE + i} ${waveText(u, FIRST_WAVE + i)}` : String(FIRST_WAVE + i)]);
const isCard = (u, b) => u.banks[b]?.[1] === 'CARD';

// ------------------------------------------------------------------ effects
/** A value spread over an effect's eight bytes: [first bit, bits, lowest bit of the value]... */
export function readPlaces(d, at, places, neg) {
  let v = 0, top = 0;
  for (let k = 0; k < places.length; k += 3) {
    const [bit, width, shift] = places.slice(k, k + 3);
    for (let i = 0; i < width; i++) { const b = bit + width - 1 - i; if (d[at + (b >> 3)] & (0x80 >> (b & 7))) v |= 1 << (shift + i); }
    top = Math.max(top, shift + width);
  }
  return neg && v >= 2 ** (top - 1) ? v - 2 ** top : v;
}
export function writePlaces(d, at, places, v) {
  for (let k = 0; k < places.length; k += 3) {
    const [bit, width, shift] = places.slice(k, k + 3);
    for (let i = 0; i < width; i++) { const b = bit + width - 1 - i, mask = 0x80 >> (b & 7); if ((v >> (shift + i)) & 1) d[at + (b >> 3)] |= mask; else d[at + (b >> 3)] &= ~mask; }
  }
}
export const FX_SLOTS = Math.max(...EFFECTS.map((e) => e[2].length));
/** Effect e (0, 1) of a block starting at fx: its number 2-57. The last eight are one type with a second number in their first byte. */
export const fxType = (d, fx, e) => { const t = Math.max(2, d[fx + e] & 63), sub = d[fx + 5 + 8 * e] & 15; return t === 2 && sub ? Math.min(57, 49 + sub) : t; };
/** The stereo vocoders take both effects: each block holds the same. */
const isPair = (t) => t > 55;
/** A type with its starting values, as the unit loads them. */
export function setFxType(d, fx, e, type) {
  const t = Math.max(2, Math.min(57, type)), other = fxType(d, fx, 1 - e);
  loadFx(d, fx, e, t);
  if (isPair(t)) loadFx(d, fx, 1 - e, t); else if (isPair(other)) loadFx(d, fx, 1 - e, 55);
}
function loadFx(d, fx, e, t) {
  const init = EFFECTS[t - 2][1];
  d[fx + e] = (d[fx + e] & 0xc0) | (t >= 50 ? 2 : t) | (e ? 0x80 : 0);
  for (let i = 0; i < 8; i++) d[fx + 5 + 8 * e + i] = parseInt(init.slice(2 * i, 2 * i + 2), 16);
  if (t >= 50) d[fx + 5 + 8 * e] = (d[fx + 5 + 8 * e] & 0xf0) | (t - 49);
}
export const fxFields = (d, fx, e) => EFFECTS[fxType(d, fx, e) - 2][2];
const MIXES = named(['OFF', 'DRY', '9/1', '8/2', '7/3', '6/4', '5/5', '4/6', '3/7', '2/8', '1/9', 'WET']);
function effectParams(fx) {
  const out = [
    { key: 'fxRouting', label: 'Routing', group: 'Effects', offset: fx, shift: 7, bits: 1, options: named(['PARALLEL', 'SERIES']), no: 0x101, help: 'Another routing puts Mix 3 and 4 back to their start',
      get: (d) => d[fx] >> 7, set: (d, v) => { if (d[fx] >> 7 === v) return; d[fx] = (d[fx] & 0x3f) | (v << 7); d[fx + 1] &= 0xbf; d.set([v ? 0xbb : 0xb1, 0, 0], fx + 2); } },
    ...[3, 4].flatMap((n, i) => [
      { key: `mix${n}`, label: `Mix ${n}`, group: 'Effects', offset: fx + 2, shift: 4 * i, bits: 4, options: MIXES, no: 0x104 + i, help: `The ${n === 3 ? 'C' : 'D'} bus added to the ${n === 3 ? 'left' : 'right'} output` },
      { key: `mod${n}`, label: `Mix ${n} Mod Source`, group: 'Effects', offset: fx + 3, shift: 4 * i, bits: 4, options: named(TEXTS[1]), no: 0x106 + i },
      {
        key: `amt${n}`, label: `Mix ${n} Mod Amount`, group: 'Effects', offset: fx + i, size: 5 - i, min: -15, max: 15, format: signed, no: 0x108 + i,
        get: (d) => { const v = (d[fx + 4] >> (4 * i)) & 15; return d[fx + i] & 0x40 ? v - 16 : v; },
        set: (d, v) => { d[fx + 4] = (d[fx + 4] & ~(15 << (4 * i))) | ((v & 15) << (4 * i)); d[fx + i] = (d[fx + i] & ~0x40) | (v < 0 ? 0x40 : 0); },
      },
    ]),
  ];
  for (const e of [0, 1]) {
    const group = `FX ${e + 1}`, at = fx + 5 + 8 * e;
    out.push({ key: `fx${e + 1}`, label: 'Effect', group, offset: fx + e, options: EFFECTS.map((x, i) => [i + 2, x[0]]), relayout: true, no: 0x102 + e, get: (d) => fxType(d, fx, e), set: (d, v) => { if (fxType(d, fx, e) !== v) setFxType(d, fx, e, v); } });
    for (let k = 0; k < FX_SLOTS; k++) {
      const field = (d) => fxFields(d, fx, e)[k];
      out.push({
        key: `fx${e + 1}v${k}`, label: `Setting ${k + 1}`, group, offset: at, size: 8, min: -400, max: 1000, no: (d) => field(d)?.[0], at: { fx: e },
        get: (d) => { const f = field(d); return f ? readPlaces(d, at, f[6], f[3] < 0) : 0; },
        set: (d, v) => { const f = field(d); if (!f) return; const x = Math.max(f[3], Math.min(f[4], v)); writePlaces(d, at, f[6], x); if (isPair(fxType(d, fx, e))) writePlaces(d, fx + 13 - 8 * e, f[6], x); },
        dynamic: (d) => {
          const f = field(d);
          if (!f) return { hidden: true };
          const [, label, unit, min, max, how] = f;
          if (typeof how === 'number') return { label, min, max, options: TEXTS[how].slice(0, max - min + 1).map((t, i) => [min + i, unit ? `${t} ${unit}` : t]) };
          return { label, min, max, format: (v) => `${how === 's' ? signed(v) : v}${unit ? ` ${unit}` : ''}` };
        },
      });
    }
  }
  return out;
}

// ------------------------------------------------------------------ patch
export const OSCS = ['A', 'B', 'C', 'D'];
/** The oscillators of a patch by its structure: one is A, two are A and C. */
export const oscsOf = (d) => [[0], [0, 2], [0, 1, 2, 3]][Math.min(2, d[86])];
const ROM11 = 2;
const MACRO_AT = { pitch: 42, filter: 43, amp: 44, pan: 45, env1: 46 };
export function oscWave(d, o) {
  const a = oscAt(o), n = (d[a + 3] << 8) | d[a + 4];
  const high = ((d[88] >> o) & 1) | (((d[88] >> (4 + o)) & 1) << 1);
  return { bank: bankOf((d[a + 2] & 3) | (high << 2)), wave: n >= 396 ? 396 + d[a + 83] : n };
}
export function setOscWave(d, o, { bank, wave }) {
  const a = oscAt(o);
  if (bank !== undefined) { const c = bankCode(bank); d[a + 2] = c & 3; d[88] = (d[88] & ~(0x11 << o)) | (((c >> 2) & 1) << o) | (((c >> 3) & 1) << (4 + o)); }
  if (wave !== undefined) { const n = Math.min(396, wave); d[a + 3] = n >> 8; d[a + 4] = n & 255; d[a + 83] = wave - n; }
}
/** The highest wave of a bank: the unit's memories hold only the 32 wave sequences. */
const topWave = (u, b) => (isRam(u, b) ? FIRST_WAVE - 1 : FIRST_WAVE + waveCount(u) - 1);

function oscParams(u, o) {
  const a = oscAt(o), k = OSCS[o].toLowerCase(), section = `osc${OSCS[o]}`, at = { osc: o };
  const out = [];
  const add = (group, key, label, off, no, more) => out.push({ key: `${k}${key}`, label, section, group, offset: a + off, no, at, dynamic: (d) => ({ hidden: !oscsOf(d).includes(o) }), ...more });
  const num = (min, max) => (min < 0 ? { signed: true, min, max, format: signed } : { min, max });
  const src = { options: named(SOURCES) }, amt = num(-127, 127);
  /** A setting that a macro sets: changed by hand, the macro reads USER. */
  const own = (macro, off, more) => {
    const m = a + MACRO_AT[macro], sg = more?.signed;
    return { ...more, get: (d) => (sg ? s8(d[a + off]) : d[a + off]), set: (d, v) => { if ((sg ? s8(d[a + off]) : d[a + off]) !== v) d[m] = 255; d[a + off] = v & 255; } };
  };
  const macro = (group, name, no, texts) => add(group, `Macro${name}`, 'Macro', MACRO_AT[name], no, {
    // USER is what the unit shows, not a choice
    options: [[-1, 'USER'], ...named(texts)], help: 'Sets this card to a ready-made shape; USER appears after a change by hand', min: -1,
    dynamic: (d) => ({ hidden: !oscsOf(d).includes(o), options: s8(d[a + MACRO_AT[name]]) < 0 ? [[-1, 'USER'], ...named(texts)] : named(texts) }),
    get: (d) => s8(d[a + MACRO_AT[name]]),
    set: (d, v) => { const m = MACROS[name]; if (v < 0) return; m.bytes.forEach((b, i) => { d[a + b] = m.values[v][i]; }); d[a + MACRO_AT[name]] = v; },
  });
  const hide = (d) => !oscsOf(d).includes(o);
  add('Wave', 'Bank', 'Wave Bank', 2, 0x93 + 7 * o, { options: bankOptions(u), get: (d) => oscWave(d, o).bank, ...(u.sr ? {
    // the SR has one set of waves, in ROM11; the other banks are for sequences
    help: 'The bank of the wave sequence 0-31; single waves are always ROM11',
    pre: (d) => (oscWave(d, o).wave < FIRST_WAVE ? [[0x94 + 7 * o, oscWave(d, o).wave]] : []),
    set: (d, v) => setOscWave(d, o, v === ROM11 || oscWave(d, o).wave < FIRST_WAVE ? { bank: v } : { bank: v, wave: 0 }),
  } : { set: (d, v) => { setOscWave(d, o, { bank: v }); if (oscWave(d, o).wave > topWave(u, v)) setOscWave(d, o, { wave: topWave(u, v) }); } }) });
  const waves = (bank, ctx) => {
    const seq = programList({ object: 'seq', count: FIRST_WAVE, label: (v) => `${two(v)} WaveSeq`, bankOf: () => bank }).dynamic(null, ctx).options;
    return isRam(u, bank) && !u.sr ? seq : [...seq, ...waveOptions(u, u.sr || !isCard(u, bank))];
  };
  add('Wave', 'Wave', 'Wave', 3, 0x94 + 7 * o, { options: list(FIRST_WAVE + waveCount(u), (v) => [v, String(v)]), get: (d) => oscWave(d, o).wave, set: (d, v) => setOscWave(d, o, u.sr ? (v < FIRST_WAVE ? { wave: v } : { bank: ROM11, wave: v }) : { wave: Math.min(v, topWave(u, oscWave(d, o).bank)) }), dynamic: (d, ctx) => ({ hidden: hide(d), options: waves(oscWave(d, o).bank, ctx) }), help: `0-31: the bank's wave sequences; from 32: single waves${u.key === 'ws' ? ' (from 397: EX only)' : ''}` });
  add('Wave', 'Level', 'Level', 73, 0x96 + 7 * o, num(0, 99));
  add('Wave', 'Semi', 'Semitone', 0, 0x97 + 7 * o, num(-24, 24));
  add('Wave', 'Fine', 'Fine', 1, 0x98 + 7 * o, { ...num(-99, 99), unit: ' cents' });
  add('Wave', 'Slope', 'Slope', 5, 0x99 + 7 * o, { signed: true, min: -100, max: 100, get: (d) => 2 * s8(d[a + 5]), set: (d, v) => { d[a + 5] = Math.trunc(v / 2) & 255; }, format: (v) => `${v < 0 ? '-' : '+'}${(Math.abs(v) / 100).toFixed(2)}`, parse: (t) => Math.round(Number(t) * 100), help: 'Pitch against key: +1.00 follows the keyboard, 0 stays on one pitch' });

  macro('Pitch', 'pitch', 0x50, ['DEFAULT', 'ENVELOPE 1 BEND', 'DESCENDING SWEEP', 'ASCENDING SWEEP', 'AFTERTOUCH BEND', 'MIDI-BEND', 'AFT + MIDI-BEND']);
  add('Pitch', 'Bend', 'Pitch Wheel Range', 47, 0x55, own('pitch', 47, { signed: true, options: [[-1, 'GLOBAL'], ...named(BENDS)] }));
  add('Pitch', 'RampAmt', 'Ramp Amount', 70, 0x56, own('pitch', 70, amt));
  add('Pitch', 'RampTime', 'Ramp Time', 71, 0x57, own('pitch', 71, num(0, 100)));
  add('Pitch', 'RampVel', 'Ramp Velocity Amount', 72, 0x58, own('pitch', 72, amt));
  for (const [i, no] of [[0, 0x59], [1, 0x5b]]) { add('Pitch', `PSrc${i + 1}`, `Source ${i + 1}`, 48 + 2 * i, no, own('pitch', 48 + 2 * i, src)); add('Pitch', `PAmt${i + 1}`, `Amount ${i + 1}`, 49 + 2 * i, no + 1, own('pitch', 49 + 2 * i, amt)); }

  macro('Filter', 'filter', 0x51, ['BYPASS', 'LOWPASS', 'LOWPASS/LFO', 'AFTERTOUCH SWEEP']);
  add('Filter', 'Cutoff', 'Initial Cutoff', 66, 0x5d, own('filter', 66, num(0, 99)));
  add('Filter', 'FKey', 'Keyboard Tracking', 52, 0x5e, own('filter', 52, amt));
  add('Filter', 'Exciter', 'Exciter Amount', 67, 0x5f, own('filter', 67, num(0, 99)));
  for (const [i, no] of [[0, 0x60], [1, 0x62]]) { add('Filter', `FSrc${i + 1}`, `Source ${i + 1}`, 53 + 2 * i, no, own('filter', 53 + 2 * i, src)); add('Filter', `FAmt${i + 1}`, `Amount ${i + 1}`, 54 + 2 * i, no + 1, own('filter', 54 + 2 * i, amt)); }

  macro('Amp Envelope', 'amp', 0x52, AMP_MACROS);
  for (let i = 0; i < 4; i++) add('Amp Envelope', `AL${i}`, `Level ${i}`, 38 + i, 0x6e + i, own('amp', 38 + i, num(0, 99)));
  for (let i = 0; i < 4; i++) add('Amp Envelope', `AT${i + 1}`, `Time ${i + 1}`, 34 + i, 0x72 + i, own('amp', 34 + i, num(0, 99)));
  add('Amp Modulation', 'AVel', 'Velocity Envelope Amount', 57, 0x76, amt);
  add('Amp Modulation', 'AAttack', 'Attack Velocity Mod', 58, 0x7b, amt);
  add('Amp Modulation', 'AKey', 'Envelope Keyboard Mod', 59, 0x7c, amt);
  for (const [i, no] of [[0, 0x77], [1, 0x79]]) { add('Amp Modulation', `ASrc${i + 1}`, `Source ${i + 1}`, 60 + 2 * i, no, src); add('Amp Modulation', `AAmt${i + 1}`, `Amount ${i + 1}`, 61 + 2 * i, no + 1, amt); }

  macro('Pan', 'pan', 0x53, ['OFF', 'KEYBOARD PAN', 'VELOCITY PAN', 'KEY + VELOCITY']);
  add('Pan', 'PanVel', 'Velocity Amount', 65, 0x91, own('pan', 65, amt));
  add('Pan', 'PanKey', 'Keyboard Amount', 64, 0x92, own('pan', 64, amt));

  macro('Envelope 1', 'env1', 0x54, AMP_MACROS);
  for (let i = 0; i < 5; i++) add('Envelope 1', `EL${i}`, `Level ${i}`, 28 + i, 0x64 + i, own('env1', 28 + i, num(0, 99)));
  for (let i = 0; i < 4; i++) add('Envelope 1', `ET${i + 1}`, `Time ${i + 1}`, 24 + i, 0x69 + i, own('env1', 24 + i, num(0, 99)));
  add('Envelope 1', 'EVel', 'Velocity Envelope Amount', 33, 0x6d, amt);
  add('Envelope 1', 'EAttack', 'Attack Velocity Mod', 68, 0x15b, amt);
  add('Envelope 1', 'EKey', 'Envelope Keyboard Mod', 69, 0x15c, amt);

  for (const [n, base, no] of [[1, 6, 0x7d], [2, 15, 0x87]]) {
    const g = `LFO ${n}`, l = (key, label, off, i, more) => add(g, `L${n}${key}`, label, base + off, no + i, more);
    l('Rate', 'Rate', 0, 0, num(0, 99)); l('Amt', 'Initial Amount', 1, 1, num(0, 127));
    l('Shape', 'Shape', 4, 2, { bits: 7, options: named(SHAPES) }); l('Sync', 'Sync', 4, 3, { shift: 7, bits: 1, options: named(OFF_ON) });
    l('Delay', 'Delay', 2, 4, num(0, 99)); l('Fade', 'Fade-in', 3, 5, num(0, 99));
    l('DepthSrc', 'Depth Mod', 7, 6, src); l('DepthAmt', 'Depth Mod Amount', 8, 7, amt); l('RateSrc', 'Rate Mod', 5, 8, src); l('RateAmt', 'Rate Mod Amount', 6, 9, amt);
  }
  OSCS.forEach((t, i) => add('FX Bus', `Bus${t}`, `Bus ${t}`, 82, [0x16a, 0x16e, 0x172, 0x176][o] + i, { shift: i, bits: 1, options: named(OFF_ON) }));
  return out;
}

export function patchParams(u) {
  const c = (group, key, label, offset, no, more) => ({ key, label, section: 'common', group, offset, no, ...more });
  const mixMax = { input: 'number', min: 0, max: u.sr ? 254 : 255 };
  const vector = (d) => ({ hidden: d[86] === 0 }), y = (d) => ({ hidden: d[86] !== 2 });
  const amt = { signed: true, min: -127, max: 127, format: signed }, src = { options: named(SOURCES) };
  const out = [
    c('Structure', 'structure', 'Structure', 86, 0x4d, {
      options: named(['1 oscillator', '2 oscillators', '4 oscillators']), relayout: true, help: 'Oscillators added here start as copies of A',
      get: (d) => d[86], set: (d, v) => { const had = oscsOf(d); d[86] = v; for (const o of oscsOf(d)) if (!had.includes(o)) d.copyWithin(oscAt(o), oscAt(0), oscAt(1)); },
    }),
    c('Structure', 'sync', 'Hard Sync', 87, 0x4e, { options: named(OFF_ON) }),
    ...list(5, (i) => c('Mix Envelope', `mixX${i}`, `Point ${i} A-C`, 66 + i, 0xc3, { ...mixMax, at: { point: i }, dynamic: vector, help: '0 is oscillator A alone, 255 oscillator C' })),
    ...list(5, (i) => c('Mix Envelope', `mixY${i}`, `Point ${i} B-D`, 71 + i, 0xc4, { ...mixMax, at: { point: i }, dynamic: y, help: '0 is oscillator B alone, 255 oscillator D' })),
    ...list(4, (i) => c('Mix Envelope', `mixT${i + 1}`, `Time ${i + 1}`, 16 + i, 0xc2, { max: 99, at: { point: i + 1 }, dynamic: vector, help: `From point ${i} to point ${i + 1}` })),
    c('Mix Envelope', 'mixLoop', 'Loop', 77, 0xc9, { options: named(LOOPS), dynamic: vector }),
    c('Mix Envelope', 'mixReps', 'Repeats', 76, 0xca, { max: 127, ...REPEATS, dynamic: vector }),
  ];
  [['X', 78, 0xcb, vector, 'A-C'], ['Y', 82, 0xcf, y, 'B-D']].forEach(([t, at, no, dynamic, way]) => { for (const i of [0, 1]) out.push(c('Mix Modulation', `mix${t}Src${i}`, `${way} Source ${i + 1}`, at + 2 * i, no + 2 * i, { ...src, dynamic }), c('Mix Modulation', `mix${t}Amt${i}`, `${way} Amount ${i + 1}`, at + 2 * i + 1, no + 2 * i + 1, { ...amt, dynamic })); });
  return [...out, ...list(4, (o) => oscParams(u, o)).flat()];
}
export const PATCH_SECTIONS = [{ key: 'common', label: 'Patch' }, ...OSCS.map((t) => ({ key: `osc${t}`, label: `Oscillator ${t}` }))];
const envelope = (l, t, levels, label) => (ps) => { const k = ps.find((p) => p.key[1] === 'M')?.key[0]; return k ? { times: list(4, (i) => `${k}${t}${i + 1}`), levels: [...list(levels, (i) => `${k}${l}${i}`), ...(levels < 5 ? [0] : [])], sustain: 3, label } : false; };
export const PATCH_GROUPS = {
  Pitch: { note: 'Sources 1 and 2 bend the pitch; the ramp starts off pitch and glides to it after a key is played.' },
  'Amp Envelope': { envelope: envelope('AL', 'AT', 4, 'Amp') }, 'Envelope 1': { envelope: envelope('EL', 'ET', 5, 'Envelope 1') },
  'FX Bus': { note: 'Used by parts of a performance whose FX Bus is PATCH.' },
};

// ------------------------------------------------------------------ performance
export const FX_AT = 16, PARTS = 8;
export const partAt = (p) => 37 + 18 * p;
export const partPatch = (d, p) => { const a = partAt(p); return { bank: bankOf((d[a] & 3) | ((d[a + 4] >> 6) << 2)), patch: s8(d[a + 1]) }; };
export function setPartPatch(d, p, { bank, patch }) {
  const a = partAt(p);
  if (bank !== undefined) { const c = bankCode(bank); d[a] = c & 3; d[a + 4] = (d[a + 4] & 0x3f) | ((c >> 2) << 6); }
  if (patch !== undefined) d[a + 1] = patch & 255;
}
const key = { min: 0, max: 127, format: noteName };
const velocity = { min: 1, max: 127 };
function partParams(u, p) {
  const a = partAt(p), section = `p${p}`, at = { part: p };
  // a limit moved past the other one takes it along, as on the unit
  const low = (lo) => ({ get: (d) => d[a + lo], set: (d, v) => { d[a + lo] = v; if (d[a + lo + 1] < v) d[a + lo + 1] = v; } }), high = (hi) => ({ get: (d) => d[a + hi], set: (d, v) => { d[a + hi] = v; if (d[a + hi - 1] > v) d[a + hi - 1] = v; } });
  const add = (group, k, label, off, no, more) => ({ key: `p${p}${k}`, label, section, group, offset: a + off, no, at, ...more });
  return [
    add('Sound', 'Bank', 'Bank', 0, 0x39, { options: bankOptions(u), get: (d) => partPatch(d, p).bank, set: (d, v) => v !== partPatch(d, p).bank && setPartPatch(d, p, u.sr && partPatch(d, p).patch < 0 ? { bank: v, patch: 0 } : { bank: v }) }),
    add('Sound', 'Patch', 'Patch', 1, 0x3a, (() => {
      const names = programList({ object: 'patch', count: 35, bankOf: (d) => partPatch(d, p).bank });
      return { signed: true, options: [[-1, 'None'], ...names.options], dynamic: (d, ctx) => ({ options: [[-1, 'None'], ...names.dynamic(d, ctx).options] }) };
    })()),
    add('Sound', 'Level', 'Level', 2, 0x3d, { min: 0, max: 99 }),
    add('Sound', 'Bus', 'FX Bus', 3, 0x3e, { options: named(FX_BUS), help: 'Between bus A and B, both effects in; PATCH: as each oscillator says' }),
    add('Sound', 'Xpose', 'Transpose', 9, 0x43, { signed: true, min: -24, max: 24, format: signed }),
    add('Sound', 'Detune', 'Detune', 10, 0x44, { signed: true, min: -49, max: 49, format: signed }),
    add('Sound', 'Delay', 'Delay', 16, 0x46, { size: 2, min: 0, max: 9999, unit: ' ms', control: 'number' }),
    add('Play', 'Mode', 'Mode', 4, 0x3c, { shift: 2, bits: 2, options: named(['POLYPHONIC', 'UNI RETRIG', 'UNI LEGATO'], 1) }),
    add('Play', 'Prio', 'Key Priority', 4, 0x47, { bits: 2, options: named(['LOW', 'HIGH', 'LAST']) }),
    add('Play', 'Sustain', 'Sustain Pedal', 15, 0x45, { options: named(['ENABLED', 'DISABLED']) }),
    add('Play', 'KeyLo', 'Key Low', 5, 0x3f, { ...key, ...low(5) }), add('Play', 'KeyHi', 'Key High', 6, 0x40, { ...key, ...high(6) }),
    add('Play', 'VelLo', 'Velocity Low', 7, 0x41, { ...velocity, ...low(7) }), add('Play', 'VelHi', 'Velocity High', 8, 0x42, { ...velocity, ...high(8) }),
    add('Play', 'Scale', 'Scale', 11, 0x48, { options: named(SCALES) }), add('Play', 'ScaleKey', 'Scale Key', 12, 0x49, { options: named(NOTES), help: 'The key the pure scales are in' }),
    add('MIDI out', 'Play', 'Play Mode', 4, 0x4b, { shift: 4, bits: 2, options: named(['LOCAL', 'MIDI', 'BOTH'], 1), help: 'LOCAL: this unit\'s sound; MIDI: notes to MIDI OUT only' }),
    add('MIDI out', 'Channel', 'Xmit Channel', 13, 0x4a, { options: channels }),
    add('MIDI out', 'PC', 'Program Change Xmit', 14, 0x4c, { signed: true, min: -1, max: 127, options: [[-1, 'OFF'], ...list(128, (i) => [i, String(i)])] }),
  ];
}
export const perfParams = (u) => [...list(PARTS, (p) => partParams(u, p)).flat(), ...effectParams(FX_AT).map((p) => ({ ...p, section: 'fx' }))];
export const PERF_SECTIONS = [{ key: 'parts', label: 'Parts' }, ...list(PARTS, (p) => ({ key: `p${p}`, label: `Part ${p + 1}` })), { key: 'fx', label: 'Effects' }];
export const PERF_TABLE = { tab: 'parts', label: 'Parts', count: PARTS, section: (i) => `p${i}`, partLabel: (i) => `Part ${i + 1}`, on: (i, d) => partPatch(d, i).patch >= 0, columns: [{ label: 'Patch', params: ['Bank', 'Patch'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'FX bus', params: ['FX Bus'] }, { label: 'Mode', params: ['Mode'] }, { label: 'Keys', params: ['Key Low', 'Key High'] }] };

// ------------------------------------------------------------------ multiset: a record of the block; on the SR its name and buses follow
export const SETUP = SIZE.setup;
export const setupSize = (u) => (u.sr ? SETUP + 32 : SETUP);
export const setupPart = (c) => 22 + 4 * c;
export function setupParams(u) {
  return [
    ...list(16, (c) => {
      const a = setupPart(c), section = `c${c}`, group = `Channel ${c + 1}`;
      return [
        { key: `c${c}On`, label: 'Play', section, group, offset: a, options: named(OFF_ON) },
        { key: `c${c}Bank`, label: 'Bank', section, group, offset: a + 1, options: bankOptions(u) },
        { key: `c${c}Perf`, label: 'Performance', section, group, offset: a + 2, ...programList({ object: 'perf', count: 50, bankOf: (d) => d[a + 1] }) },
        { key: `c${c}Level`, label: 'Level', section, group, offset: a + 3, min: 0, max: 127 },
        ...(u.sr ? [{ key: `c${c}Bus`, label: 'FX Bus', section, group, offset: SETUP + 16 + c, options: named([...FX_BUS.slice(0, -1), 'PERFORMANCE']) }] : []),
      ];
    }).flat(),
    { key: 'fxChannel', label: 'Effects Control Channel', section: 'fx', group: 'Effects', offset: 0, options: [...channels, [16, 'KBD']], help: 'The channel whose controllers move the effects' },
    ...effectParams(1).map((p) => ({ ...p, section: 'fx' })),
  ];
}
export const SETUP_SECTIONS = [{ key: 'channels', label: 'Channels' }, ...list(16, (c) => ({ key: `c${c}`, label: `Channel ${c + 1}` })), { key: 'fx', label: 'Effects' }];

// ------------------------------------------------------------------ user scales, performance map
export const scaleParams = () => list(12, (s) => NOTES.map((n, i) => ({ key: `s${s}n${i}`, label: n, section: `s${s}`, group: 'Cents from equal temperament', offset: 12 * s + i, signed: true, min: -99, max: 99, format: signed }))).flat();
export const SCALE_SECTIONS = list(12, (s) => ({ key: `s${s}`, label: `USER ${s + 1}` }));
export const mapParams = (u) => list(128, (n) => {
  const section = `m${n >> 4}`, group = mapGroup(n >> 4);
  return [
    { key: `m${n}Bank`, label: `Program ${n} Bank`, section, group, offset: 2 * n, options: bankOptions(u) },
    { key: `m${n}Perf`, label: `Program ${n} Performance`, section, group, offset: 2 * n + 1, ...programList({ object: 'perf', count: 50, bankOf: (d) => d[2 * n] }) },
  ];
}).flat();
export const MAP_SECTIONS = list(8, (i) => ({ key: `m${i}`, label: `${16 * i}-${16 * i + 15}` }));

// ------------------------------------------------------------------ global: the system block, the A/D's and SR's 19 bytes, the SR's 8
export const EXTRA = SIZE.system, EXTRA_SR = SIZE.system + SIZE.extra;
export const globalSize = (u) => SIZE.system + (u.extra ? SIZE.extra : 0) + (u.sr ? SIZE.extraSr : 0);
export function globalParams(u) {
  const g = (group, k, label, offset, no, more) => ({ key: k, label, group, offset, no, section: more?.section ?? 'midi', ...more });
  const sw = (texts) => ({ options: named(texts) }), ch = { options: channels };
  const out = [
    g('General', 'tune', 'Master Tune', 2, 0x2a, { section: 'system', signed: true, min: -99, max: 99, format: signed, unit: ' cents' }),
    g('General', 'effects', 'Effects', 3, 0x2b, { section: 'system', ...sw(ABLE) }),
    g('General', 'bend', 'Global Pitch Bend Range', 4, 0x2e, { section: 'system', ...sw(BENDS) }),
    g('General', 'curve', 'Velocity Response Curve', 5, 0x2f, { section: 'system', options: list(8, (i) => [i, String(i + 1)]) }),
    g('General', 'sync', 'Wave Sequence Sync', 32, 0x15d, { section: 'system', ...sw(['MIDI', 'INTERNAL']), help: 'MIDI: step durations count MIDI clocks, 24 a beat; INTERNAL: the unit\'s own clock' }),
    g('Channel', 'mode', u.sr ? 'Mode now' : 'Mode', 6, 0x04, { ...sw(['OMNI', 'POLY', u.sr ? 'NORMAL' : 'MULTI', 'MONO']), relayout: true, help: u.sr ? 'OMNI, POLY: one performance; NORMAL, MONO: the multiset' : 'MULTI: a performance on each channel (Multisets)' }),
    g('Channel', 'channel', 'Basic Channel', 7, 0x05, { ...ch, help: 'Also the channel of this editor\'s messages' }),
    g('Channel', 'mono', 'MONO Channels', 8, 0x06, { options: list(16, (i) => [i + 1, String(i + 1)]), ...(u.sr ? {} : { dynamic: (d) => ({ options: list(16 - (d[7] & 15), (i) => [i + 1, String(i + 1)]) }) }), help: 'How many channels MONO mode takes, from the basic one up' }),
    g('Channel', 'keyOffset', u.extra ? 'Receive Key Offset' : 'Key Offset', 9, 0x07, { signed: true, min: -24, max: 24, format: signed }),
    g('Channel', 'parameters', 'Parameters', 10, 0x08, { ...sw(['DISABLE', 'RECOGNIZE', 'TRANSMIT', 'RECOGNIZE & TRANSMIT']), help: 'Single changes over SysEx. This editor needs RECOGNIZE; with TRANSMIT too it follows the panel' }),
    g('Controllers', 'midi1', 'MIDI Controller 1', 11, 0x09, { options: controllers(), control: 'list' }), g('Controllers', 'midi2', 'MIDI Controller 2', 12, 0x0a, { options: controllers(), control: 'list' }),
    g('Transmit', 'xmitMode', 'Channel', 13, 0x0b, sw(['BASIC', 'PART'])), g('Transmit', 'local', 'Local Control', 14, 0x0c, sw(OFF_ON)),
    ...['Program Change', 'Aftertouch', 'Pitch Bend', 'Controllers'].map((t, i) => g('Transmit', `tx${i}`, t, 15 + i, 0x0d + i, sw(ABLE))),
    ...['Program Change', 'Aftertouch', 'Pitch Bend', 'Controllers'].map((t, i) => g('Receive', `rx${i}`, t, 19 + i, 0x11 + i, sw(ABLE))),
    g('Receive', 'notes', 'Note On/Off', 23, 0x15, sw(['ALL', 'EVEN', 'ODD'])), g('Receive', 'notesOff', 'All Notes Off', 24, 0x16, sw(['IGNORE', 'RESPOND'])),
    g('Receive', 'mapOn', 'Performance Select Map', 25, 0x17, sw(OFF_ON)),
  ];
  const pedal = sw(['VOLUME', 'MOD PEDAL', 'SUSTAIN', 'PERF ADVANCE', 'EFFECTS SWITCH', 'OFF']), pole = sw(['+', '-']);
  if (!u.sr) out.push(
    ...(u.inputs ? [] : [g('Pedals', 'damper', 'Damper Function', 26, 0x154, { section: 'system', options: pedal.options.slice(2) }), g('Pedals', 'damperPole', 'Damper Polarity', 27, 0x155, { section: 'system', ...pole })]),
    g('Pedals', 'pedal1', 'Pedal/Sw 1 Function', 28, 0x156, { section: 'system', ...pedal }), g('Pedals', 'pedal1Pole', 'Pedal/Sw 1 Polarity', 29, 0x157, { section: 'system', ...pole }),
    g('Pedals', 'pedal2', 'Pedal/Sw 2 Function', 30, 0x158, { section: 'system', ...pedal }), g('Pedals', 'pedal2Pole', 'Pedal/Sw 2 Polarity', 31, 0x159, { section: 'system', ...pole }));
  if (u.extra) out.push(
    g('Receive', 'xpose', 'Transpose', EXTRA + 5, 0x196, { signed: true, min: -24, max: 24, format: signed }),
    g('Program change', 'fxWithProg', 'Change Multi FX w/ Prog', EXTRA, 0x17f, sw(OFF_ON)), g('Program change', 'multiWithProg', 'Change Multi w/ Prog', EXTRA + 1, 0x180, sw(OFF_ON)),
    g('Controllers', 'joyX', 'Map to Joystick A-C', EXTRA + 2, 0x17c, { options: controllers(u.sr), control: 'list' }), g('Controllers', 'joyY', 'Map to Joystick B-D', EXTRA + 3, 0x17d, { options: controllers(), control: 'list' }), g('Controllers', 'fxSwitch', 'Map to FX Switch', EXTRA + 4, 0x17e, { options: controllers(), control: 'list' }));
  if (u.inputs) {
    const a = EXTRA, input = (k, label, offset, no, more) => g(`Input ${k + 1}`, `in${k}${label.replace(/\W/g, '')}`, label, a + offset, no, { section: 'inputs', ...more });
    out.push(g('Analog inputs', 'inputs', 'Inputs', a + 18, 0x194, { section: 'inputs', ...sw(OFF_ON) }),
      g('Analog inputs', 'inputMacro', 'Macro', a + 7, 0x18f, { section: 'inputs', signed: true, options: [[-1, 'USER'], ...named(INPUTS)], relayout: true, dynamic: (d) => ({ options: d[a + 7] > 127 ? [[-1, 'USER'], ...named(INPUTS)] : named(INPUTS) }) }));
    for (const k of [0, 1]) out.push(
      input(k, 'Channel', 10 + k, 0x183 + k, { signed: true, options: [[-1, 'NONE'], ...channels] }), input(k, 'Volume', 8 + k, 0x181 + k, { min: 0, max: 127 }),
      input(k, 'Filter', 14 + k, 0x190 + k, { min: 0, max: 99 }), input(k, 'Exciter', 16 + k, 0x192 + k, { min: 0, max: 99 }),
      ...OSCS.map((t, i) => input(k, `Bus ${t}`, 12 + k, 0x185 + 4 * k + i, { shift: i, bits: 1, ...sw(OFF_ON) })));
  }
  if (u.sr) out.push(
    g('Channel', 'perfMode', 'Performance Mode', EXTRA_SR + 1, 0x1ab, sw(['OMNI', 'POLY'])), g('Channel', 'multiMode', 'Multiset Mode', EXTRA_SR + 2, 0x1ac, { options: named(['NORMAL', 'MONO'], 2) }),
    g('Channel', 'multiChannels', 'Multiset Channels', EXTRA_SR + 5, 0x1b2, { options: list(16, (i) => [i + 1, String(i + 1)]) }),
    g('Receive', 'sensing', 'Active Sensing Control', EXTRA_SR + 6, 0x1b3, sw(OFF_ON)), g('Receive', 'bankSelect', 'Bank Select', EXTRA_SR + 7, 0x1b4, sw(ABLE)),
    g('Unit', 'dumpType', 'SysEx Dump Type', EXTRA_SR, 0x197, { section: 'system', ...sw(['ALL DATA', 'BANK', 'PERF', 'PATCH', 'WAVSEQ', 'MULTISETS', 'GLOBAL DATA', 'PERF MAP', 'SCALES']) }), g('Unit', 'demo', 'Demo Sequence', EXTRA_SR + 3, 0x1ad, { section: 'system', options: list(4, (i) => [i, String(i + 1)]) }));
  return out;
}
export const globalSections = (u) => [{ key: 'midi', label: 'MIDI' }, { key: 'system', label: 'System' }, ...(u.inputs ? [{ key: 'inputs', label: 'Analog inputs' }] : [])];

// ------------------------------------------------------------------ starting points
const put = (d, s, at = 0) => { for (let i = 0; i < 16; i++) d[at + i] = s.charCodeAt(i) || 32; return d; };
export function initPatch() {
  const d = put(new Uint8Array(SIZE.patch), 'INIT PATCH');
  d.fill(127, 66, 76); d.set([10, 10, 10, 10], 16);
  for (let o = 0; o < 4; o++) {
    const a = oscAt(o);
    setOscWave(d, o, { bank: 2, wave: FIRST_WAVE });
    d[a + 5] = 50; d[a + 73] = 99; d[a + 6] = 60; d[a + 15] = 60; d[a + 82] = 3;
    for (const m of ['pitch', 'filter', 'amp', 'pan', 'env1']) { MACROS[m].bytes.forEach((b, i) => { d[a + b] = MACROS[m].values[0][i]; }); d[a + MACRO_AT[m]] = 0; }
  }
  return d;
}
/** An effects block without effects. */
export function initEffects(d, fx) { d[fx] = 2; d[fx + 1] = 0x80; setFxType(d, fx, 0, 2); setFxType(d, fx, 1, 2); return d; }
export function initPerf() {
  const d = initEffects(put(new Uint8Array(SIZE.perf), 'INIT PERF'), FX_AT);
  for (let p = 0; p < PARTS; p++) d.set([0, p ? 255 : 0, 99, 104, 0x14 | 0x20, 0, 127, 1, 127, 0, 0, 0, 0, p, 255, 0, 0, 0], partAt(p));
  return d;
}
export function initSetup(u) {
  const d = initEffects(new Uint8Array(setupSize(u)), 1);
  d[0] = 16;
  for (let c = 0; c < 16; c++) d.set([c ? 0 : 1, 0, c, 127], setupPart(c));
  if (u.sr) { put(d, 'INIT MULTISET', SETUP); d.fill(105, SETUP + 16, SETUP + 32); }
  return d;
}
export function initGlobal(u) {
  const d = new Uint8Array(globalSize(u));
  d.set([0, 0, 0, 1, 2, 3, u.sr ? 1 : 1, 0, 1, 0, 3, 1, 2, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0, 2, 0, 0, 0, u.sr ? 1 : 0, 0, 1]);
  if (u.extra) d.set([0, 0, 1, 2, 12, 0, 0, 0, 127, 127, 0, 1, 1, 2, 99, 99, 0, 0, 0], EXTRA);
  if (u.sr) d.set([0, 1, 2, 0, 1, 16, 1, 1], EXTRA_SR);
  return d;
}
export const initMap = () => Uint8Array.from(list(256, (i) => (i & 1 ? (i >> 1) % 50 : (i >> 1) < 50 ? 0 : (i >> 1) < 100 ? 1 : 2)));
export { UNITS, TIMES, RATES };
/** A mix envelope point (0-255) on the joystick square (-64..63) and back. */
export const mixFrom = (v) => (v / 255) * 127 - 64;
export const mixTo = (s) => Math.max(0, Math.min(255, Math.round(((s + 64) / 127) * 255)));
/** A card per section: a card's rows are drawn whether their settings are in the section or not. */
export const mapGroup = (i) => `Program changes ${16 * i}-${16 * i + 15}`;
const INPUTS = ['OFF', 'SINGLE', 'A-B STEREO', 'C-D STEREO', 'A-B MONO', 'C-D MONO', 'PARALLEL 1', 'PARALLEL 2'];
/** Buses of inputs 1 and 2 by macro. */
const INPUT_MACROS = [[0, 0], [1, 0], [1, 2], [4, 8], [3, 0], [12, 0], [3, 12], [12, 3]];
/** What the unit changes along with a setting: the SR's mode follows the mode chosen for the kind it plays, the A/D's input buses their
 *  macro. */
export function settleGlobal(u, d, p) {
  if (u.inputs && p.key === 'inputMacro' && d[EXTRA + 7] < 8) d.set(INPUT_MACROS[d[EXTRA + 7]], EXTRA + 12);
  if (u.inputs && /^in\dBus/.test(p.key)) d[EXTRA + 7] = 255;
  if (!u.sr) { if (p.key === 'channel') d[8] = Math.min(d[8], 16 - d[7]); return d; }
  if (p.key === 'perfMode' && d[6] < 2) d[6] = d[EXTRA_SR + 1];
  if (p.key === 'multiMode' && d[6] > 1) d[6] = d[EXTRA_SR + 2];
  if (p.key === 'mode') d[EXTRA_SR + 4] = d[6] < 2 ? 1 : 0;
  return d;
}
