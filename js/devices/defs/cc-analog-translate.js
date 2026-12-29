// Sounds of analog style synths that take controllers of 0-127 only <-> the shared synth model (core/mainlib/common.js). For the tables of
// cc-unknown.js: a setting that is "?" is left out. The same model takes its settings back exactly from `extra`.
//
// map: { osc: [{ waves: { saw: key, ... } | wave: { key, list: [[from v, id, v that is sent], ...] }, on, level, pw, pwm, sync }], noise, ring, xmod,
//        filter: { cutoff, resonance, keyTrack, amount, env: [a, d, s, r], type: { key, list }, lfo }, amp: { env, level, lfo },
//        lfo: [{ rate, wave: { key, list } }], balance (oscillator 1 to 2), glide: { time, on }, signed: true (amounts count from the middle), slope, mode }
// Tunings are left out: the documents give no scale for them.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { lowest, highest } from './cc-live.js';

const STAGES = ['attack', 'decay', 'sustain', 'release'], num = (v) => typeof v === 'number' && Number.isFinite(v), part = (v) => Math.max(0, Math.min(1, v));
const NEAR = { square: ['pulse', 'saw', 'triangle'], pulse: ['square', 'saw', 'triangle'], triangle: ['sine', 'saw', 'square'], sine: ['triangle', 'saw', 'square'], noise: ['saw'], 'sample-hold': ['random', 'square', 'triangle'], random: ['sample-hold', 'triangle'], 'saw-down': ['saw', 'triangle'] };
const fit = (w, have) => (have.includes(w) ? w : (NEAR[w] || []).find((x) => have.includes(x)) ?? (have.includes('saw') ? 'saw' : have[0]));

export function analogTranslator({ id, label, table, map }) {
  const row = new Map(table.rows.map((r) => [r.key, r])), get = (d, k) => (k ? table.value(d, k) : null);
  const top = (k) => highest(row.get(k)), unit = (d, k) => { const v = get(d, k); return v === null ? undefined : (v - lowest(row.get(k))) / (top(k) - lowest(row.get(k))); };
  const mid = (k) => (top(k) + 1) / 2;
  const both = (d, k) => { const v = get(d, k); return v === null ? undefined : map.signed ? Math.max(-1, Math.min(1, (v - mid(k)) / (mid(k) - 1))) : v / top(k); };
  const middle = (v) => (v === null ? 0 : Math.max(-1, Math.min(1, (v - 64) / 63)));
  const pick = (d, x) => { const v = x && get(d, x.key); if (v === null || v === undefined) return undefined; let w; for (const [n, name] of x.list) if (n <= v || w === undefined) w = name; return w; };
  const env = (d, e) => { const o = {}; (e || []).forEach((k, i) => { const v = k && unit(d, k); if (num(v)) o[STAGES[i]] = v; }); return Object.keys(o).length ? o : undefined; };
  const drop = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

  function toCommon(d) {
    const osc = (map.osc || []).map((o) => {
      const on = o.waves ? Object.entries(o.waves).filter(([, k]) => get(d, k) === 127).map(([w]) => w) : [], wave = o.waves ? on[0] : pick(d, o.wave), level = o.level ? unit(d, o.level) : undefined;
      return drop({ on: !(o.waves && !on.length) && level !== 0 && !(o.on && get(d, o.on) === 0), wave: wave ?? 'saw', level, pulseWidth: num(unit(d, o.pw)) && o.pw ? 0.5 * (1 - unit(d, o.pw)) : undefined, pwmDepth: o.pwm ? Math.abs(both(d, o.pwm) ?? 0) : undefined, sync: o.sync ? get(d, o.sync) === 127 : undefined });
    });
    const f = map.filter || {}, a = map.amp || {}, g = map.glide || {}, time = g.time && unit(d, g.time);
    return JSON.parse(JSON.stringify({
      model: COMMON_MODEL, kind: 'patch', name: `${label} sound`, osc,
      mix: drop({ balance: map.balance ? middle(get(d, map.balance)) : 0, noise: map.noise ? unit(d, map.noise) : undefined, ring: map.ring ? (get(d, map.ring) ?? 0) > 0 : undefined, crossMod: map.xmod ? unit(d, map.xmod) : undefined }),
      voice: drop({ mode: map.mode, portamento: num(time) ? { on: g.on ? get(d, g.on) === 127 : time > 0, time } : undefined }),
      filter: drop({ type: f.type ? pick(d, f.type) : 'lpf', slope: map.slope, cutoff: unit(d, f.cutoff), resonance: unit(d, f.resonance), keyTrack: f.keyTrack ? unit(d, f.keyTrack) : undefined, envDepth: f.amount ? both(d, f.amount) : undefined, lfo1: f.lfo ? both(d, f.lfo) : undefined, env: env(d, f.env) }),
      amp: drop({ level: a.level ? unit(d, a.level) : 1, env: env(d, a.env), pan: 'off' }),
      lfo: (map.lfo || []).map((l) => drop({ rate: l.rate ? unit(d, l.rate) : undefined, wave: pick(d, l.wave) })),
      extra: { family: id, model: id, program: toBase64(d), match: hashBytes(d) },
    }));
  }

  function fromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.model === id && c.extra.program) { const d = Uint8Array.from(base); d.set(fromBase64(c.extra.program).subarray(0, d.length)); r.mapped.push('every setting (the same instrument)'); return { data: d, report: r }; }
    const d = table.plain(), lay = (k, v) => table.set(d, k, v), U = (k, v, what) => { if (!num(v)) return; if (!k) { if (v) r.dropped.push(what); return; } const lo = lowest(row.get(k)); lay(k, lo + part(v) * (top(k) - lo)); r.mapped.push(what); };
    const B = (k, v, what) => { if (!num(v)) return; if (!k) { if (v) r.dropped.push(what); return; } if (map.signed) lay(k, mid(k) + Math.max(-1, Math.min(1, v)) * (mid(k) - 1)); else { lay(k, part(Math.abs(v)) * top(k)); if (v < 0) { r.approximated.push(`${what}: the unit has no negative depth here`); return; } } r.mapped.push(what); };
    const L = (x, w, what) => { if (!w) return; if (!x) { r.dropped.push(what); return; } const have = x.list.map((y) => y[1]), to = fit(w, have); const to1 = x.list[have.indexOf(to)]; lay(x.key, to1[2] ?? to1[0]); (to === w ? r.mapped : r.approximated).push(to === w ? what : `${what} ${w} → ${to}`); };
    const E = (e, y, what) => { if (!y) return; if (!e) { r.dropped.push(what); return; } STAGES.forEach((s, i) => { if (num(y[s]) && e[i]) U(e[i], y[s], what); }); };
    if (c.name) r.dropped.push('Name (the unit keeps it)');
    const slots = map.osc || []; let list = (c.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0);
    if (map.noise) { const n = list.filter((o) => o.wave === 'noise'); if (n.length) { list = list.filter((o) => o.wave !== 'noise'); U(map.noise, n[0].level ?? 1, 'Noise level'); } }
    if (list.length > slots.length) { r.dropped.push(`${list.length - slots.length} oscillator(s) beyond ${slots.length}`); list = list.slice(0, slots.length); }
    if (c.osc) slots.forEach((s, i) => {
      const o = list[i], n = `Oscillator ${i + 1}`;
      if (!o) { if (s.level) lay(s.level, 0); if (s.on) lay(s.on, 0); if (s.waves) for (const k of Object.values(s.waves)) lay(k, 0); return; }
      if (s.waves) { const to = fit(o.wave, Object.keys(s.waves)); for (const [w, k] of Object.entries(s.waves)) lay(k, w === to ? 127 : 0); (to === o.wave ? r.mapped : r.approximated).push(to === o.wave ? `${n} wave` : `${n} wave ${o.wave} → ${to}`); } else if (s.wave) L(s.wave, o.wave, `${n} wave`); else if (o.wave) r.dropped.push(`${n} wave (set it here or on the unit)`);
      if (s.on) lay(s.on, 127);
      if (s.level) U(s.level, o.level ?? 1, `${n} level`);
      if (num(o.pulseWidth) && ['pulse', 'square'].includes(o.wave)) U(s.pw, 1 - 2 * Math.min(o.pulseWidth, 1 - o.pulseWidth), `${n} pulse width`);
      if (o.pwmDepth) B(s.pwm, Math.abs(o.pwmDepth), `${n} pulse width modulation`);
      if (o.sync) { if (s.sync) { lay(s.sync, 127); r.mapped.push('Sync'); } else r.dropped.push(`Sync of ${n.toLowerCase()}`); }
      if (o.coarse || o.fine) r.dropped.push(`${n} tuning (set it on the unit)`);
    });
    if (map.balance && c.osc) { const [a, b] = [0, 1].map((i) => (list[i] ? list[i].level ?? 1 : 0)), both = Math.max(a, b); lay(map.balance, 64 + Math.max(-1, Math.min(1, both ? (b - a) / both : 0) || c.mix?.balance || 0) * 63); r.mapped.push('Oscillator balance'); }
    const v = c.voice || {}, f = c.filter || {}, a = c.amp || {}, p = c.pitch || {}, m = c.mix || {}, F = map.filter || {}, A = map.amp || {}, G = map.glide || {};
    if (num(m.noise)) U(map.noise, m.noise, 'Noise level');
    if (m.ring) { if (map.ring) U(map.ring, 1, 'Ring modulator'); else r.dropped.push('Ring modulator'); } if (m.crossMod) U(map.xmod, m.crossMod, 'Cross modulation');
    if (v.portamento?.on !== false && v.portamento?.time) { U(G.time, v.portamento.time, 'Portamento'); if (G.on) lay(G.on, 127); }
    if (v.mode && v.mode !== map.mode) r.dropped.push('Voice mode');
    if (f.type && F.type) L(F.type, f.type, 'Filter type'); else if (f.type && f.type !== 'lpf') r.dropped.push(`Filter type ${f.type}`);
    if (num(f.slope) && num(map.slope) && f.slope !== map.slope) r.approximated.push(`${f.slope} dB slope → ${map.slope} dB`);
    U(F.cutoff, f.cutoff, 'Cutoff'); U(F.resonance, f.resonance, 'Resonance'); U(F.keyTrack, f.keyTrack, 'Key follow'); B(F.amount, f.envDepth, 'Filter envelope depth'); E(F.env, f.env, 'Filter envelope'); B(F.lfo, f.lfo1, 'LFO to filter');
    if (A.level) U(A.level, a.level, 'Volume'); E(A.env, a.env, 'Amplifier envelope'); B(A.lfo, a.lfo1, 'LFO to level');
    (c.lfo || []).slice(0, 2).forEach((l, i) => { const s = (map.lfo || [])[i]; if (!s || !l) return; U(s.rate, l.rate, `LFO ${i + 1} speed`); if (s.wave) L(s.wave, l.wave, `LFO ${i + 1} wave`); });
    if (p.lfo1 || p.envDepth) r.dropped.push('Pitch modulation');
    for (const [k, y] of Object.entries(c.effects || {})) if (y && (y.level ?? 0) > 0) r.dropped.push(`Effect ${y.type || k}`);
    if (c.velocity?.on) r.dropped.push('Velocity'); if (a.pan && a.pan !== 'off') r.dropped.push('Pan');
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}
