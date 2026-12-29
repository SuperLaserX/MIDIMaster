// Roland TD-27: its pads, notes and settings as named on its screens, over roland-td-mem-params.js (shared with the TD-50) and the blocks of roland-td27-data.js.
import * as DATA from './roland-td27-data.js';
import { tdParams, masterParams, setupParams, sentence, upTo, at, list, COLORS, SOUND_ROWS, PAD_ROWS, TRANSIENT_ROWS, USER } from './roland-td-mem-params.js';

const PADS = ['KICK', 'SNARE', 'TOM1', 'TOM2', 'TOM3', 'HI-HAT', 'CRASH1', 'CRASH2', 'RIDE', 'AUX1', 'AUX2', 'AUX3'], TWO = (p) => [`${p} HEAD`, `${p} RIM`], CYMBAL = (p) => [`${p} BOW`, `${p} EDGE`];
const HEADS = ['KICK', ...['SNARE', 'TOM1', 'TOM2', 'TOM3'].flatMap(TWO), ...['HI-HAT', 'CRASH1', 'CRASH2', 'RIDE'].flatMap(CYMBAL), 'RIDE BELL', ...['AUX1', 'AUX2', 'AUX3'].flatMap(TWO)];
/** The places of the 29 notes in the block KitMidi: of each sound (the hi-hat: open), then the ones with a use of their own. */
const NOTE_AT = [0, 4, 8, ...upTo(6).map((i) => 20 + 4 * i), 44, 48, ...upTo(13).map((i) => 64 + 4 * i)];
const MORE_NOTES = [[12, 'Brush', 'SNARE', 38], [16, 'Cross stick', 'SNARE', 37], [52, 'Bow, closed', 'HI-HAT', 42], [56, 'Edge, closed', 'HI-HAT', 42], [60, 'Pedal', 'HI-HAT', 44]];
const FIRST = { KICK: 'KICK', SNARE: 'SNARE', TOM1: 'TOM', TOM2: 'TOM', TOM3: 'TOM', 'HI-HAT': 'HI-HAT', CRASH1: 'CRASH', CRASH2: 'CRASH', RIDE: 'RIDE' };
/** Notes for a new kit: the General MIDI ones, then the free ones around them. */
const GM_NOTES = [36, 38, 40, 48, 50, 45, 47, 43, 58, 46, 26, 49, 55, 57, 52, 51, 59, 53, 27, 28, 29, 30, 31, 32];
const SIZES = { KICK: 34, SNARE: 9, TOM: 14, 'HI-HAT, HI-HAT PROC, HI-HAT ELEC': 26, 'CRASH, CHINA, SPLASH, STACKED CYMBAL': 30, RIDE: 38, 'SNARE BRUSH': 9, 'TOM BRUSH': 14 };
const COLUMNS = [['group', 'Group', 'Another group takes its first instrument'], ['inst', 'Instrument'], ['level', 'Volume'], ['pan', 'Pan'], ['oh', 'Overhead'], ['room', 'Room'], ['fx', 'MFX send'], ['assign', 'MFX']];

const INST_ROWS = { // name -> [key, label, card, needs, help]
  Volume: ['level', 'Volume', 'Instrument'], 'Pad Pitch': ['pitch', 'Pitch (cents)', 'Instrument'], 'Pad Pitch Sweep': ['sweep', 'Pitch sweep', 'Instrument', null, 'Above 0 the sound starts high and falls, below 0 it rises'], 'Pad Decay': ['decay', 'Decay', 'Instrument'],
  'Dynamic Enhancer Switch': ['dyn', 'Dynamic enhancer', 'Instrument', 'preset', 'Strong hits stand out more. WIDE: for pads on a digital connection'],
  ...TRANSIENT_ROWS, 'Transient Attack Type': ['trans.type', 'Attack type', 'Transient', null, 'WIDE 1 and 2: less of it on soft hits'], 'User Sample Transient Type': ['trans.user', 'Type for user samples', 'Transient', 'user'],
};
/** A user sample has no dynamic enhancer; a preset has its transient type fixed. */
const has = (v, need) => (need === 'user' ? v >= USER : need === 'preset' ? v < USER : true);
const RUNS = { 'Low Level': 'low', 'Low Decay': 'low', Overtone: 'overtone', 'Ping Color': 'ping', 'Ping Level': 'ping' };
/** Settings that only some instruments of the group have, by the remarks of the Data List. */
const vHas = (name, v) => !RUNS[name] || DATA.REMARKS[RUNS[name]].some(([a, b]) => v >= a && v <= b);

function kitParams(t) {
  const { KIT, COMMON, field, rowOf, block } = t, out = [], O = KIT.at('overhead'), ROOM = KIT.at('room');
  const K = (n, k, label, group, more = {}) => out.push(field(rowOf(COMMON, n), KIT.at('common'), { key: k, label, group, section: 'kit', ...more }));
  K('Volume', 'volume', 'Volume', 'Kit'); K('Color', 'color', 'Color', 'Kit', { options: list(COLORS), format: undefined, control: 'list', help: 'Of the lit controls' });
  K('Kit Tempo Sw', 'tempo.on', 'Use kit tempo', 'Kit', { relayout: true, help: 'On: the kit brings its own tempo' }); K('Kit Tempo', 'tempo', 'Tempo', 'Kit', { dynamic: (d) => ({ hidden: !d[KIT.at('common') + 45] }) });
  K('Brush Switch', 'brush', 'Brushes', 'Snare', { help: 'On: the snare is played with brushes' }); K('Xstick Switch', 'xstick', 'Cross stick', 'Snare'); K('Xstick Inst Number', 'xstick.inst', 'Cross stick instrument', 'Snare', { options: list(upTo(16).map((i) => String(i + 1))), control: 'list' }); K('Xstick Inst Volume', 'xstick.level', 'Cross stick volume', 'Snare');
  K('Pedal HH Volume', 'pedalhh', 'Pedal hi-hat volume', 'Hi-hat'); K('HH Open/Close Balance', 'hhbalance', 'Open / close balance', 'Hi-hat', { help: 'Above 0 the open hi-hat is louder, below 0 the closed one' });
  // overhead microphones: four input filters that the pads choose from, limiter, equalizer and compressor
  const part = (name) => { const m = /^Filter (\d) (.*)$/.exec(name); return m ? [`Filter ${m[1]}`, m[2], +m[1]] : name.startsWith('Pre Limiter ') ? ['Pre limiter', name.slice(12)] : name.startsWith('Comp ') ? ['Total compressor', name.slice(5)] : name.startsWith('EQ ') ? ['Post equalizer', name.slice(3)] : ['Overhead', name]; };
  K('Overhead Template', 'oh.template', 'Template', 'Overhead', { section: 'overhead', ask: () => [O, ...upTo(HEADS.length).map((s) => KIT.at('sound', s))], help: 'The unit then sets all of the overhead but its level, and the filter and send of every pad: they are read again. OTHER 5-9 need program 1.10' });
  for (const r of DATA.BLOCKS.KitOverhead[1]) {
    const [group, name, f] = part(r[2]), type = O + 41 + f, need = { Freq: (v) => v > 0, Gain: (v) => v > 2, Q: (v) => v === 1 || v === 2 || v === 5 }[name];
    out.push(field(r, O, { key: `oh.${r[2].toLowerCase().replace(/ /g, '_')}`, label: name === 'Comp Switch' ? 'Switch' : name === 'Q' ? 'Q' : sentence(name), group, section: 'overhead', ...(name === 'Mic Type' ? { help: 'TYPE 5-10 need program 1.10' } : {}), ...(f && name === 'Type' ? { relayout: true } : {}), ...(f && need ? { dynamic: (d) => ({ hidden: !need(d[type]) }) } : {}) }));
  }
  // room or reverb: one block, whose settings follow its type
  out.push(...block(KIT, 'room', 'room', 'Room', 'room.', {}, { Type: { relayout: true, ask: () => [ROOM], help: 'ROOM and REVERB have settings of their own', set: (d, v) => { if (d[ROOM + 1] !== v) { d[ROOM + 1] = v; startRoom(d, t); } } } }));
  Object.values(DATA.ROOMS).forEach((rows, k) => { for (const r of rows) out.push(field(r, ROOM, { key: `room.${k}.${r[0]}`, label: sentence(r[2]).replace(/^(Room|Reverb) type$/, '$1'), group: 'Room', section: 'room', dynamic: (d) => ({ hidden: d[ROOM + 1] !== k }) })); });
  const split = (d) => d.subarray(KIT.at('comp') + 2, KIT.at('comp') + 6).some((x) => x);
  return [...out, ...masterParams(t, (d) => (split(d) ? null : 'Lo'))]; // SINGLE works on the high band only
}
/** First values of the editor's own for the room's settings after another type. */
function startRoom(d, { KIT, start }) { const o = KIT.at('room'); d.fill(0, o + 6, o + 86); start(d, o, Object.values(DATA.ROOMS)[d[o + 1]]); }

export const P = tdParams(DATA, {
  name: 'TD-27', pads: PADS, heads: HEADS, noteAt: NOTE_AT, gateAt: 116, moreNotes: MORE_NOTES, gmNotes: GM_NOTES, firstGroups: FIRST, sizes: SIZES, otherPage: 'OTHERS', first: { 'Pad Decay': 100, 'Layer Fade End': 127, 'Mic Width': 2, Distance: 3, 'EQ High Freq': 26 },
  blocks: [['KitCommon', 0, 'common'], ['KitMidi', at(1), 'midi'], ['KitMasterComp', at(3), 'comp'], ['KitMasterEQ', at(4), 'eq']], lastBlocks: [['KitRoom', at(128 + 0x60), 'room'], ['KitOverhead', at(128 + 0x70), 'overhead']],
  instRows: INST_ROWS, has, vHas,
  soundRows: {
    ...SOUND_ROWS, 'Overhead Send Level': ['oh', 'Overhead send', 'Mix', 'pad'], 'Overhead Send Filter Select': ['ohf', 'Overhead filter', 'Mix', 'pad', 'The filter of the Overhead tab it goes through'], 'Room Send Level': ['room', 'Room send', 'Mix', 'pad'],
    'Layer Type': ['layer', 'Layer type', 'Layer', 'sub', 'MIX: both. FADE1: the sub instrument joins from the fade point on. FADE2: it grows from there to the fade end. XFADE: the main one goes meanwhile. SWITCH: the one or the other'],
    'Layer Fade Point': ['fade', 'Fade point', 'Layer', 'sub', 'How hard a hit must be for the sub instrument; never above the fade end'], 'Layer Fade End': ['fade.end', 'Fade end', 'Layer', 'sub', 'For FADE2 and XFADE'],
  },
  padRows: PAD_ROWS, columns: COLUMNS, cells: ['Pan', 'Overhead Send Level', 'Room Send Level', 'MFX Send Level', 'MFX Assign'], cellBytes: [0, 2, 24, 29, 33, 41],
  kitParams, setupParams, initKit: (d, t) => startRoom(d, t),
});
P.COLUMNS = COLUMNS; P.GM_NOTES = GM_NOTES;
