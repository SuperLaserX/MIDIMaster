// Korg modwave: the unit's values. Every parameter has an integer value u (what the unit's knobs and lists step
// through, descriptor D[id] in korg-modwave-params.js) and a stored value (what its protobuf data holds: a float in
// seconds, dB or Hz, an enum number, a bool). The rules come from the unit's own conversions (ConvertValueToStorage
// and ConvertValueToText over the USB link, tools/korg/modwave_conv.mjs):
//   s: {identity} | {lin: [a, b]} (a*u + b) | {exp: k} (2^(u/k)) | {list: [[u, stored]]} (sampled: between two
//      samples the stored value is interpolated), with {ends: {u: stored}} for the ends kept apart and {floor: [u,
//      stored]} for a bottom shared by every value up to u (-Inf dB stored as -1000)
//   f: the text rule (fmtText below), ends {u: text} for the ends shown as words, list texts indexed by u - min.

const f32 = Math.fround;
const nearly = (a, b) => a === b || f32(a) === f32(b) || Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b));

/** u kept in the descriptor's range and, for lists, on one of its values. */
export function clampU(d, u) {
  let x = Math.round(Number(u) || 0) || 0; // never -0
  if (x < d.min) x = d.min;
  if (x > d.max) x = d.max;
  if (d.vals?.length && !d.vals.includes(x)) x = d.vals.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a), d.vals[0]);
  return x;
}

function listStored(list, u) {
  // list: [[u, stored]] sorted by u; numbers between two samples are interpolated
  let lo = 0, hi = list.length - 1;
  if (u <= list[0][0]) return list[0][1];
  if (u >= list[hi][0]) return list[hi][1];
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (list[m][0] <= u) lo = m; else hi = m; }
  const [u0, s0] = list[lo], [u1, s1] = list[hi];
  if (u === u0) return s0;
  if (typeof s0 !== 'number' || typeof s1 !== 'number') return s0;
  const x = s0 + ((s1 - s0) * (u - u0)) / (u1 - u0);
  return Math.abs(x) < 1e-9 * Math.max(1, Math.abs(s0), Math.abs(s1)) ? 0 : x; // a zero between two samples is 0
}

/** The stored value of u (a number; strings and bools are the callers' business). */
export function toStored(d, u) {
  const s = d.s || { identity: true };
  if (s.ends && s.ends[u] !== undefined) return s.ends[u];
  if (s.floor && u <= s.floor[0]) return s.floor[1];
  if (s.lin) { const x = s.lin[0] * u + s.lin[1]; return Math.abs(x) < 1e-9 ? 0 : x; } // a fitted line's zero is 0
  if (s.exp) return f32(2 ** f32(u / s.exp)); // in floats, as the unit (its stored value to the bit, and so its text)
  if (s.list) return listStored(s.list, u);
  return u;
}

/** The unit value whose stored value is (nearest to) v. */
export function fromStored(d, v) {
  const s = d.s || { identity: true };
  if (typeof v === 'boolean') v = v ? 1 : 0;
  if (typeof v === 'bigint') v = Number(v);
  if (typeof v !== 'number' || Number.isNaN(v)) return clampU(d, d.min <= 0 && d.max >= 0 ? 0 : d.min);
  if (s.ends) for (const [k, x] of Object.entries(s.ends)) if (nearly(v, x)) return Number(k);
  if (s.floor && nearly(v, s.floor[1])) return clampU(d, d.min);
  let u;
  if (s.lin) u = s.lin[0] ? (v - s.lin[1]) / s.lin[0] : d.min;
  else if (s.exp) u = v > 0 ? s.exp * Math.log2(v) : d.min;
  else if (s.list) {
    const L = s.list;
    const exact = L.find((r) => nearly(v, r[1]));
    if (exact) return exact[0];
    // the samples are monotonic in most lists: find the pair around v and interpolate; else the nearest sample
    let best = L[0], bd = Infinity;
    for (let i = 0; i < L.length; i++) {
      const [u0, s0] = L[i];
      if (typeof s0 !== 'number') continue;
      const dd = Math.abs(s0 - v);
      if (dd < bd) { bd = dd; best = L[i]; }
      const nx = L[i + 1];
      if (nx && typeof nx[1] === 'number' && nx[0] - u0 > 1 && (v - s0) * (v - nx[1]) < 0) {
        u = u0 + ((v - s0) * (nx[0] - u0)) / (nx[1] - s0);
        break;
      }
    }
    if (u === undefined) return clampU(d, best[0]);
  } else u = v;
  const r = clampU(d, u);
  // the rounding: the u whose stored value is nearest (keeps get-then-set byte-exact)
  let bu = r, bd = Math.abs(toStored(d, r) - v);
  for (const k of [r - 1, r + 1]) {
    if (k < d.min || k > d.max || (d.vals && !d.vals.includes(k))) continue;
    const dd = Math.abs(toStored(d, k) - v);
    if (dd < bd) { bd = dd; bu = k; }
  }
  return bu;
}

// ------------------------------------------------------------------ texts (as tools/korg/modwave_conv.mjs fmtText)
const fixed = (x, n) => { const s = (Math.round(x * 10 ** n) / 10 ** n).toFixed(n); return s === `-${(0).toFixed(n)}` ? (0).toFixed(n) : s; };
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export function fmtText(f, u, s) {
  if (f.time) return typeof s !== 'number' ? '' : s < 1 ? `${Math.round(s * 1000)} msec` : `${Number(s.toFixed(3))} sec`;
  const x = f.from === 's' ? s : u * (f.scale ?? 1) + (f.add ?? 0);
  if (f.hz) return `(${fixed(440 * 2 ** ((f32(s) - 69) / 12), 2)} Hz)  ${f.sign && s > 0 ? '+' : ''}${fixed(s, 2)}`;
  if (f.pan) return x < 0 ? `L${Math.round(-x)}` : x > 0 ? `R${Math.round(x)}` : 'C0';
  if (f.wetdry) return `${u}:${u < 0 ? 100 + u : 100 - u}`;
  if (f.note) return `${NOTES[((u % 12) + 12) % 12]}${Math.floor(u / 12) - 1}`;
  if (f.tune) return `${u > 0 ? '+' : ''}${u} cents (${fixed(440 * 2 ** (u / 1200), 2)} Hz)`;
  if (f.ms !== undefined) {
    const t = (y, n) => (f.trim ? String(Number(fixed(y, n))) : fixed(y, n));
    return Math.abs(s) < 1 ? `${t(s * 1000, f.ms)} msec` : `${t(s, f.secDec ?? 3)} sec`;
  }
  let t;
  // a multiplier 2^(u/mul): as many decimals as tell one step from the next (x * ln2 / mul; route intensities of
  // times and rates, "x1.4340", "x9.063", "x17079.8")
  if (f.mul) t = fixed(x, x > 0 ? Math.max(1, Math.floor(-Math.log10((x * Math.LN2) / f.mul)) + 2) : 4);
  else if (f.dec !== undefined) t = fixed(x, f.dec);
  else if (f.sig !== undefined) {
    const ip = Math.abs(x) >= 1 ? Math.floor(Math.log10(Math.abs(x))) + 1 : 0;
    const sig = Math.max(f.sig, ip + (f.sigMin ?? 0));
    t = Number(x).toPrecision(sig);
    if (/e/.test(t)) t = Number(t).toFixed(Math.max(0, sig - ip));
  } else t = String(x);
  if (f.sign && x > 0 && !/^0(\.0*)?$/.test(t)) t = `+${t}`;
  return `${f.pre ?? ''}${t}${f.post ?? ''}`;
}

/** The text the unit shows for u (its list text, an end's word, or the rule; the number when there is no rule). */
export function textOf(d, u) {
  if (d.ends && d.ends[u] !== undefined) return d.ends[u];
  if (d.list) { const t = d.list[u - d.min]; if (t !== undefined) return t; }
  if (d.t === 'TOGGLE') return u ? 'On' : 'Off';
  if (d.f) return fmtText(d.f, u, toStored(d, u));
  return String(u);
}

/** The options of a list descriptor: [[u, text]] (its valid values, else min..max). */
export function optionsOf(d) {
  if (d.t === 'TOGGLE') return [[0, 'Off'], [1, 'On']];
  if (!d.list) return null;
  const vals = d.vals?.length ? d.vals : Array.from({ length: d.max - d.min + 1 }, (_, i) => d.min + i);
  return vals.map((u) => [u, d.list[u - d.min] ?? String(u)]);
}

/** A typed text back to u: a list text, an end's word, or the number shown (the rule run backwards by search). */
export function parseText(d, text) {
  const t = String(text).trim();
  const o = optionsOf(d);
  if (o) { const hit = o.find((x) => x[1].toLowerCase() === t.toLowerCase()); return hit ? hit[0] : null; }
  if (d.ends) for (const [k, x] of Object.entries(d.ends)) if (x.toLowerCase() === t.toLowerCase()) return Number(k);
  const n = parseFloat(t.replace(/^[^\d+.-]+/, ''));
  if (Number.isNaN(n)) return null;
  // the u whose text shows the nearest number
  let lo = d.min, hi = d.max;
  const val = (u) => parseFloat(String(textOf(d, u)).replace(/^\(.*\)\s*/, '').replace(/^[^\d+.-]+/, ''));
  const up = val(hi) >= val(lo);
  for (let i = 0; i < 64 && hi - lo > 1; i++) {
    const m = Math.floor((lo + hi) / 2);
    const v = val(m);
    if (Number.isNaN(v)) break;
    if ((v < n) === up) lo = m; else hi = m;
  }
  const a = Math.abs(val(lo) - n), b = Math.abs(val(hi) - n);
  return clampU(d, b < a ? hi : lo);
}
