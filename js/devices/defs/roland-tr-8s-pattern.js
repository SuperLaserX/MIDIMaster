// Roland TR-8S patterns: the step and motion words of a variation and the shared groove model
// (js/devices/generic/groove/model.js). A pattern (2p q0 00 00) holds its settings (ptnCmn) and 10 variations (A-H,
// FILL 1, FILL 2); a variation holds the accent track (ACCENT PTN, ACCENT PTN_WEAK: 16 bits, bit 0 = step 1), 12 step
// tracks (BD ... RC and TRIGGER, 16 step words each), 13 motion tracks (BD ... RC and two more) and a reserved run.
//
// Step word (32 bits; docs/devices/roland-tr-8s.md "Step word"): bits 0-6 velocity (0 = no step), 8-11 sub step
// (0 none, 1 FLAM, 2 = 1/2, 3 = 1/3, 4 = 1/4), 12-14 kept as found (meaning to check), 15 ALT, 16-19 probability
// (0 '---', 1-10 = 90 % ... 0 %), 20-23 the sub steps' probability, 24-31 not used in the unit's data (kept).
// Motion word (the maker's editor's motion code and the user's own recording, session 5): byte k (bits 8k ... 8k+7)
// holds the value of the motion table's order k (0: TUNE / REVERB LEVEL / DELAY FEEDBACK; 1: DECAY / DELAY LEVEL /
// MASTER FX SW; 2: CTRL / DELAY TIME / MASTER FX DEPTH); bit 31 marks order 0 as recorded, bit 30 order 1, and bits
// 24-29 mark order 2 with what the knob moved when it was recorded (0 = none): an instrument's CTRL the instCtrl id of
// its kit CTRL User assignment, DELAY TIME 1, MASTER FX DEPTH the kit's MASTER FX Type + 1. A value without its mark
// is not played (the unit's data never has one).
//
// In the model a step is one tick (ppq from the pattern's Scale: 8th (T) 3, 16th (T) 6, 16th 4, 32nd 8); the
// instruments are notes of one drum part (their MIDI notes, system Inst Note); the step fields travel on the event
// (sub, prob, subProb, alt, x: bits 12-14, hi: bits 24-31) and the accent as a knob lane ('accent': 0 none, 1 weak, 2
// strong), the motion as knob lanes ('m<track>.<order>': an event for each recorded value; order 2's events carry the
// mark as `asg`, and pattern.tr8sMotion keeps each word's top byte as read).

import { STRUCTS, STRINGS } from './roland-tr-8s-map.js';
import { PTN, KIT, PTN_COMMON, VAR_SIZE, structAt, getField, setField, VARIATIONS } from './roland-tr-8s-mem.js';
import { SLOTS, TR8S } from './roland-tr-models.js';

export const SUB_STEPS = ['---', 'FLAM', '1/2', '1/3', '1/4'];
export const PROBABILITY = STRINGS.probability; // '---', '90' ... '0'
export const PPQ_OF_SCALE = [3, 6, 4, 8];
const SET_BIT = [31, 30]; // the mark of order 0 / 1; order 2's is the 6-bit field at bits 24-29

export function decodeStep(w) {
  w >>>= 0;
  return { vel: w & 127, b7: (w >> 7) & 1, sub: (w >> 8) & 15, x: (w >> 12) & 7, alt: (w >> 15) & 1, prob: (w >> 16) & 15, subProb: (w >> 20) & 15, hi: (w >>> 24) & 255 };
}
export function encodeStep(s) {
  return ((s.vel & 127) | ((s.b7 & 1) << 7) | ((s.sub & 15) << 8) | ((s.x & 7) << 12) | ((s.alt & 1) << 15) | ((s.prob & 15) << 16) | ((s.subProb & 15) << 20) | ((s.hi & 255) << 24)) >>> 0;
}
/** A motion word: { v: [order 0, 1, 2], set: [recorded?], asg: order 2's mark (bits 24-29), top: bits 24-31 }. */
export function decodeMotion(w) {
  w >>>= 0;
  const asg = (w >>> 24) & 63;
  return { v: [w & 255, (w >>> 8) & 255, (w >>> 16) & 255], set: [!!((w >>> SET_BIT[0]) & 1), !!((w >>> SET_BIT[1]) & 1), asg !== 0], asg, top: (w >>> 24) & 255 };
}
/** The word of { v, set, asg }: a value not set is 0; order 2 set takes `asg` (1 when none is given). */
export function encodeMotion({ v, set, asg = 0 }) {
  let w = 0;
  for (let k = 0; k < 3; k++) if (set[k]) w |= (v[k] & 255) << (8 * k);
  if (set[0]) w |= 1 << SET_BIT[0];
  if (set[1]) w |= 1 << SET_BIT[1];
  if (set[2]) w |= ((asg & 63) || 1) << 24;
  return w >>> 0;
}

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

/** The order-2 mark most of track t's recorded words carry in any variation of the pattern (null: none). */
function markInPattern(d, t) {
  const count = new Map();
  for (let v = 0; v < VARIATIONS.length; v++) {
    const at = varOffsets(v).motion(t);
    for (let s = 0; s < 16; s++) {
      const m = decodeMotion(getField(d, at + 8 * s, 'n8'));
      if (m.set[2]) count.set(m.asg, (count.get(m.asg) ?? 0) + 1);
    }
  }
  let best = null;
  for (const [a, n] of count) if (best == null || n > count.get(best)) best = a;
  return best;
}

const signed = (v) => (v > 128 ? `+${v - 128}` : String(v - 128));
/** The step fields the event list shows (patterns.noteFields). */
export const NOTE_FIELDS = [
  { key: 'sub', label: 'Sub step', options: SUB_STEPS.map((x, i) => [i, x]) },
  { key: 'prob', label: 'Prob', options: PROBABILITY.map((x, i) => [i, x === '---' ? x : `${x}%`]) },
  { key: 'subProb', label: 'Sub prob', options: PROBABILITY.map((x, i) => [i, x === '---' ? x : `${x}%`]) },
  { key: 'alt', label: 'ALT', options: [[0, 'OFF'], [1, 'ON']] },
];

/** What depends on the model (roland-tr-models.js): its tracks, their notes, the groove model. */
export function makePattern(model = TR8S) {
  const INSTRUMENTS = model.instruments;
  const DEFAULT_NOTES = model.notes;
  // the step tracks: the instruments, then TRIGGER (place 11: only a unit with all 11 instruments has it)
  const TRACKS = [...INSTRUMENTS, ...(model.trigger ? ['TRIGGER'] : [])];
  const NOTES = [...DEFAULT_NOTES, ...(model.trigger ? [0] : [])];
  // the motion lanes by track: an instrument's TUNE (order 0, centre 128), DECAY (1), CTRL (2, centre 128); the two others
  // hold REVERB LEVEL, DELAY LEVEL, DELAY TIME (track 12) and DELAY FEEDBACK, MASTER FX SW, MASTER FX DEPTH (track 13) by
  // order (the script's motionPrm table; the lanes checked with the user's recording, session 5); null: a place the unit
  // does not have
  const MOTION_LANES = [
    ...SLOTS.map((_, i) => (INSTRUMENTS[i] ? ['TUNE', 'DECAY', 'CTRL'].map((k) => `${INSTRUMENTS[i]} ${k}`) : null)),
    ['REVERB LEVEL', 'DELAY LEVEL', 'DELAY TIME'],
    ['DELAY FEEDBACK', 'MFX SW', 'MFX DEPTH'],
  ];

  /**
   * Variation v of a pattern's data as a groove pattern. notes: the instrument notes and the TRIGGER note (system
   * Inst Note; null: the default notes and 0 for TRIGGER). channel: the Pattern Ch.
   */
  function toModel(d, v, { notes = null, channel = 9, label = '' } = {}) {
    const nn = notes ?? NOTES;
    const scale = ptnField(d, 'SCALE(COMMON)');
    const ppq = PPQ_OF_SCALE[scale] ?? 4;
    const o = varOffsets(v);
    const events = [];
    for (let t = 0; t < TRACKS.length; t++) {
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
      if (!MOTION_LANES[t]) { motion.push([]); continue; }
      const tops = [];
      for (let s = 0; s < 16; s++) {
        const m = decodeMotion(getField(d, o.motion(t) + 8 * s, 'n8'));
        tops.push(m.top);
        m.v.forEach((x, k) => { if (m.set[k]) events.push({ part: 'TR', tick: s, ctl: `m${t}.${k}`, value: x, ...(k === 2 ? { asg: m.asg } : {}) }); });
      }
      motion.push(tops);
    }
    const last = lastStep(d, v);
    return {
      name: patternName(d), label, ppq, timeSig: [4, 4], tempo: ptnField(d, 'TEMPO') / 10,
      swing: 0.5 + (ptnField(d, 'SHUFFLE(COMMON)') - 128) / 1024,
      length: last + 1,
      parts: [{ key: 'TR', label: model.name, kind: 'drum', channel, kit: 'current' }],
      events, variation: v, scale, tr8sMotion: motion, tr8sNotes: nn,
    };
  }

  /** Write a groove pattern back into variation v of the pattern data (a copy is returned; the tracks and motion lanes
   *  of places the unit does not have stay as they are). */
  function fromModel(pattern, d0, v, { notes = null, motionTargets = null } = {}) {
    const d = Uint8Array.from(d0);
    const nn = notes ?? pattern.tr8sNotes ?? NOTES;
    const o = varOffsets(v);
    const words = TRACKS.map(() => new Array(16).fill(0));
    for (const e of pattern.events) {
      if (e.tick < 0 || e.tick > 15 || e.part !== 'TR') continue;
      if (e.ctl?.startsWith?.('raw')) { const t = Number(e.ctl.slice(3)); if (t >= 0 && t < TRACKS.length) words[t][e.tick] = e.value >>> 0; continue; }
      if (e.note === undefined || e.ctl !== undefined) continue;
      const t = e.track ?? nn.indexOf(e.note);
      if (t < 0 || t >= TRACKS.length) continue;
      words[t][e.tick] = encodeStep({ vel: Math.max(1, Math.min(127, Math.round(e.vel ?? 80))), b7: e.b7 ?? 0, sub: e.sub ?? 0, x: e.x ?? 0, alt: e.alt ?? 0, prob: e.prob ?? 0, subProb: e.subProb ?? 0, hi: e.hi ?? 0 });
    }
    for (let t = 0; t < TRACKS.length; t++) for (let s = 0; s < 16; s++) setField(d, o.step(t) + 8 * s, 'n8', words[t][s] | 0);
    let strong = 0;
    let weak = 0;
    for (const e of pattern.events) {
      if (e.ctl !== 'accent' || e.tick < 0 || e.tick > 15) continue;
      if (e.value >= 2) strong |= 1 << e.tick; else if (e.value === 1) weak |= 1 << e.tick;
    }
    setField(d, o.accent, 'n4', strong);
    setField(d, o.accent + 4, 'n4', weak);
    // motion: a value and its mark for each event; order 2's mark from its event (asg), else the word's own, else what
    // the pattern's kit gives (motionTargets: see motionTargets), else a mark the same track has elsewhere in the
    // pattern, else 1. No event: no value and no mark. A word nothing changed is kept as read.
    const byKey = new Map();
    for (const e of pattern.events) if (e.part === 'TR' && e.ctl?.startsWith?.('m') && e.tick >= 0 && e.tick <= 15) byKey.set(`${e.ctl}@${e.tick}`, e);
    const okMark = (x) => Number.isInteger(x) && x >= 1 && x <= 63;
    for (let t = 0; t < 13; t++) {
      if (!MOTION_LANES[t]) continue;
      let found;
      const fallback = () => (found === undefined ? (found = markInPattern(d0, t)) : found);
      for (let s = 0; s < 16; s++) {
        const at = o.motion(t) + 8 * s;
        const w0 = getField(d0, at, 'n8') >>> 0;
        const old = decodeMotion(w0);
        const m = { v: [0, 0, 0], set: [false, false, false], asg: 0 };
        let asg = null;
        for (let k = 0; k < 3; k++) {
          const e = byKey.get(`m${t}.${k}@${s}`);
          if (!e || typeof e.value !== 'number') continue;
          m.set[k] = true;
          m.v[k] = Math.max(0, Math.min(255, Math.round(e.value)));
          if (k === 2) asg = e.asg;
        }
        if (m.set[2]) m.asg = okMark(asg) ? asg : old.set[2] ? old.asg : okMark(motionTargets?.[t]) ? motionTargets[t] : fallback() ?? 1;
        const same = [0, 1, 2].every((k) => m.set[k] === old.set[k] && (!m.set[k] || m.v[k] === old.v[k])) && m.asg === (old.set[2] ? old.asg : 0);
        setField(d, at, 'n8', (same ? w0 : encodeMotion(m)) | 0);
      }
    }
    const last = Math.max(0, Math.min(15, Math.round(pattern.length ?? 16) - 1));
    if (v < 8) setPtnField(d, `VARIATON ${VARIATIONS[v]} LAST STEP`, last); else setPtnField(d, `FILL ${v - 7} LAST STEP`, last);
    return d;
  }

  /**
   * The order-2 marks a kit gives new motion (as the unit records them): an instrument's CTRL the instCtrl id of its kit
   * CTRL User assignment (kitCtrl User100-110), DELAY TIME 1, MASTER FX DEPTH the MASTER FX Type + 1. kit: the kit's data.
   */
  function motionTargets(kit) {
    const ctrl = structAt(KIT, 'kitCtrl');
    const users = SLOTS.map((_, i) => {
      if (!INSTRUMENTS[i]) return 0;
      const f = STRUCTS.kitCtrl.fields.find(([n]) => n === `User${100 + i}`);
      return f ? getField(kit, ctrl.offset + f[1], f[2]) : 0;
    });
    return [...users, 1, kit[structAt(KIT, 'kitMfxCommon').offset] + 1];
  }

  /** The motion lanes as groove knob controls. */
  const motionControls = () => MOTION_LANES.flatMap((names, t) => (names ?? []).map((label, k) => {
    const c = { key: `m${t}.${k}`, label, min: 0, max: 255 };
    if (t < 11 && k !== 1) c.format = signed; // TUNE and CTRL: centre 128
    if (t === 12 && k === 1) Object.assign(c, { max: 1, format: (v) => (v ? 'ON' : 'OFF') });
    return c;
  }));

  return { TRACKS, DEFAULT_NOTES, NOTES, MOTION_LANES, toModel, fromModel, motionTargets, motionControls,
    patternName, ptnField, varOffsets, NOTE_FIELDS };
}
export const { TRACKS, DEFAULT_NOTES, MOTION_LANES, toModel, fromModel, motionTargets, motionControls } = makePattern(TR8S);
