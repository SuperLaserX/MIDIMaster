// The effects of the EPS-16 PLUS. The unit takes a whole effect record (command 30h) and never sends one. A record holds the maker's
// program, so none is shipped: they come from the user's own ROM image. Checked with every ROM effect in tools/ensoniq/asr/check_editor.mjs.
import { effectRecords } from './ensoniq-sampler-effect.js';
import { firmwarePresets } from './firmware-presets.js';
import P from './ensoniq-eps16plus-params.js';

export const X = effectRecords({ to99: P.to99, signed99: P.signed99 });
const EFFECTS = 13, ROM = 0xc00000, even = (d) => X.sizeOf(d) + (X.sizeOf(d) & 1);
/** The effects in a ROM image, in the order of its FX=ROM-01 ... list, one after another; null: another file. */
export function romEffects(rom) {
  if (rom.length < 0x10000 || rom.length > 0x100000) return null;
  const at = (i) => { const a = (((rom[i] << 24) | (rom[i + 1] << 16) | (rom[i + 2] << 8) | rom[i + 3]) >>> 0) - ROM; return a > 0 && a < rom.length - 200 ? a : -1; };
  for (let i = 0; i + 4 * EFFECTS <= rom.length; i += 2) {
    const list = []; for (let k = 0; k < EFFECTS; k++) { const a = at(i + 4 * k), d = a < 0 ? null : rom.subarray(a, a + X.EFFECT_MAX); if (!d || !X.isEffect(d) || !X.fieldsOf(d).length) break; list.push(d.subarray(0, even(d))); }
    if (list.length === EFFECTS) { const o = new Uint8Array(list.reduce((n, d) => n + d.length, 0)); let p = 0; for (const d of list) { o.set(d, p); p += d.length; } return o; }
  }
  return null;
}
const split = (b) => { const out = []; for (let p = 0; p < b.length;) { const d = b.subarray(p, p + X.EFFECT_MAX); if (!X.isEffect(d)) return []; out.push(X.held8(d.subarray(0, even(d)))); p += even(d); } return out; };
export const fw = firmwarePresets({
  id: 'ensoniq-eps16plus', unit: 'EPS-16 PLUS', what: 'effects', file: "the EPS-16 PLUS's ROM (one image of 128 KB, or its two chips of 64 KB)",
  complete: (b) => split(b).length === EFFECTS, find: romEffects,
});
let list = [], from = null;
/** The effects loaded, as the unit numbers them; empty: none yet. */
export const effects = () => { const b = fw.whole(); if (b !== from) { from = b; list = b ? split(b) : []; } return list; };
