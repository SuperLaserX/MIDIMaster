// Roland TD-50: its pads, notes and settings as named on its screens, over roland-td-mem-params.js (shared with the TD-27) and the blocks of roland-td50-data.js.
import * as DATA from './roland-td50-data.js';
import { tdParams, masterParams, setupParams, upTo, at, list, COLORS, SOUND_ROWS, PAD_ROWS, TRANSIENT_ROWS, OFF, USER } from './roland-td-mem-params.js';

const PADS = ['KICK', 'SNARE', 'TOM1', 'TOM2', 'TOM3', 'TOM4', 'HI-HAT', 'CRASH1', 'CRASH2', 'RIDE', 'AUX1', 'AUX2', 'AUX3', 'AUX4'];
const HEADS = ['KICK', ...['SNARE', 'TOM1', 'TOM2', 'TOM3', 'TOM4'].flatMap((p) => [`${p} HEAD`, `${p} RIM`]), 'HI-HAT BOW', 'HI-HAT EDGE', 'CRASH1 BOW', 'CRASH1 EDGE', 'CRASH2 BOW', 'CRASH2 EDGE', 'RIDE BOW', 'RIDE EDGE', 'RIDE BELL', ...['AUX1', 'AUX2', 'AUX3', 'AUX4'].flatMap((p) => [`${p} HEAD`, `${p} RIM`])];
/** The places of the 33 notes in the block KitMidi: of each sound (the hi-hat: open), then the ones with a use of their own. */
const NOTE_AT = [0, 4, 8, ...upTo(8).map((i) => 20 + 4 * i), 52, 56, ...upTo(15).map((i) => 72 + 4 * i)];
const MORE_NOTES = [[12, 'Brush', 'SNARE', 38], [16, 'Cross stick', 'SNARE', 37], [60, 'Bow, closed', 'HI-HAT', 42], [64, 'Edge, closed', 'HI-HAT', 42], [68, 'Pedal', 'HI-HAT', 44]];
const FIRST = { KICK: 'KICK A', SNARE: 'SNARE A', TOM1: 'TOM A', TOM2: 'TOM A', TOM3: 'TOM A', TOM4: 'TOM A', 'HI-HAT': 'HI-HAT', CRASH1: 'CRASH', CRASH2: 'CRASH', RIDE: 'RIDE' };
/** Notes for a new kit: the General MIDI ones, then the free ones around them. */
const GM_NOTES = [36, 38, 40, 48, 50, 45, 47, 43, 58, 41, 39, 46, 26, 49, 55, 57, 52, 51, 59, 53, 27, 28, 29, 30, 31, 32, 33, 34];
const SIZES = { 'KICK A': 34, 'SNARE A': 9, 'TOM A': 14, 'HI-HAT': 26, 'CRASH, CHINA, SPLASH, STACKED CYMBAL': 30, RIDE: 38, 'SNARE BRUSH': 9, 'TOM BRUSH': 14 };
const COLUMNS = [['group', 'Group', 'Another group takes its first instrument'], ['inst', 'Instrument'], ['level', 'Volume'], ['pan', 'Pan'], ['room', 'Room'], ['reverb', 'Reverb'], ['fx', 'MFX send'], ['assign', 'MFX']];

const mics = (g) => (/^(KICK A|SNARE A|CROSS STICK|TOM A)$/.test(g) ? 'pos oh room width' : /^(HI-HAT|RIDE|CRASH|CHINA|SPLASH|STACKED CYMBAL)$/.test(g) ? 'pos oh width' : /BRUSH$/.test(g) ? 'pos' : '');
const INST_ROWS = { // name -> [key, label, card, needs, help]
  Volume: ['level', 'Volume', 'Instrument'], Pitch: ['pitch', 'Pitch', 'Instrument'], 'Pitch Sweep': ['sweep', 'Pitch sweep', 'Instrument'], Decay: ['decay', 'Decay', 'Instrument'],
  'Mic Position': ['micpos', 'Position', 'Microphones', 'pos'], 'Mic Width': ['micwidth', 'Width', 'Microphones', 'width'], 'Mic Element Overhead Volume': ['oh', 'Overhead', 'Microphones', 'oh'], 'Mic Element Room Volume': ['microom', 'Room', 'Microphones', 'room'],
  ...TRANSIENT_ROWS,
  'Dynamic Enhancer Switch': ['dyn', 'Dynamic enhancer', 'Instrument', 'dyn'], 'Ambience Stereo Enhancer Send Level': ['enhancer', 'Stereo enhancer send', 'Instrument'],
};
/** Has the instrument this setting? Instruments that this list does not know show all of them. */
function has(v, need, g, page) {
  if (!need || (!g && v !== OFF && v < USER)) return true;
  if (!g) return false;
  return need === 'transient' ? !!page : need === 'dyn' ? g === 'SNARE A' : mics(g).split(' ').includes(need);
}
function kitParams(t) {
  const { KIT, COMMON, field, rowOf, block } = t, out = [];
  const K = (n, k, label, group, more = {}) => out.push(field(rowOf(COMMON, n), KIT.at('common'), { key: k, label, group, section: 'kit', ...more }));
  K('Volume', 'volume', 'Volume', 'Kit'); K('Color', 'color', 'Color', 'Kit', { options: list(COLORS), format: undefined, control: 'list', help: 'Of the KIT button' }); K('Favorite', 'favorite', 'Favorite', 'Kit');
  K('Kit Tempo', 'tempo.on', 'Use kit tempo', 'Kit', { relayout: true, help: 'On: the kit brings its own tempo' }); K('Tempo', 'tempo', 'Tempo', 'Kit', { dynamic: (d) => ({ hidden: !d[KIT.at('common') + 45] }) });
  K('Brush Switch', 'brush', 'Brushes', 'Snare', { help: 'On: the snare is played with brushes' }); K('Xstick Switch', 'xstick', 'Cross stick', 'Snare'); K('Xstick Inst', 'xstick.inst', 'Cross stick instrument', 'Snare'); K('Xstick Inst Volume', 'xstick.level', 'Cross stick volume', 'Snare');
  K('Pedal HH Volume', 'pedalhh', 'Pedal hi-hat volume', 'Hi-hat');
  out.push(...block(KIT, 'room', 'room', 'Room', 'room.', { 'Room Type': 'Type', 'Room Size': 'Size', 'Room Shape': 'Shape' }), ...block(KIT, 'reverb', 'room', 'Reverb', 'reverb.'), ...block(KIT, 'enhancer', 'room', 'Stereo enhancer', 'enhancer.'));
  return [...out, ...masterParams(t, (d) => (d[KIT.at('comp') + 1] < 3 ? 'Hi' : null))];
}
const { 'Comp Type': type, ...PADS_ROWS } = PAD_ROWS;

export const P = tdParams(DATA, {
  name: 'TD-50', pads: PADS, heads: HEADS, noteAt: NOTE_AT, gateAt: 132, moreNotes: MORE_NOTES, gmNotes: GM_NOTES, firstGroups: FIRST, sizes: SIZES,
  blocks: [['KitCommon', 0, 'common'], ['KitMidi', at(1), 'midi'], ['KitRoom', at(3), 'room'], ['KitReverb', at(4), 'reverb'], ['KitStereoEnhancer', at(5), 'enhancer'], ['KitMasterComp', at(6), 'comp'], ['KitMasterEQ', at(7), 'eq']],
  instRows: INST_ROWS, has, vHas: (name, v) => !(name.startsWith('Ping') && / RdE$/.test(DATA.INSTS[v])),
  soundRows: { ...SOUND_ROWS, 'Ambience Room Send Level': ['room', 'Room send', 'Mix', 'pad'], 'Ambience Reverb Send Level': ['reverb', 'Reverb send', 'Mix', 'pad'], 'Layer Type': ['layer', 'Layer type', 'Layer', 'sub', 'MIX: both. FADE1-3 and SWITCH: from the fade point on'], 'Fade Point': ['fade', 'Fade point', 'Layer', 'sub', 'How hard a hit must be for the sub instrument'] },
  padRows: { ...PADS_ROWS, CompType: type },
  columns: COLUMNS, cells: ['Pan', 'Ambience Room Send Level', 'Ambience Reverb Send Level', 'MFX Send Level', 'MFX Assign'], cellBytes: [0, 2, 25, 38],
  kitParams, setupParams,
});
P.COLUMNS = COLUMNS; P.GM_NOTES = GM_NOTES;
