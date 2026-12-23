// Sequences page of the Ensoniq TS-10 and TS-12: the page of the SQ-1 (ensoniq-sq-sequences-view.js) over this memory, where
// each of the 60 places holds a sequence or a song. A place's tracks in full are the Tracks page while the unit plays it.
import { programChoices } from '../generic/program-list.js';
import { sequencesView as page, toSmf as smf, withNotes as notesInto, NOT_USED } from './ensoniq-sq-sequences-view.js';
import { link, sameMemory, frame, command, body, isTs, initHeader, TYPE } from './ensoniq-ts-common.js';
import { packedField, programOptions, STATUS, BANKS, PLACES, USER_BANKS, NONE, SAMPLED } from './ensoniq-ts-params.js';
import * as Q from './ensoniq-ts-sequences.js';

const field = packedField(Q.TRACKS_AT), NAMES = { sound: 'program', status: 'stat', channel: 'chan', volume: 'mix' };
const KIND = {
  Q, link, sameMemory, bars: Q.BARS, beats: 16, tempo: Q.TEMPO, name: 11, blank: Q.buildData([], 0),
  sequences: [0, Q.PLACES], songs: [0, Q.PLACES], replaces: 'sequence and song',
  save: (mem) => [...command(0, 0x0a, ...Q.memorySize(mem)), ...frame(0, TYPE.places, mem)],
  find: (msgs) => { const m = msgs.find((x) => isTs(x, TYPE.places)); return m ? body(m) : null; },
  header: (name, song) => initHeader(name.replace('SEQUENCE', 'SEQ'), song),
  statuses: STATUS,
  track(h, t) {
    const v = Object.fromEntries(Object.entries(NAMES).map(([k, n]) => [k, field(t, n).get(h)]));
    return { ...v, sound: v.sound === NONE ? NOT_USED : String(v.sound), on: Q.trackOn(h, t) };
  },
  setTrack(h, t, k, v) { if (k === 'on') Q.setTrackOn(h, t, v); else field(t, NAMES[k]).set(h, k === 'sound' ? (v === NOT_USED ? NONE : Number(v)) : v); },
  firstSound: String(USER_BANKS * PLACES),
  volume: { max: 127, show: (v) => v, value: (v) => v },
  sounds(g, _M, now) {
    const all = programChoices(g.ctx, { object: 'program', ...programOptions });
    return [...(now === String(SAMPLED) ? [['', [[now, 'Sampled sound']]]] : []), ...BANKS.map((name, b) => [name, all.slice(b * PLACES, (b + 1) * PLACES).map(([v, l]) => [String(v), l])])];
  },
};
export const toSmf = (x) => smf(x, KIND);
export const withNotes = (x, notes, tempo) => notesInto(x, notes, tempo, KIND);
export const sequencesView = (root, g, M) => page(root, g, M, { kind: KIND });
