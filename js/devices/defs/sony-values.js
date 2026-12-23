// What the Sony HR-MP5 and DPS-V77 editors share: values that the unit's own OS writes as texts (tables in the -fw.js files), what may
// be typed for them, and small drawings.

export const signed = (v, bits = 8) => (v << (32 - bits)) >> (32 - bits);
export const bytes64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));

export const UNITS = { msec: 'ms', sec: 's', cent: 'cent', 'beat/min': 'BPM', '%': '%', dB: 'dB', kHz: 'kHz', Hz: 'Hz' };
export const NUMBER = /^[+-]?[\d.]+$/;
/** The number in a text: times in ms, frequencies in Hz; of a balance ("60:40") the second part. */
export function amount(text) {
  const t = String(text).replace(/([+-])\s+(?=[\d.])/, '$1').replace(',', '.'), pair = /:\s*(\d+)\s*$/.exec(t);
  if (pair) return Number(pair[1]);
  const m = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)/.exec(t); if (!m) return NaN;
  return parseFloat(m[0]) * (/^\s*k/i.test(t.slice(m.index + m[0].length)) || /^\s*s(ec|$)/i.test(t.slice(m.index + m[0].length)) ? 1000 : 1);
}
const plain = (t) => String(t).replace(/\s+/g, '').toLowerCase();
/** The value whose text is nearest to what was typed, or null. */
export function parseText(t, texts, lo) {
  const same = texts.findIndex((x) => plain(x) === plain(t)); if (same >= 0) return lo + same;
  if (/^\s*(-+|off|-?inf\w*\.?)\s*(dB)?\s*$/i.test(t)) { const i = texts.findIndex((x) => /inf|off/i.test(x)); return i < 0 ? null : lo + i; }
  // a bare number is in the unit shown
  const unit = /[a-z%]+$/i.exec(texts.at(-1))?.[0] ?? '', x = amount(NUMBER.test(String(t).trim().replace(',', '.')) ? `${t} ${unit}` : t); if (!Number.isFinite(x)) return null;
  let best = null, off = Infinity; texts.forEach((y, i) => { const e = Math.abs(amount(y) - x); if (e < off) { best = lo + i; off = e; } });
  return best;
}

const SVG = 'http://www.w3.org/2000/svg';
/** An SVG and a function that adds an element to it. */
export const svgOf = (w, h) => { const svg = document.createElementNS(SVG, 'svg'); svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.setAttribute('width', String(w)); return [svg, (tag, attrs, text) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; svg.append(e); }]; };
