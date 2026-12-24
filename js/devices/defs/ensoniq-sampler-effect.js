// The effect records of Ensoniq's disk samplers (EPS-16 PLUS, ASR-10): a record's own table names every parameter, with limits and most value
// lists, so the editor shows any effect as the unit does, also one from a disk. The record holds the effect's program too: only records of
// the unit itself go back, with other values. A record: 0 a memory block's 8 bytes (left out when sent), 0Ah name on every other byte, 22h
// size, 2Eh the places of the four variations' values, 36h and 38h first and last parameter, 63h the variation chosen.
export const EFFECT_MAX = 8192, FIELDS = 32, BLOCK = 8;
/** lists: value texts that lie in the ROM, by address / width; to99, signed99: the unit's texts for 0-127 and signed values. */
export function effectRecords({ lists = {}, to99, signed99 }) {

const VARIATION = 0x63, w16 = (d, o) => (d[o] << 8) | d[o + 1], s8 = (v) => (v > 127 ? v - 256 : v);
const upto0 = (d, a) => { let s = ''; for (let i = a; i < d.length && d[i] > 31; i++) s += String.fromCharCode(d[i]); return s; };
const sizeOf = (d) => (w16(d, 0x22) << 16 | w16(d, 0x24)) >>> 0;
const isEffect = (d) => { const n = sizeOf(d); return n > 200 && n <= Math.min(EFFECT_MAX, d.length) && w16(d, 0x36) === 0x74 && w16(d, 0x38) >= 0x74 && w16(d, 0x38) < 0x74 + 2 * FIELDS; };
const effectName = (d) => String.fromCharCode(...Array.from({ length: 12 }, (_, i) => d[0x0a + 2 * i] || 32)).trim();
/** A choice's texts: cells of one width, in the record or (long address) in the ROM; or places of texts in the record. */
function choices(d, type, q) {
  if (type === 0x1c) return Array.from({ length: w16(d, q) + 1 }, (_, i) => [i, upto0(d, w16(d, q + 2 + 2 * i)).trim()]);
  const n = d[q + 5], wide = d[q + 4], long = (w16(d, q) << 16 | w16(d, q + 2)) >>> 0;
  if (long > 0xffff) { const l = lists[`${long.toString(16)}/${wide}`]; return Array.from({ length: n }, (_, i) => [i, l?.[i] ?? String(i)]); }
  return Array.from({ length: n }, (_, i) => [i, String.fromCharCode(...d.subarray(long + i * wide, long + (i + 1) * wide)).trim()]);
}
let held = null; // the last record's table: read once, not for every control
/** The parameters: number, type, limits, place, name, choices. */
function fieldsOf(d) {
  const key = `${sizeOf(d)}:${effectName(d)}:${d[0x122]}:${d[0x1ff]}:${d[0x240]}`;
  if (held?.key === key && held.of === d) return held.list;
  if (!isEffect(d)) return [];
  const list = []; let was = '';
  for (let p = w16(d, 0x36); p <= w16(d, 0x38); p += 2) {
    const q = w16(d, p), type = d[q + 1] & 31, o = w16(d, q + 4), text = upto0(d, w16(d, q + 6)), a = d[q + 2], b = d[q + 3];
    const second = /^ /.test(text), label = second ? `${was.replace(/ \S+$/, '')} ${text.trim() || 'amount'}` : text.trim(); // the second value of a page is named after the first
    if (!second) was = text.trim();
    const f = { num: d[q] & 31, type, o, label, variation: o === VARIATION, wide: type === 0x17 };
    if (type === 0x0e || type === 0x1c) { f.options = choices(d, type, w16(d, q + 2)); f.min = 0; f.max = f.options.length - 1; }
    else if (type === 0x17) { f.min = 0; f.max = w16(d, q + 2); }
    else { f.signed = type === 1 || type === 3; f.min = f.signed ? s8(a) : a; f.max = type === 1 ? s8(b) : b; if (type === 2) f.format = (v) => String(to99(v)); else if (type === 3) f.format = signed99; else if (type === 1) f.format = (v) => (v < 0 ? String(v) : `+${v}`); }
    list.push(f);
  }
  // two settings of one place (44KHZ REVERB in both ROMs: detune rate and amount): beyond the smaller range the unit sets it to 0
  for (const f of list) if (!f.options && !f.wide && !f.signed && !f.variation) for (const g of list) if (g !== f && g.o === f.o && !g.options && !g.wide && !g.signed) f.max = Math.min(f.max, g.max);
  // a DST list names the parameters before it, in order; MIN and MAX hold values of the parameter their DST chooses
  const dst = list.filter((f) => f.type === 0x1c), first = list.findIndex((f) => /^MOD SRC/.test(f.label));
  if (dst.length && dst[0].options.length === first - 1) dst[0].options.forEach(([k, t]) => { list[k + 1].label = t; });
  for (const f of list) { const m = /^(MIN|MAX)(\d)$/.exec(f.label), to = m && list.find((x) => x.label === `DST${m[2]}` && x.type === 0x1c); if (to) f.dst = to; }
  held = { key, of: d, list };
  return list;
}
const place = (d, f) => (f.variation ? VARIATION : w16(d, 0x2e + 2 * (d[VARIATION] & 3)) + f.o);
const at = (d, a, f) => (f.wide ? w16(d, a) : f.signed ? s8(d[a]) : d[a]);
/** The parameter whose terms MIN and MAX are in. */
const termsOf = (d, f) => fieldsOf(d)[d[place(d, f.dst)] + 1] ?? f;
const read = (d, f) => at(d, place(d, f), f.dst ? termsOf(d, f) : f);
function write(d, f, v) {
  const a = place(d, f), t = f.dst ? termsOf(d, f) : f;
  if (t.wide) { d[a] = v >> 8; d[a + 1] = v; } else { d[a] = v; if (f.dst) d[a + 1] = 0; }
  if (f.type === 0x1c) for (const m of fieldsOf(d)) if (m.dst === f) { const n = termsOf(d, m); write(d, m, /^MIN/.test(m.label) ? n.min : n.max); } // another parameter: its whole range
}
/** The parameters that a DST moves now: they follow its MIN and MAX. */
const moved = (d) => { const l = fieldsOf(d); return l.filter((f) => f.type === 0x1c).flatMap((f) => { const src = l[l.indexOf(f) - 1], on = src?.options?.[read(d, src)]?.[1] !== 'OFF'; return on ? [l[read(d, f) + 1]] : []; }); };
const effectParams = () => Array.from({ length: FIELDS }, (_, i) => ({
  key: `f${i + 1}`, label: `Parameter ${i + 1}`, group: 'Effect', offset: 0, whole: true, sendKey: 'effect', min: 0, max: 127,
  get: (d) => { const f = fieldsOf(d)[i]; return f ? read(d, f) : 0; }, set: (d, v) => { const f = fieldsOf(d)[i]; if (f) write(d, f, v); },
  dynamic: (d) => {
    const f = fieldsOf(d)[i]; if (!f || (f.label === 'VAR' && !f.variation)) return { hidden: true }; // (a voice mode without effect repeats VAR)
    const t = f.dst ? termsOf(d, f) : f;
    return { label: f.variation ? 'Variation' : f.label, min: t.min, max: t.max, options: t.options, format: t.format, hidden: false, ...(t.wide ? { control: 'number' } : {}), ...(moved(d).includes(f) ? { help: 'A DST moves it now: it follows that MIN and MAX' } : {}) };
  },
}));
/** The record as the unit takes it back, and from what it sent. */
const packed = (d) => { const n = sizeOf(d); return d.slice(BLOCK, n + (n & 1)); };
const held8 = (x) => { const d = new Uint8Array(EFFECT_MAX); d.set(x.subarray(0, EFFECT_MAX)); return d; };
const unpacked = (x) => { const d = new Uint8Array(EFFECT_MAX); d[0] = 0x80; d.set(x.subarray(0, EFFECT_MAX - BLOCK), BLOCK); return d; };
return { EFFECT_MAX, FIELDS, isEffect, effectName, sizeOf, fieldsOf, read, write, moved, effectParams, packed, held8, unpacked };
}
