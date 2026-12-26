// Yamaha RX15 (1984): 100 patterns and 10 songs for its thirteen pads. Made from its OS 1.0, which loads and saves the editor's recordings in an
// emulator (tools/yamaha/rx15_emu.mjs, tests/yamaha-rx15-emu.test.js); docs/devices/yamaha-rx15.md.
//
// It has no SysEx: its memory goes to a cassette and comes from one, here as WAV files (yamaha-rx-tape.js). Notes play its pads over MIDI.
import { rxEditor, each } from './yamaha-rx.js';
import * as F from './yamaha-rx15-format.js';

const NAME = 'RX15';
const u = {
  name: NAME, id: 'yamaha-rx15', F, def: () => def, songText: (i) => String(i).padStart(2, '0'), tapeOnly: true, notes: () => F.NOTES,
  marks: [[200, 'Repeat'], [201, 'Tempo change']],
  step: (r) => (r.pattern !== undefined ? { pattern: r.pattern, a: 1, b: 1 } : r.tempo !== undefined ? { pattern: 201, a: r.tempo, b: 1 } : { pattern: 200, a: r.times, b: r.to }),
  row: (x) => (x.pattern === 201 ? { tempo: Math.max(-50, Math.min(50, x.a ?? 0)) } : { to: Math.max(1, x.b ?? 1), times: Math.max(1, x.a ?? 1) }),
  columns: [{ key: 'a', label: 'Times / tempo change', min: -50, max: 99, initial: 1 }, { key: 'b', label: 'From part', min: 1, max: 255, initial: 1 }],
  lists: {
    patterns: [
      ['Beats', (pick, p, set, _c, t) => pick(each(99, (i) => [i + 1, String(i + 1)]), p.beats, `Beats of a bar of ${t}`, (v) => set({ beats: v }))],
      ['Beat length', (pick, p, set, _c, t) => pick(F.UNITS.map(([n], i) => [i, `1/${n}`]), p.unit, `Length of a beat of ${t}`, (v) => set({ unit: v }))],
      ['Bars', (pick, p, set, _c, t) => pick(each(99, (i) => [i + 1, String(i + 1)]), p.bars, `Bars of ${t}`, (v) => set({ bars: v }))],
    ],
    songs: [],
  },
  texts: {
    noAnswer: '', notTaken: '',
    tapeIn: 'On the RX15: hold FUNCTION and press 1, then 3 (SAVE), and YES twice, while the computer records its cassette output as a WAV.',
    tapeOut: `On the ${NAME}: hold FUNCTION and press 1, then 4 (LOAD), and YES twice; then play the file into its cassette input. It replaces all patterns and songs.`,
    pattern: 'A hit is plain or accented: velocities from 90 up are accents. Bars, meter and copy: Pattern list page. Its swing and tempo stay on the unit.',
    song: 'A row is a pattern or a mark. Repeat: goes back to the part given in "From part" that many more times; parts are counted without the marks. Tempo change: faster or slower from there on, by up to 50.',
    transport: `The ${NAME} plays the pattern or song in its display. It needs its clock on MIDI (FUNCTION 0).`,
    preview: `Editor plays: the notes go to the ${NAME}'s pads. It needs RECEIVE on AVAIL (FUNCTION 8) and the notes it was made with.`,
    lists: 'Meters, copy and clear. The hits are edited on the Pattern page, the rows of a song on the Song page.',
    memory: `All patterns and songs. The ${NAME} has no SysEx: they come from a recording of its cassette output, and go back as one. Not in it: levels, pans, notes, tempo and swing, which stay on the ${NAME}.`,
  },
};
/** The demo: a plain beat of two patterns, and a song of them. */
function demo() {
  const m = F.empty(), beat = (extra) => F.withHits({ ...F.emptyPattern(), bars: 2 }, each(16, (i) => ({ tick: 24 * i, inst: 9, acc: i % 4 === 0 })).concat([0, 120, 192, 312, ...extra].map((tick) => ({ tick, inst: 8 })), [48, 144, 240, 336].map((tick) => ({ tick, inst: 6, acc: true }))));
  m.patterns[0] = beat([]); m.patterns[1] = beat([360, 372]); m.songs[0] = { ...F.emptySong(), rows: [{ pattern: 0 }, { to: 1, times: 2 }, { pattern: 1 }] };
  return F.build(m);
}
const R = rxEditor({ ...u, demo }), { E } = R;
const def = {
  coverage: `Edits the ${NAME}'s 100 patterns and 10 songs in recordings of its cassette output (WAV files), which it loads again. It has no SysEx: levels, pans, notes and settings are set on the unit. Checked with its own OS 1.0 in an emulator, not on hardware.`,
  noSysex: true, deviceId: false, identity: false, sds: false,
  unitSetup: [
    { name: 'CASSETTE CONTROL', value: 'SAVE TO TAPE', where: 'FUNCTION 1, then 3', need: 'opening its patterns and songs here.', required: true, more: 'Record its cassette output as an uncompressed WAV. YES starts it. LOAD (4) takes a file saved here.' },
    { name: 'RECEIVE', value: 'AVAIL', where: 'FUNCTION 8', need: 'playing its pads over MIDI.', more: 'With OMNI ON, or its RECEIVE CH on the channel used here.' },
    { name: 'Sync clock', value: 'MIDI', where: 'FUNCTION 0', need: 'Start and Stop from the editor.' },
  ],
  describe: () => null, recognise: () => false, isOwn: () => false, isRequest: () => false, libraryItems: () => [],
  simulate: () => ({ state: {}, handle: () => [] }), pages: [R.listsPage], groove: R.groove, objects: [R.memory],
  midiNotes: [
    'No SysEx. Its patterns and songs travel as cassette recordings only.',
    'Notes play its pads by its own note numbers (51 RIM, 53 TOM1, 50 TOM2, 59 HHOP, 62 RIDE, 56 SHAK, 52 SD, 48 TOM3, 45 BD, 57 HHCL, 60 CRSH, 54 CLAP, 55 COWB when it was made). The velocity sets the level.',
    'Its pads and patterns send notes, each pad on its own channel.',
    'Start, Stop, Continue and MIDI clock run it with its clock on MIDI. Song Select picks a song.',
  ],
};
export default def;
export const _test = { R, E, u, demo };
