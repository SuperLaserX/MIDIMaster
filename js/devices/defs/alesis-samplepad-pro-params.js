// Alesis SamplePad Pro: every value of a kit with the display's own texts (its OS 1.1.00, checked in an emulator).
import { SOUNDS } from './alesis-samplepad-pro-data.js';
import * as F from './alesis-samplepad-pro-files.js';

export const MODES = ['MONO', 'POLY', 'LOOP', 'STOP', 'TMP', 'CLK', 'HAT'], PANS = ['L4', 'L3', 'L2', 'L1', 'CTR', 'R1', 'R2', 'R3', 'R4'];
export const soundText = (n) => `${String(n + 1).padStart(3, '0')}-${SOUNDS[n] ?? '?'}`;
const signed = (v) => (v > 127 ? v - 256 : v), clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));

// ---------------------------------------------------------------- the waves of the open card, and those the open kits name
let waves = [];
const find = (key) => waves.findIndex((w) => w.key === key);
export const setWaves = (list) => { waves = list.map((w) => ({ ...w })); };
export const waveList = () => waves;
const now = (d, p, l) => { const w = F.layer(d, p, l); if (!w) return -1; if (find(w.key) < 0) waves.push({ ...w, missing: true }); return find(w.key); };
const waveOptions = (d, p, l) => { const n = now(d, p, l); return [[-1, '<Empty>'], ...waves.map((w, i) => [i, w]).filter(([i, w]) => !w.missing || i === n).map(([i, w]) => [i, w.name])]; };

// ---------------------------------------------------------------- values that belong together on the unit
/** Pads that can be the hi-hat trigger: PAD 01 to 08, EXT 1A and EXT 2 (a table of its OS); one at a time. */
export const canHat = (p) => p <= 8 || p === 10;
export function setMode(d, p, v) { if (v === 6) { if (!canHat(p)) return; for (const [q] of F.PAD_LIST) if (q !== p && d[F.padAt(q) + F.MODE] === 6) F.put(d, q, F.MODE, 0); } F.put(d, p, F.MODE, v); }
const together = [[8, 9], [12, 13, 14], [15, 16]]; // one trigger input, one sensitivity
/** The pads that keep a pad's sensitivity: a pad in mode HAT takes the hi-hat's (EXT 1B with EXT 1A). */
export const sensPads = (d, p) => { const q = d[F.padAt(p === 9 ? 8 : p) + F.MODE] === 6 ? 12 : p; return together.find((l) => l.includes(q)) ?? [q]; };
/** The one of them the unit uses when it opens the kit: the last, or HAT OPE while a pad is in mode HAT. */
export const sensFrom = (d, p) => { const l = sensPads(d, p); return l[0] === 12 && F.PAD_LIST.some(([q]) => d[F.padAt(q) + F.MODE] === 6) ? 12 : l.at(-1); };

const signedRow = (key, label, at, spec) => [key, label, at, { min: -4, max: 4, center: 0, ...spec }, (d, p) => clamp(signed(d[F.padAt(p) + at]), -4, 4)];
const plus = (v) => (v > 0 ? `+${v}` : String(v)), of = (l) => ({ options: l.map((t, i) => [i, t]) });
/** [key, label, place, shape, get, set, group] */
const ROWS = [
  ['level', 'LEV', F.LEVEL, { min: 0, max: 10, help: 'Level' }],
  signedRow('pan', 'PAN', F.PAN, { format: (v) => PANS[v + 4] }),
  signedRow('tune', 'TUNE', F.TUNE, { format: plus }),
  ['reverb', 'REV', F.REVERB, { min: 0, max: 10, help: 'Reverb' }],
  ['mode', 'MODE', F.MODE, { ...of(MODES), help: 'MONO, POLY, LOOP and STOP: how the pad plays. TMP: tap the tempo. CLK: start and stop the click. HAT: the hi-hat trigger, one pad at a time' }, null, setMode],
  ['sens', 'SENS', F.SENS, { min: 1, max: 8, help: 'Sensitivity. EXT 1A and 1B share one, so do the HAT pads' }, (d, p) => clamp((d[F.padAt(sensFrom(d, p)) + F.SENS] - 12) / 2, 1, 8), (d, p, v) => { for (const q of sensPads(d, p)) F.put(d, q, F.SENS, 12 + 2 * v); }],
  ['note', 'MIDI', F.NOTE, { min: 0, max: 127, note: true, help: 'The note this pad sends and is played by' }],
  ['group', 'MGRP', F.GROUP, { min: 0, max: 16, format: (v) => (v ? String(v).padStart(2, '0') : 'OFF'), help: 'Mute group: pads of one group cut each other off' }],
];
const CARD = 1000; // in the table's sound list: the card's files follow this number
const RELAYOUT = /^(mode|note|sens|loc)$/;

export const padOf = (d) => (d[F.PAD_AT] < F.PADS ? d[F.PAD_AT] : 0);
function padParams(prefix, group, section, pad) {
  const base = (key, more) => ({ key: prefix + key, group, section, offset: 0, ...(RELAYOUT.test(key) ? { relayout: true } : {}), ...more });
  const sub = (name) => (section === 'pad' ? { group: name } : {});
  return [
    base('loc', { label: 'LOC', ...sub('Sound'), options: [[0, 'INT'], [1, 'CARD']], help: 'INT: an internal sound. CARD: up to two WAV files of the SD card', get: (d) => F.onCard(d, pad(d)), set: (d, v) => { d[F.padAt(pad(d)) + 7] = v; } }),
    base('sound', { label: 'Sound', ...sub('Sound'), options: SOUNDS.map((_, i) => [i, soundText(i)]), control: 'list', get: (d) => clamp(F.sound(d, pad(d)), 0, 199), set: (d, v) => F.setSound(d, pad(d), v), dynamic: (d) => ({ hidden: !!F.onCard(d, pad(d)) }) }),
    // for the table: the internal sound or the file of layer A, as LOC says
    ...(section === 'pad' ? [] : [base('any', { label: 'Sound', options: SOUNDS.map((_, i) => [i, soundText(i)]), control: 'list', get: (d) => (F.onCard(d, pad(d)) ? CARD + 1 + now(d, pad(d), 0) : clamp(F.sound(d, pad(d)), 0, 199)), set: (d, v) => { if (F.onCard(d, pad(d))) F.setLayer(d, pad(d), 0, waves[v - CARD - 1] ?? null); else F.setSound(d, pad(d), v); }, dynamic: (d) => (F.onCard(d, pad(d)) ? { options: waveOptions(d, pad(d), 0).map(([i, t]) => [CARD + 1 + i, t]) } : {}) })]),
    ...[0, 1].flatMap((l) => {
      const L = 'AB'[l], g = sub(`Layer ${L}`), hidden = (d) => !F.onCard(d, pad(d)), at = (d) => F.layerAt(pad(d), l);
      return [
        base(`wave${'ab'[l]}`, { label: `Layer ${L}`, ...g, options: [[-1, '<Empty>']], control: 'list', help: 'A WAV file of the card\'s WAV folder. Files with names of more than 8 characters are not listed', get: (d) => now(d, pad(d), l), set: (d, v) => F.setLayer(d, pad(d), l, waves[v] ?? null), dynamic: (d) => ({ hidden: hidden(d), options: waveOptions(d, pad(d), l) }) }),
        base(`lo${'ab'[l]}`, { label: `VEL ${L} low`, ...g, min: 0, max: 126, relayout: true, help: 'The softest hit that plays this layer', get: (d) => clamp(d[at(d) + 2], 0, 126), set: (d, v) => { d[at(d) + 2] = Math.min(v, Math.max(0, d[at(d) + 3] - 1)); }, dynamic: (d) => ({ hidden: hidden(d) }) }),
        base(`hi${'ab'[l]}`, { label: `VEL ${L} high`, ...g, min: 1, max: 127, relayout: true, help: 'The hardest hit that plays this layer', get: (d) => clamp(d[at(d) + 3], 1, 127), set: (d, v) => { d[at(d) + 3] = Math.max(v, d[at(d) + 2] + 1); }, dynamic: (d) => ({ hidden: hidden(d) }) }),
      ];
    }),
    ...ROWS.map(([key, label, at, spec, get, set]) => base(key, { label, ...sub('Playing'), ...spec, get: (d) => (get ? get(d, pad(d)) : spec.options ? d[F.padAt(pad(d)) + at] : clamp(d[F.padAt(pad(d)) + at], spec.min, spec.max)), set: (d, v) => (set ? set(d, pad(d), v) : F.put(d, pad(d), at, v)),
      ...(key === 'mode' ? { dynamic: (d) => ({ options: MODES.map((t, i) => [i, t]).filter(([i]) => i !== 6 || canHat(pad(d))) }) } : {}) })),
  ];
}
export function kitParams() {
  const pick = { key: 'pad', label: 'Pad', group: 'Pad', section: 'pad', offset: F.PAD_AT, options: F.PAD_LIST.map(([p, t]) => [p, t]), relayout: true, control: 'list', help: 'The pad the rest of this tab shows', get: padOf, set: (d, v) => { d[F.PAD_AT] = v; } };
  return [pick, ...padParams('pad.', 'Pad', 'pad', padOf), ...F.PAD_LIST.flatMap(([p]) => padParams(`p${p}.`, 'Pads', `pad${p}`, () => p))];
}
