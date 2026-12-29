// Peavey DPM V3 and DPM 4 <-> the shared synth model (core/mainlib/common.js): two waves, a low pass filter, ENV1 for the level and ENV2 for
// the filter, LFO1 for the pitch, the effects. A program carries its own bytes in extra.sound, so it comes back as it was.
import { emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, paramIO, tidy, hashBytes, nearestName, featureChoice } from './translate-helpers.js';
import * as D from './peavey-dpm-data.js';

const ok = (v) => typeof v === 'number' && Number.isFinite(v), PULSES = [['25%PUL', 0.25], ['20%PUL', 0.2], ['15%PUL', 0.15], ['10%PUL', 0.1], ['5%PULS', 0.05]];
const SYNTH = { SINE: 'sine', TRI: 'triangle', SAW: 'saw', SQUARE: 'square' }, LFOS = ['triangle', 'saw', 'saw', 'square', 'sample-hold'], VELO = 1, KEYBD = 2, ENV = 4, LFO = 8;
/** Where each of the two keeps the same thing: the keys of its parameters. */
const keysOf = (M) => (M.v3 ? {
  amp: (n) => [1, 2].map((i) => [`osc${n}LMod${i}`, `osc${n}LAmt${i}`]), pitch: (n) => [1, 2].map((i) => [`osc${n}PMod${i}`, `osc${n}PAmt${i}`]), level: (n) => `osc${n}Level`,
  filter: () => [1, 2].map((i) => [`filterMod${i}`, `filterAmt${i}`]), cutoff: ['cutoff'], res: ['res'], bend: ['bend'], filters: [1],
} : {
  amp: (n) => [1, 2].map((i) => [`amp${n}Mod${i}`, `amp${n}Scale${i}`]), pitch: (n) => [1, 2].map((i) => [`osc${n}Mod${i}`, `osc${n}Scale${i}`]), level: (n) => `amp${n}Level`,
  filter: (n) => [1, 2].map((i) => [`filter${n}Mod${i}`, `filter${n}Scale${i}`]), cutoff: ['filter1Cutoff', 'filter2Cutoff'], res: ['filter1Res', 'filter2Res'], bend: ['osc1Bend', 'osc2Bend'], filters: [1, 2],
});

export function translator(M, params) {
  const K = keysOf(M), io = paramIO(params), waveOf = (v) => M.waves[v - M.waveBase];
  const isProgram = (d) => d?.length === M.size.program;
  function toCommon(data) {
    const d = Uint8Array.from(data), v = (k) => io.get(d, k), u = (k) => v(k) / 99;
    const depth = (list, source) => list.reduce((s, [m, a]) => s + (v(m) === source ? u(a) : 0), 0), envOf = (list) => { for (const [m] of list) if (v(m) >= ENV && v(m) < LFO) return v(m) - ENV + 1; return 0; };
    const env = (n) => ({ attack: u(`env${n}T1`), decay: Math.max(u(`env${n}T2`), u(`env${n}T3`)), sustain: u(`env${n}L3`), release: u(`env${n}T4`) });
    const osc = [1, 2].map((n) => {
      const w = v(`osc${n}Wave`), name = waveOf(w), pulse = PULSES.find(([x]) => x === name), wave = pulse ? 'square' : SYNTH[name] ?? (name ? `rom:${name}` : w ? `sample:${w - M.waves.length - M.waveBase + 1}` : null);
      return { on: !!wave && v(K.level(n)) > 0, ...(wave ? { wave } : {}), level: u(K.level(n)), coarse: v(`osc${n}Coarse`), fine: v(`osc${n}Fine`), ...(pulse ? { pulseWidth: pulse[1] } : {}) };
    });
    const ampEnv = envOf(K.amp(1)), filterEnv = envOf(K.filter(1)), pitch = K.pitch(1), fx = {}, types = [v('fx1Type'), v('fx2Type')];
    types.forEach((t, i) => D.kindsOf[t].forEach((k, slot) => {
      const id = `fx${i + 1}${'ab'[slot]}`, level = v(`${id}${['Reverb', 'Delay', 'Chorus', 'EQ', 'Gate', 'Distortion', 'Exciter'][k]}Mix`) / 100; if (!level) return;
      if (k === 0) fx.reverb ??= { type: 'reverb', time: v(`${id}ReverbTime`) / 102, level }; else if (k === 1) fx.delay ??= { type: 'delay', time: u(`${id}DelayTimeL`), feedback: u(`${id}DelayFdbak`), level }; else if (k === 2) fx.modulation ??= { type: 'chorus', level };
    }));
    const steps = Math.min(12, v(K.bend[0]));
    return {
      model: 1, kind: 'patch', name: D.nameOf(M, d), voice: { mode: 'poly', bendUp: steps, bendDown: steps }, osc,
      pitch: { lfo1: depth(pitch, LFO), lfo2: depth(pitch, LFO + 1) },
      filter: { type: 'lpf', cutoff: u(K.cutoff[0]), resonance: u(K.res[0]), keyTrack: depth(K.filter(1), KEYBD), envDepth: filterEnv ? depth(K.filter(1), ENV + filterEnv - 1) : 0, lfo1: depth(K.filter(1), LFO), lfo2: depth(K.filter(1), LFO + 1), ...(filterEnv ? { env: env(filterEnv) } : {}) },
      amp: { level: u('volume'), ...(ampEnv ? { env: env(ampEnv) } : {}) },
      lfo: [1, 2].map((n) => ({ wave: LFOS[v(`lfo${n}Shape`)], rate: u(`lfo${n}Rate`), fade: u(M.v3 ? `lfo${n}Ramp` : `lfo${n}Fade`) })),
      velocity: { on: [...K.amp(1), ...K.filter(1)].some(([m, a]) => v(m) === VELO && v(a)) }, ...(Object.keys(fx).length ? { effects: fx } : {}),
      extra: { family: M.id, model: M.id, sound: toBase64(d), match: hashBytes(d.slice(M.nameLength)) },
    };
  }
  function fromCommon(c) {
    const r = emptyReport(), mine = c?.extra?.family === M.id && c.extra.sound ? fromBase64(c.extra.sound) : null, choices = [];
    if (mine && isProgram(mine)) { r.mapped.push(`the whole program (${M.name})`); return { data: Uint8Array.from(mine), report: r, choices }; }
    const d = D.initProgram(M, c?.name || 'Init'), { set, param } = paramIO(params, r), to = (v, max = 99) => clamp((ok(v) ? v : 0) * max, 0, max), both = (v) => clamp((ok(v) ? v : 0) * 99, -99, 99);
    const put = (list, i, source, amount) => { set(d, list[i][0], source); set(d, list[i][1], amount); };
    const oscs = (c?.osc ?? []).filter((o) => o && o.on !== false), used = oscs.slice(0, 2); if (oscs.length > 2) r.dropped.push('the oscillators after the second');
    if (used.length) for (const n of [1, 2]) {
      const o = used[n - 1]; if (!o) { set(d, K.level(n), 0); if (!M.v3 && n === 2) set(d, 'osc2Wave', 0); continue; }
      const name = String(o.wave ?? 'saw'), rom = /^rom:/.test(name), direct = Object.keys(SYNTH).find((k) => SYNTH[k] === name);
      let i = direct ? M.waves.indexOf(direct) : rom ? nearestName(name.slice(4), M.waves) : -1, exact = !!direct || (rom && i >= 0 && M.waves[i] === name.slice(4));
      if (name === 'square' && ok(o.pulseWidth)) { const w = Math.min(o.pulseWidth, 1 - o.pulseWidth), p = PULSES.reduce((a, b) => (Math.abs(b[1] - w) < Math.abs(a[1] - w) ? b : a), ['SQUARE', 0.5]); i = M.waves.indexOf(p[0]); exact = Math.abs(p[1] - w) < 0.03; }
      if (i < 0) i = M.waves.indexOf('SAW');
      set(d, `osc${n}Wave`, i + M.waveBase);
      if (exact) r.mapped.push(`the wave of oscillator ${n}`); else { r.approximated.push(`the wave ${name.replace(/^rom:/, '')} as ${M.waves[i]}`); choices.push(featureChoice(`the wave of oscillator ${n}`, 'osc-wave', name, param(`osc${n}Wave`).options, i + M.waveBase, { param: `osc${n}Wave` })); }
      set(d, K.level(n), ok(o.level) ? to(Math.min(1, o.level)) : 80);
      if (ok(o.coarse)) { const top = M.v3 ? 24 : 48; let x = Math.round(o.coarse); if (Math.abs(x) > top) r.approximated.push('the pitch, moved by octaves'); while (x > top) x -= 12; while (x < -top) x += 12; set(d, `osc${n}Coarse`, x); }
      if (ok(o.fine)) set(d, `osc${n}Fine`, clamp(o.fine, -99, 99));
      if (o.pwmDepth) r.dropped.push('the pulse width modulation'); if (o.sync) r.dropped.push('oscillator sync');
      if (n === 2 && !M.v3) put(K.amp(2), 0, ENV, 99);
    }
    if (c?.mix?.ring || c?.mix?.crossMod) r.dropped.push('ring and cross modulation');
    const envelope = (n, e, what) => { set(d, `env${n}T1`, to(e.attack), what); set(d, `env${n}T2`, to(e.decay)); set(d, `env${n}L1`, 99); set(d, `env${n}L2`, to(e.sustain ?? 1)); set(d, `env${n}L3`, to(e.sustain ?? 1)); set(d, `env${n}T3`, 0); set(d, `env${n}T4`, to(e.release)); set(d, `env${n}L0`, 0); if (!(M.v3 && n === 4)) set(d, `env${n}L4`, 0); };
    if (c?.amp?.env) envelope(1, c.amp.env, 'the envelope of the level'); if (ok(c?.amp?.level)) set(d, 'volume', to(Math.min(1, c.amp.level)), 'the level');
    const f = c?.filter;
    if (f && ok(f.cutoff)) {
      if (f.type && f.type !== 'lpf') r.approximated.push('the filter type as low pass');
      for (const n of K.filters) {
        set(d, K.cutoff[n - 1], to(Math.min(1, f.cutoff)), 'the filter'); set(d, K.res[n - 1], to(Math.min(1, f.resonance ?? 0))); const slot = K.filter(n);
        if (f.envDepth) put(slot, 0, ENV + 1, both(f.envDepth)); if (f.keyTrack) put(slot, 1, KEYBD, both(Math.min(1, f.keyTrack))); else if (f.lfo1) put(slot, 1, LFO, both(f.lfo1));
      }
      if (f.keyTrack && f.lfo1) r.dropped.push('the LFO on the filter'); if (f.env) envelope(2, f.env, 'the envelope of the filter');
    }
    if (c?.pitch?.lfo1) { for (const n of [1, 2]) put(K.pitch(n), 0, LFO, both(c.pitch.lfo1)); r.mapped.push('the vibrato'); } if (c?.pitch?.envDepth) r.dropped.push('the envelope of the pitch');
    (c?.lfo ?? []).slice(0, 2).forEach((l, i) => { if (!l) return; const w = LFOS.indexOf(l.wave === 'sine' ? 'triangle' : l.wave); if (l.wave === 'sine') r.approximated.push('the LFO wave sine as TRI'); if (w >= 0) set(d, `lfo${i + 1}Shape`, w); if (ok(l.rate)) set(d, `lfo${i + 1}Rate`, to(Math.min(1, l.rate)), `LFO ${i + 1}`); set(d, `lfo${i + 1}Amount`, 99); if (ok(l.fade)) set(d, `lfo${i + 1}${M.v3 ? 'Ramp' : 'Fade'}`, to(Math.min(1, l.fade))); });
    if (ok(c?.voice?.bendUp)) for (const k of K.bend) set(d, k, clamp(c.voice.bendUp, 0, 12), 'the bend range');
    if (['mono', 'legato', 'unison'].includes(c?.voice?.mode)) r.dropped.push('playing one note at a time');
    if (c?.velocity?.on && d.length) { const slot = K.amp(1); put(slot, 1, VELO, 40); r.approximated.push('the velocity, on the level'); }
    // effects: a modulation or a delay on FX1, the reverb on FX2 (42 + 19 or 9 of 100: never too heavy)
    const fx = c?.effects ?? {}, mod = fx.modulation?.level ? fx.modulation : null, delay = fx.delay?.level ? fx.delay : null, level = (x) => clamp(Math.min(1, x.level) * 100, 1, 100);
    if (mod) { set(d, 'fx1Type', 3, 'the chorus'); set(d, 'fx1aChorusMix', level(mod)); set(d, 'fx1aChorusRate', 5); set(d, 'fx1aChorusDepth', 50); set(d, 'fx1aChorusDelay', 15); if (mod.type && mod.type !== 'chorus') r.approximated.push('the modulation effect as chorus'); if (delay) r.dropped.push('the delay'); } else if (delay) { set(d, 'fx1Type', 2, 'the delay'); set(d, 'fx1aDelayMix', level(delay)); for (const x of ['L', 'R']) set(d, `fx1aDelayTime${x}`, to(Math.min(1, delay.time ?? 0.5))); set(d, 'fx1aDelayFdbak', to(Math.min(1, delay.feedback ?? 0.3))); }
    if (fx.reverb?.level) { set(d, 'fx2Type', 1, 'the reverb'); set(d, 'fx2aReverbType', 2); set(d, 'fx2aReverbSize', 2); set(d, 'fx2aReverbDamp', 6); set(d, 'fx2aReverbMix', level(fx.reverb)); set(d, 'fx2aReverbTime', to(Math.min(1, fx.reverb.time ?? 0.3), 102)); }
    return { data: d, report: tidy(r), choices };
  }
  return { toCommon, fromCommon };
}
