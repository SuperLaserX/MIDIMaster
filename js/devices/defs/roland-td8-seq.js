// Roland TD-8: its 100 user patterns and 50 songs, as they travel over MIDI, and the groove model. From its own program, OS 1.10; docs/devices/roland-td8.md.
//
// One request (10 00 00 00) brings them all, then the end mark 11 7F 7F 7F. Each can be sent alone: its settings first (part 0), then its events.
//   pattern  96 bytes of settings, then events of 6 bytes, 17 in a message; 6 bytes travel as 7, their high bits first (bit 0: the first byte)
//   song     14 bytes of settings, then steps of 4 bytes [pattern, transpose + 24], 22 in a message; a step travels as 5, its high bits in bits 3-6
// The unit sends and stores 18 bytes of a song's settings: the last four are the name of the next song. So they go out as that song has them.
//
// An event: [ticks to the next one, note, 10h + part, velocity, gate high, gate low]; 192 ticks a quarter note. Instead of the note: 80h a rest, E6h a control
// change [.., 0, number, value], EBh pitch bend [.., 2, low, high], E5h a program change. The notes of the part KIT are the numbers of its 23 sounds.
import { bodyOf, message, D, PRESETS, upTo, putName, nameOf } from './roland-td8-model.js';

export const PATTERNS = 100, SONGS = 50, HEADER = 96, SONG_HEAD = 18, SONG_USED = 14, EVENT = 6, STEP = 4, MAX_STEPS = 99, PPQ = 192;
const PER = { pattern: 17 * EVENT, song: 22 * STEP };
/** Blocks for the events and steps of all patterns and songs, and what goes in one. */
export const BLOCKS = 354, EVENTS_A_BLOCK = 42, STEPS_A_BLOCK = 63;
const u16 = (d, a) => (d[a] << 8) | d[a + 1], put16 = (d, a, v) => { d[a] = (v >> 8) & 255; d[a + 1] = v & 255; };
const put32 = (d, a, v) => { put16(d, a, v >>> 16); put16(d, a + 2, v & 65535); };

// ---------------------------------------------------------------- messages
/** group bytes as group + 1: the high bits first, from bit `first` on. */
const packIn = (group, first) => (d) => { const out = []; for (let i = 0; i < d.length; i += group) { const p = [...d.slice(i, i + group)]; out.push(p.reduce((h, v, k) => h | ((v >> 7) << (first + k)), 0), ...p.map((v) => v & 127)); } return out; };
const unpackIn = (group, first) => (d) => { const out = []; for (let i = 0; i < d.length; i += group + 1) for (let k = 0; k < group && i + 1 + k < d.length; k++) out.push(d[i + 1 + k] | (((d[i] >> (first + k)) & 1) << 7)); return Uint8Array.from(out); };
export const pack = packIn(6, 0), unpack = unpackIn(6, 0), packSteps = packIn(4, 3), unpackSteps = unpackIn(4, 3);
const KINDS = { pattern: { at: 0x10, count: PATTERNS, head: HEADER, pack, unpack }, song: { at: 0x11, count: SONGS, head: SONG_HEAD, pack: packSteps, unpack: unpackSteps } };
export const requestAll = (dev) => message(dev, 0x11, [0x10, 0, 0, 0, 0, 0, 0, 0]);
/** The messages of a pattern or a song: { head, body } its settings and its events or steps. */
export function messages(kind, n, { head, body }, dev) {
  const K = KINDS[kind], out = [message(dev, 0x12, [K.at, n, 0, 0, ...pack(head)])];
  for (let i = 0; i < body.length; i += PER[kind]) { const part = i / PER[kind] + 1; out.push(message(dev, 0x12, [K.at, n, part >> 7, part & 127, ...K.pack(body.subarray(i, i + PER[kind]))])); }
  return out;
}
/** What a message holds: { kind, n, part, data }, { end: true } for the mark after the last one, else null. */
export function parse(raw) {
  const b = bodyOf(raw); if (!b || (b[0] !== 0x10 && b[0] !== 0x11)) return null;
  if (b[0] === 0x11 && b[1] === 127) return { end: true };
  const kind = b[0] === 0x10 ? 'pattern' : 'song', K = KINDS[kind], part = (b[2] << 7) | b[3]; if (b[1] >= K.count) return null;
  const data = (part ? K.unpack : unpack)(b.subarray(4));
  return part || data.length === K.head ? { kind, n: b[1], part, data } : null;
}
/** The patterns and songs of a list of messages: { pattern: Map, song: Map } of { head, body, whole: no part is missing }, and end: the mark came. */
export function gather(msgs) {
  const out = { pattern: new Map(), song: new Map(), end: false };
  for (const m of msgs) {
    const p = parse(Uint8Array.from(m)); if (!p) continue;
    if (p.end) { out.end = true; continue; }
    if (!p.part) { out[p.kind].set(p.n, { head: p.data, parts: [] }); continue; }
    const o = out[p.kind].get(p.n); if (o) o.parts[p.part - 1] = p.data;
  }
  for (const [kind, need] of [['pattern', (h) => ((h[0x18] << 24) | (h[0x19] << 16) | (h[0x1a] << 8) | h[0x1b]) >>> 0], ['song', null]]) for (const [n, o] of out[kind]) {
    const parts = upTo(o.parts.length).map((i) => o.parts[i] ?? []), body = Uint8Array.from(parts.flatMap((x) => [...x]));
    out[kind].set(n, { head: o.head, body, whole: parts.every((x) => x.length) && (!need || need(o.head) === body.length) });
  }
  return out;
}

// ---------------------------------------------------------------- patterns
/** Their parts as the unit numbers them: PART 1-4, PERC, KIT. */
export const PART_KEYS = ['part1', 'part2', 'part3', 'part4', 'perc', 'kit'];
const KIT = 5;
/** The 23 sounds of a kit in a pattern, with the notes the unit itself gives them. */
export const DRUMS = ['KICK 1', 'KICK 2', 'SNARE HEAD', 'SNARE RIM', 'TOM 1 HEAD', 'TOM 1 RIM', 'TOM 2 HEAD', 'TOM 2 RIM', 'TOM 3 HEAD', 'TOM 3 RIM', 'HI-HAT HEAD', 'HI-HAT RIM', 'CRASH 1 HEAD', 'CRASH 1 RIM', 'CRASH 2 HEAD', 'CRASH 2 RIM', 'RIDE HEAD', 'RIDE RIM', 'AUX 1', 'AUX 2', 'HI-HAT CLOSED HEAD', 'HI-HAT CLOSED RIM', 'HI-HAT PEDAL'];
export const DRUM_NOTES = [36, 35, 38, 40, 48, 50, 45, 47, 41, 43, 46, 26, 49, 55, 57, 52, 51, 53, 31, 32, 42, 22, 44];
export const PAD_CC = [['pedal', 4, 'Hi-hat pedal'], ['snare', 16, 'Snare position']];
/** The parts for the pattern page, the drums first. channels: of the parts, 16 is OFF. */
export const parts = (channels = [0, 1, 2, 3, 9, 9]) => [5, 4, 0, 1, 2, 3].map((i) => ({ key: PART_KEYS[i], label: ['PART 1', 'PART 2', 'PART 3', 'PART 4', 'PERC', 'KIT'][i], kind: i < 4 ? 'melodic' : 'drum', channel: Math.min(15, channels[i]), ...(i >= 4 ? { kit: PART_KEYS[i] } : {}) }));
/** Names of patterns and songs: the unit makes capitals of small letters and has no \ ^ ` { | } ~ in them. */
export const NAME_CHAR = (c) => c >= 32 && c <= 95 && c !== 92 && c !== 94;
export const seqName = (d, text) => putName(d, [...String(text).toUpperCase()].map((c) => (NAME_CHAR(c.charCodeAt(0)) ? c : ' ')).join(''));
export const barOf = (beats, type) => (768 * beats) >> type;
export const ticksOf = (body) => { let t = 0; for (let o = 0; o < body.length; o += EVENT) t += body[o]; return t; };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));

export function toModel({ head, body }, channels) {
  const events = [], beats = head[10] || 4, type = head[11] || 2;
  let tick = 0;
  for (let o = 0; o < body.length; o += EVENT) {
    const [dt, k, q, v, a, b] = body.subarray(o, o + EVENT), p = q & 15, part = PART_KEYS[p] ?? 'kit';
    if (k < 128 && p < 6 && v && v < 128 && (p !== KIT || k < DRUMS.length)) events.push({ part, tick, note: p === KIT ? DRUM_NOTES[k] : k, vel: v, gate: (a << 8) | b });
    else if (k === 0xe6 && p < 6 && !v && a < 128) events.push({ part, tick, ctl: (p === KIT && PAD_CC.find((c) => c[1] === a)?.[0]) || a, value: b });
    else if (k === 0xeb && p < 6 && v === 2) events.push({ part, tick, ctl: 'bend', value: a | (b << 7) });
    else if (k !== 0x80) events.push({ part, tick, ctl: 'other', value: k, raw: [k, q, v, a, b] });
    tick += dt;
  }
  return { name: nameOf(head), ppq: PPQ, length: Math.max(1, head[9]) * barOf(beats, type), timeSig: [beats, 1 << type], tempo: u16(head, 12), parts: parts(channels), events };
}
/** The events of the model as the unit has them, filled with rests up to the length. */
export function toBody(p) {
  const list = p.events.filter((e) => e.tick < p.length).map((e, i) => [e, i]).sort((x, y) => x[0].tick - y[0].tick || x[1] - y[1]).map(([e]) => e), out = [];
  if (!list.length) return new Uint8Array(0);
  const rest = (n) => { for (; n > 0; n -= 255) out.push(Math.min(n, 255), 0x80, 0x14, 0, 0, 0); };
  rest(list[0].tick);
  list.forEach((e, i) => {
    const gap = (list[i + 1]?.tick ?? p.length) - e.tick, n = PART_KEYS.indexOf(e.part), q = 16 + n, v7 = clamp(e.value ?? 0, 0, 16383);
    let body;
    if (e.raw) body = e.raw;
    else if (e.ctl === 'bend') body = [0xeb, q, 2, v7 & 127, v7 >> 7];
    else if (e.ctl !== undefined) body = [0xe6, q, 0, PAD_CC.find((c) => c[0] === e.ctl)?.[1] ?? e.ctl & 127, clamp(e.value, 0, 127)];
    else {
      const note = n === KIT ? DRUM_NOTES.indexOf(e.note) : e.note, gate = clamp(e.gate ?? 1, 1, 65535);
      if (note < 0) throw new Error(`The part KIT has no sound for note ${e.note}.`);
      body = [note, q, clamp(e.vel ?? 100, 1, 127), gate >> 8, gate & 255];
    }
    out.push(Math.min(gap, 255), ...body); rest(gap - 255);
  });
  return Uint8Array.from(out);
}
/** The settings of pattern n with what the model says of them, and the sizes of its events. */
export function toHead(head, p, body, n) {
  const d = Uint8Array.from(head), type = clamp(Math.log2(p.timeSig[1]), 1, 4), beats = clamp(p.timeSig[0], 1, 13);
  d[9] = clamp(Math.ceil(p.length / barOf(beats, type)), 1, 99); d[10] = beats; d[11] = type;
  put16(d, 12, clamp(p.tempo, 20, 260)); put16(d, 0x12, PRESETS + n); put32(d, 0x14, ticksOf(body)); put32(d, 0x18, body.length);
  return d;
}
/** A pattern after its length or beats changed: its events cut or filled to fit. */
export function fit({ head, body }, n) {
  const p = toModel({ head, body }), b = !body.length || ticksOf(body) === p.length ? body : toBody(p);
  return { head: toHead(head, p, b, n), body: b };
}
/** A pattern as the page has it, over the one that was there. The unit counts whole measures: the last one is filled. */
export function fromModel(p, was, n) {
  const type = clamp(Math.log2(p.timeSig[1]), 1, 4), bar = barOf(clamp(p.timeSig[0], 1, 13), type), length = clamp(Math.ceil(p.length / bar), 1, 99) * bar, body = toBody({ ...p, length });
  return { head: toHead(was.head, { ...p, length }, body, n), body };
}
export function blankPattern(n) {
  const d = putName(new Uint8Array(HEADER), `USER-${PRESETS + n + 1}`);
  d.set([0, 1, 4, 2, 0, 120, 1, 0], 8); put16(d, 0x12, PRESETS + n); d[0x21] = 24; d[0x23] = 127;
  for (let p = 0; p < 5; p++) d.set([0, 24, 127, 15, 0, 0, 0, 2], 0x24 + 12 * p);
  return { head: d, body: new Uint8Array(0) };
}

// ---------------------------------------------------------------- songs
export const songTempo = (d) => u16(d, 10);
/** steps: [{ pattern, transpose }] */
export function songModel({ head, body }) {
  const steps = upTo(Math.floor(body.length / STEP)).map((i) => ({ pattern: u16(body, i * STEP), transpose: u16(body, i * STEP + 2) - 24 }));
  return { name: nameOf(head), steps, loop: u16(head, 8), tempo: u16(head, 10) };
}
/** A song as the page has it over the one that was there. measures(pattern): its length, for the song's own. */
export function songFrom(s, was, measures) {
  const head = Uint8Array.from(was.head), steps = s.steps.slice(0, MAX_STEPS), body = new Uint8Array(steps.length * STEP);
  steps.forEach((x, i) => { put16(body, i * STEP, clamp(x.pattern, 0, PRESETS + PATTERNS - 1)); put16(body, i * STEP + 2, clamp((x.transpose ?? 0) + 24, 0, 48)); });
  if (s.name != null && s.name !== nameOf(head)) seqName(head, s.name);
  put16(head, 8, s.loop ? 1 : 0); if (s.tempo) put16(head, 10, clamp(s.tempo, 20, 260));
  put16(head, 12, steps.reduce((n, x) => n + measures(x.pattern), 0));
  return { head, body };
}
export function blankSong(n) { const d = putName(new Uint8Array(SONG_HEAD), `SONG ${n + 1}`); d.fill(32, SONG_USED); put16(d, 8, 1); put16(d, 10, 120); put16(d, 12, D.MEASURES[0]); return { head: d, body: Uint8Array.from([0, 0, 0, 24]) }; }
/** Song settings as they go out: their last four bytes are the start of the next song's name. */
export const withNext = (song, next) => { const head = Uint8Array.from(song.head); if (next) head.set(next.head.subarray(0, SONG_HEAD - SONG_USED), SONG_USED); return { head, body: song.body }; };
export const blocksOf = (kind, body) => Math.ceil(body.length / (kind === 'pattern' ? EVENTS_A_BLOCK * EVENT : STEPS_A_BLOCK * STEP));

// ---------------------------------------------------------------- settings as parameters
const one = (key, label, offset, group, section, more) => ({ key, label, offset, group, section, ...more });
const PROGRAMS = upTo(128).map((p) => D.BACKING.filter((x) => x[0] === p));
const at = (p) => 0x24 + 12 * p;
const plus = (v) => (v > 0 ? `+${v}` : String(v)), ONOFF = [[0, 'OFF'], [1, 'ON']];
const PANS = upTo(31).map((v) => [v, v < 15 ? `L${15 - v}` : v > 15 ? `R${v - 15}` : 'CTR']);
const TONES = D.BACKING.map(([p, v, name], i) => [i, `${p + 1} ${name}`]);
const toneOf = (d, p) => { const o = at(p), i = D.BACKING.findIndex((x) => x[0] === d[o] && x[1] === d[o + 8]); return i < 0 ? D.BACKING.indexOf(PROGRAMS[d[o]]?.[0]) : i; };
const SETS = [...D.SETS.map((t, i) => [i, `${i + 1} ${t}`]), [10, 'USER 1'], [11, 'USER 2']];
export const PATTERN_PARAMS = [
  one('h9', 'Measures', 9, 'Pattern', 'pattern', { min: 1, max: 99, input: 'number' }),
  one('h10', 'Beats', 10, 'Pattern', 'pattern', { options: upTo(13).map((i) => [i + 1, String(i + 1)]) }),
  one('h11', 'Beat type', 11, 'Pattern', 'pattern', { options: [[1, '2'], [2, '4'], [3, '8'], [4, '16']] }),
  one('h12', 'Tempo', 12, 'Pattern', 'pattern', { size: 2, min: 20, max: 260, unit: 'BPM' }),
  one('h15', 'Play type', 15, 'Pattern', 'pattern', { options: [[0, 'LOOP'], [1, 'ONE SHOT'], [2, 'TAP']], help: 'TAP: each hit plays the next note of the pattern' }),
  one('h16', 'Quick play', 16, 'Pattern', 'pattern', { options: ONOFF, help: 'ON: it starts at its first note, without the rest before it' }),
  one('h17', 'Reset time', 17, 'Pattern', 'pattern', { min: 0, max: 80, format: (v) => (v ? `${(v / 10).toFixed(1)}s` : 'OFF'), help: 'With TAP: after this pause it starts at its first note again' }),
  one('h32', 'Tap exclusive', 32, 'Pattern', 'pattern', { options: ONOFF, help: 'With TAP: a hit stops the note before it' }),
  one('h33', 'Transpose', 33, 'Pattern', 'pattern', { min: 0, max: 48, format: (v) => plus(v - 24), parse: (t) => Number(t) + 24, help: 'Semitones, for the backing parts' }),
  one('h34', 'Pattern lock', 34, 'Pattern', 'pattern', { options: ONOFF, help: 'ON: the TD-8 does not change the pattern' }),
  one('h35', 'Kit level', 35, 'KIT', 'pattern', { min: 0, max: 127, help: 'The drum kit in this pattern' }),
  ...upTo(5).flatMap((p) => { const o = at(p), group = ['PART 1', 'PART 2', 'PART 3', 'PART 4', 'PERC'][p], x = (i, label, more) => one(`q${p}.${i}`, label, o + i, group, 'pattern', more); return [
    p < 4 ? x(0, 'Instrument', { options: TONES, control: 'list', get: (d) => toneOf(d, p), set: (d, i) => { const t = D.BACKING[i]; if (t) { d[o] = t[0]; d[o + 8] = t[1]; } } }) : x(0, 'Percussion set', { options: SETS }),
    x(2, 'Level', { min: 0, max: 127 }), x(3, 'Pan', { options: PANS }), x(4, 'Ambience send', { min: 0, max: 127 }),
    ...(p < 4 ? [x(7, 'Bend range', { min: 0, max: 24 })] : []),
  ]; }),
];
export const SONG_PARAMS = [
  one('g8', 'Play type', 8, 'Song', 'song', { size: 2, options: [[0, 'LOOP'], [1, 'ONE SHOT']] }),
  one('g10', 'Tempo', 10, 'Song', 'song', { size: 2, min: 20, max: 260, unit: 'BPM' }),
];
export const measuresOf = (pattern, patterns) => (pattern < PRESETS ? D.MEASURES[pattern] : patterns?.get(pattern - PRESETS)?.head[9] ?? 1);
