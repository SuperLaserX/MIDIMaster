// Yamaha S03: its XG tone generator (model 4C; the unit answers it in Multi mode only), from its Data List (tables 1-1 to 1-6): the settings of the
// parts a Multi does not store, the two drum setups, and the effect types with their settings, which its own blocks use too. docs/devices/yamaha-s03.md.
import * as Q from './yamaha-qy70-data.js';
import * as S from './yamaha-s03-data.js';
import { XG_UNIT as QY70 } from './yamaha-qy70-xg.js';
import { NOTES, PART_SIZE, noteText, signed, xgCore } from './yamaha-xg-core.js';

const OFF_ON = { options: [[0, 'Off'], [1, 'On']], control: 'switch' }, semis = (v) => `${signed(v)} semitones`, percent = (v) => `${v > 64 ? '+' : ''}${Math.round((v - 64) / 0.64)}%`, cents = (v) => `${v > 64 ? '+' : ''}${(v - 64) * 150} cents`;
const RECEIVE = ['pitch bend', 'channel aftertouch', 'program change', 'control change', 'poly aftertouch', 'notes', 'RPN', 'NRPN', 'modulation', 'volume', 'pan', 'expression', 'hold 1', 'portamento', 'sostenuto', 'soft pedal', 'bank select'];
const control = (title, a) => [[a, 'Pitch', title, { min: 0x28, max: 0x58, format: semis }], [a + 1, 'Filter', title, { format: cents }], [a + 2, 'Amplitude', title, { format: percent }], [a + 3, 'Pitch modulation', title, {}], [a + 4, 'Filter modulation', title, {}], [a + 5, 'Amplitude modulation', title, {}]];
const CC = { min: 0, max: 95, control: 'cc' };

/** The effect types the Data List names, with its names; Hall 1 starts with Density 4 there. */
const EFFECTS = Object.fromEntries(Object.entries(Q.EFFECTS).map(([slot, types]) => [slot, types.filter((t) => S.TYPE_NAMES[`${t[0]}/${t[1]}`]).map((t) => {
  const start = [...t[6]]; if (t[0] === 1 && t[1] === 0) start[slot === 'variation' ? 21 : 11] = 4;
  return [t[0], t[1], S.TYPE_NAMES[`${t[0]}/${t[1]}`], ...t.slice(3, 6), start];
})]));
const KNOWN = (t) => S.FX_KNOWN[`${t[0]}/${t[1]}`] ?? S.FX_KNOWN[t[0]] ?? [];
const XG_UNIT = {
  ...QY70, data: { ...Q, EFFECTS, VOICES: S.VOICES, BANKS: Object.fromEntries(Object.entries(S.BANKS).filter(([k]) => k !== '0')), SFX_VOICES: Array.from({ length: 128 }, (_, i) => `${i}:`).join('|'), DRUM_KITS: S.DRUM_KITS, SFX_KITS: S.SFX_KITS, DRUM_NOTES: S.DRUM_NOTES, KIT_NOTES: S.KIT_NOTES },
  tailUnread: false, velocityLimits: [1, 127], systemInit: [0, 4, 0, 0, 127, 0, 64], keyAssign: { options: [[0, 'Single'], [1, 'Multi'], [2, 'Inst (for drums)']], help: 'What a repeated note does: Single stops the one before, Multi lets it sound on.' }, partModes: [[0, 'Normal'], [1, 'Drum'], [2, 'Drum setup 1'], [3, 'Drum setup 2']],
  partMore: [
    ...control('Poly aftertouch', 0x53), ...control('AC1', 0x5a), [0x60, 'Controller', 'AC2', CC], ...control('AC2', 0x61),
    ...'C|C#|D|D#|E|F|F#|G|G#|A|A#|B'.split('|').map((n, i) => [0x41 + i, n, 'Scale tuning', { format: (v) => `${signed(v)} cents` }]), ...RECEIVE.map((n, i) => [0x30 + i, `Receive ${n}`, 'Receive', OFF_ON]),
  ],
};
const PLAIN = xgCore(XG_UNIT);
/** The settings the Data List gives an effect type; the others are kept and not shown. */
const fxParam = (_kind, t, i) => { if (!KNOWN(t).includes(i)) return null; const p = PLAIN.fxParam(_kind, t, i); return p && { ...p, panel: true, ...(p.label === 'Density' && t[0] < 9 ? { max: 4 } : {}) }; };
const CORE = xgCore({ ...XG_UNIT, fxParam });

export { YAMAHA, XG, checksum, xgSet, xgRequest, xgBulk, isXg, parseXg, isTestStart, signed, panText, noteText, SYSTEM_SIZE, EFFECTS_SIZE, FX_BLOCKS, VAR_TAIL, isKitBank, PART_SIZE, PART_BLOCKS, partLabel, NOTE_LOW, DRUM_SIZE, drumAt, DRUM_LIST, NOTE_HIGH, NOTES } from './yamaha-xg-core.js';
export const { BANK_OPTIONS, BLOCKS, CHANNELS, EFFECT_TYPES, INIT, KITS, PARTS, PART_MODES, SYSTEM, applyMessages, channelText, drumsInit, effectsInit, kitNotes, loadKit, loadType, objectMessages, partsInit, placeOf, sendParam, systemInit, typeOf, voiceName, voiceOptions } = CORE;
export { fxParam };
export { shareKit } from './yamaha-qy70-xg.js';

/** The settings of a part that its Multi does not store: [address: label, group]. */
const RENAME = { 0x06: ['Same note', 'Notes'], 0x00: ['Element reserve', 'Notes', { max: 64, help: 'Notes kept for this part, 64 for all parts together.' }], 0x11: ['Dry level', 'Output', { help: 'Used while the variation effect is connected as a system effect.' }], 0x1d: ['Pitch', 'Mod wheel'], 0x1f: ['Amplitude', 'Mod wheel', { format: percent }], ...Object.fromEntries(['Filter', 'Amplitude', 'Pitch modulation', 'Filter modulation', 'Amplitude modulation'].map((l, i) => [0x24 + i, [l, 'Pitch bend', i < 2 ? { format: [cents, percent][i] } : {}]])), ...Object.fromEntries(control('', 0x4d).map(([a, l, , e]) => [a, [l, 'Channel aftertouch', e]])) };
const MORE = new Set([...Object.keys(RENAME).map(Number), ...XG_UNIT.partMore.map((r) => r[0]).filter((a) => ![0x5b, 0x5e, 0x5f].includes(a))]);
export const PARAMS = { ...CORE.PARAMS, parts: CORE.PARAMS.parts.filter((p) => p.addr && MORE.has(p.addr[2])).map((p) => { const r = RENAME[p.addr[2]]; return r ? { ...p, label: r[0], group: r[1], ...r[2] } : p; }) };

/** The start value of setting i (0-15) of an effect type. */
export const startOf = (slot, t, i) => (slot === 'variation' ? (i < 10 ? t[6][2 * i] << 7 | t[6][2 * i + 1] : t[6][10 + i]) : t[6][i]);
/** The standard kit's keys as the unit's own drum voices hold them: 16 bytes for note 13 + k. */
const kit = CORE.drumsInit();
export const drumKeyStart = (k) => { const r = [...kit.subarray(16 * k, 16 * k + 7), 127, 0, kit[16 * k + 9], 1, 127, 16, 127, 64, 64]; r[3] = S.NOTE_GROUPS[13 + k] ?? 0; r[9] = S.NOTE_OFFS.includes(13 + k) ? 1 : 0; return r; };
export const partOffset = (p, a) => p * PART_SIZE + a, KEYS = NOTES;
