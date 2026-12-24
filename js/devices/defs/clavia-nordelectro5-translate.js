// Nord Electro 5 programs <-> the shared synth model (core/mainlib/common.js). A program translates as the first part that is
// on: an organ is nine sine partials at the drawbars' pitches, a piano or sample a sampled wave by type and number. Between
// two Electro 5 a program comes back exactly from `extra`.
import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import * as D from './clavia-nordelectro5-data.js';
import { PIANOS, AMPS, REVERBS } from './clavia-nordelectro5-params.js';

const FAMILY = 'clavia-nordelectro5';
const SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36];
/** Which pitches a Vx or Farf register has (the mixtures at their lowest tone, the two Vx filters at none). */
const PITCH = { b: SEMIS, p: SEMIS, v: [-12, 0, 12, 24, 19, 28, 36, null, null], f: [-12, -12, 0, 0, 0, 0, 12, 12, 19] };
const MODS = ['tremolo', 'tremolo', 'tremolo', 'pan', 'pan', 'pan', 'wah', 'ring'], FXS = ['phaser', 'phaser', 'flanger', 'chorus', 'chorus', 'vibe'];
const CATS = ['ac-piano', 'ac-piano', 'el-piano', 'el-piano', 'keyboards', 'keyboards'];
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const g = D.read, w = D.write;
/** The part a program translates as: 0 Lower, 1 Upper. */
const mainPart = (d) => (g(d, 'onL') || !g(d, 'onU') ? 0 : 1);
const engine = (d) => Math.min(2, g(d, mainPart(d) ? 'upper' : 'lower'));
export const programCategory = (d) => ['organ', CATS[g(d, 'type')] || 'none', 'none'][engine(d)];

export function programToCommon(d) {
  const i = mainPart(d), e = engine(d), on = (k, p = k) => g(d, `${k}On`) === 1 && g(d, `${p}Part`) === i;
  const x = D.organOf(d), both = g(d, 'split') && !g(d, 'lower') && !g(d, 'upper') && g(d, 'onL') && g(d, 'onU'), two = both ? i + 1 : D.presetOf(d);
  const level = (n) => (x === 'f' ? (g(d, `f${n}${two}`) > 3 ? 1 : 0) : g(d, `${x}${n}${two}`) / 8);
  const osc = e === 0 ? PITCH[x].flatMap((s, n) => (s == null ? [] : [{ on: level(n + 1) > 0, wave: 'sine', coarse: s, fine: 0, level: level(n + 1) }]))
    : [{ on: true, wave: e === 1 ? `rom:${PIANOS[g(d, 'type')] ?? PIANOS[0]} ${g(d, 'm') + 1}` : `sample:Sample ${g(d, 'sample')}`, coarse: 0, fine: 0, level: 1 }];
  const amp = AMPS[g(d, 'amp')], rel = g(d, 'release'), type1 = g(d, 'fx1');
  const effects = {
    ...(on('fx2') ? { modulation: { type: FXS[g(d, 'fx2')], rate: unit(g(d, 'rate2')), level: g(d, 'deep') ? 1 : 0.5 } } : on('fx1') ? { modulation: { type: MODS[type1], rate: unit(g(d, 'rate1')), level: type1 < 6 ? ((type1 % 3) + 1) / 3 : 0.5 } } : {}),
    ...(on('amp') ? (amp === 'Rotary' ? { rotary: { type: 'rotary', level: 1 } } : amp === 'Compressor' ? { compressor: { type: 'compressor', level: unit(g(d, 'drive')) } } : { distortion: { type: 'overdrive', level: unit(g(d, 'drive')) } }) : {}),
    ...(on('del') ? { delay: { type: g(d, 'pong') ? 'ping-pong delay' : 'delay', level: unit(g(d, 'delWet')), feedback: g(d, 'feedback') / 4, time: 1 - unit(g(d, 'tempo')) } } : {}),
    ...(g(d, 'verbOn') ? { reverb: { type: REVERBS[g(d, 'verb')].toLowerCase(), level: unit(g(d, 'wet')) } } : {}),
  };
  const env = e !== 2 ? { attack: 0, decay: 0, sustain: 1, release: 0 } : { attack: unit(g(d, 'attack')), decay: rel < 64 ? unit(rel, 63) : 0, sustain: rel < 64 ? 0 : 1, release: rel > 64 ? unit(rel - 65, 62) : 0 };
  const eq = g(d, 'eqOn') === 1 && (g(d, 'eqPart') === 2 || g(d, 'eqPart') === i);
  return {
    model: COMMON_MODEL, kind: 'patch', name: D.nameOf(d), voice: { mode: 'poly', octave: g(d, i ? 'octU' : 'octL') - 7 }, osc,
    amp: { level: unit(g(d, 'gain')), lfo1: 0, lfo2: 0, pan: on('fx1') && MODS[type1] === 'pan' ? 'auto' : 'off', env },
    ...(eq ? { tone: { bass: bipolar(g(d, 'bass')), treble: bipolar(g(d, 'treble')) } } : {}),
    ...(e === 2 ? { velocity: { on: g(d, 'dynamics') > 0, depths: g(d, 'dynamics') ? { level: g(d, 'dynamics') / 3 } : {} } } : {}),
    effects, extra: { family: FAMILY, model: FAMILY, match: hashBytes(d), program: toBase64(d) },
  };
}

/** [type, model or null] a sampled wave's name means, or null. */
function pianoOf(wave) {
  const t = String(wave).replace(/^(rom|sample):/, ''), same = /^(.*) (\d+)$/.exec(t), k = same ? PIANOS.indexOf(same[1]) : -1;
  if (k >= 0 && Number(same[2]) <= 50) return [k, Number(same[2]) - 1];
  const rules = [[/harpsi|hps|cembalo/i, 5], [/clav/i, 4], [/wur/i, 3], [/rhod|e\.?\s*p(ia)?no|\bep\b|tine|suitcase|(elec|el\.?)(tric)?\s*p/i, 2], [/upright|honky/i, 1], [/piano|pno|grand/i, 0]];
  const r = rules.find(([re]) => re.test(t));
  return r ? [r[1], null] : null;
}

export function programFromCommon(c, base) {
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) {
    const d = fromBase64(c.extra.program);
    if (d.length === D.SIZE) { r.mapped.push('the whole program (the same instrument)'); return { data: d, report: tidy(r), choices: [] }; }
  }
  const d = Uint8Array.from(base?.length === D.SIZE ? base : D.initProgram());
  const all = (c.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0);
  const rom = all.find((o) => /^(rom|sample):/.test(o.wave || '')), bare = rom ? rom.wave.replace(/^\w+:/, '') : '', piano = rom ? pianoOf(rom.wave) : null;
  const e = !rom || (!piano && /organ|drawb/i.test(bare)) ? 0 : piano ? 1 : 2;
  w(d, 'lower', e); w(d, 'onL', 1); w(d, 'onU', 0); w(d, 'split', 0); w(d, 'mix', 64);
  if (e === 0) {
    const bars = Array(9).fill(0);
    let far = false;
    for (const o of all) {
      if (o.wave === 'noise') { r.dropped.push('Noise'); continue; }
      const semi = num(o.coarse) ? o.coarse : 0, near = SEMIS.map((s, n) => [Math.abs(s - semi), n]).sort((a, b) => a[0] - b[0])[0];
      if (near[0] || o.wave !== 'sine') far = true;
      bars[near[1]] = Math.max(bars[near[1]], Math.round(8 * Math.min(1, o.level ?? 1)));
    }
    if (rom) { bars.fill(0).fill(8, 0, 3); far = true; }
    w(d, 'organ', 0); w(d, 'live', 0); w(d, 'selb', 0); w(d, 'selbU', 0);
    if (bars.some(Boolean)) bars.forEach((v, n) => w(d, `b${n + 1}1`, v));
    (far ? r.approximated : r.mapped).push(far ? 'Oscillators → drawbars (sine tones at fixed pitches)' : 'Drawbars');
  } else {
    if (e === 1) { w(d, 'type', piano[0]); w(d, 'm', piano[1] ?? 0); w(d, 'var', 0); D.setId(d, 'p', 0); } else { const n = /^Sample (\d+)$/.exec(bare); w(d, 'sample', n ? Number(n[1]) : 0); D.setId(d, 's', 0); }
    if (piano?.[1] != null) r.mapped.push('Type and model number'); else r.approximated.push(e === 1 ? `${bare} → ${PIANOS[piano[0]]} 1` : `${bare} → a sample by its number: choose one the unit has`);
    if (all.length > 1) r.dropped.push(`${all.length - 1} oscillator(s) beyond the sample`);
  }
  if (num(c.voice?.octave)) { w(d, 'octL', 7 + Math.max(-7, Math.min(6, Math.round(c.voice.octave)))); r.mapped.push('Octave'); }
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('Mono and unison (always polyphonic)');
  if (num(c.amp?.level)) { w(d, 'gain', fromUnit(c.amp.level)); r.mapped.push('Gain'); }
  const turn = (k) => { w(d, `${k}On`, 1); if (k !== 'verb') w(d, `${k}Part`, 0); };
  for (const k of ['eq', 'fx1', 'fx2', 'amp', 'del', 'verb']) w(d, `${k}On`, 0);
  if (c.tone && (num(c.tone.bass) || num(c.tone.treble))) { w(d, 'bass', fromBipolar(c.tone.bass ?? 0)); w(d, 'treble', fromBipolar(c.tone.treble ?? 0)); w(d, 'mid', 64); turn('eq'); r.mapped.push('Bass and treble'); }
  for (const [k, fx] of Object.entries(c.effects || {})) {
    if (!fx || (fx.level ?? 0) <= 0) continue;
    const name = String(fx.type || k).toLowerCase(), third = Math.max(0, Math.min(2, Math.ceil(fx.level * 3) - 1)), ok = () => r.mapped.push(`Effect ${name}`);
    const two = /phas/.test(name) ? 0 : /flang/.test(name) ? 2 : /chor|ensemble/.test(name) ? 3 : /vibe|univ/.test(name) ? 5 : -1;
    const one = /trem/.test(name) ? third : /pan/.test(name) ? 3 + third : /wah/.test(name) ? 6 : /ring/.test(name) ? 7 : -1;
    if (two >= 0) { w(d, 'fx2', two); w(d, 'deep', fx.level > 0.7 ? 1 : 0); if (num(fx.rate)) w(d, 'rate2', fromUnit(fx.rate)); turn('fx2'); ok(); }
    else if (one >= 0) { w(d, 'fx1', one); if (num(fx.rate)) w(d, 'rate1', fromUnit(fx.rate)); turn('fx1'); ok(); }
    else if (/rotary|leslie/.test(name)) { w(d, 'amp', 4); turn('amp'); ok(); }
    else if (/comp/.test(name)) { w(d, 'amp', 5); w(d, 'drive', fromUnit(fx.level)); turn('amp'); ok(); }
    else if (/dist|drive|fuzz|amp/.test(name)) { w(d, 'amp', 0); w(d, 'drive', fromUnit(fx.level)); turn('amp'); ok(); }
    else if (/delay|echo/.test(name)) { w(d, 'delWet', fromUnit(fx.level)); w(d, 'feedback', Math.min(3, Math.round((fx.feedback ?? 0.25) * 4))); w(d, 'pong', /ping/.test(name) ? 1 : 0); if (num(fx.time)) w(d, 'tempo', fromUnit(1 - fx.time)); turn('del'); ok(); }
    else if (/rev|room|stage|hall|plate/.test(name) || k === 'reverb') { w(d, 'wet', fromUnit(fx.level)); w(d, 'verb', /soft/.test(name) ? (/hall/.test(name) ? 3 : 1) : /room/.test(name) ? 0 : /stage|plate/.test(name) ? 2 : 4); turn('verb'); ok(); }
    else r.dropped.push(`Effect ${fx.type || k}`);
  }
  if (c.filter) r.dropped.push('Filter (the Nord Electro has none)');
  const env = c.amp?.env;
  if (env && e === 2) {
    w(d, 'attack', fromUnit(env.attack ?? 0)); w(d, 'release', (env.sustain ?? 1) < 0.5 ? fromUnit(env.decay ?? 0, 63) : env.release > 0 ? 65 + fromUnit(env.release, 62) : 64);
    w(d, 'dynamics', c.velocity?.on ? Math.round(3 * Math.min(1, c.velocity.depths?.level ?? 0)) : 0); r.approximated.push('Envelope → Attack and Decay / Release');
  } else if (env && (env.attack > 0.05 || env.sustain < 0.95)) r.dropped.push('Envelopes (only samples have one)');
  if (c.lfo?.length) r.dropped.push('LFOs');
  return { data: D.withName(d, c.name || 'Untitled'), report: tidy(r), choices: [] };
}
