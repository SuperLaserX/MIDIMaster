// The equalizer of a card, found by the names of its settings (views/editor.js draws it, core/ui/eqgraph.js): a band is a
// frequency and a gain with the same word (Low, Lo-Mid, Mid 2, High, Band 3...), with a Q or width if there is one. The curve
// is drawn only when it says the truth: every gain has its frequency, the frequencies read in Hz, the gains in dB on both
// sides of zero. A card with a gain of a fixed frequency gets none here: its definition knows that frequency (groupInfo.eq).
// groupInfo.<card>.eq: false: none.

import { shownNumber, paramRange, formatParam } from '../../core/model/memmap.js';

const EQ = /(^|[^a-z])(eq|equali[sz]ers?|equali[sz]ation)([^a-z]|$)/i;
const FREQ = /(^| )(cutoff )?(freq(uency)?|fc|f)(?= |$)/, GAIN = /(^| )(gain|amplitude)(?= |$)/, Q = /(^| )(q|width|bandwidth|reso(nance)?)(?= |$)/, TYPE = /(^| )(type|shape)(?= |$)/, ON = /(^| )(on|off|switch|sw|enable|bypass)(?= |$)/;
const WHOLE = /^(in|input|output|out|master|total|initial|overall|main)$/; // the gain of the whole equalizer
const LOW = /^(low|lo|lf|l|bass|low shelf|loshelf|lowshelf)$/, HIGH = /^(high|hi|hf|h|treble|high shelf|hishelf|highshelf)$/;
const PEAK = /^((low|lo|high|hi)? ?mid(dle)? ?\d?|para ?mid ?\d?|(band|eq|peak) ?\d|\d)$/;
const SIDE = / (l|r|left|right|ch ?[12ab]|[ab])$/;

const plain = (label, group) => {
  let t = String(label).toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').replace(/(low|lo|high|hi|mid|para|frequency|freq)(?=(mid|freq|gain|shelf)[a-z]*( |$|\d))/g, '$1 ').replace(/\s+/g, ' ').trim();
  const g = String(group).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (g && t.startsWith(`${g} `)) t = t.slice(g.length + 1);
  return t.replace(/(^| )eq(?= [a-z])/g, '$1').replace(/([a-z]) eq(?= |$)/g, '$1').replace(/^eq (?=\d)/, 'eq').replace(/\s+/g, ' ').trim();
};
const hz = (t) => { const s = shownNumber(t), by = s && { '': 1, hz: 1, k: 1000, khz: 1000 }[s.unit]; return by ? s.n * by : NaN; };
const db = (t) => { const s = shownNumber(t); return s && (s.unit === '' || s.unit === 'db') ? s.n : NaN; };
const text = (p, v) => { try { return String(formatParam(p, v)); } catch { return ''; } };
const steps = (p) => { if (p.options) { const o = p.options.map(([v]) => v), n = o.length - 1; return n < 1 ? [] : [0.1, 0.35, 0.6, 0.9].map((x) => o[Math.round(x * n)]); } const { min, max } = paramRange(p), n = max - min; return n < 1 ? [] : [0.1, 0.35, 0.6, 0.9].map((x) => min + Math.round(x * n)); };
/** True when the values read as frequencies, from low to high (the ends may be words: Thru). */
function isHz(p) { const f = steps(p).map((v) => hz(text(p, v))); return f.length > 0 && f.every((x, i) => x >= 10 && x <= 30000 && (!i || x >= f[i - 1])) && f.at(-1) > f[0] && f.at(-1) >= 150; }
/** True for the frequency of a cut: called so, or with a word (Flat, Thru) at an end. */
function isCut(p) { const { min, max } = paramRange(p); return /cut/i.test(p.label) || !(hz(text(p, min)) > 0) || !(hz(text(p, max)) > 0); }
function isDb(p) { const { min, max } = paramRange(p), a = db(text(p, min)), b = db(text(p, max)); return a < 0 && b > 0 && a >= -60 && b <= 60; }

/**
 * ps: the settings of the card as they are now ([{key, label, ...}]); value(key): the stored value. Returns the specs for
 * eqGraph, one for each side of a pair of channels; [] when the card has no equalizer that can be drawn.
 */
export function findEq(group, ps, value) {
  if (!EQ.test(group) && !ps.some((p) => EQ.test(p.label))) return [];
  const sides = new Map(), all = [];
  for (const p of ps) {
    let t = plain(p.label, group), side = '';
    if (!EQ.test(group) && !EQ.test(p.label) && !/^(lo|hi|mid)/.test(t)) continue;
    const s = SIDE.exec(t); if (s) { side = s[1]; t = t.slice(0, s.index); }
    const kind = GAIN.test(t) ? 'gain' : FREQ.test(t) ? 'freq' : Q.test(t) ? 'q' : TYPE.test(t) ? 'type' : ON.test(t) || t === '' || EQ.test(t) ? 'on' : null;
    if (!kind) continue;
    const word = t.replace({ gain: GAIN, freq: FREQ, q: Q, type: TYPE, on: ON }[kind], ' ').replace(/\s+/g, ' ').trim();
    if (kind === 'on') { const { min, max } = paramRange(p), off = text(p, min); if (min === 0 && max === 1 && /^(off|no|on)$/i.test(off)) all.push({ word: EQ.test(word) ? '' : word, side, key: p.key, bypass: /bypass/.test(t) }); continue; }
    if (kind === 'gain' && WHOLE.test(word)) continue;
    if (!sides.has(side)) sides.set(side, new Map());
    const bands = sides.get(side), b = bands.get(word) ?? {};
    if (b[kind]) return []; // (two alike: the words do not tell the bands apart)
    b[kind] = p;
    bands.set(word, b);
  }
  const out = [];
  for (const [side, found] of sides) {
    const bands = [];
    for (const [word, b] of found) {
      if (!b.gain && !b.freq) continue;
      if (!b.gain) { if (LOW.test(word) || HIGH.test(word) || PEAK.test(word)) return []; continue; }
      const shelf = LOW.test(word) ? 'lowshelf' : HIGH.test(word) ? 'highshelf' : null;
      if (shelf && b.freq && isCut(b.freq)) return []; // (a cut at the end of the range, not the frequency of this gain)
      if (!b.freq || (!shelf && !PEAK.test(word)) || !isHz(b.freq) || !isDb(b.gain)) return [];
      const says = b.type ? text(b.type, value(b.type.key)) : '', type = shelf && (b.type ? !/peak|bell|^pk/i.test(says) : !b.q) ? shelf : 'peak';
      const own = all.find((x) => x.word === word && x.word) ?? all.find((x) => !x.word && (!x.side || x.side === side));
      const name = word.replace(/^(lf|hf|eq|.)/, (c) => c.toUpperCase()), oct = b.q && /oct/i.test(text(b.q, paramRange(b.q).max));
      bands.push({ type, freq: b.freq.key, gain: b.gain.key, label: side ? `${name} ${side.toUpperCase()}` : name, ...(b.q && type === 'peak' ? { q: b.q.key, ...(oct ? { qv: (_v, _k, t) => 1 / (2 * Math.sinh(Math.LN2 / 2 * Math.max(0.01, parseFloat(t) || 1))) } : {}) } : {}), ...(own ? { [own.bypass ? 'off' : 'on']: own.key } : {}) });
    }
    if (bands.length) out.push({ bands });
  }
  return out.every((s) => s.bands.length > 1) ? out : [];
}
