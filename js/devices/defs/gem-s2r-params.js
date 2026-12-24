// Generalmusic S2 / S3 Turbo and S2R: performances, sounds, kits, effects and general settings as parameters. Offsets, ranges and texts are from
// the operating system (docs/devices/gem-s2r.md); tests/gem-s2r-emu.test.js has it check them.
//
// Every object is kept as the unit's own edit memory holds it. `*_PIECES` list the messages that carry it: [sub, item, offset, length].

import { noteName } from '../../core/music.js';
import { EFFECT_NAMES, EFFECT_TYPES, FAMILIES, FILTERS, FOOTSWITCH, SCALES, SOUND, WAVES, effectSetting, effectStart, ownSound } from './gem-s2r-data.js';
import { KEYS, list, nameAt, putName, signed } from './gem-sound-params.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const s8 = (v) => (v > 127 ? v - 256 : v);
const ON_OFF = [[0, 'Off'], [1, 'On']], SWITCH = { options: ON_OFF, control: 'switch' }, CHANNELS = list(upTo(16).map((c) => String(c + 1)), 1), PORTS = [[1, '1'], [2, '2']];
const S = (min, max, format = signed) => ({ signed: true, min, max, format }), SEVEN = S(-7, 7);
const side = (v) => (v ? `${v < 0 ? 'L' : 'R'}${Math.abs(v)}` : 'Centre');
const hide = (test) => ({ dynamic: (d) => (test(d) ? { hidden: true } : {}) });
export { nameAt, putName };

// ------------------------------------------------------------------ which sound: program 1-128 in 16 families of 8, variation 1-16
export const FAMILY_LIST = list(FAMILIES);
export const slotOf = (program, variation) => ({ bank: program >> 3, slot: (program & 7) * 16 + variation });
export const placeOf = (bank, slot) => ({ program: bank * 8 + (slot >> 4), variation: slot & 15 });
export const numberText = (program, variation) => `${program + 1}-${variation + 1}`;
export const isKit = (kind) => [SOUND.kit, SOUND.userKit, SOUND.userDrums].includes(kind);
export const isUser = (kind) => [SOUND.user, SOUND.userKit, SOUND.userDrums].includes(kind);
const readName = (names, bank, slot) => names?.sound?.get?.(`${bank}:${slot}`)?.trim() || names?.kit?.get?.(`${bank}:${slot}`)?.trim();
/** The sounds of a family for a list: slot, "1-2 Env_Piano"; `now`: a slot to list in any case. */
export function soundChoices(bank, names, now = -1) {
  return upTo(128).flatMap((slot) => {
    const { program, variation } = placeOf(bank, slot), n = readName(names, bank, slot) || ownSound(program, variation)?.name;
    return n || slot === now ? [[slot, `${numberText(program, variation)} ${n ?? ''}`.trim()]] : [];
  });
}
/** Two controls (family, sound) for the 12h bytes at `at(d)`: name 10, kind, 0, program, variation, date 4. */
function soundPicker(at, P, more = {}) {
  const get = (d) => slotOf(clamp(d[at(d) + 12] - 1, 0, 127), clamp(d[at(d) + 13] - 1, 0, 15));
  const put = (d, bank, slot) => {
    const { program, variation } = placeOf(bank, slot), t = at(d), own = ownSound(program, variation);
    putName(d, t, own?.name ?? ''); d[t + 10] = own?.kind ?? 0; d[t + 11] = 0; d[t + 12] = program + 1; d[t + 13] = variation + 1; d.fill(0, t + 14, t + 18);
  };
  return [
    { ...P('family', 'Family', 12), options: list(FAMILIES), relayout: true, ...more, get: (d) => get(d).bank, set: (d, v) => { if (v !== get(d).bank) put(d, v, soundChoices(v)[0]?.[0] ?? 0); } },
    { ...P('sound', 'Sound', 13), options: soundChoices(0), ...more, get: (d) => get(d).slot, set: (d, v) => put(d, get(d).bank, v),
      dynamic: (d, ctx) => { const h = more.dynamic?.(d, ctx) ?? {}, { bank, slot } = get(d); return h.hidden ? h : { options: soundChoices(bank, ctx?.names, slot).map(([v, t]) => (v === slot && !/ /.test(t) ? [v, `${t} ${nameAt(d, at(d))}`.trim()] : [v, t])) }; } },
  ];
}

// ================================================================== performance
export const PERFORMANCE = 0x582, TRACK = 0xe2, TRACK_SIZE = 0x4a, TRACKS = 16, BLOCK = 0x80, BLOCK_SIZE = 0x14, ORDER = 0xd0, COUNT = 0xe0;
const track = (n) => TRACK + n * TRACK_SIZE;
export const trackSection = (n) => `track${n + 1}`;
export const usesTrack = (d, n) => d[ORDER + n] < 0x80;
/** Pieces of a performance outside its tracks: [class, sub, offset, length]; the four blocks go one by one, see `blockHead`. */
export const PERFORMANCE_PIECES = [[6, 0, 0, 0x12], [6, 1, 0x12, 0x12], [6, 2, 0x24, 8], [6, 3, 0x2c, 0x1c], [6, 4, 0x48, 0x0e], [1, 0, 0x56, 0x2a]];
/** Pieces of a track: [sub, offset, length]. */
export const TRACK_PIECES = [[3, 0, 0x12], [4, 0x12, 0x0a], [6, 0x1c, 6], [5, 0x22, 0x0a], [7, 0x2c, 8], [8, 0x34, 8], [9, 0x3c, 0x0a], [0x0a, 0x46, 4]];
/** The bytes that make block `b` the one the unit reads and sets (its byte 76h). */
export const blockHead = (d, b) => { const x = d.slice(0x56, 0x80); x[0x20] = b; return x; };

export const performanceName = (d) => nameAt(d, 0x57);
/** The first character is the unit's own mark for "changed". */
export const namePerformance = (d, name) => { d[0x56] = 0x20; return putName(d, 0x57, name); };
/** Puts a block right as the unit does: in Layer and Split the second track follows the first and one of the two is current, in Single the first is. */
export function settleBlock(d, b, changed = 0) {
  const at = BLOCK + b * BLOCK_SIZE, mode = d[at + 0x12], two = mode === 1 || mode === 2;
  if (two) d[at + 0x10] = Math.min(14, d[at + 0x10]); d[at + 0x13] = two ? d[at + 0x10] + 1 : 0;
  if (mode === 0 || (two && changed !== 0x11 && ![d[at + 0x10], d[at + 0x13]].includes(d[at + 0x11]))) d[at + 0x11] = d[at + 0x10];
}
const FILE_HEAD = [1, 2, 2, 2, 2, 2];
/** A performance file as the editor's bytes: tracks at their own places. Null for something else. */
export function performanceFromFile(content) {
  const c = Uint8Array.from(content).subarray(6), many = (c.length - TRACK) / TRACK_SIZE;
  if (many < 1 || many > TRACKS || !Number.isInteger(many)) return null;
  const d = new Uint8Array(PERFORMANCE); d.set(c.subarray(0, TRACK));
  const used = upTo(TRACKS).filter((n) => c[ORDER + n] < 0x80), rank = used.slice().sort((a, b) => c[ORDER + a] - c[ORDER + b]);
  if (used.length > many) return null;
  for (const n of upTo(TRACKS)) {
    if (!used.includes(n)) { emptyTrack(d, n); continue; }
    const at = c[ORDER + n] < many ? c[ORDER + n] : rank.indexOf(n);
    d.set(c.subarray(track(at), track(at) + TRACK_SIZE), track(n)); d[ORDER + n] = n;
  }
  d[COUNT] = used.length; return d;
}
export function performanceToFile(d) {
  const used = upTo(TRACKS).filter((n) => usesTrack(d, n)), head = Array.from(d.subarray(0, TRACK));
  for (const n of upTo(TRACKS)) head[ORDER + n] = used.includes(n) ? used.indexOf(n) : 0xff;
  head[COUNT] = used.length; return [...FILE_HEAD, ...head, ...used.flatMap((n) => Array.from(d.subarray(track(n), track(n) + TRACK_SIZE)))];
}
/** What the unit puts into a new track. */
export function plainTrack(d, n) {
  const t = track(n), own = ownSound(0, 0); d.fill(0, t, t + TRACK_SIZE); putName(d, t, own.name); d[t + 10] = own.kind;
  const at = { 12: 1, 13: 1, 0x12: 3, 0x13: 3, 0x14: 0xfe, 0x15: 0xff, 0x16: 1, 0x17: n + 1, 0x18: 1, 0x19: n + 1, 0x1a: 1, 0x1c: 127, 0x21: 1, 0x26: 1, 0x3d: 1, 0x3e: 1, 0x3f: 1, 0x40: 1, 0x42: 21, 0x43: 108, 0x45: 127 };
  for (const [o, v] of Object.entries(at)) d[t + Number(o)] = v;
  d.fill(0xfb, t + 0x2c, t + 0x33); d.fill(0xfb, t + 0x34, t + 0x3b); d[ORDER + n] = n;
}
/** A track that is not there. */
function emptyTrack(d, n) { plainTrack(d, n); d[ORDER + n] = 0xff; for (const b of upTo(4)) d[BLOCK + b * BLOCK_SIZE + n] = 0; }
export function initPerformance() {
  const d = new Uint8Array(PERFORMANCE); d.fill(0x20, 0x56, 0x61); d.fill(0x20, 0x66, 0x71); namePerformance(d, 'Init');
  d.set([0xff, 101], 0x0c); d.set([0xff, 110], 0x1e); d.set([0xfb, 1, 0, 0x40, 0, 0x40, 2, 0], 0x24);
  for (const i of upTo(7)) { d[0x2c + 4 * i] = 0xfb; d[0x2d + 4 * i] = i + 1; d[0x48 + 2 * i] = 0xf9; d[0x49 + 2 * i] = i + 1; }
  d[0x79] = 0x40; for (const n of upTo(TRACKS)) plainTrack(d, n);
  for (const b of upTo(4)) { d.fill([7, 7, 3, 3][b], BLOCK + b * BLOCK_SIZE, BLOCK + b * BLOCK_SIZE + 16); if (b) d[BLOCK + b * BLOCK_SIZE + 0x12] = 3; }
  d.fill(0x0b, BLOCK + 1, BLOCK + 16); d[COUNT] = TRACKS; return d;
}

const DELAY = (v) => `${v} (${(v / 192).toFixed(2)} of a quarter note)`;
const BLOCKS = [[0, 'keys', 'Keyboard'], [1, 'midi', 'MIDI in']];
function trackParams(n) {
  const t = track(n), section = trackSection(n), off = hide((d) => !usesTrack(d, n));
  const P = (id, group, label, at, extra = {}) => ({ key: `t${n + 1}.${id}`, section, group, label, offset: t + at, ...off, ...extra });
  const route = ([b, id, label]) => {
    const at = BLOCK + b * BLOCK_SIZE + n, bit = (k, name, m) => P(`${id}.${k}`, label, name, 0, { ...SWITCH, offset: at, get: (d) => (d[at] & m ? 1 : 0), set: (d, v) => { d[at] = v ? d[at] | m : d[at] & ~m; } });
    return [P(`${id}.state`, label, 'Track', 0, { offset: at, options: [[0, 'Not used'], [4, 'Play'], [8, 'Mute']], get: (d) => (d[at] & 8 ? 8 : d[at] & 4), set: (d, v) => { d[at] = (d[at] & ~12) | v; } }), bit('sound', 'Plays its sound', 1), bit('out', 'Sends to MIDI OUT', 2)];
  };
  return [
    { key: `t${n + 1}.used`, section, group: 'Sound', label: 'Track', offset: ORDER + n, options: [[0, 'Not there'], [1, 'There']], relayout: true, generator: false, help: 'You hear a track that you take away until you store the performance',
      get: (d) => (usesTrack(d, n) ? 1 : 0), set: (d, v) => { if (v) { if (!usesTrack(d, n)) { plainTrack(d, n); d[COUNT]++; for (const b of upTo(4)) d[BLOCK + b * BLOCK_SIZE + n] = b < 2 ? 7 : 3; } } else if (usesTrack(d, n) && d[COUNT] > 1) { emptyTrack(d, n); d[COUNT]--; } } },
    ...soundPicker(() => t, (id, label, at) => P(id, 'Sound', label, at), off),
    P('volume', 'Mixer', 'Volume', 0x1c, { min: 0, max: 127 }), P('pan', 'Mixer', 'Pan', 0x28, S(-31, 31, side)), P('randomPan', 'Mixer', 'Random pan', 0x2a, { min: 0, max: 7 }),
    P('out', 'Mixer', 'Analog out', 0x25, { options: list(['Stereo', 'Out 1+2', 'Out 3+4', 'Out 1-4']) }), P('fx1', 'Mixer', 'Effect 1', 0x26, SWITCH), P('fx2', 'Mixer', 'Effect 2', 0x27, SWITCH),
    P('transpose', 'Pitch', 'Transpose', 0x1d, S(-60, 60)), P('master', 'Pitch', 'Master transpose', 0x21, { ...SWITCH, options: list(['Disable', 'Enable']) }), P('detune', 'Pitch', 'Detune', 0x24, S(-64, 63)), P('randomPitch', 'Pitch', 'Random pitch', 0x29, { min: 0, max: 7 }),
    P('mode', 'Playing', 'Mode', 0x22, { options: list(['Poly', 'Mono left', 'Mono right']) }), P('priority', 'Playing', 'Priority', 0x23, SWITCH), P('curve', 'Playing', 'Dynamic curve', 0x20, { options: upTo(8).map((v) => [v, String(v)]) }),
    P('delay', 'Playing', 'Delay', 0x1e, { size: 2, min: 0, max: 768, format: DELAY }), P('keyLow', 'Playing', 'Lowest key', 0x42, { options: KEYS }), P('keyHigh', 'Playing', 'Highest key', 0x43, { options: KEYS }), P('velLow', 'Playing', 'Lowest velocity', 0x44, { min: 0, max: 127 }), P('velHigh', 'Playing', 'Highest velocity', 0x45, { min: 0, max: 127 }),
    P('attack', 'Edit sound', 'Attack', 0x46, S(-31, 31)), P('release', 'Edit sound', 'Release', 0x47, S(-31, 31)), P('filter1', 'Edit sound', 'Filter 1', 0x48, S(-31, 31)), P('filter2', 'Edit sound', 'Filter 2', 0x49, S(-31, 31)),
    P('touch', 'Takes', 'Aftertouch', 0x3c, { options: list(['Off', 'Channel', 'Poly']) }), P('foot1', 'Takes', 'Footswitch 1', 0x3f, SWITCH), P('foot2', 'Takes', 'Footswitch 2', 0x40, SWITCH),
    ...BLOCKS.flatMap(route),
    P('inPort', 'MIDI', 'In port', 0x16, { options: PORTS }), P('inCh', 'MIDI', 'In channel', 0x17, { options: CHANNELS }), P('outPort', 'MIDI', 'Out port', 0x18, { options: PORTS }), P('outCh', 'MIDI', 'Out channel', 0x19, { options: CHANNELS }),
    ...upTo(7).map((i) => P(`fin${i + 1}`, 'MIDI in filters', `In ${i + 1}`, 0x2c + i, { signed: true, options: FILTERS })), ...upTo(7).map((i) => P(`fout${i + 1}`, 'MIDI out filters', `Out ${i + 1}`, 0x34 + i, { signed: true, options: FILTERS })),
  ];
}
export const TRACK_GROUPS = ['Sound', 'Mixer', 'Pitch', 'Playing', 'Edit sound', 'Takes', 'Keyboard', 'MIDI in', 'MIDI', 'MIDI in filters', 'MIDI out filters'];
const effectChoices = (k, names, now) => {
  const read = names?.[`effect${k + 1}`], n = upTo(64).map((i) => read?.get?.(`0:${i}`)?.trim() || (read?.size ? '' : EFFECT_NAMES[k][i]));
  return [[255, 'None'], ...n.flatMap((t, i) => (t || i === now ? [[i, `${i} ${t ?? ''}`.trim()]] : []))];
};
export function performanceParams() {
  const fx = (k) => {
    const at = 0x12 * k, group = `Effect ${k + 1}`;
    return [{ key: `effect${k + 1}`, section: 'common', group, label: 'Effect', offset: at + 12, options: effectChoices(k), get: (d) => d[at + 12], set: (d, v) => { d[at + 12] = v; putName(d, at, v < 64 ? EFFECT_NAMES[k][v] ?? '' : '-- -- -- -'); d.fill(0, at + 14, at + 18); },
      dynamic: (d, ctx) => ({ options: effectChoices(k, ctx?.names, d[at + 12]) }) }, { key: `effect${k + 1}.volume`, section: 'common', group, label: 'Volume', offset: at + 13, min: 0, max: 127 }];
  };
  const C = (key, group, label, offset, extra) => ({ key, section: 'common', group, label, offset, ...extra });
  const block = ([b, id, label]) => {
    const at = BLOCK + b * BLOCK_SIZE, options = upTo(TRACKS).map((n) => [n, String(n + 1)]), two = (d) => [1, 2].includes(d[at + 0x12]), put = (o) => (d, v) => { d[at + o] = v; settleBlock(d, b, o); };
    return [C(`${id}.mode`, label, 'Mode', at + 0x12, { options: b ? [[0, 'Single'], [3, 'Multi']] : list(['Single', 'Layer', 'Split', 'Multi']), relayout: true, set: put(0x12) }), C(`${id}.first`, label, 'First track', at + 0x10, { options, relayout: true, set: put(0x10), dynamic: (d) => (two(d) ? { options: options.slice(0, 15), help: 'The second track is the one after it' } : {}) }),
      C(`${id}.now`, label, 'Current track', at + 0x11, { options, set: put(0x11), dynamic: (d) => (two(d) ? { options: options.slice(d[at + 0x10], d[at + 0x10] + 2) } : d[at + 0x12] === 3 ? {} : { hidden: true }) })];
  };
  return [...fx(0), ...fx(1), ...BLOCKS.flatMap(block), C('split', 'Keyboard', 'Split key', 0x79, { options: KEYS, ...hide((d) => d[BLOCK + 0x12] !== 2) }),
    C('foot1', 'Pedals and wheels', 'Footswitch 1', 0x27, { signed: true, options: FOOTSWITCH }), C('foot2', 'Pedals and wheels', 'Footswitch 2', 0x29, { signed: true, options: FOOTSWITCH }), C('bend', 'Pedals and wheels', 'Pitch bend', 0x2a, { min: 1, max: 12, help: 'Semitones' }), C('rotary', 'Pedals and wheels', 'Rotary', 0x2b, { options: list(['Slow', 'Fast']) }),
    ...upTo(TRACKS).flatMap(trackParams)];
}
export const COMMON_GROUPS = ['Effect 1', 'Effect 2', 'Keyboard', 'MIDI in', 'Pedals and wheels'];
export const nameOnTrack = (d, n) => (usesTrack(d, n) ? nameAt(d, track(n)) : '');
/** Where a changed byte of a performance goes: {track, piece} | {block} | {piece}. */
export function performancePlace(offset) {
  if (offset >= TRACK) { const n = Math.floor((offset - TRACK) / TRACK_SIZE), o = offset - track(n); return { track: n, piece: TRACK_PIECES.find(([, at, l]) => o >= at && o < at + l) }; }
  if (offset >= ORDER) return { track: offset - ORDER, piece: null };
  if (offset >= BLOCK) return { block: Math.floor((offset - BLOCK) / BLOCK_SIZE) };
  return { piece: PERFORMANCE_PIECES.find(([, , at, l]) => offset >= at && offset < at + l) };
}

// ================================================================== sound
export const SOUND_SIZE = 0x1b4;
export const SOUND_PIECES = [[0, 0, 0x14], [1, 0x14, 0x14], [2, 0x28, 4], [3, 0x2c, 0x10], [4, 0x3c, 4], [5, 0x40, 0x10], [6, 0x50, 0x16], [7, 0x66, 0x16], [8, 0x7c, 0x0e], [9, 0x8a, 0x0a], [0x0a, 0x94, 0x10], [0x0b, 0xa4, 0x0a], [0x0c, 0xae, 0x10], [0x0d, 0xbe, 2], [0x0e, 0xc0, 0x10], [0x0f, 0xd0, 0x16], [0x10, 0xe6, 0x16],
  [0x11, 0xfc, 4], [0x12, 0x100, 0x10], [0x13, 0x110, 0x16], [0x14, 0x126, 0x16], [0x15, 0x13c, 4], [0x16, 0x140, 0x10], [0x17, 0x150, 0x16], [0x18, 0x166, 0x16], [0x1b, 0x17c, 0x22], [0x1c, 0x19e, 6], [0x1e, 0x1a4, 0x10]];
export const STRUCTURE = { dual: 0, single: 2, osc: 3 };
/** The unit changes the structure of a sound itself: message 3 / 19h with this item, whatever the structure was. */
export const TO_STRUCTURE = { 0: 3, 2: 5, 3: 4 };
export const structureOf = (d) => ([2, 3].includes(d[0x13]) ? d[0x13] : 0);
const single = (d) => structureOf(d) === 2, twoOsc = (d) => structureOf(d) === 3;
const word = (d, o) => (d[o] << 8) | d[o + 1], putWord = (d, o, v) => { d[o] = (v >> 8) & 255; d[o + 1] = v & 255; };
/** The pieces that carry this sound to the unit. The two waves (1Bh, 1Ch) make any sound a Dual osc; the LFO goes as 8 without MIDI sync and as 1Eh
 *  with it: the unit copies one to the other and sets the sync by which one came. */
export const piecesFor = (d) => SOUND_PIECES.filter(([sub]) => (sub === 0x1b || sub === 0x1c ? twoOsc(d) : sub === 8 ? !word(d, 0x1b2) : sub === 0x1e ? !!word(d, 0x1b2) : true));
const WAVE_LIST = WAVES.map((n, i) => [i + 1, `${i + 1} ${n}`]);
export const soundName = (d) => nameAt(d, 0);
export const waveOf = (d, osc = 0) => word(d, twoOsc(d) ? (osc ? 0x18a : 0x17c) : 0x1a);
const putWave = (d, at, v) => { putWord(d, at, v); const name = (WAVES[v - 1] ?? '').padEnd(11); for (const k of upTo(11)) d[at + 2 + k] = name.charCodeAt(k); d[at + 13] = 0; };
export function setWave(d, v, osc = 0) { if (!osc) putWave(d, 0x1a, v); putWave(d, osc ? 0x18a : 0x17c, v); }

/** Envelopes: a block of 16h for key on and one for key off: ten times and levels, how many, loop stage (FF: none). */
export const ENVELOPES = [
  { id: 'ampOn', name: 'Amplitude, key on', at: 0x50, low: 0, high: 100, least: 1 }, { id: 'ampOff', name: 'Amplitude, key off', at: 0x66, low: 0, high: 100, least: 1, off: true },
  { id: 'filterOn', name: 'Filter, key on', at: 0xd0, low: -50, high: 50, least: 0, not: single }, { id: 'filterOff', name: 'Filter, key off', at: 0xe6, low: -50, high: 50, least: 0, off: true, not: single },
  { id: 'pitchOn', name: 'Pitch, key on', at: 0x110, low: -50, high: 50, least: 0 }, { id: 'pitchOff', name: 'Pitch, key off', at: 0x126, low: -50, high: 50, least: 0, off: true },
  { id: 'panOn', name: 'Pan, key on', at: 0x150, low: -50, high: 50, least: 0, not: single }, { id: 'panOff', name: 'Pan, key off', at: 0x166, low: -50, high: 50, least: 0, off: true, not: single },
];
const FINISH = 0x3c, NO_FINISH = 0x14;
export const readStages = (d, e) => ({ stages: upTo(Math.min(10, d[e.at + 0x14])).map((i) => ({ time: d[e.at + 2 * i], level: s8(d[e.at + 2 * i + 1]) })), loop: d[e.at + 0x15] === 0xff ? 0 : d[e.at + 0x15] });
/** Writes an envelope as the unit's own page would leave it: what it refuses is put right. */
export function writeStages(d, e, { stages, loop = 0 }) {
  const amp = e.id.startsWith('amp'), falls = amp && (e.off || d[FINISH] !== NO_FINISH), l = stages.slice(0, 10).map((s) => ({ time: clamp(Math.round(s.time), 0, 127), level: clamp(Math.round(s.level), e.low, e.high) }));
  while (l.length < (falls && !e.off ? 2 : e.least)) l.push({ time: 20, level: 0 });
  if (falls) l.at(-1).level = 0;
  d.fill(0, e.at, e.at + 0x16); l.forEach((s, i) => { d[e.at + 2 * i] = s.time; d[e.at + 2 * i + 1] = s.level & 255; });
  const last = amp ? l.length - 2 : l.length - 1; d[e.at + 0x14] = l.length; d[e.at + 0x15] = !e.off && !falls && loop > 0 && loop <= last ? loop : 0xff;
}

/** Key tracking: seven points (key, level); of these 2, 4 or 7 are in use. */
export const CURVES = [
  { id: 'volumeKey', name: 'Volume by key', at: 0x2c, high: 0 }, { id: 'ampKey', name: 'Amplitude envelope times by key', at: 0x40 }, { id: 'filter1Key', name: 'Filter 1 by key', at: 0x94, not: single }, { id: 'filter2Key', name: 'Filter 2 by key', at: 0xae, not: single },
  { id: 'filterKey', name: 'Filter envelope times by key', at: 0xc0, not: single }, { id: 'pitchKey', name: 'Pitch envelope times by key', at: 0x100 }, { id: 'panKey', name: 'Pan by key', at: 0x140 },
];
const USED = { 2: [0, 6], 4: [0, 2, 4, 6], 7: upTo(7) }, FIRST = 0x0b, LAST = 0x36;
const pointsIn = (d, c) => (USED[d[c.at + 14]] ? d[c.at + 14] : 2);
function setPoints(d, c, v) {
  const was = USED[pointsIn(d, c)].map((i) => [d[c.at + 2 * i], s8(d[c.at + 2 * i + 1])]), now = USED[v];
  now.forEach((i, k) => {
    const x = Math.round(FIRST + ((LAST - FIRST) * k) / (now.length - 1)); let j = 0; while (j + 2 < was.length && was[j + 1][0] <= x) j++;
    const [[x0, y0], [x1, y1]] = [was[j], was[j + 1]]; d[c.at + 2 * i] = x; d[c.at + 2 * i + 1] = Math.round(y0 + ((x - x0) * (y1 - y0)) / Math.max(1, x1 - x0)) & 255;
  });
  d[c.at + 14] = v;
}
/** The same sound to the ear: without the name and place, the points of a curve that are not in use (the unit works them out) and what its structure
 *  does not use. */
export function sameSound(a, b) {
  const skip = new Set(upTo(0x13)); for (const c of CURVES) for (const i of upTo(7)) if (!USED[pointsIn(b, c)].includes(i)) skip.add(c.at + 2 * i).add(c.at + 2 * i + 1);
  if (single(b)) for (const [from, to] of [[0x85, 0x89], [0x8a, 0xfc], [0x140, 0x17c], [0x1ad, 0x1b1]]) for (let i = from; i < to; i++) skip.add(i);
  const sent = piecesFor(b).slice(1); return sent.every(([, at, l]) => upTo(l).every((i) => skip.has(at + i) || a[at + i] === b[at + i])) && structureOf(a) === structureOf(b);
}
export const ENV_GROUPS = ENVELOPES.map((e) => e.name), CURVE_GROUPS = CURVES.map((c) => c.name);
const both = (hidden, more) => ({ dynamic: (d) => (hidden(d) ? { hidden: true } : more?.(d) ?? {}) });

function envelopeParams(e) {
  const section = 'envelopes', group = e.name, not = e.not ?? (() => false), many = (d) => readStages(d, e).stages.length;
  const change = (d, fn) => { const x = readStages(d, e); fn(x); writeStages(d, e, x); }, falls = (d) => e.id.startsWith('amp') && (e.off || d[FINISH] !== NO_FINISH);
  const E = (id, label, extra, more) => ({ key: `${e.id}.${id}`, section, group, label, offset: e.at, ...extra, ...both((d) => not(d), more) }), shown = (i, more = () => ({})) => (d) => (i < many(d) ? more(d) : { hidden: true });
  return [
    E('steps', 'Stages', { options: upTo(11 - e.least).map((n) => [n + e.least, String(n + e.least)]), relayout: true, generator: false, get: many, set: (d, v) => change(d, (x) => { x.stages.length = Math.min(x.stages.length, v); while (x.stages.length < v) x.stages.push({ time: 20, level: x.stages.at(-1)?.level ?? 0 }); }) },
      (d) => (falls(d) && !e.off ? { options: upTo(9).map((n) => [n + 2, String(n + 2)]) } : {})),
    ...(e.off ? [] : [E('loop', 'Loop from', { options: upTo(10).map((n) => [n, n ? `Stage ${n}` : 'No loop']), generator: false, get: (d) => readStages(d, e).loop, set: (d, v) => change(d, (x) => { x.loop = v; }) },
      (d) => (falls(d) ? { hidden: true } : { options: upTo(Math.max(1, many(d) - (e.id === 'ampOn' ? 1 : 0))).map((n) => [n, n ? `Stage ${n}` : 'No loop']) }))]),
    ...upTo(10).flatMap((i) => [
      E(`t${i + 1}`, `Time ${i + 1}`, { offset: e.at + 2 * i, min: 0, max: 127 }, shown(i)),
      E(`l${i + 1}`, `Level ${i + 1}`, { offset: e.at + 2 * i + 1, ...(e.low < 0 ? S(e.low, e.high) : { min: e.low, max: e.high }) }, shown(i, (d) => (falls(d) && i === many(d) - 1 ? { max: 0 } : {}))),
    ]),
  ];
}
function curveParams(c) {
  const not = c.not ?? (() => false), used = (d) => USED[pointsIn(d, c)], C = (id, label, extra, more) => ({ key: `${c.id}.${id}`, section: 'tracking', group: c.name, label, offset: c.at, ...extra, ...both(not, more) }), key = (v) => noteName(2 * v);
  return [
    C('points', 'Points', { offset: c.at + 14, options: [2, 4, 7].map((n) => [n, String(n)]), relayout: true, generator: false, get: (d) => pointsIn(d, c), set: (d, v) => setPoints(d, c, v) }),
    ...upTo(7).flatMap((i) => [
      ...(i > 0 && i < 6 ? [C(`x${i + 1}`, `Key ${i + 1}`, { offset: c.at + 2 * i, min: FIRST, max: LAST, format: key, get: (d) => d[c.at + 2 * i], set: (d, v) => { const u = used(d), k = u.indexOf(i); if (k > 0) d[c.at + 2 * i] = clamp(v, d[c.at + 2 * u[k - 1]] + i - u[k - 1], d[c.at + 2 * u[k + 1]] - u[k + 1] + i); } }, (d) => (used(d).includes(i) ? { label: `Key ${used(d).indexOf(i) + 1}` } : { hidden: true }))] : []),
      C(`y${i + 1}`, `Value ${i + 1}`, { offset: c.at + 2 * i + 1, ...S(-63, c.high ?? 63) }, (d) => (used(d).includes(i) ? { label: `Value ${used(d).indexOf(i) + 1}` } : { hidden: true })),
    ]),
  ];
}

/** `also`: bytes that hold the same value a second time; the unit reads both places. */
function twin(p, ...also) { return { ...p, also, get: (d) => { const v = p.size === 2 ? word(d, p.offset) : d[p.offset]; return p.signed && p.size !== 2 ? s8(v) : v; }, set: (d, v) => { for (const o of [p.offset, ...also]) if (p.size === 2) putWord(d, o, v); else d[o] = v & 255; } }; }

export function soundParams() {
  const P = (key, section, group, label, offset, extra = {}) => ({ key, section, group, label, offset, ...extra });
  const wave = (key, group, label, offset, extra) => P(key, 'wave', group, label, offset, extra), two = hide((d) => !twoOsc(d)), one = hide(twoOsc), notSingle = hide(single);
  const filter = (n, at) => {
    const group = `Filter ${n}`, F = (id, label, o, extra) => P(`f${n}.${id}`, 'filter', group, label, at + o, { ...extra, ...both((d) => single(d) || (id !== 'type' && !d[at + 7])) });
    return [F('type', 'Type', 7, { options: list(['Off', 'Low pass', 'High pass', 'Band pass', 'Param. boost', 'Param. cut']), relayout: true }), F('cutoff', 'Cut off', 0, { size: 2, min: 0, max: 191 }), F('resonance', 'Resonance', 3, { min: 0, max: 127 }), F('gain', 'Out gain', 8, S(-2, 2)),
      F('cutoffDyn', 'Cut off dynamic', 4, SEVEN), F('resonanceDyn', 'Resonance dynamic', 5, SEVEN), F('cutoffTouch', 'Cut off touch', 6, SEVEN)];
  };
  const lfo = (key, label, offset, extra) => P(key, 'lfo', 'LFO', label, offset, extra), synced = (d) => word(d, 0x1b2) === 1;
  const waveSet = (osc) => ({ options: WAVE_LIST, get: (d) => waveOf(d, osc), set: (d, v) => setWave(d, v, osc) });
  return [
    P('structure', 'wave', 'Structure', 'Structure', 0x13, { options: [[2, 'Single'], [0, 'Dual xf'], [3, 'Dual osc']], relayout: true, generator: false, help: 'Single plays one oscillator without filters. Dual xf has two filters. Dual osc plays two waves', get: structureOf, set: (d, v) => { const w = waveOf(d); d[0x13] = v; setWave(d, w); if (v === 3 && !word(d, 0x18a)) setWave(d, w, 1); } }),
    wave('wave', 'Oscillator', 'Wave', 0x1a, { ...waveSet(0), also: [0x17c] }),
    wave('transpose', 'Oscillator', 'Transpose', 0x15, { ...twin({ offset: 0x15, ...S(-64, 64) }, 0x198), ...both(() => false, (d) => (twoOsc(d) ? { min: -24, max: 24 } : {})) }),
    wave('fine', 'Oscillator', 'Fine pitch', 0x16, { ...twin({ offset: 0x16, ...S(-64, 64) }, 0x19a), ...both(() => false, (d) => (single(d) || twoOsc(d) ? {} : { label: 'Detune' })) }), wave('pitchTouch', 'Oscillator', 'Pitch touch', 0x17, twin({ offset: 0x17, ...SEVEN }, 0x19c)),
    wave('wave2', 'Oscillator 2', 'Wave', 0x18a, { ...waveSet(1), ...two }), wave('transpose2', 'Oscillator 2', 'Transpose', 0x199, { ...S(-24, 24), ...two }), wave('fine2', 'Oscillator 2', 'Fine pitch', 0x19b, { ...S(-64, 64), ...two }), wave('pitchTouch2', 'Oscillator 2', 'Pitch touch', 0x19d, { ...SEVEN, ...two }),
    P('balance', 'amp', 'Balance', 'Balance', 0x19e, { size: 2, ...S(-127, 127), ...two }), P('balanceEnv', 'amp', 'Balance', 'Env. sens.', 0x1a0, { ...SEVEN, ...two }), P('balanceBy', 'amp', 'Balance', 'Env. contr.', 0x1a1, { options: list(['Off', 'Pan', 'Pitch']), ...two }), P('balanceDyn', 'amp', 'Balance', 'Dynamic', 0x1a2, { ...SEVEN, ...two }), P('balanceTouch', 'amp', 'Balance', 'Touch', 0x1a3, { ...SEVEN, ...two }),
    P('volume', 'amp', 'Volume', 'Volume', 0x28, { min: 0, max: 127 }), P('volumeDyn', 'amp', 'Volume', 'Dynamic', 0x29, SEVEN), P('volumeTouch', 'amp', 'Volume', 'Touch', 0x2a, SEVEN),
    P('finish', 'amp', 'Amplitude envelope', 'Envelope finish', FINISH, { options: [[NO_FINISH, 'Off'], ...KEYS], relayout: true, set: (d, v) => { d[FINISH] = v; writeStages(d, ENVELOPES[0], readStages(d, ENVELOPES[0])); } }), P('ampRateDyn', 'amp', 'Amplitude envelope', 'Segm. 1 rate dynamic', 0x3d, SEVEN), P('ampOffDyn', 'amp', 'Amplitude envelope', 'Key off rate dynamic', 0x3e, SEVEN),
    P('panOn', 'amp', 'Pan', 'Pan envelope', 0x13c, { options: ON_OFF, control: 'switch', get: (d) => (d[0x13c] ? 1 : 0), ...notSingle }), P('pan', 'amp', 'Pan', 'Pan', 0x13c, { ...S(-32, 32, side), ...hide((d) => !single(d)) }), P('panDyn', 'amp', 'Pan', 'Dynamic', 0x13d, SEVEN), P('panTouch', 'amp', 'Pan', 'Touch', 0x13e, SEVEN),
    ...filter(1, 0x8a), ...filter(2, 0xa4),
    P('filterEnv1', 'filter', 'Filter envelope', 'Amount, filter 1', 0xbe, { ...S(-10, 10), ...notSingle }), P('filterEnv2', 'filter', 'Filter envelope', 'Amount, filter 2', 0xbf, { ...S(-10, 10), ...notSingle }),
    P('pitchEnv1', 'filter', 'Pitch envelope', 'Depth 1', 0xfc, SEVEN), P('pitchEnv2', 'filter', 'Pitch envelope', 'Depth 2', 0xfd, SEVEN), P('pitchRate', 'filter', 'Pitch envelope', 'Rate dynamic', 0xfe, SEVEN),
    lfo('lfoWave', 'Wave', 0x7c, { ...twin({ offset: 0x7c }, 0x1a4), options: list(['Sinus', 'Triangle', 'Saw', 'Square', 'Random', 'Sample/hold']) }),
    lfo('lfoSync', 'MIDI sync', 0x1b2, { size: 2, options: ON_OFF, control: 'switch', set: (d, v) => { putWord(d, 0x1b2, v); if (v && word(d, 0x7e) > 128) for (const o of [0x7e, 0x1a6]) putWord(d, o, 128); } }),
    lfo('lfoRate', 'Rate', 0x7e, { ...twin({ offset: 0x7e, size: 2 }, 0x1a6), size: 2, min: 0, max: 200, dynamic: (d) => (synced(d) ? { max: 128, format: (v) => `1/${v}` } : {}) }), lfo('lfoDelay', 'Delay', 0x80, { ...twin({ offset: 0x80 }, 0x1a8), min: 0, max: 64 }),
    ...[['Pitch', 0x81], ['Amplitude', 0x83], ['Filter 1', 0x85], ['Filter 2', 0x87]].flatMap(([label, o], i) => [P(`lfo${i}`, 'lfo', 'LFO depth', label, o, { ...twin({ offset: o, ...SEVEN }, o + 0x128), ...(i > 1 ? notSingle : {}) }), P(`lfo${i}Touch`, 'lfo', 'LFO touch', label, o + 1, { ...twin({ offset: o + 1 }, o + 0x129), min: 0, max: 7, ...(i > 1 ? notSingle : {}) })]),
    ...ENVELOPES.flatMap(envelopeParams), ...CURVES.flatMap(curveParams),
  ];
}
export const SOUND_SECTIONS = [['wave', 'Waves'], ['amp', 'Volume and pan'], ['filter', 'Filters and pitch'], ['lfo', 'LFO'], ['envelopes', 'Envelopes'], ['tracking', 'Key tracking']].map(([key, label]) => ({ key, label }));
export const SOUND_GROUPS = ['Structure', 'Oscillator', 'Oscillator 2', 'Balance', 'Volume', 'Amplitude envelope', 'Pan', 'Filter 1', 'Filter 2', 'Filter envelope', 'Pitch envelope', 'LFO', 'LFO depth', 'LFO touch'];
export function initSound() {
  const d = new Uint8Array(SOUND_SIZE); putName(d, 0, 'Init'); d[12] = 1; d[13] = 1; d[0x13] = 0; d.set([20, 20], 0x18); setWave(d, 1); setWave(d, 1, 1); d[0x28] = 100; d[0x29] = 3; d[FINISH] = NO_FINISH;
  for (const c of CURVES) { upTo(7).forEach((i) => { d[c.at + 2 * i] = Math.round(FIRST + ((LAST - FIRST) * i) / 6); }); d[c.at + 14] = 2; }
  for (const e of ENVELOPES) writeStages(d, e, { stages: e.id === 'ampOn' ? [{ time: 0, level: 100 }] : e.id === 'ampOff' ? [{ time: 20, level: 0 }] : [] });
  for (const o of [0x7e, 0x1a6]) putWord(d, o, 100);
  for (const at of [0x8a, 0xa4]) putWord(d, at, 191);
  return d;
}
export const envelopeSpec = (ps, d) => {
  const e = ENVELOPES.find((x) => ps[0]?.key.startsWith(`${x.id}.`)), n = e ? readStages(d, e).stages.length : 0; if (!n) return false;
  return { type: 'times-levels', times: upTo(n).map((i) => `${e.id}.t${i + 1}`), levels: upTo(n).map((i) => `${e.id}.l${i + 1}`), start: e.id === 'ampOff' ? 1 : 0, bipolar: e.low < 0, sustain: e.off ? -1 : n - 1 };
};

// ================================================================== kit: a head of 12h and 36h for each of 88 keys (A0 to C8)
export const KIT_HEAD = 0x12, KEY_SIZE = 0x36, FIRST_KEY = 21, KIT_SIZE = KIT_HEAD + 88 * KEY_SIZE;
export const keyAt = (key) => KIT_HEAD + (key - FIRST_KEY) * KEY_SIZE;
export const EMPTY = { program: 127, variation: 14 }; // sound 128-15 "Empty"
const COLUMNS = [['volume', 'Volume', 0x14, { min: 0, max: 127 }], ['pan', 'Pan', 0x15, S(-32, 32, side)], ['transpose', 'Transpose', 0x16, S(-88, 88)], ['tuning', 'Tuning', 0x17, S(-64, 64)], ['exclude', 'Exclude', 0x18, { options: upTo(4).map((v) => [v, v ? String(v) : 'Off']) }], ['effects', 'Effects', 0x19, { options: list(['Off', 'Eff.1', 'Eff.2', 'Eff.1+Eff.2']) }]];
export function kitParams() {
  return upTo(88).flatMap((i) => {
    const key = FIRST_KEY + i, at = keyAt(key), section = `k${Math.floor(key / 12)}`, group = noteName(key), K = (id, label, o, extra) => ({ key: `k${key}.${id}`, section, group, label, offset: at + o, ...extra });
    return [K('dyn', 'Dynamic switch', 0, { min: 0, max: 127, help: 'Notes up to this velocity play sound 1, louder ones sound 2' }), ...upTo(2).flatMap((l) => [...soundPicker(() => at + 2 + 0x1a * l, (id, label, o) => K(`${l + 1}.${id}`, label, 2 + 0x1a * l + o)), ...COLUMNS.map(([id, label, o, extra]) => K(`${l + 1}.${id}`, label, 2 + 0x1a * l + o, extra))])];
  });
}
export const KIT_COLUMNS = [{ key: 'dyn', label: 'Dyn. switch', help: 'Notes up to this velocity play sound 1, louder ones sound 2' }, ...[1, 2].flatMap((l) => [['family', 'Family'], ['sound', 'Sound'], ...COLUMNS].map(([key, label]) => ({ key: `${l}.${key}`, label: `${l} ${label}` })))];
export function initKit() {
  const d = new Uint8Array(KIT_SIZE); putName(d, 0, 'Init'); d[10] = SOUND.kit; d[12] = 121; d[13] = 1;
  for (const i of upTo(88)) { const at = keyAt(FIRST_KEY + i); d[at] = 127; d[at + 1] = FIRST_KEY + i; for (const l of [0, 1]) { const t = at + 2 + 0x1a * l; putName(d, t, 'Empty'); d[t + 12] = EMPTY.program + 1; d[t + 13] = EMPTY.variation + 1; d[t + 0x14] = 127; d[t + 0x19] = 3; } }
  return d;
}
/** The keys that play something: for the kit table. */
export const keysInUse = (d) => upTo(88).map((i) => FIRST_KEY + i).filter((k) => [0, 1].some((l) => { const t = keyAt(k) + 2 + 0x1a * l; return !(d[t + 12] === EMPTY.program + 1 && d[t + 13] === EMPTY.variation + 1); }));

// ================================================================== effects: name 10, 0, 0, number, volume, date 4, 0, 0 (14h); type (long), six words
export const EFFECT = 0x24;
const TYPE = 0x17, SET = 0x18;
export const effectType = (d) => d[TYPE] & 31;
export function effectParams(k) {
  const V = (i) => SET + 2 * i;
  return [{ key: 'type', group: 'Effect', label: 'Type', offset: TYPE, options: EFFECT_TYPES.map((t, i) => [i, t]).slice(16 * k, 16 * k + 16), relayout: true, set: (d, v) => { const start = effectStart(effectType(d), v); d[TYPE] = v; start?.forEach((x, i) => putWord(d, V(i + 1), x)); } },
    ...upTo(6).map((i) => ({ key: `v${i + 1}`, group: 'Effect', label: `Value ${i + 1}`, offset: V(i), size: 2, control: 'knob', min: 0, max: 510, dynamic: (d) => { const s = effectSetting(effectType(d), i); return s ? { label: s.label, min: s.options[0][0], max: s.options.at(-1)[0], format: (v) => s.options.find(([x]) => x === v)?.[1] ?? String(v) } : { hidden: true }; } }))];
}
export function initEffect(k) { const d = new Uint8Array(EFFECT); putName(d, 0, 'Init'); d[13] = 127; d[TYPE] = 16 * k; [100, ...(k ? [3, 200, 9] : [10, 9, 21, 0, 13])].forEach((v, i) => putWord(d, SET + 2 * i, v)); return d; }
/** One entry (22h: name 12, number, 7F, date 4, type, six words) of an effect library file as the editor's bytes, and all of them by number. */
export function readLibrary(content) {
  const out = new Map();
  for (let i = 6; i + 0x22 <= content.length; i += 0x22) { const e = content.slice(i, i + 0x22), d = new Uint8Array(EFFECT); d.set(e.slice(0, 0x12)); d.set(e.slice(0x12), 0x14); if (e[12] < 64) out.set(e[12], d); }
  return out;
}

// ================================================================== general settings (offsets from the start of the unit's own block) and the scale
export const GENERAL = 0x166, SCALE = 256;
/** [sub, offset, length] of what the editor reads and sets. */
export const GENERAL_PIECES = [[3, 8, 2], [6, 0x110, 8], [9, 0x15a, 4]];
export function generalParams() {
  const P = (key, group, label, offset, extra) => ({ key, group, label, offset, ...extra }), LOGIC = { options: list(['N.C.', 'N.O.']) }, DOES = { options: list(['Edit Perf. C.', 'Start/Stop', 'Perf +', 'Perf -']) };
  return [
    P('pitch', 'Tuning', 'Master pitch', 8, S(-63, 63)), P('scale', 'Tuning', 'Keyboard scale', 9, { options: list(SCALES) }),
    P('ch', 'MIDI', 'Midi common channel', 0x110, { options: CHANNELS, readOnly: true, help: 'Also the device number for SysEx. Change it on the unit, then set the device ID here' }), P('in', 'MIDI', 'Common in port', 0x111, { options: PORTS }), P('out', 'MIDI', 'Common out port', 0x112, { options: PORTS }),
    P('merge', 'MIDI', 'Midi merge', 0x113, SWITCH), P('prog', 'MIDI', 'Midi extended prog. chg.', 0x115, SWITCH), P('clock', 'MIDI', 'Clock out', 0x116, SWITCH), P('lock', 'MIDI', 'Midi channel lock', 0x117, SWITCH),
    P('foot1', 'Footswitches', 'Footsw. 1 logic', 0x15a, LOGIC), P('foot1Does', 'Footswitches', 'Footsw. 1 control', 0x15c, DOES), P('foot2', 'Footswitches', 'Footsw. 2 logic', 0x15b, LOGIC), P('foot2Does', 'Footswitches', 'Footsw. 2 control', 0x15d, DOES),
  ];
}
export function initGeneral() { const d = new Uint8Array(GENERAL); d.set([1, 1, 1, 0, 0, 1, 1, 0], 0x110); d.set([1, 1, 0, 0], 0x15a); return d; }
/** The scale that plays now: a key (its semitone) and a fine tuning for each of 128 notes. */
export function scaleParams() {
  return upTo(128).flatMap((n) => [{ key: `n${n}.key`, section: `o${Math.floor(n / 12)}`, group: noteName(n), label: 'Coarse', offset: 2 * n, options: upTo(128).map((v) => [v, noteName(v)]) }, { key: `n${n}.fine`, section: `o${Math.floor(n / 12)}`, group: noteName(n), label: 'Fine', offset: 2 * n + 1, ...S(-63, 63) }]);
}
/** The same kit: without its name and the dates that the unit puts to the sounds. */
export const sameKit = (a, b) => a.every((v, i) => v === b[i] || i < KIT_HEAD || [0x10, 0x11, 0x12, 0x13].includes((i - KIT_HEAD) % KEY_SIZE) || [0x2a, 0x2b, 0x2c, 0x2d].includes((i - KIT_HEAD) % KEY_SIZE));
