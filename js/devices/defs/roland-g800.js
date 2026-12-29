// Roland G-800 arranger workstation: its GS sound module, the engine of the SC-88 (roland-sc88-common.js) with 35 more tones and one
// more drum set. From its MIDI implementation and player's guide (docs/devices/roland-g800.md); never checked on a unit.
import * as T from './roland-sc88-data.js';
import { soundCanvas88 } from './roland-sc88-common.js';

/** Tones the G-800 has over the SC-88: [program, [[bank, name], ...]]. */
const MORE_800 = [
  [5, [[9, 'SA E.Piano'], [17, 'Stiky Rhodes'], [27, '60\'sE.Piano2']]], [17, [[48, 'Organ Oct 1']]], [20, [[9, 'Organ Oct 2']]],
  [22, [[16, 'Detuned Acc'], [17, 'DetunedAcc2'], [24, 'Accordion 1'], [25, 'Accordion 2']]], [24, [[8, 'AccJuno-106']]],
  [26, [[17, 'Mandolin 2'], [18, 'MandolinTrem']]], [28, [[1, 'Clean Gt. 2'], [2, 'OpenHard Gt'], [9, 'JC Strat Gt']]], [29, [[2, 'Muted Gt. 2']]],
  [49, [[32, 'Strings Oct']]], [62, [[24, 'Brass Oct']]], [66, [[9, 'Alto Sax 2']]], [67, [[1, 'Tenor Sax 2']]],
  [73, [[8, 'Nay'], [9, 'Nay Oct']]], [76, [[9, 'Kawala 2'], [10, 'Kawala Oct']]],
  [106, [[25, 'Oud 2'], [26, 'Oud Tremolo'], [27, 'Oud VSwitch'], [28, 'Oud&Strings']]],
  [108, [[17, 'Kanoon 2'], [18, 'Kanoon Oct'], [19, 'Kanoon&Choir']]], [110, [[8, 'Mizmar'], [9, 'Mizmar Oct'], [10, 'Mizmar Dual']]], [111, [[8, 'Rababa']]],
];
/** A tone map with more tones. A bank that is there already keeps its place. */
export const withTones = (map, more) => map.map((list, pc) => {
  const extra = more.filter(([p]) => p === pc + 1).flatMap(([, l]) => l);
  return extra.length ? [...list.filter(([b]) => !extra.some(([x]) => x === b)), ...extra].sort((a, b) => a[0] - b[0]) : list;
});
export const G800_TONES = withTones(T.TONES[1], MORE_800);

/** Drum set 52, from key 28 on; '' is a key without a sound. */
const ARABIC = `ZaghrutaLoop|Zaghruta Stop|Reverse Zag|||||TR-707 BD|TR-707 BD|TR-707 Rim|TR-707 SD|Hand Clap ST|TR-707 SD|Tom|TR-707 HH Clsd|Tom|TR-707 HH Clsd|Tom|TR-707 HH Open|Tom|Tom|TR-707 Crash|Tom|Ride Cymbal|Doholla Dom|Doholla Sak|Tambourine|Doholla Tak 2|Cowbell|Doholla Tak 1|Cabasa|Doff Dom|Doff Tak 3|Low Bongo|Doff Tak-c|High Bongo|Doff Tak 3|Tabla Dom|Tabla Roll|Tabla Tak|Tabla Flam|Tabla Rim 1|Tabla Rim 3|Tabla Rim 2|Rek Dom 2|Rek Tak 2|Rek Dom 1|Rek Tak 1|Rek Rim|Rek Slap||Rek Khan-c||Rek Kha-o|Rek Loop|Rek Slap|Sagat L-o|Sagat R|Sagat L-c|Jingle Bell`.split('|').map((n, i) => [28 + i, n]).filter(([, n]) => n);
/** The tables with the notes of that set; `kit(name)`: its row of a kit list. The values it loads are not known. */
export const withArabic = (tables) => ({ ...tables, NOTES: [...tables.NOTES, ARABIC] });
export const arabicKit = (tables, name) => [51, name, tables.NOTES.length, null];
export const addKit = (list, row) => [...list, row].sort((a, b) => a[0] - b[0]);

/** Addresses the GS sections of the manual do not have. */
export const absent = ([hh, mid, a]) => {
  if (!hh) return !mid; // the volume over all
  const block = mid & 0x70;
  if (hh !== 0x40 && hh !== 0x50) return false;
  if (mid === 1) return a === 0x36;
  if (block === 0x10) return a === 0x25 || a === 0x26 || a === 0x38;
  return block === 0x40 && a !== 0 && a !== 1 && a !== 0x20;
};
const FILTER = 'Master page: F3 (Midi), F1 to F3, page RX';
export const setupFor = (name) => [
  { name: 'MIDI cable', value: 'MIDI IN A', where: 'On the back', need: 'reaching the parts by the names shown here.', required: true, more: 'All 32 parts are edited over this one input; on MIDI IN B parts A and B change places.' },
  { name: 'Filter: SysEx', value: 'On', where: FILTER, need: 'taking the settings of a part.', required: true, more: `Each part has its own filter: Realtime, Arranger and Song. The device ID of the ${name} is 17 when it leaves the factory.` },
];
export const PARTS_NOTE = 'Channel and MIDI input say which data a part plays. The unit sets its parts itself when you choose a style or a performance memory.';

const kits = [T.KITS.sc88[0].filter(([pc]) => pc !== 127), addKit(T.KITS.sc88[1], arabicKit(T, 'ARABIC'))];
export const SC = soundCanvas88({
  id: 'roland-g800', name: 'G-800', tables: { ...withArabic(T), TONES: [T.TONES[0], G800_TONES] }, data: T.UNITS.sc88, kits, unitSetup: setupFor('G-800'),
  plain: { absent, eq: [['100 Hz', '200 Hz'], ['4 kHz', '8 kHz']], reset: 'It goes into the GM/GS mode: the arranger stops.' },
  mapText: ['', 'SC-55', 'G-800'], mapButton: false, noDisplay: true, partsNote: PARTS_NOTE,
  coverage: 'Edits the sound module: the 32 parts, the four drum maps, reverb, chorus, delay, EQ and master settings, with the names of all tones and drum sets. Built from Roland\'s manual, not checked on a unit. Styles, performance memories and songs have no messages of their own.',
});
SC.def.fromDocs = true;
export default SC.def;
