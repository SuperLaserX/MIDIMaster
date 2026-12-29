// Lexicon MPX 200: its 240 presets (names and structure only, no values), system settings and front panel, from its user guide
// (070-14738) and the table of Lexicon's MIDI supplement (070-14979, pages 20-31). Its effects are those of the MPX 500.
import * as M from './lexicon-mpx500-format.js';

// The guide's list is that of the MPX 500 (OS 1.04) but for 105-119: five compressor programs, then ten that the MPX 500 has at other numbers.
// [name in the guide, number (0 up) on the MPX 500]; the compressors: [name, algorithm, effects, routing], from what the guide says of them.
const OWN = [['3:1 Compression', 5, 5, 1], ['10:1 Compression', 5, 5, 1], ['Small Hall Compression', 8, 1, 1], ['Medium Hall Compression', 8, 1, 1], ['Large Hall Compression', 8, 1, 1],
  ['Infinite Reverb', 104], ['The Abyss', 105], ['Jet Flange', 106], ['Chorus Verb', 107], ['Rotary Delay', 108], ['Low Rumble', 110], ['Echoes:Beats', 114], ['Stereo Stage', 113], ['Dream Sequence', 116], ['Infinite Delay', 117]];
const theirs = M.presetsOf(false, 1), row = (n, name) => { const [t, alg, fx, route] = theirs[n]; return { name: (name ?? t).replace(/\s+/g, ' ').trim(), alg, fx, route, was: n }; };
/** {name, alg, fx, route, was (its number on the MPX 500, or null)} of the presets 1-240. */
export const PRESETS = [...M.range(104).map((n) => row(n)), ...OWN.map(([name, a, fx, route]) => (fx === undefined ? row(a, name) : { name, alg: a, fx, route, was: null })), ...M.range(121, 119).map((n) => row(n))];
export const USERS = 64;

/** The effect settings that the supplement does not name for this unit: they are not read and not sent. */
const UNNAMED = /^(Routing|Effects|Mono|Stereo|Optimize|Spare.*)$/, DUCK = /^(Attack|Release|Threshold|Sustain level)$/;
export const told = (id) => {
  const p = M.PLACE[id], t = M.PARAMS[id][0]; if (p.alg < 4) return true;
  return !(UNNAMED.test(t) || (t === 'Balance' && !p.part) || (DUCK.test(t) && (p.part === 1 ? p.alg < 6 : p.alg === 8 && p.kind === 0)));
};

const ON = [[0, 'On'], [1, 'Off']], KEEP = [[0, 'Global'], [1, 'Program']];
/** [key, place in [0, n], label, group, options, help] */
export const SYSTEM = [
  ['out', 0, 'Output level', 'Audio', null, 'Level of all outputs'], ['input', 1, 'Input source', 'Audio', [[0, 'Analog'], [1, 'Digital']], 'Digital: the unit is silent without a signal at S/PDIF'], ['digital', 3, 'Digital output', 'Audio', [[0, 'Processed'], [1, 'Dry']], 'Dry: the digital output gives the input'],
  ['mix', 4, 'Mix', 'Modes', KEEP, 'Program: each program brings its own mix. Global: one mix for all'], ['tempo', 7, 'Tempo', 'Modes', KEEP, 'Program: each program brings its own tempo. Global: one tempo for all'], ['comp', 16, 'Compressor', 'Modes', KEEP, 'Program: each program brings its own compressor, from the next program on. Global: one for all'],
  ['bypass', 5, 'Bypass', 'Modes', [[0, 'Dry'], [1, 'Full mute'], [2, 'Input mute']], 'What the Bypass button does'], ['load', 6, 'Program load', 'Modes', [[0, 'Dry'], [1, 'Mute']], 'What is heard while a program loads'], ['auto', 15, 'Auto load', 'Modes', ON, 'On: a program loads soon after you select it on the panel'],
  ['patches', 8, 'Learned controllers', 'MIDI', ON, 'Off: controllers that the unit learned do nothing'], ['channel', 9, 'MIDI channel', 'MIDI', [[0, 'Off'], ...M.range(16, 1).map((n) => [n, String(n)]), [17, 'All']], 'After a change, set the same channel in the editor. Off: the unit takes nothing more from MIDI'],
  ['pc', 10, 'Program change', 'MIDI', ON, 'Off: the editor cannot load programs'], ['sync', 11, 'MIDI Clock', 'MIDI', ON, 'On: the tempo follows MIDI Clock'], ['thru', 12, 'MIDI Out/Thru', 'MIDI', [[1, 'Out'], [0, 'Thru']], 'With Thru the unit does not answer: the editor can no longer read it'],
];
/** The front panel: [key, place in [2, n], highest value, place in the editor's data] */
export const FRONT = [['adjust', 0, 127, M.S.adjust], ['level', 1, 100, M.S.level], ['mix', 2, 100, M.S.mix], ['eq', 3, 60, M.S.cfg], ['ratio', 4, 4, M.S.comp], ['thresh', 5, 32, M.S.comp + 1], ['catk', 6, 5, M.S.comp + 2], ['crel', 7, 6, M.S.comp + 3]];
export const RATIO = ['Off', '2:1', '3:1', '5:1', '10:1'], RATIO500 = [0, 1, 2, 4, 5]; // (the place of each in the list of the MPX 500, which has 4:1 too)
