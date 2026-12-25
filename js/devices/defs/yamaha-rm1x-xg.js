// Yamaha RM1x: the tone generator over MIDI, a part of Yamaha's XG (model 4C). It takes parameter changes only (F0 43 10 4C aa aa aa
// dd .. F7) and answers nothing: no requests, no bulk dumps, no drum setups. What it takes was found by sending every address to its
// operating system 1.13 in the project's SH-2 interpreter and watching what reaches the tone generator and the song.
// docs/devices/yamaha-rm1x.md. The effects are the QY700's, type for type (compared with the tables in the RM1x's ROM).
//
// Data: system 9 bytes (XG 00 00 00-06, then low boost 02 40 01-02), effects 118 bytes, parts 16 x 128 bytes (addresses as places).

import { xgCore, xgSet, noteText, signed, parseXg, PART_SIZE, SYSTEM_SIZE as XG_SYSTEM } from './yamaha-xg-core.js';
import * as QY700 from './yamaha-qy700-data.js';
import { BANKS, BANK_NAMES, KITS as KIT_LIST, DRUM_NOTES } from './yamaha-rm1x-data.js';
import { LISTS, PART_AT, EFFECT_AT, VARIATION_AT, VARIATION_PARAMS, styleShift } from './yamaha-rm1x-setup.js';
import { emptySongSetup } from './yamaha-rm1x-empty.js';

const channelText = (c) => (c > 15 ? 'Off' : `Channel ${c + 1}`);
const CORE = xgCore({
  data: { ...QY700, BANKS: {}, SFX_VOICES: '', MORE_BANKS: BANKS, DRUM_KITS: { 0: 'StandKit' }, SFX_KITS: KIT_LIST, DRUM_NOTES, KIT_NOTES: Object.fromEntries(Object.keys(KIT_LIST).map((k) => [`126/${k}`, DRUM_NOTES])) },
  parts: 16, channelText, channels: Array.from({ length: 16 }, (_, c) => [c, channelText(c)]), noteText,
  keyAssign: { options: [[0, 'SNGL'], [1, 'MULT'], [2, 'INST']], help: 'What a repeated note does: SNGL stops the one before, MULT lets it sound on, INST is for drum parts.' },
  partModes: [[0, 'NORMAL'], [1, 'DRUM']], systemInit: [0, 4, 0, 0, 127, 127, 64], velocityLimits: [0, 127],
});
export { readParam, writeParam } from '../../core/model/memmap.js';
export { YAMAHA, XG, isXg, parseXg, isTestStart, panText, noteText, xgSet, EFFECTS_SIZE, isKitBank, PART_SIZE, partLabel } from './yamaha-xg-core.js';
export const { EFFECT_TYPES, KITS, PARTS, fxParam, kitNotes, loadType, typeOf, voiceName, voiceOptions } = CORE;

/** The banks with the names on the unit's Voice page. */
export const BANK_OPTIONS = [[0, 'GM'], ...BANK_NAMES.map((n, l) => [63 * 128 + l, n]), [126 * 128, 'DrumKit'], [127 * 128, 'GM Drum']];

// ------------------------------------------------------------------ parameters
export const SYSTEM_SIZE = XG_SYSTEM + 2;
const SYSTEM = [...CORE.PARAMS.system,
  { key: 'boostGain', label: 'Low Boost Gain', offset: XG_SYSTEM, min: 0x28, max: 0x58, addr: [2, 0x40, 1], group: 'Low boost', format: (v) => `${signed(v)} dB` },
  { key: 'boostFreq', label: 'Low Boost Frequency', offset: XG_SYSTEM + 1, min: 8, max: 40, addr: [2, 0x40, 2], group: 'Low boost', options: LISTS.lowBoostFreq, control: 'list' }];
export const systemInit = () => Uint8Array.from([...CORE.systemInit(), 64, 12]);

// element reserve, channel, part mode and detune: the RM1x drops them (a kit bank makes a drum part by itself)
const DROPPED = [0x00, 0x04, 0x07, 0x09];
/** The names and groups of the unit's own pages. */
const OWN = { 0x15: ['LFO Rate', 'LFO'], 0x50: ['LFO Pitch Depth', 'LFO'], 0x51: ['LFO Filter Depth', 'LFO'], 0x52: ['LFO Amp Depth', 'LFO'], 0x23: ['Pitch Bend Range', 'Pitch bend and portamento'], 0x67: ['Portamento', 'Pitch bend and portamento'], 0x68: ['Portamento Time', 'Pitch bend and portamento'] };
export const LIVE_ONLY = 'Not kept in the song';
const partParams = CORE.PARAMS.parts.filter((p) => !p.addr || !DROPPED.includes(p.addr[2])).map((p) => {
  const a = p.addr?.[2], [label, group] = OWN[a] ?? [p.label, p.group];
  if (p.key.endsWith('_bank')) return { ...p, options: BANK_OPTIONS, dynamic: (d) => { const v = p.get(d); return BANK_OPTIONS.some(([x]) => x === v) ? {} : { options: [...BANK_OPTIONS, [v, `Bank ${v >> 7}/${v & 127}`]] }; }, help: 'Goes out together with the voice.' };
  if (p.key.endsWith('_voice')) return { ...p, dynamic: (d) => ({ options: voiceOptions(d[p.offset - 2], d[p.offset - 1]) }) };
  return { ...p, label, group: PART_AT[a] === undefined ? LIVE_ONLY : group, kind: undefined, relayout: undefined };
});
export const PARAMS = { system: SYSTEM, effects: CORE.PARAMS.effects, parts: partParams };

// ------------------------------------------------------------------ a song's or style's setup
const at = (o, isStyle) => (isStyle ? o + styleShift(o) : o);
/** The parts in a setup as the live page's data; what a setup does not hold stays as in `base`. */
export function partsOf(setup, isStyle = false, base = null) {
  const d = Uint8Array.from(base ?? CORE.partsInit());
  for (let p = 0; p < PARTS; p++) { for (const [a, o] of Object.entries(PART_AT)) d[p * PART_SIZE + Number(a)] = setup[at(o, isStyle) + p] & 127; d[p * PART_SIZE + 4] = p; }
  return d;
}
/** The live parts into a setup. Answers what it has no room for: [text]. */
export function putParts(setup, d, isStyle = false) {
  for (let p = 0; p < PARTS; p++) for (const [a, o] of Object.entries(PART_AT)) setup[at(o, isStyle) + p] = d[p * PART_SIZE + Number(a)];
  return partsOf(setup, isStyle, partsInit()).some((v, i) => PARAMS_AT.has(i % PART_SIZE) && v !== d[i]) ? [`the settings under "${LIVE_ONLY}"`] : [];
}
const PARAMS_AT = new Set(partParams.filter((p) => p.part === 0 && p.addr).map((p) => p.offset));
export function effectsOf(setup, isStyle = false) {
  const d = CORE.effectsInit();
  for (const [kind, a] of [['reverb', 0x00], ['chorus', 0x20], ['variation', 0x40]]) {
    d[a] = setup[at(EFFECT_AT[a], isStyle)]; d[a + 1] = setup[at(EFFECT_AT[a + 1], isStyle)];
    const t = typeOf(kind, d);
    if (t) loadType(kind, t, d);
  }
  for (const [a, o] of Object.entries(EFFECT_AT)) d[a] = setup[at(o, isStyle)];
  VARIATION_PARAMS.forEach((k, i) => { const o = at(VARIATION_AT + i * 2, isStyle), v = (setup[o] << 8) | setup[o + 1]; d[0x42 + k * 2] = (v >> 7) & 127; d[0x43 + k * 2] = v & 127; });
  return d;
}
export function putEffects(setup, d, isStyle = false) {
  for (const [a, o] of Object.entries(EFFECT_AT)) setup[at(o, isStyle)] = d[a];
  VARIATION_PARAMS.forEach((k, i) => { const o = at(VARIATION_AT + i * 2, isStyle), v = d[0x42 + k * 2] * 128 + d[0x43 + k * 2]; setup[o] = v >> 8; setup[o + 1] = v & 255; });
  return effectsOf(setup, isStyle).every((v, i) => v === d[i]) ? [] : ['effect settings the RM1x has no screen for'];
}
/** The live pages start from the empty song's settings: kits on parts 1-8, saw leads on 9-16. */
export const partsInit = () => partsOf(emptySongSetup());
export const effectsInit = () => effectsOf(emptySongSetup());
export const INIT = { system: systemInit, effects: effectsInit, parts: partsInit };

// ------------------------------------------------------------------ messages
const voiceMessages = (part, d, ctx) => [1, 2, 3].map((a) => xgSet(ctx, [8, part, a], [d[part * PART_SIZE + a]]));
/** The message(s) of one setting, its value already in d. Bank and voice go together: the voice changes at the program number. */
export function sendParam(p, _v, d, ctx) {
  if (p.part !== undefined && (p.key.endsWith('_bank') || p.key.endsWith('_voice'))) return voiceMessages(p.part, d, ctx);
  return xgSet(ctx, p.addr, Array.from(d.subarray(p.offset, p.offset + (p.nibbles || p.size || 1))));
}
/** Every setting of an object (of one part: `part`). An effect type loads its own values, so it goes before them. */
export function objectMessages(key, d, ctx, part = null) {
  const out = [], list = part === null ? PARAMS[key] : PARAMS[key].filter((p) => p.part === part);
  for (const p of list) {
    if (p.key.endsWith('_voice') || p.dynamic?.(d, ctx)?.hidden) continue; // the bank brings the voice
    const m = sendParam(p, null, d, ctx);
    if (Array.isArray(m[0])) out.push(...m); else out.push(m);
  }
  return out;
}
/** Where an address lies: { key, at } or null. */
export function placeOf([h, m, l] = []) {
  if (h === 0 && m === 0 && l < XG_SYSTEM) return { key: 'system', at: l };
  if (h === 2 && m === 0x40 && (l === 1 || l === 2)) return { key: 'system', at: XG_SYSTEM + l - 1 };
  return h === 2 || h === 8 ? CORE.placeOf([h, m, l]) : null;
}
/** Put parameter changes into an object's data: { data, count }. */
export function applyMessages(key, msgs, base) {
  const d = Uint8Array.from(base);
  let count = 0;
  for (const raw of msgs) {
    const m = parseXg(raw), at = m && placeOf(m.addr);
    if (at?.key !== key || m.bulk) continue;
    if (key === 'effects') { const r = CORE.applyMessages(key, [raw], d); d.set(r.data); count++; continue; }
    m.data.forEach((v, i) => { if (at.at + i < d.length) d[at.at + i] = v & 127; });
    if (key === 'parts' && at.at % PART_SIZE === 3) { const o = at.at - 3; d[o + 7] = d[o + 1] >= 126 ? 1 : 0; }
    count++;
  }
  return { data: d, count };
}
/** Section A-P of the style (0-15) at its next change. Higher numbers disturb the unit and are never sent. */
export const sectionMessage = (n) => [0xf0, 0x43, 0x7e, 0, n & 15, 0x7f, 0xf7];
