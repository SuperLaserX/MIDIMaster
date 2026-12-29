// Kurzweil SP5-8, OS 2.20: the SP4's definition (kurzweil-sp4-def.js), whose objects and messages it has, with its own sounds, words and
// controls, and the PC3's memory for its own ones. Checked against its OS in an emulator (docs/devices/kurzweil-sp5-8.md).
import * as N from './kurzweil-sp5-8-names.js';
import { SP5 } from './kurzweil-sp4-model.js';
import { sp4Params, startNames } from './kurzweil-sp4-params.js';
import { sp4Def, starting, OWN_KINDS } from './kurzweil-sp4-def.js';
import { KINDS, RAW } from './kurzweil-pc3-def.js';

const { T } = SP5;
const GLOBAL = ['tune', 'velmap', 'pressmap', 'fxmode', 'sysex', 'bank', 'localkbd', 'dest', 'xpc', 'xtrans'];
const HAS = /^(Pitch Wheel Up|Pitch Wheel Down|Mod Wheel|Pressure|Slider [A-O]|CC Pedal 1|Foot Switch [12]|Programmable Switch 1)$/;
/** The panel's names: Slider A is its Slider 1. */
const sliders = (t) => t?.replace(/\bSlider ([A-O])\b/g, (_, c) => `Slider ${c.charCodeAt(0) - 64}`);
const named = (p) => ({ ...p, group: { 'CC Pedal 1': 'CC Pedal', 'Programmable Switch 1': 'SW button' }[p.group] ?? sliders(p.group), label: sliders(p.label), ...(p.key === 'fxmode' ? { label: 'FX Select', options: [[0, 'Performance'], [1, 'Multi']] } : {}) });
/** Its edit buffer takes the first values of a program's own controls only (docs/devices/kurzweil-sp5-8.md). */
const LATER = 'The unit takes this when the program is stored and selected again.';
/** The control each slider moves in Program mode (setup "Internal Voices" and the unit's table); Slider 3 has none with a start value. */
const starts = startNames({ 6: 'Slider 1', 13: 'Slider 2', 26: 'Slider 4', 28: 'Slider 5', 22: 'Slider 6', 23: 'Slider 7', 24: 'Slider 8', 27: 'Slider 9', 25: 'Slider 10', 29: 'SW button' });
const inProgram = (p) => ({ ...starts(named(p)), ...(/^entryctl/.test(p.key) ? { help: LATER } : /^entry\d/.test(p.key) ? { help: `Of an effects chain's control: ${LATER[0].toLowerCase()}${LATER.slice(1)}` } : {}) });
const X = sp4Params({ N, M: SP5, global: GLOBAL, has: HAS, own: { fxUnits: 10, sliders: 15 }, named, inProgram });
/** The global settings as the unit starts with them, where they are not the PC3's; 126 is the setup "Internal Voices". */
const start = starting([[1, 0x0f], [0x0e, 1], [0x12, 1], [0x1e, 1], [0x22, 1], [0x26, 0], [0x2c, 126], [0x34, 1], [0x41, 1], [0x42, 1]]);
const { [T.PRESSURE]: _pressure, ...KEPT } = { ...RAW, [T.QA]: ['Quick Access Bank', 'Quick Access Banks'], [T.PRESSURE]: null, [T.INTONATION]: ['Intonation Map', 'Intonation Maps'] };
const LAST = 1087; // the last place its Save pages offer

export const unit = sp4Def({
  UNIT: 'SP5-8', unitId: 'kurzweil-sp5-8', X, M: SP5, start, entryPart: false, organ: 49, setupFamily: 'kurzweil-sp5-setup',
  kinds: { ...OWN_KINDS, pressure: KINDS.pressure }, raw: KEPT,
  titles: { switches: 'Switches, button' }, banks: undefined, FULL: {},
  extra: {
    identity: [0, 0x10, 0x32, 0x2e, 0x32, 0x30], first: { [T.PROGRAM]: 1024, [T.SETUP]: 1024 }, restores: '',
    storeNote: (type, id) => ((type === T.PROGRAM || type === T.SETUP) && (id < 1024 || id > LAST) ? ` The unit's own Save page offers 1024-${LAST} only.` : ''),
  },
  coverage: "Edits the SP5-8's programs (every layer, function, the KB3 organ, entry values), setups with their four zones, arpeggiators and riffs, effects chains, patterns, velocity and pressure maps, and the global, MIDI and channel settings (OS 2.20). Checked with its own OS in an emulator, not on hardware.",
});
export default unit.def;
