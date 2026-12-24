// Korg Wavestation family sounds <-> the shared model of the Head Library. Between the four units the records are the same: they are
// taken whole, with banks and waves a unit does not have replaced. From another instrument: oscillators, filter, envelopes, LFOs,
// parts and effects as far as this one has them.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, nearestName, adsr, effectKind, hashBytes } from './translate-helpers.js';
import { SIZE, oscAt, derive, isRam } from './korg-ws-codec.js';
import { WAVES, EFFECTS } from './korg-ws-data.js';
import * as P from './korg-ws-params.js';
import * as Q from './korg-ws-seq.js';

const FAMILY = 'korg-wavestation';
const s8 = (v) => (v << 24) >> 24;
const num = Number.isFinite;
const list = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const u99 = (v) => Math.round((v / 99) * 1000) / 1000;
// the ROM's plain synth waves
const SYNTH = { saw: 'saw', supersaw: 'SuperSaw', square: 'Square', pulse: 'Pulse20', triangle: 'Triangle', sine: 'Sine', noise: 'WhiteNoi' };
const LFO_WAVES = ['triangle', 'square', 'saw', 'ramp', 'random'];
const LFO_FROM = { triangle: 0, sine: 0, square: 1, pulse: 1, saw: 2, ramp: 3, 'saw-up': 3, 'saw-down': 2, random: 4, 'sample-hold': 4, noise: 4 };
const waveId = (name) => (/^Pulse/.test(name) ? 'pulse' : Object.keys(SYNTH).find((k) => SYNTH[k] === name) ?? `rom:${name}`);
const SOURCE = { velocity: 2, lfo1: 4, lfo2: 5, env1: 6 };

export function translators(u) {
  const waves = u.waves ?? WAVES.length;
  const own = (kind, d) => ({ family: FAMILY, model: FAMILY, unit: u.key, [kind]: toBase64(d), match: hashBytes(d) });
  const whole = (c, kind, size) => { if (c?.extra?.family !== FAMILY || !c.extra[kind]) return null; const d = fromBase64(c.extra[kind]); return d.length === size ? Uint8Array.from(d) : null; };
  const started = (base, size, init) => Uint8Array.from(base?.length === size ? base : init());
  /** A bank this unit has: another's further memories read as RAM1, its further ROMs as the ROM. */
  const bankFor = (b, r, what) => { if (b < u.banks.length) return b; r.approximated.push(`${what}: a bank this unit does not have → ${b === 4 ? 'RAM1' : u.banks[2][0]}`); return b === 4 ? 0 : 2; };

  // ---------------------------------------------------------------- effects
  function effectsOf(d, fx) {
    const out = {};
    for (const e of [0, 1]) {
      const t = P.fxType(d, fx, e);
      if (t === 2) continue;
      const name = EFFECTS[t - 2][0], kind = effectKind(name), slot = ['reverb', 'delay'].includes(kind) ? kind : 'modulation';
      const mix = P.fxFields(d, fx, e).find((f) => /Dry\/Wet Mix$/.test(f[1]));
      const level = mix ? (P.readPlaces(d, fx + 5 + 8 * e, mix[6], mix[3] < 0) - Math.min(0, mix[3])) / (mix[4] - Math.min(0, mix[3])) : 1;
      out[slot] ??= { type: name, level: Math.max(0, Math.min(1, level)) };
    }
    return out;
  }
  const KINDS = EFFECTS.map(([n], i) => [i + 2, i ? effectKind(n) : null]);
  function effectsInto(d, fx, effects, r) {
    const want = ['modulation', 'delay', 'reverb'].map((s) => [s, effects?.[s]]).filter(([, x]) => x?.type && x.level > 0);
    if (want.length > 2) r.dropped.push(`Effect ${want.splice(1, 1)[0][1].type}`);
    P.setFxType(d, fx, 0, 2); P.setFxType(d, fx, 1, 2);
    want.forEach(([slot, x], e) => {
      const exact = EFFECTS.findIndex(([n]) => n === x.type), kind = slot === 'modulation' ? effectKind(x.type) : slot;
      const hit = exact > 0 ? exact + 2 : KINDS.find(([, k]) => k === kind)?.[0];
      if (!hit) { r.dropped.push(`Effect ${x.type}`); return; }
      P.setFxType(d, fx, e, hit);
      const mix = P.fxFields(d, fx, e).find((f) => /Dry\/Wet Mix$/.test(f[1]));
      if (mix && mix[3] >= 0) P.writePlaces(d, fx + 5 + 8 * e, mix[6], clamp(mix[3] + x.level * (mix[4] - mix[3]), mix[3], mix[4]));
      if (exact > 0) r.mapped.push(`Effect ${x.type}`); else r.approximated.push(`Effect ${x.type} → ${EFFECTS[hit - 2][0]}`);
    });
    d[fx] |= 0x80; // one after the other
  }

  // ---------------------------------------------------------------- patch
  function patchToCommon(d) {
    const first = oscAt(0), env = (a, t, l) => adsr(d[a + t] / 99, (d[a + t + 1] + d[a + t + 2]) / 198, d[a + l + 3] / 99, d[a + t + 3] / 99);
    const depth = (at, src) => { for (const k of [0, 2]) if (d[at + k] === src) return s8(d[at + k + 1]) / 127; return 0; };
    return {
      model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: 'poly', ...(d[first + 47] < 13 ? { bendUp: d[first + 47], bendDown: d[first + 47] } : {}) },
      osc: P.oscsOf(d).map((o) => {
        const a = oscAt(o), { bank, wave } = P.oscWave(d, o);
        return { wave: wave < P.FIRST_WAVE ? `rom:Wave sequence ${u.banks[bank]?.[0] ?? bank} ${wave}` : waveId(P.waveText(u, wave)), coarse: s8(d[a]), fine: s8(d[a + 1]), level: u99(d[a + 73]), ...(d[87] ? { sync: true } : {}) };
      }),
      filter: { type: 'lpf', cutoff: u99(d[first + 66]), resonance: 0, keyTrack: s8(d[first + 52]) / 127, envDepth: depth(first + 53, SOURCE.env1), lfo1: depth(first + 53, SOURCE.lfo1), lfo2: depth(first + 53, SOURCE.lfo2), env: env(first, 24, 29) },
      amp: { level: 1, env: env(first, 34, 38) },
      lfo: [6, 15].map((l) => ({ wave: LFO_WAVES[d[first + l + 4] & 127] ?? 'triangle', rate: u99(d[first + l]), fade: u99(d[first + l + 3]), depth: d[first + l + 1] / 127 })),
      extra: own('patch', d),
    };
  }
  function patchFromCommon(c, base) {
    const r = emptyReport(), mine = whole(c, 'patch', SIZE.patch);
    if (mine) {
      r.mapped.push('The whole patch (the same family)');
      for (const o of P.oscsOf(mine)) {
        const w = P.oscWave(mine, o), bank = bankFor(w.bank, r, `Oscillator ${P.OSCS[o]}`);
        let wave = w.wave;
        if (wave >= P.FIRST_WAVE + waves) { const name = WAVES[wave - P.FIRST_WAVE], near = Math.max(0, nearestName(name ?? '', WAVES.slice(0, waves))); r.approximated.push(`Oscillator ${P.OSCS[o]} wave ${name ?? wave} → ${WAVES[near]}`); wave = P.FIRST_WAVE + near; }
        if (isRam(u, bank)) wave = Math.min(wave, P.FIRST_WAVE - 1);
        if (wave < P.FIRST_WAVE && c.extra.unit !== u.key) r.approximated.push(`Oscillator ${P.OSCS[o]} plays this unit's wave sequence ${wave}`);
        P.setOscWave(mine, o, { bank, wave });
      }
      return { data: derive(mine), report: tidy(r) };
    }
    const d = started(base, SIZE.patch, P.initPatch);
    const oscs = (c?.osc || []).filter((o) => o && o.on !== false && !(o.level === 0));
    if (oscs.length > 4) r.dropped.push(`Oscillators 5-${oscs.length}`);
    if (oscs.length) d[86] = oscs.length > 2 ? 2 : oscs.length - 1;
    const use = P.oscsOf(d);
    if (oscs.length) { d.fill(use.length > 1 ? 127 : 0, 66, 76); d[77] = 0; }
    const all = (at, v) => { for (const o of use) d[oscAt(o) + at] = v & 255; };
    oscs.slice(0, 4).forEach((x, i) => {
      const o = use[i], a = oscAt(o), name = /^(rom|sample):(.*)$/.exec(String(x.wave ?? ''))?.[2];
      const known = name ?? SYNTH[x.wave];
      const near = known ? nearestName(known, WAVES.slice(0, waves)) : -1, to = near < 0 ? WAVES.indexOf('saw') : near;
      P.setOscWave(d, o, { bank: 2, wave: P.FIRST_WAVE + to });
      if (near >= 0 && (WAVES[to] === known)) r.mapped.push(`Oscillator ${P.OSCS[o]} wave`); else r.approximated.push(`Oscillator ${P.OSCS[o]} wave ${name ?? x.wave ?? '?'} → ${WAVES[to]}`);
      d[a] = clamp(num(x.coarse) ? x.coarse : 0, -24, 24) & 255; d[a + 1] = clamp(num(x.fine) ? x.fine : 0, -99, 99) & 255; d[a + 73] = clamp(99 * (x.level ?? 1), 0, 99);
      if (x.sync) d[87] = 1;
    });
    if (d[86] === 2 && oscs.length === 3) d[oscAt(3) + 73] = 0;
    const env = (e, t, l, start, macro) => { if (!e) return; const v = (x, f) => clamp(99 * (num(x) ? x : f), 0, 99); all(t, v(e.attack, 0)); all(t + 1, 0); all(t + 2, v(e.decay, 0.3)); all(t + 3, v(e.release, 0.1)); all(l + start, 99); all(l + start + 1, 99); all(l + start + 2, v(e.sustain, 1)); all(l, 0); all(macro, 255); };
    env(c?.amp?.env, 34, 38, 1, 44);
    if (c?.amp?.env) r.mapped.push('Amp envelope');
    const f = c?.filter;
    if (f) {
      if (f.type && !/^lp/.test(f.type)) r.approximated.push(`Filter ${f.type} → low pass`);
      if (num(f.cutoff)) { all(66, clamp(99 * f.cutoff, 0, 99)); r.mapped.push('Cutoff'); }
      if (num(f.keyTrack)) all(52, clamp(127 * f.keyTrack, -127, 127));
      if (f.resonance > 0) r.dropped.push('Resonance (the filter has none)');
      env(f.env, 24, 28, 1, 46);
      const mods = [[SOURCE.env1, f.envDepth], [SOURCE.lfo1, f.lfo1], [SOURCE.lfo2, f.lfo2]].filter(([, v]) => num(v) && v !== 0);
      mods.slice(0, 2).forEach(([s, v], i) => { all(53 + 2 * i, s); all(54 + 2 * i, clamp(127 * v, -127, 127)); });
      if (mods.length > 2) r.dropped.push('A third filter modulation');
      all(43, 255);
      if (f.env) r.mapped.push('Filter envelope (Envelope 1)');
    }
    (c?.lfo || []).slice(0, 2).forEach((x, i) => {
      const l = 6 + 9 * i;
      if (num(x?.rate)) all(l, clamp(99 * x.rate, 0, 99));
      if (num(x?.fade)) all(l + 3, clamp(99 * x.fade, 0, 99));
      if (num(x?.depth)) all(l + 1, clamp(127 * Math.abs(x.depth), 0, 127));
      if (x?.wave) { all(l + 4, LFO_FROM[x.wave] ?? 0); if (LFO_FROM[x.wave] === undefined || x.wave === 'sine') r.approximated.push(`LFO ${i + 1} ${x.wave} → TRIANGLE`); else r.mapped.push(`LFO ${i + 1}`); }
    });
    if (c?.effects && Object.values(c.effects).some((x) => x?.level > 0)) r.dropped.push('Effects (they belong to the performance)');
    return { data: derive(d), report: tidy(r) };
  }

  // ---------------------------------------------------------------- performance, multiset
  function perfToCommon(d) {
    const parts = list(P.PARTS, (p) => {
      const a = P.partAt(p), { bank, patch } = P.partPatch(d, p);
      return { on: patch >= 0, bank: u.banks[bank]?.[0], program: Math.max(0, patch), level: u99(d[a + 2]), transpose: s8(d[a + 9]), fine: s8(d[a + 10]), low: d[a + 5], high: d[a + 6], velLow: d[a + 7], velHigh: d[a + 8] };
    });
    const on = parts.filter((p) => p.on);
    const keyMode = on.length < 2 ? 'single' : on.some((p) => p.low > 0 || p.high < 127) ? 'split' : on.some((p) => p.velLow > 1 || p.velHigh < 127) ? 'velocity-switch' : 'layer';
    return { model: COMMON_MODEL, kind: 'performance', keyMode, parts, effects: effectsOf(d, P.FX_AT), extra: own('perf', d) };
  }
  function perfFromCommon(c, base) {
    const r = emptyReport(), mine = whole(c, 'perf', SIZE.perf);
    if (mine) {
      r.mapped.push('The whole performance (the same family)');
      for (let p = 0; p < P.PARTS; p++) { const x = P.partPatch(mine, p); if (x.patch >= 0) P.setPartPatch(mine, p, { bank: bankFor(x.bank, r, `Part ${p + 1}`) }); }
      if (c.extra.unit !== u.key) r.approximated.push('The parts play this unit\'s patches of the same numbers');
      return { data: mine, report: tidy(r) };
    }
    const d = started(base, SIZE.perf, P.initPerf), parts = (c?.parts || []).filter((p) => p && p.on !== false);
    if (parts.length > P.PARTS) r.dropped.push(`${parts.length - P.PARTS} part(s) beyond ${P.PARTS}`);
    if (parts.length) for (let p = 0; p < P.PARTS; p++) if (p >= parts.length) P.setPartPatch(d, p, { patch: -1 });
    parts.slice(0, P.PARTS).forEach((x, p) => {
      const a = P.partAt(p), put = (at, v, lo, hi) => { if (num(v)) d[a + at] = clamp(v, lo, hi) & 255; };
      if (P.partPatch(d, p).patch < 0) P.setPartPatch(d, p, { bank: 0, patch: p });
      put(2, 99 * x.level, 0, 99); put(9, x.transpose, -24, 24); put(10, x.fine, -49, 49); put(5, x.low, 0, 127); put(6, x.high, 0, 127); put(7, x.velLow, 1, 127); put(8, x.velHigh, 1, 127);
    });
    if (parts.length) { r.mapped.push('Parts: level, transpose, detune, key and velocity zones'); r.approximated.push('Patches left to choose (another instrument\'s numbers do not apply)'); }
    if (parts.some((p) => num(p.pan) && p.pan !== 0)) r.dropped.push('Pan of the parts (set it with FX Bus)');
    if (c?.effects) effectsInto(d, P.FX_AT, c.effects, r);
    return { data: d, report: tidy(r) };
  }
  const setupSize = P.setupSize(u);
  function setupToCommon(d) {
    const parts = list(16, (i) => { const a = P.setupPart(i); return { on: !!d[a], channel: i, bank: u.banks[d[a + 1]]?.[0], program: d[a + 2], level: d[a + 3] / 127 }; });
    return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', parts, effects: effectsOf(d, 1), extra: { ...own('setup', d.slice(0, SIZE.setup)), ...(u.sr ? { srSetup: toBase64(d) } : {}) } };
  }
  function setupFromCommon(c, base) {
    const r = emptyReport(), sr = whole(c, 'srSetup', setupSize), mine = whole(c, 'setup', SIZE.setup);
    const d = started(base, setupSize, () => P.initSetup(u));
    if (mine) {
      d.set(u.sr && sr ? sr : mine);
      for (let i = 0; i < 16; i++) { const a = P.setupPart(i); if (d[a]) d[a + 1] = bankFor(d[a + 1], r, `Channel ${i + 1}`); else d[a + 1] = Math.min(d[a + 1], u.banks.length - 1); }
      r.mapped.push('The whole multiset (the same family)');
      return { data: d, report: tidy(r) };
    }
    const parts = (c?.parts || []).filter((p) => p && p.on !== false), used = new Set();
    if (parts.length) for (let i = 0; i < 16; i++) d[P.setupPart(i)] = 0;
    parts.forEach((x, i) => {
      const ch = Number.isInteger(x.channel) && !used.has(x.channel & 15) && x.channel >= 0 && x.channel < 16 ? x.channel : list(16, (k) => k).find((k) => !used.has(k));
      if (ch === undefined) { r.dropped.push(`Part ${i + 1} (16 channels at most)`); return; }
      if (Number.isInteger(x.channel) && ch !== x.channel) r.approximated.push(`Part ${i + 1} → channel ${ch + 1} (one performance a channel)`);
      used.add(ch); d[P.setupPart(ch)] = 1; if (num(x.level)) d[P.setupPart(ch) + 3] = clamp(127 * x.level, 0, 127);
    });
    if (parts.length) { r.mapped.push('Parts: channel, level'); r.approximated.push('Performances left to choose (another instrument\'s numbers do not apply)'); }
    if (c?.effects) effectsInto(d, 1, c.effects, r);
    return { data: d, report: tidy(r) };
  }

  // ---------------------------------------------------------------- wave sequence: only this family has them in this form
  const seqToCommon = (d) => ({ model: COMMON_MODEL, kind: 'wave-sequence', steps: Q.stepsOf(d).map((s) => ({ wave: `rom:${P.waveText(u, s.wave & 0x3fff)}`, coarse: s.semi, fine: s.fine, level: u99(s.level), duration: s.dur, crossfade: s.xf })), extra: own('seq', d) });
  function seqFromCommon(c, base) {
    const r = emptyReport(), mine = whole(c, 'seq', Q.SEQ_SIZE), d = mine ?? started(base, Q.SEQ_SIZE, () => Q.initSeq());
    const names = WAVES.slice(0, waves);
    if (mine) {
      const steps = Q.stepsOf(d);
      steps.forEach((s, i) => { const n = (s.wave & 0x3fff) - P.FIRST_WAVE; if (n < waves) return; const near = Math.max(0, nearestName(WAVES[n] ?? '', names)); r.approximated.push(`Step ${i + 1} wave ${WAVES[n] ?? n + P.FIRST_WAVE} → ${names[near]}`); s.wave = (s.wave & 0xc000) | (P.FIRST_WAVE + near); });
      r.mapped.push('The whole wave sequence (the same family)');
      return { data: Q.settle(Q.withSteps(d, steps)), report: tidy(r) };
    }
    if (c?.kind !== 'wave-sequence' || !c.steps?.length) { r.dropped.push('Nothing here is a wave sequence'); return { data: d, report: tidy(r) }; }
    const steps = c.steps.slice(0, Q.MAX_STEPS).map((s) => ({ ...Q.NEW_STEP, wave: Q.ROM_WAVE | (P.FIRST_WAVE + Math.max(0, nearestName(String(s.wave ?? '').replace(/^rom:/, ''), names))), semi: clamp(s.coarse ?? 0, -24, 24), fine: clamp(s.fine ?? 0, -99, 99), level: clamp(99 * (s.level ?? 1), 0, 99), dur: clamp(s.duration ?? 24, 1, Q.MAX_DURATION), xf: clamp(s.crossfade ?? 0, 0, Q.MAX_FADE) }));
    r.mapped.push(`${steps.length} steps`);
    return { data: Q.settle(Q.withSteps(d, steps)), report: tidy(r) };
  }
  return { patchToCommon, patchFromCommon, perfToCommon, perfFromCommon, setupToCommon, setupFromCommon, seqToCommon, seqFromCommon };
}
