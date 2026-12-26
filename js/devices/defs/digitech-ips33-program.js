// The controls of an IPS-33 preset and of a user harmony. The scales are those of the DHP-33, from the same tables in both OSes.
import * as X from './digitech-ips33-common.js';
import { SCALE, VARIATION, scaleOf, scaleNumber, scaleName } from './digitech-dhp33-program.js';

const { F, T, KIND, ZERO, kind, kindOf } = X;
const range = (n) => Array.from({ length: n }, (_, i) => i), opts = (a) => a.map((t, i) => [i, t]), signed = (v) => (v > 0 ? `+${v}` : String(v));
/** The unit counts its keys in fifths, from seven flats to seven sharps. */
export const KEYS = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'], tonicOf = (k) => (7 * k + 11) % 12;
export const KINDS = [[KIND.chromatic, 'Chromatic'], [KIND.scale, 'Scale'], [KIND.detune, 'Detune'], [KIND.user, 'User harmony'], [KIND.bypass, 'Bypass']];
export const typeName = (t) => { const k = kindOf(t); return k === KIND.scale ? scaleName(t) : k === KIND.detune ? `Detune ${t - T.detune + 1}` : k === KIND.user ? `User harmony ${t - T.user + 1}` : KINDS[k][1]; };
/** Scales and user harmonies follow the key. */
export const usesKey = (t) => [KIND.scale, KIND.user].includes(kindOf(t));
const STEP = ['', '', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];
/** One transposition in words, for its type: semitones, the interval as the display names it, or cents. */
export function shiftName(t, v) {
  const k = kindOf(t), a = Math.abs(v), way = v > 0 ? 'up' : 'down'; if (k === KIND.detune) return `${signed(v * (t - T.detune + 1))} cents`;
  return a === X.reach(t) ? `Octave ${way}` : k === KIND.scale ? `${STEP[a + 1]} ${way}` : `${signed(v)} st`;
}
const panel = (t, v) => (kindOf(t) === KIND.scale && v < 0 && -v < X.reach(t) ? ` (_${STEP[v + X.reach(t) + 1]})` : ''); // the display names the note in the octave below
export const shifts = (t) => { const r = X.reach(t); return range(2 * r + 1).map((i) => i - r).filter(Boolean).map((v) => [v + ZERO, shiftName(t, v) + panel(t, v)]); };
/** A preset has no name in the unit, so lists show what it does. */
export function title(d) { const t = d[F.type], voices = t < T.bypass ? `: ${range(2).map((q) => shiftName(t, d[F.shift + q] - ZERO)).join(', ')}` : ''; return `${typeName(t)}${usesKey(t) ? ` in ${KEYS[d[F.key]] ?? '?'}` : ''}${voices}`; }

const START = { [KIND.chromatic]: [-5, 7], [KIND.scale]: [2, 4], [KIND.detune]: [5, -5] };
/** The preset gets another type: the transpositions stay when they mean the same, else they start at useful ones. */
export function setType(d, t) {
  const was = kind(d), k = kindOf(t), r = X.reach(t); if (d[F.type] === t) return; d[F.type] = t;
  if (START[k]) d.set(was === k ? range(2).map((q) => ZERO + Math.max(-r, Math.min(r, d[F.shift + q] - ZERO))) : START[k].map((v) => v + ZERO), F.shift); d.set(X.clean(d));
}
const FIRST = [0, 1, T.detune, T.user, T.bypass], P = [], show = (f) => (d) => ({ hidden: !f(d) }), isScale = (d) => kind(d) === KIND.scale;
P.push({ key: 'kind', label: 'Type', group: 'Harmony', options: KINDS, relayout: true, get: (d) => kind(d), set: (d, k) => { if (kind(d) !== k) setType(d, FIRST[k]); } });
P.push({ key: 'scale', label: 'Scale', group: 'Harmony', control: 'list', relayout: true, options: opts(SCALE), get: (d) => (isScale(d) ? scaleOf(d[F.type])[0] : 0), set: (d, s) => { if (isScale(d)) setType(d, scaleNumber(s, scaleOf(d[F.type])[1])); }, dynamic: show(isScale) });
P.push({ key: 'variation', label: 'Variation', group: 'Harmony', options: opts(VARIATION), help: 'What you hear for played notes that are not in the scale: Dia plays the notes of the scale note below, Par its interval; Dim, Mod and Alt use another scale from that note', get: (d) => (isScale(d) ? scaleOf(d[F.type])[1] : 0), set: (d, v) => { if (isScale(d) && d[F.type] < 56) setType(d, scaleNumber(scaleOf(d[F.type])[0], v)); }, dynamic: show((d) => isScale(d) && d[F.type] < 56) });
P.push({ key: 'detune', label: 'Detune', group: 'Harmony', relayout: true, options: range(4).map((i) => [i, `${i + 1}: steps of ${i + 1} cent${i ? 's' : ''}`]), get: (d) => (kind(d) === KIND.detune ? d[F.type] - T.detune : 0), set: (d, v) => { if (kind(d) === KIND.detune) setType(d, T.detune + v); }, dynamic: show((d) => kind(d) === KIND.detune), help: 'The only type that takes more than one note at a time' });
P.push({ key: 'user', label: 'Harmony', group: 'Harmony', control: 'list', options: range(16).map((i) => [i, `User harmony ${i + 1}`]), get: (d) => (kind(d) === KIND.user ? d[F.type] - T.user : 0), set: (d, v) => { if (kind(d) === KIND.user) setType(d, T.user + v); }, dynamic: show((d) => kind(d) === KIND.user), help: 'They are on the Harmonies page' });
P.push({ key: 'key', label: 'Key', group: 'Harmony', offset: F.key, control: 'list', options: opts(KEYS), dynamic: show((d) => usesKey(d[F.type])) });
range(2).forEach((q) => P.push({ key: `shift${q}`, label: `Transpose ${q + 1}`, group: 'Voices', offset: F.shift + q, control: 'list', options: shifts(0), help: 'From the played note. In brackets: what the display shows, which counts from the octave below', dynamic: (d) => (d[F.type] < T.bypass ? { hidden: false, options: shifts(d[F.type]) } : { hidden: true }) }));
export const presetParams = P, presetLayout = [{ group: 'Harmony' }, { group: 'Voices' }];
export const initPreset = () => Uint8Array.from([1, ZERO + 2, ZERO + 4, X.KEY_C]);

const NOTE = range(25).map((i) => i - 12).map((v) => [v + ZERO, v ? `${signed(v)} st` : 'Unison']), DEGREE = ['Key note', 'b2', '2', 'b3', '3', '4', 'b5', '5', 'b6', '6', 'b7', '7'];
export const harmonyParams = range(24).map((i) => ({ key: `n${i % 2}_${i >> 1}`, label: DEGREE[i >> 1], group: 'Notes', offset: i, control: 'list', options: NOTE }));
export const harmonyLayout = [{ group: 'Notes', wide: true, rows: range(2).map((q) => ({ label: `Voice ${q + 1}`, keys: range(12).map((k) => `n${q}_${k}`) })) }];
export const initHarmony = () => Uint8Array.from({ length: 24 }, (_, i) => ZERO + (i % 2 ? 7 : 4));
