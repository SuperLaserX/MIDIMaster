// Boss SX-700 patches <-> the shared model's effects (core/mainlib/common.js). The whole patch travels in `extra`, so another
// SX-700 gets every byte; other units get what they have of it.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import * as P from './boss-sx700-params.js';

const FAMILY = 'boss-sx700';
const get = (d, p) => P.get16(d, P.wordOf(d, p)), clamp01 = (v) => Math.max(0, Math.min(1, v)), num = (v) => typeof v === 'number' && Number.isFinite(v);
const text = (d, p) => { const s = P.specIn(d, p), v = get(d, p); return s.options ? s.options.find(([x]) => x === v)?.[1] ?? '' : s.format(v); };
const hz = (t) => parseFloat(t) * (/kHz/.test(t) ? 1000 : 1), dB = (d, p) => parseFloat(text(d, p));

export const nameOf = (d) => Array.from(d.slice(0, P.CHARS), (c) => P.CODES[c] ?? (c >= 32 && c < 126 ? String.fromCharCode(c) : ' ')).join('').trimEnd();
export function setName(d, name) {
  const back = new Map(Object.entries(P.CODES).map(([c, s]) => [s, Number(c)])), t = [...String(name ?? '')];
  for (let i = 0; i < P.CHARS; i++) { const c = i < t.length ? back.get(t[i]) ?? t[i].charCodeAt(0) : 32; d[i] = (c >= 32 && c < 126) || P.CODES[c] ? c : 32; }
  return d;
}
const ON = [31, 42, 108, 141, 217], KIND = [null, 'dly', 'rev', 'mod', 'rss'];
/** The effects that are on, in the order of the units. */
export const summary = (d) => P.unitsOf(d).filter((e) => get(d, ON[e])).map((e) => (KIND[e] ? `${P.EFFECTS[e]} ${P.TYPES[KIND[e]][P.typeOf(d, KIND[e])]}` : 'EQ')).join(' > ') || 'No effect on';

export function toCommon(d) {
  const effects = {}, on = (p) => get(d, p) === 1, pct = (p) => get(d, p) / 100;
  if (on(31)) effects.eq = { type: 'EQ', bands: [['Low', 33, 34, 35, 'lowshelf'], ['Mid', 36, 37, 38, 'peak'], ['High', 39, 40, 41, 'highshelf']].map(([name, f, g, q, kind]) => (get(d, q) === 2 ? { name, kind, hz: hz(text(d, f)), gain: dB(d, g) } : { name, kind: 'peak', hz: hz(text(d, f)), gain: dB(d, g), q: get(d, q) / 10 })) };
  if (on(141)) {
    const t = P.typeOf(d, 'mod'), type = P.TYPES.mod[t], level = pct(163);
    if ([4, 7, 10].includes(t)) effects.pitch = { type, cents: 100 * (get(d, 209) - 24) + get(d, 196) - 50, level };
    else if (t === 3 || t === 6) effects.pitch = { type, level };
    else effects.modulation = { type, rate: t === 8 ? clamp01(get(d, get(d, 164) ? 165 : 167) / 1000) : t === 9 ? 0.3 : pct(t === 5 ? 144 : 143), depth: t === 8 ? pct(178) : t === 9 ? 0.5 : pct(t === 5 ? 147 : 146), level };
  }
  if (on(42)) { const t = P.typeOf(d, 'dly'), time = t === 0 ? 44 : t === 3 ? 45 : 47, fb = t === 3 ? 54 : t === 4 ? 56 : 53; effects.delay = { type: P.TYPES.dly[t], ms: get(d, time) / 10, feedback: Math.abs(get(d, fb) - 100) / 100, level: pct(60) }; }
  if (on(108)) { const t = P.typeOf(d, 'rev'), seconds = t === 7 ? [126, 127, 128, 129].reduce((a, p) => a + get(d, p), 0) / 1000 : get(d, 113) / 100; effects.reverb = { type: t === 7 ? 'Non-linear' : P.TYPES.rev[t], seconds, time: clamp01(seconds / 10), preDelayMs: get(d, 111), preDelay: clamp01(get(d, 111) / 500), level: pct(121) }; }
  const data = Array.from(d);
  return { model: COMMON_MODEL, kind: 'effect', name: nameOf(d), effects, extra: { family: FAMILY, model: 'SX-700', type: summary(d), data, match: hashBytes(data) } };
}

export function fromCommon(c) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === P.SIZE) { r.mapped.push('Patch (exact)'); const d = P.fit(x.data); if (c.name && c.name !== nameOf(d)) setName(d, c.name); return { data: d, report: tidy(r) }; }
  const d = P.blank(), fx = c?.effects ?? {}, live = (e) => (e && (e.level ?? 1) > 0 ? e : null), done = new Set();
  const put = (p, v, what) => { if (!num(v)) return; const s = P.specIn(d, p); P.put16(d, P.wordOf(d, p), Math.max(s.min, Math.min(s.max, Math.round(v)))); if (what) r.approximated.push(what); };
  const use = (p, k, what) => { put(p, 1); done.add(k); r.mapped.push(what); }, gain = (v) => (v <= -12 ? v + 36 : 2 * v + 48);
  const freq = (p, want) => { const s = P.specIn(d, p); let best = s.min, gap = Infinity; for (const [v, t] of s.options) { const g = Math.abs(Math.log(hz(t) / want)); if (g < gap) { gap = g; best = v; } } put(p, best); };
  if (c?.name) setName(d, c.name);
  const mod = live(fx.modulation) ?? (live(fx.chorus) ? { type: 'chorus', ...fx.chorus } : null), pitch = live(fx.pitch), rotary = mod && /rotary|leslie/i.test(String(mod.type ?? ''));
  if (rotary) P.setAlgorithm(d, 9);
  const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => num(b?.gain) && b.gain);
  if (bands.length) {
    use(31, 'eq', 'EQ');
    const low = bands.find((b) => /low/.test(b.kind ?? '')), high = bands.find((b) => /high/.test(b.kind ?? '')), rest = bands.filter((b) => b !== low && b !== high), mid = rest.shift();
    const set = (b, f, g, q, shelf) => { if (!b) return; put(g, gain(Math.max(-12, Math.min(12, b.gain))), 'EQ gain'); if (num(b.hz) && b.hz > 0) freq(f, b.hz); put(q, shelf ? 2 : 10 * Math.max(0.3, Math.min(10, num(b.q) ? b.q : 1))); };
    set(low, 33, 34, 35, true); set(mid, 36, 37, 38, false); set(high, 39, 40, 41, true); if (rest.length) r.dropped.push(`${rest.length} EQ band${rest.length > 1 ? 's' : ''}`);
  }
  if (mod) {
    const t = String(mod.type ?? ''), type = rotary ? 8 : /flang/i.test(t) ? 1 : /phas/i.test(t) ? 2 : 0;
    if (type === 0 && /trem|pan|wah|vibr|ring/i.test(t)) r.dropped.push(`${t}: not in the SX-700`);
    else { P.setType(d, 'mod', type); use(141, 'modulation', `Modulation as ${P.TYPES.mod[type]}`); if (!rotary) { put(143, num(mod.rate) ? 100 * clamp01(mod.rate) : NaN, 'Modulation rate'); put(146, num(mod.depth) ? 100 * clamp01(mod.depth) : NaN, 'Modulation depth'); } put(163, num(mod.level) ? 100 * clamp01(mod.level) : NaN, 'Modulation level'); }
    done.add('modulation'); done.add('chorus');
  }
  if (pitch) {
    if (get(d, 141)) r.dropped.push('Pitch shift: the modulation is in use');
    else { const cents = Math.max(-2400, Math.min(2400, num(pitch.cents) ? pitch.cents : num(pitch.semitones) ? 100 * pitch.semitones : 0)), semis = Math.round(cents / 100); P.setType(d, 'mod', 4); use(141, 'pitch', 'Pitch as 2-voice pitch shifter'); put(209, semis + 24); put(196, cents - 100 * semis + 50); put(201, 0); put(163, num(pitch.level) ? 100 * clamp01(pitch.level) : NaN); }
    done.add('pitch');
  }
  const delay = live(fx.delay);
  if (delay) { use(42, 'delay', 'Delay as Simple'); const ms = delay.ms ?? (num(delay.time) && delay.time <= 1 ? 1000 * delay.time : NaN); if (ms > 1400) r.approximated.push(`Delay ${Math.round(ms)} ms -> 1400 ms`); put(44, 10 * ms, 'Delay time'); put(53, 100 + 100 * clamp01(delay.feedback ?? 0), 'Feedback'); put(60, num(delay.level) ? 100 * clamp01(delay.level) : NaN, 'Delay level'); }
  const reverb = live(fx.reverb);
  if (reverb) {
    const t = String(reverb.type ?? ''), exact = P.TYPES.rev.indexOf(t), type = exact >= 0 ? exact : /plate/i.test(t) ? 6 : /room|ambien|chamber/i.test(t) ? 0 : /non.?lin|gate|revers/i.test(t) ? 7 : 3, sec = reverb.seconds ?? (num(reverb.time) && reverb.time <= 1 ? 10 * reverb.time : NaN);
    P.setType(d, 'rev', type); use(108, 'reverb', `Reverb as ${P.TYPES.rev[type]}`); if (type !== 7) put(113, 100 * sec, 'Reverb time'); put(111, reverb.preDelayMs, 'Pre delay'); put(121, num(reverb.level) ? 100 * clamp01(reverb.level) : NaN, 'Reverb level');
  }
  for (const k of Object.keys(fx)) if (!done.has(k) && fx[k]) r.dropped.push(`Effect ${k}`);
  if (!done.size) r.dropped.push('Nothing the unit has: all effects are off');
  return { data: d, report: tidy(r) };
}
