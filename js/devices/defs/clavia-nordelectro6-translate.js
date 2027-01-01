// Nord Electro 6 programs <-> the shared synth model (core/mainlib/common.js). A program translates as its main section, the loudest one that
// is on: an organ is nine sine partials at the drawbars' pitches, a piano or a sample a sampled wave by number. Between two Electro 6
// everything comes back exactly from `extra`.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import * as D from './clavia-nordelectro6-data.js';

const FAMILY = 'clavia-nordelectro6', { P } = D, PARTS = ['organ', 'piano', 'synth'], g = (d, k) => P.read(d, k), HEAD_END = 44;
const FEET = [-12, 7, 0, 12, 19, 24, 28, 31, 36], PITCH = [FEET, [-12, 0, 12, 24, 19, 28, 36, null, null], [-12, -12, 0, 0, 0, 0, 12, 12, 19], FEET, FEET, [-12, 0]], FARF = 2;
const MODS = ['tremolo', 'tremolo', 'tremolo', 'pan', 'pan', 'pan', 'wah', 'ring'], FXS = ['phaser', 'phaser', 'flanger', 'chorus', 'chorus', 'vibe'], KIND = ['ac-piano', 'ac-piano', 'el-piano', 'keyboards', 'keyboards', 'keyboards'];
const num = (v) => typeof v === 'number' && Number.isFinite(v), clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const mainOf = (d) => PARTS.filter((p) => g(d, `${p}On`)).sort((a, b) => g(d, `${b}Level`) - g(d, `${a}Level`))[0] ?? 'organ';
export const programCategory = (d) => ({ organ: 'organ', piano: KIND[g(d, 'type')] ?? 'ac-piano', synth: 'none' })[mainOf(d)];

export function programToCommon(d, name) {
  const part = mainOf(d), me = PARTS.indexOf(part), model = g(d, 'organ'), set = g(d, 'presetU') ? 'II' : 'I', use = (k) => g(d, `${k}On`) === 1 && g(d, `${k}Src`) === me, fx = {};
  const level = (n) => { const v = g(d, `bar${n + 1}${set}U`); return model === FARF ? (v > 4 ? 1 : 0) : v / 8; };
  const osc = part === 'organ' ? (PITCH[model] ?? FEET).flatMap((c, n) => (c === null ? [] : [{ on: level(n) > 0, wave: 'sine', coarse: c, fine: 0, level: level(n) }]))
    : [{ on: true, wave: part === 'piano' ? `rom:${D.PIANOS[g(d, 'type')] ?? D.PIANOS[0]} ${g(d, 'model') + 1}` : `sample:Sample ${g(d, 'sample') + 1}`, coarse: 0, fine: 0, level: 1 }];
  const one = g(d, 'fx1Type'), amp = D.AMPS[g(d, 'ampType')];
  if (use('fx2')) fx.modulation = { type: FXS[g(d, 'fx2Type')], rate: unit(g(d, 'fx2Rate')), level: g(d, 'deep') ? 1 : 0.5 };
  if (use('fx1')) fx[fx.modulation ? 'modulation2' : 'modulation'] = { type: MODS[one], rate: unit(g(d, 'fx1Rate')), level: one < 6 ? ((one % 3) + 1) / 3 : 0.5 };
  if (use('del')) fx.delay = { type: g(d, 'pong') ? 'ping-pong' : 'delay', time: Math.round(D.delayMs(g(d, 'delRate'))), feedback: g(d, 'delFb') / 4, level: unit(g(d, 'delMix')) };
  if (use('amp')) { if (amp === 'Rotary') fx.rotary = { type: 'rotary', level: 1 }; else if (amp === 'Comp') fx.compressor = { type: 'compressor', level: unit(g(d, 'drive')) }; else fx.distortion = { type: 'amp', level: unit(g(d, 'drive')) }; }
  if (g(d, 'verbOn')) fx.reverb = { type: D.REVERBS[g(d, 'verb')].toLowerCase(), level: unit(g(d, 'wet')) };
  const dr = g(d, 'decRel'), env = part === 'synth' ? { attack: unit(g(d, 'attack')), decay: dr < 0 ? unit(dr + 60, 59) : 0, sustain: dr < 0 ? 0 : 1, release: dr > 0 ? unit(dr - 1, 59) : 0 } : { attack: 0, decay: 0, sustain: 1, release: 0 }, dyn = g(d, 'dynamics');
  return {
    model: COMMON_MODEL, kind: 'patch', name, voice: { mode: 'poly', octave: g(d, part === 'organ' ? 'organOctU' : `${part}Oct`) }, osc,
    amp: { level: unit(g(d, `${part}Level`)), lfo1: 0, lfo2: 0, pan: use('fx1') && MODS[one] === 'pan' ? 'auto' : 'off', env },
    ...(use('eq') ? { tone: { bass: g(d, 'low') / 60, treble: g(d, 'high') / 60 } } : {}), ...(part === 'synth' ? { velocity: { on: dyn > 0, depths: dyn ? { level: Math.round((dyn * 1000) / 3) / 1000 } : {} } } : {}),
    effects: fx, extra: { family: FAMILY, model: FAMILY, match: hashBytes(d.slice(HEAD_END, P.size)), program: toBase64(d) },
  };
}

const bare = (w) => String(w).replace(/^(rom|sample):/, '');
/** [type, model] that a sampled wave's name means, or null. */
function pianoOf(w) {
  const t = bare(w), same = /^(.*) (\d+)$/.exec(t), k = same ? D.PIANOS.indexOf(same[1]) : D.PIANOS.indexOf(t); if (k >= 0) return [k, same ? clamp(Number(same[2]), 1, D.PIANO_MODELS) - 1 : 0];
  const r = [[/clav|harpsi|hps|cembalo/i, 3], [/wur|rhod|e\.?\s*p(ia)?no|\bep\b|tine|suitcase|elec.*piano/i, 2], [/upright|honky/i, 1], [/piano|pno|grand/i, 0]].find(([re]) => re.test(t)); return r ? [r[1], 0] : null;
}

/** init(): a fresh program; withName(d, name); fits(d): a whole program of this unit. */
export function programFromCommon(c, { base, init, withName, fits }) {
  const r = emptyReport(), whole = c.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null;
  if (whole && fits(whole)) { r.mapped.push('the whole program (the same instrument)'); return { data: whole, report: tidy(r), choices: [] }; }
  const d = base ? Uint8Array.from(base) : init(), set = (k, v, what) => { if (!num(v)) return; P.write(d, k, Math.round(v)); if (what) r.mapped.push(what); }, U = (k, v, what) => { if (num(v)) set(k, fromUnit(clamp(v, 0, 1)), what); };
  set('split', 0); set('manuals', 1); set('focus', 0);
  const all = (c.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), rom = all.find((o) => /^(rom|sample):/.test(o.wave || '')), organ = !rom || /organ|drawb/i.test(bare(rom.wave)), piano = organ ? null : pianoOf(rom.wave), part = organ ? 'organ' : piano ? 'piano' : 'synth';
  for (const p of PARTS) { set(`${p}On`, p === part ? 1 : 0); set(p === 'organ' ? 'organZoneU' : `${p}Zone`, 2); }
  if (part === 'organ') {
    const bars = Array(9).fill(0); let far = !!rom;
    for (const o of rom ? [] : all) { if (o.wave === 'noise') { r.dropped.push('Noise'); continue; } const [gap, n] = FEET.map((x, i) => [Math.abs(x - (Number(o.coarse) || 0)), i]).sort((a, b) => a[0] - b[0])[0]; far ||= gap > 0 || o.wave !== 'sine'; bars[n] = Math.max(bars[n], Math.round(8 * Math.min(1, o.level ?? 1))); }
    if (rom || !bars.some(Boolean)) bars.fill(8, 0, 3);
    set('organ', 0); set('presetU', 0); bars.forEach((v, n) => set(`bar${n + 1}IU`, v)); (far ? r.approximated : r.mapped).push(far ? 'Oscillators → drawbars (sine tones at fixed pitches)' : 'Drawbars');
  } else if (part === 'piano') {
    set('type', piano[0]); set('model', piano[1]); set('variation', 0); set('pianoId', 0); (D.PIANOS.some((t) => bare(rom.wave).startsWith(t)) ? r.mapped : r.approximated).push(`Piano: ${D.PIANOS[piano[0]]} ${piano[1] + 1}`);
  } else { const n = /^Sample (\d+)$/.exec(bare(rom.wave)); set('sample', n ? clamp(Number(n[1]), 1, D.SAMPLES) - 1 : 0); set('sampleId', 0); (n ? r.mapped : r.approximated).push(n ? 'Sample number' : `${bare(rom.wave)} → a sample by its number: choose one the unit has`); }
  if (rom && all.length > 1) r.dropped.push(`${all.length - 1} oscillator(s) beyond the sampled one`);
  if (num(c.voice?.octave)) set(part === 'organ' ? 'organOctU' : `${part}Oct`, clamp(Math.round(c.voice.octave), -6, 6), 'Octave'); if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('Mono and unison (always polyphonic)');
  if (num(c.amp?.level)) U(`${part}Level`, c.amp.level, 'Level');
  const me = PARTS.indexOf(part), turn = (k, what) => { set(`${k}On`, 1, what); if (k !== 'verb') set(`${k}Src`, me); };
  for (const k of ['fx1', 'fx2', 'del', 'amp', 'eq', 'verb']) set(`${k}On`, 0);
  if (c.tone && (num(c.tone.bass) || num(c.tone.treble))) { set('low', clamp(c.tone.bass ?? 0, -1, 1) * 60); set('high', clamp(c.tone.treble ?? 0, -1, 1) * 60); set('mid', 0); turn('eq', 'Bass and treble'); }
  for (const [k, e] of Object.entries(c.effects || {})) {
    if (!e || (e.level ?? 0) <= 0) continue; const t = String(e.type || k).toLowerCase(), what = `Effect ${t}`, third = clamp(Math.ceil(e.level * 3) - 1, 0, 2);
    const two = /phas/.test(t) ? 0 : /flang/.test(t) ? 2 : /chor|ensemble/.test(t) ? 3 : /vibe|univ/.test(t) ? 5 : -1, one = /trem/.test(t) ? third : /pan/.test(t) ? 3 + third : /wah/.test(t) ? 6 : /ring/.test(t) ? 7 : -1;
    if (two >= 0) { set('fx2Type', two); set('deep', e.level > 0.7 ? 1 : 0); U('fx2Rate', e.rate); turn('fx2', what); } else if (one >= 0) { set('fx1Type', one); U('fx1Rate', e.rate); turn('fx1', what); }
    else if (/rotary|leslie/.test(t)) { set('ampType', 4); turn('amp', what); } else if (/comp/.test(t)) { set('ampType', 5); U('drive', e.level); turn('amp', what); } else if (/dist|drive|fuzz|amp/.test(t)) { set('ampType', 0); U('drive', e.level); turn('amp', what); }
    else if (/delay|echo|ping/.test(t) || k === 'delay') {
      U('delMix', e.level); set('delFb', clamp(Math.round((e.feedback ?? 0.25) * 4), 0, 3)); set('pong', /ping/.test(t) ? 1 : 0); turn('del', what);
      if (num(e.time)) { const ms = e.time <= 1 ? e.time * 1000 : e.time; let best = 0; for (let i = 0; i < 128; i++) if (Math.abs(D.delayMs(i << 7) - ms) < Math.abs(D.delayMs(best << 7) - ms)) best = i; set('delRate', best << 7); }
    } else if (/rev|room|stage|hall|plate/.test(t) || k === 'reverb') { U('wet', e.level); set('verb', /room/.test(t) ? 0 : /stage|plate/.test(t) ? 1 : 2); turn('verb', what); } else r.dropped.push(`Effect ${e.type || k}`);
  }
  if (c.filter) r.dropped.push('Filter (only the one of a sample)'); if (c.lfo?.length) r.dropped.push('LFOs');
  const env = c.amp?.env;
  if (env && part === 'synth') {
    U('attack', env.attack ?? 0); set('decRel', (env.sustain ?? 1) < 0.5 ? -60 + Math.round(clamp(env.decay ?? 0, 0, 1) * 59) : env.release > 0 ? 1 + Math.round(clamp(env.release, 0, 1) * 59) : 0);
    set('dynamics', c.velocity?.on ? Math.round(3 * clamp(c.velocity.depths?.level ?? 0, 0, 1)) : 0); r.approximated.push('Envelope → Attack and Decay / Release');
  } else if (env && (env.attack > 0.05 || env.sustain < 0.95)) r.dropped.push('Envelopes (only samples have one)');
  return { data: withName(d, c.name || 'Untitled'), report: tidy(r), choices: [] };
}
