// ASM Hydrasynth Deluxe: a Multi (128 bytes) and its two sounds. docs/devices/asm-hydrasynth.md, "Deluxe".
//
// The sounds are patches of their own: Multi M1 001 plays M1U 001 (Upper) and M1L 001 (Lower). The OS takes no Multi
// setting from MIDI while it plays, so a Multi is stored to be heard: the unit opens its Multi again after a store.

import { byteName } from '../generic/namefield.js';
import { word, setWord } from './asm-hydrasynth-codec.js';
import { balance } from './asm-hydrasynth-params.js';

export const MULTI = 128; // bytes
export const MULTI_BANKS = 5;
const NAME_AT = 2;
const VERSION_AT = 126;
const CATEGORY_AT = 19;
const COLOUR_AT = 20;
const MODE = 21; const VEL_SPLIT = 23; const LEVELS = [29, 31]; const BALANCE = 45;
export const multiName = (b, i) => `M${b + 1} ${String(i + 1).padStart(3, '0')}`;

const CATEGORIES = ['Ambient', 'ArpPad', 'ArpBass', 'ArpFx', 'Bass', 'BassAnlg', 'BassDark', 'BassFM', 'BassLead', 'BrassSyn', 'BrassSlo', 'BrasStab', 'ChordArp', 'ChordHit', 'ChordPad', 'Clav', 'Drum', 'E-piano', 'Fx', 'FxMusic', 'Keys', 'Lead', 'LeadAnlg', 'LeadDigi', 'Modular', 'Organ', 'PadAnalg', 'PadDigi', 'PercNoiz', 'PercPtch', 'Plucked', 'Rhythmic', 'Sequence', 'Stringed', 'StrngPad', 'Vocal'];
const NOTES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];

const dual = (d) => word(d, MODE) === 0;
const when = (f) => (d) => (f(d) ? {} : { hidden: true });
const W = (key, label, offset, section, group, x) => ({ key, label, offset, size: 2, littleEndian: true, signed: true, min: 0, section, group, ...x });
const list = (names, first = 0) => ({ options: names.map((n, i) => [first + i, n]), control: 'list' });
const TO = list(['Both', 'Upper', 'Lower']);
const level = { max: 480, format: (v) => `${((v - 360) / 10).toFixed(1)} dB` };
const octave = { max: 8, format: (v) => String(v - 4) };
const split = { dynamic: when((d) => dual(d) && word(d, VEL_SPLIT) === 1) };
const byte = (key, label, offset, options) => ({ key, label, offset, section: 'setup', group: 'Multi', ...options });

export const MULTI_PARAMS = [
  byte('category', 'Category', CATEGORY_AT, list(CATEGORIES)),
  byte('colour', 'Colour', COLOUR_AT, { min: 1, max: 32, ...list(Array.from({ length: 32 }, (_, i) => `Colour ${i + 1}`), 1) }),
  W('mode', 'Mode', MODE, 'setup', 'Keyboard', list(['Dual', 'KeySplit'])),
  W('velsplit', 'Velocity split', VEL_SPLIT, 'setup', 'Keyboard', { options: [[0, 'Off'], [1, 'On']], control: 'switch', dynamic: when(dual) }),
  W('keysplit', 'Key split', 37, 'setup', 'Keyboard', { options: Array.from({ length: 73 }, (_, i) => [24 + i, `${NOTES[i % 12]}${1 + Math.floor(i / 12)}`]), control: 'list', dynamic: when((d) => !dual(d)) }),
  W('crossfade', 'Crossfade', 39, 'setup', 'Keyboard', { max: 40, format: (v) => String(2 * v), dynamic: when((d) => !dual(d)) }),
  W('balance', 'Balance', BALANCE, 'setup', 'Mix', { max: 1024, format: balance }),
  W('arp', 'Arpeggiators', 47, 'setup', 'Mix', list(['Mono', 'Separate'])),
  W('upLevel', 'Level', LEVELS[1], 'upper', 'Upper', level), W('upOct', 'Octave', 43, 'upper', 'Upper', octave),
  W('upMin', 'Velocity from', 27, 'upper', 'Upper', { min: 1, max: 126, ...split }), W('upFade', 'Velocity fade', 35, 'upper', 'Upper', { max: 127, ...split }),
  W('loLevel', 'Level', LEVELS[0], 'lower', 'Lower', level), W('loOct', 'Octave', 41, 'lower', 'Lower', octave),
  W('loMax', 'Velocity up to', 25, 'lower', 'Lower', { min: 2, max: 127, ...split }), W('loFade', 'Velocity fade', 33, 'lower', 'Lower', { max: 127, ...split }),
  ...[['sustain', 'Sustain pedal', 49], ['ribbon', 'Ribbon', 51], ['bend', 'Pitch bend', 53], ['wheel', 'Mod wheel', 55]].map(([k, l, at]) => W(k, l, at, 'control', 'Controllers', TO)),
  ...Array.from({ length: 8 }, (_, m) => W(`macro${m + 1}`, `Macro ${m + 1}`, 57 + 2 * m, 'control', 'Macros', TO)),
];

const START = { mode: 0, velsplit: 0, keysplit: 60, crossfade: 0, loMax: 63, upMin: 64, loLevel: 360, upLevel: 360, loFade: 64, upFade: 64, loOct: 4, upOct: 4, balance: 512, arp: 1 };
const n = byteName({ at: NAME_AT, length: 16, pad: 0 });
export const MULTI_NAME = {
  ...n, help: '16 characters: letters, digits and signs',
  get: (d) => { const z = d.subarray(NAME_AT, NAME_AT + 16).indexOf(0); return n.get(z < 0 ? d : Uint8Array.from(d, (v, i) => (i >= NAME_AT + z && i < NAME_AT + 16 ? 0 : v))); },
  set: (d, t) => { n.set(d, t); d[NAME_AT + 16] = 0; return d; },
};
export function initMulti() {
  const d = new Uint8Array(MULTI);
  for (const p of MULTI_PARAMS) if (p.size === 2) setWord(d, p.offset, START[p.key] ?? 0);
  d[COLOUR_AT] = 1; setWord(d, VERSION_AT, 220);
  return MULTI_NAME.set(d, 'Init Multi');
}

/** The Multi in `bytes` as the unit has it after a write, or null. The balance of older versions was kept elsewhere. */
export function multiFrom(bytes) {
  if (bytes?.length !== MULTI || bytes[NAME_AT] < 32 || bytes[NAME_AT] > 126) return null;
  const d = Uint8Array.from(bytes);
  const v = word(d, VERSION_AT);
  if (v < 0x9a || (v > 1000 && v < 0x3bd5)) {
    setWord(d, BALANCE, word(d, LEVELS[0]));
    for (const o of LEVELS) setWord(d, o, 360);
    setWord(d, VERSION_AT, 220);
  }
  return d;
}

/** The page of the Multis: what reads, names, stores and selects one. */
export const multiObject = ({ read, names, write, select }) => ({
  key: 'multi', page: 'Multi', icon: '⧉', label: 'Multi', size: MULTI, init: initMulti, params: MULTI_PARAMS, cols: 3, notLive: true,
  sections: [['parts', 'Parts'], ['setup', 'Keyboard and mix'], ['upper', 'Upper'], ['lower', 'Lower'], ['control', 'Controllers']],
  multi: {
    tab: 'parts', label: 'Parts', count: 2, section: (i) => ['upper', 'lower'][i], partLabel: (i) => ['Upper', 'Lower'][i],
    columns: [{ label: 'Level', params: ['Level'] }, { label: 'Octave', params: ['Octave'] }, { label: 'Velocity', params: ['Velocity from', 'Velocity up to'] }, { label: 'Fade', params: ['Velocity fade'] }],
    note: 'Each part\'s MIDI channel is a setting of the unit: System Setup, MIDI: Page 5, with MIDITxRx on Separate.',
  },
  note: 'The unit takes these settings only when a Multi is stored. Its sounds are the patches of the same number in M1U-M5U (Upper) and M1L-M5L (Lower), on the Sound page.',
  name: (d) => MULTI_NAME.get(d).trim(), setName: (d, t) => MULTI_NAME.set(d, t), nameField: MULTI_NAME,
  mainlib: false,
  slots: {
    label: 'Multis', banks: Array.from({ length: MULTI_BANKS }, (_, b) => [b, `Bank M${b + 1}`]), count: 128, slotLabel: multiName, name: (d) => MULTI_NAME.get(d).trim(), writable: () => true, autoNames: [0],
    recall: select, scanBank: names, fetch: read, store: (b, i, _ctx, d) => write(b, i, d),
  },
});
