// Yamaha RX21 (1985): 56 patterns, 44 preset patterns and 4 songs for its nine sounds. Made from its OS 1.0, which answers the editor in an
// emulator (tools/yamaha/rx21_emu.mjs, tests/yamaha-rx21-emu.test.js); docs/devices/yamaha-rx21.md.
//
// One dump: the whole memory. It is sent and taken only while the display shows SYS INFO AVAIL, and has no SysEx channel. A cassette recording holds the same bytes.
import { lmSimulator, YAMAHA } from './yamaha-lm.js';
import { rxEditor, each } from './yamaha-rx.js';
import { firmwarePresets, withFirmware } from './firmware-presets.js';
import * as F from './yamaha-rx21-format.js';

const NAME = 'RX21', FIRST = F.OWN, COUNT = 44, DIR = 2 * COUNT;
/** The notes that play its sounds: fixed. */
export const NOTES = [45, 53, 52, 48, 50, 59, 60, 57, 54];

// ------------------------------------------------------------------ the preset patterns: 44 words, then blocks as in the memory
/** Length (16 less the low four bits, in sixteenths) and quantize of the presets 56-99, so that a song knows how long they last. */
const HEADS = '0C08040080808080808090808080808090808090909080808080808080A0A0808080808080A0A08090908084';
const head = (i) => parseInt(HEADS.slice(2 * i, 2 * i + 2), 16), blocks = (hi) => (hi & 0x80 ? (hi & 0x10 && 16 - (hi & 15) > 8 ? 2 : 1) : 0);
const SIZE = DIR + F.BLOCK * each(COUNT, (i) => blocks(head(i))).reduce((a, b) => a + b, 0);
/** They lie where 44 words have these heads and count the blocks up. */
function presetsIn(image) {
  search: for (let at = 0; at + SIZE <= image.length; at++) {
    for (let i = 0, n = 0; i < COUNT; i++) { const hi = head(i); if (image[at + 2 * i] !== hi || (hi & 0x80 && image[at + 2 * i + 1] !== n)) continue search; n += blocks(hi); }
    return image.slice(at, at + SIZE);
  }
  return null;
}
export const firmware = firmwarePresets({ id: 'yamaha-rx21', unit: NAME, what: 'preset patterns 56-99', file: 'its program ROM (32 KB)', shipped: () => null, size: SIZE, find: presetsIn });
const presetHead = (i) => F.patternIn(null, head(i - FIRST) & 0x7f, 0, 0);
const preset = (i) => { const hi = head(i - FIRST), t = firmware.tables(); return !(hi & 0x80) ? presetHead(i) : t ? F.patternIn(t, hi, t[2 * (i - FIRST) + 1], DIR) : null; };

// ------------------------------------------------------------------ the editor
const u = {
  name: NAME, id: 'yamaha-rx21', F, def: () => def, songText: (i) => String(i + 1), notes: () => NOTES,
  presets: { from: FIRST, count: COUNT, item: preset, ticks: (i) => F.patternTicks(presetHead(i)), none: 'The preset patterns are in the unit only. Load from firmware (Whole memory page) opens your copy of its program ROM.' },
  marks: [[200, 'Repeat from here'], [201, 'Repeat to here']],
  step: (r) => (r.pattern !== undefined ? { pattern: r.pattern, a: 1 } : r.start ? { pattern: 200, a: 1 } : { pattern: 201, a: r.times }),
  row: (x) => (x.pattern === 200 ? { start: 1 } : { times: Math.max(1, Math.min(99, x.a ?? 1)) }),
  columns: [{ key: 'a', label: 'Times', min: 1, max: 99, initial: 1 }],
  lists: {
    patterns: [
      ['Length', (pick, p, set, _c, t) => pick(each(16, (i) => [i + 1, `${i + 1}/16`]), p.cells, `Length of ${t}`, (v) => set({ cells: v }))],
      ['Quantize', (pick, p, set, _c, t) => pick(F.QUANTIZE.map(([n], i) => [i, n]), p.q, `Quantize of ${t}: its hits move to these steps`, (v) => set({ q: v }))],
    ],
    songs: [],
  },
  texts: {
    tapeOut: 'On the RX21: CASSETTE, INS/LOAD, then +1/YES; then play the file into its cassette input. It replaces all patterns and songs.',
    noAnswer: 'Press its MIDI key until it shows SYS INFO AVAIL, and leave that page open.',
    notTaken: 'It takes it only while it shows SYS INFO AVAIL: press its MIDI key until then, and send again.',
    before: 'Its display must show SYS INFO AVAIL.',
    pattern: 'All hits of a pattern lie on one quantize. The editor takes the one that moves the hits least. An accent (velocity from 90 up) counts for all sounds of its step. Length and copy: Pattern list page.',
    song: 'A row is a pattern or a mark. Repeat to here: goes back to Repeat from here that many more times. A repeat inside another one does not work on the unit.',
    transport: `The ${NAME} plays the pattern or song in its display. It needs CLOCK: MIDI (MIDI key).`,
    preview: `Editor plays: the notes go to the ${NAME}. It plays them only while its display shows CH INFO AVAIL (MIDI key), and on its receive channel. Read and send need SYS INFO AVAIL, one page further.`,
    lists: 'Lengths, quantize, copy and clear. The hits are edited on the Pattern page, the rows of a song on the Song page. Nothing is written until Send.',
    memory: `All 56 patterns and 4 songs, as read. Not in it: the levels, the tempo, the clock and the receive channel, which are set on the ${NAME}.`,
  },
};
const R = rxEditor(u);
/** Something to show in the demo: a plain beat, and a song of it. */
function demo() {
  const m = F.empty();
  m.patterns[0] = F.withHits(F.emptyPattern(), each(8, (i) => ({ tick: 24 * i, inst: 7, acc: i % 4 === 0 })).concat([0, 84, 96].map((tick) => ({ tick, inst: 0 })), [48, 144].map((tick) => ({ tick, inst: 2 }))));
  m.songs[0] = { rows: [{ start: 1 }, { pattern: 0 }, { times: 3 }, { pattern: 62 }] };
  return F.build(m);
}
const def = {
  coverage: `Edits the ${NAME}'s 56 patterns and 4 songs through its whole memory. The 44 preset patterns need a copy of the program ROM. Its levels, tempo and MIDI settings have no messages. Checked with its own OS 1.0 in an emulator, not on hardware.`,
  sysex: { manufacturer: [YAMAHA], deviceIdDefault: 0 }, deviceId: false, identity: false, sds: false,
  unitSetup: [
    { name: 'SYS INFO', value: 'AVAIL, and left in the display', where: 'MIDI key, page 4', need: 'reading and sending its memory.', required: true, more: 'On any other page it neither sends nor takes it. "MIDI RECEIVED !" in the display: it has what was sent.' },
    { name: 'CH INFO', value: 'AVAIL, and left in the display', where: 'MIDI key, page 3', need: 'playing its sounds over MIDI.', more: 'RECEIVE CH (page 2) must be the channel used here.' },
    { name: 'CLOCK', value: 'MIDI', where: 'MIDI key, page 1', need: 'Start and Stop from the editor.' },
  ],
  describe: R.describe, recognise: R.good, isOwn: F.BULK.isDump, isRequest: F.BULK.isAsk,
  simulate: () => lmSimulator(F.BULK, demo()), pages: [R.listsPage], groove: R.groove,
  libraryItems: R.libraryItems, objects: [R.memory],
  requests: [{ label: 'Whole memory', bytes: () => F.BULK.ask(), needs: 'reply' }],
  fullDump: [{ label: 'Whole memory', entry: 'Whole memory', bytes: () => F.BULK.ask(), accept: F.BULK.isDump, expect: 1, timeout: 6000, retry: 1, seconds: 2 }],
  midiNotes: [
    'Notes 45, 48, 50, 52, 53, 54, 57, 59 and 60 play its sounds while it shows CH INFO AVAIL; the velocity sets the level. It sends no notes.',
    'Start, Stop, Continue and MIDI clock run it with CLOCK: MIDI. Song Select picks a song.',
  ],
};
export default withFirmware(def, firmware, ['memory']);
export const _test = { R, E: R.E, u };
