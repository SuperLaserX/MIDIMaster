// Technics SX-AX7, SX-AX5 and SX-AX3 (one program for the three): their kinds of data and the SysEx messages that carry them. Read from that
// program and checked by running it: docs/devices/technics-ax7.md, tests/technics-ax7-emu.test.js.
//
//   F0 50 20 00 mm tt 00 nn [pp] <each byte as 0l 1h, low half first> [7E] cs F7     mm the model, tt the kind, nn the part or group, pp the place
//   F0 50 7E <more bytes> [7E] cs F7                                                 goes on while the 7E stands before the checksum
//   F0 50 7A 00 mm F7  opens a dump, F0 50 7C 00 mm F7 ends it. There is no request. cs: the XOR of all bytes from 50 on is 0.

const upTo = (n) => Array.from({ length: n }, (_, i) => i), signed = (v) => (v > 0 ? `+${v}` : String(v)), listOf = (names) => names.map((n, i) => [i, n]);
const range = (a, b) => upTo(b - a + 1).map((i) => a + i);
export const KIND = { panel: 1, memories: 2, rhythm: 7, sequencer: 8, sound: 9 };
export const SOUND = 32, PANEL = 64, MEMORY = 16, MEMORIES = 4, RHYTHM = 544, STEPS = 32;
/** The three sound groups: the number in the message and the MIDI part that plays them. */
export const GROUPS = { solo: { id: 3, label: 'Solo', part: 0 }, poly: { id: 0, label: 'Poly', part: 1 }, bass: { id: 2, label: 'Bass', part: 3 } };
const SEQ = [[0, 64], [1, 4344], [2, 10040], [3, 4480], [4, 2688], [5, 1408]];
/** The AX3 has only some of the ten variations of each source: what it makes of the numbers 0 to 9, a row for each source (asked of its program). */
const BODY = ['1124488889', '0125557777', '0144457777', '1133477799', '0123444444', '0224466888', '2223466777', '0127777788', '0224477788', '0124455555', '0123444444', '2223499999', '0123999999', '0123555555', '0333556777', '0333557788'];
const ATTACK = ['0124455555', '0124455555', '0124455555', '0144466777', '0126666777', '0155557799', '0224466777', '0124455555', '0124466666', '0126666777', '0126666777', '2223466888', '0144488889', '0124455555', '0123444444', '0023444444'];
const AX3_VARIATIONS = [[2, 0, ATTACK], [4, 1, BODY], [7, 1, BODY]]; // [byte of the variation, byte of the source that chooses the row, rows]: its program takes the low body's source for both bodies
/** users: places for the user's sounds. codes: how the settings write a sound, in the order of its Program Change (user first). */
export const MODELS = {
  ax7: { key: 'ax7', id: 'technics-ax7', name: 'SX-AX7', byte: 0, users: { solo: 32, poly: 32, bass: 8 }, rhythms: 12, memories: true, codes: { solo: range(0, 0x2f), poly: range(0, 0x3f), bass: range(0, 15) }, sequencer: SEQ, map: '5a4b04001800000040008019c0190011c02a40270052800a805c8011006e80058073000a' },
  ax5: { key: 'ax5', id: 'technics-ax5', name: 'SX-AX5', byte: 1, users: { solo: 16, poly: 16, bass: 8 }, rhythms: 8, memories: true, codes: { solo: [...range(0, 15), ...range(0x20, 0x2f)], poly: [...range(0, 15), ...range(0x20, 0x3f)], bass: range(0, 15) }, sequencer: SEQ, map: '5a4b02001800000040008019c0190011c02a40270052800a805c8011006e80058073000a' },
  ax3: { key: 'ax3', id: 'technics-ax3', name: 'SX-AX3', byte: 2, users: { solo: 4, poly: 8, bass: 1 }, rhythms: 0, memories: false, codes: { solo: [...range(0, 3), ...range(0x10, 0x13), ...range(0x20, 0x23)], poly: [...range(0, 7), ...range(0x10, 0x17), ...range(0x20, 0x27)], bass: range(0, 3) }, sequencer: [[0, 64], [3, 3776], [5, 1152]], variations: AX3_VARIATIONS, map: '5a4b01001800000040008019c0190011c02a40270052800a805c8011006e80058073000a' },
};
export const sequencerSize = (md) => md.sequencer.reduce((s, [, n]) => s + n, 0);

// ------------------------------------------------------------------ messages
const MOST = 224; // half bytes in one message
const xor = (b) => b.reduce((s, x) => s ^ x, 0);
const close = (b) => [...b, xor(b.slice(1)), 0xf7];
function messages(head, d) {
  const n = Array.from(d).flatMap((x) => [x & 15, 16 | (x >> 4)]), out = [];
  for (let i = 0; i < n.length; i += MOST) out.push(close([0xf0, 0x50, ...(i ? [0x7e] : head), ...n.slice(i, i + MOST), ...(i + MOST < n.length ? [0x7e] : [])]));
  return out;
}
export const dumpStart = (md) => [0xf0, 0x50, 0x7a, 0, md.byte, 0xf7], dumpEnd = (md) => [0xf0, 0x50, 0x7c, 0, md.byte, 0xf7];
export const soundMessages = (md, group, n, d) => { const c = legalSound(d, md); c[31] = n; return messages([0x20, 0, md.byte, KIND.sound, 0, GROUPS[group].id, n], c); };
export const panelMessages = (md, d, show = -1) => { const c = legalPanel(d); if (show >= 0) c[0x30] = (c[0x30] & 0xe0) | (1 << show); return messages([0x20, 0, md.byte, KIND.panel, 0, 0], c); };
export const memoryMessages = (md, d) => { const c = legalMemories(d); return upTo(MEMORIES).flatMap((n) => messages([0x20, 0, md.byte, KIND.memories, 0, n], c.slice(MEMORY * n, MEMORY * n + MEMORY))); };
export const rhythmMessages = (md, n, d) => messages([0x20, 0, md.byte, KIND.rhythm, 0, n], legalRhythm(d));
export const sequencerMessages = (md, d) => { let at = 0; return md.sequencer.flatMap(([n, size]) => { const m = messages([0x20, 0, md.byte, KIND.sequencer, 0, n], d.slice(at, at + size)); at += size; return m; }); };

const whole = (raw) => { const n = raw?.length ?? 0; if (n < 7 || raw[0] !== 0xf0 || raw[1] !== 0x50 || raw[n - 1] !== 0xf7) return false; let c = 0; for (let i = 1; i < n - 1; i++) { if (raw[i] > 127) return false; c ^= raw[i]; } return c === 0; };
const isMark = (raw) => raw?.length === 6 && raw[0] === 0xf0 && raw[1] === 0x50 && (raw[2] === 0x7a || raw[2] === 0x7c) && raw[3] === 0 && raw[5] === 0xf7;
/** The size of what a first message opens, 0 when this model has no such part. */
function sizeOf(md, kind, n, place) {
  if (kind === KIND.sound) { const g = Object.keys(GROUPS).find((k) => GROUPS[k].id === n); return g && place < md.users[g] ? SOUND : 0; }
  if (kind === KIND.panel) return n === 0 ? PANEL : 0;
  if (kind === KIND.memories) return md.memories && n < MEMORIES ? MEMORY : 0;
  if (kind === KIND.rhythm) return n < md.rhythms ? RHYTHM : 0;
  return kind === KIND.sequencer ? md.sequencer.find(([p]) => p === n)?.[1] ?? 0 : 0;
}
/** A message of the model in parts: {mark}, {kind, n, place, size, half, more} for a first one, {half, more} for one that goes on; else null. */
export function parse(md, raw) {
  if (isMark(raw)) return raw[4] === md.byte ? { mark: raw[2] === 0x7a ? 'start' : 'end' } : null;
  if (!whole(raw)) return null; let at = 3, m = {};
  if (raw[2] === 0x20) {
    if (raw[3] !== 0 || raw[4] !== md.byte || raw[6] !== 0) return null;
    m = { kind: raw[5], n: raw[7], place: raw[5] === KIND.sound ? raw[8] : 0 }; at = m.kind === KIND.sound ? 9 : 8; m.size = sizeOf(md, m.kind, m.n, m.place); if (!m.size) return null;
  } else if (raw[2] !== 0x7e) return null;
  let to = raw.length - 2; const more = (to - at) % 2 === 1; if (more && raw[--to] !== 0x7e) return null; const half = Array.from(raw.slice(at, to));
  return half.length && half.length <= MOST && half.every((x, i) => x >> 4 === (i & 1)) ? { ...m, half, more } : null;
}
/** One of this family's messages, whatever its model. */
export const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x50 && ((raw[2] === 0x20 && raw[3] === 0 && raw[4] < 3) || isMark(raw) || (raw[2] === 0x7e && raw.length > 10 && raw[3] >> 4 === 0 && raw[4] >> 4 === 1));

/** Puts messages together. add(raw) returns 'part' while a block is not whole, its kind once it is, 'start' / 'end' for the ends of a dump, else null.
 *  Blocks fill in the order they were opened, so a list with all first messages in front of the others (a file sorted by model) is read too. */
export class Collector {
  constructor(md) { this.md = md; this.count = 0; this.ended = false; this.open = []; this.sounds = { solo: new Map(), poly: new Map(), bass: new Map() }; this.memories = new Map(); this.rhythms = new Map(); this.parts = new Map(); this.panel = null; }
  add(raw) {
    const m = parse(this.md, raw); if (!m) return null; if (m.mark) { this.ended = m.mark === 'end'; if (m.mark === 'start') this.open = []; return m.mark; }
    this.count++; let b = m;
    if (m.kind === undefined) { b = this.open[0]; if (!b) return null; b.half.push(...m.half); b.more = m.more; } else if (m.more) this.open.push(b);
    if (b.more) { if (b.half.length >= 2 * b.size) this.open = this.open.filter((x) => x !== b); return 'part'; }
    this.open = this.open.filter((x) => x !== b); if (b.half.length !== 2 * b.size) return null;
    return this.keep(b, Uint8Array.from({ length: b.size }, (_, i) => b.half[2 * i] | ((b.half[2 * i + 1] & 15) << 4)));
  }
  keep(b, d) {
    if (b.kind === KIND.sound) { const g = Object.keys(GROUPS).find((k) => GROUPS[k].id === b.n); this.sounds[g].set(b.place, legalSound(d)); return g; }
    if (b.kind === KIND.panel) { this.panel = legalPanel(d); return 'panel'; }
    if (b.kind === KIND.memories) { this.memories.set(b.n, d); return 'memories'; }
    if (b.kind === KIND.rhythm) { this.rhythms.set(b.n, legalRhythm(d)); return 'rhythm'; }
    this.parts.set(b.n, d); return 'sequencer';
  }
  /** The four panel memories as one block, once all came. */
  get allMemories() { return this.memories.size === MEMORIES ? legalMemories(upTo(MEMORIES).flatMap((n) => [...this.memories.get(n)])) : null; }
  get sequencer() { return this.md.sequencer.every(([n]) => this.parts.has(n)) ? Uint8Array.from(this.md.sequencer.flatMap(([n]) => [...this.parts.get(n)])) : null; }
}
export const collect = (md, msgs) => { const c = new Collector(md); for (const m of msgs || []) c.add(m); return c; };

// ------------------------------------------------------------------ how a value lies in the bytes
const OFF_ON = listOf(['Off', 'On']);
const byte = (offset, min, max, more = {}) => ({ offset, min, max, get: (d) => Math.max(min, Math.min(max, d[offset])), set: (d, v) => { d[offset] = v; }, ...more });
const pick = (offset, names, more = {}) => ({ offset, options: listOf(names), get: (d) => Math.min(names.length - 1, d[offset]), set: (d, v) => { d[offset] = v; }, ...more });
const field = (offset, shift, mask, more = {}) => ({ offset, min: 0, max: mask, get: (d) => (d[offset] >> shift) & mask, set: (d, v) => { d[offset] = (d[offset] & ~(mask << shift)) | (v << shift); }, ...more });
const bit = (offset, k, more = {}) => ({ ...field(offset, k, 1), min: undefined, max: undefined, options: OFF_ON, control: 'switch', ...more });
const atMost = (p, max) => { const { get } = p; return { ...p, max, get: (d) => Math.min(max, get(d)) }; };
/** Writes every setting's own value back, so that nothing out of range goes out. */
const legal = (d, size, params) => { const c = new Uint8Array(size); c.set(Array.from(d).slice(0, size)); for (const p of params) p.set(c, p.get(c)); return c; };

// ------------------------------------------------------------------ a sound
export const G = { attack: 'Attack source', low: 'Body low', high: 'Body high', lowEnv: 'Body low envelope', highEnv: 'Body high envelope', pitch: 'Pitch', level: 'Level', vibrato: 'Vibrato', tremolo: 'Tremolo' };
const SOURCES = upTo(16).map((i) => [i + 1, String(i + 1)]), INTERVALS = [-12, -7, -5, 0, 5, 7, 12, 17, 19, 24], OCTAVES = [-24, -12, 0, 12, 24];
export const semitones = { interval: INTERVALS, octave: OCTAVES };
const source = (offset, more = {}) => ({ offset, options: SOURCES, get: (d) => Math.max(1, Math.min(16, d[offset])), set: (d, v) => { d[offset] = v; }, ...more });
/** Envelope values lie 10 higher than the unit shows them. */
const stage = (offset) => ({ offset, min: 0, max: 9, get: (d) => Math.max(0, Math.min(9, d[offset] - 10)), set: (d, v) => { d[offset] = v + 10; } });
const nine = (offset, more) => byte(offset, 0, 9, more), semis = (offset, list, more) => pick(offset, list.map((v) => `${signed(v)}`), { help: 'Semitones', ...more });
const env = (k, group, at) => ['Attack', 'Decay', 'Sustain', 'Release'].map((label, i) => ({ key: `${k}${label}`, label, group, ...stage(at + i) }));
const part = (k, group, at) => [
  { key: `${k}Source`, label: 'Source', group, ...source(at[0]) }, { key: `${k}Variation`, label: 'Variation', group, ...nine(at[1]) },
  { key: `${k}Level`, label: 'Level', group, ...nine(at[2], { control: 'fader', help: '0 is off' }) },
];
export const SOUND_PARAMS = [
  ...part('attack', G.attack, [0, 2, 3]), ...part('low', G.low, [1, 4, 5]), ...part('high', G.high, [6, 7, 8]), ...env('low', G.lowEnv, 9), ...env('high', G.highEnv, 13),
  { key: 'octave', label: 'Octave', group: G.pitch, ...semis(30, OCTAVES) }, { key: 'interval', label: 'High body', group: G.pitch, ...semis(27, INTERVALS, { help: 'Semitones from the low body to the high body' }) },
  { key: 'detune', label: 'Detune', group: G.pitch, ...nine(26) }, { key: 'pitchEnv', label: 'Pitch envelope', group: G.pitch, ...pick(25, ['Off', ...range(1, 9).map(String)]) },
  { key: 'level', label: 'Level', group: G.level, ...nine(29, { control: 'fader' }) }, { key: 'velocity', label: 'Velocity curve', group: G.level, ...pick(28, range(0, 9).map(String)) },
  { key: 'vibType', label: 'Type', group: G.vibrato, ...pick(17, ['Off', ...range(1, 9).map(String)]) }, ...['Depth', 'Speed', 'Delay'].map((label, i) => ({ key: `vib${label}`, label, group: G.vibrato, ...nine(18 + i) })),
  { key: 'tremType', label: 'Type', group: G.tremolo, ...pick(21, ['Off', ...range(1, 8).map(String)]) }, ...['Depth', 'Speed', 'Delay'].map((label, i) => ({ key: `trem${label}`, label, group: G.tremolo, ...nine(22 + i) })),
];
/** Only the Poly part acts on the tremolo. */
export const soundParams = (md, group) => SOUND_PARAMS.filter((p) => group === 'poly' || p.group !== G.tremolo).map((p) => {
  const v = md.variations?.find(([at]) => at === p.offset); if (!v) return p; const row = (d) => v[2][Math.max(1, Math.min(16, d[v[1]])) - 1];
  return { ...p, min: undefined, max: undefined, options: range(0, 9).map((n) => [n, String(n)]), get: (d) => Number(row(d)[p.get(d)]), dynamic: (d) => ({ options: [...new Set(row(d))].map((n) => [Number(n), n]) }), help: 'The AX3 has up to five of the ten variations' };
});
export const SOUND_LAYOUT = Object.values(G);
/** Every value in its range; with a model, a variation that it has. */
export const legalSound = (d, md = null) => { const c = legal(d, SOUND, SOUND_PARAMS); for (const [at, source, rows] of md?.variations ?? []) c[at] = Number(rows[c[source] - 1][c[at]]); return c; };
/** Our own start: the first sources, an even envelope, no movement. */
export function initSound() {
  const d = new Uint8Array(SOUND), put = (k, v) => SOUND_PARAMS.find((p) => p.key === k).set(d, v);
  for (const [k, v] of Object.entries({ attackSource: 1, lowSource: 1, highSource: 1, attackLevel: 7, lowLevel: 8, lowSustain: 9, highSustain: 9, lowDecay: 5, highDecay: 5, lowRelease: 3, highRelease: 3, octave: 2, interval: 3, level: 8 })) put(k, v);
  return legalSound(d);
}

// ------------------------------------------------------------------ the panel, and the four panel memories
export const PARTS = ['Solo', 'Poly', 'Accomp', 'Bass', 'Drums'];
export const REVERBS = ['Echo', 'Room', 'Hall 1', 'Hall 2'];
/** The sound numbers of a part in the settings: [[code, 'User 1'], ...]. */
export const soundCodes = (md, part) => { const g = part === 'accomp' ? 'poly' : part, n = md.users[g]; return md.codes[g].map((c, i) => [c, i < n ? `User ${i + 1}` : `Preset ${i - n + 1}`]); };
const RHYTHM_CODES = upTo(20).map((i) => ((i / 5) << 4) | (i % 5));
/** The rhythm: a preset in one byte, or a user rhythm (bit 7) whose number stands in another. As one list: 0-19 presets, 20 and up the user's. */
const rhythmPick = (md, at, user) => ({
  offset: at, options: [...upTo(20).map((i) => [i, `Preset ${i + 1}`]), ...upTo(md.rhythms).map((i) => [20 + i, `User ${i + 1}`])],
  get: (d) => (d[at] & 0x80 && md.rhythms ? 20 + Math.min(md.rhythms - 1, d[user]) : Math.max(0, RHYTHM_CODES.indexOf(d[at] & 0x37))),
  set: (d, v) => { if (v >= 20) { d[at] |= 0x80; d[user] = v - 20; } else d[at] = (d[at] & 0x48) | RHYTHM_CODES[v]; },
});
const PANEL_AT = { split: 0x0a, chord: 0x0c, rhythm: 0x0d, user: 0x10, transpose: 0x14, reverb: 0x15 }, MEMORY_AT = { split: 10, chord: 11, rhythm: 12, user: 13, transpose: 14, reverb: 15 };
/** The accompaniment: one bit a variation (the program takes the second for every other pattern of bits). */
const VARIATIONS = [[0x10, '1'], [0x20, '2'], [0x40, '3'], [0x80, '4']];
/** The tempo is a place in the timer table of the program: 126 steps of 1.6 beats a minute. Only even numbers: an odd one runs at another tempo. */
const TEMPOS = upTo(126).map((i) => [2 * i, (40 + 1.6 * i).toFixed(1)]);
function playParams(md, base, at, k, group) {
  const o = (x) => base + x, sound = (key, label, x) => { const options = soundCodes(md, key), codes = options.map(([c]) => c); return { key: `${k}${key}Sound`, label: `${label} sound`, group: group ?? label, offset: o(x), options, get: (d) => (codes.includes(d[o(x)]) ? d[o(x)] : codes[0]), set: (d, v) => { if (codes.includes(v) && (codes.includes(d[o(x)]) || v !== codes[0])) d[o(x)] = v; } }; };
  const flags = (key, label, x, list) => [
    { key: `${k}${key}Volume`, label: group ? `${label} volume` : 'Volume', group: group ?? label, ...atMost(field(o(x), 0, 15), 9), control: 'fader' },
    ...list.map(([name, b]) => ({ key: `${k}${key}${name}`, label: group ? `${label} ${name.toLowerCase()}` : name, group: group ?? label, ...bit(o(x), b) })),
  ];
  const play = group ?? 'Play';
  return [
    sound('solo', 'Solo', 0), ...flags('solo', 'Solo', 1, [['Chorus', 7], ['Sustain', 6], ['Portamento', 4]]), sound('poly', 'Poly', 2), ...flags('poly', 'Poly', 3, [['Chorus', 7], ['Sustain', 6], ['Portamento', 4]]),
    sound('accomp', 'Accomp', 4), ...flags('accomp', 'Accomp', 5, [['Chorus', 7], ['Sustain', 6]]), sound('bass', 'Bass', 6), ...flags('bass', 'Bass', 7, [['Sustain', 6]]), ...flags('drums', 'Drums', 8, []),
    { key: `${k}rhythm`, label: 'Rhythm', group: play, ...rhythmPick(md, o(at.rhythm), o(at.user)) },
    ...[['Solo', 7], ['Poly', 6], ['Accomp', 5], ['Bass', 4]].map(([label, b]) => ({ key: `${k}keys${label}`, label: `Keyboard: ${label}`, group: play, ...bit(o(9), b), help: 'The keyboard plays this part. The unit corrects a combination that it does not have.' })),
    { key: `${k}split`, label: 'Split point', group: play, ...field(o(at.split), 0, 3), options: [[0, 'No split'], [1, 'G3'], [2, 'C4'], [3, 'G4']], help: 'The first key of the right hand' },
    { key: `${k}chordMode`, label: 'Chord mode', group: play, ...field(o(at.chord), 0, 3), options: listOf(['Off', 'One finger', 'Fingered']), get: (d) => Math.min(2, d[o(at.chord)] & 3), help: 'Off: only a full chord counts. One finger: the highest key is the root, a lower key changes the chord' },
    { key: `${k}chordMemory`, label: 'Chord memory', group: play, ...bit(o(at.chord), 2), help: 'The accompaniment goes on after you release the keys' },
    { key: `${k}rhythmVariation`, label: 'Rhythm variation', group: play, offset: o(at.chord), options: VARIATIONS, get: (d) => (VARIATIONS.some(([v]) => v === (d[o(at.chord)] & 0xf0)) ? d[o(at.chord)] & 0xf0 : 0x20), set: (d, v) => { d[o(at.chord)] = (d[o(at.chord)] & 15) | v; }, help: 'Each preset rhythm has four patterns. User rhythms have one' },
    { key: `${k}transpose`, label: 'Transpose', group: play, offset: o(at.transpose), min: -5, max: 6, format: signed, help: 'Semitones', get: (d) => Math.max(-5, Math.min(6, (d[o(at.transpose)] << 24) >> 24)), set: (d, v) => { d[o(at.transpose)] = v & 255; } },
    { key: `${k}reverb`, label: 'Reverb', group: play, ...field(o(at.reverb), 0, 3), options: listOf(REVERBS) }, { key: `${k}reverbDepth`, label: 'Reverb depth', group: play, ...field(o(at.reverb), 4, 3) },
  ];
}
const FOOT = [[1, 'Sustain'], [2, 'Portamento'], [4, 'Rhythm function 1'], [8, 'Rhythm start / stop'], [16, 'Rhythm function 2']];
const choose = (offset, options) => { const codes = options.map(([c]) => c); return { offset, options, get: (d) => (codes.includes(d[offset]) ? d[offset] : codes[0]), set: (d, v) => { d[offset] = v; } }; };
const PART_AT = [0x18, 0x1b, 0x1e, 0x21, 0x24], CHANNELS = upTo(15).map((i) => [i, String(i + 1)]);
export const channelOf = (d, part) => d[PART_AT[part]] & 15;
/** Each part keeps a channel of its own, as on the unit: the part that had the channel takes the one that is given up. Channel 16 is the unit's own. */
function putChannel(d, part, v) {
  const was = channelOf(d, part); for (const i of upTo(5)) if (i !== part && channelOf(d, i) === v) d[PART_AT[i]] = (d[PART_AT[i]] & 0xf0) | was; d[PART_AT[part]] = (d[PART_AT[part]] & 0xf0) | v;
}
/** The function mode writes back the channel of the part that it shows, as it was when that mode was opened. So the block shows a part whose
 *  channel did not change: seen, the channels of each part so far ([Set, ...]). Returns the part, or -1 when all of them changed. */
export const steadyPart = (d, seen) => upTo(5).findIndex((p) => [...seen[p]].every((c) => c === channelOf(d, p)));
const PART_OCTAVES = [[0xc0, '-24'], [0xe0, '-12'], [0, '0'], [0x20, '+12'], [0x40, '+24']];
const midiPart = (i) => {
  const a = PART_AT[i], group = `MIDI: ${PARTS[i]}`, k = `midi${PARTS[i]}`;
  return [
    { key: `${k}Channel`, label: 'Channel', group, offset: a, options: CHANNELS, get: (d) => Math.min(14, channelOf(d, i)), set: (d, v) => putChannel(d, i, v), help: 'Each part has a channel of its own: the parts change places.' },
    { key: `${k}Mode`, label: 'Mode', group, ...field(a + 1, 0, 3), options: listOf(['Send and receive', 'Receive only', 'Send only', 'Send only (2)']) },
    { key: `${k}Pc`, label: 'Program Change', group, ...bit(a + 1, 7) }, ...(i < 3 ? [{ key: `${k}Chorus`, label: 'Chorus (CC 93)', group, ...bit(a + 1, 6) }] : []), ...(i < 4 ? [{ key: `${k}Sustain`, label: 'Sustain (CC 64)', group, ...bit(a + 1, 5) }] : []),
    ...(i < 4 ? [
      { key: `${k}Octave`, label: 'Octave', group, offset: a, options: PART_OCTAVES, help: 'Semitones', get: (d) => (PART_OCTAVES.some(([c]) => c === (d[a] & 0xe0)) ? d[a] & 0xe0 : 0), set: (d, v) => { d[a] = (d[a] & 31) | v; } },
      { key: `${k}Bend`, label: 'Bend range', group, ...atMost(field(a + 2, 0, 15), 12), help: 'Semitones' },
      ...(i < 2 ? [{ key: `${k}Portamento`, label: 'Portamento time', group, ...atMost(field(a + 2, 4, 15), 9) }] : []),
    ] : []),
  ];
};
const M = 'MIDI in and out', PEDALS = 'Pedals', UNIT = 'Memory';
export function panelParams(md) {
  return [
    ...playParams(md, 0, PANEL_AT, ''),
    { key: 'tempo', label: 'Tempo', group: 'Play', offset: 0x13, options: TEMPOS, get: (d) => (d[0x13] > 250 ? 70 : d[0x13] & 0xfe), set: (d, v) => { d[0x13] = v; }, help: 'Beats a minute' },
    { key: 'synchroStart', label: 'Synchro start', group: 'Play', ...bit(0x0e, 1), help: 'The first key of a chord starts the rhythm' },
    { key: 'accompOnly', label: 'Accomp button', group: 'Play', ...bit(0x2c, 5), options: listOf(['Solo right, Accomp left', 'Accomp on all keys']), control: undefined, help: 'What the keyboard button for the accompaniment selects' }, ...upTo(5).flatMap(midiPart),
    { key: 'receive', label: 'Notes received', group: M, ...field(0x27, 0, 3), options: [[1, 'Poly channel plays the keyboard'], [2, 'Each channel plays its part']], get: (d) => ((d[0x27] & 3) === 2 ? 2 : 1) },
    { key: 'pcMemories', label: 'Program Change on the Poly channel', group: M, ...bit(0x27, 7), options: listOf(['Poly sounds', 'Panel memories']), control: undefined },
    { key: 'notesOnly', label: 'Notes only', group: M, ...bit(0x27, 3), help: 'No Program Change, controllers and pitch bend' }, { key: 'velocity', label: 'Velocity', group: M, ...bit(0x26, 3), help: 'Off: each note has the velocity 64' },
    { key: 'bend', label: 'Pitch bend', group: M, ...bit(0x26, 7) }, { key: 'modulation', label: 'Modulation', group: M, ...bit(0x26, 6) }, { key: 'partVolume', label: 'Part volume (CC 7)', group: M, ...bit(0x26, 4) },
    { key: 'totalVolume', label: 'Total volume (channel 16)', group: M, ...bit(0x26, 5), help: 'CC 7 and CC 11 on channel 16' }, { key: 'portamentoCc', label: 'Portamento (CC 65)', group: M, ...bit(0x28, 1) },
    { key: 'clock', label: 'Clock', group: M, ...bit(0x26, 1), options: listOf(['Internal', 'MIDI']), control: undefined }, { key: 'startStop', label: 'Start / Stop', group: M, ...bit(0x26, 2) }, { key: 'songSelect', label: 'Song Select', group: M, ...bit(0x26, 0) },
    { key: 'composerOut', label: 'Accomp and bass sent as', group: M, ...bit(0x27, 4), options: listOf(['Keys', 'Notes of the composer']), control: undefined }, { key: 'transposeOut', label: 'Transpose notes sent', group: M, ...bit(0x27, 5) },
    { key: 'foot1', label: md.memories ? 'Foot switch 1' : 'Foot switch', group: PEDALS, ...choose(0x16, FOOT) }, ...(md.memories ? [{ key: 'foot2', label: 'Foot switch 2', group: PEDALS, ...choose(0x17, FOOT) }] : []),
    { key: 'pedalChannel', label: 'Pedal channel', group: PEDALS, ...field(0x2e, 0, 15), options: upTo(16).map((i) => [i, String(i + 1)]) },
    { key: 'pedalCc', label: 'Pedal controller', group: PEDALS, offset: 0x31, control: 'cc', options: [...range(0, 31), ...range(64, 95)].map((v) => [v, `CC ${v}`]), get: (d) => (d[0x31] < 32 || (d[0x31] >= 64 && d[0x31] < 96) ? d[0x31] : 0), set: (d, v) => { d[0x31] = v > 31 && v < 64 ? 64 : v; } },
    ...(md.memories ? [{ key: 'recallAll', label: 'Panel memories recall', group: UNIT, ...bit(0x2f, 7), options: listOf(['Sounds only', 'All settings']), control: undefined }] : []),
  ];
}
export const PANEL_LAYOUT = [...PARTS, 'Play', M, ...PARTS.map((p) => `MIDI: ${p}`), PEDALS, UNIT];
const PANEL_RANGES = panelParams(MODELS.ax7).filter((p) => !/Sound$|^rhythm$|Channel$|^foot/.test(p.key));
/** Four bits of the block are buttons and not settings: one restores the MIDI settings of the factory, three start a dump. They never go out.
 *  The bits that only say what the unit does now (open pages, the tracks that are on, a fill-in that runs) go out as 0. */
export function legalPanel(d) {
  const c = legal(d, PANEL, PANEL_RANGES); c[0x2d] &= 0xfe; c[0x2f] &= 0xf8; c[0x0a] &= 3; c[0x0b] = 0; c[0x0c] &= 0xf7; c[0x0e] &= 2; c[0x0f] = c[0x11] = c[0x12] = 0;
  const used = new Set(); for (const i of upTo(5)) { let v = channelOf(c, i); if (v > 14 || used.has(v)) v = upTo(15).find((x) => !used.has(x) && !upTo(5).some((j) => j > i && channelOf(c, j) === x)); used.add(v); c[PART_AT[i]] = (c[PART_AT[i]] & 0xf0) | v; }
  return c;
}
const HEX = (s) => Uint8Array.from(s.match(/../g).map((x) => parseInt(x, 16)));
/** The settings as the unit starts. */
export const initPanel = (md) => legalPanel(HEX(`2109${md.memories ? 32 : 21}0921060${md.users.bass > 1 ? 9 : 2}070940020080020000000000460022010${md.memories ? 8 : 0}03e07200e07204e00202${md.memories ? 'a' : 'e'}0020e80cd01000000880844002041000000000000000000000000000000`));
export const memoryParams = (md) => upTo(MEMORIES).flatMap((n) => playParams(md, MEMORY * n, MEMORY_AT, `m${n + 1}`, `Panel memory ${n + 1}`));
export const MEMORY_LAYOUT = upTo(MEMORIES).map((n) => `Panel memory ${n + 1}`);
const MEMORY_RANGES = memoryParams(MODELS.ax7).filter((p) => !/Sound$|rhythm$/.test(p.key));
export const legalMemories = (d) => legal(d, MEMORY * MEMORIES, MEMORY_RANGES);
export const initMemories = () => legalMemories(upTo(MEMORIES).flatMap((n) => [...HEX('21092109210609070940022000000022')].map((x, i) => (i === 9 ? x | (n + 1) : x))));

// ------------------------------------------------------------------ a rhythm of the composer: 8 beats of 4 steps, 4 drum tracks, 3 chord tracks, bass
export const TRACKS = [...upTo(4).map((i) => ({ key: `d${i + 1}`, label: `Drums ${i + 1}`, at: 64 * i, drums: true })), ...upTo(3).map((i) => ({ key: `c${i + 1}`, label: `Chord ${i + 1}`, at: 0x100 + 64 * i })), { key: 'b', label: 'Bass', at: 0x1c0 }];
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (n) => `${NAMES[n % 12]}${Math.floor(n / 12) - 1}`, NOTES = upTo(128).map((n) => [n, n ? noteName(n) : 'Rest']);
export const GATES = ['Short', 'Short (1)', 'Medium', 'Full'];
/** A new note gets a level and a length, a rest none, as the unit writes them. */
const stepNote = (t, s) => ({ offset: t.at + s, options: NOTES, get: (d) => d[t.at + s] & 127, set: (d, v) => { const o = t.at + s, was = d[o]; d[o] = v ? 0x80 | v : 0; if (!v) d[o + 32] = 0; else if (!(was & 127) && !d[o + 32]) d[o + 32] = t.drums ? 8 : 0x28; } });
const lane = (t) => {
  const rest = (s) => (d) => ({ hidden: !(d[t.at + s] & 127) }), row = (name, make) => upTo(STEPS).map((s) => ({ key: `${t.key}.${name}${s + 1}`, label: `Step ${s + 1} ${name}`, group: t.label, ...make(s) }));
  return [
    ...row('Note', (s) => stepNote(t, s)), ...row('Level', (s) => ({ ...field(t.at + 32 + s, 0, 15), dynamic: rest(s) })),
    ...(t.drums ? row('Ring', (s) => ({ ...bit(t.at + 32 + s, 4), dynamic: rest(s) })) : row('Length', (s) => ({ ...field(t.at + 32 + s, 4, 3), options: listOf(GATES), control: undefined, dynamic: rest(s) }))),
  ];
};
const BEATS = (offset) => ({ offset, options: [[0, '4'], [3, '3'], [2, '2'], [1, '1']], get: (d) => (d[offset] >> 5) & 3, set: (d, v) => { d[offset] = (d[offset] & 0x9f) | (v << 5); } });
const RHYTHM_GROUP = 'Rhythm', RHYTHM_SOUNDS = 'Sounds';
export function rhythmParams(md) {
  const bass = soundCodes(md, 'bass'), chord = [...soundCodes(md, 'poly'), ...range(64, 127).map((v) => [v, `Rhythm sound ${v - 63}`])], codes = chord.map(([c]) => c);
  return [
    { key: 'beatsA', label: 'Beats in part 1', group: RHYTHM_GROUP, ...BEATS(0x200), help: 'Part 1 has the steps 1 to 16' }, { key: 'beatsB', label: 'Beats in part 2', group: RHYTHM_GROUP, ...BEATS(0x201), help: 'Part 2 has the steps 17 to 32' },
    { key: 'triplets', label: 'Triplets', group: RHYTHM_GROUP, ...bit(0x203, 0), help: 'Steps 1, 2 and 4 of each beat are then the triplet; step 3 is the half beat' },
    { key: 'chordSound', label: 'Chord sound', group: RHYTHM_SOUNDS, offset: 0x204, options: chord, get: (d) => (codes.includes(d[0x204]) ? d[0x204] : codes[0]), set: (d, v) => { d[0x204] = v; }, help: 'Some of the rhythm sounds are silent' },
    { key: 'chordChorus', label: 'Chord chorus', group: RHYTHM_SOUNDS, ...bit(0x208, 0) },
    { key: 'bassSound', label: 'Bass sound', group: RHYTHM_SOUNDS, ...choose(0x205, bass) }, ...TRACKS.flatMap(lane),
  ];
}
export const RHYTHM_LAYOUT = [RHYTHM_GROUP, RHYTHM_SOUNDS, ...TRACKS.map((t) => t.label)];
const steps = (t) => ({
  note: t.drums ? 'Each step is one hit: its drum note and level. Steps 1-16 are part 1 and 17-32 part 2, 4 steps a beat.' : 'Each step is one note of the pattern in the key of C; the chord you play moves it. Level 0 holds the note of the step before.',
  steps: { lanes: { Note: 'Note', Level: 'Level', Ring: 'Ring on', Length: 'Length' }, hints: { Level: t.drums ? '0 is silent' : '0 holds the step before', Ring: 'The unit lets the notes F4, F#4 and A5 ring on', Length: 'How long the note sounds in its step' }, short: { Note: ['-'], Length: ['S', 'S', 'M', 'F'] } },
});
export const RHYTHM_INFO = Object.fromEntries(TRACKS.map((t) => [t.label, steps(t)]));
/** The program reads any value here; what it holds stays as it is. */
export const legalRhythm = (d) => { const c = new Uint8Array(RHYTHM); c.set(Array.from(d).slice(0, RHYTHM)); return c; };
export function initRhythm() { const d = new Uint8Array(RHYTHM); d.set([0, 0, 0, 0, 0x20, 8, 255, 255, 0], 0x200); return d; }

// ------------------------------------------------------------------ the sequencer: a part with its settings, then a part a track (their events: technics-ax7-sequence.js)
export function sequencerParams(md) {
  const starts = md.sequencer.filter(([n]) => n).map(([n]) => ({ key: `starts${n}`, label: `${PARTS[n - 1]} starts the rhythm`, group: 'Start', ...bit(3 + n, 7), help: 'The rhythm starts with this track' }));
  let at = 0; return [... md.sequencer.map(([n, size]) => { const from = at; at += size; return { n, size, from }; }).filter((p) => p.n).map(({ n, size, from }) => ({
    key: `part${n}`, label: PARTS[n - 1], group: 'Recorded', offset: from, readOnly: true, min: 0, max: size, get: (d) => { let k = from + size; while (k > from && d[k - 1] === 1) k--; return k - from; }, set: () => {}, format: (v) => (v ? `${v} of ${size} bytes` : 'Empty'), help: 'Used memory',
  })), ...starts];
}
/** The first part holds from byte 16 on the model and where each part lies in its memory: always the same, and the program follows it, so no other goes out. */
const MAP_AT = 16;
export const isSequencer = (md, d) => d?.length === sequencerSize(md) && d[0] === 0x5a && d[1] === 0x5a && d[2] === 0x5a && HEX(md.map).every((x, i) => d[MAP_AT + i] === x);
export function initSequencer(md) { const d = new Uint8Array(sequencerSize(md)).fill(1); d.fill(0, 0, 64); d.set([0x5a, 0x5a, 0x5a, 1], 0); d.set(HEX(md.map), MAP_AT); return d; }
export { listOf, upTo };
