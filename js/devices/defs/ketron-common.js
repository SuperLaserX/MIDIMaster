// Ketron SD2 and Audya: pages of settings that the unit cannot send back. A page's data is an image of our own.
//
// A wire is what one message carries: { build(d) -> values, take(d, values) }. A setting names its wire.
export const upTo = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i);
export const sign = (v) => (v > 0 ? `+${v}` : String(v)), list = (names, from = 0) => names.map((n, i) => [i + from, n]);
export const centre = { format: (v) => sign(v - 64), parse: (t) => { const v = Number(String(t).replace(/[−–]/g, '-')); return Number.isFinite(v) && String(t).trim() ? v + 64 : null; } };
export const more = (unit) => ({ format: (v) => `${sign(v - 64)} ${unit}`, parse: (t) => centre.parse(String(t).replace(/[a-z]+/gi, '')) });
export const panText = { format: (v) => (v === 64 ? 'Center' : v < 64 ? `L${64 - v}` : `R${v - 64}`), parse: (t) => { const m = /^\s*(?:(c)[a-z]*|([lr])\s*(\d+))\s*$/i.exec(t); return !m ? (/^\s*\d+\s*$/.test(t) ? Number(t) : null) : m[1] ? 64 : m[2].toLowerCase() === 'l' ? 64 - Number(m[3]) : 64 + Number(m[3]); } };
export const cents = { format: (v) => `${sign(Math.round((v - 64) * 100 / 64))} cents`, parse: (t) => { const v = parseFloat(t); return Number.isFinite(v) ? Math.round(v * 0.64) + 64 : null; } };
export const ONOFF = [[0, 'Off'], [127, 'On']], NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 1}`;

/** A page: settings, their places in the image, and the wires in the order in which they go out. */
export class Page {
  constructor() { this.params = []; this.wires = []; this.byKey = new Map(); this.start = []; }
  get size() { return this.start.length; }
  init() { return Uint8Array.from(this.start); }
  wire(key, w = {}) { const x = { key, at: [], ...w }; this.wires.push(x); this.byKey.set(key, x); return x; }
  /** One byte on wire w. */
  add(w, key, label, group, start, x = {}) {
    const offset = this.start.length; this.start.push(start); w.at.push(offset);
    const p = { key, label, group, offset, size: 1, min: 0, max: 127, wire: w, ...x }; this.params.push(p); return p;
  }
}
/** The values of a wire. */
export const valuesOf = (w, d) => (w.build ? w.build(d) : w.at.map((o) => d[o]));
export function take(w, d, values) { if (w.take) w.take(d, values); else w.at.forEach((o, i) => { d[o] = values[i]; }); }
