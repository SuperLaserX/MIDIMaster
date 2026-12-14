// Roland TR-8S patterns: the step and motion words of a variation and the shared groove model
// (js/devices/generic/groove/model.js). A pattern (2p q0 00 00) holds its settings (ptnCmn) and 10 variations (A-H,
// FILL 1, FILL 2); a variation holds the accent track (ACCENT PTN, ACCENT PTN_WEAK: 16 bits, bit 0 = step 1), 12 step
// tracks (BD ... RC and TRIGGER, 16 step words each), 13 motion tracks (BD ... RC and two more) and a reserved run.
//
// Step word (32 bits; docs/devices/roland-tr-8s.md "Step word"): bits 0-6 velocity (0 = no step), 8-11 sub step
// (0 none, 1 FLAM, 2 = 1/2, 3 = 1/3, 4 = 1/4), 12-14 kept as found (meaning to check), 15 ALT, 16-19 probability
// (0 '---', 1-10 = 90 % ... 0 %), 20-23 the sub steps' probability, 24-31 not used in the unit's data (kept).
// Motion word: three 8-bit values by the motion table's "order" (order 0 in bits 16-23, 1 in 8-15, 2 in 0-7) and 8 flag
// bits (24-31) whose meaning is still to check: the codec keeps the flags of every word as they are and, for a value
// the user sets where the word held none, sets the flag the unit's own data pair with that order (24 / 30 / 31).
//
// In the model a step is one tick (ppq from the pattern's Scale: 8th (T) 3, 16th (T) 6, 16th 4, 32nd 8); the
// instruments are notes of one drum part (their MIDI notes, system Inst Note); the step fields travel on the event
// (sub, prob, subProb, alt, x: bits 12-14, hi: bits 24-31) and the accent as a knob lane ('accent': 0 none, 1 weak, 2
// strong), the motion as knob lanes ('m<track>.<order>', with its flags in pattern.tr8sMotion).

import { STRUCTS, STRINGS } from './roland-tr-8s-map.js';
import { PTN, PTN_COMMON, VAR_SIZE, structAt, getField, setField, INSTRUMENTS, VARIATIONS } from './roland-tr-8s-mem.js';

export const SUB_STEPS = ['---', 'FLAM', '1/2', '1/3', '1/4'];
export const PROBABILITY = STRINGS.probability; // '---', '90' ... '0'
export const TRACKS = [...INSTRUMENTS, 'TRIGGER'];
export const DEFAULT_NOTES = [36, 38, 43, 47, 50, 37, 39, 42, 46, 49, 51];
export const PPQ_OF_SCALE = [3, 6, 4, 8];
// the motion lanes: an instrument's TUNE (order 0, centre 128), DECAY (1), CTRL (2, centre 128); the two others hold
// REVERB LEVEL, DELAY LEVEL, DELAY TIME, DELAY FEEDBACK, MFX SW and MFX DEPTH by order (the script's motionPrm table;
// which of the two lanes holds which is still to check: here OTH0 = reverb / delay level / time, OTH1 = feedback / MFX)
export const MOTION_LANES = [
  ...INSTRUMENTS.map((x) => [`${x} TUNE`, `${x} DECAY`, `${x} CTRL`]),
  ['REVERB LEVEL', 'DELAY LEVEL', 'DELAY TIME'],
  ['DELAY FEEDBACK', 'MFX SW', 'MFX DEPTH'],
];
const FLAG_OF_ORDER = [0, 6, 7]; // the bit in the flags byte (bits 24, 30, 31 of the word)

export function decodeStep(w) {
  w >>>= 0;
  return { vel: w & 127, b7: (w >> 7) & 1, sub: (w >> 8) & 15, x: (w >> 12) & 7, alt: (w >> 15) & 1, prob: (w >> 16) & 15, subProb: (w >> 20) & 15, hi: (w >>> 24) & 255 };
}
export function encodeStep(s) {
  return ((s.vel & 127) | ((s.b7 & 1) << 7) | ((s.sub & 15) << 8) | ((s.x & 7) << 12) | ((s.alt & 1) << 15) | ((s.prob & 15) << 16) | ((s.subProb & 15) << 20) | ((s.hi & 255) << 24)) >>> 0;
}
export const decodeMotion = (w) => ({ v: [(w >>> 16) & 255, (w >>> 8) & 255, w & 255], flags: (w >>> 24) & 255 });
export const encodeMotion = ({ v, flags }) => (((flags & 255) << 24) | ((v[0] & 255) << 16) | ((v[1] & 255) << 8) | (v[2] & 255)) >>> 0;

/** Where the tracks of variation v (0-9) are in the pattern data. */
export function varOffsets(v) {
  const base = PTN_COMMON + v * VAR_SIZE;
  return {
    accent: base,
    step: (t) => structAt(PTN, `ptnVar${String(t + 1).padStart(2, '0')}`, v).offset,
    motion: (t) => structAt(PTN, `ptnVar${String(t + 13).padStart(2, '0')}`, v).offset,
  };
}
const cmn = (name) => STRUCTS.ptnCmn.fields.find(([n]) => n === name);
export const ptnField = (d, name) => { const f = cmn(name); return getField(d, f[1], f[2]); };
export const setPtnField = (d, name, v) => { const f = cmn(name); setField(d, f[1], f[2], v); };
export const patternName = (d) => String.fromCharCode(...d.subarray(0, 16)).replace(/[\x00-\x1f]/g, ' ').trimEnd();

/** The last step of variation v (0-based: 0-15). */
export function lastStep(d, v) {
  if (v < 8) return ptnField(d, `VARIATON ${VARIATIONS[v]} LAST STEP`);
  return ptnField(d, `FILL ${v - 7} LAST STEP`);
}

/**
 * Variation v of a pattern's data as a groove pattern. notes: the 11 instrument notes and the TRIGGER note (system
 * Inst Note; null: the default notes and 0 for TRIGGER). channel: the Pattern Ch.
 */
export function toModel(d, v, { notes = null, channel = 9, label = '' } = {}) {
  const nn = notes ?? [...DEFAULT_NOTES, 0];
  const scale = ptnField(d, 'SCALE(COMMON)');
  const ppq = PPQ_OF_SCALE[scale] ?? 4;
  const o = varOffsets(v);
  const events = [];
  for (let t = 0; t < 12; t++) {
    for (let s = 0; s < 16; s++) {
      const w = getField(d, o.step(t) + 8 * s, 'n8') >>> 0;
      if (!w) continue;
      const st = decodeStep(w);
      if (!st.vel) { events.push({ part: 'TR', tick: s, ctl: `raw${t}`, value: w, hidden: true }); continue; }
      events.push({ part: 'TR', tick: s, note: nn[t], vel: st.vel, gate: 1, sub: st.sub, prob: st.prob, subProb: st.subProb, alt: st.alt, x: st.x, b7: st.b7, hi: st.hi, track: t });
    }
  }
  const strong = getField(d, o.accent, 'n4');
  const weak = getField(d, o.accent + 4, 'n4');
  for (let s = 0; s < 16; s++) {
    const a = (strong >> s) & 1 ? 2 : (weak >> s) & 1 ? 1 : 0;
    if (a) events.push({ part: 'TR', tick: s, ctl: 'accent', value: a });
  }
  const motion = [];
  for (let t = 0; t < 13; t++) {
    const flags = [];
    for (let s = 0; s < 16; s++) {
      const w = getField(d, o.motion(t) + 8 * s, 'n8') >>> 0;
      const m = decodeMotion(w);
      flags.push(m.flags);
      m.v.forEach((x, k) => { if (x || (m.flags & (1 << FLAG_OF_ORDER[k]))) events.push({ part: 'TR', tick: s, ctl: `m${t}.${k}`, value: x }); });
    }
    motion.push(flags);
  }
  const last = lastStep(d, v);
  return {
    name: patternName(d), label, ppq, timeSig: [4, 4], tempo: ptnField(d, 'TEMPO') / 10,
    swing: 0.5 + (ptnField(d, 'SHUFFLE(COMMON)') - 128) / 1024,
    length: last + 1,
    parts: [{ key: 'TR', label: 'TR-8S', kind: 'drum', channel, kit: 'current' }],
    events, variation: v, scale, tr8sMotion: motion, tr8sNotes: nn,
  };
}

/** Write a groove pattern back into variation v of the pattern data (a copy is returned). */
export function fromModel(pattern, d0, v, { notes = null } = {}) {
  const d = Uint8Array.from(d0);
  const nn = notes ?? pattern.tr8sNotes ?? [...DEFAULT_NOTES, 0];
  const o = varOffsets(v);
  const words = Array.from({ length: 12 }, () => new Array(16).fill(0));
  for (const e of pattern.events) {
    if (e.tick < 0 || e.tick > 15 || e.part !== 'TR') continue;
    if (e.ctl?.startsWith?.('raw')) { const t = Number(e.ctl.slice(3)); if (t >= 0 && t < 12) words[t][e.tick] = e.value >>> 0; continue; }
    if (e.note === undefined || e.ctl !== undefined) continue;
    const t = e.track ?? nn.indexOf(e.note);
    if (t < 0 || t > 11) continue;
    words[t][e.tick] = encodeStep({ vel: Math.max(1, Math.min(127, Math.round(e.vel ?? 80))), b7: e.b7 ?? 0, sub: e.sub ?? 0, x: e.x ?? 0, alt: e.alt ?? 0, prob: e.prob ?? 0, subProb: e.subProb ?? 0, hi: e.hi ?? 0 });
  }
  for (let t = 0; t < 12; t++) for (let s = 0; s < 16; s++) setField(d, o.step(t) + 8 * s, 'n8', words[t][s] | 0);
  let strong = 0;
  let weak = 0;
  for (const e of pattern.events) {
    if (e.ctl !== 'accent' || e.tick < 0 || e.tick > 15) continue;
    if (e.value >= 2) strong |= 1 << e.tick; else if (e.value === 1) weak |= 1 << e.tick;
  }
  setField(d, o.accent, 'n4', strong);
  setField(d, o.accent + 4, 'n4', weak);
  for (let t = 0; t < 13; t++) {
    const flags = pattern.tr8sMotion?.[t] ?? new Array(16).fill(0);
    for (let s = 0; s < 16; s++) {
      const old = decodeMotion(getField(d0, o.motion(t) + 8 * s, 'n8') >>> 0);
      const m = { v: [0, 0, 0], flags: flags[s] ?? old.flags };
      for (let k = 0; k < 3; k++) {
        const e = pattern.events.find((x) => x.ctl === `m${t}.${k}` && x.tick === s);
        if (e) {
          m.v[k] = Math.max(0, Math.min(255, Math.round(e.value)));
          if (!old.v[k] && !(m.flags & (1 << FLAG_OF_ORDER[k]))) m.flags |= 1 << FLAG_OF_ORDER[k];
        }
      }
      setField(d, o.motion(t) + 8 * s, 'n8', encodeMotion(m) | 0);
    }
  }
  const last = Math.max(0, Math.min(15, Math.round(pattern.length ?? 16) - 1));
  if (v < 8) setPtnField(d, `VARIATON ${VARIATIONS[v]} LAST STEP`, last); else setPtnField(d, `FILL ${v - 7} LAST STEP`, last);
  return d;
}

/** The motion lanes as groove knob controls. */
export const motionControls = () => MOTION_LANES.flatMap((names, t) => names.map((label, k) => ({ key: `m${t}.${k}`, label, min: 0, max: 255 })));

/** The step fields the event list shows (patterns.noteFields). */
export const NOTE_FIELDS = [
  { key: 'sub', label: 'Sub step', options: SUB_STEPS.map((x, i) => [i, x]) },
  { key: 'prob', label: 'Prob', options: PROBABILITY.map((x, i) => [i, x === '---' ? x : `${x}%`]) },
  { key: 'subProb', label: 'Sub prob', options: PROBABILITY.map((x, i) => [i, x === '---' ? x : `${x}%`]) },
  { key: 'alt', label: 'ALT', options: [[0, 'OFF'], [1, 'ON']] },
];
