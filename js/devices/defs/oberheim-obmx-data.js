// Oberheim OB-Mx (1994): what its memories hold and how its messages look. Operating systems 1.04 and 2.00.
// Every number, range and text was compared with the display of the unit's own program in an emulator
// (docs/devices/oberheim-obmx.md, tests/oberheim-obmx*.test.js).
//   One message holds any number of blocks: F0 10 0A, then [type, size hi, size lo, number, data...] for each, then F7.
import { named, writeParam } from '../../core/model/memmap.js';
import { programChoices } from '../generic/program-list.js';

export const HEAD = [0xf0, 0x10, 0x0a], NAME = 24, COUNT = 128, TABLES = 9, PARTS = 6, PATCHES = 12, VOICES = 12;
export const INSTRUMENT = 168, MULTI = 100, TUNING = 282, GLOBALS = 17;
export const T = { multiName: 8, parts: 9, common: 10, name: 11, params: 12, mod: 13, tuning: 14, global: 15 };
/** Byte 0x77 of an instrument is unused: the program leaves an old value there. */
const P0 = 0x1a, M0 = 0x78, PARAMS = 93, COMMON = 0x56, NONE = 0xff;

// ------------------------------------------------------------------ messages
export const block = (type, n, data) => [type, (data.length + 1) >> 7, (data.length + 1) & 127, n, ...data];
export const wrap = (...blocks) => [...HEAD, ...blocks.flat(), 0xf7];
export const isOwn = (raw) => raw?.length > 7 && HEAD.every((b, i) => raw[i] === b) && raw[3] >= 8 && raw[3] <= 15;
const SIZES = { 8: 26, 9: 66, 10: 14, 11: 26, 12: 93, 13: 48, 14: 282, 15: 2 };
/** The blocks of a message: [{type, n, data}], or null when it is damaged. */
export function parse(raw) {
  if (!isOwn(raw)) return null;
  const out = []; let i = 3;
  while (i < raw.length - 1) {
    const type = raw[i], size = (raw[i + 1] << 7) | raw[i + 2], data = Array.from(raw.slice(i + 4, i + 3 + size));
    if (SIZES[type] !== size - 1 || i + 3 + size > raw.length - 1 || data.some((v) => v > 127)) return null;
    out.push({ type, n: raw[i + 3], data }); i += 3 + size;
  }
  return raw[raw.length - 1] === 0xf7 ? out : null;
}
const seven = (l) => Array.from(l, (v) => v & 127);
const nameBytes = (d) => [...seven(d.slice(0, NAME)), 0, 0];
export const nameBlock = (n, d) => block(T.name, n, nameBytes(d));
export const paramBlock = (n, d) => block(T.params, n, seven(d.slice(P0, P0 + PARAMS)));
export const modBlock = (n, d) => block(T.mod, n, seven(d.slice(M0, M0 + 48)));
export const instrumentBlocks = (n, d) => [nameBlock(n, d), paramBlock(n, d), modBlock(n, d)];
export const multiNameBlock = (n, d) => block(T.multiName, n, nameBytes(d));
export const partsBlock = (n, d) => block(T.parts, n, Array.from({ length: PARTS }, (_, p) => { const q = d.slice(P0 + 10 * p, P0 + 10 * p + 10); return [q[0] & 127, q[1] >> 7, q[1] & 127, ...seven(q.slice(2))]; }).flat());
export const commonBlock = (n, d) => block(T.common, n, Array.from(d.slice(COMMON, COMMON + 14), (v, i) => (i < VOICES && v > 5 ? 6 : v & 127)));
export const multiBlocks = (n, d) => [multiNameBlock(n, d), partsBlock(n, d), commonBlock(n, d)];
export const tuningBlock = (n, d) => block(T.tuning, n, [...nameBytes(d), ...seven(d.slice(P0, P0 + 256))]);
export const globalBlock = (i, v) => block(T.global, i, [v >> 7, v & 127]);
/** All global settings; SysEx always stays on, or the unit would stop listening. */
export const globalBlocks = (d) => Array.from(d.slice(0, GLOBALS), (v, i) => globalBlock(i, i === G.sysex ? 1 : v));
export const G = { mode: 0, instrument: 1, assign: 2, omni: 3, tuning: 4, multi: 5, channel: 6, sysex: 7, mpc: 8 };

/** What a list of messages holds: {instrument, multi, tuning: Map(number -> data), globals: Map(index -> value)}. */
export function collect(msgs, into = { instrument: new Map(), multi: new Map(), tuning: new Map(), globals: new Map() }) {
  const part = {}, piece = (kind, n, size, need, put) => { const k = `${kind}${n}`, e = (part[k] ??= { d: new Uint8Array(size), got: 0 }); put(e.d); if (++e.got === need) into[kind].set(n, e.d); };
  for (const raw of msgs) for (const { type, n, data } of parse(raw) ?? []) {
    if (type === T.name) piece('instrument', n, INSTRUMENT, 3, (d) => d.set(data.slice(0, NAME)));
    else if (type === T.params) piece('instrument', n, INSTRUMENT, 3, (d) => d.set(data, P0));
    else if (type === T.mod) piece('instrument', n, INSTRUMENT, 3, (d) => d.set(data, M0));
    else if (type === T.multiName) piece('multi', n, MULTI, 3, (d) => d.set(data.slice(0, NAME)));
    else if (type === T.parts) piece('multi', n, MULTI, 3, (d) => { for (let p = 0; p < PARTS; p++) { const q = data.slice(11 * p, 11 * p + 11); d.set([q[0], ((q[1] & 1) << 7) | q[2], ...q.slice(3)], P0 + 10 * p); } });
    else if (type === T.common) piece('multi', n, MULTI, 3, (d) => d.set(data.map((v, i) => (i < VOICES && v > 5 ? NONE : v)), COMMON));
    else if (type === T.tuning) { const d = new Uint8Array(TUNING); d.set(data); d.fill(0, NAME, P0); into.tuning.set(n, d); }
    else if (type === T.global && n < GLOBALS) into.globals.set(n, ((data[0] & 1) << 7) | data[1]);
  }
  return into;
}
export const globalsOf = (map) => (map.size === GLOBALS ? Uint8Array.from({ length: GLOBALS }, (_, i) => map.get(i)) : null);

// ------------------------------------------------------------------ texts of the unit
const list = (text) => named(text.split('|')), OFF_ON = list('Off|On');
const signed = (v) => (v > 0 ? `+${v}` : `${v}`), from = (a, n, step, digits) => Array.from({ length: n }, (_, i) => (a + i * step).toFixed(digits));
/** The times of the unit, in seconds: .010 to 30 in 122 steps; its rates are the same numbers in Hz. */
export const TIMES = [...from(0.01, 9, 0.005, 3), ...from(0.06, 14, 0.01, 3), ...from(0.2, 11, 0.01, 2), ...from(0.32, 15, 0.02, 2), ...from(0.65, 18, 0.05, 2), ...from(1.6, 4, 0.1, 2), ...from(2, 11, 0.1, 1), ...from(3.2, 10, 0.2, 1), ...from(5.5, 9, 0.5, 1), ...from(10, 21, 1, 0)].map((t) => t.replace(/^0\./, '.'));
const at = (v, first, before) => (v < first ? before[Math.max(0, v - first + before.length)] : TIMES[Math.min(v - first, TIMES.length - 1)]);
export const delayTime = (v) => at(v, 3, ['.000']), rateHz = (v) => at(v, 3, ['.010']), envTime = (v) => at(v, 6, ['.001', '.002', '.003', '.005', '.007']), fallTime = (v) => (v > 126 ? 'None' : at(v, 5, ['.001', '.002', '.003', '.005', '.007']));
const sec = (f) => (v) => { const t = f(v); return t === 'None' ? t : `${t} s`; };
/** 0 to 100 as the unit counts it: every fourth or fifth value repeats the one before. */
const SAME = [4, 9, 14, 18, 23, 28, 32, 37, 42, 47, 51, 56, 61, 65, 70, 75, 79, 84, 89, 94, 98, 103, 108, 112, 117, 122, 127];
const HUNDRED = Array.from({ length: 128 }, (_, v) => v - SAME.filter((s) => s <= v).length);
export const hundred = (v) => `${HUNDRED[v & 127]}`;
const parts100 = (n, below) => { const t = (Math.trunc(n) / 100).toFixed(2).replace(/^0/, ''); return n < 1 ? '.00' : `${below ? '-' : '+'}${t}`; };
const amount = (mid) => (v) => { const n = v - mid; return n ? parts100((100 * Math.min(63, Math.abs(n))) / 63, n < 0) : '+.00'; };
export const trackText = (v) => (v > 126 ? 'TT' : v === 63 ? '+.00' : amount(63)(v)), amountText = amount(64);
/** One control for two sources: envelope 2 below the middle, LFO 2 above it. */
export const pwModText = (v) => { const n = v - 64; if (!n) return '.00'; const p = Math.trunc(n < 0 ? (-n * 200) / 127 : (100 + 200 * n) / 127); return `${n < 0 ? 'En2' : 'LF2'} ${(Math.min(100, p) / 100).toFixed(2).replace(/^0/, '')}`; };
/** The multiplier of a modulation patch: steps of .01 near the middle, of .02 beyond .26. */
export const multiplier = (v) => { const n = Math.min(63, Math.abs(v - 64)); return (Math.sign(v - 64) * (n > 26 ? 2 * n - 26 : n)) / 100; };
export const multiplierTo = (x) => { const c = Math.min(100, Math.round(100 * Math.abs(x))); return 64 + Math.sign(x) * (c > 26 ? Math.round((c + 26) / 2) : c); };
const multiplierText = (v) => { const x = multiplier(v); return `${x < 0 ? '-' : '+'}${Math.abs(x).toFixed(2)}`; };
const cents = (n) => Math.floor(Math.abs(n) * 3.125 + 0.5);
export const fineText = (v) => { const n = Math.max(-31, (v >> 1) - 32); return n ? `${n < 0 ? '-' : '+'}${cents(n)}` : '0'; };
const freqText = (v) => { const n = (v - 31) / 2; return `${n < 0 ? '' : '+'}${n.toFixed(1)}`; };
const steps5 = (first) => (v) => Math.max(0, Math.min(25, Math.floor((v - first) / 5)));
const partPan = (v) => (v < 15 ? -10 : v < 60 ? Math.floor(v / 5) - 12 : Math.min(10, Math.floor(v / 5) - 12)), ownPan = (v) => (v < 15 ? -10 : v < 60 ? Math.floor(v / 5) - 12 : v < 69 ? 0 : Math.min(10, Math.floor((v - 64) / 5)));
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const keyName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 1}`;
export const ASSIGN = 'Legato|Mono|Rotate|Repeat|Combo|Double|Triple|Chrs/3|Quad|Chrs/4|Hex|Chrs/6|Unison|Chorus'.split('|');
export const SOURCES = 'NONE|Pressure|Velocity|Note #|ModWheel|PitchWhl|Breath|FootPedl|Volume|MIDI A|MIDI B|MIDI C|MIDI D|LFO 1|LFO 2|LFO 3|EnvGen 1|EnvGen 2|EnvGen 3|EnvGen 4|Random'.split('|');
const vco = (n, o) => ['Pitch', 'Portamento', 'PulseWidth', `VCO${o}->VCO${n}`, 'En1->Pitch', 'LF1->Pitch'].map((t) => `VCO ${n} ${t}`), vcf = (n, e) => ['VCO 1 In', 'VCO 2 In', 'Noise In', 'Frequency', 'Resonance', `ENV${e}->Freq`, `LFO${e}->Freq`].map((t) => `${n} VCF ${t}`);
/** The destinations of a modulation patch, in the unit's order. */
export const DESTINATIONS = ['NONE', ...vco(1, 2), ...vco(2, 1), ...vcf('MM', 1), ...vcf('OB', 2), ...['MM VCF', 'Lowpass', 'Bandpass', 'Highpass', 'Pan', 'Level'].map((t) => `MIX ${t}`), ...[1, 2, 3].flatMap((n) => ['Delay', 'Rate', 'S and H'].map((t) => `LFO ${n} ${t}`)), ...[1, 2, 3, 4].flatMap((n) => ['AttackTime', 'AtackDelay', 'Decay Time', 'DecayDelay', 'Sustain', 'Release'].map((t) => `ENV ${n} ${t}`))];
export const ROM_TUNINGS = ['12 Tone Equal Temp', 'Classic Meantone', 'Repeated Major 3rds', 'Carlos harmonic', 'Gk. Archytas Enharmonic', 'Gamelan Pelog/Slendro', 'Harmonics/Subharmonics', 'E. Indian + Blk nte alt', 'Martin Bartlett 2-12,5-6', 'Partch 43-tone scale'];

// ------------------------------------------------------------------ an instrument
const K = {
  hundred: { min: 0, max: 127, format: hundred }, pitch: { min: 0, max: 127, format: (v) => signed(v - 64) }, fine: { min: 0, max: 127, format: fineText, unit: 'cents' }, amount: { min: 0, max: 127, format: amountText }, freq: { min: 0, max: 127, format: freqText },
  delay: { min: 0, max: 127, format: sec(delayTime) }, rate: { min: 0, max: 127, format: (v) => `${rateHz(v)} Hz` }, env: { min: 0, max: 127, format: sec(envTime) }, fall: { min: 0, max: 127, format: sec(fallTime) },
  hold: { min: 0, max: 127, format: (v) => (v < 4 ? 'Off' : `${33 - (v >> 2)}`) }, db: { min: 0, max: 127, format: (v) => `${steps5(0)(v)} dB` },
};
const p = (n, group, section, label, type, more) => ({ key: `p${n}`, offset: P0 + n, group, section, label, ...(typeof type === 'string' ? K[type] : type), ...more });
const flag = (n, b, group, section, label, help) => ({ key: `p${n}b${b}`, offset: P0 + n, shift: b, bits: 1, group, section, label, options: OFF_ON, control: 'switch', ...(help ? { help } : {}) });
const osc = (n) => { const o = 10 * (n - 1), q = 3 - n, g = `VCO ${n}`, s = 'osc'; return [
  p(o, g, s, 'Pitch', 'pitch'), p(o + 1, g, s, 'Fine', 'fine'), p(o + 2, g, s, 'Track', { min: 0, max: 127, format: trackText }, { help: 'How the pitch follows the key. TT uses the tuning table.' }), p(o + 3, g, s, 'Portamento', 'delay'),
  flag(o + 5, 0, g, s, 'Pulse'), flag(o + 5, 1, g, s, 'Triangle'), flag(o + 5, 2, g, s, 'Sawtooth'), flag(o + 5, 3, g, s, 'Sync', `VCO ${n} starts again with each cycle of VCO ${q}`),
  p(o + 4, g, s, 'Pulse width', 'hundred'), p(o + 9, g, s, 'Pulse width modulation', { min: 0, max: 127, format: pwModText }, { help: 'Left of the middle: envelope 2. Right of it: LFO 2' }),
  p(o + 6, g, s, `FM by VCO ${q}`, 'hundred'), p(o + 7, g, s, 'Pitch by envelope 1', 'amount'), p(o + 8, g, s, 'Pitch by LFO 1', 'amount'),
]; };
const filter = (o, g, e) => { const s = 'filter'; return [
  p(o, g, s, 'VCO 1 in', 'hundred'), p(o + 1, g, s, 'VCO 2 in', 'hundred'), p(o + 2, g, s, 'Noise in', 'hundred'), p(o + 3, g, s, 'Frequency', 'freq'), p(o + 4, g, s, 'Resonance', 'hundred'),
  p(o + 5, g, s, `Frequency by envelope ${e}`, 'amount'), p(o + 6, g, s, `Frequency by LFO ${e}`, 'amount'), { key: `p${o + 7}`, offset: P0 + o + 7, shift: 0, bits: 2, group: g, section: s, label: 'Key track', options: list('Off|1/3|2/3|Full') },
]; };
const lfo = (n) => { const o = 0x24 + 5 * (n - 1), g = `LFO ${n}`, s = 'lfo'; return [
  p(o + 4, g, s, 'Shape', { options: list('Ramp up|Triangle|Ramp down|Random') }), p(o + 1, g, s, 'Rate', 'rate'), p(o, g, s, 'Delay', 'delay'), p(o + 2, g, s, 'Offset', 'hundred'), p(o + 3, g, s, 'Sample and hold', 'hold', { help: 'Steps for each cycle' }),
]; };
export const envKeys = (n) => { const o = 0x33 + 9 * (n - 1); return { delay: `p${o + 2}`, attack: `p${o + 1}`, hold: `p${o + 4}`, decay: `p${o + 3}`, sustain: `p${o + 5}`, release: `p${o + 7}` }; };
const env = (n) => { const o = 0x33 + 9 * (n - 1), g = `Envelope ${n}`, s = 'env'; return [
  p(o + 2, g, s, 'Attack delay', 'env'), p(o + 1, g, s, 'Attack', 'env'), p(o + 4, g, s, 'Decay delay', 'env'), p(o + 3, g, s, 'Decay', 'env'), p(o + 5, g, s, 'Sustain', 'hundred'), p(o + 6, g, s, 'Sustain decay', 'fall', { help: 'The sustain level falls to zero in this time' }), p(o + 7, g, s, 'Release', 'fall'), p(o + 8, g, s, 'Velocity', 'db'),
  flag(o, 0, g, s, 'Key follow', 'Higher keys make the times shorter'), flag(o, 1, g, s, 'Repeat', 'The envelope starts again while the key is held'), flag(o, 2, g, s, 'Start at zero', 'Each note starts at zero, not at the level now'), flag(o, 3, g, s, 'Ignore release', 'The envelope goes on when the key is released'), flag(o, 4, g, s, 'Gate', 'The sustain level while the key is held, no other stage'),
]; };
export const INSTRUMENT_PARAMS = [
  ...osc(1), ...osc(2), ...filter(0x14, 'MM filter', 1), ...filter(0x1c, 'OB filter', 2),
  p(0x5a, 'Mix', 'filter', 'MM filter', 'hundred'), p(0x57, 'Mix', 'filter', 'OB low-pass', 'hundred'), p(0x58, 'Mix', 'filter', 'OB band-pass', 'hundred'), p(0x59, 'Mix', 'filter', 'OB high-pass', 'hundred'), p(0x5b, 'Mix', 'filter', 'Pan', { min: 0, max: 127, format: (v) => signed(ownPan(v)) }), p(0x5c, 'Mix', 'filter', 'VCA', 'hundred'),
  ...[1, 2, 3, 4].flatMap(env), ...[1, 2, 3].flatMap(lfo),
  ...Array.from({ length: PATCHES }, (_, i) => { const g = `Patch ${i + 1}`, o = M0 + 4 * i; return [
    { key: `m${i}src`, offset: o, group: g, section: 'mod', label: 'Source', options: named(SOURCES) }, { key: `m${i}amt`, offset: o + 1, group: g, section: 'mod', label: 'Amount', min: 0, max: 127, format: multiplierText }, { key: `m${i}dst`, offset: o + 2, group: g, section: 'mod', label: 'Destination', options: named(DESTINATIONS) },
  ]; }).flat(),
];
export const INSTRUMENT_SECTIONS = [{ key: 'osc', label: 'VCOs' }, { key: 'filter', label: 'Filters and mix' }, { key: 'env', label: 'Envelopes' }, { key: 'lfo', label: 'LFOs' }, { key: 'mod', label: 'Modulation', rows: { match: /^Patch \d+$/, title: 'Modulation', head: 'Patch' } }];

// ------------------------------------------------------------------ programs and tables in lists
const numbers = (object) => { const make = (ctx) => programChoices(ctx, { object, count: 256, label: (v) => (v < COUNT ? `${v + 1}` : `${v + 1} (ROM)`), slot: (v) => (v < COUNT ? ['user', v] : null) }); return { control: 'list', options: make(null), dynamic: (_d, ctx) => ({ options: make(ctx) }) }; };
const TABLE = { options: [...Array.from({ length: TABLES }, (_, i) => [i, `${i + 1}`]), ...ROM_TUNINGS.map((t, i) => [TABLES + i, `${TABLES + i + 1} ${t}`])], dynamic: (_d, ctx) => ({ options: [...Array.from({ length: TABLES }, (_, i) => [i, `${i + 1} ${ctx?.names?.tuning?.get?.(`user:${i}`) ?? ''}`.trim()]), ...ROM_TUNINGS.map((t, i) => [TABLES + i, `${TABLES + i + 1} ${t}`])] }) };
const CHANNEL = { options: Array.from({ length: 16 }, (_, i) => [i, `${i + 1}`]) }, OWN_XPOSE = { min: 4, max: 124, format: (v) => signed(v - 64) };

// ------------------------------------------------------------------ a multi: six parts and the voices
export const MULTI_PARAMS = [
  ...Array.from({ length: PARTS }, (_, i) => { const o = P0 + 10 * i, q = (k, d, label, type, more) => ({ key: `c${i}${k}`, offset: o + d, group: `Part ${i + 1}`, section: `part${i}`, label, ...type, ...more }); return [
    q('on', 0, 'On', { shift: 0, bits: 1, options: OFF_ON }), q('prog', 1, 'Instrument', numbers('instrument')), q('ch', 4, 'Channel', CHANNEL), q('low', 2, 'Low key', { min: 0, max: 127, format: keyName }), q('high', 3, 'High key', { min: 0, max: 127, format: keyName }),
    q('att', 5, 'Attenuation', { min: 0, max: 127, format: (v) => `${25 - steps5(0)(v)} dB` }), q('pan', 6, 'Pan', { min: 0, max: 127, format: (v) => signed(partPan(v)) }), q('tr', 8, 'Transpose', OWN_XPOSE), q('bend', 0, 'Bend range', { shift: 3, bits: 4, options: [...Array.from({ length: 13 }, (_, k) => [k, `${k}`]), [13, 'Def']] }, { help: 'Def: DefltBnd of the global settings' }),
    q('al', 7, 'Voices', { options: named(ASSIGN.slice(0, 10)) }), q('tt', 9, 'Tuning table', TABLE),
  ]; }).flat(),
  { key: 'user', offset: COMMON + 12, group: 'Voices', section: 'voices', label: 'Assign', options: list('Auto|User'), relayout: true, help: 'Auto: the unit gives the voices to the parts itself' },
  ...Array.from({ length: VOICES }, (_, i) => ({ key: `v${i}`, offset: COMMON + i, group: 'Voices', section: 'voices', label: `Voice ${i + 1}`, options: [[NONE, 'None'], ...Array.from({ length: PARTS }, (_, k) => [k, `Part ${k + 1}`])], dynamic: (d) => ({ hidden: d[COMMON + 12] !== 1 }) })),
];
export const MULTI_SECTIONS = [...Array.from({ length: PARTS }, (_, i) => ({ key: `part${i}`, label: `Part ${i + 1}` })), { key: 'voices', label: 'Voices' }];

// ------------------------------------------------------------------ a tuning table and the global settings
export const pitchText = (v) => { const c = cents(v & 31); return `${keyName(v >> 5)}${c ? ` +${c}` : ''}`; };
/** "C4 +28", "C4" or "60.28": a key and cents above it. */
export function pitchValue(t) {
  const m = /^\s*(?:([A-Ga-g])([#b]?)(-?\d)|(\d{1,3}))(?:[\s+.,]+(\d{1,2}))?\s*$/.exec(t); if (!m) return NaN;
  const key = m[4] !== undefined ? Number(m[4]) : { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] ? -1 : 0) + 12 * (Number(m[3]) + 1);
  return key < 0 || key > 127 ? NaN : key * 32 + Math.min(31, Math.round(Number(m[5] ?? 0) / 3.125));
}
export const TUNING_PARAMS = Array.from({ length: 128 }, (_, i) => ({ key: `t${i}`, offset: P0 + 2 * i, group: `Octave ${Math.floor(i / 12) - 1}`, label: keyName(i), min: 0, max: 4095, input: 'number', format: pitchText, parse: pitchValue, get: (d) => (d[P0 + 2 * i] & 31) | (d[P0 + 2 * i + 1] << 5), set: (d, v) => { d[P0 + 2 * i] = v & 31; d[P0 + 2 * i + 1] = v >> 5; } }));
const g = (i, group, label, type, more) => ({ key: `g${i}`, offset: i, group, label, ...type, ...more }), cc = { min: 0, max: 127, control: 'cc' };
export const GLOBAL_PARAMS = [
  g(0, 'Play', 'Mode', { options: list('Instrument|Multi') }), g(1, 'Play', 'Instrument', numbers('instrument')), g(5, 'Play', 'Multi', numbers('multi')), g(2, 'Play', 'Voices', { options: named(ASSIGN).slice(2) }, { help: 'For the mode Instrument' }), g(4, 'Play', 'Tuning table', TABLE, { help: 'For the mode Instrument' }), g(16, 'Play', 'Transpose', OWN_XPOSE), g(15, 'Play', 'Tune A', { min: 16, max: 67, format: (v) => `${v + 399}`, unit: 'Hz' }),
  g(6, 'MIDI', 'Base channel', CHANNEL), g(3, 'MIDI', 'Receive', { options: list('Poly|Omni') }), g(8, 'MIDI', 'Program change', { options: OFF_ON }), g(13, 'MIDI', 'Default bend range', { min: 0, max: 12 }),
  g(9, 'Modulation controllers', 'MIDI A', cc), g(10, 'Modulation controllers', 'MIDI B', cc), g(11, 'Modulation controllers', 'MIDI C', cc), g(12, 'Modulation controllers', 'MIDI D', cc), g(14, 'Display', 'Contrast', { min: 0, max: 8 }),
];

// ------------------------------------------------------------------ names and starting values (our own)
export const nameOf = (d) => String.fromCharCode(...d.slice(0, NAME)).replace(/[^ -~]/g, ' ').trimEnd();
export const putName = (d, t) => { for (let i = 0; i < NAME; i++) { const c = t.charCodeAt(i); d[i] = c >= 32 && c < 127 ? c : 32; } return d; };
export const fill = (d, params, values) => { const by = new Map(params.map((q) => [q.key, q])); for (const [k, v] of Object.entries(values)) writeParam(d, by.get(k), v); return d; };
export function initInstrument(name = 'Init') {
  const d = putName(new Uint8Array(INSTRUMENT), name), o = P0;
  for (const n of [0, 10]) d.set([64, 64, 127, 0, 64, 4, 0, 64, 64, 64], o + n);
  d.set([100, 100, 0, 95, 0, 64, 64, 3, 0, 0, 0, 95, 0, 64, 64, 3], o + 0x14); d[o + 0x0b] = 68;
  for (const n of [0, 5, 10]) d.set([0, 94, 0, 0, 1], o + 0x24 + n);
  for (const n of [0, 9, 18, 27]) d.set([0, 0, 0, 60, 0, 127, 127, 40, 0], o + 0x33 + n);
  d.set([0, 0, 0, 127, 64, 110], o + 0x57); for (let i = 0; i < PATCHES; i++) d[M0 + 4 * i + 1] = 64;
  return d;
}
export function initMulti(name = 'Init') {
  const d = putName(new Uint8Array(MULTI), name);
  for (let i = 0; i < PARTS; i++) d.set([(13 << 3) | (i ? 0 : 1), 0, 0, 127, i, 127, 64, 2, 64, 9], P0 + 10 * i);
  d.fill(NONE, COMMON, COMMON + VOICES); d[COMMON + 13] = 2; return d;
}
export const equalTuning = (name = 'Equal') => { const d = putName(new Uint8Array(TUNING), name); for (let i = 0; i < 128; i++) d[P0 + 2 * i + 1] = i; return d; };
export const initGlobals = () => Uint8Array.from([0, 128, 2, 0, 9, 128, 0, 1, 1, 0, 0, 0, 0, 12, 4, 41, 64]);
