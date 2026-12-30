// Yamaha CS1x and CS2x: their XG tone generators (model 4C), which play in Multi mode, from their Data Lists (tables 1-1 to 1-7). The CS1x lists the voices,
// kits, effects and settings of the MU50, the CS2x those of the MU90 with one multi effect block and two drum setups; ranges, value texts and start values
// that the Data Lists leave out are those units' (docs/devices/yamaha-cs1x.md).
import * as MU50 from './yamaha-mu50-data.js';
import * as MU90 from './yamaha-mu90-data.js';
import * as Q from './yamaha-qy700-data.js';
import * as D1 from './yamaha-cs1x-data.js';
import * as D2 from './yamaha-cs2x-data.js';
import { TONE } from './yamaha-mu50-xg.js';
import * as core from './yamaha-xg-core.js';
import { shareKit } from './yamaha-qy70-xg.js';

const { signed, xgCore, PART_SIZE } = core;
export const plainText = (x) => (/^0\d+$/.test(x) ? String(Number(x)) : x.replace(/^([+-])0(\d)/, '$1$2').replace(/^\+0(?=\D|$)/, '0'));
const FREQ = MU90.EQ_FREQ.split('|');
/** The frequencies of the CS2x's layer, part and drum equalizers: 4 (32 Hz) to 58 (16 kHz). */
export const eqFreq = (v) => FREQ[v - 4] ?? String(v);
const LOW = { min: 4, max: 40, format: eqFreq }, HIGH = { min: 28, max: 58, format: eqFreq }, SENS = { min: 48, max: 80, format: signed };

/** The value of setting i of an MU90 effect type (its table has the ranges and texts). */
const TEXTS = MU90.FX_TEXTS.map((s) => s.split('|').map(plainText));
function mu90Fx(_kind, type, i) {
  const p = type[5].find((x) => x[0] === i && x[2] < x[4]);
  if (!p) return null;
  const [, label, min, list, max] = p, t = TEXTS[list];
  if (list === -2) return { label, panel: true, min, max, format: (v) => `${(v / 10).toFixed(1)}ms` };
  if (list === -3) return { label, panel: true, min, max, format: signed };
  if (!t) return { label, panel: true, min, max };
  return max - min < 6 ? { label, panel: true, options: t.slice(0, max - min + 1).map((x, k) => [min + k, x]), min, max } : { label, panel: true, min, max, format: (v) => t[v - min] ?? String(v) };
}
const names = (D) => ({ VOICES: D.VOICES, BANKS: D.BANKS, SFX_VOICES: D.SFX_VOICES });
const range = (n) => Array.from({ length: n }, (_, i) => i);

function tables(unit, { hpf = false } = {}) {
  const CORE = xgCore(unit);
  // the filter of the high side of a part has an address of its own (0A pp 20); the equalizer starts flat
  const parts = hpf ? CORE.PARAMS.parts.map((p) => (p.addr?.[2] === 0x29 ? { ...p, addr: [0x0a, p.part, 0x20] } : p)) : CORE.PARAMS.parts;
  const partsInit = () => { const d = CORE.partsInit(); if (hpf) for (const p of range(16)) for (const [at, v] of [[0x29, 64], [0x72, 64], [0x73, 64], [0x76, 12], [0x77, 54]]) d[p * PART_SIZE + at] = v; return d; };
  return { ...core, ...CORE, PARAMS: { ...CORE.PARAMS, parts }, partsInit, INIT: { ...CORE.INIT, parts: partsInit }, shareKit };
}
export const CS1X_XG = tables({ ...TONE, data: { ...MU50, ...names(D1), DRUM_KITS: D1.DRUM_KITS, SFX_KITS: D1.SFX_KITS } });
export const CS2X_XG = tables({
  ...TONE, fxParam: mu90Fx,
  data: { ...MU90, ...names(D2), TEXTS: Q.TEXTS, LIST: Q.LIST, DRUM_KITS: D2.DRUM_KITS, SFX_KITS: D2.SFX_KITS },
  noteBlocks: [[0, 16], [0x20, 14], [0x50, 2], [0x60, 2]],
  drumMore: [
    [0x10, 'EQ Low Gain', { format: signed }], [0x11, 'EQ High Gain', { format: signed }], [0x14, 'EQ Low Freq', LOW], [0x15, 'EQ High Freq', HIGH],
    [0x1e, 'HPF Cutoff', { format: signed }], [0x20, 'Velocity Pitch Sens', SENS], [0x21, 'Velocity LPF Sens', SENS],
  ],
  partMore: [
    ...TONE.partMore, [0x29, 'HPF Cutoff', 'Filter and EG', { format: signed }],
    [0x76, 'EQ Low Freq', 'EQ', LOW], [0x72, 'EQ Low Gain', 'EQ', { format: signed }], [0x77, 'EQ High Freq', 'EQ', HIGH], [0x73, 'EQ High Gain', 'EQ', { format: signed }],
  ],
  blocks: range(16).flatMap((p) => [[8, 0x70, 4, 0x70], [8, 0x74, 12, 0x74], [0x0a, 0x20, 2, 0x29]].map(([h, low, size, at]) => ({ key: 'parts', addr: [h, p, low], size, at: p * PART_SIZE + at }))),
}, { hpf: true });
