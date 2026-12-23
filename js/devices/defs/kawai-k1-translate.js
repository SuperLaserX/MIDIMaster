// Kawai K1 family sounds <-> the shared model of the Head Library (core/mainlib/common.js).
//
// Single: two or four sources become oscillators, each with its wave, pitch and level; the envelope of the first source
// heard is the amplifier's, the vibrato LFO 1 (pitch), the auto bend the pitch envelope. The K1 has no filter: a sound
// from elsewhere gets a saw or square wave as bright as its filter lets through.
// Multi: eight sections (channel, zone, velocity, level, tuning); the singles they play only mean something on a K1.
// A sound carries its bytes (family "kawai-k1") and comes back whole on every model of the family.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import { WAVES } from './kawai-k1-data.js';

const FAMILY = 'kawai-k1';
const SHAPES = ['triangle', 'saw', 'square', 'random'];
const SHAPE_FROM = { triangle: 0, sine: 0, 'triangle-mod': 0, saw: 1, 'saw-up': 1, 'saw-down': 1, square: 2, pulse: 2, random: 3, 'sample-hold': 3, 'sample-glide': 3, noise: 3 };
const at = (name) => WAVES.indexOf(name);
const SYNTH = { saw: 'SAW 19', square: 'SQUARE 5', triangle: 'TRIANGLE', sine: 'SIN 1st', noise: 'WHITE NOISE LOOP' };
const FEATURE = new Map(Object.entries(SYNTH).map(([f, n]) => [n, f]));
const NEAR = { supersaw: 'saw', 'double-saw': 'saw', ramp: 'saw', juno: 'saw', 'hq-saw': 'saw', feedback: 'saw', xmod: 'saw', 'triangle-mod': 'triangle', pulse: 'square' };
// from dull to bright, by the spectra of Kawai's wave list
const BRIGHT = { saw: ['SAW 2', 'SAW 4', 'SAW 6', 'SAW 8', 'SAW 12', 'SAW 16', 'SAW 19'], square: ['SQUARE 1', 'SQUARE 2', 'SQUARE 3', 'SQUARE 4', 'SQUARE 5'] };
const half = (v) => (v - 50) / 50;
const pct = (x) => clamp(x * 100, 0, 100);

export function k1Translator({ id, P, init, slotText }) {
  const maps = Object.fromEntries(Object.entries(P).map(([k, l]) => [k, new Map(l.map((p) => [p.key, p]))]));
  const io = (object, d) => ({ get: (k) => readParam(d, maps[object].get(k)), set: (k, v) => writeParam(d, maps[object].get(k), Math.round(v)) });
  const clean = (name) => [...String(name ?? '')].filter((c) => c >= ' ' && c <= '~').join('').slice(0, 10);
  const named = (d, name) => { if (clean(name)) { const s = clean(name).padEnd(10); for (let i = 0; i < 10; i++) d[i] = s.charCodeAt(i); } };
  const nameOf = (d) => String.fromCharCode(...d.subarray(0, 10)).trimEnd();
  const extra = (key, d) => ({ family: FAMILY, model: id, [key]: toBase64(d), match: hashBytes(d.subarray(10)) });
  function own(c, key, size, r) {
    if (c?.extra?.family !== FAMILY || !c.extra[key]) return null;
    const d = fromBase64(c.extra[key]);
    if (d.length !== size) return null;
    r.mapped.push(`all ${size} bytes (K1 family)`);
    return { data: Uint8Array.from(d), report: r };
  }

  // ---------------------------------------------------------------- single
  function waveFor(id0, what, cutoff, r) {
    const w = String(id0 || 'saw');
    const rom = /^(rom|sample):(.*)$/.exec(w);
    if (rom) {
      const i = nearestName(rom[2], WAVES);
      if (i >= 0) { if (WAVES[i] !== rom[2]) r.approximated.push(`${what} wave ${rom[2]} → ${WAVES[i]}`); else r.mapped.push(`${what} wave`); return i; }
      r.approximated.push(`${what} wave ${rom[2]} → SAW 19 (no wave of that name)`);
      return at('SAW 19');
    }
    const f = SYNTH[w] ? w : NEAR[w] || 'saw';
    if (f !== w) r.approximated.push(`${what} wave ${w} → ${f}`); else r.mapped.push(`${what} wave`);
    const ladder = BRIGHT[f];
    if (!ladder || cutoff === null) return at(SYNTH[f]);
    return at(ladder[clamp(Math.round(cutoff * (ladder.length - 1)), 0, ladder.length - 1)]);
  }

  function singleToCommon(d) {
    const { get } = io('single', d);
    const used = get('c0e') ? [0, 1, 2, 3] : [0, 1];
    const osc = used.map((s) => {
      const track = get(`s${s + 1}_1f`) === 1;
      const n = get(`s${s + 1}_23`);
      return { wave: FEATURE.get(WAVES[n]) || `rom:${WAVES[n]}`, on: get(`mute${s}`) === 0, coarse: track ? clamp(d[0x1b + s], 60, 108) - 84 : 0, fine: get(`s${s + 1}_1e`) - 50, level: get(`s${s + 1}_29`) / 100 };
    });
    const first = used.find((s) => osc[s].on && osc[s].level > 0) ?? 0;
    const S = (k) => get(`s${first + 1}_${k}`);
    const vibrato = used.some((s) => osc[s].on && get(`s${s + 1}_20`));
    const range = get('c19');
    return {
      model: COMMON_MODEL, kind: 'patch', name: nameOf(d),
      voice: { mode: get('c1b') === 2 ? 'mono' : 'poly', bendUp: range, bendDown: range },
      osc,
      mix: { ring: get('c24') ? 1 : 0 },
      pitch: { lfo1: vibrato ? half(get('c0f')) : 0 },
      amp: { level: get('c03') / 99, env: { attack: S('2b') / 100, decay: S('2c') / 100, sustain: S('2d') / 100, release: S('2e') / 100 } },
      lfo: [{ wave: SHAPES[get('c11')], rate: get('c10') / 100, fade: get('c15') / 100 }],
      velocity: { on: S('30') !== 50, depths: { amp: half(S('30')) } },
      extra: extra('single', d),
    };
  }

  function singleFromCommon(c, base) {
    const r = emptyReport();
    const same = own(c, 'single', 87, r);
    if (same) return same;
    const d = Uint8Array.from(base?.length === 87 ? base : init.single());
    const { set } = io('single', d);
    named(d, c.name);
    const all = (c.osc || []).filter((o) => o && o.on !== false);
    if (!all.length) all.push({ wave: 'saw' });
    if (all.length > 4) r.dropped.push(`${all.length - 4} oscillator(s) beyond the four sources`);
    set('c0e', all.length > 2 ? 1 : 0);
    r.mapped.push(all.length > 2 ? 'Four sources' : 'Two sources');
    const f = c.filter;
    const cutoff = f && (!f.type || f.type === 'lpf') ? clamp((f.cutoff ?? 1) + (f.envDepth ?? 0) * (f.env?.sustain ?? 1) * 0.5, 0, 1) : null;
    if (f) (cutoff === null ? r.dropped : r.approximated).push(cutoff === null ? `Filter ${f.type} (the K1 has none)` : 'Filter → how bright the saw and square waves are (the K1 has none)');
    const a = c.amp || {};
    const vel = c.velocity?.depths || {};
    for (let s = 0; s < 4; s++) {
      const o = all[s];
      const k = (n) => `s${s + 1}_${n}`;
      set(`mute${s}`, o ? 0 : 1);
      if (!o) { set(k('29'), 0); continue; }
      const what = `Source ${s + 1}`;
      set(k('23'), waveFor(o.wave, what, cutoff, r));
      set(k('1f'), 1);
      const coarse = typeof o.coarse === 'number' ? o.coarse : 0;
      if (o.coarse && typeof o.coarse !== 'number') r.approximated.push(`${what} range ${o.coarse} → 0`);
      if (Math.abs(coarse) > 24) r.approximated.push(`${what} ${coarse} semitones → ±24`);
      d[0x1b + s] = clamp(Math.round(coarse), -24, 24) + 84;
      set(k('1e'), clamp(o.fine ?? 0, -50, 50) + 50);
      if (o.sync) r.dropped.push('Oscillator sync');
      const balance = all.length === 2 ? c.mix?.balance ?? 0 : 0;
      set(k('29'), pct((o.level ?? 1) * (s === 0 ? Math.min(1, 1 - balance) : Math.min(1, 1 + balance))));
      if (a.env) for (const [n, x] of [['2b', a.env.attack], ['2c', a.env.decay], ['2d', a.env.sustain], ['2e', a.env.release]]) if (x !== undefined) set(k(n), pct(x));
      if (typeof vel.amp === 'number') set(k('30'), clamp(vel.amp * 50, -50, 50) + 50);
      set(k('20'), c.pitch?.lfo1 ? 1 : 0);
    }
    if (a.env) r.mapped.push('Envelope (every source)');
    if (typeof a.level === 'number') { set('c03', clamp(a.level * 99, 0, 99)); r.mapped.push('Volume'); }
    const l = c.lfo?.[0];
    if (l) {
      if (l.wave && SHAPE_FROM[l.wave] === undefined) r.approximated.push(`LFO 1 ${l.wave} → TRI`);
      set('c11', SHAPE_FROM[l.wave] ?? 0);
      if (l.rate !== undefined) set('c10', pct(l.rate));
      if (l.fade !== undefined) set('c15', pct(l.fade));
      r.mapped.push('LFO 1 → vibrato');
    }
    set('c0f', clamp((c.pitch?.lfo1 ?? 0) * 50, -50, 50) + 50);
    if (c.lfo?.[1] && (c.pitch?.lfo2 || f?.lfo2 || a.lfo2)) r.dropped.push('LFO 2');
    if (f?.lfo1 || a.lfo1) r.dropped.push('LFO 1 to filter or level');
    if (c.pitch?.envDepth) r.dropped.push('Pitch envelope');
    set('c24', c.mix?.ring ? 1 : 0);
    if (c.mix?.ring) r.mapped.push('Ring modulation → AM of sources 1 and 2');
    if (c.mix?.crossMod) r.dropped.push('Cross modulation');
    const v = c.voice || {};
    if (v.bendUp !== undefined || v.bendDown !== undefined) { set('c19', clamp(Math.max(v.bendUp ?? 0, v.bendDown ?? 0), 0, 12)); r.mapped.push('Pitch bend range'); if ((v.bendUp ?? 0) !== (v.bendDown ?? 0)) r.approximated.push('Bend up and down → one range'); }
    if (v.mode) { set('c1b', v.mode === 'poly' ? 0 : 2); if (v.mode === 'unison') r.approximated.push('Unison → SOLO'); }
    if (v.portamento?.on) r.dropped.push('Portamento');
    const fx = Object.values(c.effects || {}).filter((e) => e && e.type && (e.level ?? 1) > 0);
    if (fx.length) r.dropped.push('Effects (the K1 has none)');
    return { data: d, report: tidy(r) };
  }

  // ---------------------------------------------------------------- multi
  function multiToCommon(d) {
    const { get } = io('multi', d);
    const parts = Array.from({ length: 8 }, (_, n) => {
      const g = (k) => get(`p${n + 1}${k}`);
      return { on: g('poly') !== 1, channel: g('ch'), program: g('single'), bank: 'internal', name: slotText(0, g('single')), low: g('lo'), high: g('hi'), level: g('level') / 100, transpose: g('trans') - 24, fine: g('tune') - 50 };
    });
    return { model: COMMON_MODEL, kind: 'performance', name: nameOf(d), keyMode: 'multi', parts, extra: extra('multi', d) };
  }
  function multiFromCommon(c, base) {
    const r = emptyReport();
    const same = own(c, 'multi', 75, r);
    if (same) return same;
    const d = Uint8Array.from(base?.length === 75 ? base : init.multi());
    const { set } = io('multi', d);
    named(d, c.name);
    const parts = (c.parts || []).filter((p) => p && p.on !== false);
    if (parts.length > 8) r.dropped.push(`${parts.length - 8} part(s) beyond the eight sections`);
    for (let n = 0; n < 8; n++) {
      const p = parts[n];
      const s = (k, v) => set(`p${n + 1}${k}`, v);
      if (!p) { if (parts.length) s('poly', 1); continue; } // no notes: the section is silent
      s('poly', 0);
      if (Number.isInteger(p.channel) && p.channel >= 0 && p.channel < 16) s('ch', p.channel);
      s('lo', clamp(p.low ?? 0, 0, 127)); s('hi', clamp(p.high ?? 127, 0, 127));
      if (typeof p.level === 'number') s('level', pct(p.level));
      if (typeof p.transpose === 'number') s('trans', clamp(p.transpose, -24, 24) + 24);
      if (typeof p.fine === 'number') s('tune', clamp(p.fine, -50, 50) + 50);
      if (typeof p.pan === 'number' && p.pan) r.dropped.push('Part pans (a section has an output, no pan)');
    }
    if (parts.length) { r.mapped.push('Sections: channel, zone, level, transpose, tune'); r.approximated.push('Singles left to choose (another instrument\'s program numbers do not apply)'); }
    return { data: d, report: tidy(r) };
  }

  return { singleToCommon, singleFromCommon, multiToCommon, multiFromCommon };
}
