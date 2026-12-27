// The V-Piano tone of the bigger Roland FANTOMs (zencore-fantom.js, option `vpiano`): one modelled piano with the piano
// designer: the parts of the piano, and pitch, level and character of every key. Blocks as Roland's MIDI Implementation prints them.
//
//   const V = vpianoTone(B, { names })   names: the preset pianos by "Original Preset Number", [[number, name], ...]
//   V.L (layout), V.sections, V.layout, V.groupInfo

import { at } from './zencore-areas.js';
import { SCREEN } from './zencore-synth-names.js';

const NOTES = 128; const ROW = 24;
const noteName = SCREEN.note;
const short = (n) => noteName(n).replace(/ .*$/, '');
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const signed = (v, digits = 0) => `${v > 0 ? '+' : ''}${v.toFixed(digits)}`;

/** The three settings that every key has: [key, block, address, card, bytes, stored - shown, lowest, highest, type setting]. */
const BY_KEY = [
  { key: 'tune', struct: 'Piano Designer Tuning', cc: 4, group: 'Tuning of the keys', section: 'tuning', nibbles: 4, bias: 512, min: -500, max: 500, tenths: true, type: 'Tuning', what: 'the pitch of each key, in cents' },
  { key: 'level', struct: 'Piano Designer Level', cc: 8, group: 'Level of the keys', section: 'levels', bias: 64, min: -50, max: 0, type: 'Level', what: 'how much softer each key is' },
  { key: 'char', struct: 'Piano Designer Character', cc: 9, group: 'Character of the keys', section: 'character', bias: 64, min: -5, max: 5, type: 'Character', what: 'the character of each key' },
];

function keyRows(k) {
  return (off) => range(NOTES, (n) => ({
    key: `${k.key}${n}`, label: noteName(n), section: k.section, group: k.group, offset: off + n * (k.nibbles ?? 1), ...(k.nibbles ? { nibbles: k.nibbles } : { size: 1 }),
    bias: k.bias, min: k.min, max: k.max, default: 0, format: (v) => signed(k.tenths ? v / 10 : v, k.tenths ? 1 : 0),
  }));
}
/** Rows of two octaves; the last one is shorter. */
const keyGrid = (k) => ({
  wide: true, note: `Draw ${k.what}. Used when ${k.type} Type is USER.`,
  pattern: ({ params }) => {
    const of = new Map(params.map((p) => [p.key, p])); const steps = range(NOTES, (n) => of.get(`${k.key}${n}`));
    const lane = (a) => ({
      label: `${short(a)} to ${short(Math.min(NOTES, a + ROW) - 1)}`, kind: 'bar', min: k.min, max: k.max, zero: 0, steps: range(ROW, (i) => steps[Math.min(NOTES - 1, a + i)]), ...(a + ROW > NOTES ? { blank: (i) => a + i >= NOTES } : {}),
      ...(k.tenths ? { show: (v) => signed(v / 10, 1), parse: (t) => { const v = Number(String(t).replace('+', '')); return Number.isFinite(v) ? clamp(Math.round(10 * v), k.min, k.max) : null; } } : {}),
    });
    return { length: ROW, column: 'key', stepLabel: (i) => short(i).replace(/-?\d+$/, ''), lanes: range(Math.ceil(NOTES / ROW), (i) => lane(ROW * i)) };
  },
});

export function vpianoTone(B, { names }) {
  const presets = range(32, (i) => [i, `${i + 1} ${names.find(([n]) => n === i)?.[1] ?? ''}`.trim()]);
  const L = B.layout('vpiano', [
    { struct: 'V-Piano Tone Common', addr: 0, prefix: 'c_', section: 'tone', group: 'Tone',
      more: { 'Original Preset Number': { label: 'Original Preset', options: presets, format: undefined, control: 'list', help: 'The preset that this tone was made from' }, ...Object.fromEntries(['Tuning', 'Level', 'Character'].map((t) => [`${t} Type`, { help: `USER: the ${t.toLowerCase()} of the keys as drawn on its page` }])) } },
    { fx: 'mfx', addr: at(0, 0, 1), prefix: 'mfx_', section: 'mfx', group: 'MFX' },
    { struct: 'Piano Designer Basic', addr: at(0, 0, 3), prefix: 'd_', section: 'tone', group: 'Piano designer',
      labels: { 'Instruments Number': 'Piano', 'Key Off Resonance': 'Key Off Reso', 'String Resonance': 'String Reso', 'Damper Resonance': 'Damper Reso', 'Cabinet Resonance': 'Cabinet Reso', 'Sound Board Resonator': 'Sound Board' },
      more: { 'Instruments Number': { input: 'number', help: 'Roland does not publish which piano has which number' }, Lid: { help: 'More: the lid is more open and the sound is brighter' } } },
    ...BY_KEY.map((k) => ({ struct: k.struct, addr: at(0, 0, k.cc), params: keyRows(k) })),
  ]);
  return {
    L,
    sections: [{ key: 'tone', label: 'Tone' }, { key: 'tuning', label: 'Tuning' }, { key: 'levels', label: 'Level' }, { key: 'character', label: 'Character' }, { key: 'mfx', label: 'MFX' }],
    layout: [{ group: 'Tone' }, { group: 'Piano designer', wide: true }, ...BY_KEY.map((k) => ({ group: k.group, wide: true })), { group: 'MFX', wide: true }, { group: 'MFX control' }],
    groupInfo: Object.fromEntries(BY_KEY.map((k) => [k.group, keyGrid(k)])),
  };
}
/** Sizes of the blocks with one value for each key, for the caller's table of blocks. */
export const VPIANO_KEY_BLOCKS = { 'Piano Designer Tuning': [512, []], 'Piano Designer Level': [128, []], 'Piano Designer Character': [128, []] };
