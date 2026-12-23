// Nord Electro 2 programs <-> the shared synth model (core/mainlib/common.js). An organ is nine sine partials at the
// drawbars' pitches; a piano is a sampled wave by name. Between Electro 2 editors a program comes back exactly from `extra`.
import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import * as D from './clavia-nordelectro2-data.js';
import { PIANOS, pianoName, describeProgram } from './clavia-nordelectro2-params.js';

const FAMILY = 'clavia-nordelectro2';
const SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36];
const MODS = ['ring', 'pan', 'tremolo', 'wah', 'wah', 'auto-wah'], FXS = ['phaser', 'phaser', 'flanger', 'flanger', 'chorus', 'chorus'];
const KIND_CATS = ['none', 'ac-piano', 'el-piano', 'el-piano', 'keyboards', 'ac-piano', 'ac-piano', 'none'];
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const isOrgan = (d) => d[D.INSTRUMENT] === 1;
const on = (d, k) => d[D.ON[k][isOrgan(d) ? 0 : 1]] === 1;

export const programCategory = (d) => (isOrgan(d) ? 'organ' : KIND_CATS[d[D.PIANO]] ?? 'none');

export function programToCommon(d) {
  const organ = isOrgan(d), oct = (d[organ ? D.OCT_UP : D.OCT_PIANO] || 0) - 2;
  const osc = organ ? SEMIS.map((s, n) => ({ on: d[D.drawbar(n)] > 0, wave: 'sine', coarse: s, fine: 0, level: d[D.drawbar(n)] / 8 })) : [{ on: true, wave: `rom:${pianoName(d[D.PIANO])}`, coarse: 0, fine: 0, level: 1 }];
  const effects = {
    ...(on(d, 'fx') ? { modulation: { type: FXS[d[D.FX]], rate: unit(d[D.FX + 1]), level: unit(d[D.FX + 2]) } } : on(d, 'mod') ? { modulation: { type: MODS[d[D.MOD]], rate: unit(d[D.MOD + 1]), level: unit(d[D.MOD + 2]) } } : {}),
    ...(on(d, 'drive') ? { distortion: { type: 'overdrive', level: unit(d[D.DRIVE]) } } : {}),
    ...(on(d, 'rotary') ? { rotary: { type: 'rotary', level: 1 } } : {}),
  };
  return {
    model: COMMON_MODEL, kind: 'patch', name: describeProgram(d), voice: { mode: 'poly', octave: oct }, osc,
    amp: { level: unit(d[D.LEVEL]), lfo1: 0, lfo2: 0, pan: on(d, 'mod') && d[D.MOD] === 1 ? 'auto' : 'off', env: { attack: 0, decay: 0, sustain: 1, release: 0 } },
    ...(on(d, 'eq') ? { tone: { bass: bipolar(d[D.BASS]), treble: bipolar(d[D.TREBLE]) } } : {}),
    effects, extra: { family: FAMILY, model: FAMILY, match: hashBytes(d), program: toBase64(d) },
  };
}

/** Which kind of piano a sampled wave's name means, or -1. */
function pianoOf(wave) {
  const t = String(wave).replace(/^(rom|sample):/, '');
  const same = PIANOS.indexOf(t);
  if (same >= 0) return same;
  const rules = [[/clav/i, 4], [/wur/i, 3], [/(elec|el\.?)\s*(tric)?\s*gr|cp-?[78]0/i, 1], [/rhod|e\.?\s*p(ia)?no|\bep\b|tine|suitcase/i, 2], [/piano|pno|grand/i, 5]];
  return (rules.find(([re]) => re.test(t)) || [0, -1])[1];
}

export function programFromCommon(c, base) {
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) {
    const d = fromBase64(c.extra.program);
    if (d.length === D.SIZE) { r.mapped.push('the whole program (the same instrument)'); return { data: D.clean(d), report: tidy(r), choices: [] }; }
  }
  const d = Uint8Array.from(base?.length === D.SIZE ? base : D.initProgram());
  const all = (c.osc || []).filter((o) => o && o.on !== false);
  const rom = all.find((o) => /^(rom|sample):/.test(o.wave || '')), piano = rom ? pianoOf(rom.wave) : -1;
  const organ = !rom || (piano < 0 && /organ|drawb/i.test(rom.wave));
  d[D.INSTRUMENT] = organ ? 1 : 0;
  if (organ) {
    const bars = Array(9).fill(0);
    let far = false;
    for (const o of all) {
      if (o.wave === 'noise') { r.dropped.push('Noise'); continue; }
      const semi = num(o.coarse) ? o.coarse : 0, near = SEMIS.map((s, n) => [Math.abs(s - semi), n]).sort((a, b) => a[0] - b[0])[0];
      if (near[0]) far = true;
      bars[near[1]] = Math.max(bars[near[1]], Math.round(8 * Math.min(1, o.level ?? 1)));
      if (o.wave !== 'sine') far = true;
    }
    if (rom) { bars.fill(0); [8, 8, 8].forEach((v, n) => { bars[n] = v; }); far = true; }
    if (bars.some(Boolean)) bars.forEach((v, n) => { d[D.drawbar(n)] = v; });
    (far ? r.approximated : r.mapped).push(far ? 'Oscillators → drawbars (sine tones at fixed pitches)' : 'Drawbars');
  } else {
    d[D.PIANO] = piano < 0 ? 2 : piano; d[D.SUBTYPE] = 0;
    (piano < 0 ? r.approximated : r.mapped).push(piano < 0 ? `${rom.wave.replace(/^\w+:/, '')} → ${pianoName(2)}` : 'Piano');
    if (all.length > 1) r.dropped.push(`${all.length - 1} oscillator(s) beyond the piano`);
  }
  if (num(c.voice?.octave)) { d[organ ? D.OCT_UP : D.OCT_PIANO] = 2 + Math.max(-2, Math.min(2, Math.round(c.voice.octave))); r.mapped.push('Octave'); }
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('Mono and unison (always polyphonic)');
  if (num(c.amp?.level)) { d[D.LEVEL] = fromUnit(c.amp.level); r.mapped.push('Output level'); }
  const turn = (k, v) => { d[D.ON[k][organ ? 0 : 1]] = v ? 1 : 0; };
  for (const k of Object.keys(D.ON)) turn(k, false);
  if (c.tone && (num(c.tone.bass) || num(c.tone.treble))) { d[D.BASS] = fromBipolar(c.tone.bass); d[D.TREBLE] = fromBipolar(c.tone.treble); turn('eq', true); r.mapped.push('Bass and treble'); }
  for (const [k, e] of Object.entries(c.effects || {})) {
    if (!e || (e.level ?? 0) <= 0) continue;
    const t = String(e.type || k).toLowerCase();
    const fx = /phas/.test(t) ? 0 : /flang/.test(t) ? 2 : /chor|ensemble/.test(t) ? 4 : -1;
    const mod = /ring/.test(t) ? 0 : /pan/.test(t) ? 1 : /trem/.test(t) ? 2 : /auto-?\s*wah|touch/.test(t) ? 5 : /wah/.test(t) ? 4 : -1;
    const put = (at, type) => { d[at] = type; if (num(e.rate)) d[at + 1] = fromUnit(e.rate); d[at + 2] = fromUnit(e.level); r.mapped.push(`Effect ${t}`); };
    if (fx >= 0) { put(D.FX, fx); turn('fx', true); } else if (/rotary|leslie/.test(t)) { turn('rotary', true); r.mapped.push('Rotary speaker'); } else if (mod >= 0) { put(D.MOD, mod); turn('mod', true); } else if (/dist|drive|fuzz|amp/.test(t)) { d[D.DRIVE] = fromUnit(e.level); turn('drive', true); r.mapped.push('Overdrive'); } else r.dropped.push(`Effect ${e.type || k}`);
  }
  if (c.filter) r.dropped.push('Filter (none on the Nord Electro 2)');
  if (c.amp?.env && (c.amp.env.attack > 0.05 || c.amp.env.sustain < 0.95)) r.dropped.push('Envelopes (none on the Nord Electro 2)');
  if (c.lfo?.length) r.dropped.push('LFOs');
  return { data: D.clean(d), report: tidy(r), choices: [] };
}
