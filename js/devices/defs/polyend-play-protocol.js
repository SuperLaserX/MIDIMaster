// Polyend Play and Play+: the files of a project on the card (protobuf, as the units' own programs read and write them): patterns, tracks,
// project settings, sample categories, global settings. The data of an object here is the unit's own structure, so nothing is lost but what
// the unit drops itself. tools/polyend/play_emu.py; docs/devices/polyend-play.md.
import * as T from './polyend-play-data.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const view = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength);
const s32 = (v) => v | 0;

// ------------------------------------------------------------------ protobuf <-> a structure
// A message: { size, fields: [[tag, type, offset, size, count, extra]] }. type: u unsigned, i signed (varints), b bool, f a 32-bit float,
// x fixed bytes, s text, m message. extra: { of: message, has: offset of its "is there" byte, n: offset of a 16-bit count }.
const M = (size, ...fields) => ({ size, fields: fields.map(([tag, type, off, bytes, count = 1, extra = {}]) => ({ tag, type, off, bytes, count, ...extra })) });
const STEP = M(49, [1, 'x', 0, 44], [2, 'b', 44, 1], [3, 'u', 45, 4]);
const TRACK = M(3159, [1, 'm', 0, 49, 64, { of: STEP }], [2, 'u', 3136, 1], [3, 'u', 3137, 1], [4, 'u', 3138, 1], [5, 'u', 3139, 1], [6, 'u', 3140, 1], [7, 'u', 3141, 1], [8, 'u', 3142, 1], [9, 'b', 3143, 1, 16]);
const PATTERN = M(50548, [1, 'm', 0, 3159, 16, { of: TRACK }], [2, 'f', 50544, 4]);
const CCS = M(8, [1, 'x', 0, 8]), OLD = M(16, [1, 'i', 0, 4], [2, 'b', 4, 1], [3, 'x', 5, 10], [4, 'u', 15, 1]), SYNTH = M(48, [1, 'f', 0, 4], [2, 'i', 4, 4], [3, 'i', 8, 4], [4, 'f', 12, 4], [5, 's', 16, 32]);
const PROJECT = M(1008, [1, 'i', 0, 4], [2, 's', 4, 32], [3, 'i', 36, 4], [4, 'i', 40, 4], [5, 'm', 48, 16, 8, { of: OLD, n: 44 }], [6, 'i', 176, 4], [7, 'i', 180, 4], [8, 'u', 184, 1], [9, 'u', 185, 1], [10, 'u', 186, 1], [11, 'u', 187, 1],
  [12, 's', 188, 256], [13, 'u', 444, 4], [14, 'u', 448, 4], [15, 'b', 452, 1], [16, 'f', 456, 4, 1, { has: 453 }], [18, 'i', 460, 4], [20, 'b', 464, 1], [21, 'i', 468, 4], [22, 'u', 472, 1], [24, 'm', 473, 8, 32, { of: CCS }],
  [25, 'b', 730, 1, 1, { has: 729 }], [26, 'i', 732, 4, 4], [27, 'i', 748, 4, 5], [28, 'i', 768, 4, 7], [29, 'i', 796, 4, 4], [30, 'i', 812, 4], [31, 'm', 816, 48, 4, { of: SYNTH }]);
const GLOBAL = M(60, [1, 'i', 0, 4], [3, 'b', 4, 1], [4, 'i', 8, 4], [5, 'i', 16, 4, 1, { has: 12 }], [6, 'i', 20, 4], [7, 'b', 24, 1], [8, 'b', 25, 1], [11, 'u', 27, 1, 1, { has: 26 }], ...[12, 13, 14, 15, 16, 17, 18, 19].map((t, i) => [t, 'i', 28 + 4 * i, 4]));
const SAMPLES = M(1368, [1, 'm', 0, 4, 256, { of: M(4, [1, 'u', 0, 4]) }], [2, 'u', 1024, 4], [3, 's', 1028, 17, 20]);
const packs = (f) => f.count > 1 && 'uib'.includes(f.type);

function decodeInto(m, b, o, at) {
  const v = view(o), n = new Map(); let i = 0;
  const varint = () => { let r = 0n, s = 0n, c; do { if (i >= b.length || s > 63n) throw new Error('short'); c = b[i++]; r |= BigInt(c & 127) << s; s += 7n; } while (c > 127); return r; };
  const put = (f, k, x) => {
    const p = at + f.off + k * f.bytes;
    if (f.type === 'b') o[p] = x ? 1 : 0;
    else if (f.bytes === 1) { if (x > 255n) throw new Error('range'); o[p] = Number(x); } else { if (f.type === 'u' && x > 0xffffffffn) throw new Error('range'); v.setInt32(p, Number(BigInt.asIntN(32, x)), true); }
  };
  while (i < b.length) {
    const key = Number(varint()), wire = key & 7, f = m.fields.find((x) => x.tag === key >> 3); let at0 = i, end;
    if (!(key >> 3)) throw new Error('field');
    if (wire === 0) { const x = varint(); if (f) { if (!'uib'.includes(f.type)) throw new Error('type'); const k = n.get(f) ?? 0; if (k >= f.count && f.count > 1) throw new Error('many'); put(f, f.count > 1 ? k : 0, x); n.set(f, k + 1); } } else {
      if (wire === 5) end = i + 4; else if (wire === 1) end = i + 8; else if (wire === 2) { const l = Number(varint()); at0 = i; end = i + l; } else throw new Error('wire');
      if (end > b.length) throw new Error('short'); i = end;
      if (f) {
        const part = b.subarray(at0, end), k = n.get(f) ?? 0, p = at + f.off + (f.count > 1 ? k : 0) * f.bytes;
        if (f.count > 1 && k >= f.count) throw new Error('many');
        if (f.type === 'f') { if (wire !== 5) throw new Error('type'); o.set(part, p); }
        else if (wire !== 2) throw new Error('type');
        else if (f.type === 'm') decodeInto(f.of, part, o, p);
        else if (f.type === 's') { if (part.length >= f.bytes) throw new Error('long'); o.fill(0, p, p + f.bytes); o.set(part, p); }
        else if (f.type === 'x') { if (part.length !== f.bytes) throw new Error('size'); o.set(part, p); }
        else { let q = i; i = at0; let c = k; while (i < end) { if (c >= f.count) throw new Error('many'); put(f, c++, varint()); } i = q; n.set(f, c - 1); }
        n.set(f, (n.get(f) ?? 0) + 1);
      }
    }
    if (f?.has !== undefined) o[at + f.has] = 1;
    if (f?.n !== undefined) v.setUint16(at + f.n, n.get(f), true);
  }
  for (const [f, k] of n) if (f.count > 1 && f.n === undefined && k !== f.count) throw new Error('count'); // all of a list, or none of it
  return o;
}
function encodeFrom(m, o, at) {
  const v = view(o), out = [];
  const varint = (x, to = out) => { let n = BigInt.asUintN(64, BigInt(x)); while (n > 127n) { to.push(Number(n & 127n) | 128); n >>= 7n; } to.push(Number(n)); };
  const num = (f, p) => (f.bytes === 1 ? o[p] : f.type === 'u' ? v.getUint32(p, true) : v.getInt32(p, true));
  const bytes = (tag, part) => { varint(tag << 3 | 2); varint(part.length); for (const x of part) out.push(x); };
  for (const f of m.fields) {
    const count = f.n !== undefined ? v.getUint16(at + f.n, true) : f.count, p = at + f.off, must = f.has !== undefined ? o[at + f.has] : null;
    if (must === 0) continue;
    if (packs(f)) { const part = []; for (let k = 0; k < count; k++) varint(num(f, p + k * f.bytes), part); bytes(f.tag, part); continue; }
    for (let k = 0; k < count; k++) {
      const q = p + k * f.bytes, part = o.subarray(q, q + f.bytes);
      if (f.type === 'm') bytes(f.tag, encodeFrom(f.of, o, q));
      else if (f.type === 's') { const e = part.indexOf(0), t = part.subarray(0, e < 0 ? f.bytes : e); if (f.count > 1 || t.length) bytes(f.tag, t); } else if (f.type === 'x') bytes(f.tag, part);
      else if (f.type === 'f') { if (must || part.some((x) => x)) { varint(f.tag << 3 | 5); out.push(...part); } } else { const x = num(f, q); if (must || x) { varint(f.tag << 3); varint(x); } }
    }
  }
  return out;
}
const decode = (m, b, extra = 0) => { try { return decodeInto(m, b, new Uint8Array(m.size + extra), 0); } catch { return null; } };
const encode = (m, d) => Uint8Array.from(encodeFrom(m, d, 0));
export const textAt = (d, at, n) => { const e = d.subarray(at, at + n).indexOf(0); return String.fromCharCode(...d.subarray(at, at + (e < 0 ? n : e))); };
export function setTextAt(d, at, n, t) { d.fill(0, at, at + n); [...String(t)].slice(0, n - 1).forEach((c, i) => { d[at + i] = c.charCodeAt(0) & 127; }); }

// ------------------------------------------------------------------ patterns
export const TRACKS = 16, STEPS = 64, VALUES = 22, AUDIO_TRACKS = 8, VARIATIONS = 16;
/** A pattern, then three bytes of this editor: the track shown, whether the pattern is a Play+'s, the step shown. */
export const PATTERN_SIZE = PATTERN.size + 3;
const SHOWN = PATTERN.size, TEMPO = 50544, HEAD = 3136;
export const HEADER = { length: 0, beat: 1, num: 2, den: 3, variation: 4, swing: 5, mode: 6, exists: 7 };
const NONE = 0, trackAt = (t) => t * TRACK.size, stepAt = (t, s) => trackAt(t) + s * STEP.size;
/** What a value of a step can be: [least, most]. The unit's own limits when it loads a file. */
const FULL = 10000, S8 = [-128, 127];
export const AUDIO_RANGE = [[0, FULL], [-FULL, FULL], [-FULL, FULL], [0, FULL], [4, 16], [0, FULL], [0, 119], [0, FULL], [0, FULL], [0, 255], [0, 32767], [0, 32767], [-FULL, FULL], [0, FULL], [0, FULL], S8, [0, 17], [0, 15], [0, 42], [0, 9], [-11, 11], [0, 127]];
const CC = [0, 127];
export const MIDI_RANGE = [CC, [0, 3840], CC, CC, CC, CC, CC, CC, CC, [0, 34], [0, 0x0914], [0, 0], [-100, 100], CC, CC, CC, [0, 7], [0, 15], [0, 42], [0, 6], [-11, 11], CC];
const CHORD = 10, DEVICE = 9;
export const isMidi = (t) => t >= AUDIO_TRACKS;
export const rangeOf = (d, t, i) => (!isMidi(t) ? AUDIO_RANGE[i] : i === DEVICE && !d[SHOWN + 1] ? [0, 31] : MIDI_RANGE[i]);
export const shownTrack = (d) => Math.min(TRACKS - 1, d[SHOWN]);
export const showTrack = (d, t) => { d[SHOWN] = t; };
export const shownStep = (d) => Math.min(STEPS - 1, d[SHOWN + 2]);
export const showStep = (d, s) => { d[SHOWN + 2] = s; };
export const isPlus = (d) => !!d[SHOWN + 1];
/** The chords and how each is laid out: every second byte of a chord is its layout, as far as it has notes for it. */
const LAYOUTS = ['', '+Oct', '-Oct', '(no5)', ...Array.from({ length: 6 }, (_, k) => `Inv ${k + 1}`)];
export const CHORDS = [];
for (let c = 0; c < T.CHORD.length; c++) for (let l = 0; l < LAYOUTS.length; l++) {
  if (l && (c < 3 || (l === 6 && c < 9) || (l === 7 && c < 15) || (l === 8 && c < 17) || (l === 9 && c < 19))) continue;
  CHORDS.push([l << 8 | c, l ? `${T.CHORD[c]} ${LAYOUTS[l]}` : T.CHORD[c]]);
}
const chordOk = (v) => CHORDS.some(([x]) => x === v);
function fixValue(d, t, i, v) {
  if (isMidi(t) && i === CHORD) { const n = v << 24 >> 24, c = Math.min(T.CHORD.length - 1, n); if (n < 0 || v < 0) return 0; let l = Math.min(9, v >> 8); while (l && !chordOk(l << 8 | c)) l--; return l << 8 | c; }
  if (!isMidi(t) && (i === 15 || i === 21)) return (i === 21 ? Math.max(0, v) : v) << 24 >> 24; // kept in a byte
  const [a, b] = rangeOf(d, t, i); return clamp(v, a, b);
}
export const stepOn = (d, t, s) => !!d[stepAt(t, s) + 44];
export const maskOf = (d, t, s) => view(d).getUint32(stepAt(t, s) + 45, true);
const setMask = (d, t, s, m) => view(d).setUint32(stepAt(t, s) + 45, m >>> 0, true);
/** A value of a step, or null: the step does not set it. */
export const isSet = (d, t, s, i) => !!(maskOf(d, t, s) >>> i & 1);
export const rawValue = (d, t, s, i) => view(d).getInt16(stepAt(t, s) + 2 * i, true);
export const valueOf = (d, t, s, i) => (stepOn(d, t, s) && isSet(d, t, s, i) ? rawValue(d, t, s, i) : null);
/** What a new step sets: everything a sound needs (an audio track), the note and where it goes (a MIDI track: no controllers). */
const NEW_AUDIO = (1 << VALUES) - 1, NEW_MIDI = [0, 1, 6, 9].reduce((m, i) => m | 1 << i, 0);
export const startOf = (d, t, i) => (isMidi(t) ? (i === DEVICE && !isPlus(d) ? 0 : T.MIDI[i][1]) : T.AUDIO[i][1]);
export function turnOn(d, t, s) {
  if (stepOn(d, t, s)) return;
  const v = view(d), at = stepAt(t, s); for (let i = 0; i < VALUES; i++) v.setInt16(at + 2 * i, startOf(d, t, i), true);
  d[at + 44] = 1; setMask(d, t, s, isMidi(t) ? NEW_MIDI : NEW_AUDIO);
}
export const turnOff = (d, t, s) => d.fill(NONE, stepAt(t, s), stepAt(t, s) + STEP.size);
/** Sets a value (null: the step leaves it as it is). A step that was off goes on with it. */
export function setValue(d, t, s, i, x) {
  if (x == null) { if (stepOn(d, t, s)) setMask(d, t, s, maskOf(d, t, s) & ~(1 << i)); return; }
  turnOn(d, t, s); view(d).setInt16(stepAt(t, s) + 2 * i, fixValue(d, t, i, x), true); setMask(d, t, s, maskOf(d, t, s) | 1 << i);
}
export const head = (d, t, k) => d[trackAt(t) + HEAD + HEADER[k]];
export const setHead = (d, t, k, v) => { d[trackAt(t) + HEAD + HEADER[k]] = v; };
export const tempoOf = (d) => view(d).getFloat32(TEMPO, true);
export const setTempo = (d, v) => view(d).setFloat32(TEMPO, v, true);
/** What the unit does with a pattern it loads. */
function check(d) {
  for (let t = 0; t < TRACKS; t++) {
    if (head(d, t, 'length') > STEPS) setHead(d, t, 'length', STEPS);
    for (let s = 0; s < STEPS; s++) {
      if (!stepOn(d, t, s)) { turnOff(d, t, s); continue; }
      const v = view(d), at = stepAt(t, s); for (let i = 0; i < VALUES; i++) v.setInt16(at + 2 * i, fixValue(d, t, i, v.getInt16(at + 2 * i, true)), true);
    }
    const a = head(d, t, 'variation') % VARIATIONS; setHead(d, t, 'variation', a); d[trackAt(t) + HEAD + HEADER.exists + a] = 1;
  }
  return d;
}
/** The two bytes of the editor go with the data; what the unit is: plus. */
export function readPattern(b, plus = false, track = 0) { if (!b?.length) return null; const d = decode(PATTERN, b, 3); if (!d) return null; d[SHOWN] = track; d[SHOWN + 1] = plus ? 1 : 0; return check(d); }
export const writePattern = (d) => encode(PATTERN, d);
export function initPattern(plus = false) {
  const d = new Uint8Array(PATTERN_SIZE); d[SHOWN + 1] = plus ? 1 : 0; setTempo(d, 120);
  for (let t = 0; t < TRACKS; t++) for (const [k, v] of Object.entries({ length: 16, beat: 4, num: 1, den: 1, variation: 0, swing: 50, mode: 0 })) setHead(d, t, k, v);
  return check(d);
}
/** A track from a file of its own (a variation that is not the active one), and back. */
export function putTrack(d, t, b) { const x = decode(TRACK, b); if (!x) return false; const exists = d.slice(trackAt(t) + HEAD + HEADER.exists, trackAt(t) + TRACK.size); d.set(x, trackAt(t)); d.set(exists, trackAt(t) + HEAD + HEADER.exists); check(d); return true; }
export const writeTrack = (d, t) => encode(TRACK, d.subarray(trackAt(t), trackAt(t) + TRACK.size));
export const usedSteps = (d, t) => { let n = 0; for (let s = 0; s < STEPS; s++) if (stepOn(d, t, s)) n++; return n; };

// ------------------------------------------------------------------ texts of the step values
/** printf's rounding: a half goes to the even neighbour. */
export function fixed(x, n) { const k = 10 ** n, y = x * k, f = Math.floor(y), r = y - f === 0.5 ? (f % 2 ? f + 1 : f) : Math.round(y); return `${(r === 0 && (x < 0 || Object.is(x, -0))) ? '-' : ''}${(r / k).toFixed(n)}`; }
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const ROOTS = NAMES;
export const noteName = (n) => (n ? `${NAMES[n % 12]}${Math.floor(n / 12) - 1}` : 'No Note');
const trunc = (v) => Math.trunc(v / 100), pct = (v, n = 0) => fixed(Math.fround(v / 100), n);
const volume = (v) => { let k = 0; const F = T.VOLUME_FROM; while (k + 1 < F.length && v >= F[k + 1]) k++; return `${k < 88 ? k - 88 : k === 88 ? '-0' : k - 89} dB`; };
const pick = (list) => (v) => list[v] ?? String(v), whole = (v) => String(v);
const AUDIO_TEXT = [(v) => (v ? volume(v) : '-inf dB'), (v) => { const n = trunc(v); return !n ? 'Center' : `${Math.abs(n)}${n < 0 ? 'L' : 'R'}`; }, (v) => { const n = trunc(v); return !n ? 'No Filter' : `${n < 0 ? 'Low' : 'High'}-Pass ${Math.abs(n)}`; },
  (v) => `${pct(v)}%`, (v) => `${v} bits`, (v) => `${pct(v)}%`, noteName, (v) => `${pct(v)}%`, (v) => `${pct(v)}%`, null, (v) => `${fixed((v / 32767) * 100, 1)} %`, (v) => `${fixed((v / 32767) * 100, 1)} %`, (v) => pct(v), (v) => `${pct(v, 1)}%`, (v) => `${pct(v, 1)}%`,
  (v) => (v < 0 ? 'All' : String(v + 1)), pick(T.REPEAT), pick(T.GRID), pick(T.CHANCE), pick(T.ACTION), (v) => `${v}/24`, whole];
export const DEVICES = [...['Jack', 'USB'].flatMap((n) => Array.from({ length: 16 }, (_, k) => `${n} Channel ${k + 1}`)), 'Synth 1', 'Synth 2', 'Synth 3'];
const CHORD_TEXT = new Map(CHORDS);
const MIDI_TEXT = [whole, (v) => fixed(Math.fround(v / 60), 2), whole, whole, whole, whole, noteName, whole, whole, pick(DEVICES), (v) => CHORD_TEXT.get(v) ?? '', whole, whole, whole, whole, whole, pick(T.MIDI_REPEAT), pick(T.GRID), pick(T.CHANCE), pick(T.MIDI_ACTION), (v) => `${v}/24`, whole];
/** The text of a step value on the screen of the unit (a sample: its number; its name is the project's). */
export const valueText = (t, i, v) => ((isMidi(t) ? MIDI_TEXT : AUDIO_TEXT)[i] ?? ((x) => String(x)))(v);

// ------------------------------------------------------------------ the project's settings
/** A project, then a byte of this editor: whether it is a Play+'s. */
export const PROJECT_SIZE = PROJECT.size + 1, PROJECT_NAME = 31;
export const P = { pattern: 0, name: 4, delay: 36, reverb: 40, limiter: 176, sound: 180, clockIn: 184, transportIn: 185, clockOut: 186, transportOut: 187, folder: 188, scale: 444, root: 448, dirty: 452, tempo: 456, threshold: 460, scaleFilter: 464, saturation: 468, notesIn: 472, ccs: 473, own: 729, notesInChannel: 812, synths: 816 };
export const EFFECTS = { reverb: [732, 4], delay: [748, 5], sound: [768, 7], limiter: [796, 4] };
const CC_START = [74, 71, 22, 75, 17, 19, 12, 13], OLD_COUNT = 44, OLD_AT = 48;
/** plus: a Play+ has a sixth synthesizer (DIRT); the Play's program keeps the settings of synths it does not offer. */
export function readProject(b, plus = false) {
  if (!b?.length) return null; const d = decode(PROJECT, b, 1); if (!d) return null; const v = view(d);
  if (!d[453]) { d[453] = 1; v.setFloat32(P.tempo, 120, true); }
  const n = v.getUint16(OLD_COUNT, true);
  if (n) { for (let k = 0; k < 32; k++) d.set(k < n ? d.subarray(OLD_AT + 16 * k + 5, OLD_AT + 16 * k + 13) : CC_START, P.ccs + 8 * k); d.fill(0, OLD_COUNT, OLD_AT + 128); }
  for (let k = 0; k < 4; k++) if (v.getUint32(P.synths + 48 * k + 8, true) > (plus ? 5 : 4)) { d.fill(0, P.synths + 48 * k, P.synths + 48 * (k + 1)); SYNTH_START[k].forEach((x, i) => (i % 3 ? v.setInt32(P.synths + 48 * k + 4 * i, x, true) : v.setFloat32(P.synths + 48 * k + 4 * i, x, true))); setTextAt(d, P.synths + 48 * k + 16, 32, 'Init'); }
  d[PROJECT.size] = plus ? 1 : 0;
  return d;
}
const SYNTH_START = [[-9, 3, 2, 0], [-9, 1, 0, 0], [-9, 1, 3, 0], [-95, 0, 0, 0]];
/** Without own effect values (hasOwn), the unit takes them from its presets when it loads the project. */
export function writeProject(d) { const o = encodeFrom({ ...PROJECT, fields: hasOwn(d) ? PROJECT.fields : PROJECT.fields.filter((f) => f.tag < 25 || f.tag > 29) }, d, 0); return Uint8Array.from(o); }
export const isPlusProject = (d) => !!d[PROJECT.size];
export const hasOwn = (d) => !!d[P.own];
export function initProject(plus = false) {
  const d = new Uint8Array(PROJECT_SIZE), v = view(d); d[PROJECT.size] = plus ? 1 : 0; setTextAt(d, P.name, 32, 'New project'); d[453] = 1; v.setFloat32(P.tempo, 120, true);
  for (let k = 0; k < 32; k++) d.set(CC_START, P.ccs + 8 * k);
  SYNTH_START.forEach((x, k) => { v.setFloat32(P.synths + 48 * k, x[0], true); v.setInt32(P.synths + 48 * k + 4, x[1], true); v.setInt32(P.synths + 48 * k + 8, x[2], true); setTextAt(d, P.synths + 48 * k + 16, 32, 'Init'); });
  return d;
}

// ------------------------------------------------------------------ global settings, sample categories
export const GLOBAL_SIZE = GLOBAL.size;
export const G = { view: 0, doubleTap: 4, brightness: 8, volume: 16, variations: 20, overdub: 24, quantize: 25, preview: 27, template: 28 };
export function readGlobal(b) { const d = decode(GLOBAL, b); if (!d) return null; const v = view(d); if (!d[12]) { d[12] = 1; v.setInt32(G.volume, 104, true); } if (!d[26]) { d[26] = 1; d[G.preview] = 1; } return d; }
export const writeGlobal = (d) => encode(GLOBAL, d);
export const initGlobal = () => readGlobal(new Uint8Array(0));
export const masterText = (v) => (v ? `${fixed((clamp(v, 1, 128) - 1) * 0.5 - 51.5, 1)} dB` : '-inf dB');
export const readSamples = (b) => { const d = decode(SAMPLES, b); return d && { folderOf: (k) => view(d).getUint32(4 * k, true), folders: Array.from({ length: 20 }, (_, k) => textAt(d, 1028 + 17 * k, 17)) }; };
export const int = (d, at) => view(d).getInt32(at, true), setInt = (d, at, v) => view(d).setInt32(at, s32(v), true), float = (d, at) => view(d).getFloat32(at, true), setFloat = (d, at, v) => view(d).setFloat32(at, v, true);
