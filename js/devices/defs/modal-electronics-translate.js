// Modal patches <-> the shared synth model (core/mainlib/common.js). A patch comes back exactly from `extra` on its own model; between
// models the settings with the same controllers go across through the shared model like any other sound.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v), part = (v) => Math.max(0, Math.min(1, v)), side = (v) => Math.max(-1, Math.min(1, v));
const STAGES = ['attack', 'decay', 'sustain', 'release'];
/** The wave knob of each engine: [value, wave]. The first bank (Argon8, CRAFTsynth) and VA Sweep (Cobalt) are the basic waves. */
const WAVES = { wave: [[0, 'sine'], [32, 'triangle'], [94, 'square'], [127, 'saw']], craft: [[0, 'sine'], [32, 'triangle'], [94, 'square'], [127, 'saw']], cobalt: [[0, 'sine'], [32, 'triangle'], [64, 'saw'], [96, 'square']], skulpt: [[10, 'sine'], [32, 'triangle'], [53, 'saw'], [64, 'square']] };
const LFOS = { skulpt: [[0, 'sine'], [32, 'triangle'], [64, 'saw'], [80, 'saw'], [96, 'square']], craft: [[0, 'sine'], [32, 'triangle'], [64, 'saw'], [96, 'square'], [127, 'sample-hold']] };
/** The position of Mix (0-1) for the levels a and b, the reverse of what toCommon reads: both are full in the middle. */
const mixOf = (a, b) => (a + b <= 0 ? 0 : b <= a ? b / a / 2 : 1 - a / b / 2);
const nearest = (list, v) => list.reduce((b, x) => (Math.abs(x[0] - v) < Math.abs(b[0] - v) ? x : b))[1];

export function modalTranslator({ id, T, engine }) {
  const waves = WAVES[engine], has = (k) => T.byKey.has(k), waveKey = (n) => (engine === 'cobalt' ? `osc${n}.a` : `osc${n}.wave`), bank = engine === 'cobalt' ? 'alg' : engine === 'wave' ? 'bank' : null, lfos = LFOS[engine] ?? null;
  function toCommon(d) {
    const g = (k) => T.get(d, k), u = (k) => g(k) / 127, b = (k, mid = 64) => side((g(k) - mid) / 63), mid = engine === 'craft' || engine === 'skulpt' ? 63 : 64, env = (k) => Object.fromEntries(STAGES.map((x) => [x, u(`${k}.${x}`)]));
    const mix = u('osc.mix'), morph = g('flt.morph'), type = has('flt.type') ? g('flt.type') : 0, plain = (n) => !bank || g(`osc${n}.${bank}`) === 0;
    const osc = [1, 2].map((n) => { const v = g(waveKey(n)), noise = engine === 'skulpt' && n === 2 && v > 85; return { on: n === 1 ? mix < 1 : mix > 0, wave: noise ? 'noise' : plain(n) ? nearest(waves, v) : 'saw', coarse: 0, fine: has(`osc${n}.fine`) ? Math.round(b(`osc${n}.fine`) * 100) : 0, level: n === 1 ? Math.min(1, 2 * (1 - mix)) : Math.min(1, 2 * mix) }; });
    const high = engine === 'cobalt' && type === 64;
    return {
      model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: has('voice.mode') && g('voice.mode') < (engine === 'skulpt' ? 43 : 1) ? 'mono' : 'poly', portamento: { on: g('voice.glide') !== 64, time: Math.abs(b('voice.glide')) } }, osc, mix: { balance: 0, ring: has('osc.ring') && g('osc.ring') > 0 },
      filter: { type: high ? 'hpf' : engine !== 'cobalt' && morph > 95 ? 'hpf' : engine !== 'cobalt' && morph > 32 ? 'bpf' : 'lpf', slope: engine === 'cobalt' ? 24 : 12, cutoff: u('flt.cutoff'), resonance: u('flt.reso'), envDepth: b('feg.amount', mid), env: env('feg') },
      amp: { level: 0.8, env: env('aeg'), pan: 'off' }, lfo: [1, 2].map((n) => ({ wave: lfos ? nearest(lfos, g(`lfo${n}.shape`)) : 'triangle', rate: u(`lfo${n}.rate`), fade: 0 })),
      effects: { ...(has('fx.delay') && g('fx.delay') ? { delay: { type: 'Delay', time: u('fx.time'), feedback: u('fx.feedback') * 0.9, level: u('fx.delay') } } : {}), ...(has('fx.dist') && g('fx.dist') ? { distortion: { type: 'Waveshaper', drive: u('fx.dist'), level: 1 } } : {}) },
      extra: { family: 'modal-electronics', model: id, program: toBase64(d), match: hashBytes(d) },
    };
  }
  function fromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.model === id && c.extra.program) { const d = Uint8Array.from(base); d.set(fromBase64(c.extra.program).subarray(0, d.length)); r.mapped.push('the whole patch (the same instrument)'); return { data: d, report: r }; }
    const d = T.init(), mid = engine === 'craft' || engine === 'skulpt' ? 63 : 64, set = (k, v, what) => { if (num(v) && has(k)) { T.set(d, k, v); if (what) r.mapped.push(what); } }, U = (k, v, what) => { if (num(v)) set(k, part(v) * 127, what); }, B = (k, v, what, m = 64) => { if (num(v)) set(k, m + side(v) * 63, what); };
    const env = (k, e, what) => { if (!e) return; for (const x of STAGES) U(`${k}.${x}`, e[x]); r.mapped.push(what); };
    const all = (c.osc || []).filter((o) => o && o.on !== false), noise = all.find((o) => o.wave === 'noise'); let oscs = all.filter((o) => o.wave !== 'noise'); const level = (o) => (num(o?.level) ? o.level : 1);
    if (oscs.length > 2) { r.dropped.push(`${oscs.length - 2} oscillator(s) beyond two`); oscs = oscs.slice(0, 2); }
    oscs.forEach((o, i) => {
      const n = i + 1, w = o.wave === 'pulse' ? 'square' : o.wave, hit = waves.find(([, t]) => t === w); set(waveKey(n), (hit ?? waves.find(([, t]) => t === 'saw'))[0], `Oscillator ${n} wave`); if (!hit) r.approximated.push(`Oscillator ${n} wave ${o.wave} → sawtooth`);
      if (has(`osc${n}.fine`)) { if (o.fine) B(`osc${n}.fine`, o.fine / 100, `Oscillator ${n} fine tune`); } else if (o.fine) r.dropped.push(`Oscillator ${n} fine tune`);
      if (o.coarse) r.dropped.push(`Oscillator ${n} tune: the manual gives no scale for it, set it by ear`);
    });
    if (noise && engine === 'skulpt' && oscs.length < 2) { set('osc2.wave', 100, 'Noise (oscillator 2)'); set('osc.mix', oscs.length ? 127 * mixOf(level(oscs[0]), level(noise)) : 127); } else {
      if (noise) r.dropped.push('Noise'); const [a, b2] = [level(oscs[0]), oscs[1] ? level(oscs[1]) : 0], bal = c.mix?.balance ?? 0, x = b2 * (1 + Math.min(0, bal)), y = a * (1 - Math.max(0, bal)); set('osc.mix', oscs[1] ? 127 * mixOf(y, x) : 0, 'Mix');
    }
    if (c.mix?.ring) { if (has('osc.ring')) set('osc.ring', 64, 'Ring modulator'); else r.dropped.push('Ring modulator'); }
    const v = c.voice || {}, f = c.filter || {}, a = c.amp || {}, fx = c.effects || {}, p = c.pitch || {};
    if (v.mode === 'mono' && has('voice.mode')) set('voice.mode', 0, 'Mono'); else if (v.mode === 'mono') r.dropped.push('Mono (no controller)');
    if (v.portamento?.on !== false && v.portamento?.time) set('voice.glide', 64 + part(v.portamento.time) * 63, 'Glide');
    if (f.type) {
      if (engine === 'cobalt') { set('flt.type', f.type === 'hpf' ? 64 : 0, 'Filter type'); if (f.type === 'bpf') { set('flt.morph', 64); r.approximated.push('Filter bpf → the middle of the morph'); } } else set('flt.morph', f.type === 'hpf' ? 127 : f.type === 'bpf' ? 64 : 0, 'Filter type');
      const own = engine === 'cobalt' ? 24 : 12; if (num(f.slope) && f.slope !== own) r.approximated.push(`${f.slope} dB slope → ${own} dB`);
    }
    U('flt.cutoff', f.cutoff, 'Cutoff'); if (num(f.resonance)) U('flt.reso', f.resonance, 'Resonance'); B('feg.amount', f.envDepth, 'Filter envelope amount', mid); env('feg', f.env, 'Filter envelope'); env('aeg', a.env, 'Amp envelope');
    (c.lfo || []).slice(0, 2).forEach((x, i) => { if (!x) return; const n = i + 1; U(`lfo${n}.rate`, engine === 'cobalt' ? x.rate : n === 2 ? (x.rate ?? 0.5) / 2 : x.rate, `LFO ${n} rate`); const hit = lfos?.find(([, t]) => t === x.wave); if (hit) set(`lfo${n}.shape`, hit[0], `LFO ${n} shape`); else if (x.wave && x.wave !== 'sine') r.dropped.push(`LFO ${n} shape ${x.wave}`); if (x.fade) r.dropped.push(`LFO ${n} fade in`); });
    if (p.lfo1 || p.lfo2 || f.lfo1 || f.lfo2) r.dropped.push('LFO routes: the manual does not say which number is which destination');
    if (num(f.keyTrack) && f.keyTrack) r.dropped.push('Filter key tracking (no controller, or a mod slot)');
    if (has('fx.delay') && fx.delay?.level) { U('fx.delay', fx.delay.level, 'Delay'); U('fx.time', fx.delay.time); if (num(fx.delay.feedback)) U('fx.feedback', fx.delay.feedback / 0.9); }
    if (has('fx.dist') && fx.distortion?.level) U('fx.dist', fx.distortion.drive ?? 0.4, 'Distortion');
    for (const [k, y] of Object.entries(fx)) if (y && (y.level ?? 0) > 0 && !(has('fx.delay') && k === 'delay') && !(has('fx.dist') && k === 'distortion')) r.dropped.push(`Effect ${y.type || k}`);
    if (c.velocity?.on) r.dropped.push('Velocity (a mod slot)'); if (a.pan && a.pan !== 'off') r.dropped.push('Pan'); if (c.name) r.dropped.push('The name (MIDI cannot set it)');
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}
