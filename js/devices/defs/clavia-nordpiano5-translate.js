// Nord Piano 5 programs <-> the shared synth model (core/mainlib/common.js). A program translates as its main layer, the loudest one that is on: a piano or a
// sample, each a sampled wave by number. Between two Piano 5 everything comes back exactly from `extra`.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import * as D from './clavia-nordpiano5-data.js';
import { isOn, settle } from './clavia-nordpiano5-params.js';

const { P } = D, FAMILY = 'clavia-nordpiano5', g = (d, k) => P.read(d, k), HEAD_END = 44;
const MODS = ['tremolo', 'tremolo', 'tremolo', 'pan', 'pan', 'pan', 'wah', 'ring'], FXS = ['phaser', 'phaser', 'flanger', 'chorus', 'chorus', 'vibe'], KIND = ['ac-piano', 'ac-piano', 'el-piano', 'keyboards', 'keyboards', 'keyboards'], MODE = ['poly', 'legato', 'mono'];
const num = (v) => typeof v === 'number' && Number.isFinite(v), clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), round3 = (v) => Math.round(v * 1000) / 1000;
const mainOf = (d) => D.LAYERS.filter((l) => isOn(d, l)).sort((a, b) => g(d, `level${b.suffix}`) - g(d, `level${a.suffix}`))[0] ?? D.LAYERS[0];
export function programCategory(d) { const l = mainOf(d); return l.of === 'piano' ? KIND[g(d, `type${l.suffix}`)] ?? 'ac-piano' : 'none'; }

export function programToCommon(d, name) {
  const l = mainOf(d), piano = l.of === 'piano', r = (k) => g(d, k + l.suffix), use = (k) => g(d, `${k}On`) === 1 && l.sources.includes(g(d, `${k}Src`)), fx = {};
  const osc = [{ on: true, wave: piano ? `rom:${D.TYPES[r('type')] ?? D.TYPES[0]} ${r('model') + 1}` : `sample:Sample ${r('sample') + 1}`, coarse: 0, fine: 0, level: 1 }], one = g(d, 'fx1Type'), amp = D.AMPS[g(d, 'ampType')];
  if (use('fx2')) fx.modulation = { type: FXS[g(d, 'fx2Type')], rate: unit(g(d, 'fx2Rate')), level: g(d, 'deep') ? 1 : 0.5 };
  if (use('fx1')) fx[fx.modulation ? 'modulation2' : 'modulation'] = { type: MODS[one], rate: unit(g(d, 'fx1Rate')), level: one < 6 ? round3(((one % 3) + 1) / 3) : 0.5 };
  if (use('del')) fx.delay = { type: g(d, 'pong') ? 'ping-pong' : 'delay', time: Math.round(D.delayMs(g(d, 'delRate'))), feedback: g(d, 'delFb') / 4, level: unit(g(d, 'delMix')) };
  if (use('amp')) { if (amp === 'Comp') fx.compressor = { type: 'compressor', level: unit(g(d, 'drive')) }; else fx.distortion = { type: amp === 'Distortion' ? 'distortion' : 'amp', level: unit(g(d, 'drive')) }; }
  if (g(d, 'verbOn')) fx.reverb = { type: D.REVERBS[g(d, 'verb')].toLowerCase(), level: unit(g(d, 'wet')) };
  const dr = piano ? 0 : r('decRel'), env = piano ? { attack: 0, decay: 0, sustain: 1, release: 0 } : { attack: unit(r('attack')), decay: dr < 0 ? unit(dr + 60, 59) : 0, sustain: dr < 0 ? 0 : 1, release: dr > 0 ? unit(dr - 1, 59) : 0 }, dyn = piano ? 0 : r('dynamics'), vib = !piano && r('vibSrc') > 0;
  return {
    model: COMMON_MODEL, kind: 'patch', name, osc, voice: { mode: piano ? 'poly' : MODE[r('voice')] ?? 'poly', octave: r('oct'), ...(piano ? {} : { portamento: { on: r('glide') > 0, time: round3(r('glide') / 3) }, ...(r('unison') ? { unisonDetune: r('unison') * 8 } : {}) }) },
    ...(vib ? { pitch: { lfo1: round3(r('vibAmt') / 50), envDepth: 0 }, lfo: [{ wave: 'sine', rate: unit(r('vibRate'), 60) }] } : {}),
    amp: { level: unit(r('level')), lfo1: 0, lfo2: 0, pan: use('fx1') && MODS[one] === 'pan' ? 'auto' : 'off', env },
    ...(use('eq') ? { tone: { bass: g(d, 'low') / 60, treble: g(d, 'high') / 60 } } : {}), ...(piano ? {} : { velocity: { on: dyn > 0, depths: dyn ? { level: round3(dyn / 3) } : {} } }),
    effects: fx, extra: { family: FAMILY, model: FAMILY, match: hashBytes(d.slice(HEAD_END, P.size)), program: toBase64(d) },
  };
}

const bare = (w) => String(w).replace(/^(rom|sample):/, '');
/** [type, model] that a sampled wave's name means, or null. */
function pianoOf(w) {
  const t = bare(w), same = /^(.*) (\d+)$/.exec(t), k = D.TYPES.indexOf(same ? same[1] : t); if (k >= 0) return [k, same ? clamp(Number(same[2]), 1, D.MODELS) - 1 : 0];
  const r = [[/clav|harpsi|hps|cembalo/i, 3], [/wur|rhod|e\.?\s*p(ia)?no|\bep\b|tine|suitcase|elec.*piano/i, 2], [/upright|honky/i, 1], [/piano|pno|grand/i, 0]].find(([re]) => re.test(t)); return r ? [r[1], 0] : null;
}

/** init(): a fresh program; withName(d, name); fits(d): a whole program of this unit. */
export function programFromCommon(c, { base, init, withName, fits }) {
  const r = emptyReport(), whole = c.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null;
  if (whole && fits(whole)) { r.mapped.push('the whole program (the same instrument)'); return { data: whole, report: tidy(r), choices: [] }; }
  const d = base ? Uint8Array.from(base) : init(), set = (k, v, what) => { if (!num(v)) return; P.write(d, k, Math.round(v)); if (what) r.mapped.push(what); }, U = (k, v, what, top) => { if (num(v)) set(k, fromUnit(clamp(v, 0, 1), top), what); };
  const all = (c.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), rom = all.find((o) => /^(rom|sample):/.test(o.wave || '')), piano = rom ? pianoOf(rom.wave) : null, l = D.LAYERS[piano ? 0 : 2], s = l.suffix, synth = !piano;
  for (const x of D.LAYERS) P.write(d, `zone${x.suffix}`, 2); set('pianoLayers', piano ? 1 : 0); set('synthLayers', piano ? 0 : 1); set('pianoFocus', 0); set('synthFocus', 0); set(`soundId${s}`, 0); settle(d);
  if (piano) { set(`type${s}`, piano[0]); set(`model${s}`, piano[1]); set(`variation${s}`, 0); (D.TYPES.some((t) => bare(rom.wave).startsWith(t)) ? r.mapped : r.approximated).push(`Piano: ${D.TYPES[piano[0]]} ${piano[1] + 1}`); }
  else { const w = bare(rom?.wave ?? all[0]?.wave ?? 'sound'), n = /^Sample (\d+)$/.exec(w); set(`sample${s}`, n ? clamp(Number(n[1]), 1, D.SAMPLES) - 1 : 0); (n ? r.mapped : r.approximated).push(n ? 'Sample number' : `${w} → a sample by its number: choose one the unit has`); }
  if (all.length > 1) r.dropped.push(`${all.length - 1} oscillator(s) beyond the first sound`);
  if (num(c.voice?.octave)) set(`oct${s}`, clamp(Math.round(c.voice.octave), -6, 6), 'Octave');
  if (synth) { set(`voice${s}`, Math.max(0, MODE.indexOf(c.voice?.mode)), 'Voice mode'); const po = c.voice?.portamento; set(`glide${s}`, po?.on ? clamp(Math.round((po.time ?? 0) * 3), 1, 3) : 0, 'Glide'); set(`unison${s}`, clamp(Math.round((c.voice?.unisonDetune ?? 0) / 8), 0, 3)); } else if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('Mono (a piano is always polyphonic)');
  U(`level${s}`, c.amp?.level, 'Level');
  const turn = (k, what) => { set(`${k}On`, 1, what); if (k !== 'verb') set(`${k}Src`, l.sources[0]); };
  for (const k of ['fx1', 'fx2', 'del', 'amp', 'eq', 'verb']) set(`${k}On`, 0);
  if (c.tone && (num(c.tone.bass) || num(c.tone.treble))) { set('low', clamp(c.tone.bass ?? 0, -1, 1) * 60); set('high', clamp(c.tone.treble ?? 0, -1, 1) * 60); set('mid', 0); turn('eq', 'Bass and treble'); }
  for (const [k, e] of Object.entries(c.effects || {})) {
    if (!e || (e.level ?? 0) <= 0) continue; const t = String(e.type || k).toLowerCase(), what = `Effect ${t}`, third = clamp(Math.ceil(e.level * 3 - 0.01) - 1, 0, 2);
    const two = /phas/.test(t) ? 0 : /flang/.test(t) ? 2 : /chor|ensemble/.test(t) ? 3 : /vibe|univ/.test(t) ? 5 : -1, one = /trem/.test(t) ? third : /pan/.test(t) ? 3 + third : /wah/.test(t) ? 6 : /ring/.test(t) ? 7 : -1;
    if (two >= 0) { set('fx2Type', two); set('deep', e.level > 0.7 ? 1 : 0); U('fx2Rate', e.rate); turn('fx2', what); } else if (one >= 0) { set('fx1Type', one); U('fx1Rate', e.rate); turn('fx1', what); }
    else if (/comp/.test(t)) { set('ampType', 4); U('drive', e.level); turn('amp', what); } else if (/dist|drive|fuzz|amp/.test(t)) { set('ampType', /amp/.test(t) ? 0 : 3); U('drive', e.level); turn('amp', what); }
    else if (/delay|echo|ping/.test(t) || k === 'delay') {
      U('delMix', e.level); set('delFb', clamp(Math.round((e.feedback ?? 0.25) * 4), 0, 3)); set('pong', /ping/.test(t) ? 1 : 0); turn('del', what);
      if (num(e.time)) { const ms = e.time <= 1 ? e.time * 1000 : e.time; let best = 0; for (let i = 0; i < 128; i++) if (Math.abs(D.delayMs(i << 7) - ms) < Math.abs(D.delayMs(best << 7) - ms)) best = i; set('delRate', best << 7); }
    } else if (/rev|room|stage|hall|plate|booth|cathedral|church/.test(t) || k === 'reverb') { U('wet', e.level); set('verb', /booth/.test(t) ? 0 : /room/.test(t) ? 1 : /stage|plate/.test(t) ? 2 : /cath|church/.test(t) ? 4 : 3); turn('verb', what); } else r.dropped.push(`Effect ${e.type || k}`);
  }
  if (c.filter) r.dropped.push('Filter (only the Timbre of a sample)');
  const env = c.amp?.env, depth = c.pitch?.lfo1 ?? 0;
  if (synth) {
    set(`vibSrc${s}`, depth > 0 ? 1 : 0); if (depth > 0) { U(`vibAmt${s}`, depth, 'Vibrato', 50); U(`vibRate${s}`, c.lfo?.[0]?.rate, null, 60); } if ((c.lfo?.length ?? 0) > (depth > 0 ? 1 : 0)) r.dropped.push('LFOs other than the vibrato');
    if (env) { U(`attack${s}`, env.attack ?? 0); set(`decRel${s}`, (env.sustain ?? 1) < 0.5 ? -60 + Math.round(clamp(env.decay ?? 0, 0, 1) * 59) : env.release > 0 ? 1 + Math.round(clamp(env.release, 0, 1) * 59) : 0); r.approximated.push('Envelope → Attack and Decay / Release'); }
    set(`dynamics${s}`, c.velocity?.on ? Math.round(3 * clamp(c.velocity.depths?.level ?? 0, 0, 1)) : 0);
  } else { if (c.lfo?.length) r.dropped.push('LFOs'); if (env && (env.attack > 0.05 || env.sustain < 0.95)) r.dropped.push('Envelopes (only samples have one)'); }
  return { data: withName(d, c.name || 'Untitled'), report: tidy(r), choices: [] };
}
