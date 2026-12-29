// Korg volca drum: its kits and programs, settings and messages, from its own program (1.14; docs/devices/korg-volca-drum.md).
// It has a MIDI IN only. With the MIDI channel at Split (from the factory) channels 1-6 are the parts, SysEx has channel 1.
import { pack, unpack } from './korg-volca-nubass-pattern.js';
import { firmwarePresets } from './firmware-presets.js';
import { syroImage } from './korg-syro.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const KIT = 0xe0, PROGRAM = 0xcf8, PARTS = 6, STEPS = 16, HALVES = 32, MEMORIES = 16, NAME = 'volca drum';
const s8 = (v) => (v << 24) >> 24, u16 = (d, o) => d[o] | d[o + 1] << 8, put16 = (d, o, v) => { d[o] = v & 255; d[o + 1] = v >> 8 & 255; };
export const bit = (d, o, i) => d[o + (i >> 3)] >> (i & 7) & 1, setBit = (d, o, i, on) => { if (on) d[o + (i >> 3)] |= 1 << (i & 7); else d[o + (i >> 3)] &= ~(1 << (i & 7)); };

// ------------------------------------------------------------------ settings of a kit
export const SOURCES = ['Sine', 'Saw', 'High Pass Noise', 'Low Pass Noise', 'Band Pass Noise'], MODS = ['Rise-Fall', 'Oscillate', 'Random'], ENVELOPES = ['Linear', 'Exponential', 'Multi Peak'], MODELS = ['Tube', 'String'];
// number in a part, key, label, what: 'u' 0-255, 's' -100 to 100, 'sw' off / on, 'src' the source byte; control changes: layer 1, layer 2, both
const LAYER = [[0, 'src', 'Source', 'src', 14], [1, 'level', 'Level', 'u', 17], [4, 'pitch', 'Pitch', 'u', 26], [5, 'attack', 'Attack', 'u', 20], [6, 'release', 'Release', 'u', 23], [2, 'amount', 'Mod Amount', 's', 29], [3, 'rate', 'Mod Rate', 'u', 46]];
const PART = [[15, 'bits', 'Bit Reduction', 'u', 49], [16, 'fold', 'Fold', 'u', 50], [17, 'drive', 'Drive', 'u', 51], [19, 'dry', 'Dry Gain', 's', 52], [18, 'pan', 'Pan', 's', 10], [14, 'send', 'Wave Guide Send', 'u', 103], [20, 'quant', 'Pitch Quantize', 'sw', 53]];
const WAVE = [[8, 'model', 'Model', 'sw', 116], [9, 'decay', 'Decay', 'u', 117], [10, 'body', 'Body', 'u', 118], [11, 'tune', 'Tune', 'u', 119]];
export const partAt = (n) => 0x0c + 0x20 * n;
/** What a control change value becomes, as 0804ba64 works it out. quantized: Pitch with Pitch Quantize on. */
export function valueOf(what, v, quantized = false) {
  if (what === 'sw') return v > 63 ? 1 : 0;
  if (what === 'src') { const n = v * 45 >> 7; return Math.floor(n / 9) << 4 | Math.floor(n % 9 / 3) << 2 | n % 3; }
  if (quantized) return v * 510 >> 8; // the note the unit shows: half of it
  const x = v === 127 ? 256 : 2 * v + 1; return what === 's' ? -100 + (x * 200 >> 8) : x * 255 >> 8;
}
/** The control change value that comes nearest. */
export function ccFor(what, value, quantized = false) {
  if (what === 'src') return Math.ceil(((value >> 4) * 9 + (value >> 2 & 3) * 3 + (value & 3)) * 128 / 45);
  let best = 0; for (let v = 0; v < 128; v++) if (Math.abs(valueOf(what, v, quantized) - value) < Math.abs(valueOf(what, best, quantized) - value)) best = v; return best;
}
// every setting a control change reaches: [offset, what, channel or null, control change]
const SPOTS = [
  ...upTo(PARTS).flatMap((n) => [...[0, 1].flatMap((l) => LAYER.map(([id, , , what, cc]) => [partAt(n) + 7 * l + id, what, n, cc + l])), ...PART.map(([id, , , what, cc]) => [partAt(n) + id, what, n, cc])]),
  ...WAVE.map(([o, , , what, cc]) => [o, what, null, cc]),
];
const AT = new Map(SPOTS.map((x) => [x[0], x])), quantOf = (d, n) => !!d[partAt(n) + 20], isPitch = (o, n) => n !== null && (o - partAt(n) === 4 || o - partAt(n) === 11);
const read = (d, o) => (AT.get(o)[1] === 's' ? s8(d[o]) : d[o]);
/** The setting at an offset as its control change. */
export function kitMessage(d, o) { const [, what, n, cc] = AT.get(o); return [0xb0 | (n ?? 0), cc, ccFor(what, read(d, o), isPitch(o, n) && quantOf(d, n))]; }
/** A whole kit as control changes: Pitch Quantize before the pitches it changes. */
export const kitMessages = (d) => [...SPOTS].sort((a, b) => (b[3] === 53) - (a[3] === 53)).map(([o]) => kitMessage(d, o));
/** A control change taken by the unit: into d. -> true when it was one of the kit. */
export function takeCC(d, ch, cc, v) {
  if (ch >= PARTS) return false;
  const list = SPOTS.filter(([, , n, c]) => (n === null || n === ch) && c === cc), layer = LAYER.find(([, , , , c]) => c + 2 === cc); // the third one of a layer setting reaches both
  if (layer) for (const l of [0, 1]) list.push([partAt(ch) + 7 * l + layer[0], layer[3], ch, cc]);
  // both sources: the difference between the layers stays in the unit; here both get the value (the editor never sends it)
  for (const [o, what, n] of list) d[o] = valueOf(what, v, isPitch(o, n) && quantOf(d, n)) & 255;
  return list.length > 0;
}
export const isKit = (d) => d?.length === KIT && [0x4b, 0x49, 0x54, 0x5f].every((x, i) => d[i] === x);
export function initKit() {
  const d = new Uint8Array(KIT); d.set([0x4b, 0x49, 0x54, 0x5f]); d.set([0, 128, 128, 128], 8);
  for (const n of upTo(PARTS)) { const o = partAt(n); for (const l of [0, 7]) d.set([0, l ? 0 : 255, 0, 0, 100, 0, 100], o + l); }
  return d;
}
const OFF_ON = [[0, 'Off'], [1, 'On']], list = (l) => l.map((x, i) => [i, x]);
const panText = (v) => (v ? `${v < 0 ? 'L' : 'R'}${Math.abs(v)}` : 'Center'), sign = (v) => (v > 0 ? `+${v}` : String(v));
const HELP = {
  srca: 'What the layer sounds with.', srcb: 'What moves the pitch: a rise and fall, an oscillation, or random steps.', srcc: 'Shape of attack and release.',
  dry: 'Gain of the part before the mix (GAN).', send: 'How much of the part goes into the wave guide.', quant: 'Pitch goes in semitones (QPI).', bits: 'Fewer bits, a rougher sound (BIT).', fold: 'Wave folder (FLD).', drive: 'Overdrive (DRV).',
};
export function kitParams() {
  const ps = [], add = (key, label, group, section, offset, what, o = {}) => ps.push({ key, label, group, section, offset, size: 1, ...(what === 's' ? { signed: true, min: -100, max: 100, format: key.endsWith('pan') ? panText : sign } : what === 'sw' ? { options: OFF_ON, control: 'switch' } : { min: 0, max: 255 }), ...o });
  for (const n of upTo(PARTS)) {
    const s = `p${n}`, base = partAt(n), g = `Part ${n + 1}`;
    for (const l of [0, 1]) for (const [id, key, label, what] of LAYER) {
      const o = base + 7 * l + id, group = `${g} Layer ${l + 1}`, k = `${s}l${l + 1}${key}`;
      if (what !== 'src') { add(k, label, group, s, o, what, key === 'pitch' ? { dynamic: (d) => (quantOf(d, n) ? { format: (v) => noteText(v >> 1) } : {}) } : {}); continue; }
      const third = (sub, name, opts, at, mask) => ps.push({ key: k + sub, label: name, group, section: s, offset: o, size: 1, options: list(opts), get: (d) => Math.min(opts.length - 1, d[o] >> at & mask), set: (d, v) => { d[o] = d[o] & ~(mask << at) & 127 | v << at; }, help: HELP[key + sub] });
      third('a', 'Source', SOURCES, 4, 7); third('b', 'Modulation', MODS, 2, 3); third('c', 'Envelope', ENVELOPES, 0, 3);
    }
    for (const [id, key, label, what] of PART) add(s + key, label, `${g} Sound`, s, base + id, what, { help: HELP[key], ...(key === 'quant' ? { relayout: true } : {}) });
  }
  for (const [o, key, label, what] of WAVE) add(`w${key}`, label, 'Wave Guide', 'wave', o, what, key === 'model' ? { options: list(MODELS), control: undefined } : {});
  return ps;
}
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], noteText = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 1}`;

// ------------------------------------------------------------------ programs
export const O = { kit: 5, mute: 6, choke: 7, active: 8, on: 0x0a, slices: 0x0c, accents: 0x0e, slice: 0x10, accent: 0x20, chance: 0x30, masks: 0x40, values: 0x6c, waveMasks: 0xc80, waveValues: 0xc8c, motion: 0xcec };
export const at = (n, o) => o + 0x214 * n;
/** What each motion row of a part moves: its place in the kit's part. */
export const MOVED = [2, 3, 4, 5, 6, 9, 10, 11, 12, 13, 14];
const nameOf = (id) => (id === 14 ? 'Wave Guide Send' : `${id > 6 ? 'Layer 2' : 'Layer 1'} ${LAYER.find((x) => x[0] === id % 7)[2]}`), isSigned = (id) => id === 2 || id === 9;
export const NONE = 256; // a half step without motion
export const isProgram = (d) => d?.length === PROGRAM && [0x50, 0x52, 0x4f, 0x47].every((x, i) => d[i] === x);
export function initProgram(n = 0) {
  const d = new Uint8Array(PROGRAM); d.set([0x50, 0x52, 0x4f, 0x47, n, n]); d[O.motion] = 1;
  for (const p of upTo(PARTS)) { put16(d, at(p, O.active), 0xffff); d.fill(1, at(p, O.slice), at(p, O.slice) + STEPS); d.fill(100, at(p, O.chance), at(p, O.chance) + STEPS); }
  return d;
}
const cell = (d, mask, value, h) => (bit(d, mask, h) ? d[value] : null);
function putCell(d, mask, value, h, v) { setBit(d, mask, h, v !== null); if (v !== null) d[value] = v; }
export function programParams() {
  const ps = [];
  ps.push({ key: 'kit', label: 'Kit', group: 'Program', section: 'program', offset: O.kit, size: 1, options: upTo(MEMORIES).map((n) => [n, `Kit ${n + 1}`]), help: 'The kit memory the program selects.' });
  ps.push({ key: 'motion', label: 'Motion', group: 'Program', section: 'program', offset: O.motion, size: 1, options: OFF_ON, control: 'switch', get: (d) => d[O.motion] & 1, set: (d, v) => { d[O.motion] = d[O.motion] & 254 | v; }, help: 'Plays the motion steps.' });
  for (const [key, label, o, help] of [['mute', 'Mute', O.mute, 'The part is silent.'], ['choke', 'Choke', O.choke, 'Of the parts with Choke that play on one step, only the first is heard.']]) for (const n of upTo(PARTS)) ps.push({ key: key + n, label: `Part ${n + 1}`, group: label, section: 'program', offset: o, size: 1, options: OFF_ON, control: 'switch', get: (d) => d[o] >> n & 1, set: (d, v) => { d[o] = d[o] & ~(1 << n) | v << n; }, help });
  for (const n of upTo(PARTS)) for (const s of upTo(STEPS)) {
    const base = { group: `Steps Part ${n + 1}`, section: `p${n}` }, S = `Step ${s + 1}`, k = `p${n}s${s}`;
    const flag = (sub, label, o, help, more) => ps.push({ key: k + sub, label, ...base, offset: at(n, o), size: 2, options: OFF_ON, control: 'switch', get: (d) => bit(d, at(n, o), s), set: (d, v) => { setBit(d, at(n, o), s, !!v); more?.(d, v); }, help });
    const amount = (sub, label, o, mask, min, max, isOn, help, format) => ps.push({ key: k + sub, label, ...base, offset: at(n, o) + s, size: 1, min, max, set: (d, v) => { d[at(n, o) + s] = v; if (mask) setBit(d, at(n, mask), s, isOn(v)); }, help, ...(format ? { format } : {}) });
    flag('on', S, O.on, 'The part plays on this step.', (d, v) => { if (v && !d[at(n, O.chance) + s]) d[at(n, O.chance) + s] = 100; });
    flag('act', `${S} Active`, O.active, 'Off: the part jumps over this step, so its bar gets shorter.');
    amount('acc', `${S} Accent`, O.accent, O.accents, 0, 16, (v) => v > 0, 'How much louder.');
    amount('sli', `${S} Slice`, O.slice, O.slices, 1, 16, (v) => v > 1, 'How many times it plays inside the step.');
    amount('cha', `${S} Chance`, O.chance, null, 0, 100, null, 'How often it plays.', (v) => `${v} %`);
  }
  const moves = (group, section, key, label, mask, value, signed) => { for (const h of upTo(HALVES)) ps.push({ key: `${key}h${h}`, label: `${label} ${(h >> 1) + 1}${h & 1 ? '.5' : ''}`, group, section, offset: value(h), size: 1, min: signed ? -101 : 0, max: signed ? 100 : NONE, ...(signed ? { get: (d) => { const v = cell(d, mask, value(h), h); return v === null ? -101 : s8(v); }, set: (d, v) => putCell(d, mask, value(h), h, v < -100 ? null : v & 255), format: (v) => (v < -100 ? 'None' : sign(v)) } : { get: (d) => cell(d, mask, value(h), h) ?? NONE, set: (d, v) => putCell(d, mask, value(h), h, v >= NONE ? null : v), format: (v) => (v >= NONE ? 'None' : String(v)) }) }); };
  for (const n of upTo(PARTS)) MOVED.forEach((id, i) => moves(`Motion Part ${n + 1}`, `p${n}`, `p${n}m${i}`, nameOf(id), at(n, O.masks) + 4 * i, (h) => at(n, O.values) + 11 * h + i, isSigned(id)));
  WAVE.slice(1).forEach(([, key, label], i) => moves('Motion Wave Guide', 'wave', `w${key}`, label, O.waveMasks + 4 * i, (h) => O.waveValues + 3 * h + i, false));
  return ps;
}
const lanes = (by, keys, label, o) => ({ label, kind: 'bar', zero: 0, steps: keys.map((k) => by.get(k)), ...o });
export function stepsGrid(n) {
  return ({ params }) => { const by = new Map(params.map((p) => [p.key, p])), l = (sub, label, o) => lanes(by, upTo(STEPS).map((s) => `p${n}s${s}${sub}`), label, o); return { length: STEPS, lanes: [l('on', 'Step', { min: 0, max: 1, height: 24, names: ['Off', 'On'] }), l('acc', 'Accent', { min: 0, max: 16 }), l('sli', 'Slice', { min: 1, max: 16, zero: 1 }), l('cha', 'Chance', { min: 0, max: 100 }), l('act', 'Active', { min: 0, max: 1, height: 24, names: ['Skip', 'Play'] })] }; };
}
export function motionGrid(rows) { // rows: [[key, label, signed]]
  return ({ params, data }) => {
    const by = new Map(params.map((p) => [p.key, p])), used = (r) => upTo(HALVES).some((h) => { const p = by.get(`${r[0]}h${h}`), v = p?.get(data); return r[2] ? v >= -100 : v < NONE; });
    return { length: HALVES, stepLabel: (h) => (h & 1 ? '·' : String((h >> 1) + 1)), groups: rows.map((r) => ({ key: r[0], label: r[1], title: r[1], folded: !data || !used(r) })), lanes: rows.map((r) => lanes(by, upTo(HALVES).map((h) => `${r[0]}h${h}`), r[1], { group: r[0], min: r[2] ? -101 : 0, max: r[2] ? 100 : NONE, names: { [r[2] ? -101 : NONE]: 'None' } })) };
  };
}
export const partRows = (n) => MOVED.map((id, i) => [`p${n}m${i}`, nameOf(id), isSigned(id)]), waveRows = WAVE.slice(1).map(([, key, label]) => [`w${key}`, label, false]);

// ------------------------------------------------------------------ messages (Korg ID 42, model 00 01 50)
const head = (fn) => [0xf0, 0x42, 0x30, 0, 1, 0x50, fn], KIT_PACKED = pack(new Uint8Array(KIT)).length, PROGRAM_PACKED = pack(new Uint8Array(PROGRAM)).length;
export const msg = {
  /** Into a memory (0-15), saved at once (08049ce4, 08049c70). */
  kit: (n, d) => Uint8Array.from([...head(0x4d), n & 15, 0, ...pack(d), 0xf7]),
  program: (n, d) => { const e = Uint8Array.from(d); e[4] = n & 15; return Uint8Array.from([...head(0x4c), n & 15, 0, ...pack(e), 0xf7]); },
};
export const isOwn = (r) => r?.[0] === 0xf0 && r[1] === 0x42 && (r[2] & 0xf0) === 0x30 && !r[3] && r[4] === 1 && r[5] === 0x50;
/** { kind: 'kit' | 'program', n, data } of a whole memory dump, else null. */
export function parse(r) {
  if (!isOwn(r) || r.at(-1) !== 0xf7) return null;
  const kind = r[6] === 0x4d && r.length === 10 + KIT_PACKED ? 'kit' : r[6] === 0x4c && r.length === 10 + PROGRAM_PACKED ? 'program' : null; if (!kind) return null;
  const data = unpack(r.slice(9, -1)); return (kind === 'kit' ? isKit : isProgram)(data) ? { kind, n: r[7] | r[8] << 7, data } : null;
}

// ------------------------------------------------------------------ the factory's, from the user's copy of the update
export const firmware = firmwarePresets({
  id: 'korg-volca-drum', unit: NAME, what: 'factory kits and programs', file: 'its system update (the .wav, or the .zip Korg offers)', size: MEMORIES * (KIT + PROGRAM),
  accept: '.wav,.zip', shipped: () => null,
  find: (b) => {
    const image = syroImage(b) ?? b, size = MEMORIES * (KIT + PROGRAM);
    for (let i = image.indexOf(0x4b); i >= 0 && i + size <= image.length; i = image.indexOf(0x4b, i + 1)) if (upTo(MEMORIES).every((n) => isKit(image.subarray(i + n * KIT, i + (n + 1) * KIT))) && upTo(MEMORIES).every((n) => isProgram(image.subarray(i + MEMORIES * KIT + n * PROGRAM, i + MEMORIES * KIT + (n + 1) * PROGRAM)))) return image.slice(i, i + size);
    return null;
  },
});
export const factoryKit = (n) => firmware.tables()?.slice(n * KIT, (n + 1) * KIT) ?? null, factoryProgram = (n) => firmware.tables()?.slice(MEMORIES * KIT + n * PROGRAM, MEMORIES * KIT + (n + 1) * PROGRAM) ?? null;
