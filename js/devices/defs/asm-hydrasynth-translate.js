// ASM Hydrasynth sounds <-> the shared synth model (core/mainlib/common.js).
//
// Three oscillators, ring mod, noise, two filters, five envelopes and LFOs and a matrix of 32 routes. Envelope 1 and LFO 1
// belong to filter 1, envelope 2 and LFO 2 to the amplifier. Any Hydrasynth gets a sound back exactly from `extra`; what
// the shared model has no word for (mutants, wavescans, macros) is listed as dropped.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, nearestName, clamp, effectKind } from './translate-helpers.js';
import { L } from './asm-hydrasynth-data.js';
import { PATCH, MATRIX, NAME_AT, NAME_LENGTH, get, set, word, setWord, initPatch, patchFrom } from './asm-hydrasynth-codec.js';
import { moduleOf, effectStart } from './asm-hydrasynth-params.js';

export const FAMILY = 'asm-hydrasynth';
const N = 1024;
const WAVE = { 0: 'sine', 1: 'triangle', 3: 'saw', 4: 'square' };
const WAVE_AT = { sine: 0, triangle: 1, 'triangle-mod': 1, saw: 3, supersaw: 3, feedback: 3, square: 4, pulse: 4 };
const LFO = ['sine', 'triangle', 'saw-up', 'saw', 'square', 'pulse', 'pulse', 'sample-hold', 'noise', 'random', 'steps'];
const LFO_AT = { sine: 0, triangle: 1, 'saw-up': 2, saw: 3, 'saw-down': 3, square: 4, pulse: 5, 'sample-hold': 7, noise: 8, random: 9, 'sample-glide': 9 };
const FILTER = { 0: ['lpf', 12], 1: ['lpf', 24], 2: ['lpf', 12], 3: ['lpf', 24], 4: ['lpf', 12], 5: ['lpf', 12], 6: ['hpf', 12], 7: ['lpf', 12], 8: ['bpf', 12], 9: ['hpf', 12], 11: ['lpf', 12], 12: ['bpf', 12], 13: ['hpf', 12], 14: ['lpf', 6], 15: ['lpf', 48], 16: ['bpf', 24] };
const FX = ['', 'chorus', 'flanger', 'rotary', 'phaser', 'lo-fi', 'tremolo', 'eq', 'compressor', 'distortion'];
const OSC = [{ wave: 29, semi: 30, vol: 125, mode: 28 }, { wave: 43, semi: 44, vol: 126, mode: 42 }, { wave: 56, semi: 57, vol: 127 }];
const SRC = { env1: 1, lfo1: 6, lfo2: 7 };
const DST = { pitch: 19, cutoff: 88, level: 102 };
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const u = (v) => clamp(v * N, 0, N);
const b = (v) => clamp(512 + v * 512, 0, N);
const unit = (d, i) => get(d, i) / N;
const bip = (d, i) => (get(d, i) - 512) / 512;
const free = (d, sync) => get(d, sync) === 0; // times are note values while the BPM sync is on
const route = (d, src, dst) => { for (let i = 0; i < 32; i++) if (word(d, MATRIX.source + 2 * i) === src && word(d, MATRIX.target + 2 * i) === dst) return (word(d, MATRIX.depth + 2 * i) - 512) / 512; return 0; };

export function soundToCommon(d) {
  const osc = OSC.map(({ wave, semi, vol, mode }) => {
    const w = mode !== undefined && get(d, mode) ? get(d, mode + 6) : get(d, wave);
    return { on: get(d, vol) > 0, wave: WAVE[w] ?? `rom:${L.WAVES[w] ?? 'Sine'}`, coarse: get(d, semi), fine: get(d, semi + 1), level: unit(d, vol) };
  });
  if (get(d, 129)) osc.push({ on: true, wave: 'noise', level: unit(d, 129) });
  const env = (e) => { const i = 227 + 14 * e; return { ...(free(d, i + 4) ? { attack: unit(d, i), decay: unit(d, i + 1), release: unit(d, i + 3) } : {}), sustain: unit(d, i + 2) }; };
  const [type, slope] = FILTER[get(d, 142)] ?? FILTER[0];
  const poly = get(d, 3);
  const penv = route(d, SRC.env1, DST.pitch);
  const fx = [164, 188].map((i) => FX[get(d, i)] && get(d, i + 7) && { type: FX[get(d, i)], level: unit(d, i + 7) }).find((x) => x && !/eq|compressor/.test(x.type));
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: poly === 0 ? 'poly' : poly > 3 ? 'unison' : 'mono', portamento: { on: get(d, 14) > 0, time: get(d, 15) / 127 }, bendUp: get(d, 10), bendDown: get(d, 10) },
    osc,
    mix: { balance: 0, crossMod: 0, ring: unit(d, 128) },
    pitch: { lfo1: route(d, SRC.lfo1, DST.pitch), lfo2: route(d, SRC.lfo2, DST.pitch), envDepth: penv, ...(penv ? { env: { attack: unit(d, 227), decay: unit(d, 228) } } : {}) },
    filter: { type, slope, cutoff: unit(d, 143), resonance: unit(d, 144), keyTrack: Math.max(-1, Math.min(1, bip(d, 149) * 2)), envDepth: bip(d, 146), lfo1: bip(d, 147), lfo2: route(d, SRC.lfo2, DST.cutoff), env: env(0) },
    amp: { level: unit(d, 163), lfo1: route(d, SRC.lfo1, DST.level), lfo2: bip(d, 161), env: env(1), pan: [131, 132, 133].some((i) => get(d, i) !== 512) ? 'manual' : 'off' },
    lfo: [297, 316].map((i) => ({ wave: LFO[get(d, i)], ...(free(d, i + 2) ? { rate: unit(d, i + 1), fade: get(d, i + 5) / 127 } : {}) })),
    velocity: { on: get(d, 162) !== 512 || get(d, 148) !== 512, depths: { level: bip(d, 162), cutoff: bip(d, 148) } },
    effects: {
      ...(fx ? { modulation: fx } : {}),
      ...(get(d, 179) ? { delay: { type: 'delay', ...(free(d, 173) ? { time: unit(d, 174) } : {}), feedback: unit(d, 175), level: unit(d, 179) } } : {}),
      ...(get(d, 187) ? { reverb: { type: L.REVERB_TYPE[get(d, 180)].toLowerCase(), time: unit(d, 182), level: unit(d, 187) } } : {}),
    },
    extra: { family: FAMILY, model: FAMILY, sound: toBase64(Uint8Array.from(d)), match: hashBytes(Array.from(d).filter((_, i) => i > 3 && (i < NAME_AT || i > NAME_AT + NAME_LENGTH))) },
  };
}

export function soundFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.sound) {
    const own = patchFrom(fromBase64(c.extra.sound));
    if (own) { r.mapped.push('the whole sound (the same instrument)'); return { data: own, report: r }; }
  }
  const d = Uint8Array.from(base?.length === PATCH ? base : initPatch());
  const say = (exact, what, got) => (exact ? r.mapped : r.approximated).push(exact ? what : `${what} → ${got}`);
  const U = (i, v, what) => { if (num(v)) { set(d, i, u(v)); if (what) r.mapped.push(what); } };
  const B = (i, v, what) => { if (num(v)) { set(d, i, b(v)); if (what) r.mapped.push(what); } };

  const all = (c.osc || []).filter((o) => o && o.on !== false);
  const noise = all.find((o) => o.wave === 'noise');
  const oscs = all.filter((o) => o !== noise);
  if (all.length) {
    const bal = num(c.mix?.balance) ? c.mix.balance : 0;
    OSC.forEach((at, i) => {
      const x = oscs[i]; const name = `Oscillator ${i + 1}`;
      if (!x) { set(d, at.vol, 0); return; }
      const wave = String(x.wave || 'saw');
      if (at.mode !== undefined) set(d, at.mode, 0);
      if (/^(rom|sample):/.test(wave)) {
        const w = nearestName(wave.replace(/^\w+:/, ''), L.WAVES);
        set(d, at.wave, w < 0 ? 3 : w);
        say(w >= 0 && L.WAVES[w].toLowerCase() === wave.slice(4).trim().toLowerCase(), `${name} ${wave.replace(/^\w+:/, '')}`, L.WAVES[w < 0 ? 3 : w]);
      } else { const w = WAVE_AT[wave] ?? 3; set(d, at.wave, w); say(WAVE[w] === wave, `${name} ${wave}`, WAVE[w]); }
      const cents = Math.round((x.coarse === 'wide+' ? 24 : x.coarse === 'wide-' ? -24 : num(x.coarse) ? x.coarse : 0) * 100 + (num(x.fine) ? x.fine : 0));
      const semi = Math.round(cents / 100); const s = clamp(semi, -36, 36);
      set(d, at.semi, s); set(d, at.semi + 1, clamp(cents - 100 * semi, -50, 50));
      say(s === semi, `${name} pitch`, `${s} semitones`);
      set(d, at.vol, num(x.level) ? u(x.level) : i > 1 ? N : u(i ? Math.min(1, 1 + bal) : Math.min(1, 1 - bal)));
      if (x.sync) r.dropped.push(`${name} sync (a mutant does it here)`);
      if (num(x.pulseWidth) && /square|pulse/.test(wave) && x.pulseWidth !== 1) r.dropped.push(`${name} pulse width (a mutant does it here)`);
    });
    set(d, 129, noise ? u(noise.level ?? 1) : 0);
    if (noise) r.mapped.push('Noise');
    if (oscs.length > 3) r.dropped.push(`${oscs.length - 3} oscillator(s) beyond three`);
  }
  if (c.mix?.ring) { U(128, c.mix.ring, 'Ring modulation'); set(d, 120, 0); set(d, 121, 1); set(d, 122, N); }
  if (c.mix?.crossMod) r.dropped.push('Cross modulation (a mutant does it here)');

  const v = c.voice || {};
  if (v.mode) { set(d, 3, v.mode === 'unison' ? 4 : v.mode === 'mono' || v.mode === 'legato' ? 1 : 0); r.mapped.push(`Voices ${v.mode}`); if (v.mode === 'legato') { set(d, 237, 1); set(d, 251, 1); } }
  if (v.portamento) { const on = v.portamento.on !== false && (v.portamento.time ?? 0) > 0; set(d, 14, on ? 1 : 0); if (on) { set(d, 15, clamp(v.portamento.time * 127, 0, 127)); r.mapped.push('Glide'); } }
  if (num(v.bendUp)) { set(d, 10, clamp(Math.abs(v.bendUp), 0, 24)); say(!num(v.bendDown) || Math.abs(v.bendDown) === Math.abs(v.bendUp), 'Bend range', `${get(d, 10)} semitones both ways`); }

  const p = c.pitch || {}; const f = c.filter || {}; const a = c.amp || {};
  const routes = [[SRC.lfo1, DST.pitch, p.lfo1, 'LFO 1 to pitch'], [SRC.lfo2, DST.pitch, p.lfo2, 'LFO 2 to pitch'], [SRC.env1, DST.pitch, p.envDepth, 'Envelope to pitch'], [SRC.lfo2, DST.cutoff, f.lfo2, 'LFO 2 to cutoff'], [SRC.lfo1, DST.level, a.lfo1, 'LFO 1 to volume']].filter((x) => num(x[2]) && x[2]);
  if (c.pitch || c.filter || c.amp) {
    for (let i = 0; i < 32; i++) {
      const [src, dst, amount, what] = routes[i] || [0, 0, 0];
      setWord(d, MATRIX.source + 2 * i, src); setWord(d, MATRIX.target + 2 * i, dst); setWord(d, MATRIX.module + 2 * i, moduleOf(dst)); setWord(d, MATRIX.depth + 2 * i, b(amount));
      if (what) r.mapped.push(what);
    }
  }
  if (p.envDepth) r.approximated.push('Pitch envelope → the filter envelope');
  if (f.type) {
    const want = f.slope || 12;
    const same = Object.entries(FILTER).filter(([i, x]) => x[0] === f.type && Number(i) !== 16);
    const at = Number((same.find(([, x]) => x[1] === want) ?? same.sort((x, y) => Math.abs(x[1][1] - want) - Math.abs(y[1][1] - want))[0] ?? ['0'])[0]);
    set(d, 142, at);
    say(FILTER[at][0] === f.type && (!f.slope || FILTER[at][1] === f.slope), `Filter ${f.type}${f.slope ? ` ${f.slope} dB` : ''}`, `${FILTER[at][0]} ${FILTER[at][1]} dB`);
  }
  U(143, f.cutoff, 'Cutoff'); U(144, f.resonance, 'Resonance'); B(146, f.envDepth, 'Cutoff by envelope'); B(147, f.lfo1, f.lfo1 ? 'LFO 1 to cutoff' : '');
  if (num(f.keyTrack)) { set(d, 149, clamp(512 + 256 * f.keyTrack, 0, N)); r.mapped.push('Cutoff keytrack'); }
  const env = (e, x, what) => { if (!x) return; const i = 227 + 14 * e; set(d, i + 4, 0); U(i, x.attack); U(i + 1, x.decay); U(i + 2, x.sustain); U(i + 3, x.release); r.mapped.push(what); };
  env(0, f.env, 'Filter envelope'); env(1, a.env, 'Amplifier envelope');
  U(163, a.level, 'Volume'); B(161, a.lfo2, a.lfo2 ? 'LFO 2 to volume' : '');
  if (a.pan && a.pan !== 'off') r.dropped.push('Pan (not in the shared model)');
  (c.lfo || []).slice(0, 2).forEach((l, n) => {
    if (!l) return;
    const i = 297 + 19 * n;
    if (num(l.rate)) { set(d, i + 2, 0); U(i + 1, l.rate, `LFO ${n + 1} rate`); }
    if (l.wave) { const w = LFO_AT[l.wave] ?? 1; set(d, i, w); say(LFO[w] === l.wave, `LFO ${n + 1} ${l.wave}`, LFO[w]); }
    if (num(l.fade) && !get(d, i + 2)) { set(d, i + 5, clamp(l.fade * 127, 0, 127)); if (l.fade) r.mapped.push(`LFO ${n + 1} fade`); }
  });
  const vel = c.velocity;
  if (vel?.depths) { const on = vel.on !== false; B(162, on ? vel.depths.level ?? vel.depths.amp ?? 0 : 0, 'Volume by velocity'); B(148, on ? vel.depths.cutoff ?? 0 : 0, 'Cutoff by velocity'); }
  if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
  if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');

  const e = c.effects || {};
  if (e.modulation?.type) {
    const kind = effectKind(e.modulation.type) || String(e.modulation.type).toLowerCase();
    const at = /reverb|delay|echo/.test(kind) ? -1 : FX.findIndex((x) => x && (x === kind || (x === 'distortion' && /drive|fuzz|dist/.test(kind))));
    if (at > 0) { effectStart(d, 164, at, 0); set(d, 171, num(e.modulation.level) ? u(e.modulation.level) : 512); r.mapped.push(`Effect ${FX[at]}`); } else r.dropped.push(`Effect ${e.modulation.type}`);
  }
  if (e.delay && (e.delay.level ?? 1) > 0) { set(d, 173, 0); U(174, e.delay.time); U(175, e.delay.feedback); U(179, e.delay.level ?? 0.5, 'Delay'); } else if (c.effects) set(d, 179, 0);
  if (e.reverb && (e.reverb.level ?? 1) > 0) { U(182, e.reverb.time); U(187, e.reverb.level ?? 0.5, 'Reverb'); } else if (c.effects) set(d, 187, 0);
  return { data: d, report: tidy(r) };
}
