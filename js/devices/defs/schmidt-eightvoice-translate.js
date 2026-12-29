// Eightvoice presets <-> the shared synth model (core/mainlib/common.js). A preset comes back exactly from `extra`.
// Shared sounds use oscillators 1-3 into VCF 1 (input A, input B) and VCF 2, group 1 and 2, and the master envelope.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v), part = (v) => Math.max(0, Math.min(1, v)), side = (v) => Math.max(-1, Math.min(1, v));
const STAGES = ['attack', 'decay', 'sustain', 'release'];
const TO = { 1: { 1: 'square', 2: 'pulse', 3: 'noise', 4: 'pulse', 5: 'saw', 6: 'pulse', 7: 'saw' }, 2: { 0: 'noise', 1: 'saw', 2: 'saw', 3: 'saw', 4: 'square', 6: 'pulse' }, 3: { 0: 'noise', 1: 'pulse', 3: 'square', 4: 'saw', 6: 'saw', 9: 'pulse', 20: 'saw', 36: 'saw' } };
const FROM = { 1: { square: 1, pulse: 2, noise: 3, saw: 5 }, 2: { square: 4, pulse: 6, noise: 0, saw: 1 }, 3: { square: 3, noise: 0, saw: 4 } };
const LFO = ['sine', 'triangle', 'sample-hold', 'square'], IN = [4, 2, 1, 3], SOURCE = { 1: 2, 2: 1, 3: 3, 4: 0 };

export function eightvoiceTranslator({ id, init, value, setValue }) {
  function toCommon(d) {
    const g = (k) => value(d, k), u = (k) => g(k) / 255, bi = (k) => side((g(k) - 128) / 127), env = (k) => Object.fromEntries(STAGES.map((x) => [x, u(`${k}.${x}`)]));
    // how loud each oscillator goes into the filters
    const level = (n) => { let l = 0; for (const f of ['f1', 'f2', 'd1', 'd2']) for (const x of ['a', 'b']) if ((f[0] === 'f' ? IN[g(`${f}.${x}`)] : g(`${f}.${x}`) + 1) === n) l = Math.max(l, u(`${f}.${x}Level`)); return l; };
    const osc = [1, 2, 3].map((n) => {
      const top = g(`o${n}.fine`) ? 75 : 15, pwm = u(`o${n}.pwDepth`);
      return { on: level(n) > 0, wave: TO[n][g(`o${n}.wave`)] ?? 'saw', coarse: 12 * (g(`o${n}.octave`) - 2) + g(`o${n}.semi`) / 2 - 8, fine: Math.round(bi(`o${n}.detune`) * top), level: level(n), pulseWidth: 0.5 * (1 - u(`o${n}.pw`)), pwmDepth: pwm, ...(n === 3 ? { sync: !!g('o3.sync') } : {}) };
    });
    const mode = u('f1.mode'), voice = g('voice.mode'), glide = g('glide.osc'), glides = glide < 112 || glide > 143;
    return {
      model: COMMON_MODEL, kind: 'patch', name: 'Eightvoice preset', osc, mix: { balance: 0, ring: false },
      voice: { mode: voice === 0 ? 'poly' : voice === 128 ? 'mono' : 'unison', portamento: { on: glides, time: !glides ? 0 : glide > 143 ? (glide - 144) / 111 : 1 - glide / 111 } },
      pitch: { lfo1: 0 },
      filter: { type: mode < 0.25 ? 'lpf' : mode > 0.75 ? 'hpf' : 'bpf', slope: 24, cutoff: g('f1.cutoff') / 511, resonance: u('f1.reso'), keyTrack: part(Math.max(0, bi('f1.keys') * 2.16)), envDepth: side((g('f1.env') - 256) / 255), lfo1: bi('f1.lfoDepth'), env: env('f1') },
      amp: { level: u('amp.volume'), lfo1: g('llfo.dest') ? u('llfo.depth') : 0, env: env('amp'), pan: 'off' }, lfo: [{ wave: LFO[g('f1.lfoWave')], rate: u('f1.lfoRate'), fade: g('f1.lfoRamp') === 48 ? u('f1.lfoTime') : 0 }],
      extra: { family: id, model: id, program: toBase64(d), match: hashBytes(d) },
    };
  }
  function fromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.model === id && c.extra.program) { const d = Uint8Array.from(base); d.set(fromBase64(c.extra.program).subarray(0, d.length)); r.mapped.push('the whole preset (the same instrument)'); return { data: d, report: r }; }
    const d = init(), S = (k, v) => setValue(d, k, Math.round(v)), U = (k, v, what) => { if (num(v)) { S(k, part(v) * 255); if (what) r.mapped.push(what); } }, D = (k, v) => S(k, 128 + side(v) * 127), env = (k, e, what) => { if (e) { for (const x of STAGES) U(`${k}.${x}`, e[x]); r.mapped.push(what); } };
    if (c.name) r.dropped.push('Name (write it on the unit)');
    let oscs = (c.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0);
    if (oscs.length > 3) { r.dropped.push(`${oscs.length - 3} oscillator(s) beyond three`); oscs = oscs.slice(0, 3); }
    // oscillator 3 has no plain pulse wave, and only it has sync (to oscillator 2)
    if (oscs.length === 3 && ['pulse'].includes(oscs[2].wave)) { const i = oscs.findIndex((o) => o.wave !== 'pulse' && !o.sync); if (i >= 0) oscs = [...oscs.filter((_, x) => x !== i), oscs[i]]; }
    const slots = oscs.length === 2 && oscs[1].sync ? [2, 3] : [1, 2, 3], input = { 0: ['f1.a', 'f1.aLevel'], 1: ['f1.b', 'f1.bLevel'], 2: ['f2.a', 'f2.aLevel'] };
    for (const [, l] of Object.values(input)) S(l, 0);
    oscs.forEach((o, i) => {
      const n = slots[i], w = o.wave, hit = FROM[n][w], near = w === 'pulse' ? FROM[n].square : w === 'triangle' || w === 'sine' ? FROM[n].square : FROM[n].saw;
      S(`o${n}.wave`, hit ?? near); r.mapped.push(`Oscillator ${n} wave`); if (hit === undefined) r.approximated.push(`Oscillator ${n} wave ${w} → ${near === FROM[n].square ? 'square' : 'sawtooth'}`);
      const coarse = o.coarse || 0, oct = Math.max(-2, Math.min(1, Math.round(coarse / 12))), semi = coarse - 12 * oct; S(`o${n}.octave`, oct + 2); S(`o${n}.semi`, 16 + 2 * Math.max(-7, Math.min(7, Math.round(semi)))); r.mapped.push(`Oscillator ${n} tune`); if (Math.abs(semi) > 7) r.approximated.push(`Oscillator ${n} tune → the nearest in range`);
      if (o.fine) { const small = Math.abs(o.fine) <= 15; S(`o${n}.fine`, small ? 0 : 1); D(`o${n}.detune`, o.fine / (small ? 15 : 75)); r.mapped.push(`Oscillator ${n} detune`); if (Math.abs(o.fine) > 75) r.approximated.push(`Oscillator ${n} detune → 75 cents`); }
      if (num(o.pulseWidth) && w === 'pulse') U(`o${n}.pw`, 1 - 2 * Math.min(o.pulseWidth, 1 - o.pulseWidth), `Oscillator ${n} pulse width`);
      if (o.pwmDepth) U(`o${n}.pwDepth`, Math.abs(o.pwmDepth), `Oscillator ${n} PWM`);
      if (o.sync) { if (n === 3) { S('o3.sync', 1); r.mapped.push('Sync'); } else r.dropped.push(`Sync of oscillator ${n}`); }
      S(input[i][0], SOURCE[n]); U(input[i][1], num(o.level) ? o.level : 1, `Oscillator ${n} level`);
    });
    const v = c.voice || {}, f = c.filter || {}, a = c.amp || {}, p = c.pitch || {}, l = (c.lfo || [])[0], both = oscs.length > 2 ? ['f1', 'f2'] : ['f1'];
    if (v.mode) { S('voice.mode', v.mode === 'poly' ? 0 : v.mode === 'unison' ? 136 : 128); r.mapped.push('Voice mode'); if (v.mode === 'legato') S('glide.mode', 0); }
    if (v.portamento?.on !== false && v.portamento?.time) { S('glide.osc', 144 + part(v.portamento.time) * 111); r.mapped.push('Portamento'); }
    for (const k of both) {
      const first = k === 'f1', say = (t) => (first ? t : null), slope = first && num(f.slope) && f.slope !== 24;
      if (f.type) { S(`${k}.mode`, { lpf: 0, bpf: 128, hpf: 255 }[f.type] ?? 0); if (first) (['lpf', 'bpf', 'hpf'].includes(f.type) ? r.mapped : r.approximated).push(['lpf', 'bpf', 'hpf'].includes(f.type) ? 'Filter mode' : `Filter ${f.type} → low pass`); }
      if (slope) r.approximated.push(`${f.slope} dB slope → 24 dB`);
      if (num(f.cutoff)) { S(`${k}.cutoff`, part(f.cutoff) * 511); if (first) r.mapped.push('Cutoff'); } U(`${k}.reso`, f.resonance, say('Resonance'));
      if (num(f.keyTrack)) { D(`${k}.keys`, f.keyTrack / 2.16); if (first) r.mapped.push('Key follow'); }
      if (num(f.envDepth)) { S(`${k}.env`, 256 + side(f.envDepth) * 255); if (first) r.mapped.push('Envelope depth'); }
      if (f.env) { for (const x of STAGES) U(`${k}.${x}`, f.env[x]); if (first) r.mapped.push('Filter envelope'); }
      if (f.lfo1) { D(`${k}.lfoDepth`, f.lfo1); if (first) r.mapped.push('LFO to filter'); }
      if (l) { const at = LFO.indexOf(l.wave); S(`${k}.lfoWave`, Math.max(0, at)); if (first && l.wave && at < 0) r.approximated.push(`LFO wave ${l.wave} → sine`); U(`${k}.lfoRate`, l.rate, say('LFO rate')); if (l.fade) { S(`${k}.lfoRamp`, 48); U(`${k}.lfoTime`, l.fade); } }
    }
    U('amp.volume', a.level, 'Sound volume'); env('amp', a.env, 'Master envelope');
    if (p.lfo1) { S('all.vib', 0); U('o1.vibDepth', Math.abs(p.lfo1)); if (l) U('o1.vibRate', l.rate); if (l?.wave === 'square') S('o1.vibWave', 1); r.approximated.push('LFO to pitch → vibrato of all oscillators'); }
    if (a.lfo1) { S('llfo.dest', 6); U('llfo.depth', Math.abs(a.lfo1)); if (l) U('llfo.rate', l.rate); r.mapped.push('LFO to level'); }
    if (p.envDepth) r.dropped.push('Pitch envelope (set it in the oscillator pages)');
    if (c.lfo?.length > 1 && (p.lfo2 || f.lfo2 || a.lfo2)) r.dropped.push('LFO 2');
    if (c.mix?.ring) r.dropped.push('Ring modulator (choose it as a wave)'); if (c.mix?.crossMod) r.dropped.push('Cross modulation');
    for (const [k, y] of Object.entries(c.effects || {})) if (y && (y.level ?? 0) > 0) r.dropped.push(`Effect ${y.type || k}`);
    if (c.velocity?.on) r.dropped.push('Velocity'); if (a.pan && a.pan !== 'off') r.dropped.push('Pan');
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}
