// Boss SE-70 patches <-> the shared model's effects (core/mainlib/common.js). The whole patch travels in `extra`, so another SE-70
// gets every byte; other units get what they have of it. Patches from elsewhere are laid out in Gt Multi 1.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import * as P from './boss-se70-params.js';

const FAMILY = 'boss-se70', MULTI = 25;
const clamp01 = (v) => Math.max(0, Math.min(1, v)), num = (v) => typeof v === 'number' && Number.isFinite(v);

/** A setting that shows now, by its heading and the start of its name: {t (the display's text), n (its number), hz}, or null. */
function read(d, head, ...names) {
  for (const name of names) { const s = P.algorithm(d).settings.find((x) => x.head === head && x.label.startsWith(name) && P.shows(x, d)); if (s) { const t = P.valueText(s.text, P.valueOf(s, d)), n = parseFloat(t); return { t, n, hz: n * (/k/.test(t) ? 1000 : 1) }; } }
  return null;
}
const pct = (x) => (x && Number.isFinite(x.n) ? clamp01(x.n / 100) : undefined);
/** The algorithm and its effects that are on, in the order of the signal. */
export const summary = (d) => { const a = P.algorithm(d), on = a.effects.filter((e) => e.at >= 0 && P.isOn(e, d)).map((e) => `${e.where.startsWith('Ch') ? `${e.where} ` : ''}${e.name}`); return `${a.name}${on.length ? `: ${on.join(' > ')}` : ''}`; };

function eqBands(d, h) {
  const g = (n) => read(d, h, n), out = [], low = g('Low EQ'), high = g('High EQ');
  if (low) out.push({ name: 'Low', kind: 'lowshelf', hz: 100, gain: low.n });
  for (const n of ['Lo-Mid', 'Mid', 'Hi-Mid']) if (g(`${n} EQ`)) out.push({ name: n, kind: 'peak', hz: g(`${n} f`)?.hz ?? 1000, q: g(`${n} Q`)?.n ?? 1, gain: g(`${n} EQ`).n });
  if (high) out.push({ name: 'High', kind: 'highshelf', hz: 10000, gain: high.n });
  return out;
}
const LINES = [[/Chorus/, 'Chorus'], [/Flanger/, 'Flanger'], [/Phaser/, 'Phaser'], [/Vibrato/, 'Vibrato'], [/Rotary/, 'Rotary'], [/Ring/, 'Ring modulator'], [/Wah/, 'Wah'], [/Tremolo/, 'Tremolo']];
export function toCommon(d) {
  const a = P.algorithm(d), effects = {};
  const dyn = (type, more = {}) => { effects.dynamics = { type: effects.dynamics?.type ?? type, level: 1, stages: [...(effects.dynamics?.stages ?? []), { type, ...more }] }; };
  for (const e of a.effects) {
    const h = e.title; if (!P.isOn(e, d)) continue; const g = (...n) => read(d, h, ...n), level = () => pct(g('Effect Lev', 'Level')) ?? 1, line = LINES.find(([re]) => re.test(h));
    if (/Suppressor/.test(h)) { if (g('Threshold')?.n > 0) dyn('gate'); } else if (/Limiter/.test(h)) dyn(g('Mode')?.t === 'Compressor' ? 'compressor' : 'limiter', num(g('Ratio')?.n) ? { ratio: g('Ratio').n } : {});
    else if (/Equalizer/.test(h)) effects.eq ??= { type: 'EQ', bands: eqBands(d, h) };
    else if (/^(Ch2 )?O(verdrive|D)/.test(h)) effects.distortion ??= { type: g('Mode')?.t ?? 'Overdrive', drive: pct(g('Drive')) ?? 0.5, level: 1 };
    else if (/Pitch Shifter/.test(h)) {
      const p = g('PS1 Pitch', 'Pitch') ?? read(d, 'Pitch Shifter 1', 'Pitch'), f = g('PS1 Fine', 'Fine') ?? read(d, 'Pitch Shifter 1', 'Fine');
      effects.pitch ??= { type: 'Pitch shifter', cents: 100 * (p?.n ?? 0) + (f?.n ?? 0), level: level() };
    } else if (/Delay/.test(h)) { const t = g('Dly Time', 'DlyTime'), r = g('DlyTime R'); effects.delay ??= { type: 'Delay', ms: t?.n ?? 0, ...(r ? { msR: r.n } : {}), feedback: pct(g('Feedback', 'FB Level')) ?? 0, level: level() }; }
    else if (/Reverb|Ambience/.test(h)) { const s = g('Rev Time'), gate = g('Gate Time'), pre = g('Pre Delay')?.n ?? 0, sec = s ? s.n : gate ? gate.n / 1000 : 0.4; effects.reverb ??= { type: g('Mode')?.t && s ? g('Mode').t : a.effects.length < 3 && a.n < 7 ? a.name : /^(Gate|Hall|Room)/.exec(h)?.[1] ?? 'Reverb', seconds: sec, time: clamp01(sec / 10), preDelayMs: pre, preDelay: clamp01(pre / 500), level: level() }; }
    else if (line) effects.modulation ??= { type: line[1] === 'Tremolo' && g('Mode')?.t === 'Pan' ? 'Auto pan' : line[1], rate: pct(g('Rate', 'Tri Rate', 'Low Rate', 'Lo Rate', 'Modulation')) ?? 0.5, depth: pct(g('Depth', 'Tri Depth', 'Low Depth')) ?? 0.5, level: level() };
  }
  const data = Array.from(d);
  return { model: COMMON_MODEL, kind: 'effect', name: P.nameOf(d), effects, extra: { family: FAMILY, model: 'SE-70', type: summary(d), data, algorithm: a.name, match: hashBytes(P.patchData(d)) } };
}

export function fromCommon(c) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === P.SIZE) { r.mapped.push('Patch (exact)'); const d = P.fit(x.data); if (c.name && c.name !== P.nameOf(d)) P.setName(d, c.name); return { data: d, report: tidy(r) }; }
  const d = P.blank(MULTI), a = P.ALGOS[MULTI], fx = c?.effects ?? {}, live = (e) => (e && (e.level ?? 1) > 0 ? e : null), done = new Set();
  for (const e of a.effects) P.setOn(e, d, 0);
  P.setName(d, c?.name);
  const find = (h, l) => a.settings.find((s) => s.head === h && s.label === l && P.shows(s, d)), param = (s) => P.PARAMS.find((p) => p.setting === s);
  /** Set by the text or number the display shows. */
  const put = (h, l, value, what) => { if (value === undefined || value === null || Number.isNaN(value)) return; const s = find(h, l), p = s && param(s); if (!p) return; const v = p.options ? p.options.find(([, t]) => String(t) === String(value))?.[0] : p.parse(String(value)); if (v === undefined) return; P.putValue(s, d, v); if (what) r.approximated.push(what); };
  const near = (h, l, want, what) => { const s = find(h, l), p = param(s), hz = (t) => parseFloat(t) * (/k/.test(t) ? 1000 : 1), all = p.options.map(([v, t]) => [v, Math.abs(Math.log(hz(t) / want))]).filter((y) => Number.isFinite(y[1])).sort((y, z) => y[1] - z[1]); if (all.length) { P.putValue(s, d, all[0][0]); if (what) r.approximated.push(what); } };
  const per = (v) => (num(v) ? Math.round(100 * clamp01(v)) : undefined), use = (h, k, what) => { P.setOn(a.effects.find((e) => e.title === h), d, 1); done.add(k); r.mapped.push(what); };
  const dyn = live(fx.dynamics), stages = dyn ? (Array.isArray(dyn.stages) ? dyn.stages : [dyn]) : [], squeeze = stages.find((s) => /comp|limit/i.test(s?.type ?? '')), gate = stages.find((s) => /gate|suppress/i.test(s?.type ?? ''));
  if (squeeze) { use('Comp/Limiter', 'dynamics', 'Dynamics as Comp/Limiter'); put('Comp/Limiter', 'Mode', /limit/i.test(squeeze.type) || squeeze.ratio > 10 ? 'Limiter' : 'Compressor'); if (num(squeeze.ratio)) put('Comp/Limiter', 'Ratio', squeeze.ratio >= 10 ? '100:1' : squeeze.ratio >= 3 ? '4:1' : squeeze.ratio >= 1.8 ? '2:1' : '1.5:1'); }
  if (gate) { put('Noise Suppressor', 'Threshold', 30); done.add('dynamics'); r.mapped.push('Gate as Noise Suppressor'); }
  const dist = live(fx.distortion);
  if (dist) { use('Overdrive/Dist', 'distortion', 'Distortion as Overdrive/Dist'); const t = String(dist.type ?? ''); put('Overdrive/Dist', 'Mode', /metal/i.test(t) ? 'Metal 1' : /fuzz/i.test(t) ? 'Fuzz' : /over|\bod\b|tube|warm/i.test(t) ? 'Natural OD' : /crunch|clean|preamp/i.test(t) ? 'Crunch' : 'Distortion'); put('Overdrive/Dist', 'Mode', t); put('Overdrive/Dist', 'Drive', per(dist.drive), 'Drive'); }
  const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => num(b?.gain) && b.gain);
  if (bands.length) {
    use('Equalizer', 'eq', 'EQ as Equalizer'); const E = 'Equalizer', low = bands.find((b) => /low/.test(b.kind ?? '')), high = bands.find((b) => /high/.test(b.kind ?? '')), mids = bands.filter((b) => b !== low && b !== high), two = mids.slice(0, 2), dB = (g) => { const v = Math.round(Math.max(-20, Math.min(20, g))); return `${v > 0 ? '+' : ''}${v}dB`; };
    if (low) put(E, 'Low EQ', dB(low.gain), 'EQ low'); if (high) put(E, 'High EQ', dB(high.gain), 'EQ high'); if (two.length === 1 && two[0].hz >= 1000) two.unshift(null);
    two.forEach((b, i) => { if (!b) return; const n = i ? 'Hi-Mid' : 'Lo-Mid'; put(E, `${n} EQ`, dB(b.gain), 'EQ mid'); if (b.hz > 0) near(E, `${n} f`, b.hz); if (b.q > 0) near(E, `${n} Q`, b.q); });
    const left = mids.length - two.filter(Boolean).length; if (left > 0) r.dropped.push(`${left} EQ band${left > 1 ? 's' : ''}`);
  }
  const mod = live(fx.modulation) ?? (live(fx.chorus) ? { type: 'chorus', ...fx.chorus } : null), pitch = live(fx.pitch);
  if (mod) {
    const t = String(mod.type ?? ''), h = /flang/i.test(t) ? 'Flanger' : /phas/i.test(t) ? 'Phaser' : /wah/i.test(t) ? 'Auto Wah' : /vibr/i.test(t) ? 'Vibrato' : /trem|pan|rot/i.test(t) ? 'Pan/Tremolo' : 'Chorus';
    use(h, 'modulation', `Modulation as ${h}`); done.add('chorus'); if (h === 'Pan/Tremolo') put(h, 'Mode', /pan/i.test(t) ? 'Pan' : 'Tremolo'); if (h === 'Vibrato') put(h, 'Trigger', 'On');
    put(h, 'Rate', per(mod.rate), 'Modulation rate'); put(h, 'Depth', per(mod.depth), 'Modulation depth'); put(h, h === 'Chorus' ? 'Effect Level' : 'Level', per(mod.level), h === 'Chorus' ? 'Modulation level' : null);
  }
  if (pitch) { const h = 'Pitch Shifter', cents = Math.max(-2400, Math.min(2400, num(pitch.cents) ? pitch.cents : num(pitch.semitones) ? 100 * pitch.semitones : 0)), semis = Math.round(cents / 100); use(h, 'pitch', 'Pitch as Pitch Shifter'); put(h, 'Pitch', semis); put(h, 'Fine', Math.round(cents - 100 * semis)); put(h, 'Effect Level', per(pitch.level), 'Pitch level'); }
  const delay = live(fx.delay);
  if (delay) { const h = 'Delay', want = delay.ms ?? (num(delay.time) && delay.time <= 1 ? 1000 * delay.time : 400), to = (v) => `${Math.max(0, Math.min(800, Math.round(v)))}ms`; use(h, 'delay', 'Delay as Delay'); if (want > 800) r.approximated.push(`Delay ${Math.round(want)} ms -> 800 ms`); put(h, 'DlyTime C', to(want), 'Delay time'); put(h, 'DlyTime L', to(want)); put(h, 'DlyTime R', to(delay.msR ?? want)); put(h, 'Feedback', per(delay.feedback ?? 0), 'Feedback'); for (const l of ['C', 'L', 'R']) put(h, `Level ${l}`, per(delay.level), l === 'C' ? 'Delay level' : null); }
  const reverb = live(fx.reverb);
  if (reverb) {
    const h = 'Reverb', t = String(reverb.type ?? ''), sec = reverb.seconds ?? (num(reverb.time) && reverb.time <= 1 ? 10 * reverb.time : undefined); use(h, 'reverb', 'Reverb as Reverb');
    put(h, 'Mode', /plate/i.test(t) ? 'Plate' : /room|ambien|chamber/i.test(t) ? 'Room 1' : 'Hall 1'); put(h, 'Mode', t); if (num(sec)) put(h, 'Rev Time', `${Math.max(0.1, Math.min(20, sec)).toFixed(1)}s`, 'Reverb time'); if (num(reverb.preDelayMs)) put(h, 'Pre Delay', `${Math.min(100, Math.round(reverb.preDelayMs))}ms`, 'Pre delay'); put(h, 'Effect Level', per(reverb.level), 'Reverb level');
  }
  for (const k of Object.keys(fx)) if (!done.has(k) && fx[k]) r.dropped.push(`Effect ${k}`);
  if (!done.size) r.dropped.push('Nothing the unit has: all effects are off');
  return { data: P.fit(d), report: tidy(r) };
}
