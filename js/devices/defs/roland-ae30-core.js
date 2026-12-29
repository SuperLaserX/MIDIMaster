// Roland Aerophone AE-30 and AE-20 (2021): digital wind instruments. A scene has five parts (ZEN-Core tones, SuperNATURAL
// tones, drum kits) and what breath, bite, thumb and motion move. Built from Roland's MIDI Implementation 3.00 and Parameter
// Guide 07 only: the program that runs the units is encrypted. Nothing here was tried on a unit. docs/devices/roland-ae30.md.
//
//   aerophone({ id, name, number, motion })   the definition of one model; number: its last byte in the identity reply,
//                                             motion: it has the motion sensor and the thumb pad ("Only for AE-30")

import { readParam, writeParam } from '../../core/model/memmap.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { zencore, nameOf, setName, NAME_LENGTH, display } from './zencore-layout.js';
import { zencoreTranslator } from './zencore-translate.js';
import { zencoreViews } from './zencore-views.js';
import { zencoreFiles } from './zencore-files.js';
import { zencoreBanksPage } from './zencore-banks.js';
import { withPanel } from './zencore-panel.js';
import { sceneBlocks } from './zencore-scene.js';
import { zencoreAreas, at } from './zencore-areas.js';
import { SCREEN } from './zencore-synth-names.js';
import { AEROPHONE, ONLY_AE30 } from './roland-ae30-data.js';

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const num = (n, w) => String(n).padStart(w, '0');
const MODEL = [0, 0, 0, 0x7d];
const PARTS = 5;
const TEMP = at(1);
const SETUP = at(0, 0x10);
const USER_BANKS = 12;
const PER_BANK = 50;
const PRESET_SCENES = 480;

// ------------------------------------------------------------------ banks (Bank Select tables of the document)
const SCENE_MSB = 85;
const CATEGORIES = ['SYNTH HARD LEAD', 'SYNTH SOFT LEAD', 'SYNTH PAD/STRINGS', 'SYNTH BRASS/BASS', 'WOODWINDS', 'BRASSWINDS', 'STRINGS', 'ETHNIC', 'KEYBOARD', 'GUITAR/BASS', 'VOX/CHOIR', 'PERCUSSION'];
const SCENE_BANKS = [...range(USER_BANKS, (i) => [i, `U${num(i + 1, 2)} User Bank`]), ...CATEGORIES.map((c, i) => [64 + i, `P${num(i + 1, 2)} ${c}`])];
// the document prints how many user tones there are, not how many of the others
const TONE_BANKS = [
  { index: 0, name: 'User Tone', msb: 71, lsb: 8, count: 512 }, { index: 1, name: 'ZEN-Core PR-A', msb: 71, lsb: 72, count: 128 }, { index: 2, name: 'ZEN-Core PR-B', msb: 71, lsb: 73, count: 128 },
  { index: 3, name: 'ZEN-Core PR-C', msb: 71, lsb: 74, count: 128 }, { index: 4, name: 'SuperNATURAL Acoustic', msb: 89, lsb: 66, count: 128 }, { index: 5, name: 'Drum Kit', msb: 70, lsb: 66, count: 128 },
];
const DRUMS = 5;
const toneBytes = (g, i) => [g.msb, g.lsb + (i >> 7), i & 127];
/** The tone three bytes stand for: { group, i } or null. */
function toneAt(b, o = 0) {
  const g = TONE_BANKS.find((x) => b[o] === x.msb && b[o + 1] >= x.lsb && b[o + 1] < x.lsb + (x.count >> 7));
  return g ? { group: g, i: (b[o + 1] - g.lsb) * 128 + b[o + 2] } : null;
}
const numbers = (n) => range(n, (i) => [i, num(i + 1, 3)]);
const NUM128 = numbers(128);
const NUM512 = numbers(512);
/** Bank select MSB, LSB and program of a part as a bank list and a tone list; all three bytes go out together. */
function tonePicker(o, where) {
  const more = { section: where.section, group: where.group, offset: o, sendBytes: [o, 3], relayout: true };
  const banks = TONE_BANKS.map((g) => [g.index, g.name]);
  const bankOf = (d) => toneAt(d, o)?.group.index ?? 1000 + d[o] * 128 + d[o + 1];
  return [
    { ...more, key: `${where.prefix}tone_bank`, label: 'Bank', size: 2, options: banks, default: 1, bank: true,
      get: bankOf, set: (d, v) => { if (v === bankOf(d)) return; if (TONE_BANKS[v]) d.set(toneBytes(TONE_BANKS[v], 0), o); else if (v >= 1000) { d[o] = (v - 1000) >> 7; d[o + 1] = (v - 1000) & 127; } },
      dynamic: (d) => { const v = bankOf(d); return v < 1000 ? {} : { options: [...banks, [v, `Bank ${d[o]} / ${d[o + 1]}`]] }; } },
    { ...more, key: `${where.prefix}tone`, label: 'Tone', size: 3, min: 0, max: 511, default: 0, program: true, options: NUM128,
      get: (d) => toneAt(d, o)?.i ?? d[o + 2], set: (d, v) => { const x = toneAt(d, o); if (x) d.set(toneBytes(x.group, Math.min(v, x.group.count - 1)), o); else d[o + 2] = v & 127; },
      dynamic: (d) => ({ options: toneAt(d, o)?.group.count === 512 ? NUM512 : NUM128 }) },
  ];
}

// ------------------------------------------------------------------ names and cards (Parameter Guide)
const each = (list, from, to) => Object.fromEntries(list.map((x, i) => [from(x, i), to(x, i)]));
const N4 = [1, 2, 3, 4];
const orOff = (format = String) => ({ options: undefined, format: (v) => (v ? format(v - 1) : 'OFF'), default: 0 });
const HARMONY = {
  ...each(N4, (n) => `Harmony${n} Assign`, (n) => `Harmony ${n}`), 'Intelligent Harmony Scale': 'Int. Hrmny Scale', 'Intelligent Harmony Key': 'Int. Hrmny Key', ...each(N4, (n) => `Intelligent Harmony${n} Assign`, (n) => `Int. Harmony ${n}`),
};
const harmonyGroup = (l) => (/^Intelligent/.test(l) ? 'Intelligent harmony' : /Harmony/.test(l) ? 'Harmony' : null);
const HARMONY_MORE = { 'Harmony Type': { help: 'Normal: Harmony 1 to 4. Intelligent: the notes follow Int. Hrmny Scale and Key' } };
const L_COMMON = {
  ...HARMONY, ...each(['Volume', 'Tempo', 'Transpose', 'Octave Shift'], (n) => `Scene ${n}`, (n) => n), ...each(N4, (n) => `Control Source(${n})`, (n) => `Ctrl Source ${n}`), 'Controller Bend Range': 'Bend Range Ctrl', 'Bite Range Down': 'Bend Range Bite Dn',
  'Bite Range Up': 'Bend Range Bite Up', 'Bend Range Motion Down': 'Bend Range Motion Dn', 'IFX Delay Send Level': 'Delay send', 'Harmony Sw': 'Harmony Sw',
};
const commonGroup = (l) => harmonyGroup(l) ?? (/Range/.test(l) ? 'Bend range' : /^Motion/.test(l) ? 'Motion' : /^Control Source/.test(l) ? 'Control sources' : 'Scene');
const NOTES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const L_PART = {
  ...SCREEN.part, ...SCREEN.zone, 'Part Mode': 'Mode', 'Part Switch': 'PartSW', 'Output Assign': 'Output', 'Fixed Velocity': 'Fixed Velo', 'Scale Tune Type': 'Type', 'Scale Tune Key': 'Key', ...each(NOTES, (n, i) => `Scale Tune ${i + 1}`, (n, i) => String(i + 1)),
  'X-Fade Range Low': 'X-Fade Rng Low', 'X-Fade Range Up': 'X-Fade Rng Upp', 'X-Fade Range Fade Low': 'X-Fade FadeLow', 'X-Fade Range Fade Up': 'X-Fade FadeUpp', 'X-Fade Position': 'X-Fade Pos',
  'Rx S1 Button': 'Rx S1', 'Rx S2 Button': 'Rx S2', ...each(['X', 'C1', 'C2', 'C3', 'C4', 'C5', 'Tc', 'Ta'], (n) => `Rx Side Key (${n})`, (n) => `Rx ${n}`), 'Rx Breath Controller': 'Rx Breath', 'Rx Bite Controller (Down)': 'Rx Bite Dn', 'Rx Bite Controller (Up)': 'Rx Bite Up',
  'Rx Wheel Controller (Down)': 'Rx Lever Dn', 'Rx Wheel Controller (Up)': 'Rx Lever Up', 'Rx ThumbPad Controller': 'Rx Thumb Pad', 'Rx Motion Controller': 'Rx Motion',
};
const partGroup = (l) => (/^Rx /.test(l) ? 'Ctrl Rx' : /^Scale Tune/.test(l) ? 'Scale tune' : /^(Keyboard|Velocity (Range|Fade)|X-Fade)/.test(l) ? 'Range' : /Tune|Octave/.test(l) ? 'Pitch' : /Offset \(|Vibrato/.test(l) ? 'Tone offsets' : /Send|Output/.test(l) ? 'Sends' : /Part (Mode|Switch|Level|Pan)/.test(l) ? 'Part' : 'Playing');
const note = { format: SCREEN.note };
const PART_MORE = { 'Keyboard Range Lower': note, 'Keyboard Range Upper': { ...note, default: 127 }, 'Part Portamento Time (CC#5)': { format: (v) => (v > 127 ? 'TONE' : String(v)), default: 128 }, 'Part Mode': { help: 'Drone: long low notes, played while the assigned Drone Sw is on' } };
const panText = (v) => (v === 64 ? '0' : v < 64 ? `L${64 - v}` : `${v - 64}R`);
const L_EXT = {
  'MIDI Controller Mode Tx CH': 'Tx Channel', 'Ext Bank MSB (CC#0)': 'Bank MSB', 'Ext Bank LSB (CC#32)': 'Bank LSB', 'Ext Program Change': 'PC', 'Ext Velocity': 'Velocity', 'Ext Volume (CC#7)': 'Volume', 'Ext PAN (CC#10)': 'Pan', 'Ext Reverb Send Level (CC#91)': 'Reverb', 'Ext Chorus Send Level (CC#93)': 'Chorus',
  'Ext Coarse Tune (RPN#2)': 'Coarse', 'Ext Fine Tune (RPN#1)': 'Fine Tune', 'Ext Bend Range (RPN#0)': 'Bend Rng', 'Ext Modulation (CC#1)': 'Modulation', 'Ext Cutoff Offset (CC#74)': 'Cutoff', 'Ext Resonance Offset (CC#71)': 'Resonance', 'Ext Attack Time Offset (CC#73)': 'Attack', 'Ext Decay Time Offset (CC#75)': 'Decay',
  'Ext Release Time Offset (CC#72)': 'Release', 'Ext Mono/Poly (CC#126/127)': 'MONO/POLY',
};
const velocityText = (first) => (v) => (v ? `Fixed ${v - 1 + first}` : 'Tongued');
const EXT_MORE = { ...each(Object.keys(L_EXT).filter((l) => /Volume|Send|Modulation|Offset/.test(l)), (l) => l, () => orOff()), 'Ext PAN (CC#10)': orOff(panText), 'Ext Velocity': { format: velocityText(0), default: 0 }, 'Ext Program Change': { control: 'list' }, 'MIDI Controller Mode Tx CH': { options: range(16, (i) => [i + 1, String(i + 1)]) } };
const L_SYS = {
  ...HARMONY, 'Master Tune': 'Master Tuning', 'Control Source Select': 'Ctrl Source Select', ...each(N4, (n) => `System Control Source(${n})`, (n) => `System Ctrl Source ${n}`), 'Edit Confirm Sw': 'Edit Confirm', 'MIDI Control Sound': 'MIDI Ctrl Sound', 'Out PC On Midi Control Mode': 'MIDI Ctrl PC',
  'Out BS On Midi Control Mode': 'MIDI Ctrl BS', 'MIDI OUT Velocity': 'MIDI Velocity', 'Bite Control Mode': 'Bite Ctrl Mode', 'Bite Center': 'Bite Center (Sax)', 'E-WIND Bite Sense': 'Bite Sense (E-Wind)', 'Bend Range Source Select': 'Bend Range Source', 'Control Bend Range': 'Bend Range Ctrl',
  'Bite Range Down': 'Bite Dn (Sax)', 'Bite Range Up': 'Bite Up (Sax)', 'Bite Range (E Wind) Down': 'Bite Dn (E-Wind)', 'Bite Range (E Wind) Up': 'Bite Up (E-Wind)', 'Bend Range Motion Down': 'Motion Dn (Normal)', 'Bend Range Motion Up': 'Motion Up (Normal)', 'Bend Range (Vib) Motion Down': 'Motion Dn (Vibrato)', 'Bend Range (Vib) Motion Up': 'Motion Up (Vibrato)',
  'Motion Control Mode': 'Motion Ctrl Mode', 'Harmony Source Select': 'Harmony Source', ...each([['S1 S2', 'S1/S2'], ['Key', 'Key'], ['Breath', 'Breath'], ['Bite', 'Bite'], ['Lever', 'Lever'], ['Pad', 'Thumb Pad'], ['Motion', 'Motion']], ([n]) => `Assign Source Select ${n}`, ([, n]) => `Asgn Src ${n}`),
};
const systemGroup = (l) => harmonyGroup(l) ?? (/^Key Function/.test(l) ? 'Key function' : /^Assign Source/.test(l) ? 'Assign source' : /Control Source/.test(l) ? 'Control sources' : /Range/.test(l) ? 'Bend range' : /^(Bite|E-WIND)/.test(l) ? 'Bite' : /^Breath/.test(l) ? 'Breath' : /^(Motion|Thumb)/.test(l) ? 'Motion and thumb pad'
  : /MIDI|Midi/.test(l) ? 'MIDI control mode' : /Fingering|Key Delay|Octave Key|Hold Mode/.test(l) ? 'Keys' : /Volume$|Speaker|Output/.test(l) ? 'Output' : /Tune|Transpose|Key Shift/.test(l) ? 'Tuning' : 'General');
const KEYS = ['Oct+1', 'Oct+2', 'Oct-1', 'Oct-2', 'X', '1', '2', '3', '4', '5', '6', 'C', 'B', 'P', 'C1', 'C2', 'C3', 'C4', 'Tc', 'Ta', 'Tf', 'Eb', 'Bb', 'G#', 'C#', 'C5'];
const PLAY = ['Keys', 'Key function', 'Breath', 'Bite', 'Motion and thumb pad', 'Bend range'];

// The controllers, their assignments and places. [name, assignments, offset in the scene, offset in the system, AE-30 only]
const CONTROLS = [
  ['Breath', 8, 0x0b, 0x0c], ['Bite Down', 4, 0x0d, 0x0e], ['Bite Up', 4, 0x0e, 0x0f], ['Lever Down', 2, 0x0f, 0x10], ['Lever Up', 2, 0x10, 0x11], ['Thumb Pad', 4, 0x11, 0x12, true], ['Motion', 2, 0x12, 0x13, true],
  ['S1', 2, 1, 2], ['S2', 2, 2, 3], ...['X', 'C1', 'C2', 'C3', 'C4', 'C5', 'Tc', 'Ta'].map((k, i) => [k, 2, 3 + i, 4 + i]),
];
const MIDI_OUT = 0x12; // the same controllers again, for the MIDI control mode
const FUNC = AEROPHONE.Assign[1][0][4].split('|');
const at0 = (name) => FUNC.indexOf(name);
const FOR_MIDI = new Set([...range(at0('After Touch') + 1, (i) => i), at0('Drone Sw'), at0('Harmony Sw'), at0('Start(FA)/Stop(FC)')]);
const NOT_AE20 = new Set([at0('Int. Hrmny Scale'), at0('Key Set')]);
const L_ASSIGN = { 'Input Min': 'In Min', 'Input Max': 'In Max', 'Output Min': 'Out Min', 'Output Max': 'Out Max' };
const HEX7 = { format: (v) => v.toString(16).toUpperCase().padStart(7, '0'), parse: (t) => (/^[0-9a-f]{1,7}$/i.test(t.trim()) ? parseInt(t, 16) : null), input: 'number' };

const at64 = (v) => Math.max(-1, Math.min(1, (v - 64) / 63));
const NOT_TRIED = 'Never tried on a unit: make a complete dump before the first Store.';

export function aerophone({ id, name: N, number, motion }) {
  const Z = zencore({
    model: MODEL, synthPartial: 29, categories: 49, portamentoCurve: [0, 2], mfxTypes: 92, chorusTypes: 9, reverbTypes: 7,
    typeLabels: { chorus: [[0, 'OFF'], [1, '1 Chorus'], [2, '2 CE-1'], [3, '3 SDD-320'], [9, '4 JUNO-106 Chorus']], reverb: ['OFF', '1 INTEGRA7Rev', '2 Warm Hall', '3 Hall', '4 GS Reverb', '5 SRV-2000', '6 SRV-2000NL', '7 GM2 Reverb'].map((t, i) => [i, t]) },
  });
  // the numbers stored are those of the shared ZEN-Core list; the Parameter Guide counts each block's own types from 1
  const DELAYS = [[0, 'OFF'], [4, '1 Delay'], [5, '2 T-Ctrl Dly'], [6, '3 Delay → Trem'], [7, '4 2Tap PanDly'], [8, '5 3Tap PanDly']];
  Z.tone.requests = Z.tone.blocks.map((b) => [b.addr, b.size]); // the document: requests only with a start and size of its tables
  const TR = zencoreTranslator(Z, { id, model: N });
  const V = zencoreViews(Z, TR);
  const F = zencoreFiles(Z);
  const [assignSize, assignRows] = AEROPHONE.Assign;
  const structs = { ...AEROPHONE, ...Object.fromEntries([2, 4, 8].map((n) => [`Assign${n}`, [n * assignSize, range(n, (k) => assignRows.map(([o, ...r]) => [o + 16 * k, ...r])).flat()]])) };
  const B = sceneBlocks(Z, structs);
  /** Settings that this model does not have: their bytes stay, no page shows them. */
  const own = (struct, more = {}) => (motion ? more : { ...more, ...each(ONLY_AE30[struct] ?? [], (l) => l, () => ({ internal: true })) });
  const controls = CONTROLS.filter((c) => motion || !c[4]);

  /** The assignment blocks of a scene or of the system. where: 2 = the place in the scene, 3 = in the system. */
  const assigns = (where) => ['int', 'midi'].flatMap((way) => controls.map((c) => {
    const [name, count] = c;
    const functions = display(FUNC.join('|'), 0, FUNC.length - 1).options.filter(([v]) => (way === 'midi' ? FOR_MIDI.has(v) : v !== at0('Start(FA)/Stop(FC)') && (motion || !NOT_AE20.has(v))));
    return {
      struct: `Assign${count}`, key: `${way} ${name}`, addr: at(0, 0, c[where] + (way === 'midi' ? MIDI_OUT : 0)),
      params: (off) => range(count, (k) => {
        const group = `${way === 'midi' ? 'MIDI' : 'Assign'} ${name}${count > 1 ? ` ${k + 1}` : ''}`;
        return B.rowParams('Assign', off + 16 * k, { prefix: `${way}_${name.toLowerCase().replace(' ', '_')}${k + 1}_`, section: way, group, labels: L_ASSIGN, more: {
          Function: { options: functions, dynamic: (d) => { const v = d[off + 16 * k]; return functions.some(([x]) => x === v) ? {} : { options: [...functions, [v, FUNC[v] ?? `Function ${v}`]] }; } },
          'Input Max': { default: 127 }, 'Output Max': { default: 127 }, Mode: { default: 1 },
        } });
      }).flat(),
    };
  }));
  const partRows = (i) => (off) => {
    const w = { prefix: `part${i + 1}_`, section: `part${i + 1}`, group: 'Part' };
    const rows = B.rowParams('Scene Part', off, { ...w, group: partGroup, labels: L_PART, more: own('Scene Part', PART_MORE) });
    rows.splice(2, 3, ...tonePicker(off + 2, w));
    return rows;
  };

  // ---------------------------------------------------------------- layouts
  const SCENE = B.layout('scene', [
    { struct: 'Scene Common', addr: 0, section: 'common', group: commonGroup, labels: L_COMMON, more: own('Scene Common', { ...HARMONY_MORE, 'Scene Tempo': SCREEN.tempo, 'Scene Volume': { default: 127 }, 'Controller Bend Range': { default: 2 }, 'IFX Delay Send Level': { section: 'ifx', group: 'IFX' } }) },
    ...assigns(2),
    ...range(PARTS, (i) => ({ struct: 'Scene Part', part: i, addr: at(0, 0, 0x30 + i), params: partRows(i) })),
    ...range(PARTS, (i) => ({ struct: 'Part EQ', part: i, addr: at(0, 0, 0x40 + i), prefix: `eq${i + 1}_`, section: `part${i + 1}`, group: 'EQ', labels: { ...SCREEN.eq, 'EQ Switch': 'EQ Switch' } })),
    ...range(PARTS, (i) => ({ fx: 'mfx', part: i, addr: at(0, 0, 0x50 + 2 * i), prefix: `mfx${i + 1}_`, section: `mfx${i + 1}`, group: `MFX ${i + 1}` })),
    ...range(2, (i) => ({ struct: 'MIDI Control', part: i, addr: at(0, 0, 0x60 + i), prefix: `ext${i + 1}_`, section: 'ext', group: `MIDI control ${i + 1}`, labels: L_EXT, more: EXT_MORE })),
    { fx: 'chorus', key: 'cho', addr: at(0, 0, 0x70), prefix: 'cho_', section: 'fx', group: 'Chorus' },
    { fx: 'chorus', key: 'dly', addr: at(0, 0, 0x71), prefix: 'dly_', section: 'fx', group: 'Delay', labels: DELAYS },
    { fx: 'reverb', key: 'rev', addr: at(0, 0, 0x72), prefix: 'rev_', section: 'fx', group: 'Reverb' },
    { fx: 'mfx', key: 'ifx', part: PARTS, addr: at(0, 0, 0x73), prefix: 'ifx_', section: 'ifx', group: 'IFX' },
  ].sort((a, b) => a.addr - b.addr));
  const favorite = (i) => (off) => {
    const w = { section: 'favorites', group: `Favorite ${i + 1}` };
    const [on] = B.rowParams('Favorite', off, { ...w, prefix: `fav${num(i + 1, 2)}_`, labels: { 'Favorite Switch': 'On' } });
    const bankOf = (d) => (d[off + 1] === SCENE_MSB && SCENE_BANKS.some(([b]) => b === d[off + 2]) ? d[off + 2] : 1000 + d[off + 1] * 128 + d[off + 2]);
    return [on, { ...w, key: `fav${num(i + 1, 2)}_bank`, label: 'Bank', offset: off + 1, size: 2, sendBytes: [off + 1, 2], bank: true, options: SCENE_BANKS, default: 64, relayout: true,
      get: bankOf, set: (d, v) => { if (v === bankOf(d)) return; d[off + 1] = v < 1000 ? SCENE_MSB : (v - 1000) >> 7; d[off + 2] = v < 1000 ? v : (v - 1000) & 127; }, dynamic: (d) => { const v = bankOf(d); return v < 1000 ? {} : { options: [...SCENE_BANKS, [v, `Bank ${d[off + 1]} / ${d[off + 2]}`]] }; } },
    { ...w, key: `fav${num(i + 1, 2)}_scene`, label: 'Scene', offset: off + 3, size: 1, program: true, options: NUM128, default: 0,
      dynamic: (d, ctx) => { const b = bankOf(d); return b < USER_BANKS && d[off + 3] < PER_BANK ? { options: range(PER_BANK, (n) => [n, `${num(n + 1, 2)} ${String(ctx?.names?.scene?.get?.(`${b}:${n}`) ?? '').trim()}`.trim()]) } : {}; } }];
  };
  const SYSTEM = B.layout('system', [
    { struct: 'System Common', addr: 0, prefix: 'sys_', section: 'system', group: systemGroup, labels: { ...L_SYS, 'Transpose (Volume) Knob Mode': motion ? 'Transpose Knob Mode' : 'Volume Knob Mode' }, more: own('System Common', {
      ...HARMONY_MORE, 'Master Tune': SCREEN.masterTune, 'MIDI OUT Velocity': { format: (v) => (v ? `Fixed ${v}` : 'Tongued'), default: 0 }, 'Fingering Mode': { help: 'Flute and Clarinet came with a later version of the unit\'s program' }, 'System Transpose': { help: 'Used when Transpose Mode is System' },
      ...each(KEYS, (k) => `Key Function (${k})`, (k, i) => ({ label: k, key: `sys_key${num(i + 1, 2)}_function`, default: 1 })), 'Breath Curve': { default: 5 }, 'Control Bend Range': { default: 2 },
    }) },
    ...assigns(3),
    ...range(36, (i) => ({ struct: 'Fingering', part: i, addr: at(0, 0, 0x40, 0x20 * i), prefix: `fing${num(i + 1, 2)}_`, section: 'fingerings', group: `Fingering ${i + 1}`, labels: { 'Fingering Switch': 'On', 'Fingering Key': 'Note', 'Fingering Setting': 'Keys (code)' }, more: { 'Fingering Key': { default: 60 }, 'Fingering Setting': HEX7 } })),
    ...range(12, (i) => ({ struct: 'Favorite', part: i, addr: at(0, 0, 0x60, 4 * i), params: favorite(i) })),
  ].sort((a, b) => a.addr - b.addr));
  for (const p of SYSTEM.params) if (p.section === 'system') p.section = PLAY.includes(p.group) ? 'play' : /armony/.test(p.group) ? 'harmony' : p.group === 'Assign source' ? 'int' : 'system';
  const L_NOW = { 'Harmony Sw (CC#28)': 'Harmony', 'Scale Tune Sw (CC#31)': 'Scale Tune', 'Drone Switch': 'Drone', 'Favorite Number': 'Favorite', 'Fingering Status': 'Keys pressed (code)', 'Fingering Status Switch': 'Send keys pressed' };
  const shown = { readOnly: true };
  const NOW = B.layout('setup', [{ struct: 'Setup', addr: 0, prefix: 'now_', section: 'now', labels: L_NOW, group: (l) => (/^Scene|Favorite/.test(l) ? 'Scene' : /Battery|Transmit|Fingering/.test(l) ? 'Unit' : 'Switches'), more: {
    'Scene bank MSB': shown, 'Scene bank LSB': shown, 'Scene program': { ...shown, options: range(128, (v) => [v, String(v + 1)]) }, 'Favorite Number': { ...shown, format: (v) => String(v + 1) }, 'Battery Level': { ...shown, format: (v) => `${v} of 4` },
    'Fingering Status': { ...HEX7, ...shown }, 'Transmit Edit Data': { help: 'On: the unit sends what is changed on it' }, 'Fingering Status Switch': { options: [[0, 'OFF'], [1, 'ON']], control: 'switch' },
  } }]);
  const PART = SCENE.blocks.filter((b) => b.key === 'Scene Part');
  const TONE_OFF = PART.map((b) => b.off + 2);
  const get = (L, d, k) => readParam(d, { ...L.p(k), dynamic: undefined });
  const put = (L, d, k, v) => writeParam(d, { ...L.p(k), dynamic: undefined }, v);

  function sceneInit() {
    const d = SCENE.init();
    setName(d, 'INIT SCENE');
    const set = (k, v) => put(SCENE, d, k, v);
    range(PARTS, (i) => {
      const s = `part${i + 1}_`;
      for (const [k, v] of [['part_switch', i ? 0 : 1], ['part_level', 100], ['part_pan', 64], ['velocity_range_upper', 127], ['part_mono_poly', 2], ['part_legato_switch', 2], ['part_portamento_switch', 2], ['unison_switch', 2], ['scale_tune_type', 1], ['fixed_velocity', 100], ['x_fade_range_up', 127]]) set(s + k, v);
      for (const p of SCENE.params) if (p.section === `part${i + 1}` && p.group === 'Ctrl Rx') writeParam(d, p, 1);
      set(`eq${i + 1}_eq_switch`, 0);
      d.set(toneBytes(TONE_BANKS[1], 0), TONE_OFF[i]);
    });
    // our own start: the breath plays the expression, lip and lever bend
    for (const [k, f] of [['breath1', 'CC 11'], ['bite_down1', 'Bend Down'], ['bite_up1', 'Bend Up'], ['lever_down1', 'Bend Down'], ['lever_up1', 'Bend Up']]) for (const way of ['int', 'midi']) set(`${way}_${k}_function`, at0(f));
    return d;
  }

  // ---------------------------------------------------------------- addresses
  const sceneLabel = (i) => `User scene U${num(Math.floor(i / PER_BANK) + 1, 2)}-${num((i % PER_BANK) + 1, 2)}`;
  const SCENE_L = { ...SCENE, init: sceneInit };
  const A = zencoreAreas(Z, {
    name: N, definition: () => def,
    areas: [
      { key: 'system', label: 'System', base: 0, L: SYSTEM, object: 'system', seconds: 5 },
      { key: 'now', label: 'Status', base: SETUP, L: NOW, object: 'now', dump: false },
      { key: 'scene', label: 'Scene being played', base: TEMP, L: SCENE_L, object: 'scene', seconds: 4 },
      { key: 'parttone', label: (i) => `Tone of part ${i + 1}`, base: at(2), step: at(0, 1), count: 4, L: Z.tone, object: 'tone', seconds: 3 },
      { key: 'scenes', label: sceneLabel, base: at(0x40), step: at(0, 1), count: USER_BANKS * PER_BANK, L: SCENE_L, object: 'scene', entry: 'User scenes', seconds: 4, init: (i) => { const d = sceneInit(); setName(d, `User Scene ${i + 1}`); return d; } },
      // the same on every unit: read one by one, not part of a complete dump
      { key: 'presets', label: (i) => `Preset scene ${num(i + 1, 3)}`, base: at(0x50), step: at(0, 1), count: PRESET_SCENES, L: SCENE_L, object: 'scene', dump: false, init: (i) => { const d = sceneInit(); setName(d, `Preset ${i + 1}`); return d; } },
    ],
  });
  const COMMON_ONLY = { size: SCENE.blocks[0].size, blocks: [SCENE.blocks[0]], requests: [SCENE.requests[0]] };
  const readName = async (api, a) => nameOf(await A.read(api, COMMON_ONLY, a)); // the whole first block: the document allows no smaller request

  // ---------------------------------------------------------------- scene page
  const FAMILY = 'roland-ae30-scene';
  function sceneToCommon(d) {
    const g = (k) => get(SCENE, d, k);
    const level = (pre) => (g(`${pre}_switch`) && g(`${pre}_type`) ? g(`${pre}_level`) / 127 : 0);
    const effects = { ...(level('cho') ? { chorus: { type: 'Chorus', level: level('cho') } } : {}), ...(level('dly') ? { delay: { type: 'Delay', level: level('dly') } } : {}), ...(level('rev') ? { reverb: { type: 'Hall', level: level('rev') } } : {}) };
    return {
      model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', tempo: g('scene_tempo') / 100,
      parts: range(PARTS, (i) => {
        const s = `part${i + 1}_`; const x = toneAt(d, TONE_OFF[i]);
        return {
          on: !!g(`${s}part_switch`), program: { bank: g(`${s}tone_bank`), number: g(`${s}tone`) }, level: g(`${s}part_level`) / 127, pan: at64(g(`${s}part_pan`)), transpose: g(`${s}part_coarse_tune`) + 12 * g(`${s}part_octave_shift`), fine: g(`${s}part_fine_tune`),
          low: g(`${s}keyboard_range_lower`), high: g(`${s}keyboard_range_upper`), velLow: g(`${s}velocity_range_lower`), velHigh: g(`${s}velocity_range_upper`), rhythm: x?.group.index === DRUMS,
        };
      }),
      effects, extra: { family: FAMILY, model: id, scene: SCENE.blocks.map((b) => [b.addr, toBase64(d.subarray(b.off, b.off + b.size))]), match: hashBytes(d.subarray(16)) },
    };
  }
  function sceneFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (c.extra?.family === FAMILY && Array.isArray(c.extra.scene)) { // by address: the AE-20 has fewer blocks
      for (const [a, text] of c.extra.scene) { const b = SCENE.blocks.find((x) => x.addr === a); const from = fromBase64(text); if (b && from.length === b.size) d.set(from, b.off); }
      r.mapped.push(c.extra.model === id ? 'the whole scene (same model)' : 'the whole scene (AE-30 and AE-20 share it)');
      if (c.extra.model !== id) r.dropped.push(motion ? 'Thumb pad and motion keep their settings: the AE-20 has none' : 'Thumb pad and motion: the AE-20 does not have them');
      return { data: d, report: r };
    }
    const set = (k, v, what) => { put(SCENE, d, k, v); if (what) r.mapped.push(what); };
    const list = (c.parts || []).filter(Boolean);
    if (list.length > PARTS) r.dropped.push(`${list.length - PARTS} part(s) beyond the ${PARTS} parts`);
    range(PARTS, (i) => {
      const p = list[i]; const s = `part${i + 1}_`;
      set(`${s}part_switch`, p && p.on !== false ? 1 : 0, p ? `Part ${i + 1}` : undefined);
      if (!p) return;
      if (p.rhythm) d.set(toneBytes(TONE_BANKS[DRUMS], 0), TONE_OFF[i]);
      if (p.level !== undefined) set(`${s}part_level`, p.level * 127, `Part ${i + 1} level`);
      if (typeof p.pan === 'number') set(`${s}part_pan`, 64 + p.pan * 63);
      if (typeof p.transpose === 'number') { set(`${s}part_octave_shift`, 0); set(`${s}part_coarse_tune`, p.transpose, `Part ${i + 1} transpose`); }
      if (typeof p.fine === 'number') set(`${s}part_fine_tune`, p.fine);
      for (const [from, to] of [['low', 'keyboard_range_lower'], ['high', 'keyboard_range_upper'], ['velLow', 'velocity_range_lower'], ['velHigh', 'velocity_range_upper']]) if (typeof p[from] === 'number') set(s + to, Math.max(to.startsWith('velocity') ? 1 : 0, p[from]));
    });
    if (typeof c.tempo === 'number') set('scene_tempo', Math.max(2000, Math.min(30000, Math.round(c.tempo * 100))), 'Tempo');
    if (list.length) r.approximated.push('Tones left to choose: another instrument\'s program numbers do not apply here');
    if (c.arpeggio?.on) r.dropped.push('Arpeggio');
    for (const [k, pre, type] of [['chorus', 'cho_', 1], ['delay', 'dly_', 4], ['reverb', 'rev_', 3]]) if (c.effects?.[k]?.level > 0) { set(`${pre}type`, type); set(`${pre}switch`, 1); set(`${pre}level`, c.effects[k].level * 127, `${k[0].toUpperCase()}${k.slice(1)} level`); }
    return { data: d, report: tidy(r) };
  }
  const cards = (...groups) => groups.map((group) => ({ group }));
  const wide = (g) => [{ group: g, wide: true }, { group: `${g} control` }];
  const assignCards = (L) => [...new Set(L.params.filter((p) => p.section === 'int' || p.section === 'midi').map((p) => p.group))].filter((g) => g !== 'Assign source');
  const ROWS_NOTE = 'S1, S2 and the keys: Out Min is the value when released, Out Max when pressed.';
  const assignTab = (key, what) => ({ key, label: key === 'int' ? 'Assign' : 'MIDI assign', rows: { match: key === 'int' ? /^Assign (?!source)/ : /^MIDI (?!control)/, title: key === 'int' ? 'Controllers' : 'Controllers in MIDI control mode', head: 'Controller', note: `${what} ${ROWS_NOTE}` } });
  const PRESETS = USER_BANKS;
  const isUser = (b) => b < USER_BANKS;
  const sceneAddress = (b, i) => (isUser(b) ? A.address('scenes', b * PER_BANK + i) : A.address('presets', i));
  const sceneText = (b, i) => `U${num(b + 1, 2)}-${num(i + 1, 2)}`;
  const nameIn = (ctx, k) => String(ctx?.names?.scene?.get?.(k) ?? '').trim();
  const sceneObject = {
    ...A.live(SCENE_L, () => TEMP), key: 'scene', page: 'Scene', icon: '▦', label: 'Scene', cols: 3, autoLoad: true, init: sceneInit,
    sections: [{ key: 'common', label: 'Scene' }, ...range(PARTS, (i) => ({ key: `part${i + 1}`, label: `Part ${i + 1}` })), assignTab('int', 'Used when Asgn Src of the controller (System page) is Scene.'), assignTab('midi', 'What the controllers send in MIDI control mode.'), { key: 'ext', label: 'MIDI control' },
      ...range(PARTS, (i) => ({ key: `mfx${i + 1}`, label: `MFX ${i + 1}` })), { key: 'ifx', label: 'IFX' }, { key: 'fx', label: 'Chorus / Delay / Reverb' }],
    layout: [...cards('Scene', 'Bend range', ...(motion ? ['Motion'] : []), 'Harmony', ...(motion ? ['Intelligent harmony'] : []), 'Control sources', 'Part', 'Playing', 'Sends', 'Pitch', 'Tone offsets', 'Range', 'EQ', 'Ctrl Rx', 'Scale tune', ...assignCards(SCENE), 'MIDI control 1', 'MIDI control 2'), ...[...range(PARTS, (i) => `MFX ${i + 1}`), 'IFX'].flatMap(wide), ...cards('Chorus', 'Delay', 'Reverb')],
    groupInfo: {
      'Bend range': { note: 'Used when Bend Range Source (System page) is Scene.' }, Harmony: { note: 'Used when Harmony Source (System page) is Scene.' }, 'Control sources': { note: 'Used when Ctrl Source Select (System page) is Scene.' },
      IFX: { note: 'For the parts whose Output is IFX.' }, 'Scale tune': { note: '1 is the note of Key, 2 the next semitone.' },
      'MIDI control 1': { note: 'Sent when the scene is called up in MIDI control mode. OFF: not sent.', envelope: false }, 'MIDI control 2': { note: 'The document gives a scene two of these and does not say when each is used.', envelope: false }, 'Tone offsets': { envelope: false },
    },
    name: nameOf, setName: (d, s) => setName(d, s),
    nameField: { length: NAME_LENGTH, help: 'Printable ASCII', get: nameOf, set: (d, s) => setName(d, s), send: (d, ctx) => [Z.nameMessage(ctx.deviceId, TEMP, d)] },
    sendAll: { label: `Send to ${N}`, title: 'Write the whole scene into the one being played', memory: false, build: (d, ctx) => A.write(ctx.deviceId, SCENE, TEMP, d) },
    fromSyx: A.fromSyx(SCENE_L, ['scene', 'scenes', 'presets']),
    toCommon: sceneToCommon, fromCommon: sceneFromCommon, namesFrom: ['scene'],
    note: `${NOT_TRIED} This is the scene being played: write it on the ${N} or store it here to keep it.`,
    multi: {
      page: 'Parts', label: 'Parts', count: PARTS, section: (i) => `part${i + 1}`, partLabel: (i) => `Part ${i + 1}`,
      columns: [{ label: 'On', params: ['PartSW'], role: 'on' }, { label: 'Tone', params: ['Bank', 'Tone'], role: 'patch' }, { label: 'Level', params: ['Level'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'Mode', params: ['Mode'] }],
      note: 'All parts that are on play together. The document gives them no MIDI channels of their own.',
    },
    slots: {
      label: 'Scenes', banks: [...SCENE_BANKS.slice(0, USER_BANKS), [PRESETS, 'Preset scenes']], count: (b) => (isUser(b) ? PER_BANK : PRESET_SCENES), slotLabel: (b, i) => (isUser(b) ? num(i + 1, 2) : num(i + 1, 3)), needs: 'sysex', name: nameOf, writable: isUser,
      recall: (b, i) => (isUser(b) ? [[0xb0, 0, SCENE_MSB], [0xb0, 32, b], [0xc0, i]] : []),
      play: async (api, b, i) => { if (isUser(b)) { api.send(sceneObject.slots.recall(b, i)); return; } const d = await A.read(api, SCENE_L, sceneAddress(b, i)); api.send(A.write(api.ctx.deviceId, SCENE, TEMP, d)); },
      fetch: (api, b, i) => A.read(api, SCENE_L, sceneAddress(b, i)), fetchName: (api, b, i) => readName(api, sceneAddress(b, i)),
      store: (b, i, ctx, d) => A.write(ctx.deviceId, SCENE, sceneAddress(b, i), d),
      storeQuestion: (b, i, ctx, d) => { const old = nameIn(ctx, `${b}:${i}`); return `Store "${nameOf(d)}" as user scene ${sceneText(b, i)}?${old ? ` It holds "${old}".` : ''} Storing over MIDI has not been tried on an ${N}.`; },
      note: (b) => (isUser(b) ? 'Play calls the scene up. Edit reads it into the editor without playing it.' : 'Play reads the scene and sends it to the one being played. The document gives no program numbers for this list.'),
    },
  };

  // ---------------------------------------------------------------- tone page
  const target = { part: 0 };
  const toneBase = () => A.address('parttone', target.part);
  const toneObject = withPanel({
    ...V.tone({ base: toneBase, isBase: A.baseIn(['parttone']), what: N }),
    key: 'tone', page: 'Tone', label: 'Tone', icon: '◆', fromSyx: A.fromSyx(Z.tone, ['parttone']),
    target: { label: 'Edit', title: 'The part whose tone this page edits', options: () => range(4, (i) => [String(i), `Part ${i + 1}`]), value: () => String(target.part), set: (v) => { target.part = Number(v); } },
    sendAll: { label: `Send to ${N}`, title: 'Write the whole tone into the part', memory: false, build: (d, ctx) => Z.write(ctx.deviceId, Z.tone, toneBase(), d) },
    note: `For parts 1 to 4 with a ZEN-Core tone; SuperNATURAL tones and drum kits have no settings here. User tones have no MIDI address: to keep a tone, save it as .svz (Sound files page), copy it to ROLAND/SOUND on the unit's USB flash drive, and use Import Tone (hold MENU at power-on).`,
  }, { Z, base: toneBase, audition: () => ({ channel: 0 }) });

  // ---------------------------------------------------------------- system and status
  const systemObject = {
    ...A.live(SYSTEM, () => 0), key: 'system', page: 'System', icon: '⚙', label: 'System', cols: 3, init: SYSTEM.init, mainlib: false,
    sections: [{ key: 'system', label: 'System' }, { key: 'play', label: 'Playing' }, { key: 'harmony', label: 'Harmony' }, assignTab('int', 'Used by the controllers whose Asgn Src is System.'), assignTab('midi', 'What the controllers send in MIDI control mode.'), { key: 'fingerings', label: 'Fingerings', rows: { match: /^Fingering \d/, title: 'User fingerings', head: 'No.', note: 'The document does not say which key each digit of the code stands for: set the fingering on the unit, then read it.' } }, { key: 'favorites', label: 'Favorites', rows: { match: /^Favorite \d/, title: 'Favorites', head: 'No.' } }],
    layout: [...cards('General', 'Tuning', 'Output', 'MIDI control mode', 'Control sources', 'Keys', 'Breath', 'Bite', ...(motion ? ['Motion and thumb pad'] : []), 'Bend range', 'Harmony', ...(motion ? ['Intelligent harmony'] : []), 'Assign source'), { group: 'Key function', wide: true }, ...cards(...assignCards(SYSTEM), ...range(36, (i) => `Fingering ${i + 1}`), ...range(12, (i) => `Favorite ${i + 1}`))],
    groupInfo: { 'Bend range': { note: 'Used when Bend Range Source is System.' }, Harmony: { note: 'The notes are used when Harmony Source is System.' }, 'Key function': { note: 'Off: the key does nothing. Sax Key: its normal work.' } },
    namesFrom: ['scene'],
    sendAll: { label: `Send to ${N}`, question: () => `Replace the system settings of the ${N}? This has not been tried on a unit.`, build: (d, ctx) => A.write(ctx.deviceId, SYSTEM, 0, d) },
    fromSyx: A.fromSyx(SYSTEM, ['system']),
    note: `The settings that all scenes share. Whether the ${N} keeps changes made over MIDI after power-off is not documented.`,
  };
  const nowObject = {
    ...A.live(NOW, () => SETUP), key: 'now', page: 'Status', icon: '▣', label: 'Status', cols: 3, init: NOW.init, mainlib: false,
    layout: cards('Switches', 'Scene', 'Unit'),
    note: 'What the unit does now. Get from device reads it again.',
  };

  // ---------------------------------------------------------------- simulator
  const IDENTITY = [0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x7d, 0x03, number, 0x00, 0x00, 0x01, 0x00, 0x00, 0xf7];
  /** The unit's memory as the address map prints it: every scene is our own start with a number. */
  function simulate() {
    const demo = sceneInit();
    setName(demo, 'Demo Scene');
    const S = A.simulator(IDENTITY);
    S.put(SCENE, TEMP, demo);
    range(4, (i) => { const t = Z.tone.init(); setName(t, `Demo Tone ${i + 1}`); S.put(Z.tone, A.address('parttone', i), t); });
    S.ensure(0); S.ensure(SETUP);
    const now = S.state.mem.get(SETUP);
    now[0] = SCENE_MSB; now[6] = 4;
    const bank = [SCENE_MSB, 0];
    return { state: S.state, handle: (m) => {
      if ((m[0] & 0xf0) === 0xb0 && (m[1] === 0 || m[1] === 32)) bank[m[1] ? 1 : 0] = m[2];
      if ((m[0] & 0xf0) === 0xc0 && bank[0] === SCENE_MSB && bank[1] < USER_BANKS && m[1] < PER_BANK) {
        const a = sceneAddress(bank[1], m[1]);
        S.ensure(a); S.put(SCENE, TEMP, S.block(SCENE, a));
        S.state.mem.set(SETUP, Uint8Array.from([...bank, m[1], ...S.state.mem.get(SETUP).slice(3)]));
      }
      return S.handle(m);
    } };
  }

  const def = {
    fromDocs: true,
    identity: { family: IDENTITY.slice(6, 8), model: IDENTITY.slice(8, 10) },
    unitSetup: [{ name: 'USB Driver', value: 'Generic', where: 'MENU: USB Driver', need: 'MIDI over USB without Roland\'s driver. With Vendor, install that driver first.' }],
    coverage: `Edits the scene with its five parts, controllers, harmony${motion ? ', motion' : ''} and effects, the ZEN-Core tones of parts 1 to 4 and the system settings; reads all scenes and stores the 600 user scenes. Built from Roland's documents: the OS is encrypted. Not checked on hardware.`,
    midiNotes: [
      'Bank select 85 / 0 to 11 and program changes 1 to 50 call up user scenes; 85 / 64 to 75 the preset categories.', 'Bank select and program change do not change the tone of a part: choose it on the Scene page.',
      'Tones and preset scenes show as numbers until their names are read: the document has no list of names.',
    ],
    sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 }, minGap: 20, defaultChannel: 0,
    speedTest: { only: true, read: { dump: 'scene' } }, // requests only
    ...A.messages, simulate,
    readFile: (file, bytes, { chosen = false } = {}) => (chosen ? F.readFile(file, bytes) : null),
    pages: [zencoreBanksPage({ Z, F, object: 'tone', model: N, places: null })],
    objects: [sceneObject, toneObject, systemObject, nowObject],
  };
  return { def, _test: { Z, A, B, TR, V, F, MODEL, SCENE, SYSTEM, NOW, PART, TONE_OFF, TONE_BANKS, CONTROLS: controls, FUNC, toneAt, toneBytes, target, sceneInit, SETUP, TEMP, IDENTITY } };
}
