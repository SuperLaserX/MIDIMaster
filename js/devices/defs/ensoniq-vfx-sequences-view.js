// Sequences page of the Ensoniq SD-1 and VFX-SD: the page of the SQ-1 (ensoniq-sq-sequences-view.js) over this memory, where each of the 60
// places holds a sequence or a song. A place's tracks in full are the Tracks page while the unit plays it.
import { toast } from '../../core/ui/dom.js';
import { programChoices } from '../generic/program-list.js';
import { sequencesView as page, toSmf as smf, withNotes as notesInto, NOT_USED } from './ensoniq-sq-sequences-view.js';
import { link, sameMemory, safe, frame, command, body, isVfx, initHeader, TYPE, MODELS } from './ensoniq-vfx-common.js';
import { packedField, programOptions, STATUS, NONE } from './ensoniq-vfx-params.js';
import { pct } from './ensoniq-sq-params.js';
import * as Q from './ensoniq-vfx-sequences.js';

const field = packedField(Q.TRACKS_AT), NAMES = { sound: 'program', status: 'status', channel: 'channel', volume: 'volume' };
const kindFor = (M) => ({
  Q: Q.forModel(M), link, sameMemory: (a, b) => sameMemory(safe(M, TYPE.places, a), safe(M, TYPE.places, b)), bars: Q.BARS, beats: 16, tempo: Q.TEMPO, name: 11, blank: Q.buildData([], 0),
  sequences: [0, Q.PLACES], songs: [0, Q.PLACES], replaces: 'sequence and song',
  save: (mem) => [...command(0, 0x0c, ...Q.memorySize(mem)), ...frame(0, TYPE.places, mem)],
  find(msgs) {
    const m = msgs.find((x) => isVfx(x, TYPE.places));
    if (!m) return null;
    const file = body(m);
    let mem = file;
    try { mem = safe(M, TYPE.places, file); } catch { return file; } // the page says what is wrong with it
    if (mem !== file) toast(`Adapted to the ${M.name}: sounds, controllers and effect settings it cannot take were changed.`, 'info', 6000);
    return mem;
  },
  header: (name, song) => initHeader(name.replace('SEQUENCE', 'SEQ'), song, M),
  statuses: STATUS,
  track(h, t) {
    const v = Object.fromEntries(Object.entries(NAMES).map(([k, n]) => [k, field(t, n).get(h)]));
    return { ...v, sound: v.sound === NONE ? NOT_USED : String(v.sound), on: Q.trackOn(h, t) };
  },
  setTrack(h, t, k, v) { if (k === 'on') Q.setTrackOn(h, t, v); else field(t, NAMES[k]).set(h, k === 'sound' ? (v === NOT_USED ? NONE : Number(v)) : v); },
  firstSound: '120', // the first program of the ROM
  volume: { max: 99, show: pct, value: (v) => Math.min(127, Math.ceil((v * 128 - 32) / 100)) },
  sounds(g) {
    const all = programChoices(g.ctx, { object: 'program', ...programOptions(M) }).filter(([v]) => v !== NONE);
    return ['Internal', 'Cartridge', 'ROM', 'ROM 2'].map((name, b) => [name, all.slice(b * 60, (b + 1) * 60).map(([v, l]) => [String(v), l])]).filter(([, list]) => list.length);
  },
});
const KIND = kindFor(MODELS.sd1);
export const toSmf = (x, M = MODELS.sd1) => smf(x, kindFor(M));
export const withNotes = (x, notes, tempo) => notesInto(x, notes, tempo, KIND);
export const sequencesView = (root, g, M) => page(root, g, M, { kind: kindFor(M) });
