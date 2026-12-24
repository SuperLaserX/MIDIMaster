// Yamaha QY300: a song over MIDI. The unit has no song dump of its own, but it takes the one of the QY20 (yamaha-qy20-song.js: the
// form of the messages and tracks), and that is what this file writes: four note tracks, the name, the tempo, the time signatures and
// the chords. It goes into the song the unit shows, which has to be empty. Read out of its operating system and played back in it
// (docs/devices/yamaha-qy300.md, tests/yamaha-qy300-emu.test.js). It does not use the voices, volumes and patterns of a QY20 song.
import * as Q from './yamaha-qy20-song.js';

export const TRACKS = Q.TRACKS, NAME = Q.NAME, MIN_TEMPO = 25, MAX_TEMPO = 255;
export const { measuresOf, measureAt } = Q;
export const newSong = () => ({ name: 'NEW SONG', tempo: 120, tracks: Array.from({ length: TRACKS }, () => null), meters: [], chords: [], measures: 1 });
/** The controllers its tone generator takes (its bank is always 0, and pressure does nothing). */
const UNIT = { controls: new Set([1, 7, 10, 11, 64, 66, 84, 91, 120, 121, 123]) };

/** The two messages that put a song into the empty song the unit shows. */
export const songMessages = (song, ctx = {}) => Q.songDump({ ...Q.emptySong(), name: song.name, tempo: Math.max(MIN_TEMPO, Math.min(MAX_TEMPO, song.tempo)), tracks: [...song.tracks.map((t, i) => Q.writeTrack(i, t, UNIT)), Q.writeBacking(song)] }, { deviceId: ctx.deviceId ?? 0 });
/** Is a message part of such a song? */
export const isSong = (raw) => raw[0] === 0xf0 && raw[1] === 0x43 && !(raw[2] & 0xf0) && (raw[3] === 0x7e || raw[3] === 0x0a) && /^LM  00(86|18)/.test(String.fromCharCode(...raw.slice(6, 14)));

/** Notes the unit can hold at once while it plays, all tracks together; it leaves out a note that starts while 32 are held (its
 *  table of sounding notes at 1353CE has 32 places, all of its tracks share it). Not a matter of how fast the song was sent. */
export const HELD = 32;
/**
 * The notes the unit will leave out, on the safe side: [{ track, tick, note }]. Where one note ends as the next starts, its place is
 * free in time or not as the unit gets to it, so here it is not.
 */
export function leftOut(song) {
  const list = song.tracks.flatMap((t, track) => (t?.events ?? []).filter((e) => e.note !== undefined && e.vel).map((e) => ({ track, tick: e.tick, note: e.note, at: Math.round(e.tick / 5), gate: Q.gateSteps(e.gate) })));
  list.sort((a, b) => a.at - b.at || a.track - b.track); // (a stable sort: the order in the track stays)
  let ends = []; const out = [];
  for (const { at, gate, ...n } of list) { ends = ends.filter((x) => x >= at); if (ends.length < HELD) ends.push(at + gate); else out.push(n); }
  return out;
}

// ------------------------------------------------------------------ from a MIDI file
/** { name, tempo, meters, chords, sources: [{ label, notes, channel, events, length }], report } */
export const fromMidi = (bytes, name = '') => Q.fromMidi(bytes, name, { model: 'QY300', min: MIN_TEMPO, max: MAX_TEMPO });
/** The first four tracks that are not drums: a QY300 song track plays drums only when its output is set to channel 10 on the unit. */
export const suggest = (sources) => { const list = sources.map((_s, i) => i).filter((i) => sources[i].channel !== 9).slice(0, TRACKS); return Array.from({ length: TRACKS }, (_, i) => list[i] ?? -1); };
