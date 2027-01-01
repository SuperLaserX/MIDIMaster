// Controls of the Nord Stage 3 generation, made from the tables of the program files (clavia-nord-cbin.js): used by the parameter files of
// each unit.
export const range = (n) => Array.from({ length: n }, (_, i) => i), named = (list) => list.map((l, i) => [i, l]), signed = (v) => (v > 0 ? `+${v}` : String(v));
export const hide = { hidden: true }, lamp = { options: named(['Off', 'On']), control: 'switch' };
/** Has it a controller that the unit takes? From 256 on: NRPN. */
export const hasCc = (f) => !!f && f.cc !== null && (f.cc < 120 || f.cc >= 256);
export const ccText = (cc) => (cc < 256 ? `Control change ${cc}` : `NRPN ${cc >> 7}:${cc & 127}`);
export const FILE_ONLY = 'In the program only: it has no control change';

const sizeOf = (t) => { const m = /-?\d+(\.\d+)?/.exec(String(t).replace(',', '.')); return m ? Number(m[0]) * (/kHz|\d\s*s$/i.test(t) ? 1000 : 1) : null; };
/** What the user types goes to the nearest value whose text it is: 440 Hz, 1.2 s, -3.5. */
export const reader = (texts, lo = 0) => (t) => { const same = texts.findIndex((x) => x.toLowerCase() === String(t).trim().toLowerCase()); if (same >= 0) return same + lo; const n = sizeOf(t); if (n === null) return null; let best = -1; texts.forEach((x, i) => { const s = sizeOf(x); if (s !== null && (best < 0 || Math.abs(s - n) < Math.abs(sizeOf(texts[best]) - n))) best = i; }); return best < 0 ? null : best + lo; };
export const show = (texts, lo = 0) => ({ format: (v) => texts[v - lo] ?? String(v), parse: reader(texts, lo) });
export const only = (when, more = {}) => ({ ...more, dynamic: (d) => (when(d) ? more.dynamic?.(d) ?? {} : hide) });
/** -60 to 60 around a middle, with a word for each side. */
export const twoWay = (left, right) => { const t = range(121).map((i) => (i === 60 ? '0.0' : `${i < 60 ? left : right} ${(Math.abs(i - 60) / 6).toFixed(1)}`)); return { format: (v) => t[v + 60], parse: (s) => { const same = t.findIndex((x) => x.toLowerCase() === String(s).trim().toLowerCase()); if (same >= 0) return same - 60; const n = sizeOf(s); return n === null ? null : Math.max(-60, Math.min(60, Math.round(n * 6) * (new RegExp(`^\\s*${left}`, 'i').test(s) ? -1 : 1))); } }; };

/**
 * P: the kind of file (kindOf). delayMs, division: of the data file.
 * link(d, field): the keys of every field that shares its value now (effects of a group); without it a control writes its own field.
 */
export function controlsOf(P, { delayMs, division, link = (_d, f) => [f.key] }) {
  const { F } = P, rd = (d, k) => P.read(d, k);
  /** Adds controls to `out`; keys without their suffix. via: the controller of a setting that shares it with another one. */
  const adder = (out, suffix, section) => (id, label, group, { via, ...more } = {}) => {
    const f = F[id + suffix] ?? F[more.field + suffix], live = hasCc(f) && !more.field;
    out.push({
      key: id + suffix, label, group, section, offset: f.at >> 3, ...(more.options ? {} : { min: f.lo, max: f.hi }), get: (d) => rd(d, f.key), set: (d, v) => link(d, f).forEach((k) => P.write(d, k, v)), ...more,
      help: [more.help, via ? ccText(via) : live ? `${ccText(f.cc)}${f.hi === 16383 && f.cc < 128 ? ', in 128 steps' : ''}` : FILE_ONLY].filter(Boolean).join('. '),
    });
  };
  /** A number of 32 bits that names a sound. */
  const id32 = (key, suffix, help) => ({ control: 'number', input: 'number', min: 0, max: 0xffffffff, generator: false, noRandom: true, get: (d) => rd(d, key + suffix) >>> 0, set: (d, v) => P.write(d, key + suffix, Math.max(-0x7fffffff, v | 0)), help });
  /** A rate: free, or a part of a bar with the Master Clock. */
  const clocked = (clk, texts, parts, last = 127) => { const free = show(texts), all = range(128).map((v) => division(parts, v)), beat = { format: (v) => all[last > 127 ? v >> 7 : v], parse: (t) => { const n = all.findIndex((x) => x.toLowerCase() === String(t).trim().toLowerCase()); return n < 0 ? null : last > 127 ? n << 7 : n; } }; return { ...(last > 127 ? texts : free), dynamic: (d) => (rd(d, clk) ? beat : {}) }; };
  const DELAY = { format: (v) => `${Math.round(delayMs(v))} ms`, parse: (t) => { const n = sizeOf(t); if (n === null) return null; let lo = 0, hi = 16383; while (lo < hi) { const m = (lo + hi) >> 1; if (delayMs(m) > n) lo = m + 1; else hi = m; } return lo; } };
  /** Morph amounts of a list [key, label, texts(d)?, shown(d)?]. place(n): { section, group, label? } for morph n. */
  const morphs = (out, list, place) => { for (const n of range(3)) for (const [key, label, texts, when] of list) {
    const f = F[key], { top } = f.morph[n], at = place(n);
    out.push({
      key: `m${'WTP'[n]}${key}`, morph: n, label: at.label ? at.label(label) : label, group: at.group, section: at.section, offset: f.morph[n].at >> 3, min: -top, max: top, format: signed,
      get: (d) => Math.max(-top, Math.min(top, P.morph(d, key, n))), set: (d, v) => link(d, f).forEach((k) => P.setMorph(d, k, n, v)),
      dynamic: (d) => { if (when && !when(d)) return hide; const t = texts?.(d); return t ? { format: (v) => (v ? `${signed(v)}: ${t(Math.max(f.lo, Math.min(f.hi, rd(d, key) + v)))}` : '0') } : {}; },
    });
  } };
  return { adder, id32, clocked, DELAY, morphs };
}
