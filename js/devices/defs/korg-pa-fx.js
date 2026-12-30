// The effects of Korg's Pa arrangers: a bit field of 64 bytes per effect, laid out by the effect's number.
// The tables (labels, value texts, effects) come from the unit's own program: korg-pa300-fx-data.js.
//
//   effectSet({ LABELS, TEXTS, EFFECTS }) -> {
//     name(n), settings(n) -> [{ label, at, width, signed, min, max, start, text(v) }], start(n) -> 64 bytes, most (settings of the longest effect)
//   }
//   getBits / putBits(bytes, offset, setting[, value])
import { BYTES } from './korg-pa-codec.js';

export const TEMPO = { min: 3999, max: 30000, text: (v) => (v === 3999 ? 'MIDI' : (v / 100).toFixed(2)) };

/** "Off|#0,5,3,1,0,k" -> ["Off", "0.0k", "0.5k", "1.0k"] */
export function expand(line) {
  return line.split('|').flatMap((t) => {
    if (t[0] !== '#') return [t];
    const [first, step, count, decimals, plus, suffix] = t.slice(1).split(',');
    return Array.from({ length: Number(count) }, (_, i) => { const v = Number(first) + i * step; return `${plus === '1' && v > 0 ? '+' : ''}${(v / 10 ** decimals).toFixed(decimals)}${suffix}`; });
  });
}
const NUMBER = /^[+-]?[\d.]+(k?)$/;
/** A value with the unit of its setting: "1.00k" and Hz -> "1.00 kHz". Words stay as they are. */
const withUnit = (t, unit) => { const m = unit && NUMBER.exec(t); return !m ? t : m[1] ? `${t.slice(0, -1)} k${unit}` : `${t}${unit === '°' ? '' : ' '}${unit}`; };

export function getBits(d, o, s) {
  let v = 0; for (let i = s.width - 1; i >= 0; i--) { const x = s.at + i; v = v * 2 + ((d[o + (x >> 3)] >> (x & 7)) & 1); }
  return s.signed && v >= 2 ** (s.width - 1) ? v - 2 ** s.width : v;
}
export function putBits(d, o, s, value) {
  const v = value & (2 ** s.width - 1);
  for (let i = 0; i < s.width; i++) { const x = s.at + i, bit = 1 << (x & 7); d[o + (x >> 3)] = (d[o + (x >> 3)] & ~bit) | ((v >> i) & 1 ? bit : 0); }
}

export function effectSet({ LABELS, TEXTS, EFFECTS }) {
  const lists = TEXTS.map(() => null), made = new Map(), listOf = (i) => (lists[i] ??= expand(TEXTS[i]));
  function settings(n) {
    if (!made.has(n)) {
      made.set(n, (EFFECTS[n]?.split('|')[2] || '').split(' ').filter(Boolean).map((line) => {
        const [li, at, w, min, start, ti] = line.split('.'), [label, unit = ''] = LABELS[li].split('~'), tempo = ti === 'b', list = tempo ? null : listOf(ti), lo = Number(min);
        return { label, unit, at: Number(at), width: parseInt(w, 10), signed: w.endsWith('s'), min: lo, max: tempo ? TEMPO.max : lo + list.length - 1, start: Number(start), list, text: tempo ? TEMPO.text : (v) => withUnit(list[v - lo] ?? String(v), unit) };
      }));
    }
    return made.get(n);
  }
  const start = (n) => {
    const d = new Uint8Array(BYTES);
    for (const s of settings(n)) putBits(d, 0, s, s.start);
    for (const x of (EFFECTS[n]?.split('|')[1] || '').split(' ').filter(Boolean)) { const [i, v] = x.split(':'); d[i] = v; } // bytes of settings that the unit does not show
    return d;
  };
  return { has: (n) => n in EFFECTS, name: (n) => EFFECTS[n]?.split('|')[0] ?? `Effect ${n}`, settings, start, most: Math.max(...Object.keys(EFFECTS).map((n) => settings(Number(n)).length)) };
}
