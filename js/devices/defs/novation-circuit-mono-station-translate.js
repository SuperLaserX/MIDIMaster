// Novation Circuit Mono Station sound <-> the shared synth model (core/mainlib/common.js). A sound comes back exactly from `extra`.

import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp } from './translate-helpers.js';

const FAMILY = 'novation-circuit-mono-station', WAVE = ['sine', 'triangle', 'saw', 'square'], LFO = ['triangle', 'saw', 'square', 'sample-hold'], TYPE = ['lpf', 'bpf', 'hpf'];
const num = (v) => typeof v === 'number' && Number.isFinite(v), lim = (v) => Math.max(-1, Math.min(1, v));
const u8 = (v) => v / 255, wide = (v) => lim((v - 128) / 127), toWide = (x) => 128 + Math.round(lim(x) * 127);

export function monoTranslator(T, initSound) {
  function toCommon(d) {
    const g = (k) => T.get(d, k), osc = [1, 2].map((i) => {
      const w = WAVE[g(`osc${i}.wave`)] ?? 'saw', cents = (g(`osc${i}.coarse`) - 128) * (1200 / 127) + (g(`osc${i}.range`) - 1) * 1200 + (g(`osc${i}.fine`) - 100), semi = Math.round(cents / 100);
      return { on: g(`mix.osc${i}`) > 0, wave: w, coarse: semi, fine: Math.round(cents - semi * 100), level: u8(g(`mix.osc${i}`)), ...(w === 'square' ? { pulseWidth: 1 - Math.min(1, Math.abs(bipolar(g(`osc${i}.width`)))), pwmDepth: Math.abs(bipolar(g(`lfo.${i === 1 ? 1 : 3}`))) } : {}), ...(i === 2 ? { sync: g('osc.sync') > 0 } : {}) };
    });
    if (g('mix.sub')) osc.push({ on: true, wave: 'square', sub: true, coarse: osc[0].coarse - 12, fine: osc[0].fine, level: u8(g('mix.sub')) });
    if (g('mix.noise')) osc.push({ on: true, wave: 'noise', level: u8(g('mix.noise')) });
    const [l1, l2] = [osc[0].level, osc[1].level], env = Object.fromEntries(['attack', 'decay', 'sustain', 'release'].map((k) => [k, unit(g(`env.${k}`))])), vel = { level: bipolar(g('vel.4')), cutoff: bipolar(g('vel.5')) };
    return {
      model: COMMON_MODEL, kind: 'patch', name: '',
      voice: { mode: 'mono', portamento: { on: g('osc1.glide') > 0, time: unit(g('osc1.glide')) } },
      osc, mix: { balance: l1 + l2 ? (l2 - l1) / (l1 + l2) : 0, ring: g('mix.ring') > 0, crossMod: 0 },
      pitch: { lfo1: wide(g('lfo.0')), lfo2: 0, envDepth: wide(g('env.0')), env: { attack: env.attack, decay: env.decay } },
      filter: { type: TYPE[g('flt.shape')] ?? 'lpf', slope: g('flt.slope') ? 24 : 12, cutoff: u8(g('flt.freq')), resonance: unit(g('flt.reso')), keyTrack: [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1][g('flt.track')], envDepth: wide(g('env.5')), lfo1: wide(g('lfo.5')), lfo2: 0, env },
      amp: { level: unit(g('mix.master')), env, lfo1: bipolar(g('lfo.4')), pan: 'off' },
      lfo: [{ wave: LFO[g('lfo.wave')] ?? null, rate: u8(g('lfo.rate')), fade: 0 }],
      effects: g('dist.level') ? { distortion: { type: 'distortion', level: unit(g('dist.level')) } } : {},
      velocity: { on: vel.level !== 0 || vel.cutoff !== 0, depths: vel },
      extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.program) {
      const d = Uint8Array.from(base);
      d.set(fromBase64(c.extra.program).subarray(0, d.length));
      r.mapped.push('the whole sound (the same instrument)');
      return { data: d, report: r };
    }
    const d = initSound(), set = (k, v, what) => { if (num(v)) { T.set(d, k, v); if (what) r.mapped.push(what); } };
    const U = (k, v, what) => { if (num(v)) set(k, fromUnit(v), what); }, B = (k, v, what) => { if (num(v)) set(k, fromBipolar(v), what); }, L = (k, v, what) => { if (num(v)) set(k, clamp(v * 255, 0, 255), what); }, W = (k, v, what) => { if (num(v) && v) set(k, toWide(v), what); };
    const all = (c.osc || []).filter((o) => o && o.on !== false), noise = all.find((o) => o.wave === 'noise'), sub = all.find((o) => o.sub), oscs = all.filter((o) => o.wave !== 'noise' && o !== sub);
    if (all.length) {
      const bal = num(c.mix?.balance) ? c.mix.balance : 0;
      for (const i of [1, 2]) {
        const o = oscs[i - 1], what = `Oscillator ${i}`;
        if (!o) { set(`mix.osc${i}`, 0); continue; }
        const want = o.wave === 'pulse' ? 'square' : o.wave === 'triangle-mod' ? 'triangle' : WAVE.includes(o.wave) ? o.wave : 'saw';
        set(`osc${i}.wave`, WAVE.indexOf(want), `${what} wave`); if (o.wave && want !== o.wave && o.wave !== 'pulse') r.approximated.push(`${what} wave ${o.wave} → ${want}`);
        const semi = o.coarse === 'wide+' ? 24 : o.coarse === 'wide-' ? -24 : o.coarse ?? 0, cents = semi * 100 + (o.fine || 0);
        const oct = clamp(Math.trunc((cents + 100 * Math.sign(cents)) / 1200), -1, 2), rest = cents - oct * 1200, step = clamp(rest / (1200 / 127), -128, 127), fine = Math.round(rest - step * (1200 / 127));
        set(`osc${i}.range`, 1 + oct); set(`osc${i}.coarse`, 128 + step, `${what} pitch`); set(`osc${i}.fine`, 100 + clamp(fine, -100, 100)); if (Math.abs(fine) > 100) r.approximated.push(`${what} pitch: out of range`);
        L(`mix.osc${i}`, num(o.level) ? o.level : Math.min(1, i === 1 ? 1 - bal : 1 + bal), `${what} level`);
        if (want === 'square') { if (num(o.pulseWidth)) B(`osc${i}.width`, 1 - o.pulseWidth, `${what} pulse width`); if (o.pwmDepth) B(`lfo.${i === 1 ? 1 : 3}`, o.pwmDepth, `${what} PWM from the LFO`); }
      }
      if (oscs.length > 2) r.dropped.push(`${oscs.length - 2} oscillator(s) beyond two`);
      if (sub) L('mix.sub', sub.level ?? 1, 'Sub oscillator level');
      L('mix.noise', noise ? noise.level ?? 1 : 0, noise ? 'Noise level' : null);
      if (oscs.some((o) => o.sync)) set('osc.sync', 1, 'Oscillator sync');
      if (c.mix?.ring) set('mix.ring', 200, 'Ring modulator');
      if (c.mix?.crossMod) r.dropped.push('Cross modulation');
    }
    const v = c.voice || {}, f = c.filter || {}, p = c.pitch || {}, a = c.amp || {}, x = (c.lfo || [])[0];
    if (v.mode === 'poly' || v.mode === 'unison') r.approximated.push('Poly → one voice');
    if (v.portamento) for (const i of [1, 2]) set(`osc${i}.glide`, v.portamento.on === false ? 0 : Math.max(1, fromUnit(v.portamento.time ?? 0)), 'Glide');
    if (f.type) { const t = TYPE.indexOf(f.type); set('flt.shape', Math.max(0, t), 'Filter shape'); if (t < 0) r.approximated.push(`Filter ${f.type} → low pass`); }
    if (num(f.slope)) { set('flt.slope', f.slope > 15 ? 1 : 0, 'Filter slope'); if (f.slope !== 12 && f.slope !== 24) r.approximated.push(`${f.slope} dB slope → ${f.slope > 15 ? 24 : 12} dB`); }
    L('flt.freq', f.cutoff, 'Cutoff'); U('flt.reso', f.resonance, 'Resonance'); if (num(f.keyTrack)) set('flt.track', clamp(Math.max(0, f.keyTrack) * 7, 0, 7), 'Filter key tracking');
    W('env.5', f.envDepth, 'Envelope to filter'); W('lfo.5', f.lfo1, 'LFO to filter'); W('lfo.0', p.lfo1, 'LFO to pitch'); W('lfo.2', p.lfo1); W('env.0', p.envDepth, 'Envelope to pitch'); W('env.2', p.envDepth); if (a.lfo1) B('lfo.4', a.lfo1, 'LFO to amp');
    const e = a.env || f.env;
    if (e) for (const k of ['attack', 'decay', 'sustain', 'release']) U(`env.${k}`, e[k], 'Envelope');
    if (f.env && a.env && f.envDepth) r.approximated.push('Filter envelope → the amp envelope (there is one)');
    if (x) { if (x.wave) { const i = LFO.indexOf(x.wave); set('lfo.wave', Math.max(0, i), 'LFO wave'); if (i < 0) r.approximated.push(`LFO ${x.wave} → triangle`); } if (num(x.rate)) { L('lfo.rate', x.rate, 'LFO rate'); set('lfo.clock', 0); } if (x.fade) r.dropped.push('LFO fade in'); }
    if (f.lfo2 || p.lfo2) r.dropped.push('LFO 2 (there is one LFO)');
    if (c.velocity?.depths && c.velocity.on !== false) { B('vel.4', c.velocity.depths.level, 'Velocity to amp'); B('vel.5', c.velocity.depths.cutoff, 'Velocity to filter'); }
    if (num(a.level)) U('mix.master', a.level * 0.8, 'Level');
    if (a.pan && a.pan !== 'off') r.dropped.push('Pan');
    if (c.name) r.dropped.push('The name (the unit has none)');
    const { distortion: ds, ...others } = c.effects || {};
    if (ds?.level) U('dist.level', ds.level, 'Distortion');
    for (const [k, y] of Object.entries(others)) if (y && (y.level ?? 0) > 0) r.dropped.push(`Effect ${y.type || k}`);
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}
