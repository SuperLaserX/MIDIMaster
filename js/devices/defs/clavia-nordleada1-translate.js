// Nord Lead A1 sounds <-> the shared synth model (core/mainlib/common.js). One oscillator whose configuration adds a second
// one, noise, sync, FM, AM or shaping; one filter; an attack-decay-release amp envelope (Decay at the top: it sustains), the
// same for the modulation envelope; one LFO; two morph sources; three effects. The same model gets its sound back from `extra`.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, placeFeatureReported, hashBytes, effectKind } from './translate-helpers.js';
import { D } from './clavia-nordleada1-data.js';
import { programParams, SLOTS, semitones, CONFIGS, EFFECTS, REVERBS, DELAY_MS, BENDS, WAVE_TEXT, FILTERS } from './clavia-nordleada1-params.js';

const FAMILY = 'clavia-nordleada1';
const PARAMS = programParams();
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const s8 = (v) => (v << 24) >> 24;
const fx = (id) => D.nS + id;
// waveform -> shared id; the others are sampled spectra of their own
const WAVE_IDS = ['sine', 'triangle', 'saw', 'pulse', 'pulse', 'pulse', 'pulse', 'pulse', 'sine', 'saw', 'square', 'square', 'square', 'square'];
WAVE_IDS[28] = 'saw'; WAVE_IDS[29] = 'square';
const waveNames = PARAMS.find((p) => p.key === 'wave').options.map(([, l]) => l.replace(/^\w\d\s+/, ''));
const waveId = (w) => WAVE_IDS[w] ?? `rom:${waveNames[w]}`;
const CONFIG_WAVES = ['sine', 'triangle', 'saw', 'pulse'];
const FILTER = [['lpf', 12], ['lpf', 24], ['lpf', 24], ['lpf', 24], ['bpf', 12], ['hpf', 24]];
const LFO_WAVES = ['triangle', 'saw', 'saw', 'square', 'sample-hold'];
const DEPTHS = { cutoff: 28, resonance: 29, 'filter envelope': 32, level: 33, mix: 18 };
const FX_KIND = { flanger: 0, phaser: 1, chorus: 3, ensemble: 4, distortion: 5, overdrive: 5, drive: 5, ring: 2 };

/** Partial p of a mixed oscillator, in semitones: '~' an octave down, 1-8 the harmonic. */
const partialPitch = (p) => (p === 0 ? -12 : 12 * Math.log2(p));
/** The config of a mixed-in wave nearest to a pitch, and how far off it is (semitones). */
function nearestPartial(st) {
  let best = 0;
  for (let p = 1; p < 9; p++) if (Math.abs(partialPitch(p) - st) < Math.abs(partialPitch(best) - st)) best = p;
  return [best, Math.abs(partialPitch(best) - st)];
}
const nearestControl = (st) => { let best = 0; for (let v = 1; v < 128; v++) if (Math.abs(semitones(v) - st) < Math.abs(semitones(best) - st)) best = v; return best; };

export function programToCommon(d) {
  const c = d[14], ctl = unit(d[18]), wave = waveId(d[15]), osc = [];
  const env = (a, dec, rel) => ({ attack: unit(d[a]), decay: unit(d[dec]), sustain: d[dec] === 127 ? 1 : 0, release: unit(d[rel]) });
  const lfoOsc = unit(d[16]), depth = unit(d[17]) * (d[12] ? -1 : 1);
  const one = { on: true, wave, coarse: 0, fine: 0, level: 1 };
  if (c === 0) { const st = semitones(d[18]); one.coarse = Math.floor(st); one.fine = Math.round((st - one.coarse) * 100); }
  if (c === 1 && (wave === 'pulse' || wave === 'square')) { one.pulseWidth = ctl; one.pwmDepth = lfoOsc; }
  if (c === 2) { one.sync = true; one.control1 = ctl; }
  osc.push(one);
  // Detune: both oscillators play the waveform, but with the sampled spectra the first is a sine (manual)
  if (c === 4) { const st = semitones(d[18]), k = Math.floor(st); osc[0] = { ...one, wave: d[15] < 14 ? wave : 'sine' }; osc.push({ on: true, wave, coarse: k, fine: Math.round((st - k) * 100), level: 1 }); }
  if (c === 3) { one.level = 1 - ctl / 2; osc.push({ on: ctl > 0, wave: 'noise', coarse: 0, fine: 0, level: ctl }); }
  if (c > 4 && c < 41) { const st = partialPitch((c - 5) % 9), k = Math.round(st); osc.push({ on: ctl > 0, wave: CONFIG_WAVES[Math.floor((c - 5) / 9)], coarse: k, fine: Math.round((st - k) * 100), level: ctl }); }
  const mixed = c === 3 || (c > 4 && c < 41), [type, slope] = FILTER[d[26]];
  const morph = (k) => Object.fromEntries(Object.entries(DEPTHS).map(([n, i]) => [n, s8(d[D.morphAt(i, k)]) / 127]).filter(([, v]) => v));
  const wheel = morph(0), vel = morph(1), bend = BENDS[d[43]].startsWith('Down') ? [2, d[43] === 11 ? 12 : 24] : [Number(BENDS[d[43]]) || 0, Number(BENDS[d[43]]) || 0];
  if (d[25] && !vel.level) vel.level = 1;
  if (d[11] && !vel['filter envelope'] && d[32]) vel['filter envelope'] = 1;
  const effects = {};
  if (d[fx(0)]) effects.modulation = { type: EFFECTS[d[fx(1)]] === 'RM' ? 'Ring Modulator' : EFFECTS[d[fx(1)]], level: 1, rate: unit(d[fx(3)]) };
  if (d[fx(4)]) effects.delay = { type: d[fx(10)] ? 'Ping Pong Delay' : 'Delay', time: DELAY_MS[d[fx(6)]] / 1500, feedback: (d[fx(9)] + 1) / 4, level: unit(d[fx(12)]) };
  if (d[fx(13)]) effects.reverb = { type: `${REVERBS[d[fx(14)]]} Reverb`, time: [0.2, 0.4, 0.5, 0.7, 0.9][d[fx(14)]], level: unit(d[fx(16)]) };
  return {
    model: COMMON_MODEL, kind: 'patch', name: D.nameAt(d, D.BODY),
    voice: { mode: ['poly', 'legato', 'mono'][d[1]], portamento: { on: d[2] > 0, time: unit(d[2]) }, octave: d[0] - 2, bendUp: bend[0], bendDown: bend[1], ...(d[34] ? { unisonDetune: [0, 8, 14, 25][d[34]] } : {}) },
    osc,
    mix: { ...(mixed ? { balance: ctl - 1 } : {}), crossMod: c > 40 && c < 102 ? ctl : 0, ring: c === 102 ? ctl : 0 },
    pitch: { lfo1: c === 0 || c === 4 ? lfoOsc : 0, lfo2: 0, envDepth: c === 0 || c === 4 ? depth : 0, env: { attack: unit(d[8]), decay: unit(d[9]) }, target: c === 4 ? 'osc2' : 'osc1+2' },
    filter: { type, slope, cutoff: unit(d[28]), resonance: unit(d[29]), keyTrack: d[27] / 3, envDepth: unit(d[32]) * (d[12] ? -1 : 1), lfo1: unit(d[31]), lfo2: 0, env: env(8, 9, 10) },
    amp: { level: unit(d[33]), lfo1: 0, lfo2: 0, pan: d[44] === 60 ? 'off' : 'manual', env: env(22, 23, 24) },
    lfo: [{ wave: LFO_WAVES[d[4]], rate: unit(d[5]) }],
    velocity: { on: Object.keys(vel).length > 0, depths: vel },
    ...(Object.keys(wheel).length ? { controller: { depths: wheel } } : {}),
    ...(d[35] ? { arp: { on: true, mode: ['up', 'down', 'updown', 'random'][d[37]] } } : {}),
    ...(Object.keys(effects).length ? { effects } : {}),
    extra: { family: FAMILY, model: FAMILY, match: hashBytes(d), program: toBase64(d) },
  };
}

function exact(c, key, size, r) {
  if (c.extra?.family !== FAMILY || !c.extra[key]) return null;
  const d = fromBase64(c.extra[key]);
  if (d.length !== size) return null;
  r.mapped.push(`the whole ${key} (the same instrument)`);
  return d;
}

export function programFromCommon(c, base) {
  const r = emptyReport();
  const whole = exact(c, 'program', D.SIZE, r);
  if (whole) return { data: D.clean(whole), report: tidy(r) };
  let d = Uint8Array.from(base?.length === D.SIZE ? base : D.initProgram());
  const io = paramIO(PARAMS, r), choices = [];
  const set = (k, v, what) => io.set(d, k, v, what);
  const U = (k, v, what) => { if (num(v)) set(k, fromUnit(v), what); };
  const semi = (v) => (v === 'wide+' ? 24 : v === 'wide-' ? -24 : v ?? 0);
  const all = (c.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0);
  d.fill(0, D.nV, D.BODY); // no morphs from the sound that was there

  // ---- oscillator: the first tuned one is the waveform, the configuration takes one more thing
  if (all.length) {
    const noise = all.find((o) => o.wave === 'noise'), tuned = all.filter((o) => o.wave !== 'noise'), o1 = tuned[0] || { wave: 'sine', coarse: 0, level: 0 };
    const cents = (o) => semi(o.coarse) * 100 + (o.fine || 0), root = cents(o1), id = o1.wave || 'saw';
    const feats = io.param('wave').options.map(([value, label]) => ({ value, label, id: value < 4 ? ['sine', 'triangle', 'saw', 'pulse'][value] : value === 10 ? 'square' : null }));
    const own = String(id).startsWith('rom:') ? waveNames.indexOf(id.slice(4)) : -1;
    if (own >= 0) set('wave', own, 'Waveform');
    else if (id === 'supersaw') { set('wave', 2); r.approximated.push('Super saw → saw with unison'); } else set('wave', placeFeatureReported(r, choices, 'Waveform', 'osc-wave', id === 'square' ? 'pulse' : id, feats, 'saw', { param: 'wave' }));
    const base12 = Math.round(root / 1200), octave = Math.max(-2, Math.min(2, base12 + (c.voice?.octave || 0)));
    set('octave', 2 + octave, octave ? 'Octave shift' : null);
    const rest = root / 100 - 12 * base12, ring = Math.abs(c.mix?.ring || 0), fm = Math.abs(c.mix?.crossMod || 0), o2 = tuned[1];
    const options = []; // [weight, what, apply]
    if (o2) options.push([0.5 + (o2.level ?? 1) / 2, 'Oscillator 2', () => {
      const st = (cents(o2) - root) / 100, w2 = o2.wave === 'square' ? 'pulse' : o2.wave, [p, off] = nearestPartial(st), mixWave = CONFIG_WAVES.indexOf(w2);
      const own2 = id === 'sine' && String(w2).startsWith('rom:') ? waveNames.indexOf(w2.slice(4)) : -1;
      if (own2 > 13) { set('wave', own2, 'Waveform'); set('config', 4); set('control', nearestControl(Math.abs(st)), 'Oscillator 2 detune'); } else if (w2 === (id === 'square' ? 'pulse' : id) && (off > 0.02 || (o2.level ?? 1) > 0.9) && Math.abs(st) <= 60 && Math.abs(st) > 0.005) {
        set('config', 4); set('control', nearestControl(Math.abs(st)), 'Oscillator 2 detune'); if (st < 0) r.approximated.push('Oscillator 2 below oscillator 1 → above it');
      } else {
        set('config', 5 + 9 * (mixWave < 0 ? 2 : mixWave) + p);
        U('control', num(c.mix?.balance) ? Math.min(1, c.mix.balance + 1) : (o2.level ?? 1) / Math.max(0.01, Math.max(o1.level ?? 1, o2.level ?? 1)));
        if (mixWave < 0) r.approximated.push(`Oscillator 2 waveform ${String(o2.wave).replace('rom:', '')} → saw`); else r.mapped.push('Oscillator 2');
        if (off > 0.02) r.approximated.push(`Oscillator 2 pitch → the nearest partial (${CONFIGS[5 + p][1].replace(/^.*, /, '')})`);
      }
    }]);
    if (noise) options.push([o2 ? (noise.level ?? 1) / 2 : 1, 'Noise', () => { set('config', 3); U('control', o1.level === 0 ? 1 : noise.level ?? 1, 'Noise'); }]);
    if (fm) options.push([0.4 + fm, 'Cross modulation', () => { set('config', 53); U('control', fm); r.approximated.push('Cross modulation → FM with a sine at the same pitch'); }]);
    if (ring) options.push([0.4 + ring, 'Ring modulation', () => { set('config', 102); U('control', ring); r.approximated.push('Ring modulation → amplitude modulation'); }]);
    if (o1.sync) options.push([0.9, 'Sync', () => { set('config', 2); U('control', o1.control1 ?? 0.3, 'Sync'); }]);
    if (id === 'pulse' && (o1.pulseWidth > 0 || o1.pwmDepth)) options.push([0.3 + Math.abs(o1.pwmDepth || 0), 'Pulse width', () => { set('config', 1); U('control', o1.pulseWidth ?? 0, 'Pulse width'); U('oscLfo', Math.abs(o1.pwmDepth || 0)); }]);
    options.sort((a, b) => b[0] - a[0]);
    set('oscLfo', 0); set('oscEnv', 0);
    if (options.length) { options[0][2](); for (const [, what] of options.slice(1)) r.dropped.push(`${what} (the oscillator has one configuration)`); if (Math.abs(rest) > 0.01) r.dropped.push('Oscillator 1 pitch between octaves'); } else {
      set('config', 0); let st = rest;
      if (root >= 0 && root <= 6000) { st = root / 100; set('octave', 2 + Math.max(-2, Math.min(2, c.voice?.octave || 0))); } else if (st < 0) { st += 12; set('octave', Math.max(0, 1 + octave)); }
      set('control', nearestControl(Math.max(0, st)), st ? 'Oscillator pitch' : null);
    }
    if (tuned.length > 2) r.dropped.push(`${tuned.length - 2} oscillator(s) beyond two`);
  }
  const pitched = d[14] === 0 || d[14] === 4;
  if (c.pitch) {
    if (pitched) { U('oscLfo', Math.abs(c.pitch.lfo1 || 0), c.pitch.lfo1 ? 'LFO to pitch' : null); U('oscEnv', Math.abs(c.pitch.envDepth || 0), c.pitch.envDepth ? 'Pitch envelope' : null); } else if (c.pitch.lfo1 || c.pitch.envDepth) r.dropped.push('Pitch modulation (only in the configurations Pitch and Detune)');
    if (c.pitch.lfo2) r.dropped.push('LFO 2 (one LFO)');
  }

  const v = c.voice || {};
  if (v.mode) set('mode', { mono: 2, unison: 2, legato: 1 }[v.mode] ?? 0, 'Play mode');
  set('unison', v.unisonDetune ? (v.unisonDetune < 11 ? 1 : v.unisonDetune < 20 ? 2 : 3) : v.mode === 'unison' || all[0]?.wave === 'supersaw' ? 2 : 0, v.unisonDetune || v.mode === 'unison' ? 'Unison' : null);
  if (v.portamento) U('glide', v.portamento.on === false ? 0 : v.portamento.time ?? 0, 'Glide');
  if (num(v.bendUp)) {
    const steps = BENDS.map((b, i) => (i === 0 ? 0 : i < 11 ? Number(b) : 99));
    let k = steps.reduce((b, s, i) => (Math.abs(s - v.bendUp) < Math.abs(steps[b] - v.bendUp) ? i : b), 0);
    if (v.bendUp === 2 && (v.bendDown === 12 || v.bendDown === 24)) k = v.bendDown === 12 ? 11 : 12; else if (steps[k] !== v.bendUp || (num(v.bendDown) && v.bendDown !== v.bendUp)) r.approximated.push('Bend range');
    set('bend', k, 'Bend range');
  }

  const f = c.filter || {};
  if (f.type) {
    const feats = FILTERS.map((label, value) => ({ value, label, id: ['lpf', null, null, null, 'bpf', 'hpf'][value] }));
    const at = placeFeatureReported(r, choices, 'Filter type', 'filter-type', f.type, feats, 'lpf', { param: 'filterType' }), want = f.slope ?? 24;
    set('filterType', at === 0 && want >= 18 ? 1 : at);
    const got = FILTER[d[26]][1]; if (f.slope && f.slope !== got) r.approximated.push(`${f.slope} dB slope → ${got} dB`);
  } else if (c.osc) { set('filterType', 1); set('freq', 127); }
  U('freq', f.cutoff, 'Filter frequency'); U('resonance', f.resonance, 'Resonance'); set('drive', 0);
  if (num(f.keyTrack)) { set('track', Math.max(0, Math.min(3, Math.round(f.keyTrack * 3))), 'Filter keyboard track'); }
  if (num(f.envDepth)) set('filterEnv', fromUnit(Math.abs(f.envDepth)), 'Filter envelope amount');
  U('filterLfo', Math.abs(f.lfo1 || 0), f.lfo1 ? 'LFO to filter' : null); if (f.lfo2) r.dropped.push('LFO 2 (one LFO)');
  const env = (e, pre, what) => {
    if (!e) return;
    U(`${pre}Attack`, e.attack); U(`${pre}Release`, Math.min(0.99, e.release ?? 0));
    const s = e.sustain ?? 1;
    if (s >= 0.5) set(`${pre}Decay`, 127); else U(`${pre}Decay`, Math.min(126 / 127, e.decay ?? 0.5));
    if (s > 0 && s < 1) r.approximated.push(`${what} sustain → ${s >= 0.5 ? 'full' : 'none'}`);
    r.mapped.push(what);
  };
  const useFilterEnv = f.env && (f.envDepth || !c.pitch?.envDepth);
  if (useFilterEnv) env(f.env, 'm', 'Filter envelope');
  else if (c.pitch?.env && c.pitch.envDepth) { U('mAttack', c.pitch.env.attack); U('mDecay', Math.min(126 / 127, c.pitch.env.decay ?? 0.3), 'Pitch envelope'); }
  const main = useFilterEnv ? f.envDepth : c.pitch?.envDepth;
  if (num(main)) set('mInvert', main < 0 ? 1 : 0); if (num(f.envDepth) && pitched && c.pitch?.envDepth && f.envDepth && Math.sign(f.envDepth) !== Math.sign(c.pitch.envDepth)) r.approximated.push('Pitch envelope direction (one envelope for pitch and filter)');
  env(c.amp?.env, 'a', 'Amplifier envelope'); U('level', c.amp?.level, 'Output level');
  if (c.amp?.lfo1 || c.amp?.lfo2) r.dropped.push('LFO to level'); if (c.amp?.pan === 'auto') r.dropped.push('Auto pan');

  const l = c.lfo?.[0];
  if (l) {
    set('lfoSync', 0); set('lfoEnv', 0); U('lfoRate', l.rate, 'LFO rate');
    if (l.wave) set('lfoWave', placeFeatureReported(r, choices, 'LFO waveform', 'lfo-wave', l.wave, io.param('lfoWave').options.map(([value, label]) => ({ value, label, id: ['triangle', 'saw', null, 'square', 'sample-hold'][value] })), 'triangle', { param: 'lfoWave' }));
    if (l.fade) r.dropped.push('LFO fade');
  }
  set('vibrato', 0);
  const velocity = c.velocity?.on === false ? {} : c.velocity?.depths || {};
  set('aVelocity', 0); set('mVelocity', 0);
  [[velocity, 1, 'Velocity'], [c.controller?.depths || {}, 0, 'Mod wheel']].forEach(([list, k, what]) => {
    for (const [n, x] of Object.entries(list)) {
      if (!num(x) || !x) continue;
      if (k === 1 && x > 0 && n === 'level') { set('aVelocity', 1, 'Velocity to level'); continue; }
      const i = DEPTHS[n];
      if (i == null || (n === 'mix' && d[14] < 3)) { r.dropped.push(`${what} to ${n}`); continue; }
      d[D.morphAt(i, k)] = Math.max(-127, Math.min(127, Math.round(x * 127))) & 255; r.mapped.push(`${what} to ${n}`);
    }
  });
  if (c.arp?.on) { set('arpOn', 1, 'Arpeggiator'); const m = { up: 0, down: 1, updown: 2, random: 3 }[c.arp.mode]; if (m != null) set('arpDir', m); } else set('arpOn', 0);

  const e = c.effects || {}; set('fxOn', 0); set('delayOn', 0); set('reverbOn', 0);
  for (const [k, x] of Object.entries(e)) {
    if (!x || (x.level ?? 0) <= 0) continue;
    const kind = k === 'delay' || k === 'reverb' ? k : effectKind(x.type || k), t = String(x.type || '').toLowerCase();
    if (kind === 'reverb') {
      const room = t.includes('room') ? 0 : t.includes('stage') ? (t.includes('2') ? 2 : 1) : t.includes('hall') ? (t.includes('2') ? 4 : 3) : num(x.time) ? Math.min(4, Math.floor(x.time * 5)) : 3;
      set('reverbOn', 1, 'Reverb'); set('reverbType', room); U('reverbMix', x.level);
    } else if (kind === 'delay') {
      set('delayOn', 1, 'Delay'); set('delaySync', 0); U('delayMix', x.level); set('pingPong', t.includes('ping') ? 1 : 0);
      if (num(x.time)) { const ms = x.time * 1500; set('delayTime', DELAY_MS.reduce((b, y, i) => (Math.abs(y - ms) < Math.abs(DELAY_MS[b] - ms) ? i : b), 0)); }
      if (num(x.feedback)) set('feedback', Math.max(0, Math.min(3, Math.round(x.feedback * 4) - 1)));
    } else {
      const at = /ensemble/.test(t) ? 4 : /ring/.test(t) ? 2 : FX_KIND[kind];
      if (at == null || d[fx(0)]) { r.dropped.push(`Effect ${x.type || k}`); continue; }
      set('fxOn', 1); set('fxType', at, `Effect ${EFFECTS[at]}`); U('fxRate', x.rate);
    }
  }
  if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
  if (c.name) d = D.withName(d, D.BODY, c.name);
  return { data: D.clean(d), report: tidy(r), choices };
}

export function perfToCommon(d) {
  const mask = d[3], on = [0, 1, 2, 3].filter((s) => (mask >> s) & 1), first = on[0] ?? 0;
  return {
    ...programToCommon(D.slotProgram(d, first)), kind: 'performance', name: D.nameAt(d, D.PERF_NAME),
    parts: SLOTS.map((l, s) => ({ part: s + 1, name: `Slot ${l}: ${WAVE_TEXT[d[D.PERF_SOUND + s * D.BODY + 15]]}`, on: !!((mask >> s) & 1), channel: null })),
    extra: { family: FAMILY, model: FAMILY, match: hashBytes(d), performance: toBase64(d) },
  };
}
export function perfFromCommon(c, base) {
  const r = emptyReport();
  const whole = exact(c, 'performance', D.PERF_SIZE, r);
  if (whole) return { data: whole, report: tidy(r) };
  let d = Uint8Array.from(base?.length === D.PERF_SIZE ? base : D.initPerf());
  const res = programFromCommon(c, D.initProgram());
  d.set(res.data.subarray(0, D.BODY), D.PERF_SOUND); d[3] = 1; d[1] = 0;
  if (c.name) d = D.withName(d, D.PERF_NAME, c.name);
  res.report.approximated.push('One sound: slot A plays it, the other slots are off');
  return { data: d, report: res.report, choices: [] };
}
