// Nord Electro 3 / 3 HP / 4 programs <-> the shared synth model (core/mainlib/common.js). An organ is nine sine partials at the
// drawbars' pitches; a piano or sample is a sampled wave by type and model number. Between Electro 3 editors a program
// comes back exactly from `extra`.
import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import * as D from './clavia-nordelectro3-data.js';
import { AMPS, REVERBS, pianoTypes } from './clavia-nordelectro3-params.js';

const FAMILY = 'clavia-nordelectro3';
const SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36];
/** Which of those pitches a VX or Farf register has (the mixtures at their lowest tone, the two VX filters at none). */
const PITCH = { v: [-12, 0, 12, 24, 7 + 12, 28, 36, null, null], f: [-12, -12, 0, 0, 0, 0, 12, 12, 19] };
const MODS = ['tremolo', 'tremolo', 'tremolo', 'pan', 'pan', 'pan', 'auto-wah', 'wah', 'ring'], FXS = ['phaser', 'phaser', 'phaser', 'flanger', 'flanger', 'flanger', 'chorus', 'chorus', 'chorus'];
const CATS = ['ac-piano', 'ac-piano', 'el-piano', 'el-piano', 'keyboards', 'none'];
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const clean = (n) => n.replace(/ \d$/, '');

export function translator(F, hp, family = FAMILY) {
  const g = (d, id) => D.get(d, F[id]), w = (d, id, v) => D.set(d, F[id], v);
  const isOrgan = (d) => g(d, 'inst') === 0, on = (d, k) => g(d, `${k}On${isOrgan(d) ? 'O' : 'P'}`) === 1;
  const letter = (d) => 'bfv'[g(d, 'organ')], preset = (d) => g(d, `sel${letter(d).toUpperCase()}`) + 1;
  const TYPES = pianoTypes(hp), octaveOf = (d, p) => (F.octB1 ? `oct${letter(d).toUpperCase()}${p}` : `octave${p}`), model = (t) => (F.m ? 'm' : `m${t}`);
  const category = (d) => (isOrgan(d) ? 'organ' : CATS[g(d, 'type')]);

  function toCommon(d) {
    const organ = isOrgan(d), l = letter(d), p = preset(d), t = g(d, 'type'), oct = g(d, organ ? octaveOf(d, p) : t === 5 ? 'octSamp' : 'octPiano') - 2;
    const pitch = PITCH[l] || SEMIS, bars = D.range(9).map((n) => g(d, `${l}${n + 1}${p}`) / F[`${l}1${p}`].max);
    const osc = organ ? pitch.flatMap((s, n) => (s == null ? [] : [{ on: bars[n] > 0, wave: 'sine', coarse: s, fine: 0, level: bars[n] }]))
      : [{ on: true, wave: `rom:${TYPES[t]} ${g(d, model(t)) + 1}`, coarse: 0, fine: 0, level: 1 }];
    const amp = AMPS[g(d, 'amp')], delay = hp && g(d, 'delay') === 1;
    const effects = {
      ...(on(d, 'fx2') ? { modulation: { type: FXS[g(d, 'fx2')], rate: unit(g(d, 'rate2')), level: (g(d, 'fx2') % 3 + 1) / 3 } } : on(d, 'fx1') ? { modulation: { type: MODS[g(d, 'fx1')], rate: unit(g(d, 'rate1')), level: g(d, 'fx1') < 6 ? (g(d, 'fx1') % 3 + 1) / 3 : 0.5 } } : {}),
      ...(on(d, 'amp') ? (amp === 'Rotary' ? { rotary: { type: 'rotary', level: 1 } } : amp === 'Comp' ? { compressor: { type: 'compressor', level: unit(g(d, 'drive')) } } : { distortion: { type: 'overdrive', level: unit(g(d, 'drive')) } }) : {}),
      ...(on(d, 'verb') ? (delay ? { delay: { type: 'delay', level: unit(g(d, 'wet')), feedback: (g(d, 'verb') + 1) / 6, time: unit(g(d, 'time')) } } : { reverb: { type: clean(REVERBS[g(d, 'verb')]).toLowerCase(), level: unit(g(d, 'wet')) } }) : {}),
    };
    const a = g(d, 'attack'), r = g(d, 'release'), env = organ || t !== 5 ? { attack: 0, decay: 0, sustain: 1, release: 0 } : { attack: a & 1 ? 0.4 : 0, decay: 0, sustain: 1, release: [0, 0.25, 0.45, 0.65][r] };
    return {
      model: COMMON_MODEL, kind: 'patch', name: D.nameOf(d), voice: { mode: 'poly', octave: oct }, osc,
      amp: { level: unit(g(d, 'gain')), lfo1: 0, lfo2: 0, pan: on(d, 'fx1') && MODS[g(d, 'fx1')] === 'pan' ? 'auto' : 'off', env },
      ...(on(d, 'eq') ? { tone: { bass: bipolar(g(d, 'bass')), treble: bipolar(g(d, 'high')) } } : {}),
      ...(!organ && t === 5 ? { velocity: { on: a > 1, depths: a > 1 ? { level: 1 } : {} } } : {}),
      effects, extra: { family, model: family, match: hashBytes(d), program: toBase64(d) },
    };
  }

  /** [type, model or null] a sampled wave's name means, or null. */
  function pianoOf(wave) {
    const t = String(wave).replace(/^(rom|sample):/, ''), same = /^(.*) (\d+)$/.exec(t), k = same ? TYPES.indexOf(same[1]) : -1;
    if (k >= 0 && Number(same[2]) <= 50) return [k, Number(same[2]) - 1];
    const rules = [[/clav|harpsi|hps/i, 4], [/wur/i, 3], [/rhod|e\.?\s*p(ia)?no|\bep\b|tine|suitcase|(elec|el\.?)(tric)?\s*p/i, 2], [/upright|honky/i, 1], [/piano|pno|grand/i, 0]];
    const r = rules.find(([re]) => re.test(t));
    return r ? [r[1], null] : null;
  }

  function fromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.family === family && c.extra.program) {
      const d = fromBase64(c.extra.program);
      if (d.length === D.SIZE) { r.mapped.push('the whole program (the same instrument)'); return { data: d, report: tidy(r), choices: [] }; }
    }
    const d = base?.length === D.SIZE ? Uint8Array.from(base) : D.init(F);
    const all = (c.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0);
    const rom = all.find((o) => /^(rom|sample):/.test(o.wave || '')), piano = rom ? pianoOf(rom.wave) : null;
    const organ = !rom || (!piano && /organ|drawb/i.test(rom.wave));
    w(d, 'inst', organ ? 0 : 1);
    let t = 0;
    if (organ) {
      const bars = Array(9).fill(0);
      let far = false;
      for (const o of all) {
        if (o.wave === 'noise') { r.dropped.push('Noise'); continue; }
        const semi = num(o.coarse) ? o.coarse : 0, near = SEMIS.map((s, n) => [Math.abs(s - semi), n]).sort((x, y) => x[0] - y[0])[0];
        if (near[0] || o.wave !== 'sine') far = true;
        bars[near[1]] = Math.max(bars[near[1]], Math.round(8 * Math.min(1, o.level ?? 1)));
      }
      if (rom) { bars.fill(0).fill(8, 0, 3); far = true; }
      w(d, 'organ', 0); w(d, 'split', 0); w(d, 'selB', 1);
      if (bars.some(Boolean)) bars.forEach((v, n) => w(d, `b${n + 1}2`, v));
      (far ? r.approximated : r.mapped).push(far ? 'Oscillators → drawbars (sine tones at fixed pitches)' : 'Drawbars');
    } else {
      t = piano ? piano[0] : 5; w(d, 'type', t); w(d, model(t), piano?.[1] ?? 0); if (F.m) D.setSoundId(F, d, 0);
      if (piano?.[1] != null) r.mapped.push('Type and model number'); else r.approximated.push(`${rom.wave.replace(/^\w+:/, '')} → ${TYPES[t]} 1`);
      if (all.length > 1) r.dropped.push(`${all.length - 1} oscillator(s) beyond the sample`);
    }
    if (num(c.voice?.octave)) { w(d, organ ? octaveOf(d, 2) : t === 5 ? 'octSamp' : 'octPiano', 2 + Math.max(-2, Math.min(2, Math.round(c.voice.octave)))); r.mapped.push('Octave'); }
    if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('Mono and unison (always polyphonic)');
    if (num(c.amp?.level)) { w(d, 'gain', fromUnit(c.amp.level)); r.mapped.push('Gain'); }
    const turn = (k, v) => w(d, `${k}On${organ ? 'O' : 'P'}`, v ? 1 : 0);
    for (const k of ['eq', 'fx1', 'fx2', 'amp', 'verb']) turn(k, false);
    if (c.tone && (num(c.tone.bass) || num(c.tone.treble))) { w(d, 'bass', fromBipolar(c.tone.bass ?? 0)); w(d, 'high', fromBipolar(c.tone.treble ?? 0)); w(d, 'mid', 64); turn('eq', true); r.mapped.push('Bass and treble'); }
    for (const [k, e] of Object.entries(c.effects || {})) {
      if (!e || (e.level ?? 0) <= 0) continue;
      const name = String(e.type || k).toLowerCase(), third = Math.max(0, Math.min(2, Math.ceil(e.level * 3) - 1)), ok = () => r.mapped.push(`Effect ${name}`);
      const fx2 = /phas/.test(name) ? 0 : /flang/.test(name) ? 3 : /chor|ensemble/.test(name) ? 6 : -1;
      const fx1 = /trem/.test(name) ? third : /pan/.test(name) ? 3 + third : /auto-?\s*wah|touch|envelope/.test(name) ? 6 : /wah/.test(name) ? 7 : /ring/.test(name) ? 8 : -1;
      if (fx2 >= 0) { w(d, 'fx2', fx2 + third); if (num(e.rate)) w(d, 'rate2', fromUnit(e.rate)); turn('fx2', true); ok(); }
      else if (fx1 >= 0) { w(d, 'fx1', fx1); if (num(e.rate)) w(d, 'rate1', fromUnit(e.rate)); turn('fx1', true); ok(); }
      else if (/rotary|leslie/.test(name)) { w(d, 'amp', 4); turn('amp', true); ok(); }
      else if (/comp/.test(name)) { w(d, 'amp', 3); w(d, 'drive', fromUnit(e.level)); turn('amp', true); ok(); }
      else if (/dist|drive|fuzz|amp/.test(name)) { w(d, 'amp', 2); w(d, 'drive', fromUnit(e.level)); turn('amp', true); ok(); }
      else if ((hp && /delay|echo/.test(name)) || /rev|room|stage|hall|plate/.test(name) || k === 'reverb') {
        if (g(d, `verbOn${organ ? 'O' : 'P'}`)) { r.dropped.push(`Effect ${name} (delay and reverb share one unit)`); continue; }
        const echo = hp && /delay|echo/.test(name);
        if (hp) w(d, 'delay', echo ? 1 : 0);
        w(d, 'wet', fromUnit(e.level)); w(d, 'verb', echo ? Math.max(0, Math.min(4, Math.round((e.feedback ?? 0.3) * 6) - 1)) : /soft/.test(name) ? (/hall/.test(name) ? 4 : 3) : /room/.test(name) ? 0 : /stage|plate/.test(name) ? 1 : 2);
        if (echo && num(e.time)) w(d, 'time', fromUnit(e.time));
        turn('verb', true); ok();
      } else r.dropped.push(`Effect ${e.type || k}`);
    }
    if (c.filter) r.dropped.push(`Filter (none on the Nord Electro)`);
    const env = c.amp?.env;
    if (env && !organ && t === 5) { w(d, 'attack', (env.attack > 0.2 ? 1 : 0) + (c.velocity?.on && c.velocity.depths?.level ? 2 : 0)); w(d, 'release', env.release > 0.55 ? 3 : env.release > 0.35 ? 2 : env.release > 0.1 ? 1 : 0); r.approximated.push('Envelope → Samp Env steps'); }
    else if (env && (env.attack > 0.05 || env.sustain < 0.95)) r.dropped.push('Envelopes (only samples have steps for them)');
    if (c.lfo?.length) r.dropped.push('LFOs');
    return { data: D.withName(d, c.name || 'Untitled'), report: tidy(r), choices: [] };
  }
  return { toCommon, fromCommon, category };
}
