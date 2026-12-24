// Neutral settings for the parameters of an effects unit, chosen by what a parameter is called and what its values read: a start
// for a new program, an algorithm the editor chooses, the demo unit. Values of our own, not of any factory preset.
const number = (t) => { const m = String(t).replace(',', '.').match(/[-+]? ?\d+(?:\.\d+)?/); return m ? parseFloat(m[0].replace(' ', '')) : null; };
/** The index whose text reads closest to `v` (texts without a number do not count); -1: none has one. */
function nearest(texts, v) {
  let best = -1, d = Infinity;
  texts.forEach((t, i) => { const x = number(t); if (x !== null && Math.abs(x - v) < d) { d = Math.abs(x - v); best = i; } });
  return best;
}
/** [names, u => the part of the range, 0..1] or a function of (texts) => index. The first that fits. */
const RULES = [
  [/feedb|fdbk|fbk|regen|reson/i, (t) => (number(t[0]) < 0 ? nearest(t, 0) : at(t, 0.25))],
  [/semi|fine|detune|pitch|pan\b|pan\d|panl|panr|balance|shift|transp/i, (t) => (number(t[0]) < 0 ? nearest(t, 0) : at(t, 0.5))],
  [/pre[- ]?dela?y|pdly/i, (t) => at(t, 0.1)],
  [/rate|speed|swirl|spin/i, (t) => at(t, 0.15)],
  [/depth|width|amount/i, (t) => at(t, 0.4)],
  [/boost|shelf|shlf|gate|hold|damp|wander/i, (t) => at(t, 0)],
  [/dens|diff/i, (t) => at(t, 0.8)],
];
const at = (t, u) => Math.round(u * (t.length - 1));
/** The index of a neutral value among `texts` (every value of the parameter, in order). `name`: its label and long name. */
export function neutralIndex(name, texts) {
  const off = texts.findIndex((t) => /^\s*(off|none|flat|thru|bypass(ed)?)\s*$/i.test(t));
  if (off >= 0) return off;
  const zero = texts.length > 2 && number(texts[0]) < 0 && /db/i.test(texts[0]) ? nearest(texts, 0) : -1; // a level or an equaliser band in dB
  for (const [re, pick] of RULES) if (re.test(name)) return Math.max(0, pick(texts));
  if (zero >= 0) return zero;
  return texts.length === 2 ? 0 : at(texts, 0.5);
}
/** A little away from a neutral value, another way for each `seed`: the demo unit's programs differ. */
export const varied = (v, max, seed) => Math.max(0, Math.min(max, v + Math.round((((seed * 37) % 21) - 10) / 100 * max)));
