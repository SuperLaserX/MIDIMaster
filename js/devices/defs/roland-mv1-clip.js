// Roland MV-1: a clip's settings and its phrase (128 steps of 16 notes), and the phrase as a groove pattern.
// Bytes, ranges and how each was found: docs/devices/roland-mv1.md 4.3. Only named settings are parameters; the other
// bytes are read, kept and never changed. Used by roland-mv1.js; the addresses are offsets from the clip's base.
//
// Two rules of the unit, both measured:
//   - a signed setting (Shuffle, Transpose, Pad Octave and one unnamed byte) that is negative cannot be written: the
//     unit takes it as too high and stores the maximum. messages() leaves such bytes out, unsendable() names them.
//   - a value spread over nibbles is only taken whole, so a change always sends all of them.

import { dt1, intToAddr } from '../../core/midi/roland.js';
import { sortEvents, isNote, isCtl } from '../generic/groove/model.js';
import { ccName, noteName } from '../../core/music.js';

const BB = 128 * 128;
export const STEPS = 128;
export const STEP_SIZE = 128;
export const SLOTS = 16;
/** The phrase's bytes; addresses count from the clip's base. A pattern area takes two requests. */
export const PHRASE = {
  kind: 'phrase', size: STEPS * STEP_SIZE, addr: 3 * BB, requests: [[3 * BB, 8192], [3 * BB + 8192, 8192]],
  blocks: Array.from({ length: STEPS }, (_, s) => ({ key: 'step', part: s, addr: 3 * BB + s * STEP_SIZE, off: s * STEP_SIZE, size: STEP_SIZE })),
};

// ------------------------------------------------------------------ settings
const BLOCKS = [{ key: 'clip', addr: 0, off: 0, size: 64 }, { key: 'part', addr: BB, off: 64, size: 532 }, { key: 'seq', addr: 2 * BB, off: 596, size: 196 }].map((b) => ({ ...b, part: null }));
const [CLIP, PART, SEQ] = BLOCKS.map((b) => b.off);
export const TYPE = CLIP + 0x14; // 0 tone, 1 drum kit, 7F vocal or not used yet
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const list = (names, first = 0) => names.map((n, i) => [i + first, n]);
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const TONE_LAST = (names) => list([...names, 'TONE']);
/** Step Scale: [name, ticks of a quarter note when a step has 100 ticks (its start and length count in 1/100 step)]. */
export const SCALES = [['1/8', 200], ['1/16', 400], ['1/32', 800], ['1/4T', 150], ['1/8T', 300], ['1/16T', 600]];
export const TICKS = 100;

const at = (base, section, group) => (key, label, offset, more) => ({ key, label, section, group, offset: base + offset, size: 1, default: 0, ...more });
const amount = (def = 0, more = {}) => ({ min: 0, max: 127, default: def, ...more });
const offset64 = { bias: 64, min: -64, max: 63, format: plus };
/** Signed without an offset: a negative value is shown, but only 0 and up can be chosen here. */
export const signed = (lo, hi, unit = '') => ({
  signed: true, bits: 7, min: lo, max: hi, relayout: true, negative: true, control: 'list', help: 'Negative values can only be set on the MV-1',
  options: Array.from({ length: hi + 1 }, (_, v) => [v, `${plus(v)}${unit}`]),
});
// Scale tune: the cents of each tuning in key C, fitted to the unit's own tables of all 12 keys (docs 4.3)
const TUNINGS = ['CUSTOM', 'EQUAL', 'JUST-MAJ', 'JUST-MIN', 'PYTHAGORE', 'KIRNBERGE', 'MEANTONE', 'WERCKMEIS', 'ARABIC'];
const CENTS = [null, Array(12).fill(0), [16, -14, 20, 31, 2, 14, -16, 18, -12, 0, 32.7, 4], [16, 48.7, 20, 31, 2, 14, 47, 18, 29, 0, 33, 4],
  [-6, 8, -2, -12, 2, -8, 6, -4, 9.7, 0, -10, 4], [9.7, 0, 3, 4, -3, 8, 0, 7, 2, 0, 6, -1], [10, -14, 3, 20.7, -3, 14, -10, 7, -17, 0, 17, -7],
  [11.7, 2, 4, 6, 2, 10, 0, 8, 4, 0, 8, 4], [-6, 45, -2, -12, -51, -8, 43, -4, 47, 0, -10, -49]];
/** The twelve note tunes (cents, from C) the unit sets for a tuning (1-8) in a key: A stays at 0, except in ARABIC. */
export function scaleTunes(type, k) {
  const c = CENTS[type];
  return Array.from({ length: 12 }, (_, i) => Math.round(c[(i - k + 12) % 12] - (type === 8 ? 0 : c[(9 - k + 12) % 12])));
}
/** As the unit does it when the tuning or its key is set. */
const retune = (d) => { const type = d[PART + 0x1b]; if (type > 0 && type < 9) scaleTunes(type, d[PART + 0x1c]).forEach((v, i) => { d[PART + 0x1d + i] = 64 + v; }); };
const OFF_ON = { options: list(['OFF', 'ON']), control: 'switch' };
export const LANES = 8;
const LANE_CC = [[255, 'None'], ...Array.from({ length: 120 }, (_, n) => [n, n >= 80 && n < 84 ? `CTRL ${n - 79} (CC ${n})` : ccName(n) === `CC ${n}` ? `CC ${n}` : `CC ${n} ${ccName(n)}`]), [120, 'Channel pressure']];
export const withNegative = (p) => (p.negative ? { ...p, dynamic: (d) => { const v = toSigned(d[p.offset]); return v < 0 ? { options: [[v, `${v} (set on the MV-1)`], ...p.options] } : {}; } } : p);
const toSigned = (b) => (b > 63 ? b - 128 : b);

const seq = at(SEQ, 'clip', 'Sequence');
const mix = at(PART, 'clip', 'Mix');
const key = at(CLIP, 'clip', 'Key and pads');
const pitch = at(PART, 'tone', 'Pitch');
const porta = at(PART, 'tone', 'Portamento');
const shape = at(PART, 'tone', 'Filter and envelope');
const vib = at(PART, 'tone', 'Vibrato');
const play = at(PART, 'tone', 'Playing');
const tune = at(PART, 'tune', 'Scale tune');
const motion = at(SEQ, 'motion', 'Motion');
const PARAMS = [
  mix('mix_level', 'Mix Level', 0x211, amount(127)),
  mix('pan', 'Pan', 0x01, { ...offset64, format: (v) => (v < 0 ? `L${-v}` : v ? `${v}R` : '0') }),
  mix('delay_send', 'Delay Send', 0x14, amount()),
  mix('reverb_send', 'Reverb Send', 0x15, amount()),
  { ...seq('step_length', 'Step Length', 0x01, { min: 1, max: 128, default: 16, format: (v) => `${v} step${v === 1 ? '' : 's'}`, input: 'number' }), size: undefined, nibbles: 2 },
  seq('scale', 'Scale', 0x00, { options: list(SCALES.map(([n]) => n)), default: 1 }),
  seq('mode', 'Mode', 0x0e, { options: list(['FWD', 'REV', 'FWD+REV', 'INV', 'RND']) }),
  seq('shuffle', 'Shuffle', 0x0d, signed(-50, 50)),
  seq('quantize', 'Qtz C.Tight', 0x11, { min: 0, max: 100, format: (v) => (v ? `${v} %` : 'OFF') }),
  { ...seq('repeat', 'Repeat After', 0x09, { min: 0, max: 512, format: (v) => (v ? `${v} step${v === 1 ? '' : 's'}` : 'Step Length'), input: 'number', help: 'The clip starts again after this many steps. 0: after its Step Length' }), size: undefined, nibbles: 4 },
  seq('transpose', 'Transpose', 0x0f, signed(-12, 12)),
  key('key', 'Key', 0x15, { options: list(['NONE', ...NOTES]) }),
  key('key_scale', 'Key Scale', 0x16, { options: list(['NONE', 'MAJOR', 'MINOR']) }),
  key('pad_octave', 'Pad Octave', 0x17, signed(-5, 5)),
  { ...key('tempo', 'Tempo', 0x10, { min: 4000, max: 30000, default: 7000, format: (v) => `${(v / 100).toFixed(2)} BPM`, parse: (t) => { const v = Math.round(parseFloat(t) * 100); return Number.isFinite(v) ? v : null; } }), size: undefined, nibbles: 4 },
  play('level', 'Level', 0x00, amount(100, { help: 'The clip\'s part level. MIDI volume (CC 7) sets it too.' })),
  pitch('coarse', 'Coarse Tune', 0x02, { bias: 64, min: -48, max: 48, format: plus }),
  pitch('fine', 'Fine Tune', 0x03, { bias: 64, min: -50, max: 50, format: plus }),
  pitch('octave', 'Oct Shift', 0x12, { bias: 64, min: -3, max: 3, format: plus }),
  pitch('bend_range', 'Bend Range', 0x06, { options: TONE_LAST(Array.from({ length: 25 }, (_, i) => String(i))), default: 25 }),
  pitch('bend_mode', 'Bend Mode', 0x19, { options: list(['NORMAL', 'C+L', 'TONE']), default: 2 }),
  { ...pitch('pitch_bend', 'Pitch Bend', 0x20d, { bias: 8192, min: -8192, max: 8191, format: plus, input: 'number' }), size: undefined, nibbles: 4 },
  play('mono_poly', 'Mono/Poly', 0x04, { options: TONE_LAST(['MONO', 'POLY']), default: 2 }),
  play('legato', 'Legato', 0x05, { options: TONE_LAST(['OFF', 'ON']), default: 2 }),
  play('unison', 'Unison Sw', 0x18, { options: TONE_LAST(['OFF', 'ON']), default: 2 }),
  play('voice_assign', 'VoiceAsgn', 0x17, { options: list(['SINGLE', 'LIMIT', 'FULL']), default: 1 }),
  play('velo_sens', 'Velo Sens', 0x13, { bias: 64, min: -63, max: 63, format: plus }),
  play('velo_curve', 'Velo Curve', 0x1a, { options: list(['OFF', '1', '2', '3', '4']) }),
  porta('porta_switch', 'Portament', 0x07, { options: TONE_LAST(['OFF', 'ON']), default: 2 }),
  { ...porta('porta_time', 'Porta Time', 0x08, { min: 0, max: 128, default: 128, format: (v) => (v === 128 ? 'TONE' : String(v)) }), size: undefined, nibbles: 2 },
  ...[['cutoff', 'Cutoff', 0x0a], ['resonance', 'Resonance', 0x0b], ['attack', 'Attack', 0x0c], ['decay', 'Decay', 0x0d], ['release', 'Release', 0x0e]].map(([k, l, o]) => shape(k, l, o, offset64)),
  ...[['vib_rate', 'Vib Rate', 0x0f], ['vib_depth', 'Vib Depth', 0x10], ['vib_delay', 'Vib Delay', 0x11]].map(([k, l, o]) => vib(k, l, o, offset64)),
  ...[1, 2, 3, 4].map((n) => at(PART, 'tone', 'System controls')(`sys_ctrl${n}`, `SYS-Ctrl${n}`, 0x208 + n, amount())),
  tune('tune_type', 'Tuning', 0x1b, { options: list(TUNINGS), default: 1, after: retune, help: 'Sets the twelve notes below' }),
  tune('tune_key', 'Key', 0x1c, { options: list(NOTES), after: retune }),
  ...NOTES.map((n, i) => tune(`tune_${i}`, n, 0x1d + i, { ...offset64, group: 'Notes (cents)', after: (d) => { d[PART + 0x1b] = 0; d[PART + 0x1c] = 0; }, help: 'Changing a note makes the tuning CUSTOM, its key C' })),
  motion('motion', 'Motion', 0x12, { ...OFF_ON, default: 1, help: 'OFF: the clip plays without its motion' }),
  motion('bend_lane', 'Pitch Bend', 0xc3, { options: [[0, 'ON'], [1, 'OFF']] }),
  ...Array.from({ length: LANES }, (_, i) => [
    { ...motion(`lane${i + 1}_cc`, `Lane ${i + 1}`, 0x93 + 2 * i, { group: 'Motion lanes', options: LANE_CC, default: i < 4 ? 80 + i : 255 }), size: undefined, nibbles: 2 },
    motion(`lane${i + 1}_off`, `Lane ${i + 1} plays`, 0xb3 + i, { group: 'Motion lanes', options: [[0, 'ON'], [1, 'OFF']] }),
  ]).flat(),
  ...Array.from({ length: 128 }, (_, n) => at(SEQ, 'mutes', `Octave ${Math.floor(n / 12) - 1}`)(`mute${n}`, `${noteName(n)} (${n})`, 0x13 + n, { options: [[0, 'ON'], [1, 'MUTE']], control: 'switch' })),
].map(withNegative);
/** What a CTRL knob can be assigned to: 2000h + the setting's place in the part block (one more before Porta Time). */
const KNOB_TARGETS = [...PARAMS.filter((p) => p.offset >= PART && p.offset < SEQ && !(p.offset >= PART + 0x29 && p.offset < PART + 0x209)).map((p) => {
  const o = p.offset - PART;
  return [0x2000 + (o >= 0x209 ? 0xa1 - 0x209 + Math.min(o, 0x20d) + (o > 0x20d ? 1 : 0) : o < 0x0a ? o + 1 : o), p.section === 'tune' && !/^tune_[tk]/.test(p.key) ? `Tune ${p.label}` : p.section === 'tune' && p.key === 'tune_key' ? 'Tuning Key' : p.label];
})].sort((a, b) => a[0] - b[0]);
export const knobName = (id) => KNOB_TARGETS.find(([v]) => v === id)?.[1] ?? null;
PARAMS.push(...[0, 1, 2, 3].map((n) => {
  const p = { ...at(PART, 'clip', 'Knobs')(`ctrl${n + 1}`, `CTRL ${n + 1}`, 0x29 + 60 * n, { control: 'list', default: 0x2014, help: 'What the knob changes on this clip' }), size: undefined, nibbles: 4, options: KNOB_TARGETS };
  const id = (d) => d.subarray(p.offset, p.offset + 4).reduce((v, b) => v * 16 + b, 0);
  return { ...p, dynamic: (d) => { const v = id(d); return knobName(v) ? {} : { options: [[v, v ? `Unknown (${v})` : 'None'], ...KNOB_TARGETS] }; } };
}));

export const SETTINGS = { kind: 'clip', size: BLOCKS.reduce((n, b) => n + b.size, 0), blocks: BLOCKS, params: PARAMS, byKey: new Map(PARAMS.map((p) => [p.key, p])), span: 2 * BB + 196, requests: BLOCKS.map((b) => [b.addr, b.size]) };
export const NAME = { length: 16, get: (d) => String.fromCharCode(...d.subarray(0, 16)).replace(/[^\x20-\x7e]/g, ' ').trimEnd() };

/** Every byte that is negative, and so cannot be sent: [{ offset, value, label }] (label null: not named). */
const SIGNED = [CLIP + 0x17, SEQ + 0x0d, SEQ + 0x0f, SEQ + 0x10];
export const unsendable = (d) => SIGNED.filter((o) => d[o] > 63).map((o) => ({ offset: o, value: toSigned(d[o]), label: PARAMS.find((p) => p.offset === o)?.label ?? null }));

/** What the unit puts on CTRL 1-3 of an unused clip, by track (CTRL 4: Delay Send): 2000h + a byte's place in the part block. */
const KNOBS = [[0x20a1, 0x20a2, 0x200e], [0x200a, 0x20a1, 0x20a5], [0x20a1, 0x200e, 0x20a5], [0x200a, 0x200d, 0x2015], [0x20a1, 0x200d, 0x200e], [0x200a, 0x20a1, 0x2015], [0x200a, 0x20a1, 0x2015]];
const NOTE_FIRST = [60, 60, 60, 36, 24, 60, 60, 60];
/**
 * An unused clip as the unit makes it in a new project, for a track (0-7). The bytes without a name are the unit's own
 * too: Init and Send would else detune the clip (scale tunes, pitch bend) and empty its knobs. Pad Octave stays 0,
 * also for BASS, whose clips start at -3: a negative value cannot be sent.
 */
export function initSettings(type = 0, track = type === 1 ? 3 : type === 0x7f ? 7 : 0) {
  const d = new Uint8Array(SETTINGS.size);
  const nib = (o, n, v) => { for (let i = 0; i < n; i++) d[o + i] = (v >> (4 * (n - 1 - i))) & 15; };
  d.fill(0x20, 0, 16);
  for (const p of PARAMS) {
    const v = (p.default ?? 0) + (p.bias ?? 0);
    if (p.nibbles) nib(p.offset, p.nibbles, v); else d[p.offset] = v & 127;
  }
  d[TYPE] = type;
  if (type === 0x7f) for (let k = 0; k < 4; k++) nib(PART + 0x29 + 60 * k, 4, 0);
  if (type !== 0x7f && KNOBS[track]) [...KNOBS[track], 0x2014].forEach((id, k) => nib(PART + 0x29 + 60 * k, 4, id));
  nib(PART + 0x212, 2, NOTE_FIRST[track]);
  d[SEQ + 0x04] = 1; d[SEQ + 0x06] = 8; d[SEQ + 0x10] = 0x7e; d[SEQ + 0x12] = type === 0x7f ? 0 : 1;
  [0x50, 0x51, 0x52, 0x53].forEach((v, i) => nib(SEQ + 0x93 + 2 * i, 2, v)); d.fill(15, SEQ + 0x9b, SEQ + 0xb3);
  return d;
}

// ------------------------------------------------------------------ the phrase
const EMPTY_STEP = (() => { const s = new Uint8Array(STEP_SIZE); s.fill(15, 0x10, 0x30); s.fill(80, 0x30, 0x40); s.fill(80, 0x60, 0x70); return s; })();
export const emptyPhrase = () => { const d = new Uint8Array(PHRASE.size); for (let s = 0; s < STEPS; s++) d.set(EMPTY_STEP, s * STEP_SIZE); return d; };

/** Slot k of a step: { note, vel, sta, end, sub, col0 }, or null when it holds no note. */
function slot(d, s, k) {
  const o = s * STEP_SIZE;
  const note = d[o + 0x10 + 2 * k] * 16 + d[o + 0x11 + 2 * k];
  if (note > 127) return null;
  return { note, vel: d[o + 0x30 + k], sta: d[o + 0x40 + 2 * k] * 16 + d[o + 0x41 + 2 * k], end: d[o + 0x60 + k], sub: d[o + 0x70 + k], prob: d[o + k] };
}
const stepText = (d, s) => Array.from({ length: SLOTS }, (_, k) => slot(d, s, k)).filter(Boolean).map((x) => Object.values(x).join(',')).sort().join(' ');
function putSlot(d, s, k, x) {
  const o = s * STEP_SIZE;
  d[o + k] = x.prob ?? 0;
  d[o + 0x10 + 2 * k] = x.note >> 4; d[o + 0x11 + 2 * k] = x.note & 15;
  d[o + 0x30 + k] = x.vel;
  d[o + 0x40 + 2 * k] = x.sta >> 4; d[o + 0x41 + 2 * k] = x.sta & 15;
  d[o + 0x60 + k] = x.end;
  d[o + 0x70 + k] = x.sub ?? 0;
}

/**
 * The notes of the first `length` steps as pattern events. A note that fills its step to the end goes on in the next
 * step when that holds the same note from its start without SUB: the unit plays it as one long note, whatever the
 * velocity, MTE or slot there (heard over USB). The later steps' own velocity and MTE are kept in `held`: [[vel, prob]].
 */
export function phraseEvents(d, length, part) {
  const events = [];
  let open = new Map(); // note -> the event that reaches the end of the step before
  for (let s = 0; s < length; s++) {
    const next = new Map();
    for (let k = 0; k < SLOTS; k++) {
      const x = slot(d, s, k);
      if (!x) continue;
      let e = x.sta === 0 && !x.sub ? open.get(x.note) : null;
      if (e) { e.gate += x.end; e.held.push([x.vel, x.prob]); open.delete(x.note); } else {
        e = { part, tick: s * TICKS + x.sta, note: x.note, vel: x.vel, gate: Math.max(1, x.end - x.sta), slot: k, held: [], ...(x.sub ? { sub: x.sub } : {}), ...(x.prob ? { prob: x.prob } : {}) };
        events.push(e);
      }
      if (x.end === TICKS) next.set(x.note, e);
    }
    open = next;
  }
  return events.map(({ held, ...e }) => (held.some(([v, p]) => v !== e.vel || p) ? { ...e, held } : e));
}

/**
 * Pattern events written over the first `length` steps of a phrase; the steps after them stay. report: what did not
 * fit (more than 16 notes in a step, a note cut by the next one of the same pitch, or by the clip's end).
 */
export function eventsToPhrase(events, length, base, report = []) {
  const d = Uint8Array.from(base);
  for (let s = 0; s < length; s++) d.set(EMPTY_STEP, s * STEP_SIZE);
  const total = length * TICKS;
  const notes = events.filter((e) => isNote(e) && e.tick < total).sort((a, b) => a.tick - b.tick || (a.slot ?? 99) - (b.slot ?? 99) || a.note - b.note);
  let full = 0, cut = 0, late = 0, same = 0;
  const later = new Map(); // the next note of the same pitch
  const nextOf = new Map();
  // a step plays a note once: a second one of the same pitch in it stays silent on the unit
  const seen = new Set();
  for (let i = 0; i < notes.length; i++) { const k = `${Math.floor(notes[i].tick / TICKS)}:${notes[i].note}`; if (seen.has(k)) { notes.splice(i--, 1); same++; } else seen.add(k); }
  for (let i = notes.length - 1; i >= 0; i--) { nextOf.set(notes[i], later.get(notes[i].note)); later.set(notes[i].note, notes[i]); }
  const steps = Array.from({ length }, () => []);
  for (const e of notes) {
    let end = e.tick + Math.max(1, Math.round(e.gate ?? 1));
    const after = nextOf.get(e); const next = after?.tick ?? Infinity;
    // the same pitch again: this note ends there. Right up to a step's start it would become one long note with the next
    if (end > next) { cut++; end = next; }
    if (end === next && next % TICKS === 0 && !after.sub) end = Math.max(e.tick + 1, end - 1);
    if (end > total) { late++; end = total; }
    for (let s = Math.floor(e.tick / TICKS), n = 0; s * TICKS < end; s++, n++) {
      const first = n === 0;
      steps[s].push({ note: e.note & 127, vel: Math.max(1, Math.min(127, Math.round((first ? e.vel : e.held?.[n - 1]?.[0] ?? e.vel) ?? 100))), sta: first ? e.tick % TICKS : 0, end: Math.min(TICKS, end - s * TICKS), sub: first ? e.sub ?? 0 : 0, prob: first ? e.prob ?? 0 : e.held?.[n - 1]?.[1] ?? 0, want: e.slot });
    }
  }
  steps.forEach((all, s) => {
    const used = new Array(SLOTS).fill(false);
    const rest = [];
    for (const x of all) if (x.want !== undefined && x.want < SLOTS && !used[x.want]) { used[x.want] = true; putSlot(d, s, x.want, x); } else rest.push(x);
    for (const x of rest) { const k = used.indexOf(false); if (k < 0) { full++; continue; } used[k] = true; putSlot(d, s, k, x); }
    // the same notes in other slots: the step stays as it is
    if (stepText(d, s) === stepText(base, s)) d.set(base.subarray(s * STEP_SIZE, (s + 1) * STEP_SIZE), s * STEP_SIZE);
  });
  if (full) report.push(`${full} notes left out: a step holds ${SLOTS} notes.`);
  if (same) report.push(`${same} notes left out: a step plays the same note once (SUB repeats it).`);
  if (cut) report.push(`${cut} notes shortened: a note ends where the same note starts again.`);
  if (late) report.push(`${late} notes shortened to the clip's end.`);
  return d;
}

// ------------------------------------------------------------------ motion
// A step holds 8 lanes of 8 values (nibble pairs, FF = none, at even points of the step) and 8 pitch bend values of 14 bits
// (4 nibbles, FFFF = none). A lane plays as the controller number of the clip's settings; without a value it holds the last one.
const BEND_SIZE = 32;
const POINT = TICKS / LANES;
/** The motion of the first `steps` steps as one object: the lanes' steps, then the bend's. */
export function motionLayout(steps) {
  const blocks = [], requests = [];
  for (let s = 0; s < steps; s++) blocks.push({ key: 'motion', part: s, addr: 4 * BB + s * STEP_SIZE, off: s * STEP_SIZE, size: STEP_SIZE });
  for (let s = 0; s < steps; s++) blocks.push({ key: 'bend', part: s, addr: 5 * BB + s * STEP_SIZE, off: steps * STEP_SIZE + s * BEND_SIZE, size: BEND_SIZE });
  // here the unit counts a request's size in addresses, the gaps between two bend steps included
  for (let s = 0; s < steps; s += 64) requests.push([4 * BB + s * STEP_SIZE, Math.min(64, steps - s) * STEP_SIZE]);
  for (let s = 0; s < steps; s += 64) requests.push([5 * BB + s * STEP_SIZE, Math.min(64, steps - s) * STEP_SIZE]);
  return { kind: 'motion', steps, size: steps * (STEP_SIZE + BEND_SIZE), blocks, requests };
}
export const emptyMotion = (steps) => new Uint8Array(steps * (STEP_SIZE + BEND_SIZE)).fill(15);
export const laneKey = (i) => `lane${i + 1}`;
/** Motion bytes as knob events: { part, tick, ctl: 'lane1'..'lane8' | 'bend', value } (bend: -8192 to 8191). */
export function motionEvents(d, steps, part) {
  const out = [];
  for (let s = 0; s < steps; s++) for (let k = 0; k < LANES; k++) {
    const tick = s * TICKS + Math.ceil(k * POINT);
    for (let l = 0; l < LANES; l++) { const o = s * STEP_SIZE + 2 * (l * LANES + k); const v = d[o] * 16 + d[o + 1]; if (v < 128) out.push({ part, tick, ctl: laneKey(l), value: v }); }
    const o = steps * STEP_SIZE + s * BEND_SIZE + 4 * k; const v = ((d[o] * 16 + d[o + 1]) * 16 + d[o + 2]) * 16 + d[o + 3];
    if (v < 16384) out.push({ part, tick, ctl: 'bend', value: v - 8192 });
  }
  return out;
}
/** Knob events as the motion of `steps` steps; of several values within an eighth of a step the last one stays. */
export function eventsToMotion(events, steps) {
  const d = emptyMotion(steps);
  for (const e of events.filter((x) => isCtl(x) && x.tick >= 0 && x.tick < steps * TICKS).sort((a, b) => a.tick - b.tick)) {
    const s = Math.floor(e.tick / TICKS), k = Math.floor((e.tick % TICKS) / POINT);
    if (e.ctl === 'bend') {
      const v = Math.max(0, Math.min(16383, Math.round(e.value) + 8192)); const o = steps * STEP_SIZE + s * BEND_SIZE + 4 * k;
      for (let i = 0; i < 4; i++) d[o + i] = (v >> (4 * (3 - i))) & 15;
    } else {
      const l = Number(/^lane([1-8])$/.exec(e.ctl)?.[1] ?? 0) - 1; if (l < 0) continue;
      const v = Math.max(0, Math.min(127, Math.round(e.value))); const o = s * STEP_SIZE + 2 * (l * LANES + k);
      d[o] = v >> 4; d[o + 1] = v & 15;
    }
  }
  return d;
}
/** The blocks of a motion layout that differ in the first `steps` steps. b may hold more or fewer steps than a. */
export function changedMotion(a, L, b, M = L, steps = Math.min(L.steps, M.steps)) {
  const other = new Map(M.blocks.map((x) => [x.key + x.part, x]));
  return L.blocks.filter((x) => { if (x.part >= steps) return false; const y = other.get(x.key + x.part); for (let i = 0; i < x.size; i++) if (a[x.off + i] !== b[y.off + i]) return true; return false; });
}
export const blockMessage = (model, dev, base, data, b) => dt1(model, dev, intToAddr(base + b.addr), Array.from(data.subarray(b.off, b.off + b.size)));
/** The controller of each lane: 0-119 a CC, 120 channel pressure, 255 none. */
export const laneNumbers = (d) => Array.from({ length: LANES }, (_, i) => d[SEQ + 0x93 + 2 * i] * 16 + d[SEQ + 0x94 + 2 * i]);
export const motionOn = (d) => d[SEQ + 0x12] === 1;
/** A clip's lanes for the pattern page, named after what its knobs change: [{ key, label, min, max, cc }]. */
export function laneControls(d) {
  const at4 = (o) => d.subarray(o, o + 4).reduce((v, b) => v * 16 + b, 0);
  const named = laneNumbers(d).flatMap((n, i) => {
    if (n > 120) return [];
    const target = n >= 80 && n < 84 ? knobName(at4(PART + 0x29 + 60 * (n - 80))) : null;
    return [{ key: laneKey(i), label: n === 120 ? 'Channel pressure' : n >= 80 && n < 84 ? `CTRL ${n - 79}${target ? `: ${target}` : ''}` : LANE_CC.find(([v]) => v === n)[1], min: 0, max: 127, ...(n < 120 ? { cc: n } : { pressure: true }) }];
  });
  return [...named, { key: 'bend', label: 'Pitch Bend', min: -8192, max: 8191 }];
}

/** The steps that differ: [step index]. */
export const changedSteps = (a, b) => Array.from({ length: STEPS }, (_, s) => s).filter((s) => { for (let i = s * STEP_SIZE; i < (s + 1) * STEP_SIZE; i++) if (a[i] !== b[i]) return true; return false; });

/** Per note, beside its time, length and velocity (the event list's columns). */
export const NOTE_FIELDS = [
  { key: 'sub', label: 'SUB', min: 0, max: 9, default: 0, help: 'Repeats within the step. 1: two, 2: three, 3: four. Of three: 5 plays 1 and 3, 6 only 2, 7 only 3, 8 plays 1 and 2. Of four: 4 plays 1 and 2, 9 plays 1 to 3' },
  { key: 'prob', label: 'MTE %', min: 0, max: 100, default: 0, help: 'How often the note stays silent: 0 always sounds, 100 never' },
];

// ------------------------------------------------------------------ messages
/** One block as DT1 messages, without the bytes in `skip` (flat offsets into data). */
function pieces(model, dev, base, block, data, skip, chunk = 128) {
  const out = [];
  let from = null;
  const flush = (to) => { for (let o = from; o < to; o += chunk) out.push(dt1(model, dev, intToAddr(base + block.addr + o), Array.from(data.subarray(block.off + o, block.off + Math.min(to, o + chunk))))); from = null; };
  for (let i = 0; i < block.size; i++) { if (skip.has(block.off + i)) { if (from !== null) flush(i); } else if (from === null) from = i; }
  if (from !== null) flush(block.size);
  return out;
}
/** All settings of a clip as messages, without what the unit would not take. */
export const settingsMessages = (model, dev, base, data) => { const skip = new Set(unsendable(data).map((x) => x.offset)); return SETTINGS.blocks.flatMap((b) => pieces(model, dev, base, b, data, skip)); };
export const stepMessage = (model, dev, base, phrase, s) => dt1(model, dev, intToAddr(base + PHRASE.addr + s * STEP_SIZE), Array.from(phrase.subarray(s * STEP_SIZE, (s + 1) * STEP_SIZE)));

// ------------------------------------------------------------------ the phrase as a pattern
const nibbles2 = (d, o) => d[o] * 16 + d[o + 1];
export const stepLength = (d) => Math.max(1, Math.min(STEPS, nibbles2(d, SEQ + 1)));
export const LENGTH_AT = { addr: 2 * BB + 1, off: SEQ + 1 };

/** A pattern (groove/model.js) of a clip. part: { key, label, channel }. Steps after the length are kept in `phrase`. motion: the bytes of motionLayout(its length). */
export function toPattern(settings, phrase, part, motion = null) {
  const scale = Math.min(SCALES.length - 1, settings[SEQ]);
  const length = stepLength(settings);
  const drum = settings[TYPE] === 1;
  return sortEvents({
    name: NAME.get(settings), ppq: SCALES[scale][1], timeSig: [4, 4], tempo: ((nibbles2(settings, 0x10) << 8) | nibbles2(settings, 0x12)) / 100 || 120, swing: 0.5, length: length * TICKS,
    parts: [{ ...part, lanes: laneControls(settings), kind: drum ? 'drum' : 'melodic', sound: { label: drum ? 'Drum kit' : 'Tone' }, overlap: false }],
    events: [...phraseEvents(phrase, length, part.key), ...(motion ? motionEvents(motion, length, part.key) : [])], phrase, ...(motion ? { motion: { steps: length, data: motion } } : {}),
  });
}
