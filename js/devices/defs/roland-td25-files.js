// Roland TD-25 (OS 1.11): its files on a USB memory, in Roland/TD-25: single kits (Kit/TD25_Kit0001.TD0) and backups of the whole memory (Backup/TD25_Backup001.TD0).
// They are those of the TD-30 (roland-td3x-files.js), whose memory it has: a backup holds 100 kits, of which it uses 36, and percussion sets, kit chains and patterns that
// no page of the unit shows. Checked with the unit's own program (tools/roland/td/td25.mjs).
//
// What is its own: the sound of a pad (its INSTRUMENT page), which sets both sides with everything in them; tuning, size and decay as a distance from the sound; reverb types
// that set the ambience of the kit; notes and pans in the setup, for all kits.
import * as D from './roland-td25-data.js';
import * as X from './roland-td3x-files.js';

export * from './roland-td3x-files.js';
export const M = { id: 'roland-td25', name: 'TD-25', kits: 36, family: 0x10 };
const { upTo, get, put, setName } = X, { NAME, PARTS, KIT, PERC, TRIG, SETUP, MEMORY, SIDES, STEPS, MAP, sideAt, inputAt, noteAt, setSystemName } = X;
export const PADS = ['KICK', 'SNARE', 'TOM 1', 'TOM 2', 'TOM 3', 'TOM 4', 'HI-HAT', 'CRASH 1', 'CRASH 2', 'RIDE', 'RIDE edge', 'AUX', 'AUX 2', 'AUX 3', 'AUX 4'];
/** The 30 sides of a kit; the unit has jacks for ACTIVE. Side 20 is its own copy of the bow of the ride. */
export const SOUNDS = PADS.flatMap((p, i) => (i === 9 ? ['RIDE bow', 'RIDE bell'] : i === 10 ? ['RIDE copy', 'RIDE edge'] : i > 5 && i < 9 ? [`${p} bow`, `${p} edge`] : [`${p} head`, `${p} rim`]));
export const ACTIVE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23], SPARE = [22, 23];
/** The notes of the 30 sides as they are when the unit is new; they stand in the setup. The rim of the kick has none. */
export const NOTES = [36, 128, 38, 40, 48, 50, 45, 47, 43, 58, 128, 128, 46, 26, 49, 55, 57, 52, 51, 53, 128, 59, 27, 28, 128, 128, 128, 128, 128, 128], noteOf = (s) => NOTES[s];
export const PAN_AT = 0x4ec, NOTE_AT = 0x50a;
export const kitFile = (n) => `Kit/TD25_Kit${String(n + 1).padStart(4, '0')}.TD0`, backupFile = (n) => `Backup/TD25_Backup${String(n + 1).padStart(3, '0')}.TD0`;
export const NUMBER = { kit: /^TD25_Kit(\d{4})\.TD0$/i, backup: /^TD25_Backup(\d{3})\.TD0$/i };
export const noText = (kind, n) => String(n + 1).padStart(kind === 'backup' ? 3 : 4, '0');
/** The unit's own names of its pages. */
export const LOAD = ['On the TD-25, load the file with Load 1 Kit or Load Backup (USB MEMORY).', 'A kit file replaces one kit. A backup replaces everything in the unit.'], SAVE = 'USB MEMORY, Save Backup';
export const OTHERS = { trig: ['Trigger banks', 'Trigger bank', 'Triggers'] };

const T = X.tdFiles(D, M);
export const { INSTS, GROUP_OF, GROUPS, OFF, isOff, instOf, kindOf, pageOf, inchesOf, setFxSend, trigTypeOf, setTrigType, readFile, ownFile, writeFile, kitOf, bytesOf, partIn, withPart, kitIn, withKit, setupIn, withSetup, programOf } = T;

/** An instrument for one side, as the unit sets it: its name stays empty here. The copy of the ride's bow goes with the bow. */
const newInst = (d, s, k) => { T.setInst(d, s, k); setName(d.subarray(sideAt(s), sideAt(s) + NAME), ''); };
export function setInst(d, s, k) { newInst(d, s, k); if (s === 18) newInst(d, 20, k); return d; }

// ---------------------------------------------------------------- the sound of a pad
const L = D.SOUND_LISTS, spread = (r) => { let i = 0; const v = r.split(','); return L.fixed.map((f) => (f === null ? v[i++] : f)); }, RECORDS = L.records.split(';').map(spread), BELL = L.bell.split(' ').map(Number);
const LIST = Object.fromEntries(['kick', 'snare', 'tom', 'hihat', 'cymbal', 'aux'].map((k) => [k, { names: L[k].names.split('|'), sides: L[k].list.split(' ').map((x) => x.split('.').map(Number)) }]));
/** Which list a pad picks from. */
export const listOf = (pad) => LIST[pad === 0 ? 'kick' : pad === 1 ? 'snare' : pad < 6 ? 'tom' : pad === 6 ? 'hihat' : pad < 11 ? 'cymbal' : 'aux'];
/** The pad of a side; the ride has two of them in the memory. */
export const padOf = (s) => (s >> 1 === 10 ? 9 : s >> 1), headOf = (s) => 2 * padOf(s), sidesOf = (s) => (padOf(s) === 9 ? [18, 19, 20, 21] : [headOf(s), headOf(s) + 1]);
export const soundOf = (d, s) => get(d, sideAt(headOf(s)) + 20, 2);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), signed = (v, bytes) => (v << (32 - 8 * bytes)) >> (32 - 8 * bytes);
/** What the sound of a side brings: its record, as the unit stores it. */
function recordOf(d, s) { const p = padOf(s), n = soundOf(d, s), l = listOf(p); if (n >= l.names.length) return null; return RECORDS[s === 19 ? BELL[n] : l.sides[n][s & 1]]; }
const at = (o) => L.columns.indexOf(o), basePitch = (r) => signed((Number(r[at(108)]) << 8) | Number(r[at(109)]), 2), baseDecay = (r) => signed(Number(r[at(110)]), 1);
/** Acoustic kicks, snares and toms have dampening of their own in place of the decay. */
const MUFFLED = [1, 2, 19, 3], METAL = [4, 5, 6];
export const isMuffled = (d, s) => MUFFLED.includes(kindOf(d, headOf(s))), isSized = (d, s) => METAL.includes(kindOf(d, headOf(s)));
export const tuningOf = (d, s) => get(d, sideAt(headOf(s)) + 22, 2, true), decayOf = (d, s) => get(d, sideAt(headOf(s)) + 24, 2, true);
/** Pitch and decay of the sides of a pad: those of its sound with the distance the pad has. */
function follow(d, s, pitch, decay) {
  for (const x of sidesOf(s)) {
    const r = recordOf(d, x), o = sideAt(x); if (!r) continue;
    if (pitch) put(d, o + 108, basePitch(r) + tuningOf(d, s), 2); if (decay && !MUFFLED.includes(kindOf(d, x))) put(d, o + 110, clamp(baseDecay(r) + decayOf(d, s), -31, 31));
  }
  return d;
}
const heads = (s) => (padOf(s) === 9 ? [18, 20] : [headOf(s)]);
export const setTuning = (d, s, v) => { for (const x of heads(s)) put(d, sideAt(x) + 22, v, 2); return follow(d, s, true, false); };
export const setDecay = (d, s, v) => { for (const x of heads(s)) put(d, sideAt(x) + 24, v, 2); return follow(d, s, false, true); };
/** Hi-hats and cymbals have a size in inches: five steps of pitch for each. */
const pitchOfHead = (d, s) => get(d, sideAt(headOf(s)) + 108, 2, true);
export const sizeOf = (d, s) => clamp(inchesOf(instOf(d, headOf(s))) - Math.trunc(pitchOfHead(d, s) / 5), 1, 40);
export const setSize = (d, s, v) => { const r = recordOf(d, headOf(s)); return r ? setTuning(d, s, 5 * (inchesOf(instOf(d, headOf(s))) - v) - basePitch(r)) : d; };
/** Sound n of the pad's list, with everything the unit sets for it; decay and tuning of the pad stay (a hi-hat or cymbal comes in its own size), and the muffling when the instrument is of the same kind. */
export function setSound(d, s, n) {
  const p = padOf(s);
  for (const x of sidesOf(s)) if (!(x & 1)) put(d, sideAt(x) + 20, n, 2);
  for (const x of sidesOf(s)) {
    const r = recordOf(d, x), k = (Number(r[at(12)]) << 8) | Number(r[at(13)]); if (instOf(d, x) !== k) newInst(d, x, k);
    L.columns.forEach((c, i) => { if (c > 13 && r[i] !== '') d[sideAt(x) + c] = Number(r[i]); });
  }
  if (isSized(d, s)) for (const x of heads(s)) put(d, sideAt(x) + 22, 0, 2);
  if (p === 1) { d[16] = L.modes[0].includes(n) ? 1 : 0; d[17] = L.modes[1].includes(n) ? 1 : 0; }
  return follow(d, s, true, true);
}

/** Instrument k for a sound from elsewhere: on a head the pad's own sound that has it, when there is one. */
export function place(d, s, k) { const l = listOf(padOf(s)), n = s === headOf(s) && k !== OFF ? l.sides.findIndex(([a]) => { const r = RECORDS[a]; return ((Number(r[at(12)]) << 8) | Number(r[at(13)])) === k; }) : -1; return n < 0 ? setInst(d, s, k) : setSound(d, s, n); }

// ---------------------------------------------------------------- reverb and effect
export const REVERB = 22, FX_NONE = D.EFFECTS.length, FX_SWITCH = 182;
export function setReverb(d, n) {
  const [, [sw, ...room], sends] = D.REVERBS[n], write = (o, v) => { if (v !== null) d[o] = v; };
  d[REVERB] = n; write(183, sw); room.forEach((v, i) => write(56 + i, v)); sends.forEach((l, s) => l.forEach((v, i) => write(sideAt(s) + 40 + i, v))); return d;
}
/** The effect type as the unit sets it: OFF is a type of its own, and every other one switches the effect on. */
export function setFxType(d, type) { if (type === FX_NONE) { d[X.FX_TYPE] = type; d.fill(0, X.FX, X.FX + 2 * X.FX_COUNT); d[FX_SWITCH] = 0; return d; } T.setFxType(d, type); d[FX_SWITCH] = 1; return d; }

// ---------------------------------------------------------------- plain objects of the editor's own
export function makeKit(name = 'New kit') {
  const d = new Uint8Array(KIT), set = (o, ...v) => d.set(v, o);
  setName(d, name); put(d, 12, 120, 2); set(23, 90); set(35, 1, 1, 1); set(40, 80, 80, 100); set(48, 1, 4, 3, 80); set(56, 1, 3, 2, 2, 4, 40, 40, 0, 0, 10, 80, 60, 5, 20, 0, 50); d[76] = 100; setFxType(d, 16);
  set(121, 0, 2, 10, 10, 0, 256 - 12, 0); set(129, 0, 8, 1, 0, 0, 11, 1, 0, 20, 1, 0, 7, 1, 0); set(180, 1, 1, 1, 1, 0);
  for (const s of upTo(SIDES)) {
    const o = sideAt(s); setInst(d, s, OFF); put(d, o + 20, 0, 2); set(o + 32, 100, 0, 128); setFxSend(d, s, { level: 0, dryOff: 0 }); set(o + 48, 0, 0, 16, 1); d[o + 61] = 1; set(o + 69, 0, 1, 0, 0, 2, 4, 25, 0, 50, 0, 40, 12, 18); set(o + 85, 7, 0, 16, 0, 1, 5, 0);
  }
  for (const [p, n] of [[0, 0], [1, 0], [2, 0], [3, 1], [4, 2], [5, 2], [6, 0], [7, 0], [8, 1], [9, 32], [11, 80]]) setSound(d, 2 * p, n);
  return setReverb(d, 3);
}
/** What no page of the unit shows: kept as it is in a backup, plain in a memory of the editor's own. */
const makePerc = (name) => { const d = new Uint8Array(PERC); setName(d, name); for (const n of upTo(128)) { put(d, noteAt(n), OFF, 2); d.set([0, 0, 100, 64], noteAt(n) + 2); } return d; };
export function makeTrig(name = 'New bank') {
  const d = new Uint8Array(TRIG); setName(d, name); d[13] = 90;
  const type = (t) => D.TRIG_TYPES.findIndex(([n]) => n === t);
  ['KD9', 'PDX100', 'PDX8', 'PDX8', 'PDX8', 'PDX8', 'VH11', 'CY12C', 'CY12C', 'CY13R', 'PAD1', 'PAD1', 'PAD1', 'PAD1', 'PAD1'].forEach((t, p) => { setTrigType(d, p, type(t)); d.fill(20, inputAt(p) + 24, inputAt(p) + 39); });
  d[20] = 2; return d;
}
const END = 100, makeChain = (name) => { const d = new Uint8Array(PARTS.chain.size); setName(d, name); d.fill(END, NAME, NAME + STEPS); return d; };
export function makeSetup() {
  const d = new Uint8Array(SETUP), set = (o, ...v) => d.set(v, o);
  put(d, 8, 120, 2); put(d, 10, 247, 2); set(13, 7); set(16, 10); set(0x314, 0, 0, 0, 0, 0, 1, 0, 1, 2, 3, 10, 9); set(0x320, 1, 1, 16, 17, 18, 4); set(0x327, 90, 0, 1, 0, 16, 0, 15, 0); set(0x334, 23, 37, 44, 42, 22);
  for (const i of upTo(128)) d[MAP.kits + i] = i; for (const i of upTo(16)) d[MAP.sets + i] = i;
  d.fill(3, 0x3d0, 0x3d0 + SIDES); set(0x470, 0, 1, 2, 100, 0, 0, 1, 4, 2, 2, 0, 4, 1); set(0x484, 0, 30); set(0x489, 1, 100, 1); set(0x490, 0, 1, 0); set(0x494, 0, 0, 0, 1, 2);
  set(0x49d, 3, 5, 0, 9, 0, 246, 1); set(0x4ad, 0, 8, 1, 0, 0, 11, 1, 0, 20, 1, 0, 7, 1, 0); setSystemName(d, 'TD25Backup'); set(0x4dc, 1, 1); put(d, 0x4e4, 240, 2);
  for (const [p, v] of [[2, -2], [3, 2], [4, 4], [5, 6], [7, -5], [8, 5], [9, 3], [10, 3]]) set(PAN_AT + 2 * p, v & 255, v & 255);
  d.set(NOTES, NOTE_AT); set(0x554, 2, 0, 1, 0, 0, 1, 1, 1, 0, 0); put(d, 0x55e, 260, 2); return d;
}
/** A whole memory: makeMemory({ kit: (k) => ..., trig, setup }), the rest is plain. */
export function makeMemory({ kit = () => makeKit(), trig = (i) => makeTrig(`Bank ${i + 1}`), setup = makeSetup() } = {}) {
  const x = new Uint8Array(MEMORY); x.set(setup);
  for (const [key, make] of Object.entries({ kit, trig, perc: (i) => makePerc(`Set ${i + 1}`), chain: (i) => makeChain(`CHAIN-${String(i + 1).padStart(2, '0')}`) })) { const { at: o, size, count } = PARTS[key], same = key === 'kit' ? make(M.kits) : null; for (const i of upTo(count)) x.set((same && i >= M.kits ? same : make(i)).subarray(0, size), o + size * i); }
  return x;
}
