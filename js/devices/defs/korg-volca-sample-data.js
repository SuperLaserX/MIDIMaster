// Korg volca sample: its patterns, controls and messages, from its own program (1.42; docs/devices/korg-volca-sample.md).
// It has a MIDI IN only. Channels 1-10 are the parts, SysEx goes on every channel.
import { pack, unpack } from './korg-volca-nubass-pattern.js';
import { firmwarePresets } from './firmware-presets.js';
import { syroImage } from './korg-syro.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const PATTERN = 0xa40, PARTS = 10, STEPS = 16, SAMPLES = 100, PATTERNS = 10, NAME = 'volca sample';
const u16 = (d, o) => d[o] | d[o + 1] << 8, put16 = (d, o, v) => { d[o] = v & 255; d[o + 1] = v >> 8 & 255; };
const bit = (d, o, i) => u16(d, o) >> i & 1, setBit = (d, o, i, on) => put16(d, o, on ? u16(d, o) | 1 << i : u16(d, o) & ~(1 << i));
/** Names of the samples opened on the page Samples: Map number -> name, or null. */
export const names = { list: null }, sampleLabel = (n) => `${n}${names.list?.get(n) ? ` ${names.list.get(n)}` : ''}`;
const OFF_ON = [[0, 'Off'], [1, 'On']], signed = (v) => (v > 0 ? `+${v}` : String(v));

// ------------------------------------------------------------------ the controls of a part
const cent = (v) => (v === 64 ? 'Center' : `${v < 64 ? 'L' : 'R'}${Math.abs(v - 64)}`), semis = (x) => `${signed(Number(x.toFixed(2)))} st`;
/** What Speed 0-127 does to the pitch, in semitones, as its table has it. */
export const speedOf = (v) => (v < 16 ? -48 + 1.5 * v : v < 32 ? -24 + 0.75 * (v - 16) : v < 96 ? -12 + 0.375 * (v - 32) : v < 112 ? 12 + 0.75 * (v - 96) : 24 + 1.5 * (v - 112));
/** Speed as it is stored: with bit 7 the knob's scale, without it whole semitones. */
export const speedText = (b) => (b & 128 ? semis(speedOf(b & 127)) : `${semis(b - 64)}, in steps`);
// key, label, control change, first value, text; in the order of the pattern
export const KNOBS = [
  ['level', 'Level', 7, 0], ['pan', 'Pan', 10, 1, cent], ['speed', 'Speed', 43, 1, (v) => semis(speedOf(v))], ['attack', 'Amp Attack', 47, 0], ['decay', 'Amp Decay', 48, 0],
  ['pitchint', 'Pitch EG Int', 44, 1, (v) => signed(v - 64)], ['pitchattack', 'Pitch Attack', 45, 0], ['pitchdecay', 'Pitch Decay', 46, 0], ['start', 'Start Point', 40, 0], ['length', 'Length', 41, 0], ['hicut', 'Hi Cut', 42, 0],
];
export const PART_LEVEL = 11; // the twelfth value of a part here: control change 49, in no document
const START = [127, 64, 64, 0, 127, 64, 0, 127, 0, 127, 127], GROUP_OF = ['Part', 'Part', 'Sample', 'Amp EG', 'Amp EG', 'Pitch EG', 'Pitch EG', 'Pitch EG', 'Sample', 'Sample', 'Sample'];
const HELP = { start: 'Where in the sample it begins.', length: 'How much of the sample plays.', hicut: 'Takes the highs away.', pitchint: 'How far the envelope moves the pitch.', partlevel: 'A second level, that motion does not move. Not in the documents of the unit.' };
export const LIVE = 12, ccOf = (k) => (k === PART_LEVEL ? 49 : KNOBS[k][2]);
/** The live controls: 12 values a part. */
export const initParts = () => Uint8Array.from(upTo(PARTS).flatMap(() => [...START, 127]));
export const partParams = () => upTo(PARTS).flatMap((n) => [...KNOBS.map(([key, label, cc, min, format], k) => ({ key: `p${n}${key}`, label, group: `Part ${n + 1} ${GROUP_OF[k]}`, section: `p${n}`, offset: LIVE * n + k, size: 1, min, max: 127, cc, help: HELP[key], ...(format ? { format } : {}) })),
  { key: `p${n}partlevel`, label: 'Part Level', group: `Part ${n + 1} Part`, section: `p${n}`, offset: LIVE * n + PART_LEVEL, size: 1, min: 0, max: 127, cc: 49, help: HELP.partlevel }]);
export const partGroups = (n) => ['Part', 'Sample', 'Amp EG', 'Pitch EG'].map((g) => ({ group: `Part ${n + 1} ${g}` }));

// ------------------------------------------------------------------ the pattern
export const O = { active: 8, sample: 0, on: 2, accent: 4, level: 8, knobs: 9, flags: 0x14, motion: 0x20 };
export const at = (n, o) => 0x20 + 0x100 * n + o;
const TAG = [0x50, 0x54, 0x53, 0x54, 0xb8, 0x33], END = [0x50, 0x54, 0x45, 0x44];
export const isPattern = (d) => d?.length === PATTERN && TAG.every((x, i) => d[i] === x) && END.every((x, i) => d[PATTERN - 4 + i] === x);
export function initPattern() {
  const d = new Uint8Array(PATTERN); d.set(TAG); d.set(END, PATTERN - 4); put16(d, O.active, 0xffff);
  for (const n of upTo(PARTS)) { put16(d, at(n, O.sample), n); d[at(n, O.level)] = 127; d.set(START.map((v) => v | 128), at(n, O.knobs)); d[at(n, O.flags)] = 16; } return d;
}
/** The rows of motion: key, label, knob. Level, Pan and Speed slide from Start to End within the step. */
export const ROWS = KNOBS.flatMap(([key, label], k) => (k < 3 ? [[`${key}a`, `${label} Start`, k], [`${key}b`, `${label} End`, k]] : [[key, label, k]]));
export const NONE = 128, SPEED = 2; // a step without motion; Speed has two scales, so its rows have the stored byte: 0 is none
export const moves = (d, n, r) => upTo(STEPS).some((s) => d[at(n, O.motion + 16 * r + s)]);
export function patternParams() {
  const ps = [], add = (key, label, group, section, offset, o) => ps.push({ key, label, group, section, offset, size: 1, ...o });
  const flag = (o, b) => ({ options: OFF_ON, control: 'switch', get: (d) => d[o] >> b & 1, set: (d, v) => { d[o] = d[o] & ~(1 << b) | v << b; } }), mask = (o, s) => ({ options: OFF_ON, control: 'switch', size: 2, get: (d) => bit(d, o, s), set: (d, v) => setBit(d, o, s, v) });
  for (const s of upTo(STEPS)) add(`act${s}`, `Step ${s + 1}`, 'Active Steps', 'pattern', O.active, { ...mask(O.active, s), help: 'Off: the pattern jumps over this step.' });
  for (const n of upTo(PARTS)) {
    const P = `Part ${n + 1}`, S = `p${n}`, fl = at(n, O.flags);
    add(`${S}sample`, 'Sample', P, S, at(n, O.sample), { size: 2, get: (d) => u16(d, at(n, O.sample)), set: (d, v) => put16(d, at(n, O.sample), v), options: upTo(SAMPLES).map((i) => [i, String(i)]), dynamic: () => (names.list ? { options: upTo(SAMPLES).map((i) => [i, sampleLabel(i)]) } : {}), help: 'The number of the sample it plays.' });
    // the unit plays all parts when none of them is on
    add(`${S}on`, 'Part On', P, S, fl, { ...flag(fl, 4), help: 'Off: the part is silent. With all parts off, all play.' });
    for (const [b, key, label, help] of [[1, 'loop', 'Loop', 'The sample repeats while the envelope is open.'], [3, 'reverse', 'Reverse', 'Plays the sample backwards.'], [2, 'reverb', 'Reverb', 'Sends the part to the reverb.'], [0, 'motion', 'Motion', 'Plays the motion steps.']]) add(S + key, label, P, S, fl, { ...flag(fl, b), help });
    add(`${S}partlevel`, 'Part Level', P, S, at(n, O.level), { min: 0, max: 127, help: HELP.partlevel });
    KNOBS.forEach(([key, label, , min, format], k) => {
      const o = at(n, O.knobs) + k;
      add(S + key, label, `${P} Sound`, S, o, { min, max: 127, help: HELP[key], ...(format ? { format } : {}), get: (d) => d[o] & 127, set: (d, v) => { d[o] = k === SPEED ? d[o] & 128 | v : v | 128; }, ...(k === SPEED ? { dynamic: (d) => (d[o] & 128 ? {} : { format: (v) => semis(v - 64) }) } : {}) });
      if (k === SPEED) add(`${S}steps`, 'Speed in Semitones', `${P} Sound`, S, o, { options: OFF_ON, control: 'switch', relayout: true, help: 'Speed goes in whole semitones, from -63 to +63.', get: (d) => (d[o] & 128 ? 0 : 1), set: (d, v) => { d[o] = v ? d[o] & 127 || 1 : d[o] | 128; } });
    });
    for (const s of upTo(STEPS)) { add(`${S}s${s}on`, `Step ${s + 1}`, `Steps ${P}`, S, at(n, O.on), { ...mask(at(n, O.on), s), help: 'The part plays on this step.' }); add(`${S}s${s}acc`, `Step ${s + 1} Accent`, `Steps ${P}`, S, at(n, O.accent), { ...mask(at(n, O.accent), s), help: 'Louder on this step.' }); }
    ROWS.forEach(([key, label, k], r) => {
      for (const s of upTo(STEPS)) {
        const o = at(n, O.motion + 16 * r + s), base = { label: `${label} ${s + 1}`, group: `Motion ${P}`, section: S, offset: o, size: 1 }, text = KNOBS[k][4] ?? String;
        ps.push(k === SPEED ? { key: `${S}${key}m${s}`, ...base, min: 0, max: 255, format: (v) => (v ? speedText(v) : 'None') } : { key: `${S}${key}m${s}`, ...base, min: 0, max: NONE, get: (d) => (d[o] & 128 ? d[o] & 127 : NONE), set: (d, v) => { d[o] = v === NONE ? 0 : v | 128; }, format: (v) => (v === NONE ? 'None' : text(v)) });
      }
    });
  }
  return ps;
}
const lane = (by, keys, label, o) => ({ label, kind: 'bar', zero: 0, steps: keys.map((k) => by.get(k)), ...o }), SWITCH = { min: 0, max: 1, height: 24, names: ['Off', 'On'] };
export const activeGrid = ({ params }) => ({ length: STEPS, lanes: [lane(new Map(params.map((p) => [p.key, p])), upTo(STEPS).map((s) => `act${s}`), 'Active', { ...SWITCH, names: ['Skip', 'Play'] })] });
export const stepsGrid = (n) => ({ params }) => { const by = new Map(params.map((p) => [p.key, p])); return { length: STEPS, lanes: [['on', 'Step'], ['acc', 'Accent']].map(([k, label]) => lane(by, upTo(STEPS).map((s) => `p${n}s${s}${k}`), label, SWITCH)) }; };
export const motionGrid = (n) => ({ params, data }) => {
  const by = new Map(params.map((p) => [p.key, p]));
  return { length: STEPS, groups: ROWS.map(([key, label], r) => ({ key, label, title: label, folded: !data || !moves(data, n, r) })), lanes: ROWS.map(([key, label, k]) => lane(by, upTo(STEPS).map((s) => `p${n}${key}m${s}`), label, { group: key, min: 0, max: k === SPEED ? 255 : NONE, height: 60, names: { [k === SPEED ? 0 : NONE]: 'None' } })) };
};
/** The live controls into a pattern, and out of it. */
export function putParts(d, live) { const e = Uint8Array.from(d); for (const n of upTo(PARTS)) { KNOBS.forEach((_, k) => { e[at(n, O.knobs) + k] = live[LIVE * n + k] | 128; }); e[at(n, O.level)] = live[LIVE * n + PART_LEVEL]; } return e; }
export const partsOf = (d) => Uint8Array.from(upTo(PARTS).flatMap((n) => [...KNOBS.map((x, k) => Math.max(x[3], d[at(n, O.knobs) + k] & 127)), d[at(n, O.level)] & 127]));

// ------------------------------------------------------------------ messages (Korg ID 42, model 00 01 2D)
const PACKED = pack(new Uint8Array(PATTERN)).length;
export const msg = {
  /** The pattern being played (40): not stored. (4C with a number is answered with "loaded" and stores nothing.) */
  pattern: (d) => Uint8Array.from([0xf0, 0x42, 0x30, 0, 1, 0x2d, 0x40, ...pack(d), 0xf7]),
  knob: (o, v) => [0xb0 | Math.floor(o / LIVE), ccOf(o % LIVE), v & 127],
};
/** A control change as the unit takes it, into the live controls. */
export function takeCC(live, ch, cc, v) { const k = cc === 49 ? PART_LEVEL : KNOBS.findIndex((x) => x[2] === cc); if (k < 0 || ch >= PARTS) return false; live[LIVE * ch + k] = Math.max(k === PART_LEVEL ? 0 : KNOBS[k][3], v); return true; }
export const isOwn = (r) => r?.[0] === 0xf0 && r[1] === 0x42 && (r[2] & 0xf0) === 0x30 && !r[3] && r[4] === 1 && r[5] === 0x2d;
/** { data, n } of a pattern (n: null for the one being played). */
export function parse(r) {
  if (!isOwn(r) || r.at(-1) !== 0xf7) return null; const from = r[6] === 0x40 ? 7 : r[6] === 0x4c ? 8 : 0; if (!from || r.length !== from + PACKED + 1) return null;
  const data = unpack(r.slice(from, -1)); return isPattern(data) ? { data, n: from === 8 ? r[7] : null } : null;
}

// ------------------------------------------------------------------ the factory's, from the user's copy of the update: ten for each of the two makes of the unit
const SETS = 2 * PATTERNS;
export const firmware = firmwarePresets({
  id: 'korg-volca-sample', unit: NAME, what: 'factory patterns', file: 'its system update (the .wav, or the .zip Korg offers)', size: SETS * PATTERN, accept: '.wav,.zip', shipped: () => null,
  complete: (t) => upTo(SETS).every((n) => isPattern(t.subarray(n * PATTERN, (n + 1) * PATTERN))),
  find: (b) => {
    const image = syroImage(b) ?? b, out = new Uint8Array(SETS * PATTERN); let n = 0;
    for (let i = image.indexOf(TAG[0]); i >= 0 && n < SETS; i = image.indexOf(TAG[0], i)) { const p = image.subarray(i, i + PATTERN); if (isPattern(p)) { out.set(p, PATTERN * n++); i += PATTERN; } else i++; }
    return n === SETS ? out : null;
  },
});
export const factoryPattern = (n) => firmware.tables()?.slice(n * PATTERN, (n + 1) * PATTERN) ?? null, FACTORY = upTo(SETS).map((n) => `${n < PATTERNS ? 'Set A' : 'Set B'}, ${n % PATTERNS + 1}`);
