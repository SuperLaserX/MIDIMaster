// Yamaha SU700: its disk files. A disk ("volume") holds SONGCONT.DAT (the 20 songs and the samples of their tracks), a .SSQ file for each
// song and a .SSP file for each sample. Layout read from the operating system 1.03 and from volumes it saved and loaded in the project's
// H8/3002 emulator (tests/yamaha-su700-emu.test.js). Samples and WAV files: yamaha-su700-samples.js. No DOM.
//
// song = { common: Uint8Array(46), tracks: [40 x Uint8Array(64)], scenes: [8 x Uint8Array(882) | null], effects: [8 x Uint8Array(770) | null],
//   used: [8 flags], seq: [{ type, track, events, end, raw }] }
//   event = { pos (sixteenths), tick (0-255 in the sixteenth), fn, value (16 bit) }; `raw` are the bytes as read: what is not edited stays.
// The first scene is also the state a song starts with; used[0] says whether it counts as scene 1 too.

export const SONGS = 20, TRACKS = 40, SCENES = 8, SLOTS = 3, FIRST_TRACK = 3, MARKERS = 8;
export const COMMON = 0x2e, TRACK = 0x40, STATE = 0x16, SCENE = 0x372, FX_TRACK = 17, FX_TRACKS = 43, FX_SLOT = 13, FX = FX_TRACKS * FX_TRACK + SLOTS * FX_SLOT;
const VERSION = 0x64, END = 0xffff, ENTRY = 370, ALL = 0xffffffff;
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
export const tag = (b, o, n = 4) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(b[o + i] ?? 0); return s; };
export const put = (b, o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
export const join = (list) => { const o = new Uint8Array(list.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of list) { o.set(x, p); p += x.length; } return o; };
const chunk = (id, body, size = body.length) => { const o = new Uint8Array(8 + body.length); put(o, 0, id); view(o).setUint32(4, size); o.set(body, 8); return o; };

/** Tracks 0-39 as the unit calls them: LP01-08, CL01-16, FR01-16; 'loop' | 'phrase' (composed loops) | 'free'. */
export const kindOf = (t) => (t < 8 ? 'loop' : t < 24 ? 'phrase' : 'free');
const n2 = (v) => String(v).padStart(2, '0');
export const trackName = (t) => (t < 8 ? `LP${n2(t + 1)}` : t < 24 ? `CL${n2(t - 7)}` : `FR${n2(t - 23)}`);
/** The bank and pad (0-9) of a track on the panel, and back. */
export const padOf = (t) => (t < 8 ? { bank: t >> 1, pad: t & 1 } : t < 24 ? { bank: (t - 8) >> 2, pad: 2 + ((t - 8) & 3) } : { bank: (t - 24) >> 2, pad: 6 + ((t - 24) & 3) });
export const trackAt = (bank, pad) => (pad < 2 ? bank * 2 + pad : pad < 6 ? 8 + bank * 4 + pad - 2 : 24 + bank * 4 + pad - 6);

// ---- Fields -------------------------------------------------------------------------------------------------------
/** Of the 64 bytes a track has in the file: [offset, bytes]. The last 20 bytes are places in the unit's memory: it sets them on loading. */
export const T = { length: [0, 1], mode: [1, 1], filter: [2, 1], receive: [3, 1], output: [5, 1], transmit: [6, 1], note: [7, 1], pad: [8, 1], ribbon: [9, 1], assign: [19, 1], stereo: [22, 1], lfoWave: [23, 1],
  frames: [24, 4], rate: [28, 2], bits: [30, 1], beats: [31, 1], start: [32, 4], end: [36, 4], tempo: [42, 2] };
const NAME = 10;
/** Of the 22 bytes a track has in every scene; signed values with a minus. */
export const V = { level: [0, 1], pitch: [1, -1], pan: [2, 1], attack: [3, 1], release: [4, 1], timing: [5, -1], beat: [6, 1], gate: [7, -1], velocity: [8, -1], lfoSpeed: [9, 1], lfoAmp: [10, 1], lfoFilter: [11, 1], lfoPitch: [12, 1],
  eqHigh: [13, 1], eqHighFreq: [14, 1], eqLow: [15, 1], eqLowFreq: [16, 1], cutoff: [17, 1], resonance: [18, 1], mute: [19, 1], sampleLength: [20, -2] };
export const get = (b, [at, n]) => { const v = view(b); return n === 4 ? v.getUint32(at) : n === 2 ? v.getUint16(at) : n === -2 ? v.getInt16(at) : n < 0 ? v.getInt8(at) : b[at]; };
export function set(b, [at, n], x) { const v = view(b); if (n === 4) v.setUint32(at, x); else if (Math.abs(n) === 2) v.setUint16(at, x & 0xffff); else b[at] = x & 255; }
export const sampleName = (t) => (t[NAME] ? tag(t, NAME, 8) : '');
export function setSampleName(t, name) { t.fill(0, NAME, NAME + 9); if (name) put(t, NAME, name.slice(0, 8).padEnd(8)); }

/** The 46 bytes of a song's own settings. */
export const C = { tempo: [0, 2], beats: [2, 1], unit: [3, 1], markers: [6, 2], mtc: [22, 1], controls: [26, 1], sync: [43, 1], masterMute: [44, 1], audioMute: [45, 1] };
/** The 17 values a MIDI controller can reach, as the SU700 lists them. */
export const CONTROLS = ['Level', 'Pan', 'Pitch', 'Attack', 'Release', 'Sample length', 'LFO speed', 'LFO amp depth', 'LFO filter depth', 'LFO pitch depth', 'EQ high gain', 'EQ low gain', 'Filter cutoff', 'Resonance', 'Effect 1 send', 'Effect 2 send', 'Effect 3 send'];
const DEFAULT_CONTROLS = [7, 10, 0, 73, 72, 0, 0, 0, 0, 1, 0, 0, 74, 71, 0, 0, 0];

// ---- Scenes and effects ---------------------------------------------------------------------------------------------
/** A track's 22 bytes in a scene. */
export const stateOf = (scene, t) => scene.subarray(t * STATE, (t + 1) * STATE);
export const MASTER_MUTE = TRACKS * STATE, AUDIO_MUTE = MASTER_MUTE + 1;
/** All 43 tracks have an effect record: 1 master, 2 audio in, 3-42 the tracks. */
export const effectOf = (fx, no) => fx.subarray(no * FX_TRACK, (no + 1) * FX_TRACK);
export const slotOf = (fx, s) => fx.subarray(FX_TRACKS * FX_TRACK + s * FX_SLOT, FX_TRACKS * FX_TRACK + (s + 1) * FX_SLOT);

// ---- Events ---------------------------------------------------------------------------------------------------------
export const FN = { level: 1, pan: 2, cutoff: 3, resonance: 4, eqHigh: 5, eqLow: 6, attack: 7, release: 8, lfoSpeed: 9, lfoAmp: 10, lfoFilter: 11, lfoPitch: 12, roll: 0x10, rollOff: 0x11, mute: 0x12, restart: 0x13, eqLowFreq: 0x16, eqHighFreq: 0x18,
  pitch: 0x21, sampleLength: 0x2e, timing: 0x30, gate: 0x31, velocity: 0x32, on: 0x3c, off: 0x3d, scene: 0x49, effect: 0x50, meter: 0x7e, position: 0x7f };
/** What the lists of events hold: 0 the conductor (time signatures), 1 master, 2 audio in; of a track 3 loop control, 5 composed loop control,
 *  6 its notes (they repeat), 7 free: all. Type 4 stands behind every 3 and is empty. */
export const SEQ = { conductor: 0, master: 1, audio: 2, loop: 3, none: 4, phrase: 5, notes: 6, free: 7 };
/** The lists a track with a sample has. */
export const seqTypes = (t) => ({ loop: [3, 4], phrase: [5, 6], free: [7] })[kindOf(t)];

function readEvents(b) {
  const v = view(b), events = [];
  let pos = 0, end = null;
  for (let p = 0; p + 4 <= b.length; p += 4) {
    const fn = b[p], tick = b[p + 1], value = v.getUint16(p + 2);
    if (fn === FN.position && tick === 0) { if (value === END) break; pos = value; end = value; continue; }
    events.push({ pos, tick, fn, value }); end = null;
  }
  return { events, end };
}
function writeEvents({ events, end }) {
  const out = [], word = (fn, tick, value) => out.push(fn, tick, (value >> 8) & 255, value & 255);
  let pos = 0;
  const at = (n) => { if (n !== pos) word(FN.position, 0, n); pos = n; };
  for (const e of events) { at(e.pos); word(e.fn, e.tick, e.value); }
  if (end !== null && end !== undefined) { pos = -1; at(end); }
  word(FN.position, 0, END);
  return Uint8Array.from(out);
}
/** The order of events: by time; at the same time an off before an on. */
export const inOrder = (a, b) => a.pos - b.pos || a.tick - b.tick || (a.fn === FN.on) - (b.fn === FN.on);
export const seqOf = (song, type, track) => song.seq.find((s) => s.type === type && s.track === track) ?? null;
/** Put events into a list of the song (made when it is missing). end: where the notes of a composed loop repeat, in sixteenths. */
export function setSeq(song, type, track, events, end = null) {
  const s = { type, track, events: [...events].sort(inOrder), end, raw: null }, at = song.seq.findIndex((x) => x.type === type && x.track === track);
  if (at >= 0) song.seq[at] = s; else song.seq.push(s);
  return s;
}

// ---- A song (.SSQ) ----------------------------------------------------------------------------------------------------
export const isSong = (b) => b.length > 0x50 && tag(b, 0) === 'FLhd' && tag(b, 14) === 'MThd';
export function readSong(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), v = view(b);
  if (!isSong(b)) throw new Error('Not an SU700 song (.SSQ).');
  if (v.getUint16(12) !== VERSION) throw new Error(`An SU700 song of version ${v.getUint16(12) / 100}: the editor knows version 1.00.`);
  let p = 22;
  const want = (id) => { if (tag(b, p) !== id) throw new Error('The song is damaged or cut short.'); p += 8; return v.getUint32(p - 4); };
  const take = (n) => { if (p + n > b.length) throw new Error('The song is damaged or cut short.'); p += n; return b.slice(p - n, p); };
  const lists = v.getUint32(18);
  const song = { common: take(want('Comn')), tracks: [], scenes: [], effects: [], used: [], seq: [] };
  for (let t = 0; t < TRACKS; t++) song.tracks.push(take(want('Trkp')));
  if (tag(b, p) !== 'Tgsn') throw new Error('The song is damaged or cut short.');
  p += 4;
  for (let s = 0; s < SCENES; s++) { if (v.getUint16(p) === 0xffff) { p += 2; song.scenes.push(null); } else song.scenes.push(take(SCENE)); }
  want('Efsn');
  for (let s = 0; s < SCENES; s++) { const flag = take(1)[0]; song.used.push(flag); song.effects.push(flag || s === 0 ? take(FX) : null); }
  for (let i = 0; i < lists; i++) {
    if (tag(b, p, 2) !== 'Tr') throw new Error('The song is damaged or cut short.');
    const type = b[p + 2], track = b[p + 3], from = p += 4;
    if (type === SEQ.none) { song.seq.push({ type, track, events: [], end: null, raw: new Uint8Array(0) }); continue; }
    while (p + 4 <= b.length && v.getUint32(p) !== 0x7f00ffff) p += 4;
    const raw = take(4) && b.slice(from, p);
    song.seq.push({ type, track, ...readEvents(raw), raw });
  }
  if (p !== b.length) song.rest = b.slice(p);
  return song;
}
export function writeSong(song) {
  const n = new Uint8Array(4), v = view(n);
  v.setUint32(0, song.seq.length);
  const scenes = join(song.scenes.map((s) => s ?? Uint8Array.of(255, 255))), effects = join(song.effects.flatMap((e, s) => [Uint8Array.of(song.used[s]), e ?? new Uint8Array(0)]));
  const lists = song.seq.flatMap((s) => [Uint8Array.of(0x54, 0x72, s.type, s.track), s.type === SEQ.none ? new Uint8Array(0) : s.raw ?? writeEvents(s)]);
  const head = new Uint8Array(14);
  put(head, 0, 'FLhd'); view(head).setUint32(8, 0x16); view(head).setUint16(12, VERSION);
  const o = join([head, Uint8Array.of(0x4d, 0x54, 0x68, 0x64), n, chunk('Comn', song.common), ...song.tracks.map((t) => chunk('Trkp', t)), Uint8Array.of(0x54, 0x67, 0x73, 0x6e), scenes, chunk('Efsn', effects), ...lists, song.rest ?? new Uint8Array(0)]);
  view(o).setUint32(4, o.length);
  return o;
}

// ---- The list of songs (SONGCONT.DAT) -----------------------------------------------------------------------------------
export const LIST = 'SONGCONT.DAT';
export const isList = (b) => b.length === SONGS * ENTRY && Array.from({ length: SONGS }, (_, i) => b[i * ENTRY + 8]).every((x) => x === 0);
/** [{ name, samples: [40 names or ''], used }] */
export function readList(b) {
  if (!isList(b)) throw new Error('Not the song list of an SU700 disk (SONGCONT.DAT).');
  return Array.from({ length: SONGS }, (_, i) => {
    const o = i * ENTRY;
    return { name: tag(b, o, 8).trimEnd(), samples: Array.from({ length: TRACKS }, (_x, t) => (b[o + 9 + t * 9] ? tag(b, o + 9 + t * 9, 8) : '')), used: b[o + ENTRY - 1] };
  });
}
export function writeList(list) {
  const b = new Uint8Array(SONGS * ENTRY);
  list.forEach((e, i) => { const o = i * ENTRY; put(b, o, e.name.padEnd(8)); e.samples.forEach((s, t) => { if (s) put(b, o + 9 + t * 9, s.padEnd(8)); }); b[o + ENTRY - 1] = e.used; });
  return b;
}
export const songFile = (no) => `SONG${n2(no + 1)}`;

// ---- New ones ---------------------------------------------------------------------------------------------------------
/** What a track is set to when a sample comes on it, and an empty one, as the unit has them. */
export function emptyTrack() {
  const b = new Uint8Array(TRACK);
  b.set([4, 0, 0, 16, 0, 0, 16, 60, 0x3c, 1]); b[22] = 255;
  return b;
}
/** The settings a track starts with: a loop track gets a slower attack, against clicks between its slices. */
export function initState(t) {
  const b = new Uint8Array(STATE);
  for (const [k, x] of Object.entries({ level: 100, pan: 64, attack: kindOf(t) === 'loop' ? 24 : 0, release: 45, beat: 2, lfoSpeed: 25, eqHigh: 64, eqHighFreq: 0x36, eqLow: 64, eqLowFreq: 0x0c, cutoff: 127, resonance: 16 })) set(b, V[k], x);
  return b;
}
export const isEmptyState = (b) => b[0] === 255;
export { DEFAULT_CONTROLS, ALL };
