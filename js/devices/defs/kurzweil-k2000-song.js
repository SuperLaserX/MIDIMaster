// Kurzweil K2000 songs (object type 112): layout, settings and Standard MIDI File import / export.
//
// Everything here is the OS 3.87J's own: tools/k2000/songs.py runs the OS's SMF import (0x170742), its SMF export
// (0x1716DC) and the song edit pages' value routine (0x15EDFA) in a 68000 emulator, and tests/k2000-songs.test.js
// checks this module against what the OS made, byte for byte (docs/devices/kurzweil-k2000.md, "Songs").
//
// A song's data (after the object's name):
//   +0     u16 tempo in BPM (the pages show the low byte, 1-255; the export writes 60000000 / the word)
//   +2     the events, ticks at 768 per quarter note: VLQ delta, status (running status kept), data. The channel nibble
//          is the track (1-16). After the first status written by an SMF import comes an F8 marker byte (the export
//          skips a byte with bit 7 after any status). SysEx: F0, each data byte followed by a VLQ delta, F7 00. Meta
//          events: FF type length data (only tempo changes are kept). It ends with FF 2F 00 and a pad to an even size.
//   then   the common block (32 bytes; EditSong COMMON, group 0x07):
//          +0 s16 ChainTo (8-bit song ID), +2 TriggerChan, +3 TriggerCtl, +4 the number of arrangement steps,
//          +5 EffectChan, +6..7 DrumTrack (bits; +7 tracks 1-8, +6 tracks 9-16), +8..23 each track's MIDI channel
//          (1-16; Song mode MAIN "Channel", copied to a5+0x572C at 0x1385CC and back at 0x140F10), +24 TimeSig
//          numerator, +25 StartStep, +26 TempoControl, +27 TimeSig denominator, +28..31 TrackDest (2 bits a track;
//          +31 tracks 1-4 ... +28 tracks 13-16)
//   then   the arrangement steps, 10 bytes each (EditSong ARRANGE, group 0x4A): +0 LoKey, +1 HiKey, +2 s16 Song (8-bit
//          ID), +4 s8 Xpose, +5 Times, +6 bit 0 Mode, bit 1 Latch, bit 2 VelTrk, +7 not used (no parameter shows it;
//          the step readers 0x133014, 0x1331F0 and the playback at 0x136574 read 0-6 and 8-9), +8..9 Mutes (+9 tracks
//          1-8, +8 tracks 9-16)
//   last   u16 the distance from this word back to the common block. 0x132ED4 accepts it when it is at least 0x20,
//          inside the object, and 0-8 bytes more than 0x20 + 10 x the steps (the bytes between are kept as they are).

import { T, extId } from './kurzweil-k2000-types.js';
import { GROUPS, LISTS, readAt, writeAt, formatParam, paramRange, paramValues } from './kurzweil-k2000-fwmodel.js';
import { ROM_PROGRAMS, ROM_DRUM_PROGRAMS } from './kurzweil-k2000-romobjects.js';
import { MASTER_DEFAULT } from './kurzweil-k2000-fwparams.js';

const hexBytes = (s) => Uint8Array.from(s.match(/../g) || [], (x) => parseInt(x, 16));
const u16 = (d, a) => (d[a] << 8) | d[a + 1];
const s8 = (x) => (x << 24) >> 24;

export const PPQ = 768;
/** The ROM's song 1, "NewSong": the import copies its common block and arrangement (0x16F730). */
export const NEW_SONG = hexBytes('00788bdc8000ff2f01000000017f010100000102030405060708090a0b0c0d0e0f10040100040000000000000000000105000000002a');
/** The size an SMF import may take (0x170742: 65000, or the free memory less 4 KB). */
export const MAX_SONG = 65000;
export const NAME_LENGTH = 16;

// ------------------------------------------------------------------ layout
/** Where the common block is (0x132ED4), or -1: the song has no arrangement. */
export function commonOffset(data) {
  const n = data.length;
  if (n < 4 || n & 1) return -1;
  const tw = u16(data, n - 2);
  const c = n - 2 - tw;
  if (tw < 0x20 || c < 2) return -1;
  const d = tw - (s8(data[c + 4]) * 10 + 0x20);
  return d >= 0 && d <= 8 ? c : -1;
}

/** {tempo, stream, common, steps, extra} of a song's data. */
export function decodeSong(data) {
  const c = commonOffset(data);
  const end = c < 0 ? data.length : c;
  const out = { tempo: data.length >= 2 ? u16(data, 0) : 0, stream: data.slice(2, end), common: null, steps: [], extra: new Uint8Array(0) };
  if (c >= 0) {
    out.common = data.slice(c, c + 32);
    const n = s8(data[c + 4]);
    for (let i = 0; i < n; i++) out.steps.push(data.slice(c + 32 + i * 10, c + 42 + i * 10));
    out.extra = data.slice(c + 32 + n * 10, data.length - 2);
  }
  return out;
}

/** The song's data from {tempo, stream, common, steps, extra}; the step count and the trailer follow the steps. */
export function encodeSong({ tempo, stream, common, steps = [], extra = new Uint8Array(0) }) {
  let body = stream.length & 1 ? [...stream, 0] : [...stream];
  const out = [(tempo >> 8) & 0xff, tempo & 0xff, ...body];
  if (!common) return Uint8Array.from(out);
  const c = Uint8Array.from(common);
  c[4] = steps.length;
  out.push(...c);
  for (const s of steps) out.push(...s);
  out.push(...extra);
  const tw = 0x20 + steps.length * 10 + extra.length;
  out.push(tw >> 8, tw & 0xff);
  body = null;
  return Uint8Array.from(out);
}

// ------------------------------------------------------------------ settings (EditSong COMMON / ARRANGE)
const G7 = GROUPS[0x07];
const G4A = GROUPS[0x4a];
/** Song mode MAIN's "Channel" row: each track's MIDI channel, 1-16 (group 0x0D items 24-39). */
const CHANNEL = GROUPS[0x0d][24];
export const TRACKS = 16;

/** The COMMON page's values: {key, label, p, offset (in the common block, or -1: the tempo's low byte, data + 1)}. */
export const COMMON_FIELDS = [
  { key: 'tempo', label: 'Tempo', p: G7[0], offset: -1 },
  { key: 'timeSigNum', label: 'TimeSig', p: G7[1], offset: 24 },
  { key: 'timeSigDen', label: 'TimeSig (beat)', p: G7[40], offset: 27 },
  { key: 'effectChan', label: 'EffectChan', p: G7[2], offset: 5 },
  { key: 'chainTo', label: 'ChainTo', p: G7[3], offset: 0 },
  { key: 'startStep', label: 'StartStep', p: G7[20], offset: 25 },
  { key: 'tempoControl', label: 'TempoControl', p: G7[21], offset: 26 },
  { key: 'triggerChan', label: 'TriggerChan', p: G7[22], offset: 2 },
  { key: 'triggerCtl', label: 'TriggerCtl', p: G7[23], offset: 3 },
];
/** Per track (1-16): DrumTrack (items 4-19), TrackDest (items 24-39) and the MIDI channel. */
export const TRACK_FIELDS = [
  { key: 'drumTrack', label: 'DrumTrack', p: (t) => G7[4 + t - 1], offset: (t) => (t <= 8 ? 7 : 6) },
  { key: 'trackDest', label: 'TrackDest', p: (t) => G7[24 + t - 1], offset: (t) => 31 - Math.floor((t - 1) / 4) },
  { key: 'channel', label: 'Channel', p: () => CHANNEL, offset: (t) => 8 + t - 1 },
];
/** The ARRANGE page's values of one step: {key, label, p, offset in the step}. Byte 7 has none. */
export const STEP_FIELDS = [
  { key: 'song', label: 'Song', p: G4A[1], offset: 2 },
  { key: 'xpose', label: 'Xpose', p: G4A[18], offset: 4 },
  { key: 'times', label: 'Times', p: G4A[19], offset: 5 },
  { key: 'mode', label: 'Mode', p: G4A[20], offset: 6 },
  { key: 'loKey', label: 'LoKey', p: G4A[21], offset: 0 },
  { key: 'hiKey', label: 'HiKey', p: G4A[22], offset: 1 },
  { key: 'latch', label: 'Latch', p: G4A[23], offset: 6 },
  { key: 'velTrk', label: 'VelTrk', p: G4A[24], offset: 6 },
];
/** Mutes of tracks 1-16 (items 2-17): +9 tracks 1-8, +8 tracks 9-16. */
export const muteParam = (t) => G4A[2 + t - 1];
export const muteOffset = (t) => (t <= 8 ? 9 : 8);

/** Where field f lives in the song's data (absolute offset), for track t or step s (1-based). */
function fieldAt(data, f, { track = 1, step = 1 } = {}) {
  const c = commonOffset(data);
  if (f.offset === -1) return 1;
  if (c < 0) return -1;
  if (STEP_FIELDS.includes(f)) return c + 32 + (step - 1) * 10 + f.offset;
  return c + (typeof f.offset === 'function' ? f.offset(track) : f.offset);
}
const paramOf = (f, track) => (typeof f.p === 'function' ? f.p(track) : f.p);

/** A value of the song (raw, as stored), or null when the song has no such field. */
export function readField(data, f, where = {}) {
  const a = fieldAt(data, f, where);
  if (a < 0) return null;
  return readAt(data, a, paramOf(f, where.track));
}

/** Set a value (clamped to the OS's range); returns the LOAD patch {offset, bytes, before} or null. */
export function writeField(data, f, v, where = {}) {
  const a = fieldAt(data, f, where);
  if (a < 0) return null;
  const p = paramOf(f, where.track);
  const { min, max } = paramRange(p);
  return writeAt(data, a, p, Math.max(min, Math.min(max, Math.round(Number(v) || 0))));
}

export const readMute = (data, step, t) => {
  const c = commonOffset(data);
  return c < 0 ? null : readAt(data, c + 32 + (step - 1) * 10 + muteOffset(t), muteParam(t));
};
export const writeMute = (data, step, t, v) => {
  const c = commonOffset(data);
  return c < 0 ? null : writeAt(data, c + 32 + (step - 1) * 10 + muteOffset(t), muteParam(t), v ? 1 : 0);
};

const NOTES = ['C ', 'C#', 'D ', 'D#', 'E ', 'F ', 'F#', 'G ', 'G#', 'A ', 'A#', 'B '];
/** Control sources 128-255 as the OS prints them (TriggerCtl's page offers 0-127, the list's first half). */
function controlSourceText(v) {
  if (v === 128) return '-ON';
  if (v <= 132) return ['GKeyNum', 'GAttVel', 'GLowKey', 'GHiKey'][v - 129];
  if (v >= 252) return 'Unknown';
  // the constants -0.99 ... 0.99: steps of 0.01 up to 0.10 and from 0.90, of 0.02 between
  const k = [];
  for (let i = 99; i >= 90; i--) k.push(-i);
  for (let i = 88; i >= 10; i -= 2) k.push(-i);
  for (let i = -9; i <= 9; i++) k.push(i);
  for (let i = 10; i <= 88; i += 2) k.push(i);
  for (let i = 90; i <= 99; i++) k.push(i);
  const x = k[v - 133];
  return `=${x < 0 ? '-' : ''}0.${String(Math.abs(x)).padStart(2, '0')}`;
}
/** What the OS prints for a value past the page's range (only songs written elsewhere hold one). */
const PAST_RANGE = {
  triggerCtl: controlSourceText,
  tempoControl: () => 'Arrange',
  times: (v) => `${v}x`,
  loKey: (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 1}`,
  hiKey: (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 1}`,
};

/**
 * The text the OS's page prints for a value. Songs named by ChainTo / Song: "0 None", "<id> <name>", "<id>*<name>"
 * for a song in RAM, "<id> Not Found" (0x141E38, without its padding to 22 characters); songName(id) -> {name, inRam}
 * or null.
 */
export function fieldText(f, v, songName = null, track = 1) {
  const p = paramOf(f, track);
  if (p.s && p.s.obj === T.SONG) {
    const id8 = v & 0xff;
    if (v <= 0) return '0 None';
    const id = extId(T.SONG, id8);
    const o = songName ? songName(id) : null;
    if (!o) return `${id} Not Found`;
    return `${id}${o.inRam ? '*' : ' '}${o.name === '' ? 'Unnamed' : o.name}`;
  }
  if (f.key === 'timeSigDen' && v === 0) return '4';
  if (PAST_RANGE[f.key] && !(paramValues(p) || []).includes(v)) return PAST_RANGE[f.key](v);
  return formatParam(p, v);
}

/** The choices of a field for a dropdown: [{value, text}] (null: a typed number). */
export function fieldChoices(f, track = 1) {
  const p = paramOf(f, track);
  if (typeof p.s !== 'number' && f.key !== 'timeSigDen') return null;
  return (paramValues(p) || []).map((v) => ({ value: v, text: formatParam(p, v) }));
}

export const fieldRange = (f, track = 1) => paramRange(paramOf(f, track));
export { LISTS };

// ------------------------------------------------------------------ events
/**
 * The events of a song as the K2000 keeps them: [{time, status, data, track}] (track 1-16 for channel events, 0 for
 * the rest; meta: {status: 0xff, type, data}; SysEx: {status: 0xf0, data: the bytes between F0 and F7, at the time
 * of its F0, gaps: the ticks its bytes take (each byte is followed by a delta)}).
 * Reads like the OS's export (0x1716DC). Stops at the end of track or where the stream stops making sense.
 */
export function songEvents(data) {
  const { stream } = decodeSong(data);
  const ev = [];
  let p = 0;
  let time = 0;
  let status = 0;
  const vlq = () => {
    let v = 0;
    for (;;) {
      if (p >= stream.length) throw new Error('end');
      const b = stream[p++];
      v = (v << 7) | (b & 0x7f);
      if (!(b & 0x80)) return v >>> 0;
    }
  };
  try {
    while (p < stream.length) {
      time += vlq();
      if (stream[p] >= 0x80) {
        status = stream[p++];
        if (stream[p] & 0x80) p++;
      }
      if (status === 0xff) {
        const type = stream[p++];
        const len = vlq();
        ev.push({ time, status, track: 0, type, data: stream.slice(p, p + len) });
        p += len;
        if (type === 0x2f) break;
      } else if (status === 0xf0) {
        const bytes = [];
        const t0 = time;
        while (p < stream.length && stream[p] !== 0xf7) {
          bytes.push(stream[p++]);
          time += vlq();
        }
        p += 2;
        ev.push({ time: t0, status, track: 0, data: Uint8Array.from(bytes), gaps: time - t0 });
      } else if (status >= 0x80 && status < 0xf0) {
        const n = [0xc0, 0xd0].includes(status & 0xf0) ? 1 : 2;
        ev.push({ time, status, track: (status & 0x0f) + 1, data: stream.slice(p, p + n) });
        p += n;
      } else break;
    }
  } catch { /* a stream cut short */ }
  return ev;
}

/** Per track: {track, events, notes, programs: [first program change], length (ticks)}; and the song's length. */
export function trackSummary(data) {
  const ev = songEvents(data);
  const tracks = Array.from({ length: TRACKS }, (_, i) => ({ track: i + 1, events: 0, notes: 0, program: null, bank: null, last: 0 }));
  let end = 0;
  for (const e of ev) {
    end = Math.max(end, e.time);
    if (!e.track) continue;
    const t = tracks[e.track - 1];
    t.events++;
    t.last = Math.max(t.last, e.time);
    const k = e.status & 0xf0;
    if (k === 0x90 && e.data[1]) t.notes++;
    if (k === 0xc0 && t.program === null) t.program = e.data[0];
    if (k === 0xb0 && (e.data[0] === 0 || e.data[0] === 0x20) && t.bank === null) t.bank = e.data[1];
  }
  return { tracks, length: end, tempos: ev.filter((e) => e.status === 0xff && e.type === 0x51).length };
}

/** Arrangement steps: add one (a copy of the ROM NewSong's step, or of step `from`) or delete one. New song data. */
export function addStep(data, from = 0) {
  const d = decodeSong(data);
  if (!d.common) return null;
  const step = from ? Uint8Array.from(d.steps[from - 1]) : NEW_SONG.slice(42, 52);
  d.steps.splice(from || d.steps.length, 0, step);
  return d.steps.length > 127 ? null : encodeSong(d);
}
export function deleteStep(data, step) {
  const d = decodeSong(data);
  if (!d.common || d.steps.length <= 1) return null;
  d.steps.splice(step - 1, 1);
  return encodeSong(d);
}

/** The song's length in ticks (its end of track) and its bars at its time signature. */
export function songLength(data) {
  const ev = songEvents(data);
  const end = ev.length ? ev[ev.length - 1].time : 0;
  const c = commonOffset(data);
  const num = c >= 0 ? data[c + 24] || 4 : 4;
  const den = c >= 0 ? data[c + 27] || 4 : 4;
  const bar = (PPQ * 4 * num) / den;
  return { ticks: end, bars: bar ? end / bar : 0 };
}

/** A song's settings by name, as the EditSong pages show them (the Head Library's settings of a song). */
export function songSettings(data, songName = null) {
  if (commonOffset(data) < 0) return { Common: { Tempo: String(data.length >= 2 ? u16(data, 0) : 0), Arrangement: 'none' } };
  const Common = {};
  for (const f of COMMON_FIELDS) Common[f.label] = fieldText(f, readField(data, f), songName);
  Common.TimeSig = `${Common.TimeSig}${Common['TimeSig (beat)']}`;
  delete Common['TimeSig (beat)'];
  const Tracks = {};
  const sum = trackSummary(data);
  for (let t = 1; t <= TRACKS; t++) {
    const [drum, dest, chan] = TRACK_FIELDS.map((f) => fieldText(f, readField(data, f, { track: t }), songName, t));
    const n = sum.tracks[t - 1];
    if (!n.events && drum === '-' && dest === '-' && Number(chan) === t) continue;
    Tracks[`Track ${t}`] = `Channel ${chan}${drum === 'D' ? ', drums' : ''}${dest !== '-' ? `, TrackDest ${dest}` : ''}, ${n.events} events`;
  }
  const Arrangement = {};
  const steps = decodeSong(data).steps.length;
  for (let s = 1; s <= steps; s++) {
    const v = (k) => { const f = STEP_FIELDS.find((x) => x.key === k); return fieldText(f, readField(data, f, { step: s }), songName); };
    const muted = [];
    for (let t = 1; t <= TRACKS; t++) if (readMute(data, s, t)) muted.push(t);
    Arrangement[`Step ${s}`] = `${v('song')}, ${v('xpose')}, ${v('times')}, ${v('mode')}, keys ${v('loKey')}-${v('hiKey')}` +
      `${muted.length ? `, mutes ${muted.join(' ')}` : ''}`;
  }
  return { Common, Tracks, Arrangement };
}

// ------------------------------------------------------------------ 68000 arithmetic of the OS
const sdiv = (a, b) => (b === 0 ? -1 : Math.trunc(a / b) | 0);                 // 0x1834F0
const smod = (a, b) => (b === 0 ? a | 0 : (a % b) | 0);                          // 0x183550 (sign of a)
const udiv = (a, b) => (b === 0 ? 0xffffffff : Math.floor((a >>> 0) / (b >>> 0)) >>> 0);   // 0x18352C

/** The import's VLQ writer (0x16F8A8): below 0x80 (negative too) one byte, the value's low byte. */
function putVlq(out, v) {
  v |= 0;
  if (v < 0x80) { out.put(v & 0xff); return; }
  if ((v & 0xffffc000) === 0) {
    out.put(((v >> 7) & 0x7f) | 0x80);
  } else if ((v & 0xffe00000) === 0) {
    out.put(((v >> 14) & 0x7f) | 0x80);
    out.put(((v >> 7) & 0x7f) | 0x80);
  } else {
    out.put(((v >> 21) & 0x7f) | 0x80);
    out.put(((v >> 14) & 0x7f) | 0x80);
    out.put(((v >> 7) & 0x7f) | 0x80);
  }
  out.put(v & 0x7f);
}

class ImportError extends Error {}

// ------------------------------------------------------------------ SMF import (0x170742)
/**
 * A Standard MIDI File as a new K2000 song, as the K2000's own import makes it (Disk mode, Load SMF; 0x170742): 768
 * ticks per quarter note (each delta scaled as the OS does), one event stream with running status and the F8 marker,
 * the first tempo as the song's tempo and later ones kept as events, the first time signature, the first track name
 * over the file's name, and the ROM NewSong's settings and arrangement.
 *
 * The OS merges each track into the ones before by relative times, and its sums go wrong where a later track has an
 * event it drops (end of track, text, another time signature ...) with time before it: the earlier tracks' events
 * after that point move earlier by that time, and the song's end moves. It also stores a SysEx without data in a form
 * its own export misreads, keeps the gap of a SysEx sent in packets unscaled (every later event moves by it), and
 * copies the F8 marker as a data byte where two tracks start with the same status at the same time. So here the
 * tracks are merged by their times, in the OS's order at equal times: where the OS gets it right the song is the
 * same, byte for byte (tests/k2000-songs.test.js). exact: run the OS's algorithm instead, mistakes and all.
 *
 * name: the file's name. max: the bytes the song may take (65000, or the K2000's free memory less 4 KB).
 * Returns {data, name, format, tracks, division, warning, notes: [what the song does not keep]}; throws ImportError.
 */
export function importSmf(bytes, { name = 'Song', max = MAX_SONG, exact = false } = {}) {
  const file = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  if (file.length < 14 || u16(file, 0) !== 0x4d54 || u16(file, 2) !== 0x6864) throw new ImportError('not a Standard MIDI File');
  const format = u16(file, 8);
  const ntracks = u16(file, 10);
  const division = u16(file, 12);
  if (format >= 2) throw new ImportError('only type 0 and 1 files can be loaded (the K2000: "Sorry, only type 0 and 1 files supported.")');
  if (division & 0x8000) throw new ImportError('SMPTE time is not supported (the K2000 would put every event at time 0)');
  if (!division) throw new ImportError('the file\'s timing (0 ticks per quarter note) is not valid');
  if (max - 0x24 <= 8) throw new ImportError('not enough memory');
  const head = { format, tracks: ntracks, division };
  if (!exact) return { ...head, ...mergeImport(file, name, max - 0x24, ntracks, division) };
  const S = new SmfParser(file, max - 0x24, name);
  const status = S.parse(ntracks, division);
  if (status === 5) throw new ImportError('a chunk that is not a track (the K2000: "non standard file format")');
  return {
    ...head,
    data: makeSong(S.tempo, S.buf.slice(0, S.len), S.num, S.den),
    name: S.songName(),
    warning: status === 6 ? TOO_LARGE : null,
    notes: S.report(),
  };
}

const TOO_LARGE = 'File too large: only partially loaded. Data may be missing and there may be stuck notes.';

/** A new song: the tempo word, the stream, the ROM NewSong's common block and step with the time signature (0x16F730). */
function makeSong(tempo, stream, num, den) {
  const data = encodeSong({ tempo, stream, common: NEW_SONG.slice(10, 42), steps: [NEW_SONG.slice(42, 52)] });
  const c = commonOffset(data);
  data[c + 24] = num;
  data[c + 27] = den;
  return data;
}

const twoData = (s) => [0x80, 0x90, 0xa0, 0xb0, 0xe0].includes(s & 0xf0);
/** The time signature's denominator from its power of two (the OS's table has no 32: it keeps 4 there). */
const DEN_OF_POW = { 0: 1, 1: 2, 2: 4, 3: 8, 4: 16, 5: 32 };
const MAX_DELTA = 0x0fffffff;

/** The default import: every track read with its times (scaled as 0x16F832 does), then merged by time. */
function mergeImport(file, fileName, bufMax, ntracks, division) {
  const dropped = { timeSig: 0, name: 0, text: 0, other: 0, tracksMissing: 0, emptySysex: 0, packets: 0, notSysex: 0, den: 0 };
  const nameBuf = new Array(Math.max(64, fileName.length + 1)).fill(0);
  [...fileName].forEach((ch, i) => { nameBuf[i] = ch.charCodeAt(0) & 0xff; });
  let num = 4;
  let den = 4;
  let haveSig = false;
  let haveName = false;
  let merged = [];
  let endTime = 0;
  let seq = 0;
  let firstChannel = null;
  const tempos = [];
  let lastTrk = 0;
  let pos = 14;
  for (let trk = 1; trk <= ntracks; trk++) {
    if (pos + 8 > file.length) { dropped.tracksMissing = ntracks - trk + 1; break; }
    if (!(file[pos] === 0x4d && file[pos + 1] === 0x54 && file[pos + 2] === 0x72 && file[pos + 3] === 0x6b)) {
      throw new ImportError('a chunk that is not a track (the K2000: "non standard file format")');
    }
    const len = ((file[pos + 4] << 24) | (file[pos + 5] << 16) | (file[pos + 6] << 8) | file[pos + 7]) >>> 0;
    let p = pos + 8;
    const end = p + len;
    if (end > file.length) throw new ImportError(`track ${trk} runs past the end of the file`);
    pos = end;
    const byte = () => {
      if (p >= end) throw new ImportError(`track ${trk} ends inside an event`);
      return file[p++];
    };
    const vlq = () => {
      let v = 0;
      for (;;) {
        const b = byte();
        v = v * 128 + (b & 0x7f);
        if (!(b & 0x80)) return v;
      }
    };
    let rem = 0;
    const scale = (d) => {                                              // 0x16F832, without its 32-bit limits
      const q = Math.floor(d / division);
      const f = (d % division) * PPQ;
      let x = Math.floor(f / division);
      rem += f % division;
      if (rem >= division) { x++; rem -= division; }
      return q * PPQ + x;
    };
    // events, and 'skip' marks where the OS drops one: it then writes the next status again (its a5+0x5D52 holds the
    // dropped event's status). Only the last track's marks last: each merge pass copies the earlier tracks' events
    // with running status where it can.
    const evs = [];
    const skip = (time) => evs.push({ t: time, kind: 'skip', seq: seq++ });
    let t = 0;
    let st = 0;
    while (p < end) {
      t += scale(vlq());
      let c = file[p];
      if (c >= 0x80) p++;
      else if (st) c = st;
      else throw new ImportError(`track ${trk} has data without a status`);
      if (c === 0xff) {
        const type = byte();
        const L = vlq();
        if (p + L > end) throw new ImportError(`track ${trk} ends inside an event`);
        const d = file.slice(p, p + L);
        p += L;
        if (type === 0x2f) { skip(t); break; }
        if (type === 0x51 && L >= 3) {
          const ev = { t, kind: 'tempo', bytes: d, us: (d[0] << 16) | (d[1] << 8) | d[2], seq: seq++, trk };
          evs.push(ev);
          tempos.push(ev);
        } else if (type === 0x58 && L >= 2) {
          skip(t);
          if (haveSig) dropped.timeSig++;
          else {
            haveSig = true;
            num = d[0];
            den = DEN_OF_POW[d[1]] ?? 4;
            if (DEN_OF_POW[d[1]] === undefined) dropped.den = d[1];
          }
        } else if (type === 0x03) {
          skip(t);
          if (haveName) dropped.name++;
          else {
            haveName = true;
            for (let i = 0; i < Math.min(L, 16); i++) nameBuf[i] = d[i];
            nameBuf[16] = 0;
          }
        } else {
          skip(t);
          if (type >= 1 && type <= 7) dropped.text++;
          else dropped.other++;
        }
      } else if (c === 0xf0 || c === 0xf7) {
        const t0 = t;
        let L = vlq();
        if (p + L > end) throw new ImportError(`track ${trk} ends inside a SysEx`);
        let body = [...file.slice(p, p + L)];
        p += L;
        if (c === 0xf0) {
          // packets: F0 ... then F7 events until one ends with F7; joined into one message at the first one's time
          while (body[body.length - 1] !== 0xf7) {
            if (p >= end) throw new ImportError(`track ${trk} has a SysEx without its end`);
            t += scale(vlq());
            if (byte() !== 0xf7) throw new ImportError(`track ${trk} has a SysEx without its end`);
            L = vlq();
            if (p + L > end) throw new ImportError(`track ${trk} ends inside a SysEx`);
            body.push(...file.slice(p, p + L));
            p += L;
            dropped.packets++;
          }
          body.pop();
        } else {
          // an escape: what it carries is sent as is; the K2000 keeps it as a SysEx
          if (body[body.length - 1] === 0xf7) body.pop();
          if (body[0] === 0xf0) body.shift();
        }
        if (body.some((b) => b >= 0x80)) { dropped.notSysex++; skip(t0); } else if (!body.length) { dropped.emptySysex++; skip(t0); } else evs.push({ t: t0, kind: 'sysex', body, seq: seq++ });
      } else if (c >= 0xf0) {
        throw new ImportError(`track ${trk} has a system message (${c.toString(16).toUpperCase()}) a MIDI file cannot hold`);
      } else {
        st = c;
        const n = twoData(c) ? 2 : 1;
        const data = [];
        for (let i = 0; i < n; i++) {
          const b = byte();
          if (b >= 0x80) throw new ImportError(`track ${trk} has a status byte where data should be`);
          data.push(b);
        }
        const ev = { t, kind: 'ch', status: c, data, seq: seq++ };
        if (!firstChannel) firstChannel = ev;
        evs.push(ev);
      }
    }
    endTime = Math.max(endTime, t);
    merged = mergeTracks(merged.filter((e) => e.kind !== 'skip'), evs);
    lastTrk = trk;
  }
  // the song's tempo: the tempo at time 0 (the first of them); later ones stay events
  let tempo = 120;
  const t0 = tempos.filter((e) => e.t === 0).sort((a, b) => a.seq - b.seq)[0];
  if (t0) {
    tempo = udiv(60000000, t0.us) & 0xffff;
    if (t0.trk === lastTrk) t0.kind = 'skip';
    else merged = merged.filter((e) => e !== t0);
  }
  // the stream
  const out = [];
  const w = { put: (b) => out.push(b & 0xff) };
  let last = 0;
  let lastW = 0;
  let truncated = false;
  for (const e of merged) {
    if (e.kind === 'skip') { lastW = 0xff; continue; }
    const d = e.t - last;
    if (d > MAX_DELTA) throw new ImportError('the file\'s times are too long for a K2000 song');
    const ev = [];
    const x = { put: (b) => ev.push(b & 0xff) };
    putVlq(x, d);
    if (e.kind === 'ch') {
      if (e.status !== lastW || e === firstChannel) x.put(e.status);
      if (e === firstChannel) x.put(0xf8);
      for (const b of e.data) x.put(b);
    } else if (e.kind === 'tempo') {
      x.put(0xff);
      x.put(0x51);
      putVlq(x, e.bytes.length);
      for (const b of e.bytes) x.put(b);
    } else {
      x.put(0xf0);
      for (const b of e.body) { x.put(b); x.put(0); }
      x.put(0xf7);
      x.put(0);
    }
    if (out.length + ev.length + 7 > bufMax) { truncated = true; break; }
    out.push(...ev);
    last = e.t;
    lastW = e.kind === 'ch' ? e.status : 0xff;
  }
  const d = truncated ? 0 : endTime - last;
  if (d > MAX_DELTA) throw new ImportError('the file\'s times are too long for a K2000 song');
  putVlq(w, d);
  w.put(0xff);
  w.put(0x2f);
  w.put(0);
  const nameEnd = nameBuf.indexOf(0);
  const songName = String.fromCharCode(...nameBuf.slice(0, nameEnd < 0 ? nameBuf.length : nameEnd)).slice(0, NAME_LENGTH);
  const notes = [];
  const n = (k, one, many = `${one}s`) => (dropped[k] ? notes.push(`${dropped[k]} ${dropped[k] > 1 ? many : one}`) : 0);
  n('timeSig', 'later time signature change', 'later time signature changes');
  if (dropped.den) notes.push(`a time signature over 2^${dropped.den}: kept as ${num}/4`);
  n('text', 'text, lyric or marker event', 'text, lyric or marker events');
  n('name', 'more track name (the first names the song)', 'more track names (the first names the song)');
  n('other', 'other meta event (key signature, port, sequencer data ...)', 'other meta events (key signature, port, sequencer data ...)');
  n('emptySysex', 'SysEx message without data', 'SysEx messages without data');
  n('notSysex', 'SysEx escape holding status bytes', 'SysEx escapes holding status bytes');
  if (dropped.packets) notes.push(`SysEx sent in packets joined into one message (${dropped.packets} packet${dropped.packets > 1 ? 's' : ''} joined)`);
  n('tracksMissing', 'track the header lists but the file does not hold', 'tracks the header lists but the file does not hold');
  if (tempo > 255) notes.push(`tempo ${tempo}: the K2000's pages show tempos up to 255`);
  return { data: makeSong(tempo, Uint8Array.from(out), num, den), name: songName, warning: truncated ? TOO_LARGE : null, notes };
}

/** Merges a track into the events so far: by time; at equal times the OS's rule (0x1702BA): a controller or program
 *  change already there goes first, anything else after the new track's event. */
function mergeTracks(old, neu) {
  if (!old.length) return neu;
  const out = [];
  let i = 0;
  let j = 0;
  const bc = (e) => e.kind === 'ch' && ((e.status & 0xf0) === 0xb0 || (e.status & 0xf0) === 0xc0);
  while (i < old.length || j < neu.length) {
    if (j >= neu.length) out.push(old[i++]);
    else if (i >= old.length) out.push(neu[j++]);
    else if (old[i].t < neu[j].t || (old[i].t === neu[j].t && bc(old[i]))) out.push(old[i++]);
    else out.push(neu[j++]);
  }
  return out;
}

/** The OS's import (exact): the parse (0x1702BA), its event copy (0x16FFCC), meta events (0x16FA1C), SysEx (0x16FE12). */
class SmfParser {
  constructor(file, max, name) {
    this.file = file;
    this.pos = 14;            // the OS seeks to 14: right after a 6-byte MThd
    this.max = max;
    this.buf = new Uint8Array(max + 64);
    this.wp = 0;
    this.mp = 0;
    this.len = 0;
    this.oldRem = 0;
    this.lastW = 0;           // a5+0x5D52: the last status written
    this.st = [0, 0];         // a5+0x5D54 (the merged stream) / 0x5D53 (the file): running status
    this.flags = 0x1b;        // 0x1702FA: first tempo, first time signature, F8 marker pending, first name
    this.merge = 0;
    this.skipCarry = 0;
    this.tempo = 120;
    this.num = 4;
    this.den = 4;
    // a5+0x5532: the file's name, then the first track name over its first 16 characters (zeros after: the K2000's
    // buffer holds whatever an earlier name left there)
    this.name = new Array(Math.max(64, name.length + 1)).fill(0);
    [...name].forEach((ch, i) => { this.name[i] = ch.charCodeAt(0) & 0xff; });
    this.dropped = { timeSig: 0, name: 0, text: 0, other: 0, tracksMissing: 0 };
  }

  put(b) { this.buf[this.wp++] = b & 0xff; this.len++; }

  readFile() {
    if (this.pos >= this.file.length) throw new ImportError('the file ends inside a track');
    return this.file[this.pos++];
  }

  read(fromFile) {
    if (fromFile) return this.readFile();
    // the OS reads on past the merged stream, into the rest of the song's memory (zeros on a fresh K2000)
    if (this.mp >= this.max + 10) throw new ImportError('the merged tracks do not make sense (a SysEx without its end?)');
    return this.buf[this.mp++];
  }

  vlq(fromFile, rem) {
    let v = 0;
    for (;;) {
      const b = this.read(fromFile);
      this.dec(rem);
      if (b & 0x80) v = ((v | (b & 0x7f)) << 7) | 0;
      else return (v | b) | 0;
    }
  }

  dec(rem) { this[rem] = (this[rem] - 1) | 0; }

  scale(delta, div) {                                                  // 0x16F832
    const q = sdiv(delta, div);
    const f = Math.imul(smod(delta, div), PPQ);
    let x = sdiv(f, div);
    this.rem = (this.rem + smod(f, div)) | 0;
    if (this.rem >= div) { x = (x + 1) | 0; this.rem = (this.rem - div) | 0; }
    return (Math.imul(q, PPQ) + x) | 0;
  }

  parse(ntracks, division) {
    let status = 0;
    let maxEnd = 0;
    let time = 0;
    let last = 0;
    let trk = 1;
    while (trk <= ntracks && status === 0) {
      this.lastW = 0;
      this.st[0] = 0;
      this.st[1] = 0;
      if (this.pos + 8 > this.file.length) {
        // the K2000 would read a track header that is not there (and parse stale bytes): the editor stops here
        this.dropped.tracksMissing = ntracks - trk + 1;
        break;
      }
      const f = this.file;
      const p = this.pos;
      this.pos += 8;
      if (!(f[p] === 0x4d && f[p + 1] === 0x54 && f[p + 2] === 0x72 && f[p + 3] === 0x6b)) {
        status = 5;
      } else {
        this.flags = (this.flags & ~0x20) | 0x80;
        this.trackRem = ((f[p + 4] << 24) | (f[p + 5] << 16) | (f[p + 6] << 8) | f[p + 7]) | 0;
        time = 0;
        let acc26 = 0;
        let acc22 = 0;
        last = 0;
        this.skipCarry = 0;
        this.rem = 0;
        let nd = 0;
        let od = 0;
        if (trk > 1) {
          this.mp = this.max - this.len;
          this.buf.copyWithin(this.mp, 0, this.len);
          this.wp = 0;
          this.oldRem = this.len;
          this.len = 0;
          if (this.oldRem > 0) this.merge |= 1;
        }
        while ((this.trackRem > 0 || this.oldRem > 0) && this.len + this.oldRem < this.max && status === 0) {
          if (this.trackRem > 0 && (this.flags & 0x80)) {
            this.flags &= ~0x80;
            nd = this.vlq(true, 'trackRem');
            nd = this.scale(nd, division);
            nd = (nd + this.skipCarry) | 0;
            this.skipCarry = 0;
            nd = (nd - acc22) | 0;
          }
          if (this.oldRem > 0 && (this.merge & 1)) {
            this.merge &= ~1;
            od = this.vlq(false, 'oldRem');
            od = (od - acc26) | 0;
          }
          this.merge &= ~6;
          if (trk > 1 && this.oldRem > 0) {
            if (this.trackRem <= 0 || od < nd) this.merge |= 4;
            else if (od !== nd) this.merge |= 2;
            else {
              const b = this.buf[this.mp];
              const sm = this.st[0] & 0xf0;
              if ((b & 0xf0) === 0xc0 || (b & 0xf0) === 0xb0) this.merge |= 4;
              else if (b >= 0x80) this.merge |= 2;
              else if (sm === 0xb0 || sm === 0xc0) this.merge |= 4;
              else this.merge |= 2;
            }
          } else if (this.trackRem > 0) this.merge |= 2;
          if (this.merge & 4) {
            this.merge |= 1;
            acc22 = (acc22 + od) | 0;
            if (!(this.flags & 0x80)) { nd = (nd - acc22) | 0; acc22 = 0; }
            acc26 = 0;
            this.copyEvent(false, 'oldRem', od, 0);
            time = (time + od) | 0;
            last = od;
            od = 0;
          } else if (this.merge & 2) {
            this.flags |= 0x80;
            acc26 = (acc26 + nd) | 0;
            if (!(this.merge & 1)) { od = (od - acc26) | 0; acc26 = 0; }
            acc22 = 0;
            this.copyEvent(true, 'trackRem', nd, 1);
            time = (time + nd) | 0;
            last = nd;
            nd = 0;
          }
        }
        if (time > maxEnd) maxEnd = time;
      }
      trk++;
      if (this.len + this.oldRem >= this.max) status = 6;
    }
    this.wp = this.len;
    putVlq(this, (maxEnd - time + last) | 0);
    this.put(0xff);
    this.put(0x2f);
    this.put(0);
    return status;
  }

  copyEvent(fromFile, rem, delta, which) {                              // 0x16FFCC
    const c = this.read(fromFile);
    this.dec(rem);
    const two = (s) => [0x80, 0x90, 0xa0, 0xb0, 0xe0].includes(s & 0xf0);
    if (c < 0x80) {
      putVlq(this, delta);
      const st = this.st[which];
      if (this.lastW !== st || (this.lastW & 0xf0) === 0xf0) { this.put(st); this.lastW = st; }
      this.put(c);
      if (two(st)) { this.put(this.read(fromFile)); this.dec(rem); }
      return;
    }
    if ((c & 0xf0) !== 0xf0) this.st[which] = c;
    else this.lastW = c;
    if (c === 0xff) {
      this.meta(fromFile, rem, delta);
      this.skipCarry = this.flags & 0x40 ? delta : 0;
      return;
    }
    if (c === 0xf0 || c === 0xf7) { this.sysexEvent(fromFile, rem, delta, c); return; }
    putVlq(this, delta);
    const st = this.st[which];
    if (this.lastW !== st || (this.lastW & 0xf0) === 0xf0) {
      this.put(c);
      this.lastW = st;
      if (!fromFile && this.buf[this.mp] === 0xf8) { this.mp++; this.dec(rem); this.flags |= 8; }
      if (this.flags & 8) { this.put(0xf8); this.flags &= ~8; }
    }
    const n = two(st) ? 2 : 1;
    for (let i = 0; i < n; i++) { this.put(this.read(fromFile)); this.dec(rem); }
  }

  meta(fromFile, rem, delta) {                                          // 0x16FA1C
    this.flags &= ~0x40;
    const type = this.read(fromFile);
    this.dec(rem);
    let L = this.vlq(fromFile, rem);
    if (type === 0x2f) {
      this.flags |= 0x60;
    } else if (type === 0x51) {
      if (this.flags & 1) {
        this.flags &= ~1;
        let us = 0;
        for (let i = 0; i < 3; i++) { us = (us << 8) | this.read(fromFile); this.dec(rem); }
        this.tempo = udiv(60000000, us) & 0xffff;
        this.flags |= 0x40;
        L = (L - 3) | 0;
      }
    } else if (type === 0x58) {
      this.flags |= 0x40;
      if (this.flags & 2) {
        this.flags &= ~2;
        this.num = this.read(fromFile);
        this.dec(rem);
        const pw = this.read(fromFile);
        this.dec(rem);
        this.den = { 0: 1, 1: 2, 3: 8, 4: 16 }[pw] ?? 4;
        L = (L - 2) | 0;
      } else this.dropped.timeSig++;
    } else if (type === 0x03) {
      this.flags |= 0x40;
      if (this.flags & 0x10) {
        this.flags &= ~0x10;
        let i = 0;
        for (;;) {
          const more = L > 0;
          L = (L - 1) | 0;
          if (!more) break;
          const b = this.readFile();
          this.dec(rem);
          if (i < 16) this.name[i] = b;
          i = (i + 1) & 0xff;
        }
        this.name[16] = 0;
      } else this.dropped.name++;
    } else {
      this.flags |= 0x40;
      if (type >= 1 && type <= 7) this.dropped.text++;
      else this.dropped.other++;
    }
    const skip = !!(this.flags & 0x40);
    if (!skip) {
      putVlq(this, delta);
      this.put(0xff);
      this.put(type);
      putVlq(this, L);
    }
    for (let i = 0; i < L; i++) {
      const b = this.read(fromFile);
      this.dec(rem);
      if (!skip) this.put(b);
    }
  }

  sysexEvent(fromFile, rem, delta, c) {                                 // 0x16FE12
    putVlq(this, delta);
    if (!fromFile) {
      this.put(c);
      const copy = () => { this.put(this.read(false)); this.dec(rem); };
      while (this.buf[this.mp] !== 0xf7) {
        copy();
        while (this.buf[this.mp] & 0x80) copy();
        copy();
      }
      copy();
      if (this.buf[this.mp] === 0xf8) copy();
      copy();
      return;
    }
    const esc = c === 0xf7;
    this.put(0xf0);
    for (;;) {
      const n = this.vlq(true, rem);
      for (let i = 0; i < n - 1; i++) { this.put(this.readFile()); this.dec(rem); this.put(0); }
      let b = this.readFile();
      this.dec(rem);
      this.put(b);
      if (esc && b !== 0xf7) { this.put(0); this.put(0xf7); b = 0xf7; }
      if (b === 0xf7) { this.put(0); return; }
      // a packet continues (an F7 event): its delta stays inside the SysEx, unscaled; the F7 is dropped unread
      putVlq(this, this.vlq(true, rem));
      this.readFile();
      this.dec(rem);
    }
  }

  songName() {
    const end = this.name.indexOf(0);
    return String.fromCharCode(...this.name.slice(0, end < 0 ? this.name.length : end)).slice(0, NAME_LENGTH);
  }

  /** What the song does not keep from the file. */
  report() {
    const out = [];
    const d = this.dropped;
    if (d.timeSig) out.push(`${d.timeSig} later time signature change${d.timeSig > 1 ? 's' : ''} (a song has one time signature)`);
    if (d.text) out.push(`${d.text} text, lyric or marker event${d.text > 1 ? 's' : ''}`);
    if (d.name) out.push(`${d.name} more track name${d.name > 1 ? 's' : ''} (the first names the song)`);
    if (d.other) out.push(`${d.other} other meta event${d.other > 1 ? 's' : ''} (key signature, port, sequencer data ...)`);
    if (d.tracksMissing) out.push(`${d.tracksMissing} track${d.tracksMissing > 1 ? 's' : ''} the header lists but the file does not hold`);
    if (this.tempo > 255) out.push(`tempo ${this.tempo}: the K2000's pages show tempos up to 255`);
    return out;
  }
}

// ------------------------------------------------------------------ SMF export (0x1716DC)
/** The Master table's program on MIDI channel ch (1-16): data + 0x58 + 16 (ch - 1), word at +4. */
export function masterChannelProgram(master, ch) {
  const a = 0x58 + (ch - 1) * 16 + 4;
  return master && master.length >= a + 2 ? u16(master, a) : 0;
}
const DEFAULT_MASTER = hexBytes(MASTER_DEFAULT);

/**
 * The program a track (1-16) plays, by the rule the OS names a track with in its SMF export (0x170E60): its first bank
 * select (CC 0 or 32, or a program change 100-109) and program change give bank x 100 + program (a program change
 * alone: that program); without a program change, the Master table's program on its channel (the track's Channel,
 * default the track's number). 0 / null: none.
 */
export function trackProgram(data, track, { master = null, channel = track } = {}) {
  const w = new SmfWriter(data, '', 1, {}, false);
  w.rp = 0; // the export's read position (tested for bit 7 while stepping over SysEx): the tempo's high byte here
  let bank, prog;
  try { bank = s8(w.scan(0xb0, track - 1, 0xfe)); prog = s8(w.scan(0xc0, track - 1, 0xff)); } catch { return null; }
  if (bank >= 0 && bank <= 9 && prog >= 0 && prog < 100) return bank * 100 + prog;
  if (prog >= 0 && prog < 100) return prog;
  return masterChannelProgram(master || DEFAULT_MASTER, channel) || null;
}

/** Names of programs for the export without a K2000: the ROM's (setup ROM V1.30), drum programs in parentheses. */
export function romProgramInfo(id) {
  const name = ROM_PROGRAMS[id];
  return name === undefined ? null : { name, inRam: false, drum: ROM_DRUM_PROGRAMS.includes(id) };
}

/** The object display 0x141E38 as the export uses it: "<id> <name>" padded with spaces to 22 characters. */
export function programDisplay(id, info, { drumChannel = false } = {}) {
  let t;
  if (!id) t = '0 None';
  else if (!info) t = `${id} Not Found`;
  else {
    const n = info.name === '' ? 'Unnamed' : info.name;
    t = `${id}${info.inRam ? '*' : ' '}${info.drum && !drumChannel ? `(${n})` : n}`;
  }
  return t.padEnd(22, ' ');
}

class ExportError extends Error {}

/**
 * A song as a Standard MIDI File, written as the K2000 saves it (Disk mode, Save as SMF): type 0 (one track) or type 1
 * (a tempo track and one track per MIDI channel, 17 in all), 768 ticks per quarter note, tempo and time signature,
 * each channel track named after its program.
 * ctx: {program(id) -> {name, inRam, drum} | null (default: the ROM's programs), master: the Master table's data
 * (default: the OS's), drumChannel: the K2000's current channel is its drum channel (no parentheses)}.
 * exact: also make the OS's mistakes: it keeps the low 16 bits of each time gap (signed: 32767 ticks at most), and
 * it counts the last gap of each SysEx packet twice (a SysEx recorded with time between its bytes gets longer).
 * Throws when the K2000 itself could not write the song.
 */
export function exportSmf(song, type, ctx = {}, { exact = false } = {}) {
  const w = new SmfWriter(song.data, song.name, type ? 1 : 0, ctx, exact);
  return w.run();
}

class SmfWriter {
  constructor(data, name, type, ctx, exact) {
    this.d = data;
    this.end = data.length + (data.length & 1);
    this.name = name;
    this.type = type;
    this.ctx = ctx;
    this.exact = exact;
    this.out = [];
    this.lastW = 0;             // a5+0x5D62 (never cleared by the OS; a fresh K2000 has 0)
    this.common = commonOffset(data) >= 0 ? decodeSong(data).common : null;
  }

  byte(a) {
    if (a >= this.d.length) throw new ExportError('the song\'s events run past its end (the K2000 would read whatever lies after it)');
    return this.d[a];
  }

  w(b) { if (!this.skip) { this.out.push(b & 0xff); this.tlen++; } }

  vlqOut(v) {                                                          // 0x170B16
    if (this.skip) return;
    v |= 0;
    let buf = v & 0x7f;
    while ((v >>= 7) > 0) buf = ((buf << 8) | 0x80) + (v & 0x7f);
    for (;;) {
      this.w(buf & 0xff);
      if (buf & 0x80) buf >>= 8;
      else break;
    }
  }

  readVlq(ptr) {                                                       // 0x16F9D2 at the pointer named ptr
    let v = 0;
    for (;;) {
      const b = this.byte(this[ptr]++);
      if (b & 0x80) v = ((v | (b & 0x7f)) << 7) | 0;
      else return (v | b) | 0;
    }
  }

  gap(v) { return this.exact ? (v << 16) >> 16 : v; }                   // ext.l d0 after each read (0x171818)

  run() {
    const o = this.out;
    o.push(0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, this.type, 0, 0, 3, 0);   // 0x170F9C
    this.ntracks = 0;
    this.skip = false;
    for (let T = this.type ? -1 : 15; T < 16; T++) {
      this.hdrPending = true;
      this.skip = false;
      this.wrote = false;
      this.eot = false;
      this.tlen = 0;
      this.rp = 2;
      let delta = 0;
      let acc = 0;
      this.status = 0;
      while (this.rp < this.end && !this.eot) {
        delta = this.gap(this.readVlq('rp'));
        if (this.byte(this.rp) >= 0x80) {
          this.status = this.d[this.rp++];
          if (this.byte(this.rp) & 0x80) this.rp++;
        }
        if (this.type) {
          const s = this.status;
          if (T < 0) this.skip = s < 0xf0;
          else if (s === 0xff) this.skip = this.byte(this.rp) !== 0x2f;
          else this.skip = s >= 0xf0 || (s & 0x0f) !== T;
        }
        if (this.skip) acc = (acc + delta) | 0;
        else { delta = (delta + acc) | 0; acc = 0; }
        if (this.hdrPending && (T < 0 || !this.skip)) {
          this.trackHeader(T);
          this.hdrPending = false;
          this.wrote = true;
        }
        // a SysEx left out of a channel track still takes the time between its bytes (the OS forgets it)
        const sxTime = this.skip && this.status === 0xf0 && !this.exact ? this.sysexTime() : 0;
        this.event(delta);
        acc = (acc + sxTime) | 0;
      }
      if (this.wrote) {
        this.skip = false;
        if (!this.eot) { this.vlqOut(delta); this.w(0xff); this.w(0x2f); this.w(0); }
        const n = this.tlen - 8;
        o[this.lenPos] = (n >>> 24) & 0xff;
        o[this.lenPos + 1] = (n >> 16) & 0xff;
        o[this.lenPos + 2] = (n >> 8) & 0xff;
        o[this.lenPos + 3] = n & 0xff;
      }
    }
    o[11] = this.ntracks & 0xff;
    return Uint8Array.from(o);
  }

  trackHeader(T) {                                                     // 0x171042
    this.tlen = 0;
    const skip = this.skip;
    this.skip = false;
    this.w(0x4d); this.w(0x54); this.w(0x72); this.w(0x6b);
    this.lenPos = this.out.length;
    this.w(0); this.w(0); this.w(0); this.w(this.common ? 0x23 : 0x1b);
    this.ntracks++;
    if (this.ntracks === 1) this.nameMeta(this.name);
    else this.nameMeta(this.channelName(T));
    if (this.ntracks === 1) {
      const tempo = u16(this.d, 0);
      if (tempo) {
        const us = sdiv(60000000, tempo);
        this.w(0); this.w(0xff); this.w(0x51); this.w(3); this.w(us >> 16); this.w(us >> 8); this.w(us);
        if (this.common) {
          const den = this.common[27];
          const [pw, clocks] = { 1: [0, 0x60], 2: [1, 0x30], 8: [3, 0x0c], 16: [4, 6], 32: [5, 3] }[den] || [2, 0x18];
          this.w(0); this.w(0xff); this.w(0x58); this.w(4); this.w(this.common[24]); this.w(pw); this.w(clocks); this.w(8);
        }
      }
    }
    this.skip = skip;
  }

  nameMeta(text) {                                                     // 0x170C24: the text and its NUL
    const bytes = [...text].map((ch) => ch.charCodeAt(0) & 0xff);
    const n = bytes.indexOf(0) < 0 ? bytes.length : bytes.indexOf(0);
    if (!n) throw new ExportError('the K2000 cannot save a song without a name as a MIDI file');
    this.w(0); this.w(0xff); this.w(0x03); this.w(n + 1);
    for (let i = 0; i < n; i++) this.w(bytes[i]);
    this.w(0);
  }

  /** The bank (B0 / 0xFE) or program (C0 / 0xFF) of channel ch, as 0x170CE0 finds it; 0xFF: none. */
  scan(type, ch, mode) {
    const d = this.d;
    let out = 0xff;
    let p = 2;
    let st = 0;
    const at = (a) => (a < d.length ? d[a] : 0);
    while (out === 0xff && p < this.end) {
      // VLQ (past the song's end the OS reads the memory manager's next block: a free block, zeros here)
      while (at(p) & 0x80) p++;
      p++;
      if (at(p) >= 0x80) {
        st = at(p++);
        if (at(p) & 0x80) p++;
      }
      const first = at(p);
      if (st >= 0xf0) {
        if (st === 0xff) {
          p++;
          const len = at(p);
          p += len;
        } else if (st === 0xf0 || st === 0xf7) {
          // steps over the SysEx two bytes at a time (it takes each delta for one byte; and tests bit 7 of the export's
          // own read position, which never has it here); past the song's end it finds nothing more
          for (;;) {
            if (p >= this.end) return out;
            if (at(p) === 0xf7) break;
            if (at(this.rp) & 0x80) throw new ExportError('the K2000 would hang naming a track');
            p += 2;
          }
        }
        p++;
        continue;
      }
      const c = st & 0x0f;
      st &= 0xf0;
      if (st === 0xc0) {
        if (c === ch) {
          if (mode === 0xfe) { if (first >= 100 && first <= 109) out = first - 100; } else if (st === type) out = first;
        }
      } else if (st === 0xb0) {
        p++;
        if (c === ch && st === type && (first === 0 || first === 0x20)) out = at(p);
      } else if ([0x80, 0x90, 0xa0, 0xe0].includes(st)) p++;
      p++;
    }
    return out;
  }

  channelName(T) {                                                     // 0x170E60
    let bank = s8(this.scan(0xb0, T, 0xfe));
    const prog = s8(this.scan(0xc0, T, 0xff));
    let byId = false;
    if (bank >= 0 && bank <= 9 && prog >= 0 && prog < 100) byId = true;
    else if (prog >= 0 && prog < 100) { bank = 0; byId = true; }
    const lookup = this.ctx.program || romProgramInfo;
    if (!byId) {
      const id = masterChannelProgram(this.ctx.master || DEFAULT_MASTER, T + 1);
      return programDisplay(id, id ? lookup(id) : null, { drumChannel: !!this.ctx.drumChannel });
    }
    const id = bank * 100 + prog;
    const p = id ? lookup(id) : null;
    if (p) return p.name;
    return `bank ${String(bank).padStart(2, ' ')} prog ${String(prog).padStart(2, ' ')}`;
  }

  event(delta) {                                                       // 0x171598
    this.vlqOut(delta);
    const s = this.status;
    if (!this.skip && (this.lastW !== s || (this.lastW & 0xf0) === 0xf0)) { this.w(s); this.lastW = s; }
    let n;
    const k = s & 0xf0;
    if (k === 0xf0) {
      if (s === 0xf0) { this.sysex(); return; }
      if (s === 0xf7) throw new ExportError('a stored F7 event (the K2000 stops saving there)');
      if (s === 0xff) {
        if (this.byte(this.rp) === 0x2f) {
          this.eot = true;
          this.w(0x2f);
          this.w(0);
          return;
        }
        n = this.byte(this.rp + 1) + 2;
      } else n = 0;
    } else n = [0x80, 0x90, 0xa0, 0xb0, 0xe0].includes(k) ? 2 : 1;
    for (let i = 0; i < n; i++) this.w(this.byte(this.rp++));
  }

  /** The ticks between the bytes of the SysEx at the read position. */
  sysexTime() {
    let p = this.rp;
    let t = 0;
    if (this.byte(p) & 0x80) p++;
    while (this.byte(p) !== 0xf7) {
      p++;
      let v = 0;
      for (;;) {
        const b = this.byte(p++);
        v = v * 128 + (b & 0x7f);
        if (!(b & 0x80)) break;
      }
      t += v;
    }
    return t;
  }

  /** Data bytes of the next packet: until the time since its start passes 12 ticks or F7 (0x1713FE). */
  packet(from) {
    let p = from;
    let n = 0;
    let acc = 0;
    const save = this.sp;
    this.sp = p;
    while (acc <= 12 && this.byte(this.sp) !== 0xf7) {
      this.sp++;
      n++;
      acc = (acc + this.gap(this.readVlq('sp'))) | 0;
    }
    p = this.sp;
    this.sp = save;
    return { n, acc };
  }

  copyPacket(n) {                                                      // 0x171450
    for (let i = 1; i <= n; i++) {
      this.w(this.byte(this.rp++));
      if (i < n) while (this.byte(this.rp++) & 0x80);
    }
  }

  sysex() {                                                            // 0x17149E
    let { n, acc } = this.packet(this.rp);
    this.vlqOut(n);
    if (n > 0) this.copyPacket(n);
    let done = false;
    while (!done) {
      const d = this.gap(this.readVlq('rp'));
      if (this.exact) acc = (acc + d) | 0;
      const gapBefore = acc;
      ({ n, acc } = this.packet(this.rp));
      if (this.byte(this.rp) === 0xf7) { done = true; n = 1; }
      this.vlqOut(gapBefore);
      this.w(0xf7);
      this.vlqOut(n);
      this.copyPacket(n);
    }
    if (this.byte(this.rp) & 0x80) this.rp++;
    this.rp++;
  }
}

export { ImportError, ExportError };
