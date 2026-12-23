// Kawai K5 / K5m sounds <-> the shared model of the Head Library (core/mainlib/common.js).
//
// Single: its two sources become two oscillators. A source has no wave but 63 harmonic levels: they go along as
// `harmonics`, with the nearest plain wave as its name; a plain wave from elsewhere is written as its harmonics. Filter,
// amplifier, pitch envelope and LFO come from the first source heard. The DHG envelopes, the formant filter and the
// modulation without a counterpart stay in the bytes, which every sound carries (family "kawai-k5") and gets back whole.
// Multi: its fifteen sections; the singles they play only mean something on a K5.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, hashBytes, tidy } from './translate-helpers.js';
import { SECTIONS, HARMONICS, nameOf, setName, isFull } from './kawai-k5-params.js';

const FAMILY = 'kawai-k5';
const SERIES = { saw: (h) => 1 / h, square: (h) => (h % 2 ? 1 / h : 0), triangle: (h) => (h % 2 ? 1 / (h * h) : 0), sine: (h) => (h === 1 ? 1 : 0) };
const NEAR = { supersaw: 'saw', 'double-saw': 'saw', ramp: 'saw', juno: 'saw', 'hq-saw': 'saw', 'la-saw': 'saw', feedback: 'saw', xmod: 'saw', 'hq-square': 'square', 'la-square': 'square', pulse: 'square', 'triangle-mod': 'triangle' };
const SHAPES = ['', 'triangle', 'triangle', 'square', 'square', 'saw', 'saw-down'];
const SHAPE_FROM = { triangle: 1, sine: 1, 'triangle-mod': 1, square: 3, pulse: 3, saw: 5, 'saw-up': 5, 'saw-down': 6 };

/** The plain wave whose harmonics are nearest to these amplitudes. */
function nearest(list) {
  const len = Math.hypot(...list.map(([, a]) => a)) || 1;
  let best = 'saw', most = -1;
  for (const [id, f] of Object.entries(SERIES)) {
    const own = Math.hypot(...list.map(([h]) => f(h)));
    const like = list.reduce((a, [h, x]) => a + x * f(h), 0) / len / own;
    if (like > most + 1e-9) [best, most] = [id, like];
  }
  return best;
}

export function k5Translator({ P, INIT, slotText, levelFor, partials }) {
  const maps = Object.fromEntries(Object.entries(P).map(([k, l]) => [k, new Map(l.map((p) => [p.key, p]))]));
  const io = (object, d) => ({ get: (k) => readParam(d, maps[object].get(k)), set: (k, v) => writeParam(d, maps[object].get(k), Math.round(v)) });
  const extra = (key, d) => ({ family: FAMILY, model: 'kawai-k5', [key]: toBase64(d), match: hashBytes(key === 'single' ? d.subarray(8) : d.subarray(0, 165)) });
  function own(c, key, size, r) {
    if (c?.extra?.family !== FAMILY || !c.extra[key]) return null;
    const d = fromBase64(c.extra[key]);
    if (d.length !== size) return null;
    r.mapped.push(`all ${size} bytes (K5)`);
    return { data: Uint8Array.from(d), report: r };
  }

  // ---------------------------------------------------------------- single
  const env = (g, k, top) => { const L = (i) => (g(`${k}max`) === i ? 31 : g(`${k}l${i}`)); return { attack: 1 - g(`${k}r1`) / 31, decay: 1 - g(`${k}r2`) / 31, sustain: L(4) / 31, release: 1 - g(`${k}r${top}`) / 31 }; };
  function singleToCommon(d) {
    const { get } = io('single', d);
    const full = isFull(d), bal = get('bal') / 31;
    const osc = (full ? [2] : [0, 1]).map((s) => {
      const at = `s${s === 1 ? 2 : 1}`, all = partials(d, s).filter(([, a]) => a > 0), top = Math.max(0, ...all.map(([, a]) => a));
      const list = all.map(([h, a]) => [h, Math.round(a / (top || 1) * 1e4) / 1e4]);
      return { wave: nearest(list.length ? list : [[1, 1]]), harmonics: list, on: list.length > 0, coarse: get(`${at}key`) ? 0 : get(`${at}coarse`), fine: Math.round(get(`${at}fine`) * 50 / 31), level: s === 2 ? 1 : Math.min(1, 1 + (s ? bal : -bal)) };
    });
    const main = !full && !osc[0].on ? 's2' : 's1', g = (k) => get(main + k);
    const lfo = (v) => v / 31;
    return {
      model: COMMON_MODEL, kind: 'patch', name: nameOf('single')(d),
      voice: { mode: 'poly', portamento: { on: get('por') === 1, time: 1 - get('spd') / 63 }, bendUp: g('bend'), bendDown: g('bend') },
      osc,
      mix: { balance: bal },
      pitch: { lfo1: lfo(g('plfo')), envDepth: g('penv') / 24 },
      filter: { type: 'lpf', slope: 24, on: g('ddf') === 1, cutoff: g('ddf') ? g('cutoff') / 99 : 1, resonance: g('ddf') ? 1 - g('slope') / 31 : 0, envDepth: g('fenv') / 31 * g('cutmod') / 31, lfo1: g('flfo') / 31 * g('cutmod') / 31, env: env(g, 'f', 5) },
      amp: { level: get('vol') / 63, lfo1: lfo(g('alfo')), env: env(g, 'a', 5) },
      lfo: [{ wave: SHAPES[get('shape')] || 'triangle', rate: get('speed') / 99, fade: get('ldelay') / 31 }],
      velocity: { on: g('avel') !== 0 || g('fvel') !== 0, depths: { amp: g('avel') / 31, cutoff: g('fvel') / 31 } },
      extra: extra('single', d),
    };
  }

  function singleFromCommon(c, base) {
    const r = emptyReport();
    const same = own(c, 'single', 490, r);
    if (same) return same;
    const d = Uint8Array.from(base?.length === 490 ? base : INIT.single());
    const { set, get } = io('single', d);
    if (c.name) setName('single')(d, c.name);
    const both = (k, v) => { set(`s1${k}`, v); set(`s2${k}`, v); };
    const all = (c.osc || []).filter((o) => o && o.on !== false);
    if (!all.length) all.push({ wave: 'saw' });
    if (all.length > 2) r.dropped.push(`${all.length - 2} oscillator(s) beyond the two sources`);
    const pair = all.slice(0, 2);
    const wide = pair.length === 1 && (pair[0].harmonics || []).some(([h]) => h > HARMONICS);
    set('mode', wide ? 1 : 0);
    for (const s of [0, 1]) {
      const o = wide ? pair[0] : pair[s], k = `s${s + 1}`, name = `Source ${s + 1}`;
      let level = () => 0;
      if (o?.harmonics?.length) { const m = new Map(o.harmonics); level = (h) => m.get(h) ?? 0; r.mapped.push(`${name} harmonics`); } else if (o) {
        const w = String(o.wave || 'saw'), f = SERIES[w] ? w : NEAR[w];
        level = SERIES[f || 'saw'];
        if (f === w) r.mapped.push(`${name} ${f} as harmonics`); else r.approximated.push(`${name} wave ${w.replace(/^(rom|sample):/, '')} → ${f || 'saw'} harmonics`);
      }
      for (let h = 1; h <= HARMONICS; h++) set(`${k}h${h}`, levelFor(level(h + (wide && s ? 64 : 0))));
      if (o) {
        const coarse = typeof o.coarse === 'number' ? o.coarse : 0;
        if (Math.abs(coarse) > 48) r.approximated.push(`${name} ${coarse} semitones → ${Math.sign(coarse) * 48}`);
        set(`${k}coarse`, clamp(coarse, -48, 48)); set(`${k}fine`, clamp((o.fine ?? 0) * 31 / 50, -31, 31)); set(`${k}key`, 0);
        if (o.sync) r.dropped.push('Oscillator sync');
        if (o.pwmDepth) r.dropped.push('Pulse width modulation');
      }
    }
    const la = pair[0].level ?? 1, lb = pair[1]?.level ?? 1;
    set('bal', wide || !pair[1] ? 0 : clamp((c.mix?.balance ?? (lb - la) / Math.max(la, lb, 0.01)) * 31, -31, 31));
    if (c.mix?.ring) r.dropped.push('Ring modulation');
    if (c.mix?.noise) r.dropped.push('Noise');
    // the sum of the harmonics' own envelopes would shape the sound a second time: they stay open
    for (const s of ['s1', 's2']) for (let e = 1; e <= 4; e++) { set(`${s}act${e}`, 1); set(`${s}eff${e}`, 0); set(`${s}max${e}`, 1); set(`${s}hr${e}1`, 31); for (let i = 2; i <= 6; i++) { set(`${s}hr${e}${i}`, 31); set(`${s}hl${e}${i}`, 31); } }
    const adsr = (k, count, e) => {
      if (!e) return;
      const time = (x, def) => clamp(31 - (x ?? def) * 31, 0, 31), hold = clamp((e.sustain ?? 1) * 31, 0, 31);
      both(`${k}max`, 1); both(`${k}r1`, time(e.attack, 0)); both(`${k}r2`, time(e.decay, 0.5));
      for (let i = 2; i <= 4; i++) both(`${k}l${i}`, hold);
      both(`${k}r3`, 31); both(`${k}r4`, 31); both(`${k}r5`, time(e.release, 0.2)); both(`${k}l5`, 0); both(`${k}l6`, 0);
      for (let i = 6; i <= count; i++) both(`${k}r${i}`, 31);
    };
    const f = c.filter;
    both('ddf', f && f.on !== false && (!f.type || f.type === 'lpf') ? 1 : 0);
    if (f && f.on !== false && (!f.type || f.type === 'lpf')) {
      if (typeof f.cutoff === 'number') both('cutoff', f.cutoff * 99);
      if (typeof f.resonance === 'number') both('slope', 31 - f.resonance * 31);
      both('fmod', 1); both('cutmod', 31); both('slopemod', 0);
      both('fenv', clamp((f.envDepth ?? 0) * 31, -31, 31)); both('flfo', Math.abs(f.lfo1 ?? 0) * 31);
      adsr('f', 6, f.env);
      r.approximated.push('Filter → DDF (resonance as SLOPE)');
    } else if (f && f.on !== false) r.dropped.push(`Filter ${f.type}`);
    const a = c.amp || {};
    both('dda', 1);
    if (typeof a.level === 'number') set('vol', a.level * 63);
    both('alfo', Math.abs(a.lfo1 ?? 0) * 31);
    if (a.env) { adsr('a', 7, a.env); r.mapped.push('Amplifier envelope'); }
    const p = c.pitch || {};
    both('plfo', Math.abs(p.lfo1 ?? 0) * 31);
    both('penv', 0);
    if (p.envDepth) r.dropped.push('Pitch envelope');
    const l = c.lfo?.[0];
    if (l) {
      if (l.wave && !SHAPE_FROM[l.wave]) r.approximated.push(`LFO 1 ${l.wave} → Triangle`);
      set('shape', SHAPE_FROM[l.wave] ?? 1); if (typeof l.rate === 'number') set('speed', l.rate * 99); if (typeof l.fade === 'number') set('ldelay', l.fade * 31);
      r.mapped.push('LFO 1');
    }
    if (p.lfo2 || f?.lfo2 || a.lfo2) r.dropped.push('LFO 2');
    const v = c.velocity;
    if (v) { const on = v.on !== false; both('avel', on ? clamp((v.depths?.amp ?? 0) * 31, -31, 31) : 0); both('fvel', on ? clamp((v.depths?.cutoff ?? v.depths?.filter ?? 0) * 31, -31, 31) : 0); r.mapped.push('Velocity'); }
    const o = c.voice || {};
    if (o.bendUp !== undefined || o.bendDown !== undefined) { both('bend', clamp(Math.max(o.bendUp ?? 0, o.bendDown ?? 0), 0, 24)); r.mapped.push('Pitch bend range'); if ((o.bendUp ?? 0) !== (o.bendDown ?? 0)) r.approximated.push('Bend up and down → one range'); }
    if (o.portamento) { set('por', o.portamento.on ? 1 : 0); if (typeof o.portamento.time === 'number') set('spd', 63 - o.portamento.time * 63); r.mapped.push('Portamento'); }
    if (o.mode && o.mode !== 'poly') r.dropped.push(`${o.mode} mode (the K5 is always polyphonic)`);
    if (Object.values(c.effects || {}).some((x) => x && typeof x === 'object' && x.type && (x.level ?? 1) > 0)) r.dropped.push('Effects (the K5 has none)');
    if (get('mode') && !wide) set('mode', 0);
    return { data: d, report: tidy(r) };
  }

  // ---------------------------------------------------------------- multi
  function multiToCommon(d) {
    const { get } = io('multi', d);
    const parts = Array.from({ length: SECTIONS }, (_, n) => {
      const g = (k) => get(`p${n + 1}${k}`);
      return { on: g('poly') !== 0, channel: g('ch'), program: g('single'), bank: 'internal', name: slotText(0, g('single')), low: g('lo'), high: g('hi'), level: g('lvl') / 63, transpose: g('trns'), fine: Math.round(g('tune') * 50 / 31) };
    });
    return { model: COMMON_MODEL, kind: 'performance', name: nameOf('multi')(d), keyMode: 'multi', parts, extra: extra('multi', d) };
  }
  function multiFromCommon(c, base) {
    const r = emptyReport();
    const same = own(c, 'multi', 174, r);
    if (same) return same;
    const d = Uint8Array.from(base?.length === 174 ? base : INIT.multi());
    const { set } = io('multi', d);
    if (c.name) setName('multi')(d, c.name);
    const parts = (c.parts || []).filter((p) => p && p.on !== false);
    if (parts.length > SECTIONS) r.dropped.push(`${parts.length - SECTIONS} part(s) beyond the fifteen sections`);
    for (let n = 0; n < SECTIONS; n++) {
      const p = parts[n], s = (k, v) => set(`p${n + 1}${k}`, v);
      if (!p) { if (parts.length) s('poly', 0); continue; } // no notes: the section is silent
      s('poly', 0xff);
      if (Number.isInteger(p.channel) && p.channel >= 0 && p.channel < 16) s('ch', p.channel);
      const lo = clamp(p.low ?? 0, 0, 127), hi = clamp(p.high ?? 127, 0, 127);
      s('lo', Math.min(lo, hi)); s('hi', Math.max(lo, hi));
      if (typeof p.level === 'number') s('lvl', clamp(p.level * 63, 0, 63));
      if (typeof p.transpose === 'number') s('trns', clamp(p.transpose, -48, 48));
      if (typeof p.fine === 'number') s('tune', clamp(p.fine * 31 / 50, -31, 31));
      if (typeof p.pan === 'number' && p.pan) r.dropped.push('Part pans (a section has an output, no pan)');
    }
    if (parts.length) { r.mapped.push('Sections: channel, zone, level, transpose, tune'); r.approximated.push('Singles left to choose (another instrument\'s program numbers do not apply)'); }
    return { data: d, report: tidy(r) };
  }
  return { singleToCommon, singleFromCommon, multiToCommon, multiFromCommon };
}
