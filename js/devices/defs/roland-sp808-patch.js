// An effect patch of the Roland SP-808 and SP-808EX: 256 bytes in the file EFFECT__.VS2 of the Zip disk (100 patches a file).
// Neither unit sends or takes a patch over MIDI: a patch travels in that file only. docs/devices/roland-sp-808.md.
//
//   byte 0-1  algorithm              12-13  place in the mixer (Fx Loc)        62-83   step modulator
//   2-11      name                   14-61  C1-C6, StM1, StM2: parameter,      86-99   switch of each block
//                                           value at MIN, value at MAX         100-    the settings of the blocks, one word each
// The unit stores the words that the algorithm uses and zeros after them; so does tidyPatch().
import { readParam, writeParam } from '../../core/model/memmap.js';
import { COMMON_MODEL, emptyReport, unit as toUnit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { effectKind, tidy, hashBytes } from './translate-helpers.js';
import { BLOCKS, ALGORITHMS, SP808_ALGORITHMS, FIXED, BLOCK_NOTES, HELP } from './roland-sp808-data.js';

export const PATCH = 256, NAME = 10, FAMILY = 'roland-sp-808';
const ON = 86, FIRST = 100, CONTROLS = 14, STEPS = 62, COMMON = 5, HIDDEN = { hidden: true };
const NOTES = ['C ', 'C#', 'D ', 'D#', 'E ', 'F ', 'F#', 'G ', 'G#', 'A ', 'A#', 'B '];
export const noteText = (v) => `${NOTES[v % 12].trim()}${Math.floor(v / 12) - 1}`;
const word = (d, at) => ((d[at] << 24) >> 16) | d[at + 1], put = (d, at, v) => { d[at] = v >> 8; d[at + 1] = v; };

// ------------------------------------------------------------------ the shown values
export const SYNC = ['OFF', '1/16T', '1/16', '1/16.', '1/8T', '1/8', '1/8.', '1/4T', '1/4', '1/4.', '1/2T', '1/2', '1/2.', '1 bar', '2 bars', '3 bars', '4 bars'];
export const STEP_NOTES = ['1/32', '1/16T', '1/16', '1/16.', '1/8T', '1/8', '1/8.', '1/4T', '1/4', '1/4.', '1/2T', '1/2', '1/2.', '1/1T', '1/1'];
const LISTS = {
  filter: 'LPF,BPF,HPF,NOTCH', heads: '1: S,2: M,3: L,4: S+M,5: M+L,6: S+L,7: ALL', mono3: 'MONO,ST,ALT', order: 'L>>R,L<<R', ratio: '1.5:1,2:1,4:1,100:1', shelf: 'SHELV,PEAK', gate: 'GATE,DUCK', fl: 'FL1,FL2,FL3,CHO', inv: 'NORM,INV',
  button: '1,2,3,4,1+4,2+4,3+4', stages: '4STG,8STG', model: 'NORM,HI-B', updown: 'DOWN,UP', disk: 'LP,EP,SP', lfo: 'TRI,SQR,SAW,S&H', wave: 'TRI,PLS,SAW', src: 'OSC1,OSC2,NOISE,EXTIN', alt: 'MONO,ALT', chfl: 'CHORS,FLANG', chvib: 'CHORS,VIB', st12: 'MONO,ST-1,ST-2',
  slope: '-12,-24', micin: 'DR-20,SML.D,HED.D,MIN.C,FLAT', micout: 'SML.D,VOC.D,LRG.D,SML.C,LRG.C,VNT.C,FLAT', lmt: 'LMT,DES', drive: 'METAL,DS,OD', amp: 'SMALL,BLTIN,2STAK,3STAK', env: 'SHARP,SOFT,LONG', vpan: 'MONO,ST,L>>R,L<<R', onoff: 'OFF,ON',
};
const listOf = Object.fromEntries(Object.entries(LISTS).map(([k, v]) => [k, v.split(',')]));
listOf.sync = SYNC; listOf.rate = ['THRU', ...Array.from({ length: 31 }, (_, i) => `1/${i + 2}`)]; listOf.bits = Array.from({ length: 16 }, (_, i) => String(16 - i));
const side = (v) => (v ? `${v < 0 ? 'L' : 'R'}${Math.abs(v)}` : '0');
const TEXT = { n: String, x10: (v) => String(v * 10), d1: (v) => (v / 10).toFixed(1), lr: side, pan: (v) => side(v - 64), pos: (v) => String(v - 50), lowcut: (v) => (v === 1 ? 'THRU' : String(v * 10)), highcut: (v) => (v === 201 ? 'THRU' : (v / 10).toFixed(1)), hpf: (v) => (v === 9 ? 'THRU' : (v / 10).toFixed(1)), note: noteText };
/** A block with its settings: { n, name, params: [{ label, min, max, kind, unit, first, text(v), options }] }. */
const BLOCK = BLOCKS.map(([name, ...rows], i) => ({ n: i + 1, name, params: rows.map((r) => {
  const [label, min, max, kind, unit, first] = r.split('|'), lo = Number(min), hi = Number(max), names = listOf[kind];
  const text = names ? (v) => names[v - (kind === 'heads' ? 1 : 0)] ?? String(v) : (v) => { const t = TEXT[kind](v); return unit && t !== 'THRU' && !(kind === 'lr' && !v) ? `${t} ${unit}` : t; };
  const shown = names && unit ? (v) => `${text(v)} ${unit}` : text;
  return { label, min: lo, max: hi, kind, unit, first: Number(first), text: shown, options: names ? Array.from({ length: hi - lo + 1 }, (_, k) => [lo + k, shown(lo + k)]) : null };
}) }));
/**
 * The layout of each algorithm: { name, blocks: [{ block, at (byte), from, count }], params, words }. ex: the SP-808EX, where
 * the synthesizer has five more settings in Synth Common. They stand after everything else, so both models agree on the rest.
 */
export const layoutOf = (ex) => ALGORITHMS.slice(0, ex ? undefined : SP808_ALGORITHMS).map(([name, ...numbers]) => {
  let at = FIRST; const blocks = numbers.map((n) => { const block = BLOCK[n - 1], count = n === 23 ? COMMON : block.params.length, b = { block, at, from: 0, count }; at += 2 * count; return b; });
  if (ex && numbers[0] === 23) { blocks.push({ block: BLOCK[22], at, from: COMMON, count: 5 }); at += 10; }
  return { name, blocks, params: blocks.flatMap((b) => b.block.params.slice(b.from, b.from + b.count).map((p, k) => ({ ...p, block: b.block, at: b.at + 2 * k }))), words: at / 2 };
});

// ------------------------------------------------------------------ the parameters of the page
const PLACES = ['SEND/RETURN', 'INS MASTER', 'INS RECORD', 'INS AUX-OUT', 'MIC/L PRE-EQ', 'MIC/LIN POST', 'Tr.A PRE-EQ', 'Tr.A POST-EQ'];
const CONTROL = [['C1', 'Knob C1.'], ['C2', 'Knob C2.'], ['C3', 'Knob C3.'], ['C4', 'Knob C4.'], ['C5 (BL)', 'The left D BEAM.'], ['C6 (BR)', 'The right D BEAM.'], ['StM1', 'The first row of the step modulator.'], ['StM2', 'The second row of the step modulator.']];
const list = (names) => names.map((n, i) => [i, n]);
const same = new Set(['Time', 'Rate', 'LFO1 Rate', 'LFO Rate']);

/** model: 'sp-808' or 'sp-808ex'. */
export function patchModel(model) {
  const ex = model === 'sp-808ex', L = layoutOf(ex), of = (d) => L[(d[0] << 8) | d[1]] ?? L[0], params = [];
  const add = (key, label, group, section, more) => params.push({ key, label, group, section, size: 1, ...more });
  const choices = L.map((a) => [[-1, 'OFF'], ...a.params.map((p, i) => [i, `${p.block.name}: ${p.label}`])]);
  add('algorithm', 'Algorithm', 'Patch', 'Effect', { offset: 0, size: 2, min: 0, max: L.length - 1, options: list(L.map((a) => a.name)), control: 'select', relayout: true, default: 0, help: 'The effect. A new algorithm starts with plain values.', after: (d) => { setAlgorithm(d, (d[0] << 8) | d[1]); } });
  add('place', 'Fx Loc', 'Patch', 'Effect', { offset: 13, min: 0, max: 7, options: list(PLACES), control: 'select', help: 'The place of the effect in the mixer.' });
  L.forEach((a, n) => a.blocks.forEach((b, j) => {
    const group = b.block.name, here = (f) => (d) => (((d[0] << 8) | d[1]) === n ? f?.(d) ?? {} : HIDDEN), key = (k) => `a${n}b${j}p${k}`;
    const sync = b.block.params.findIndex((p) => p.kind === 'sync'), syncAt = b.at + 2 * sync, drive = b.block.n === 43;
    const states = b.block.n === 1 ? [[0, 'OFF'], [1, 'ON'], [2, 'ALWAYS ON']] : FIXED.has(b.block.n) || b.from ? null : [[0, 'OFF'], [1, 'ON']];
    if (states) add(`a${n}b${j}on`, `${group} switch`, group, 'Effect', { offset: ON + 2 * j, size: 2, min: 0, max: states.length - 1, options: states, control: states.length === 2 ? 'switch' : 'select', dynamic: here(), help: 'Off: the sound passes this block without a change.' });
    b.block.params.slice(b.from, b.from + b.count).forEach((p, k) => {
      let f = null;
      if (sync >= 0 && same.has(p.label)) f = (d) => (word(d, syncAt) ? HIDDEN : null);
      if (p.label === 'L-R Order') f = (d) => (word(d, syncAt) ? null : HIDDEN);
      if (drive && p.label === 'Tone') f = (d) => (word(d, b.at) ? null : HIDDEN);
      if (drive && / Gain$/.test(p.label)) f = (d) => (word(d, b.at) ? HIDDEN : null);
      add(key(k), p.label, group, 'Effect', { offset: b.at + 2 * k, size: 2, signed: true, min: p.min, max: p.max, default: p.first, ...(p.options ? { options: p.options, control: p.kind === 'onoff' ? 'switch' : 'select' } : { format: p.text, control: 'knob' }), dynamic: here(f), help: HELP[p.label] });
    });
  }));
  // C1-C6 and the step modulator: what they move and how far
  CONTROL.forEach(([name, what], i) => {
    const at = CONTROLS + 6 * i, wanted = (d) => of(d).params[word(d, at)], group = 'Controls', section = 'Controls';
    add(`c${i}`, name, group, section, { offset: at, size: 2, signed: true, min: -1, max: 70, control: 'select', relayout: true, dynamic: (d) => ({ options: choices[(d[0] << 8) | d[1]] ?? choices[0] }), help: `${what} Select the setting that it moves.`, lineStart: true, after: (d, v) => { const p = of(d).params[v]; put(d, at + 2, p?.min ?? 0); put(d, at + 4, p?.max ?? 0); } });
    [['at MIN', 'min'], ['at MAX', 'max']].forEach(([label], k) => add(`c${i}v${k}`, `${name} ${label}`, group, section, { offset: at + 2 + 2 * k, size: 2, signed: true, min: -1199, max: 2400, control: 'knob', dynamic: (d) => { const p = wanted(d); return p ? { min: p.min, max: p.max, ...(p.options ? { options: p.options, control: 'select' } : { format: p.text }) } : HIDDEN; }, help: `The value at the ${k ? 'highest' : 'lowest'} position. The two values can stand the other way round.` }));
  });
  // the step modulator
  const S = 'Step modulator', noteRow = (d, row) => { const p = of(d).params[word(d, CONTROLS + 6 * (6 + row))]; return p?.kind === 'note'; };
  add('trig', 'Trig', S, S, { offset: STEPS, min: 0, max: 4, options: list(['1STEP', 'SINGLE', 'REPEAT', 'MEAS', 'SngPLY']), control: 'select', help: 'What starts the steps.' });
  add('stmwas', 'Was running', S, S, { offset: 84, size: 2, min: 0, max: 1, options: list(['OFF', 'ON']), control: 'switch', help: 'ON: the steps were running when the unit stored this patch. Then the unit lights the STEP MOD button with the patch.' });
  add('end', 'EndStep', S, S, { offset: STEPS + 1, min: 0, max: 15, control: 'knob', format: (v) => String(v + 1), parse: (t) => Number(t) - 1, help: 'The last step. Up to 8: two rows of 8 steps. From 9: one row of 16 steps for StM1 and StM2.' });
  add('bpm', 'BPM', S, S, { offset: STEPS + 2, size: 2, min: 0, max: 4801, control: 'knob', format: (v) => (v ? ((v + 199) / 10).toFixed(1) : 'SONG'), parse: (t) => (/song/i.test(t) ? 0 : Math.max(1, Math.round(parseFloat(t) * 10) - 199)), help: 'The tempo of the steps, or SONG for the tempo of the song.' });
  add('note', 'Step', S, S, { offset: STEPS + 4, min: 0, max: 14, options: list(STEP_NOTES), control: 'select', help: 'The length of a step.' });
  add('gate', 'Gate.T', S, S, { offset: STEPS + 5, min: 0, max: 101, control: 'knob', format: (v) => (v === 0 ? 'EXTN' : v === 101 ? 'LINK' : `${v}%`), parse: (t) => (/ext/i.test(t) ? 0 : /link/i.test(t) ? 101 : Math.round(parseFloat(t))), help: 'How long a note of the synthesizer sounds. EXTN: its trigger input. LINK: tied to the next.' });
  for (let i = 0; i < 16; i++) add(`step${i + 1}`, `Step ${i + 1}`, S, S, { offset: STEPS + 6 + i, min: 0, max: 127, control: 'knob', default: 64, dynamic: (d) => (noteRow(d, d[STEPS + 1] < 8 && i > 7 ? 1 : 0) ? { format: (v) => (v === 0 ? 'RST' : v === 1 ? 'TIE' : noteText(v)) } : {}), help: 'The value of this step.' });
  const by = new Map(params.map((p) => [p.key, p]));

  /** Our own plain values for an algorithm. The name, the place and the step modulator stay. */
  function setAlgorithm(d, n) {
    const a = L[n] ?? L[0]; d.fill(0, ON);
    a.blocks.forEach((b, j) => b.from || put(d, ON + 2 * j, FIXED.has(b.block.n) ? 2 : 1));
    a.params.forEach((p) => put(d, p.at, p.first));
    const knobs = a.params.map((p, i) => [p, i]).filter(([p]) => !p.options).slice(0, 4);
    for (let i = 0; i < 8; i++) { const k = knobs[i]; put(d, CONTROLS + 6 * i, k ? k[1] : -1); put(d, CONTROLS + 6 * i + 2, k ? k[0].min : 0); put(d, CONTROLS + 6 * i + 4, k ? k[0].max : 0); }
    return d;
  }
  function init(n = 0, name = 'INIT') {
    const d = new Uint8Array(PATCH); put(d, 0, n); setName(d, name); d.fill(64, STEPS + 6, STEPS + 22); d[STEPS + 1] = 7; d[STEPS + 4] = 2; d[STEPS + 5] = 50; return setAlgorithm(d, n);
  }
  /** The bytes as the unit stores them: zeros after the last word of the algorithm. */
  const tidyPatch = (d) => { const out = Uint8Array.from(d); out.fill(0, 2 * of(out).words); return out; };
  /** A patch this model can use: a known algorithm. */
  const isPatch = (d) => d.length === PATCH && ((d[0] << 8) | d[1]) < L.length;

  // ---------------------------------------------------------------- Head Library
  function toCommon(d) {
    const a = of(d), effects = {}, name = nameOf(d);
    a.blocks.forEach((b, j) => {
      const kind = KIND[b.block.n]; if (!kind || b.from || !word(d, ON + 2 * j)) return;
      const val = (...labels) => { const k = b.block.params.findIndex((p) => labels.includes(p.label)); if (k < 0) return undefined; const p = b.block.params[k]; return toUnit((127 * (word(d, b.at + 2 * k) - p.min)) / (p.max - p.min)); };
      const e = { type: b.block.name, level: val('FX Level', 'Echo Level', 'Mono.D') ?? 1, time: val('Rev Time', 'Time', 'RepeatRate'), feedback: val('Feedback', 'Intensity'), rate: val('Rate', 'LFO1 Rate', 'LFO Rate'), depth: val('Depth', 'LFO1 Depth', 'LFO Depth') };
      const where = kind === 'reverb' || kind === 'delay' ? kind : 'modulation'; for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k];
      effects[where] ??= e; if (kind === 'chorus') effects.chorus ??= e;
    });
    return { model: COMMON_MODEL, kind: 'effect', name, effects, extra: { family: FAMILY, model, memory: toBase64(tidyPatch(d)), match: hashBytes(tidyPatch(d)) } };
  }
  function fromCommon(c, base) {
    const r = emptyReport(), x = c?.extra;
    if (x?.family === FAMILY && x.memory) {
      const d = convert(fromBase64(x.memory), x.model, model);
      if (d) { r.mapped.push('every setting'); return { data: d, report: r }; }
      r.dropped.push('an algorithm that only the SP-808EX has');
    }
    const fx = c?.effects ?? {}, found = [['reverb', fx.reverb], ['delay', fx.delay], ['modulation', fx.modulation ?? fx.chorus]].filter(([, e]) => e && (e.level ?? 1) > 0);
    if (!found.length) { r.dropped.push('a sound without effects'); return { data: Uint8Array.from(base?.length === PATCH ? base : init()), report: r }; }
    const [what, e] = found[0], kind = what === 'modulation' ? effectKind(e.type ?? 'chorus') : what, n = ({ reverb: 3, delay: 5, chorus: 8, flanger: 11, phaser: 13, distortion: 15, wah: 14, pitch: 12 })[kind] ?? 8;
    const d = init(n, (c.name ?? 'EFFECT').slice(0, NAME)), set = (v, ...labels) => { const p = of(d).params.find((q) => labels.includes(q.label)); if (p && Number.isFinite(v)) put(d, p.at, Math.round(p.min + (fromUnit(v) / 127) * (p.max - p.min))); };
    if (n === 3) put(d, ON, 0); // no equalizer
    set(e.level, 'FX Level'); set(e.time, 'Rev Time', 'Time'); set(e.feedback, 'Feedback'); set(e.rate, 'Rate', 'LFO1 Rate', 'LFO Rate'); set(e.depth, 'Depth', 'LFO1 Depth', 'LFO Depth');
    r.approximated.push(what); for (const [other] of found.slice(1)) r.dropped.push(other);
    return { data: d, report: tidy(r) };
  }
  return { ex, params, by, layout: L, of, init, setAlgorithm, tidyPatch, isPatch, toCommon, fromCommon, noteRow };
}
const KIND = { 10: 'reverb', 4: 'delay', 5: 'delay', 16: 'delay', 28: 'delay', 31: 'delay', 34: 'delay', 47: 'delay', 11: 'flanger', 12: 'chorus', 13: 'phaser', 14: 'flanger', 15: 'chorus', 29: 'chorus', 32: 'chorus', 40: 'chorus', 45: 'chorus' };

/** A patch of one model for the other, or null where the SP-808 has not the algorithm. The SP-808EX has more settings at the end. */
export function convert(d, from, to) {
  if (d?.length !== PATCH) return null; const out = Uint8Array.from(d), n = (d[0] << 8) | d[1]; if (from === to || to === 'sp-808ex') return out;
  if (n >= SP808_ALGORITHMS) return null;
  const a = SP808[n]; out.fill(0, 2 * a.words);
  for (let c = CONTROLS; c < CONTROLS + 48; c += 6) if (word(out, c) >= a.params.length) { put(out, c, -1); put(out, c + 2, 0); put(out, c + 4, 0); }
  return out;
}
const SP808 = layoutOf(false);

export const nameOf = (d) => Array.from(d.subarray(2, 2 + NAME), (c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : c === 15 ? '>' : ' ')).join('').trimEnd();
export function setName(d, text) { if (text === nameOf(d)) return d; for (let i = 0; i < NAME; i++) { const c = text.charCodeAt(i); d[2 + i] = c >= 32 && c < 127 ? c : 32; } return d; }
/** What each block of an algorithm says under its title. */
export const blockInfo = () => Object.fromEntries(BLOCK.map((b) => [b.name, { note: BLOCK_NOTES[b.n], ...(/^Virtual VC[FA]$/.test(b.name) ? {} : { envelope: false }) }]));
export const _test = { BLOCK, word, put, readParam, writeParam };
