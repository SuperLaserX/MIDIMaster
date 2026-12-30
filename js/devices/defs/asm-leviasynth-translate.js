// ASM Leviasynth sounds <-> the shared synth model (core/mainlib/common.js).
//
// Eight operators in an algorithm, two filters, five envelopes and LFOs and a matrix of 32 routes. The carriers are the
// oscillators of the shared model; ENV 1 and LFO 1 belong to the digital filter, ENV 3 and LFO 3 to the amplifier. Any
// Leviasynth gets a sound back exactly from `extra`; what modulates the carriers is listed as dropped.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, nearestName, clamp, effectKind } from './translate-helpers.js';
import { PATCH, soundFrom } from './asm-leviasynth-codec.js';
import { AT, WAVES, REVERBS } from './asm-leviasynth-data.js';
import { get, set, algorithmOf, spread, BY_KEY } from './asm-leviasynth-params.js';
import { initPatch } from './asm-leviasynth-sound.js';

export const FAMILY = 'asm-leviasynth';
const N = 1024;
const WAVE = { 0: 'sine', 1: 'triangle', 3: 'saw', 4: 'square' };
const WAVE_AT = { sine: 0, triangle: 1, 'triangle-mod': 1, saw: 3, supersaw: 3, feedback: 3, square: 4, pulse: 4 };
const LFO = ['sine', 'triangle', 'saw-up', 'saw', 'square', 'pulse', 'pulse', 'sample-hold', 'noise', 'random', 'steps'];
const LFO_AT = { sine: 0, triangle: 1, 'saw-up': 2, saw: 3, 'saw-down': 3, square: 4, pulse: 5, 'sample-hold': 7, noise: 8, random: 9, 'sample-glide': 9 };
const FILTER = [['lpf', 12], ['lpf', 12], ['hpf', 12], ['hpf', 12], ['hpf', 12], ['bpf', 12], ['bpf', 12], ['lpf', 12], ['lpf', 24], ['lpf', 12], ['lpf', 24], ['lpf', 12], ['lpf', 12], ['lpf', 12], ['lpf', 12], ['lpf', 6], ['lpf', 48], ['bpf', 24]];
const KINDS = ['', 'chorus', 'flanger', 'rotary', 'phaser', 'lo-fi', 'tremolo', 'eq', 'compressor', 'distortion'];
const SRC = { env2: 2, lfo1: 6, lfo2: 7 }; const DST = { pitch: 115, cutoff: 131, level: 143 }; // "All OSC: pitch", the digital filter's cutoff, the VCA's level
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const u = (v) => clamp(v * N, 0, N); const b = (v) => clamp(512 + v * 512, 0, N);
const unit = (d, k) => Math.max(0, Math.min(1, get(d, k) / N)); const bip = (d, k) => (get(d, k) - 512) / 512;
const route = (d, src, dst) => { for (let i = 0; i < 32; i++) if (get(d, `Mod_Source_Num[${i}]`) === src && get(d, `Mod_Target_Num[${i}]`) === dst) return (get(d, `Mod_Depth[${i}]`) - 512) / 512; return 0; };

export function soundToCommon(d) {
  const a = algorithmOf(d);
  const osc = a.carriers.filter((n) => !get(d, `Op[${n - 1}].Mute`)).map((n) => {
    const p = `Op[${n - 1}].`; const w = get(d, `${p}Waveform`);
    return { on: true, wave: WAVE[w] ?? `rom:${WAVES[w] ?? 'Sine'}`, ...(get(d, `${p}Pitch`) === 0 ? { coarse: get(d, `${p}Semi`), fine: get(d, `${p}Cent`) } : { coarse: 0, fine: 0 }), level: Math.max(unit(d, `${p}initLvl`), Math.min(1, Math.abs(bip(d, `${p}Level`)))) };
  });
  const env = (e) => { const p = `Env[${e}].Env`; return { ...(get(d, `${p}BpmSync`) ? {} : { attack: unit(d, `${p}Attack`), decay: unit(d, `${p}Decay`), release: unit(d, `${p}Release`) }), sustain: unit(d, `${p}Sustain`) }; };
  const [type, slope] = FILTER[get(d, 'Flt1Type')] ?? FILTER[0];
  const poly = get(d, 'Polymode'); const penv = route(d, SRC.env2, DST.pitch);
  const fx = [['PrFx1Typ', 'PrFx1DW'], ['PostFxTyp', 'PostFxDw']].map(([t, w]) => KINDS[get(d, t)] && get(d, w) && { type: KINDS[get(d, t)], level: unit(d, w) }).find((x) => x && !/eq|compressor/.test(x.type));
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: poly < 2 ? 'poly' : poly > 4 ? 'unison' : 'mono', portamento: { on: get(d, 'Glide') > 0, time: get(d, 'GlideTime') / 127 }, bendUp: get(d, 'Pitchbend'), bendDown: get(d, 'Pitchbend') },
    osc, mix: { balance: 0, crossMod: a.mods.length ? 1 : 0, ring: 0 },
    pitch: { lfo1: route(d, SRC.lfo1, DST.pitch), lfo2: route(d, SRC.lfo2, DST.pitch), envDepth: penv, ...(penv ? { env: { attack: unit(d, 'Env[1].EnvAttack'), decay: unit(d, 'Env[1].EnvDecay') } } : {}) },
    filter: { type, slope, cutoff: unit(d, 'Flt1Cutoff'), resonance: unit(d, 'Flt1Res'), keyTrack: Math.max(-1, Math.min(1, bip(d, 'Flt1KeyTrk') * 2)), envDepth: bip(d, 'Flt1Env1Amt'), lfo1: bip(d, 'Flt1LFO1Amt'), lfo2: route(d, SRC.lfo2, DST.cutoff), env: env(0) },
    amp: { level: Math.min(1, unit(d, 'VCA_PatchLevel') * 2), lfo1: route(d, SRC.lfo1, DST.level), env: env(2), pan: a.carriers.some((n) => get(d, `Op[${n - 1}].Pan`) !== 512) ? 'manual' : 'off' },
    lfo: [0, 1].map((n) => ({ wave: LFO[get(d, `Lfo[${n}].LfoWave`)], ...(get(d, `Lfo[${n}].LfoBPMSync`) ? {} : { rate: unit(d, `Lfo[${n}].LfoRate`), fade: get(d, `Lfo[${n}].LfoFadeIn`) / 127 }) })),
    velocity: { on: get(d, 'VCA_Velocity') !== 512 || get(d, 'Flt1Velocity') !== 512, depths: { level: bip(d, 'VCA_Velocity'), cutoff: bip(d, 'Flt1Velocity') } },
    effects: {
      ...(fx ? { modulation: fx } : {}),
      ...(get(d, 'DlyDW') ? { delay: { type: 'delay', ...(get(d, 'DlyBPMSync') ? {} : { time: unit(d, 'DlyTime') }), feedback: unit(d, 'DlyFeedBack'), level: unit(d, 'DlyDW') } } : {}),
      ...(get(d, 'RvbDW') ? { reverb: { type: (REVERBS[get(d, 'RvbType')] ?? 'Hall').toLowerCase(), time: unit(d, 'RvbTime'), level: unit(d, 'RvbDW') } } : {}),
    },
    extra: { family: FAMILY, model: FAMILY, sound: toBase64(Uint8Array.from(d)), match: hashBytes(Array.from(d.subarray(0, PATCH)).filter((_, i) => i !== 2 && i !== 3 && (i < AT.Name || i >= AT.Color))) },
  };
}

export function soundFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.sound) {
    const own = soundFrom(fromBase64(c.extra.sound));
    if (own) { r.mapped.push('the whole sound (the same instrument)'); return { data: own, report: r }; }
  }
  const d = Uint8Array.from(base?.length >= PATCH ? base.slice(0, PATCH) : initPatch());
  const say = (exact, what, got) => (exact ? r.mapped : r.approximated).push(exact ? what : `${what} → ${got}`);
  const U = (k, v, what) => { if (num(v)) { set(d, k, u(v)); if (what) r.mapped.push(what); } };
  const B = (k, v, what) => { if (num(v)) { set(d, k, b(v)); if (what) r.mapped.push(what); } };
  const all = (c.osc || []).filter((o) => o && o.on !== false);
  const oscs = all.filter((o) => o.wave !== 'noise');
  if (all.length) {
    set(d, 'AlgoMode', 0); set(d, 'AlgoSelect', 1); spread(d, 1); // eight carriers
    const bal = num(c.mix?.balance) ? c.mix.balance : 0;
    for (let i = 0; i < 8; i++) {
      const p = `Op[${i}].`; const x = oscs[i]; const name = `Oscillator ${i + 1}`;
      set(d, `${p}initLvl`, 0); set(d, `${p}Level`, 512); if (!x) continue;
      const wave = String(x.wave || 'saw'); set(d, `${p}Mode`, 0); set(d, `${p}Mute`, 0); set(d, `${p}Pitch`, 0); set(d, `${p}Feedback`, 512);
      if (/^(rom|sample):/.test(wave)) {
        const w = nearestName(wave.replace(/^\w+:/, ''), WAVES); set(d, `${p}Waveform`, w < 0 ? 3 : w);
        say(w >= 0 && WAVES[w].toLowerCase() === wave.slice(4).trim().toLowerCase(), `${name} ${wave.replace(/^\w+:/, '')}`, WAVES[w < 0 ? 3 : w]);
      } else { const w = WAVE_AT[wave] ?? 3; set(d, `${p}Waveform`, w); say(WAVE[w] === wave, `${name} ${wave}`, WAVE[w]); }
      const cents = Math.round((x.coarse === 'wide+' ? 24 : x.coarse === 'wide-' ? -24 : num(x.coarse) ? x.coarse : 0) * 100 + (num(x.fine) ? x.fine : 0));
      const semi = Math.round(cents / 100); const s = clamp(semi, -36, 36); set(d, `${p}Semi`, s); set(d, `${p}Cent`, clamp(cents - 100 * semi, -50, 50)); say(s === semi, `${name} pitch`, `${s} semitones`);
      set(d, `${p}initLvl`, num(x.level) ? u(x.level) : i > 1 ? N : u(i ? Math.min(1, 1 + bal) : Math.min(1, 1 - bal)));
      if (x.sync) r.dropped.push(`${name} sync`);
      if (num(x.pulseWidth) && /square|pulse/.test(wave) && x.pulseWidth !== 1) r.dropped.push(`${name} pulse width`);
    }
    if (oscs.length < all.length) r.dropped.push('Noise (the unit has no noise oscillator)');
    if (oscs.length > 8) r.dropped.push(`${oscs.length - 8} oscillator(s) beyond eight`);
  }
  if (c.mix?.crossMod || c.mix?.ring) r.dropped.push('Modulation between the oscillators');
  const v = c.voice || {};
  if (v.mode) { set(d, 'Polymode', v.mode === 'unison' ? 5 : v.mode === 'mono' || v.mode === 'legato' ? 2 : 0); r.mapped.push(`Voices ${v.mode}`); if (v.mode === 'legato') { set(d, 'Env[0].EnvLegato', 1); set(d, 'Env[2].EnvLegato', 1); } }
  if (v.portamento) { const on = v.portamento.on !== false && (v.portamento.time ?? 0) > 0; set(d, 'Glide', on ? 1 : 0); if (on) { set(d, 'GlideTime', clamp(v.portamento.time * 127, 0, 127)); r.mapped.push('Glide'); } }
  if (num(v.bendUp)) { set(d, 'Pitchbend', clamp(Math.abs(v.bendUp), 0, 24)); say(!num(v.bendDown) || Math.abs(v.bendDown) === Math.abs(v.bendUp), 'Bend range', `${get(d, 'Pitchbend')} semitones both ways`); }
  const p = c.pitch || {}; const f = c.filter || {}; const a = c.amp || {};
  const routes = [[SRC.lfo1, DST.pitch, p.lfo1, 'LFO 1 to pitch'], [SRC.lfo2, DST.pitch, p.lfo2, 'LFO 2 to pitch'], [SRC.env2, DST.pitch, p.envDepth, 'Envelope to pitch'], [SRC.lfo2, DST.cutoff, f.lfo2, 'LFO 2 to cutoff'], [SRC.lfo1, DST.level, a.lfo1, 'LFO 1 to volume'], [SRC.lfo2, DST.level, a.lfo2, 'LFO 2 to volume']].filter((x) => num(x[2]) && x[2] !== 0);
  if (c.pitch || c.filter || c.amp) for (let i = 0; i < 32; i++) { const [src, dst, amount, what] = routes[i] || [0, 0, 0]; set(d, `Mod_Source_Num[${i}]`, src); set(d, `Mod_Target_Num[${i}]`, dst); set(d, `Mod_Depth[${i}]`, b(amount)); if (what) r.mapped.push(what); }
  if (p.envDepth && p.env) { set(d, 'Env[1].EnvBpmSync', 0); U('Env[1].EnvAttack', p.env.attack); U('Env[1].EnvDecay', p.env.decay); set(d, 'Env[1].EnvSustain', 0); }
  if (f.type) {
    const want = f.slope || 12; const same = FILTER.map((x, i) => [i, x]).filter(([i, x]) => x[0] === f.type && i !== 17 && i > 1);
    const at = (same.find(([, x]) => x[1] === want) ?? same.sort((x, y) => Math.abs(x[1][1] - want) - Math.abs(y[1][1] - want))[0] ?? [7])[0];
    set(d, 'Flt1Type', at); say(FILTER[at][0] === f.type && (!f.slope || FILTER[at][1] === f.slope), `Filter ${f.type}${f.slope ? ` ${f.slope} dB` : ''}`, `${FILTER[at][0]} ${FILTER[at][1]} dB`);
  }
  U('Flt1Cutoff', f.cutoff, 'Cutoff'); U('Flt1Res', f.resonance, 'Resonance'); B('Flt1Env1Amt', f.envDepth, 'Cutoff by envelope'); B('Flt1LFO1Amt', f.lfo1, f.lfo1 ? 'LFO 1 to cutoff' : '');
  if (num(f.keyTrack)) { set(d, 'Flt1KeyTrk', clamp(512 + 256 * f.keyTrack, 0, N)); r.mapped.push('Cutoff keytrack'); }
  const env = (e, x, what) => { if (!x) return; const k = `Env[${e}].Env`; set(d, `${k}BpmSync`, 0); U(`${k}Attack`, x.attack); U(`${k}Decay`, x.decay); U(`${k}Sustain`, x.sustain); U(`${k}Release`, x.release); r.mapped.push(what); };
  env(0, f.env, 'Filter envelope'); env(2, a.env, 'Amplifier envelope');
  if (num(a.level)) { set(d, 'VCA_PatchLevel', clamp(a.level * 512, 0, N)); r.mapped.push('Volume'); }
  if (a.pan && a.pan !== 'off') r.dropped.push('Pan (not in the shared model)');
  (c.lfo || []).slice(0, 2).forEach((l, n) => {
    if (!l) return; const k = `Lfo[${n}].Lfo`;
    if (num(l.rate)) { set(d, `${k}BPMSync`, 0); U(`${k}Rate`, l.rate, `LFO ${n + 1} rate`); }
    if (l.wave) { const w = LFO_AT[l.wave] ?? 1; set(d, `${k}Wave`, w); say(LFO[w] === l.wave, `LFO ${n + 1} ${l.wave}`, LFO[w]); }
    if (num(l.fade)) { set(d, `${k}FadeIn`, clamp(l.fade * 127, 0, 127)); if (l.fade) r.mapped.push(`LFO ${n + 1} fade`); }
  });
  const vel = c.velocity;
  if (vel?.depths) { const on = vel.on !== false; B('VCA_Velocity', on ? vel.depths.level ?? vel.depths.amp ?? 0 : 0, 'Volume by velocity'); B('Flt1Velocity', on ? vel.depths.cutoff ?? 0 : 0, 'Cutoff by velocity'); }
  if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
  if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
  const e = c.effects || {};
  if (e.modulation?.type) {
    const kind = effectKind(e.modulation.type) || String(e.modulation.type).toLowerCase();
    const at = /reverb|delay|echo/.test(kind) ? -1 : KINDS.findIndex((x) => x && (x === kind || (x === 'distortion' && /drive|fuzz|dist/.test(kind))));
    if (at > 0) { BY_KEY.get('PrFx1Typ').set(d, at); set(d, 'PrFx1DW', num(e.modulation.level) ? u(e.modulation.level) : 512); r.mapped.push(`Effect ${KINDS[at]}`); } else r.dropped.push(`Effect ${e.modulation.type}`);
  }
  if (e.delay && (e.delay.level ?? 1) > 0) { set(d, 'DlyBPMSync', 0); U('DlyTime', e.delay.time); U('DlyFeedBack', e.delay.feedback); U('DlyDW', e.delay.level ?? 0.5, 'Delay'); } else if (c.effects) set(d, 'DlyDW', 0);
  if (e.reverb && (e.reverb.level ?? 1) > 0) { U('RvbTime', e.reverb.time); U('RvbDW', e.reverb.level ?? 0.5, 'Reverb'); } else if (c.effects) set(d, 'RvbDW', 0);
  return { data: d, report: tidy(r) };
}
