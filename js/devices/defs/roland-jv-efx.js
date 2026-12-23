// The 40 EFX types of the JV-1080, JV-2080 and JV-1010: ranges, first values and value texts of EFX parameters 1-12. The three
// firmwares hold the same table of maxima and first values (JV-2080 v1.02 0x0E059718, JV-1010 v1.02 0xD593F8, JV-1080 v1.02;
// tools/roland/jv1010/efx.mjs); the texts are what the JV-1080's display routines print, the names those of the JV-2080's screens.
// A value above its maximum plays as the parameter's first value.

import { JV1080_TEXTS, JV1080_EFX } from './roland-jv1080-fw.js';
import { EFX_TYPES } from './roland-jv2080-ui.js';

const plus = (v) => (v > 0 ? `+${v}` : String(v));
/** Display of a text code of the JV-1080 -fw file: a list for choices, a text for amounts. */
export function look(code, min) {
  if (!code || (code === 'n0' && !min)) return {};
  const c = Number(code.slice(1));
  if (code[0] === 'n') return { format: (v) => String(v - min + c) };
  if (code[0] === 's') return { format: (v) => plus(v - min - c) };
  const list = JV1080_TEXTS[code];
  const amount = list.length > 98 || (list.length > 8 && list.every((s) => /^[-+LRD]?\d/.test(s)));
  return amount ? { format: (v) => list[v - min] ?? String(v) } : { options: list.map((s, i) => [min + i, s]) };
}

export const efxLabel = (type, slot) => (type === 4 && slot === 8 ? 'Width' : EFX_TYPES[type]?.[slot]?.label ?? `Parameter ${slot + 1}`);
/** Label, range and texts of EFX parameter slot + 1 of a type; hidden when the type has none there. */
export const efxLook = (type, slot) => {
  const s = JV1080_EFX[type]?.[2][slot];
  return s ? { label: efxLabel(type, slot), min: s[0], max: s[1], ...look(s[3], s[0]) } : { hidden: true };
};
/** The first values of EFX parameters 1-12 of a type. */
export const efxFirst = (type) => (JV1080_EFX[type]?.[2] ?? Array(12).fill(null)).map((s) => (s ? s[2] : 0));
/** What EFX control 1 and 2 move in a type. */
export const efxControls = (type) => JV1080_EFX[type]?.[1] ?? [];

/**
 * The bytes of a type change, type and parameters 1-12 (at: the type's place in data). Chosen on the page: the type's
 * first values. From one sound to another (`from`: the sound sent before, e.g. back to an earlier one): the sound's own.
 */
export const efxChange = (type, data, at, from) => [type, ...(from ? data.slice(at + 1, at + 13) : efxFirst(type))];
