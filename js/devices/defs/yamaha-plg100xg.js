// Yamaha PLG100-XG: the plug-in board with an XG tone generator of 16 parts. It is a tone generator of its own in the unit that carries it, in most on its own MIDI port, so it is an
// editor of its own. From its manual (docs/devices/yamaha-plg100xg.md): the messages, the 480 voices and the effects are those of the MU15, whose
// tables it uses; it has the Dance Kit besides and no effect PitchCng. Send only.

import * as M from './yamaha-mu15-xg.js';
import * as D from './yamaha-mu15-data.js';
import { DRUM_NOTES, KIT_NOTES } from './yamaha-qy70-data.js';
import { xgCore } from './yamaha-xg-core.js';
import { TONE, toneParams, freeReserves } from './yamaha-mu50-xg.js';
import { xgTranslator } from './yamaha-xg-translate.js';
import { boardSimulator } from './yamaha-xg-boards-sim.js';
import { xgBoard } from './yamaha-xg-boards.js';
import { PLG_ENGINES } from './yamaha-plg-board.js';

const ID = 'yamaha-plg100xg', NAME = 'PLG100-XG', DANCE = 27;
// the Dance Kit's settings: as the MU90's and the QY70's (their operating systems); rows from 289 on are not in the MU15
const DANCE_ROWS = ['40405c00407f7f7f0000014040404040', '40407d004020207f0000014040404040', '40407400407f7f7f0000014040404040', '40406f00407f7f7f0000014040404040', '404044014d20207f0000014040404040', '40403a014d20207f0000014040404040', '40407400403f3f7f0000014040404040'];
const DANCE_SETUP = '0 1 2 3 4 5 6 7 8 9 289 73 12 13 14 75 16 17 88 7 290 7 77 21 291 7 23 292 89 293 91 26 92 294 93 94 95 96 34 35 36 295 7 38 3 39 40 41 42 97 44 98 46 47 48 48 49 99 51 52 53 54 55 56 57 86 87 60 61 62 63 64 7 7 7 7 7 7 7';
const data = {
  TEXTS: D.TEXTS, LIST: D.LIST, VOICES: D.VOICES, BANKS: D.BANKS, SFX_VOICES: D.SFX_VOICES, SFX_KITS: D.SFX_KITS, DRUM_NOTES, KIT_NOTES,
  EFFECTS: { ...D.EFFECTS, variation: D.EFFECTS.variation.filter((t) => t[2] !== 'PitchCng') },
  DRUM_KITS: { ...D.DRUM_KITS, [DANCE]: 'DanceKit' }, KIT_ROWS: [...D.KIT_ROWS, ...DANCE_ROWS], KIT_SETUPS: { ...D.KIT_SETUPS, [`127/${DANCE}`]: DANCE_SETUP },
};
const CORE = xgCore({ data, ...TONE, fxParam: (kind, type, i) => M.fxParam(kind, type, i) }), { parts, drums } = toneParams(CORE, () => null);
const PARAMS = {
  ...CORE.PARAMS, drums, parts: parts.map((p) => ([0x0f, 0x10].includes(p.addr?.[2]) ? { ...p, after: undefined } : p)),
  // no screen: all settings of an effect type in one group
  effects: CORE.PARAMS.effects.map((p) => (/P\d+$/.test(p.key) ? { ...p, dynamic: (d, ctx) => { const v = p.dynamic(d, ctx); return v.hidden ? v : { ...v, group: 'Parameters', help: v.label }; } } : p)),
};
const { XG } = M.MODE, INIT = { system: CORE.systemInit, effects: CORE.effectsInit, parts: CORE.partsInit, drums: CORE.drumsInit };
const MU = { ...M, ...CORE, PARAMS, INIT, MODES: [[XG, 'XG']], modeOf: () => XG, kitOf: () => null, freeReserves };
const tables = { MU, startOf: (key) => INIT[key](), loadKit: (_mode, d, s, msb, pgm) => CORE.loadKit(d, s, msb, pgm), tgKits: {}, reserve: 32, freed: false };
const translator = xgTranslator({ X: MU, family: ID, name: NAME, relatives: ['yamaha-mu15', 'yamaha-mu50', 'yamaha-db50xg', 'yamaha-db60xg', 'yamaha-mu10', 'yamaha-qy700'] });

const unit = xgBoard({
  id: ID, name: NAME, modes: [], tables, translator,
  simulate: (X) => boardSimulator({ X, name: NAME, startOf: tables.startOf, loadKit: tables.loadKit, docMode: false, pushLimits: false }),
  connection: 'the MIDI port of the unit that the board has', note: 'On the S90 and the Motif line it has a port of its own: select that one, not the port of the unit.',
  coverage: 'Edits a PLG100-XG plug-in board live, through the MIDI port the unit gives it: system, the three effects, the 16 parts (MIDI channels page, mixer) and the two drum setups, with the 480 voices and 12 kits by name. Nothing is read back. Made from the Yamaha documents, not checked with the board.',
  noteOf: (key) => ` Made from the board's manual, not checked with the board.${key === 'drums' ? ' The manual does not give the kits\' own levels, pans and sends: the page starts with those of the MU15.' : ''}`,
  unitSetup: [
    { name: 'MIDI port of the board', value: '2 or 3, and that port selected here', where: 'S90, Motif line: UTILITY, PLUG, MIDI', need: 'everything these pages do.', required: true, more: 'Over USB: a MIDI cable carries one port only. The CS6x, CS6R and S80 have one port, which the board shares.' },
    { name: 'Device number of the board', value: 'all, or 1 with SysEx device ID 0 here', where: 'S90, Motif line: UTILITY, PLUG, MIDI', need: 'every change from the pages.', required: true },
    { name: 'Receive GM/XG', value: 'on', where: 'S90, Motif line: UTILITY, PLUG, MIDI. CS6x, CS6R, S80: UTILITY, MIDI GM/XG Receive', need: 'Start values and Send everything.', required: true },
    { name: 'Mode', value: 'Multi, Song or Pattern; Performance on the CS6x, CS6R and S80', need: 'hearing the board.', required: true, more: 'The Voice mode does not play this board. The unit\'s insertion and system effects do not reach its parts.' },
  ],
});
// nothing it takes is kept at power off
for (const o of unit.def.objects) o.sendAll = { ...o.sendAll, memory: false };
export default Object.assign(unit.def, { engines: PLG_ENGINES });
export const _test = { X: unit.X, ...unit.test };
