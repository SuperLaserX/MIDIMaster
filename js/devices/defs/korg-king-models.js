// What differs between the KingKORG and the KingKORG NEO in a program: the oscillator waves after the 32 analog ones and
// four categories. Everything else has the same place, range and meaning (docs/devices/korg-kingkorg-neo.md), so the
// direct translator (korg-king-translate.js) copies it and looks up only these.

import { LISTS } from './korg-king-data.js';
import { OSC_TYPES as KING_TYPES } from './korg-kingkorg-data.js';
import { OSC_TYPES as NEO_TYPES, CATEGORIES as NEO_CATEGORIES } from './korg-kingkorg-neo-data.js';

/** By device id: oscTypes, the first DWGS wave, the first PCM wave, the mic input, categories. */
export const MODELS = {
  'korg-kingkorg': { name: 'KingKORG', oscTypes: KING_TYPES, dwgs: 33, pcm: 97, mic: 127, categories: LISTS.commonCategory },
  'korg-kingkorg-neo': { name: 'KingKORG NEO', oscTypes: NEO_TYPES, dwgs: 33, pcm: 73, mic: 138, categories: NEO_CATEGORIES },
};

/** Waves with one name in both. Whether they sound the same was not compared: only the KingKORG's system is readable. */
const SAME = [['[DWGS] 5th Saw', '[DWGS] 5th Saw'], ['[DWGS] 5th Square', '[DWGS] 5th Squ'], ['[PCM] Vox Organ', '[PCM] VOX Organ']];
const series = (from, to, pairs) => pairs.map(([a, b]) => [`${from}${a}`, `${to}${b}`]);
/** The nearest wave by its name, our choice: [KingKORG, NEO]. A wave in neither table has nothing like it. */
const TO_NEO = [
  ...series('[DWGS] Syn Sine ', '[DWGS] SynSine ', [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6], [7, 7], [8, 7], [9, 7]]),
  ...series('[DWGS] Syn Wave ', '[DWGS] SynWave ', [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 5], [7, 5]]),
  ...series('[DWGS] Digital ', '[DWGS] DigiWave ', [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6], [7, 7], [8, 8], [9, 8]]),
  ...series('[DWGS] E.Piano ', '[DWGS] DW E.P.', [[1, 1], [2, 2], [3, 1], [4, 2]]),
  ...series('[DWGS] Organ ', '[DWGS] DW Organ ', [[1, 1], [2, 2], [3, 1], [4, 2], [5, 1], [6, 2], [7, 1]]),
  ...series('[DWGS] Clav ', '[DWGS] DW Clavi', [[1, ''], [2, '']]),
  ...series('[DWGS] Bell ', '[DWGS] DW Bell ', [[1, 1], [2, 2], [3, 3], [4, 4]]),
  ...series('[DWGS] Syn Vox ', '[DWGS] SynVox-Ah', [[1, 1], [2, 2]]),
  ['[PCM] A.Piano', '[PCM] M1 Piano'], ['[PCM] E.Grand', '[PCM] M1 Piano'], ['[PCM] Tine EP', '[PCM] Rhds E.P.'], ['[PCM] Dyno EP', '[PCM] Rhds E.P.'],
  ['[PCM] Wurly EP', '[PCM] Wrltz E.P.'], ['[PCM] Clav 1', '[DWGS] DW Clavi'], ['[PCM] Clav 2', '[DWGS] DW Clavi'],
  ['[PCM] Organ 1', '[PCM] CX3 Organ'], ['[PCM] Organ 2', '[PCM] CX3 Organ'], ['[PCM] Organ 3', '[PCM] CX3 Organ'], ['[PCM] M1 Organ', '[PCM] M1 Organ1'],
  ['[PCM] Marimba', '[PCM] Mallet'], ['[PCM] Bell 1', '[PCM] DigiBell 1'], ['[PCM] Bell 2', '[PCM] DigiBell 2'], ['[PCM] Tape Flute', '[PCM] PanFlt.Pad'],
  ['[PCM] Strings', '[PCM] SynStr.1'], ['[PCM] Tape Str.', '[PCM] SynStr.2'], ['[PCM] Choir 1', '[PCM] Uni Choir'], ['[PCM] Choir 2', '[PCM] Cine Choir'], ['[PCM] Choir 3', '[PCM] Epic Choir'],
  ['[PCM] A.Guitar', '[PCM] Ambi Gtr.1'], ['[PCM] E.Guitar', '[PCM] Ambi Gtr.2'],
];
const TO_KING = [
  ...series('[DWGS] SynSine ', '[DWGS] Syn Sine ', [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6], [7, 7]]),
  ...series('[DWGS] SynWave ', '[DWGS] Syn Wave ', [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5]]),
  ...series('[DWGS] DigiWave ', '[DWGS] Digital ', [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6], [7, 7], [8, 8]]),
  ['[DWGS] Oct Saw', '[ANLG] Saw'], ['[DWGS] Oct Puls', '[ANLG] Pulse'], ['[DWGS] Oct Squ', '[ANLG] Pulse'], ['[DWGS] 5th Sine', '[DWGS] 5th Square'],
  ['[DWGS] DW Piano', '[PCM] A.Piano'], ['[DWGS] DW E.P.1', '[DWGS] E.Piano 1'], ['[DWGS] DW E.P.2', '[DWGS] E.Piano 2'], ['[DWGS] DW Clavi', '[DWGS] Clav 1'],
  ...series('[DWGS] DW Organ ', '[DWGS] Organ ', [[1, 1], [2, 2]]), ...series('[DWGS] DW Bell ', '[DWGS] Bell ', [[1, 1], [2, 2], [3, 3], [4, 4]]),
  ['[DWGS] SynVox-Ah1', '[DWGS] Syn Vox 1'], ['[DWGS] SynVox-Ah2', '[DWGS] Syn Vox 2'], ['[DWGS] SynVox-Ih', '[DWGS] Syn Vox 2'],
  ['[PCM] M1 Piano', '[PCM] A.Piano'], ['[PCM] Rhds E.P.', '[PCM] Tine EP'], ['[PCM] Wrltz E.P.', '[PCM] Wurly EP'], ['[PCM] M1 Organ1', '[PCM] M1 Organ'], ['[PCM] M1 Organ2', '[PCM] M1 Organ'],
  ['[PCM] CX3 Organ', '[PCM] Organ 1'], ['[PCM] Fisa Organ', '[PCM] Organ 2'], ['[PCM] Ambi Gtr.1', '[PCM] A.Guitar'], ['[PCM] Ambi Gtr.2', '[PCM] E.Guitar'],
  ...['Mallet', 'Slitdrum', 'AmbKalimba', 'Syn Mallet', 'BottlePop', 'Xylo Pad'].map((n) => [`[PCM] ${n}`, '[PCM] Marimba']),
  ...['AnklungPad', 'GamelanPad', 'FingSymPad', 'Bell Pad', 'DigiBell 1'].map((n) => [`[PCM] ${n}`, '[PCM] Bell 1']), ['[PCM] DigiBell 2', '[PCM] Bell 2'], ['[PCM] DigiBell 3', '[PCM] Bell 2'],
  ['[PCM] VoicePad 1', '[PCM] Choir 1'], ['[PCM] VoicePad 2', '[PCM] Choir 2'], ['[PCM] Uni Choir', '[PCM] Choir 1'], ['[PCM] Cine Choir', '[PCM] Choir 2'], ['[PCM] Epic Choir', '[PCM] Choir 3'],
  ...['Da Vox', 'Vapour Vox', 'Cawaii-Ah', 'Cawaii-Eh', 'Cawaii-Oh', 'EDM-Eh'].map((n) => [`[PCM] ${n}`, '[PCM] Choir 3']),
  ['[PCM] PanFlt.Pad', '[PCM] Tape Flute'], ['[PCM] SynStr.1', '[PCM] Strings'], ['[PCM] SynStr.2', '[PCM] Tape Str.'],
  ['[PCM] Lofi Puls1', '[ANLG] Pulse'], ['[PCM] Lofi Puls2', '[ANLG] Pulse'], ['[PCM] Lofi Squ', '[ANLG] Pulse'], ['[PCM] Lofi Tri', '[ANLG] Triangle'],
];
const WAVES = { 'korg-kingkorg': new Map(TO_NEO), 'korg-kingkorg-neo': new Map(TO_KING) };
const SAMES = { 'korg-kingkorg': new Map(SAME), 'korg-kingkorg-neo': new Map(SAME.map(([a, b]) => [b, a])) };
const CATEGORY = {
  'korg-kingkorg': { Brass: 'Synth', Strings: 'Pad/Air', Piano: 'Misc', Key: 'Misc' },
  'korg-kingkorg-neo': { 'Pad/Air': 'Strings', 'Bel/Dec': 'Key', Motion: 'Synth', Misc: 'Key' },
};

/** Oscillator type `type` of model `from` in model `to`: { type, how: 'same' | 'name' | 'near' | 'none' } ('none': a plain Saw). */
export function counterpart(from, to, type) {
  const A = MODELS[from], B = MODELS[to], tag = A.oscTypes[type];
  if (type < A.dwgs) return { type, how: 'same' };
  if (type === A.mic) return { type: B.mic, how: 'same' };
  const same = SAMES[from].get(tag), near = WAVES[from].get(tag);
  if (same) return { type: B.oscTypes.indexOf(same), how: 'name' };
  return near ? { type: B.oscTypes.indexOf(near), how: 'near' } : { type: 1, how: 'none' };
}
/** Category `n` of model `from` in model `to`: { n, same }. */
export function categoryIn(from, to, n) {
  const name = MODELS[from].categories[n], list = MODELS[to].categories, i = list.indexOf(name);
  return i >= 0 ? { n: i, same: true } : { n: Math.max(0, list.indexOf(CATEGORY[from][name])), same: false };
}
