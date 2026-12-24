// The demo's own song and style for the simulated QY70 (written for MIDIMaster).

import * as F from './yamaha-qy700-files.js';
import * as Q from './yamaha-qy70-format.js';

const { SONG_FIELDS: SF, STYLE_FIELDS: YF, setField: set } = Q;
const BAR = F.PPQ * 4, S16 = F.PPQ / 4;
const drums = (bars) => Array.from({ length: bars }, (_, m) => [
  ...[0, 4, 8, 12].map((s) => ({ s, note: 36, vel: 110 })), ...[4, 12].map((s) => ({ s, note: 38, vel: 100 })),
  ...[2, 6, 10, 14].map((s) => ({ s, note: s === 14 ? 46 : 42, vel: 80 })),
].sort((a, b) => a.s - b.s).map((e) => ({ tick: m * BAR + e.s * S16, note: e.note, vel: e.vel, gate: 60 }))).flat();
const bass = (roots) => roots.flatMap((n, m) => [0, 3, 6, 10, 12].map((s, i) => ({ tick: m * BAR + s * S16, note: n + (i === 3 ? 12 : 0), vel: 96, gate: 100 })));
const chords = (list) => list.flatMap((c, m) => c.map((note) => ({ tick: m * BAR, note, vel: 72, gate: BAR - 40 })));

export function demoSong(no) {
  const x = Q.emptySong(no), b = x.setup, put = (t, events, bars) => { x.tracks[t] = F.writeTrack({ events, length: bars * BAR }); };
  set(b, SF.name, 0, 'DEMO');
  set(b, SF.program, 1, 38); set(b, SF.program, 2, 89);
  for (const [d, v] of [[SF.bankMsb, 127], [SF.partMode, 2]]) set(b, d, 9, v);
  put(1, bass([36, 33, 29, 31]), 4); put(2, chords([[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]]), 4); put(9, drums(4), 4);
  x.tracks[Q.PATTERN_TRACK] = Q.writePatterns({ items: [{ measure: 0, style: 126, section: 0 }, { measure: 4, style: 0, section: 1 }], measures: 8 });
  x.tracks[Q.METER_TRACK] = F.writeMeters({ items: [{ measure: 0, meter: 0x1c }], measures: 8 });
  x.tracks[Q.CHORD_TRACK] = Q.writeChords({ items: [{ beat: 0, push: 0, root: 0, type: 1, bass: 12, bassType: 0x1c }, { beat: 16, push: 0, root: 9, type: 6, bass: 12, bassType: 0x1c }], beats: 32 });
  return x;
}
export function demoStyle(no) {
  const x = Q.emptyStyle(no), b = x.setup;
  const phrase = (i, o, events) => { x.phrases[i] = F.writePhrase({ name: 'User', measures: 1, meter: 0x1c, bank: [0, 0], program: 0, high: 127, low: 0, highKey: 7, retrigger: 1, type: 0x14, root: 0, chord: 0, tempo: 120, spare: [0, 0], ...o, events, length: BAR }); };
  set(b, YF.name, 0, 'DEMO');
  phrase(0, { bank: [127, 0], type: 0x03, retrigger: 0 }, drums(1));
  phrase(3, { type: 0x12, program: 38 }, bass([36]));
  phrase(4, { program: 89 }, chords([[60, 64, 67, 71]]));
  for (const s of [1, 2]) { set(b, YF.measures, s, 0); for (const [t, u] of [[0, 0], [3, 3], [4, 4]]) { set(b, YF.category, s * 8 + t, Q.USER); set(b, YF.phrase, s * 8 + t, u); } }
  return x;
}
