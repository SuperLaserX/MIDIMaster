// UB-Xa patches <-> the shared synth model (core/mainlib/common.js). A patch comes back exactly from `extra`.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';

const TOP = 16383, MID = 8192, num = (v) => typeof v === 'number' && Number.isFinite(v), part = (v) => Math.max(0, Math.min(1, v)), side = (v) => Math.max(-1, Math.min(1, v));
const STAGES = ['attack', 'decay', 'sustain', 'release'], WAVES = ['square', 'saw', 'triangle'], LFOS = ['sine', 'saw', 'square', 'saw', 'sample-hold', 'triangle', 'sample-hold', 'sample-hold'];

export function ubxaTranslator({ id, T, nameOf, putName }) {
  const bit = (d, key, n) => (T.get(d, key) >> n) & 1, setBit = (d, key, n, on) => T.set(d, key, on ? T.get(d, key) | (1 << n) : T.get(d, key) & ~(1 << n));
  function toCommon(d) {
    const g = (k) => T.get(d, k), u = (k) => g(k) / TOP, env = (k) => Object.fromEntries(STAGES.map((x) => [x, u(`${k}.${x}`)])), to = (ch, n) => (bit(d, `ch${ch}.sends`, n) ? u(`ch${ch}.depth`) : 0), width = (n) => 0.5 * (1 - u(`osc${n}.pw`)), level2 = g('osc2.level');
    const osc = [1, 2].map((n) => ({ on: n === 1 ? !!bit(d, 'osc1.state', 0) : level2 !== 2, wave: WAVES[g(`osc${n}.shape`)], coarse: 0, fine: n === 2 ? Math.round(((g('osc2.detune') - MID) / MID) * 50) : 0, level: n === 2 && level2 === 0 ? 0.5 : 1, pulseWidth: width(n), pwmDepth: to(2, n - 1), ...(n === 2 ? { sync: !!bit(d, 'osc2.mode', 0) } : {}) }));
    if (g('flt.noise') > 0) osc.push({ on: true, wave: 'noise', coarse: 0, fine: 0, level: u('flt.noise') });
    return {
      model: COMMON_MODEL, kind: 'patch', name: nameOf(d), voice: { mode: g('voice.unison') ? 'unison' : 'poly', portamento: { on: g('voice.porta') > 0, time: u('voice.porta') } }, osc, mix: { balance: 0, ring: false },
      pitch: { lfo1: Math.max(to(1, 0), to(1, 1)), target: to(1, 0) ? 'osc1+2' : 'osc2' },
      filter: { type: 'lpf', slope: bit(d, 'flt.modes', 1) ? 24 : 12, cutoff: u('flt.cutoff'), resonance: u('flt.reso'), keyTrack: bit(d, 'flt.modes', 0), envDepth: u('flt.mod'), lfo1: to(1, 2), env: env('feg') },
      amp: { level: u('voice.volume'), lfo1: to(2, 2), env: env('aeg'), pan: 'off' }, lfo: [{ wave: LFOS[g('lfo.shape')], rate: u('lfo.rate'), fade: u('ch1.delay') }],
      extra: { family: id, model: id, program: toBase64(d), match: hashBytes(d) },
    };
  }
  function fromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.model === id && c.extra.program) { const d = Uint8Array.from(base); d.set(fromBase64(c.extra.program).subarray(0, d.length)); r.mapped.push('the whole patch (the same instrument)'); return { data: d, report: r }; }
    const d = T.init(), U = (k, v, what) => { if (num(v)) { T.set(d, k, part(v) * TOP); if (what) r.mapped.push(what); } }, env = (k, e, what) => { if (e) { for (const x of STAGES) U(`${k}.${x}`, e[x]); r.mapped.push(what); } };
    if (c.name) { putName(d, String(c.name).replace(/[^ -~]/g, '?')); r.mapped.push('Name'); if (String(c.name).length > 16) r.approximated.push('Name (16 characters)'); }
    const all = (c.osc || []).filter((o) => o && o.on !== false), noise = all.find((o) => o.wave === 'noise'); let oscs = all.filter((o) => o.wave !== 'noise');
    if (oscs.length > 2) { r.dropped.push(`${oscs.length - 2} oscillator(s) beyond two`); oscs = oscs.slice(0, 2); }
    setBit(d, 'osc1.state', 0, oscs.length > 0); T.set(d, 'osc2.level', 2);
    oscs.forEach((o, i) => {
      const n = i + 1, w = o.wave === 'pulse' ? 'square' : o.wave, hit = WAVES.indexOf(w), near = w === 'sine' ? 2 : 1; T.set(d, `osc${n}.shape`, hit < 0 ? near : hit); r.mapped.push(`Oscillator ${n} wave`); if (hit < 0) r.approximated.push(`Oscillator ${n} wave ${o.wave} → ${near === 2 ? 'triangle' : 'sawtooth'}`);
      if (num(o.pulseWidth) && hit === 0) U(`osc${n}.pw`, 1 - 2 * Math.min(o.pulseWidth, 1 - o.pulseWidth), `Oscillator ${n} pulse width`);
      if (o.pwmDepth) { setBit(d, 'ch2.sends', i, true); U('ch2.depth', Math.max(o.pwmDepth, T.get(d, 'ch2.depth') / TOP), `Oscillator ${n} PWM`); }
      if (o.coarse) r.dropped.push(`Oscillator ${n} tune: the manual gives no scale for it, set it by ear`);
      if (n === 2) { const l = num(o.level) ? o.level : 1; T.set(d, 'osc2.level', l <= 0 ? 2 : l < 0.71 ? 0 : 1); if (l > 0 && l !== 0.5 && l !== 1) r.approximated.push('Oscillator 2 level → Half or Full'); if (o.sync) { setBit(d, 'osc2.mode', 0, true); r.mapped.push('Sync'); } if (o.fine) { T.set(d, 'osc2.detune', MID + side(o.fine / 50) * (MID - 1)); r.mapped.push('Oscillator 2 detune'); if (Math.abs(o.fine) > 50) r.approximated.push('Oscillator 2 detune → 50 cents'); } } else if (o.fine) r.dropped.push('Oscillator 1 fine tune');
    });
    if (noise) U('flt.noise', num(noise.level) ? noise.level : 1, 'Noise');
    const v = c.voice || {}, f = c.filter || {}, a = c.amp || {}, p = c.pitch || {}, l = (c.lfo || [])[0];
    if (v.mode && v.mode !== 'poly') { T.set(d, 'voice.unison', 1); r.mapped.push('Unison'); if (v.mode !== 'unison') r.approximated.push(`Voice mode ${v.mode} → Unison with one voice`); }
    if (v.portamento?.on !== false && v.portamento?.time) U('voice.porta', v.portamento.time, 'Portamento');
    if (f.type && f.type !== 'lpf') r.approximated.push(`Filter ${f.type} → low pass`);
    if (num(f.slope)) { setBit(d, 'flt.modes', 1, f.slope >= 18); r.mapped.push('Filter poles'); if (f.slope !== 12 && f.slope !== 24) r.approximated.push(`${f.slope} dB slope → ${f.slope >= 18 ? 24 : 12} dB`); }
    U('flt.cutoff', f.cutoff, 'Filter frequency'); U('flt.reso', f.resonance, 'Resonance'); env('feg', f.env, 'Filter envelope'); env('aeg', a.env, 'Loudness envelope');
    if (num(f.envDepth)) { U('flt.mod', f.envDepth, 'Filter modulation'); if (f.envDepth < 0) r.dropped.push('Negative filter envelope'); }
    if (num(f.keyTrack)) { setBit(d, 'flt.modes', 0, f.keyTrack >= 0.5); r.mapped.push('Track'); if (f.keyTrack > 0 && f.keyTrack < 1) r.approximated.push('Filter key tracking → Off or On'); }
    U('voice.volume', a.level, 'Patch volume');
    if (l) { const at = l.wave === 'sample-hold' ? 4 : LFOS.indexOf(l.wave); T.set(d, 'lfo.shape', Math.max(0, at)); if (l.wave && at < 0) r.approximated.push(`LFO wave ${l.wave} → sine`); U('lfo.rate', l.rate, 'LFO rate'); U('ch1.delay', l.fade); }
    const depth = Math.max(Math.abs(p.lfo1 || 0), Math.abs(f.lfo1 || 0));
    if (depth) { U('ch1.depth', depth, 'LFO depth'); if (p.lfo1) for (const n of p.target === 'osc2' ? [1] : [0, 1]) setBit(d, 'ch1.sends', n, true); if (f.lfo1) setBit(d, 'ch1.sends', 2, true); if (p.lfo1 && f.lfo1 && p.lfo1 !== f.lfo1) r.approximated.push('LFO to pitch and filter → one depth'); }
    if (a.lfo1) { setBit(d, 'ch2.sends', 2, true); U('ch2.depth', Math.max(Math.abs(a.lfo1), T.get(d, 'ch2.depth') / TOP), 'LFO to volume'); }
    if (c.lfo?.length > 1 && (p.lfo2 || f.lfo2 || a.lfo2)) r.dropped.push('LFO 2 (the second LFO belongs to the performance)');
    if (c.mix?.ring) r.dropped.push('Ring modulator'); if (c.mix?.crossMod) r.dropped.push('Cross modulation'); if (p.envDepth) r.dropped.push('Pitch envelope');
    for (const [k, y] of Object.entries(c.effects || {})) if (y && (y.level ?? 0) > 0) r.dropped.push(`Effect ${y.type || k}`);
    if (c.velocity?.on) r.dropped.push('Velocity (use a modulation matrix)'); if (a.pan && a.pan !== 'off') r.dropped.push('Pan');
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}
