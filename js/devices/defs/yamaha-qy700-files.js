// Yamaha QY700 disk files: .Q7A (everything), .Q7S (a song), .Q7P (a style) and the tracks inside them.
// Layouts and event codes come from the v1.10 operating system: its own save, load and MIDI file routines run in the
// project's SH-1 interpreter. Bytes that are not understood are kept, so a file read and written back is the same file
// (tests/yamaha-qy700-files.test.js). No real disk has confirmed the formats yet.
//
// file  = { kind: 'all' | 'song' | 'style', settings?, songs: [song], styles: [style] }
// song  = { no, tracks: [Uint8Array x 36], setup: Uint8Array }     tracks 1-32, pattern, chord, tempo, meter
// style = { no, sections: [Uint8Array x 8], phrases: [Uint8Array x 99], setup: Uint8Array }

export const PPQ = 480;
export const BLOCK = 128;
export const MEMORY_BLOCKS = 3456;
export const SONGS = 20, STYLES = 64, SECTIONS = 8, USER_PHRASES = 99, TRACKS = 32;
export const SONG_SETUP = 0x1328, STYLE_SETUP = 0x990, SETTINGS = 112;
export const PATTERN_TRACK = 32, CHORD_TRACK = 33, TEMPO_TRACK = 34, METER_TRACK = 35;

const MAGIC = { all: 'YQ7ALL     V1.00', song: 'YQ7SNG     V1.00', style: 'YQ7PAT     V1.00', end: 'YQ7END     V1.00' };
const ascii = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
const w16 = (b, o) => (b[o] << 8) | b[o + 1];
const put16 = (b, o, v) => { b[o] = (v >> 8) & 255; b[o + 1] = v & 255; };
const pad = (n, to) => Math.ceil(n / to) * to;

// ---- Files --------------------------------------------------------------------------------------------------------

export const fileKind = (b) => ({ [MAGIC.all]: 'all', [MAGIC.song]: 'song', [MAGIC.style]: 'style' }[b.length >= 16 ? ascii(b, 0, 16) : ''] ?? null);

function readBlocks(b, at, counts) {
  let p = at;
  const parts = counts.map((n) => { const x = b.slice(p, p + n * BLOCK); p += n * BLOCK; return x; });
  return { parts, p };
}

function readSong(b, at) {
  const size = w16(b, at + 32 + 72);
  if (size !== SONG_SETUP) throw new Error('This song has a setup size the QY700 does not use.');
  const { parts, p } = readBlocks(b, at + 128, Array.from({ length: 36 }, (_, i) => w16(b, at + 32 + i * 2)));
  if (p + size > b.length) throw new Error('The file ends in the middle of a song.');
  return { song: { no: b[at + 16], tracks: parts, setup: b.slice(p, p + size) }, end: p + size };
}

function readStyle(b, at) {
  const size = w16(b, at + 48);
  if (size !== STYLE_SETUP) throw new Error('This style has a setup size the QY700 does not use.');
  const counts = Array.from({ length: 8 }, (_, i) => w16(b, at + 32 + i * 2));
  const users = Array.from({ length: USER_PHRASES }, (_, i) => w16(b, at + 50 + i * 2));
  const { parts, p } = readBlocks(b, at + 256, [...counts, ...users]);
  if (p + size > b.length) throw new Error('The file ends in the middle of a style.');
  return { style: { no: b[at + 16], sections: parts.slice(0, 8), phrases: parts.slice(8), setup: b.slice(p, p + size) }, end: p + size };
}

/** Read a .Q7A, .Q7S or .Q7P file. */
export function readFile(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const kind = fileKind(b);
  if (!kind) throw new Error('Not a QY700 file (.Q7A, .Q7S or .Q7P).');
  if (kind === 'song') return { kind, songs: [readSong(b, 0).song], styles: [] };
  if (kind === 'style') return { kind, songs: [], styles: [readStyle(b, 0).style] };
  const out = { kind, settings: b.slice(16, 16 + SETTINGS), songs: [], styles: [] };
  let at = 16 + SETTINGS;
  for (;;) {
    if (at + 16 > b.length) throw new Error('The file has no end mark: it is cut short.');
    const m = ascii(b, at, 16);
    if (m === MAGIC.end) return out;
    if (m === MAGIC.song) { const r = readSong(b, at); out.songs.push(r.song); at = pad(r.end, BLOCK); }
    else if (m === MAGIC.style) { const r = readStyle(b, at); out.styles.push(r.style); at = pad(r.end, BLOCK); }
    else throw new Error('Unknown data in the file.');
  }
}

const blocks = (t) => { const o = new Uint8Array(pad(t.length, BLOCK)); o.set(t); return o; };
const text = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));

function songRecord(s) {
  const head = new Uint8Array(128), tr = s.tracks.map(blocks);
  head.set(text(MAGIC.song)); head[16] = s.no;
  tr.forEach((t, i) => put16(head, 32 + i * 2, t.length / BLOCK));
  put16(head, 32 + 72, SONG_SETUP);
  return [head, ...tr, s.setup];
}
function styleRecord(s) {
  const head = new Uint8Array(256), se = s.sections.map(blocks), ph = s.phrases.map(blocks);
  head.set(text(MAGIC.style)); head[16] = s.no;
  se.forEach((t, i) => put16(head, 32 + i * 2, t.length / BLOCK));
  put16(head, 48, STYLE_SETUP);
  ph.forEach((t, i) => put16(head, 50 + i * 2, t.length / BLOCK));
  return [head, ...se, ...ph, s.setup];
}
function join(parts, to) {
  const n = parts.reduce((a, x) => a + x.length, 0);
  const o = new Uint8Array(pad(n, to)).fill(0xf8, n);
  let p = 0;
  for (const x of parts) { o.set(x, p); p += x.length; }
  return o;
}

/**
 * Write a file. `cluster` is what the unit fills the last part to: 512 bytes on a 1.44 MB disk, 1024 on a 720 KB one.
 * The kinds 'song' and 'style' hold one song or style.
 */
export function writeFile(f, { cluster = 512 } = {}) {
  if (f.kind === 'song') return join(songRecord(f.songs[0]), cluster);
  if (f.kind === 'style') return join(styleRecord(f.styles[0]), cluster);
  const byNo = (x) => [...x].sort((a, b) => a.no - b.no);
  const recs = [...byNo(f.songs).map(songRecord), ...byNo(f.styles).map(styleRecord)];
  return join([text(MAGIC.all), f.settings, ...recs.map((r) => join(r, BLOCK)), text(MAGIC.end)], cluster);
}

/** The memory blocks the songs and styles of a file take (the unit has 3456). */
export const blocksUsed = (f) => [...f.songs.flatMap((s) => s.tracks), ...f.styles.flatMap((s) => [...s.sections, ...s.phrases])]
  .reduce((n, t) => n + Math.ceil(t.length / BLOCK), 0);

// ---- Event tracks -------------------------------------------------------------------------------------------------
// F0 00 .. F2. 80-9F: rest of 0-31 ticks; A0-BF ll: 0-4095 ticks. Cg k v / Dh ll k v / Eh mm ll k v: a note with a 4,
// 11 or 18 bit gate. F3 RPN / NRPN, F5 tempo, F6..F7 SysEx, FA poly touch, FB controller, FC program, FD channel touch,
// FE pitch bend.

const LENGTHS = { 0xf0: 2, 0xf1: 1, 0xf2: 1, 0xf3: 6, 0xf4: 2, 0xf5: 3, 0xf7: 1, 0xf8: 1, 0xf9: 1, 0xfa: 3, 0xfb: 3, 0xfc: 5, 0xfd: 2, 0xfe: 3, 0xff: 1 };

/** The byte length of the event at `o` of a sequence or phrase track; 0 when it is not one. */
export function eventLength(b, o) {
  const c = b[o];
  if (!(c >= 0x80)) return 0;
  if (c < 0xf0) return [1, 1, 2, 2, 3, 4, 5][(c >> 4) - 8];
  if (c === 0xf6) { let n = 1; while (o + n < b.length && b[o + n] !== 0xf7) n++; return n + 1; }
  return LENGTHS[c];
}

/** Decode a sequence, tempo or phrase track: { events, length (ticks), size (bytes) }. */
export function readTrack(b, at = 0) {
  if (!b.length) return { events: [], length: 0, size: 0 };
  if (b[at] !== 0xf0) throw new Error('This is not a QY700 track.');
  const events = [];
  let o = at + 2, tick = 0;
  for (;;) {
    if (o >= b.length) throw new Error('This track has no end.');
    const c = b[o], n = eventLength(b, o), d = b.subarray(o + 1, o + n);
    if (!n) throw new Error(`Unknown data in a track at byte ${o}.`);
    if (c === 0xf2) return { events, length: tick, size: o + 1 - at };
    if (c < 0xa0) tick += c & 31;
    else if (c < 0xc0) tick += ((c & 31) << 7) | d[0];
    else if (c < 0xd0) events.push({ tick, note: d[0], vel: d[1], gate: c & 15 });
    else if (c < 0xe0) events.push({ tick, note: d[1], vel: d[2], gate: ((c & 15) << 7) | d[0] });
    else if (c < 0xf0) events.push({ tick, note: d[2], vel: d[3], gate: ((c & 15) << 14) | (d[0] << 7) | d[1] });
    else if (c === 0xf3) events.push({ tick, param: d[0] & 0x1f ? 'nrpn' : 'rpn', flags: d[0], lsb: d[1], msb: d[2], dataLsb: d[3], dataMsb: d[4] });
    else if (c === 0xf5) events.push({ tick, tempo: (d[0] | (d[1] << 7)) / 10 });
    else if (c === 0xf6) events.push({ tick, sysex: [0xf0, ...d] });
    else if (c === 0xfa) events.push({ tick, polyTouch: d[0], value: d[1] });
    else if (c === 0xfb) events.push({ tick, ctl: d[0], value: d[1] });
    else if (c === 0xfc) events.push({ tick, program: d[3], flag: d[0], bank: [d[1], d[2]] });
    else if (c === 0xfd) events.push({ tick, touch: d[0] });
    else if (c === 0xfe) events.push({ tick, bend: ((d[1] << 7) | d[0]) - 8192 });
    else events.push({ tick, code: [c, ...d] });
    o += n;
  }
}

function pushRest(out, ticks) {
  while (ticks > 4095) { out.push(0xbf, 0x7f); ticks -= 4095; }
  if (ticks > 31) out.push(0xa0 | (ticks >> 7), ticks & 127);
  else if (ticks > 0) out.push(0x80 | ticks);
}

/** One event as track bytes. */
export function eventBytes(e) {
  if (e.note !== undefined) {
    const g = Math.max(0, Math.min(0x3ffff, Math.round(e.gate)));
    if (g < 16) return [0xc0 | g, e.note, e.vel];
    if (g < 0x800) return [0xd0 | (g >> 7), g & 127, e.note, e.vel];
    return [0xe0 | (g >> 14), (g >> 7) & 127, g & 127, e.note, e.vel];
  }
  if (e.param) return [0xf3, e.flags, e.lsb, e.msb, e.dataLsb, e.dataMsb];
  if (e.tempo !== undefined) { const t = Math.round(e.tempo * 10); return [0xf5, t & 127, t >> 7]; }
  if (e.sysex) return [0xf6, ...e.sysex.slice(1)];
  if (e.polyTouch !== undefined) return [0xfa, e.polyTouch, e.value];
  if (e.ctl !== undefined) return [0xfb, e.ctl, e.value];
  if (e.program !== undefined) return [0xfc, e.flag ?? 0, ...(e.bank ?? [0, 0]), e.program];
  if (e.touch !== undefined) return [0xfd, e.touch];
  if (e.bend !== undefined) { const v = e.bend + 8192; return [0xfe, v & 127, v >> 7]; }
  return e.code;
}

/** Encode events (in time order) and the track length in ticks. */
export function writeTrack({ events, length = 0 }) {
  const out = [0xf0, 0x00];
  let tick = 0;
  for (const e of events) { pushRest(out, e.tick - tick); tick = e.tick; out.push(...eventBytes(e)); }
  pushRest(out, length - tick);
  out.push(0xf2);
  return Uint8Array.from(out);
}

// ---- Phrases ------------------------------------------------------------------------------------------------------

export const PHRASE_HEAD = 26;
/** The phrase types by their code (low bits of byte 14h); bit 7 of that byte is Retrigger. */
export const PHRASE_TYPES = [[0x11, 'Mldy1'], [0x21, 'Mldy2'], [0x10, 'Chrd1'], [0x20, 'Chrd2'], [0x12, 'Bass'], [0x03, 'Bypas'], [0x14, 'Para']];

/** A phrase record (26 byte head, then its track). */
export function readPhrase(b, at = 0) {
  const h = b.subarray(at, at + PHRASE_HEAD), t = readTrack(b, at + PHRASE_HEAD);
  return { name: ascii(b, at, 12).trimEnd(), measures: h[12] + 1, meter: h[13], bank: [h[14], h[15]], program: h[16], high: h[17], low: h[18],
    highKey: h[19], retrigger: h[20] >> 7, type: h[20] & 0x37, root: h[21], chord: h[22], tempo: w16(h, 24) / 10,
    spare: [h[20] & 0x48, h[23]], events: t.events, length: t.length, size: PHRASE_HEAD + t.size };
}
export function writePhrase(p) {
  const h = new Uint8Array(PHRASE_HEAD);
  h.set(text(p.name.padEnd(12).slice(0, 12)));
  h.set([p.measures - 1, p.meter, ...p.bank, p.program, p.high, p.low, p.highKey, (p.retrigger << 7) | p.type | p.spare[0], p.root, p.chord, p.spare[1]], 12);
  put16(h, 24, Math.round(p.tempo * 10));
  const t = writeTrack(p), o = new Uint8Array(h.length + t.length);
  o.set(h); o.set(t, h.length);
  return o;
}

// ---- Measure tracks -----------------------------------------------------------------------------------------------
// The pattern, meter and chord tracks and the sections: F0 00, codes, Ch ll = move on by (h << 7 | ll), F2.

/** A time signature byte: numerator - 1 in the high bits; 4 = quarter, 2 = eighth, 1 = sixteenth notes. */
export const meterOf = (v) => ({ num: (v >> 3) + 1, den: { 4: 4, 2: 8, 1: 16 }[v & 7] ?? 4 });
export const meterByte = ({ num, den }) => ((num - 1) << 3) | { 4: 4, 8: 2, 16: 1 }[den];
export const meterTicks = (v) => { const m = meterOf(v); return (m.num * PPQ * 4) / m.den; };

export function readSteps(b, codeLength, at = 0) {
  const items = [];
  if (!b.length) return { items, total: 0, size: 0 };
  if (b[at] !== 0xf0) throw new Error('This is not a QY700 track.');
  let o = at + 2, pos = 0;
  while (b[o] !== 0xf2) {
    if (o >= b.length) throw new Error('This track has no end.');
    // the unit's MIDI file import writes the same rest as 8h ll
    if ((b[o] & 0xf0) === 0xc0 || (b[o] & 0xf0) === 0x80) { pos += ((b[o] & 15) << 7) | b[o + 1]; o += 2; continue; }
    const n = codeLength[b[o] >= 0xf0 ? b[o] : b[o] & 0xf0];
    if (!n) throw new Error(`Unknown data in a track at byte ${o}.`);
    items.push({ at: pos, code: [...b.subarray(o, o + n)] });
    o += n;
  }
  return { items, total: pos, size: o + 1 - at };
}
export function writeSteps(items, total) {
  const o = [0xf0, 0x00];
  let pos = 0;
  const rest = (n) => { while (n > 2047) { o.push(0xcf, 0x7f); n -= 2047; } if (n > 0) o.push(0xc0 | (n >> 7), n & 127); };
  for (const e of items) { rest(e.at - pos); pos = e.at; o.push(...e.code); }
  rest(total - pos);
  o.push(0xf2);
  return Uint8Array.from(o);
}

/** The meter track: which measure starts which time signature (0-based), and the count of measures. */
export function readMeters(b) {
  const r = readSteps(b, { 0xf7: 2 });
  return { items: r.items.map((e) => ({ measure: e.at, meter: e.code[1] })), measures: r.total };
}
export const writeMeters = ({ items, measures }) => writeSteps(items.map((e) => ({ at: e.measure, code: [0xf7, e.meter] })), measures);

/**
 * The pattern track: [{ measure, style, section }]. `style` 0-63; 126 and 127 are the two special entries (no style
 * change, end). A code without a style keeps the last one.
 */
export function readPatterns(b) {
  const r = readSteps(b, { 0xf4: 2, 0xf3: 2 }), out = [];
  for (const e of r.items) {
    let it = out.at(-1);
    if (it?.measure !== e.at) out.push(it = { measure: e.at });
    it[e.code[0] === 0xf4 ? 'style' : 'section'] = e.code[1];
  }
  return { items: out, measures: r.total };
}
export const writePatterns = ({ items, measures }) => writeSteps(items.flatMap((e) => [
  ...(e.style !== undefined ? [{ at: e.measure, code: [0xf4, e.style] }] : []),
  ...(e.section !== undefined ? [{ at: e.measure, code: [0xf3, e.section] }] : [])]), measures);

export const NO_BASS = 0x0c, NO_BASS_CHORD = 0x1c;
/** How far a chord comes before its beat, in ticks, by the code's low bits. */
export const PUSHES = [0, 0x78, 0xf0, 0x50, 0xa0];
/** The chord track: [{ beat, push, root, type, bass, bassType }] (beats are quarter notes, counted anew in every measure: chordPlace in yamaha-qy700-smf.js). */
export function readChords(b) {
  const r = readSteps(b, { 0xd0: 5 });
  return { items: r.items.map(({ at, code: [p, root, type, bass, bassType] }) => ({ beat: at, push: p & 15, root, type, bass, bassType })), beats: r.total };
}
export const writeChords = ({ items, beats }) => writeSteps(items.map((e) => ({ at: e.beat, code: [0xd0 | e.push, e.root, e.type, e.bass, e.bassType] })), beats);

// ---- Sections -----------------------------------------------------------------------------------------------------
// 16 words: where each track's codes start (FEFE: an empty track), then the tracks (F0 00 .. F2), then F1.

/** A section: 16 tracks of [{ measure, phrase }]; phrase: a preset index, { user: 0-98 }, or 'rest'. Null: no section. */
export function readSection(b) {
  if (!b.length) return null;
  const tracks = [];
  for (let t = 0; t < 16; t++) {
    const at = w16(b, t * 2);
    if (at === 0xfefe) { tracks.push({ items: [], measures: 0 }); continue; }
    const r = readSteps(b, { 0xfa: 4, 0xfb: 4, 0xfc: 2 }, at);
    tracks.push({ measures: r.total, items: r.items.map((e) => ({ measure: e.at,
      phrase: e.code[0] === 0xfa ? (e.code[2] << 7) | e.code[3] : e.code[0] === 0xfb ? { user: e.code[3] } : 'rest' })) });
  }
  return { tracks };
}
export function writeSection(s) {
  const head = new Array(32).fill(0xfe), body = [];
  s.tracks.forEach((tr, t) => {
    if (!tr.items.length) return;
    const at = 32 + body.length;
    head[t * 2] = at >> 8; head[t * 2 + 1] = at & 255;
    body.push(...writeSteps(tr.items.map((e) => ({ at: e.measure, code: e.phrase === 'rest' ? [0xfc, t]
      : typeof e.phrase === 'number' ? [0xfa, t, e.phrase >> 7, e.phrase & 127] : [0xfb, t, 0, e.phrase.user] })), tr.measures));
  });
  return body.length ? Uint8Array.from([...head, ...body, 0xf1]) : new Uint8Array(0);
}

// ---- ESEQ (.ESQ), read only ---------------------------------------------------------------------------------------

/**
 * A Yamaha ESEQ song as 32 tracks of our events. 384 clocks a quarter note become 480 the way the unit does it: groups
 * of 4 clocks to 5 ticks, the rest carried on. The unit writes .ESQ too, but loads .MID and .Q7S just as well, so the
 * editor saves those.
 */
export function readEseq(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < 130 || ascii(b, 7, 9) !== 'COM-ESEQW') throw new Error('Not a Yamaha ESEQ file.');
  const base = b[0x24] + 29, tracks = Array.from({ length: 32 }, () => []), tempos = [], meters = [], open = [];
  let o = 128, tick = 0, rest = 0, pick = null;
  const wait = (n) => { const x = n + rest; rest = x & 3; tick += (x >> 2) * 5; };
  const track = (ch) => { const t = pick ?? ch; pick = null; return t; };
  while (o < b.length) {
    const c = b[o], d = b.subarray(o + 1);
    if (c === 0xf2) break;
    if (c === 0xf3) { wait(d[0]); o += 2; continue; }
    if (c === 0xf4) { wait(d[0] | (d[1] << 7)); o += 3; continue; }
    if (c === 0xfb) { tempos.push({ tick, tempo: Math.round(((d[0] | (d[1] << 7)) * base) / 100) / 10 }); o += 3; continue; }
    if (c === 0xf9) { meters.push({ tick, num: d[0], den: d[1] }); o += 3; continue; }
    if (c === 0xff) { pick = d[0] & 31; o += 2; continue; }
    if (c === 0xf0) { let n = 1; while (o + n < b.length && b[o + n] !== 0xf7) n++; tracks[track(0)].push({ tick, sysex: [...b.subarray(o, o + n + 1)] }); o += n + 1; continue; }
    if (c >= 0xf0) { o += c === 0xf1 ? 2 : 1; continue; }
    if (c < 0x80) throw new Error('Unknown data in the ESEQ file.');
    const t = track(c & 15), kind = c >> 4;
    const on = kind === 9 && d[1] > 0;
    if (on) { const e = { tick, note: d[0], vel: d[1], gate: 0 }; tracks[t].push(e); open.push([t, e]); }
    else if (kind === 8 || kind === 9) { const i = open.findIndex(([x, e]) => x === t && e.note === d[0]); if (i >= 0) { open[i][1].gate = tick - open[i][1].tick; open.splice(i, 1); } }
    else if (kind === 10) tracks[t].push({ tick, polyTouch: d[0], value: d[1] });
    else if (kind === 11) tracks[t].push({ tick, ctl: d[0], value: d[1] });
    else if (kind === 12) tracks[t].push({ tick, program: d[0], flag: 0, bank: [0, 0] });
    else if (kind === 13) tracks[t].push({ tick, touch: d[0] });
    else tracks[t].push({ tick, bend: ((d[1] << 7) | d[0]) - 8192 });
    o += kind === 12 || kind === 13 ? 2 : 3;
  }
  for (const [, e] of open) e.gate = tick - e.tick;
  return { tempo: base, tracks, tempos, meters, length: tick };
}
