// Boss VF-1 patches <-> the shared model's effects (core/mainlib/common.js). The whole patch travels in `extra`, so another
// VF-1 gets every byte; other units get what they have of it. Patches from elsewhere are laid out in GUITAR MULTI 1.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import * as P from './boss-vf1-params.js';

const FAMILY = 'boss-vf1';
const clamp01 = (v) => Math.max(0, Math.min(1, v)), num = (v) => typeof v === 'number' && Number.isFinite(v);
export const nameOf = (d, at = P.NAME) => String.fromCharCode(...Array.from(d.slice(at, at + P.CHARS), (c) => (c >= 32 && c <= 125 ? c : 32))).trimEnd();
export function setName(d, name) { const t = String(name ?? ''); for (let i = 0; i < P.CHARS; i++) { const c = i < t.length ? t.charCodeAt(i) : 32; d[P.NAME + i] = c >= 32 && c <= 125 ? c : 32; } return d; }

/** A setting of a block that is shown now, by the start of its name: {v, t, n (the number in the text), hz}, or null. */
function read(d, b, name) {
  const r = b.recs.find((x) => x[2] >= 0 && x[0].startsWith(name) && P.holds(x[6], b.base, d)); if (!r) return null;
  const o = b.base + r[2], v = r[3] === 2 ? d[o] * 256 + d[o + 1] : d[o], t = P.valueText(r, v), n = parseFloat(t);
  return { v, t, n: /^BPM/.test(t) || !Number.isFinite(n) ? null : n, hz: parseFloat(t) * (/k/.test(t) ? 1000 : 1) };
}
const isOn = (d, b) => b.on >= 0 && !!d[b.on];
/** The kind chosen in a block, as the unit writes it. */
const kindOf = (d, b) => read(d, b, 'SELECT')?.t ?? read(d, b, 'FX SELECT')?.t ?? null;
/** What a block does now, for lists and pictures. */
export const blockText = (d, b) => (!isOn(d, b) ? 'off' : kindOf(d, b) ?? (b.name === 'PREAMP' || b.name === 'DIST' ? read(d, b, 'TYPE')?.t : null) ?? 'on');
/** The algorithm and its effects that are on, in the order of the signal. */
export const summary = (d) => `${P.algorithm(d).name}: ${P.chainOf(d).filter((b) => isOn(d, b)).map((b) => kindOf(d, b) ?? b.name).join(' > ') || 'no effect on'}`;

const eqBands = (d, b) => [['LOW EQ', 'Low', 'lowshelf', 100], ['LOW-MID', 'Low mid', 'peak'], ['HIGH-MID', 'High mid', 'peak'], ['HIGH EQ', 'High', 'highshelf', 10000]].map(([key, name, kind, hz]) => (hz ? { name, kind, hz, gain: read(d, b, key).n } : { name, kind, hz: read(d, b, `${key} F`).hz, q: read(d, b, `${key} Q`).n, gain: read(d, b, `${key} EQ`).n }));
const LINES = [[/^(FL|FLANGER|ST\.FLANGER)$/, 'Flanger'], [/^(PH|PHASER|ST\.PHASER)$/, 'Phaser'], [/^(CE|2CE|CHORUS|ST\.CHORUS)$/, 'Chorus'], [/^VB$/, 'Vibrato'], [/^(TR|TR\/PAN)$/, 'Tremolo'], [/^ROTARY$/, 'Rotary'], [/^RM$|^RING$/, 'Ring modulator']];
export function toCommon(d) {
  const a = P.algorithm(d), effects = {}, pct = (x) => (x?.n == null ? undefined : clamp01(x.n / 100));
  for (const b of P.chainOf(d)) {
    if (!isOn(d, b)) continue; const kind = kindOf(d, b) ?? '', name = b.name.replace(/^[LR](ch)?:/, ''), g = (n) => read(d, b, n), level = () => { const x = g('EFFECT LEVEL') ?? g('LEVEL') ?? g('BALANCE'); return x?.n == null ? 1 : clamp01((/:/.test(x.t) ? x.v : x.n) / 100); };
    const dyn = (type, more) => { effects.dynamics = { type: effects.dynamics?.type ?? type, level: 1, stages: [...(effects.dynamics?.stages ?? []), { type, ...more }] }; };
    if (name === 'COMP' && kind !== 'DEFRET') { const ratio = parseFloat(g('RATIO')?.t); dyn(kind === 'LIMITER' ? 'limiter' : 'compressor', num(ratio) ? { ratio } : {}); } else if (name === 'LMT' || name === 'LIMITER') dyn('limiter'); else if (name === 'NS' || name === 'GATE') dyn('gate');
    else if (name === 'PREAMP' || name === 'DIST' || name === 'OD') effects.distortion ??= { type: g('TYPE')?.t ?? (name === 'OD' ? 'Overdrive' : 'Preamp'), drive: pct(g('VOLUME') ?? g('DRIVE')) ?? 0.5, level: 1 };
    else if (name === 'EQ' || kind === '4BAND EQ' || kind === 'SEQ') effects.eq ??= { type: 'EQ', bands: eqBands(d, b) };
    else if (name === 'GEQ') effects.eq ??= { type: 'Graphic EQ', bands: [31.2, 62.5, 125, 250, 500, 1000, 2000, 4000, 8000, 16000].map((hz, i) => ({ kind: 'peak', hz, q: 1.4, gain: d[b.base + 3 + i] - 12 })) };
    else if (name === 'WAH' || kind === 'T-WAH') { if (kind !== 'WAH') effects.modulation ??= { type: 'Wah', rate: pct(g('RATE')), depth: pct(g('DEPTH') ?? g('SENS')), level: level() }; }
    else if (/DELAY|DLY|TapeECHO/.test(name) || kind === 'SDD') {
      if (name === 'PS DLY') { const p = g('PITCH'), f = g('FINE'); effects.pitch ??= { type: 'Pitch shifter', cents: 100 * p.n + f.n, level: level() }; continue; }
      const t = g('DELAY TIME') ?? g('TIME[L]') ?? g('TAP[1] DELAY TIME'), f = g('FINE TIME') ?? g('TAP[1] FINE TIME'), echo = name === 'TapeECHO';
      effects.delay ??= { type: echo ? 'Tape echo' : 'Delay', ms: echo ? undefined : t?.n == null ? 500 : t.n + (f?.n ?? 0), feedback: pct(g('FEEDBACK') ?? g('INTENSITY')) ?? 0, level: level() };
    } else if (/REVERB/.test(name)) { const s = g('REVERB TIME'); effects.reverb ??= { type: g('TYPE')?.t ?? 'Hall', seconds: s.n, time: clamp01(s.n / 10), preDelayMs: g('PRE DELAY')?.n ?? 0, preDelay: clamp01((g('PRE DELAY')?.n ?? 0) / 500), level: level() }; }
    else if (name === 'PS' || kind === 'PS' || kind === 'HR') { const p = g('PITCH'); effects.pitch ??= p ? { type: kind === 'HR' ? 'Harmonist' : 'Pitch shifter', cents: 100 * p.n + (g('FINE')?.n ?? 0), level: level() } : { type: 'Harmonist', level: level() }; }
    else { const line = LINES.find(([re]) => re.test(kind || name)); if (line) effects.modulation ??= { type: line[1] === 'Tremolo' && g('MODE')?.t === 'PAN' ? 'Auto pan' : line[1], rate: pct(g('RATE') ?? g('LOW RATE')) ?? 0.5, depth: pct(g('DEPTH') ?? g('LOW DEPTH')) ?? 0.5, level: level() }; }
  }
  const data = Array.from(d);
  return { model: COMMON_MODEL, kind: 'effect', name: nameOf(d), effects, extra: { family: FAMILY, model: 'VF-1', type: summary(d), data, algorithm: a.name, match: hashBytes(data) } };
}

export function fromCommon(c) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === P.SIZE) { r.mapped.push('Patch (exact)'); const d = P.fit(x.data); if (c.name && c.name !== nameOf(d)) setName(d, c.name); return { data: d, report: tidy(r) }; }
  const d = P.blank(0), fx = c?.effects ?? {}, live = (e) => (e && (e.level ?? 1) > 0 ? e : null), done = new Set(), block = (n) => P.algorithm(d).blocks.find((b) => b.name === n);
  for (const b of P.algorithm(d).blocks) if (b.on >= 0) d[b.on] = 0;
  setName(d, c?.name);
  const find = (b, name) => b.recs.find((q) => q[2] >= 0 && q[0].startsWith(name) && P.holds(q[6], b.base, d));
  const params = (b, rec) => P.PARAMS.find((p) => p.algo === 0 && p.rec === rec && p.offset === b.base + rec[2]);
  /** Set by the text or number the display shows. */
  const put = (n, name, value, what) => { if (value === undefined || value === null || Number.isNaN(value)) return; const b = block(n), p = params(b, find(b, name)); const v = p.options ? p.options.find(([, t]) => String(t) === String(value))?.[0] : p.parse(String(value)); if (v === undefined) return; if (p.set) p.set(d, v); else d[p.offset] = v; if (what) r.approximated.push(what); };
  const pct = (v) => (num(v) ? Math.round(100 * clamp01(v)) : undefined), use = (n, k, what) => { d[block(n).on] = 1; done.add(k); r.mapped.push(what); };
  const dyn = live(fx.dynamics), stages = dyn ? (Array.isArray(dyn.stages) ? dyn.stages : [dyn]) : [], squeeze = stages.find((s) => /comp|limit/i.test(s?.type ?? '')), gate = stages.find((s) => /gate|suppress/i.test(s?.type ?? ''));
  if (squeeze) { use('COMP', 'dynamics', 'Dynamics as COMP'); if (/limit/i.test(squeeze.type) || squeeze.ratio > 10) put('COMP', 'SELECT', 'LIMIT'); }
  if (gate) use('NS', 'dynamics', 'Gate as NS');
  const dist = live(fx.distortion);
  if (dist) { use('PREAMP', 'distortion', 'Distortion as PREAMP'); const t = String(dist.type ?? ''); put('PREAMP', 'TYPE', /metal/i.test(t) ? 'METAL DRIVE' : /fuzz/i.test(t) ? 'FUZZ' : /over|\bod\b|tube|warm/i.test(t) ? 'OD-1' : 'DISTORTION'); put('PREAMP', 'TYPE', t); put('PREAMP', 'VOLUME', pct(dist.drive), 'Drive'); }
  const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => num(b?.gain) && b.gain);
  if (bands.length) {
    use('EQ', 'eq', 'EQ as EQ');
    const low = bands.find((b) => /low/.test(b.kind ?? '')), high = bands.find((b) => /high/.test(b.kind ?? '')), mids = bands.filter((b) => b !== low && b !== high), two = mids.slice(0, 2), dB = (g) => Math.round(Math.max(-20, Math.min(20, g)));
    if (low) put('EQ', 'LOW EQ', dB(low.gain), 'EQ low'); if (high) put('EQ', 'HIGH EQ', dB(high.gain), 'EQ high');
    if (two.length === 1 && two[0].hz >= 1000) two.unshift(null);
    const near = (rec, want) => { const p = params(block('EQ'), rec), all = p.options ?? Array.from({ length: p.max - p.min + 1 }, (_, i) => [p.min + i, p.format(p.min + i)]); return all.map(([, t]) => [t, Math.abs(Math.log(parseFloat(t) * (/k/.test(t) ? 1000 : 1) / want))]).sort((a, b) => a[1] - b[1])[0][0]; };
    two.forEach((b, i) => { if (!b) return; const n = i ? 'HIGH-MID' : 'LOW-MID'; put('EQ', `${n} EQ`, dB(b.gain), 'EQ mid'); if (b.hz > 0) put('EQ', `${n} F`, near(find(block('EQ'), `${n} F`), b.hz)); if (b.q > 0) put('EQ', `${n} Q`, near(find(block('EQ'), `${n} Q`), b.q)); });
    const left = mids.length - two.filter(Boolean).length; if (left > 0) r.dropped.push(`${left} EQ band${left > 1 ? 's' : ''}`);
  }
  const mod = live(fx.modulation) ?? (live(fx.chorus) ? { type: 'chorus', ...fx.chorus } : null), pitch = live(fx.pitch);
  if (mod) {
    const t = String(mod.type ?? ''), kind = /flang/i.test(t) ? 'FL' : /phas/i.test(t) ? 'PH' : /vibr|trem|pan|rot/i.test(t) ? 'VB' : null, n = /wah/i.test(t) ? 'WAH' : kind ? 'MOD' : 'CHORUS';
    use(n, 'modulation', `Modulation as ${n}${kind ? ` (${kind})` : ''}`); done.add('chorus'); if (n === 'WAH') put('WAH', 'SELECT', 'AW'); if (kind) put('MOD', 'SELECT', kind);
    put(n, 'RATE', pct(mod.rate), 'Modulation rate'); put(n, 'DEPTH', pct(mod.depth), 'Modulation depth'); if (n === 'CHORUS') put(n, 'EFFECT LEVEL', pct(mod.level), 'Modulation level');
  }
  if (pitch) {
    if (d[block('MOD').on]) r.dropped.push('Pitch shift: MOD is in use');
    else { const cents = Math.max(-2400, Math.min(2400, num(pitch.cents) ? pitch.cents : num(pitch.semitones) ? 100 * pitch.semitones : 0)), semis = Math.round(cents / 100); use('MOD', 'pitch', 'Pitch as MOD (HR)'); put('MOD', 'SELECT', 'HR'); put('MOD', 'VOICE', '1 MONO'); put('MOD', 'MODE[1]', 'MEDIUM'); put('MOD', 'PITCH[1]', semis); put('MOD', 'FINE[1]', cents - 100 * semis); put('MOD', 'LEVEL[1]', pct(pitch.level)); }
    done.add('pitch');
  }
  const delay = live(fx.delay);
  if (delay) { use('DELAY', 'delay', 'Delay as DELAY'); const ms = delay.ms ?? (num(delay.time) && delay.time <= 1 ? 1000 * delay.time : 400), to = Math.max(0, Math.min(1820, Math.round(ms))), coarse = Math.min(1800, 20 * Math.floor(to / 20)); if (ms > 1820) r.approximated.push(`Delay ${Math.round(ms)} ms -> 1820 ms`); put('DELAY', 'DELAY TIME', `${coarse}ms`, 'Delay time'); put('DELAY', 'FINE TIME', `${to - coarse}ms`); put('DELAY', 'FEEDBACK', pct(delay.feedback ?? 0), 'Feedback'); put('DELAY', 'EFFECT LEVEL', pct(delay.level), 'Delay level'); }
  const reverb = live(fx.reverb);
  if (reverb) {
    use('REVERB', 'reverb', 'Reverb as REVERB'); const t = String(reverb.type ?? ''), sec = reverb.seconds ?? (num(reverb.time) && reverb.time <= 1 ? 10 * reverb.time : undefined);
    put('REVERB', 'TYPE', /plate/i.test(t) ? 'PLATE' : /room|ambien|chamber/i.test(t) ? 'ROOM1' : 'HALL1'); put('REVERB', 'TYPE', t); if (num(sec)) put('REVERB', 'REVERB TIME', `${Math.max(0.1, Math.min(10, sec)).toFixed(1)}s`, 'Reverb time'); if (num(reverb.preDelayMs)) put('REVERB', 'PRE DELAY', `${Math.min(100, Math.round(reverb.preDelayMs))}ms`, 'Pre delay'); put('REVERB', 'EFFECT LEVEL', pct(reverb.level), 'Reverb level');
  }
  for (const k of Object.keys(fx)) if (!done.has(k) && fx[k]) r.dropped.push(`Effect ${k}`);
  if (!done.size) r.dropped.push('Nothing the unit has: all effects are off');
  return { data: P.fit(d), report: tidy(r) };
}
