// Roland TD-8 (2000): its messages, its settings as parameters, first values. From its own program, OS 1.10 (names and tables: roland-td8-data.js, made by
// tools/roland/td/td8_extract.mjs); docs/devices/roland-td8.md. No DOM.
//
// F0 41 <device> 00 20 <11 request | 12 data> <address, 4 bytes> <size, 4 bytes | data> <sum> F7. Every setting has an address and is kept in the unit's
// memory at once: there is no edit buffer. An object is here the bytes of its addresses in their order; a value over 127 has four bytes of 4 bits.
//   00 bb pp xx  trigger bank bb, input pp       00 04-0A  setup      00 0B cc ss  chain cc, step ss
//   01 kk pp xx  kit kk: 00 the kit, 01-0C the inputs     04 ss nn xx  user percussion set ss, note nn
//   10 pp mm nn, 11 ss mm nn  user patterns and songs (roland-td8-seq.js)
// A request to 40 00 00 00, 41 kk 00 00 or 44 ss 00 00 is answered with all of it, under those addresses; the unit takes them back there too.
import * as D from './roland-td8-data.js';

export { D };
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const KITS = 64, CHAINS = 16, STEPS = 32, BANKS = 4, USER_SETS = 2, LOW = 0x12, HIGH = 0x60, OFF = 1023, PATTERN_OFF = 800, PRESETS = D.PATTERNS.length;
export const PADS = ['KICK 1', 'KICK 2', 'SNARE', 'TOM 1', 'TOM 2', 'TOM 3', 'HI-HAT', 'CRASH 1', 'CRASH 2', 'RIDE', 'AUX 1', 'AUX 2'];
export const hasRim = (pad) => pad >= 2 && pad <= 9;
export const COMMON = 0x19, PAD = 0x2b, PERC = 12, TRIG = 0x11, padAt = (p) => COMMON + p * PAD, percAt = (note) => (note - LOW) * PERC;
const HEAD = [0xf0, 0x41], MODEL = [0x00, 0x20];
/** The blocks of the setup: [address, bytes]. */
const SETUP = [[0x04, 1], [0x05, 1], [0x06, 16], [0x07, 78], [0x08, 12], [0x09, 9], [0x0a, 4]];
export const AT = Object.fromEntries(SETUP.map(([a], i) => [a, SETUP.slice(0, i).reduce((s, [, n]) => s + n, 0)]));
const total = SETUP.reduce((s, [, n]) => s + n, 0);
/** Each object: how many, its blocks [address bytes 2 and 3 of number n, place in the data, bytes]. */
export const OBJECTS = {
  setup: { count: 1, size: total, blocks: () => SETUP.map(([a, n]) => [[0, a, 0], AT[a], n]) },
  trig: { count: BANKS, size: 12 * TRIG, blocks: (n) => upTo(12).map((p) => [[0, n, p], p * TRIG, TRIG]) },
  chain: { count: CHAINS, size: STEPS, blocks: (n) => [[[0, 0x0b, n], 0, STEPS]] },
  kit: { count: KITS, size: COMMON + 12 * PAD, blocks: (n) => [[[1, n, 0], 0, COMMON], ...upTo(12).map((p) => [[1, n, p + 1], padAt(p), PAD])] },
  perc: { count: USER_SETS, size: (HIGH - LOW + 1) * PERC, blocks: (n) => upTo(HIGH - LOW + 1).map((k) => [[4, n, LOW + k], k * PERC, PERC]) },
};

// ---------------------------------------------------------------- messages
const sum = (body) => (128 - (body.reduce((a, v) => a + v, 0) & 127)) & 127;
export const message = (dev, cmd, body) => Uint8Array.from([...HEAD, dev & 31, ...MODEL, cmd, ...body, sum(body), 0xf7]);
const size = (n) => [0, 0, n >> 7, n & 127];
/** Asks for some bytes of an object that lie in one block. */
export const ask = (dev, key, n, at, count) => { const [a, from] = OBJECTS[key].blocks(n).find(([, f, len]) => at >= f && at + count <= f + len); return message(dev, 0x11, [...a, at - from, ...size(count)]); };
/** Asks for a whole object; 'all': the setup with every trigger bank and chain. */
export function request(dev, key, n = 0) {
  if (key === 'all') return message(dev, 0x11, [0x40, 0, 0, 0, 0, 0, 0, 0]);
  if (key === 'kit' || key === 'perc') return message(dev, 0x11, [key === 'kit' ? 0x41 : 0x44, n, 0, 0, 0, 0, 0, 0]);
  return OBJECTS[key].blocks(n).map(([a, , len]) => message(dev, 0x11, [...a, 0, ...size(len)]));
}
export const messages = (key, n, d, dev) => OBJECTS[key].blocks(n).map(([a, at, len]) => message(dev, 0x12, [...a, 0, ...d.subarray(at, at + len)]));
/** Whole values only: the first byte and the length of the setting at a place in the data. */
const WIDE = { kit: (at) => { if (at < COMMON) return [at, 1]; const o = (at - COMMON) % PAD, w = [0, 4, 9, 0x13, 0x17, 0x1c].find((x) => o >= x && o < x + 4); return w === undefined ? [at, 1] : [at - o + w, 4]; }, perc: (at) => { const w = Math.floor((at % PERC) / 4); return w < 2 ? [at - (at % 4), 4] : [at, 1]; }, setup: (at) => (at >= AT[0x0a] ? [AT[0x0a], 4] : [at, 1]) };
/** The messages that make object n of the unit from `was` into `d`: one for each block, from its first to its last setting that differs. */
export function changes(key, n, was, d, dev) {
  const wide = WIDE[key] ?? ((at) => [at, 1]), out = [];
  for (const [a, from, len] of OBJECTS[key].blocks(n)) {
    const diff = upTo(len).filter((i) => was[from + i] !== d[from + i]); if (!diff.length) continue;
    const lo = wide(from + diff[0])[0], [z, w] = wide(from + diff.at(-1));
    out.push(message(dev, 0x12, [...a, lo - from, ...d.subarray(lo, z + w)]));
  }
  return out;
}
export const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === MODEL[1] && (raw[5] === 0x11 || raw[5] === 0x12);
export const isRequest = (raw) => isOwn(raw) && raw[5] === 0x11;
/** The body of a sound data message (address and data), else null. */
export function bodyOf(raw) {
  if (!isOwn(raw) || raw[5] !== 0x12 || raw.length < 13 || raw[raw.length - 1] !== 0xf7) return null;
  const body = raw.subarray(6, raw.length - 2);
  return sum(body) === raw[raw.length - 2] ? body : null;
}
const place = new Map();
for (const [key, o] of Object.entries(OBJECTS)) for (const n of upTo(o.count)) for (const [a, at, len] of o.blocks(n)) place.set(a.join(), { key, n, at, len });
/** What a data message holds: { key, n, at, data }; null: another message, or a damaged one. */
export function parse(raw) {
  const b = bodyOf(raw); if (!b) return null;
  const p = place.get([b[0] >= 0x40 && b[0] < 0x50 ? b[0] - 0x40 : b[0], b[1], b[2]].join());
  return p && b[3] + b.length - 4 <= p.len ? { key: p.key, n: p.n, at: p.at + b[3], data: b.slice(4) } : null;
}
/** The objects in a list of messages: a Map 'key n' -> { key, n, data, whole }. */
export function gather(msgs) {
  const out = new Map();
  for (const m of msgs) {
    const p = parse(Uint8Array.from(m)); if (!p) continue;
    const id = `${p.key} ${p.n}`, o = out.get(id) ?? { key: p.key, n: p.n, data: new Uint8Array(OBJECTS[p.key].size), has: new Set() };
    o.data.set(p.data, p.at); p.data.forEach((_, i) => o.has.add(p.at + i)); o.whole = o.has.size === OBJECTS[p.key].size; out.set(id, o);
  }
  return out;
}

// ---------------------------------------------------------------- values
export const wide = (d, at) => (d[at] << 12) | (d[at + 1] << 8) | (d[at + 2] << 4) | d[at + 3];
export const putWide = (d, at, v) => { for (let i = 0; i < 4; i++) d[at + i] = (v >> (12 - 4 * i)) & 15; };
const NOTE = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
export const noteText = (v) => `${v} (${NOTE[v % 12]}${Math.floor(v / 12) - 1})`;
export const instName = (n) => (n >= OFF ? 'OFF' : D.INSTS[n] ?? '?').replace(/\s+/g, ' ');
export const instText = (n) => (n >= OFF ? 'OFF' : `${n + 1} ${instName(n)}`);
export const groupOf = (n) => (n >= OFF ? D.GROUPS.length : D.GROUPS.findLastIndex(([, first]) => first <= n));
const GROUP_LIST = [...D.GROUPS.map(([t], i) => [i, t]), [D.GROUPS.length, 'OFF']];
const INST_LISTS = GROUP_LIST.map(([g]) => (g === D.GROUPS.length ? [[OFF, 'OFF']] : upTo((D.GROUPS[g + 1]?.[1] ?? OFF) - D.GROUPS[g][1]).map((i) => { const n = D.GROUPS[g][1] + i; return [n, instText(n)]; })));
export const patternText = (n) => (n >= PATTERN_OFF ? 'OFF' : n < PRESETS ? `${n + 1} ${D.PATTERNS[n]}` : `${n + 1} User`);
export const PATTERN_LIST = upTo(PATTERN_OFF).map((n) => [n, patternText(n)]);
export const setText = (n) => (n < 10 ? `${n + 1} ${D.SETS[n]}` : `USER ${n - 9}`);
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const options = (text, first = 0) => text.split('|').map((t, i) => [first + i, t]);
const ONOFF = options('OFF|ON');
const centre = (min, max, c, step = 1) => ({ min, max, format: (v) => plus((v - c) * step), parse: (t) => Math.round(Number(t) / step) + c });
const from1 = (n) => ({ options: upTo(n).map((i) => [i, String(i + 1)]) });
const one = (key, label, offset, group, section, more) => ({ key, label, offset, group, section, ...more });
const PAN = [...upTo(15).map((i) => `L${15 - i}`), 'CTR', ...upTo(15).map((i) => `R${i + 1}`), 'RND', 'ALT'].map((t, i) => [i, t]);
const PAN_HELP = 'RND: another place at each hit. ALT: left and right in turn';

/** The four settings of an instrument that a kit's sound and a percussion note share: its group (chosen here only), number, pitch, decay. */
function voice(key, at, group, section, set, more = {}) {
  const inst = (d) => wide(d, at);
  return [
    one(`${key}.group`, 'Group', at, group, section, { size: 4, options: GROUP_LIST, get: (d) => groupOf(inst(d)), set: (d, g) => { if (groupOf(inst(d)) !== g) set(d, INST_LISTS[g][0][0]); }, relayout: true, role: 'filter', help: 'The kind of instrument. Another one starts with its first instrument', ...more }),
    one(`${key}.0`, 'Instrument', at, group, section, { nibbles: 4, size: 4, min: 0, max: OFF, format: instText, control: 'list', options: [], get: inst, set, relayout: true, dynamic: (d) => ({ options: INST_LISTS[groupOf(inst(d))] }), ...more }),
    one(`${key}.4`, 'Pitch', at + 4, group, section, { nibbles: 4, ...centre(0, 960, 480), help: 'The tuning of the head on a V-DRUM instrument' }),
    one(`${key}.8`, 'Decay', at + 8, group, section, centre(0, 62, 31)),
  ];
}

// ---------------------------------------------------------------- the kit
/** What the V-DRUM groups have beside pitch: shell depth, muffling. The other instruments have none of it. */
export const VEDIT = { 0: ['NORMAL|DEEP', 'OFF|TAPE 1|TAPE 2|BLANKET|WEIGHT'], 2: ['NORMAL|DEEP 1|DEEP 2|DEEP 3|DEEP 4', 'OFF|TAPE 1|TAPE 2|DOUGHNUTS 1|DOUGHNUTS 2'], 4: ['NORMAL|DEEP', 'OFF|TAPE 1|TAPE 2|FELT 1|FELT 2'] };
const VLISTS = Object.fromEntries(Object.entries(VEDIT).map(([g, l]) => [g, l.map((t) => options(t))]));
const vedit = (p, i) => (d) => { const l = VLISTS[groupOf(wide(d, padAt(p)))]?.[i]; return l ? { options: l } : { hidden: true }; };
/** Puts an instrument on the head or the rim. A shell depth the new kind does not have becomes its deepest. */
function setInst(at, pad) {
  return (d, n) => { putWide(d, at, n); const l = pad === null ? null : VEDIT[groupOf(n)]; if (l) d[padAt(pad) + 0x27] = Math.min(d[padAt(pad) + 0x27], l[0].split('|').length - 1); };
}
const SIDE = {
  9: ['Pad pattern', { nibbles: 4, control: 'list', options: [...PATTERN_LIST, [PATTERN_OFF, 'OFF']], min: 0, max: PATTERN_OFF, help: 'A hit plays this pattern' }],
  0x0d: ['Gate time', { min: 1, max: 80, format: (v) => `${(v / 10).toFixed(1)}s`, parse: (t) => Math.round(parseFloat(t) * 10), help: 'How long the note it sends lasts' }],
  0x0e: ['Note', { options: upTo(128).map((v) => [v, noteText(v)]), help: 'The note it sends and is played by' }],
  0x0f: ['Pattern velocity', { options: ONOFF, help: 'ON: a harder hit plays the pad pattern louder' }],
  0x10: ['Level', { min: 0, max: 127 }],
  0x11: ['Ambience send', { min: 0, max: 127 }],
  0x12: ['Pitch control', { options: ONOFF, help: 'ON: the hi-hat pedal bends the pitch, as far as the kit\'s Pedal pitch range' }],
};
export const sideGroup = (p, rim) => `${PADS[p]} ${rim ? 'rim' : hasRim(p) ? 'head' : 'sound'}`;
const padParams = upTo(12).flatMap((p) => {
  const at = padAt(p), section = `p${p}`, sides = hasRim(p) ? [0, 1] : [0];
  return [
    ...sides.flatMap((rim) => { const o = at + (rim ? 0x13 : 0), group = sideGroup(p, rim), key = `p${p}.${rim ? 'r' : 'h'}`; return [...voice(key, o, group, section, setInst(o, rim ? null : p)), ...Object.entries(SIDE).map(([i, [label, more]]) => one(`${key}.${i}`, label, o + Number(i), group, section, more))]; }),
    one(`p${p}.38`, 'Pan', at + 0x26, `${PADS[p]} pad`, section, { options: PAN, help: PAN_HELP }),
    one(`p${p}.39`, 'Shell depth', at + 0x27, `${PADS[p]} pad`, section, { min: 0, max: 4, control: 'list', dynamic: vedit(p, 0) }),
    one(`p${p}.40`, 'Head type', at + 0x28, `${PADS[p]} pad`, section, { options: options('CLEAR|COATED|PINSTRIPE'), dynamic: (d) => ({ hidden: !VEDIT[groupOf(wide(d, at))] }) }),
    one(`p${p}.41`, 'Muffling', at + 0x29, `${PADS[p]} pad`, section, { min: 0, max: 4, control: 'list', dynamic: vedit(p, 1) }),
    one(`p${p}.42`, 'Strainer', at + 0x2a, `${PADS[p]} pad`, section, { options: options('OFF|LOOSE|MEDIUM|TIGHT'), dynamic: (d) => ({ hidden: groupOf(wide(d, at)) !== 2 }) }),
  ];
});
const GAIN = { ...centre(0, 24, 12), unit: 'dB' };
export const KIT_PARAMS = [
  one('k21', 'Kit volume', 0x15, 'Kit', 'kit', { min: 0, max: 127 }),
  one('k19', 'Pedal hi-hat volume', 0x13, 'Kit', 'kit', { min: 0, max: 15, help: 'The sound of the pedal alone' }),
  one('k20', 'Pedal pitch range', 0x14, 'Kit', 'kit', { ...centre(0, 48, 24), help: 'How far the pedal bends the sounds that have Pitch control ON, in semitones' }),
  one('k18', 'Brush switch', 0x12, 'Kit', 'kit', { options: ONOFF, help: 'ON: for brushes on a mesh head' }),
  one('k16', 'Ambience', 0x10, 'Ambience', 'kit', { options: ONOFF }),
  one('k8', 'Room type', 0x08, 'Ambience', 'kit', { options: options('BEACH|LIVING|BATH|STUDIO|GARAGE|LOCKER|THEATER|CAVE|GYM|STADIUM') }),
  one('k11', 'Room size', 0x0b, 'Ambience', 'kit', { options: options('SMALL|MEDIUM|LARGE', 1) }),
  one('k10', 'Wall type', 0x0a, 'Ambience', 'kit', { options: options('WOOD|PLASTER|GLASS') }),
  one('k9', 'Ambience level', 0x09, 'Ambience', 'kit', { min: 0, max: 127 }),
  one('k22', 'Kit send', 0x16, 'Ambience', 'kit', { min: 0, max: 127, help: 'How much of all pads goes to the ambience' }),
  one('k23', 'Percussion send', 0x17, 'Ambience', 'kit', { min: 0, max: 127, help: 'How much of the percussion part goes to the ambience' }),
  one('k24', 'Backing send', 0x18, 'Ambience', 'kit', { min: 0, max: 127, help: 'How much of the backing instruments goes to the ambience' }),
  one('k17', 'Equalizer', 0x11, 'Equalizer', 'kit', { options: ONOFF }),
  one('k12', 'Low frequency', 0x0c, 'Equalizer', 'kit', { options: options('200Hz|400Hz') }),
  one('k13', 'Low gain', 0x0d, 'Equalizer', 'kit', GAIN),
  one('k14', 'High frequency', 0x0e, 'Equalizer', 'kit', { options: options('3kHz|6kHz') }),
  one('k15', 'High gain', 0x0f, 'Equalizer', 'kit', GAIN),
  ...padParams,
];
const KIT_KEYS = new Map(KIT_PARAMS.map((p) => [p.key, p]));
/** The sounds of a kit: a head and a rim in the order of the pads. */
export const SOUNDS = upTo(12).flatMap((p) => (hasRim(p) ? [{ pad: p, rim: 0 }, { pad: p, rim: 1 }] : [{ pad: p, rim: 0 }])).map((s) => ({ ...s, at: padAt(s.pad) + (s.rim ? 0x13 : 0), label: `${PADS[s.pad]}${hasRim(s.pad) ? (s.rim ? ' RIM' : ' HEAD') : ''}` }));
/** A setting of a sound by its byte ('group': its group); the pan, which both sides share, for the head. */
export const soundParam = (s, at) => { const { pad, rim } = SOUNDS[s] ?? {}; return pad === undefined ? null : KIT_KEYS.get(at === '38' ? (rim ? '' : `p${pad}.38`) : `p${pad}.${rim ? 'r' : 'h'}.${at}`) ?? null; };

// ---------------------------------------------------------------- percussion set
const NOTES = upTo(HIGH - LOW + 1).map((i) => LOW + i);
export const PERC_PARAMS = NOTES.flatMap((note) => {
  const at = percAt(note), key = `n${note}`, group = `Note ${noteText(note)}`, section = 'notes';
  return [
    ...voice(key, at, group, section, (d, n) => putWide(d, at, n)),
    one(`${key}.9`, 'Level', at + 9, group, section, { min: 0, max: 127 }),
    one(`${key}.10`, 'Pan', at + 10, group, section, { options: PAN, help: PAN_HELP }),
    one(`${key}.11`, 'Ambience send', at + 11, group, section, { min: 0, max: 127 }),
  ];
});
const PERC_KEYS = new Map(PERC_PARAMS.map((p) => [p.key, p]));
export const percParam = (note, at) => PERC_KEYS.get(`n${note}.${at}`) ?? null;

// ---------------------------------------------------------------- trigger bank
/** The trigger types in the order of the unit's list. */
const TYPES = { 0: 'PD5', 12: 'PD6', 1: 'PD7', 2: 'PD9', 3: '8A', 4: '8B', 5: '8RA', 6: '8RB', 7: '10A', 8: '10B', 9: '12A', 10: '12B', 13: 'KD7', 14: 'K8', 15: 'K12', 17: 'CY1', 21: 'CY2', 11: 'P1', 16: 'K1', 18: 'KIK', 19: 'SNR', 20: 'TOM' };
const TYPE_ORDER = [0, 12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 13, 14, 15, 17, 21, 11, 16, 18, 19, 20];
const CURVES = options('LINEAR|EXP1|EXP2|LOG1|LOG2|SPLINE|LOUD1|LOUD2'), CROSSTALK = options('OFF|20|25|30|35|40|45|50|55|60|65|70|75|80');
const TRIG_ROWS = [
  [1, 'Rim sensitivity', { options: options('OFF|1|2|3|4|5|6|7|8|9|10|11|12|13|14|15'), help: 'How easily the rim sounds' }], [2, 'Cross stick', { ...from1(16), help: 'From which force a rim shot is no cross stick' }],
  [3, 'Sensitivity', from1(16)], [4, 'Threshold', { options: upTo(16).map((v) => [v, String(v)]), help: 'Softer hits are ignored' }], [5, 'Velocity curve', { options: CURVES }],
  [6, 'Scan time', { min: 0, max: 40, format: (v) => `${(v / 10).toFixed(1)}ms`, parse: (t) => Math.round(parseFloat(t) * 10), help: 'How long the signal is measured' }],
  [7, 'Retrigger cancel', { ...from1(16), help: 'Against a second note while the head still moves' }], [8, 'Mask time', { options: upTo(17).map((v) => [v, `${4 * v}ms`]), help: 'No second hit in this time' }],
  [9, 'Crosstalk cancel', { options: CROSSTALK, help: 'Against notes from a hit on another pad of the same stand' }],
];
/** The types with a rim that is measured: only the snare input has it. */
export const RIM_TYPES = [5, 6, 9, 10, 19];
/** Chooses the trigger type of an input, with the values the unit sets with it; the crosstalk settings stay. */
export function setType(d, p, t) {
  const at = p * TRIG; if (d[at] === t) return;
  d[at] = t; D.TYPE_VALUES[t].forEach((v, i) => { if (i !== 8 && i !== 15) d[at + 1 + i] = v; });
}
export const TRIG_PARAMS = PADS.flatMap((name, p) => {
  const at = p * TRIG, section = `t${p}`, row = ([i, label, more], group, place = i) => one(`t${p}.${place}`, label, at + place, group, section, { ...more, ...(i < 3 ? { dynamic: (d) => ({ hidden: !RIM_TYPES.includes(d[at]) }) } : {}) });
  return [
    one(`t${p}.0`, 'Trigger type', at, name, section, { options: TYPE_ORDER.map((t) => [t, TYPES[t]]), min: 0, max: 21, set: (d, t) => setType(d, p, t), get: (d) => d[at], relayout: true, help: 'The pad connected here. Its type sets the values below' }),
    ...TRIG_ROWS.filter(([i]) => i > 2 || p === 2).map((r) => row(r, name)),
    ...TRIG_ROWS.filter(([i]) => i > 2).map((r) => row(r, `${name}: set with the type`, r[0] + 7)),
  ];
});

// ---------------------------------------------------------------- setup
export const PARTS = ['PART 1', 'PART 2', 'PART 3', 'PART 4', 'PERC', 'KIT'];
const CHANNELS = [...upTo(16).map((i) => [i, `CH ${i + 1}`]), [16, 'OFF']], PC = upTo(128).map((i) => [i, String(i + 1)]);
const MIDI = AT[6], PROG = AT[7], OUT = AT[8], FOOT = AT[9];
const TASKS = 'KIT# DEC|KIT# INC|SEQ# DEC|SEQ# INC';
const s = (at, label, section, group, more) => one(`s${at}`, label, at, group, section, more);
export const SETUP_PARAMS = [
  s(AT[4], 'Trigger bank', 'play', 'Playing', { options: options('BANK 1|BANK 2|BANK 3|BANK 4') }),
  s(AT[5], 'Head tension', 'play', 'Playing', { options: options('LOOSE|NORMAL|TIGHT'), help: 'Of the mesh head: the snare pad senses the place of a hit by it' }),
  s(AT[0x0a], 'Master tune', 'play', 'Playing', { nibbles: 4, min: 0, max: 509, format: (v) => `${((4153 + v) / 10).toFixed(1)}Hz`, parse: (t) => Math.round(parseFloat(t) * 10) - 4153 }),
  ...['1', '2', '3'].map((n, i) => s(FOOT + 6 + i, `Preview velocity ${n}`, 'play', 'Preview button', { min: 0, max: 127, help: 'The force of the PREVIEW button' })),
  s(FOOT, 'Foot switch', 'play', 'Switches', { options: options('KIT SELECT|SEQ SELECT|PLAY SELECT|ASSIGNABLE') }),
  ...['Switch 1', 'Switch 2'].map((n, i) => s(FOOT + 1 + i, n, 'play', 'Switches', { options: options(`${TASKS}|SEQ TOP|PLAY/STOP|SEQ BWD|SEQ FWD`), help: 'With Foot switch on ASSIGNABLE' })),
  s(FOOT + 3, 'Pad switch', 'play', 'Switches', { options: options('OFF|KIT SELECT|SEQ SELECT|ASSIGNABLE'), help: 'Pads on AUX 1 and AUX 2 as switches' }),
  ...['AUX 1', 'AUX 2'].map((n, i) => s(FOOT + 4 + i, n, 'play', 'Switches', { options: options(`OFF|${TASKS}`), help: 'With Pad switch on ASSIGNABLE' })),
  ...PADS.map((n, i) => s(OUT + i, n, 'out', 'Output of each pad', { options: options('MASTER|MASTER L|MASTER R|DIRECT|DIRECT L|DIRECT R|MASTER + DIRECT') })),
  ...PARTS.map((n, i) => s(MIDI + i, `Channel ${n}`, 'midi', 'MIDI channels', { options: CHANNELS })),
  ...[['Note chase', 'The display follows the pad you hit'], ['Local control', 'OFF: the pads only send MIDI'], ['Soft thru', 'MIDI IN goes on to MIDI OUT'], ['GM mode', 'Another device plays it as a General MIDI sound module'], ['Receive GM on', 'A GM System On message switches GM mode on']].map(([n, help], i) => s(MIDI + 6 + i, n, 'midi', 'MIDI', { options: ONOFF, help })),
  s(MIDI + 0x0b, 'Sync mode', 'midi', 'MIDI', { options: options('INT|EXT|REMOTE'), help: 'EXT: its sequencer follows MIDI clock' }),
  s(MIDI + 0x0c, 'Pedal data thin', 'midi', 'MIDI', { options: options('OFF|1|2'), help: 'Fewer messages from the hi-hat pedal' }),
  s(MIDI + 0x0d, 'Pedal CC', 'midi', 'MIDI', { options: options('OFF|MOD (1)|FOOT (4)|GEN1 (16)|GEN2 (17)'), help: 'The controller of the hi-hat pedal' }),
  s(MIDI + 0x0e, 'Zone CC', 'midi', 'MIDI', { options: options('OFF|MOD (1)|GEN1 (16)|GEN2 (17)'), help: 'The controller of the place of a snare hit' }),
  s(MIDI + 0x0f, 'CH10 priority', 'midi', 'MIDI', { options: options('KIT|PERC'), help: 'Which part plays a note both have, on one channel' }),
  s(PROG, 'Receive program change', 'pc', 'Program change', { options: ONOFF }),
  s(PROG + 1, 'Send program change', 'pc', 'Program change', { options: ONOFF }),
  ...upTo(KITS).map((i) => s(PROG + 2 + i, `Kit ${i + 1}`, 'pc', 'Program change of each kit', { options: PC })),
  ...upTo(12).map((i) => s(PROG + 2 + KITS + i, `Set ${setText(i)}`, 'pc', 'Program change of each percussion set', { options: PC })),
];
export const CHAIN_END = 64;
export const CHAIN_PARAMS = upTo(STEPS).map((i) => one(`c${i}`, `Step ${i + 1}`, i, 'Steps', 'steps', { control: 'list', options: [...upTo(KITS).map((k) => [k, String(k + 1)]), [CHAIN_END, 'END']] }));

// ---------------------------------------------------------------- names, first values
export const NAME_LENGTH = 8;
export const nameOf = (d) => String.fromCharCode(...d.subarray(0, NAME_LENGTH)).trimEnd();
export function putName(d, text) { for (let i = 0; i < NAME_LENGTH; i++) { const c = String(text).charCodeAt(i); d[i] = c >= 32 && c < 127 ? c : 32; } return d; }
/** The instruments a new kit starts with, by sound: the first of a fitting group. */
const FIRST = [0, 0, 129, 235, 324, 484, 324, 484, 324, 484, 560, 560, 598, 598, 598, 598, 634, 634, 679, 679];
export const PAD_NOTES = [36, 35, 38, 40, 48, 50, 45, 47, 41, 43, 46, 26, 49, 55, 57, 52, 51, 53, 31, 32];
function voiceAt(d, at, inst) { putWide(d, at, inst); putWide(d, at + 4, 480); d[at + 8] = 31; }
export function firstKit() {
  const d = putName(new Uint8Array(OBJECTS.kit.size), 'New Kit');
  d.set([3, 60, 1, 2, 0, 12, 0, 12, 1, 1, 0, 8, 24, 120, 127, 110, 110], 8);
  for (let p = 0; p < 12; p++) { const o = padAt(p); for (const side of [o, o + 0x13]) { voiceAt(d, side, OFF); if (hasRim(p) || side === o) putWide(d, side + 9, PATTERN_OFF); d[side + 0x0d] = 1; } d[o + 0x26] = 15; }
  SOUNDS.forEach((x, i) => { voiceAt(d, x.at, FIRST[i]); d[x.at + 0x0e] = PAD_NOTES[i]; d[x.at + 0x10] = 100; d[x.at + 0x11] = 40; });
  return d;
}
export function firstPerc() { const d = new Uint8Array(OBJECTS.perc.size); for (const n of NOTES) { const at = percAt(n); voiceAt(d, at, n >= 36 && n < 84 ? 679 + n - 36 : OFF); d.set([100, 15, 40], at + 9); } return d; }
/** Inputs with the pads of a first set: KD7, PD7, CY1. */
export function firstTrig() { const d = new Uint8Array(OBJECTS.trig.size).fill(255); PADS.forEach((_, p) => { setType(d, p, p < 2 ? 13 : p === 7 || p === 8 || p === 9 ? 17 : 1); d[p * TRIG + 9] = d[p * TRIG + 16] = 3; }); return d; }
export const firstChain = () => new Uint8Array(STEPS).fill(CHAIN_END);
export function firstSetup() {
  const d = new Uint8Array(total); d[AT[5]] = 1;
  d.set([0, 1, 2, 3, 9, 9, 1, 1, 0, 0, 1, 0, 1, 2, 2, 0], MIDI); d.set([1, 1, ...upTo(KITS), ...upTo(12)], PROG); d.set([0, 0, 1, 0, 0, 0, 32, 90, 127], FOOT); putWide(d, AT[0x0a], 247);
  return d;
}
