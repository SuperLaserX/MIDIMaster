// 1010music blackbox and nanobox: how their screens write a setting's value, by the kind the unit's table gives it, and back.
const trunc = (v, d) => { const a = Math.abs(v), w = Math.floor(a / 10 ** d); return [w, a - w * 10 ** d]; };
export const hertz = (v) => 20 * 2 ** (v / 100), quality = (v) => 0.1 * 2 ** (v * 7.5 / 1000);
const num = (t) => parseFloat(String(t).replace(/[^\d.+-]/g, ''));
/** How the units write a value of each kind (blackbox routine 080B0528; the nanoboxes write semitones without the unit). */
export function show(kind, v) {
  if (kind === 7) { const [w, r] = trunc(v, 3); return `${v < 0 ? '-' : '+'}${w}.${Math.floor(r / 100)} dB`; }
  if (kind === 12) { const [w, r] = trunc(v, 3); return `${v < 0 ? '-' : '+'}${w}.${String(Math.floor(r / 10)).padStart(2, '0')} sem`; }
  if (kind === 8 || kind === 9) { const [w, r] = trunc(v, 1); return `${v < 0 ? '-' : ''}${w}.${r}%`; }
  if (kind === 10) { const f = Math.floor(hertz(v) + 1e-3); return f < 1000 ? `${f}Hz` : `${Math.floor(f / 1000)}.${Math.floor(f % 1000 / 100)}kHz`; }
  if (kind === 11) return quality(v).toFixed(1);
  return String(v);
}
export const PARSE = {
  7: (t) => Math.round(num(t) * 1000), 12: (t) => Math.round(num(t) * 1000), 8: (t) => Math.round(num(t) * 10), 9: (t) => Math.round(num(t) * 10),
  10: (t) => Math.ceil(100 * Math.log2(num(t) * (/k/i.test(t) ? 1000 : 1) / 20) - 1e-6), 11: (t) => Math.round(Math.log2(num(t) / 0.1) / 7.5 * 1000),
};
