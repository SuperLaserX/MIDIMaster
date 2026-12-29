// Rhodes VK-1000 patches <-> the shared synth model (core/mainlib/common.js): the feet bars of the Upper tone are nine sine partials; other sources are sampled
// waves by name. Between two VK-1000 the patch and its three tones come back whole.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, paramIO, clamp } from './translate-helpers.js';
import * as P from './rhodes-vk1000-model.js';

const FAMILY = 'rhodes-vk1000', SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36], IO = paramIO(P.PARAMS), unit = (v) => v / 100, num = (v) => typeof v === 'number' && Number.isFinite(v);
const WAVES = ['rom:Organ 1', 'rom:Organ 2', 'rom:Pipe organ', 'rom:Organ bass', 'rom:Synth lead', 'rom:E.Piano', 'rom:Vibraphone', 'rom:Chime'];
const get = (d, k) => IO.get(d, k);

export function toCommon(d) {
  const source = get(d, 't0.source'), organ = source < 2, eq = (k) => get(d, k) / 50 - 1, on = (k) => get(d, `${k}.on`) === 1, type = get(d, 'rotary.type');
  const osc = organ ? SEMIS.map((s, i) => { const v = get(d, `t0.bar${i + 1}`); return { on: v > 0, wave: 'sine', coarse: s, fine: get(d, 't0.tune') - 50, level: unit(v) }; }) : [{ on: true, wave: WAVES[source], coarse: 0, fine: get(d, 't0.tune') - 50, level: 1 }];
  const effects = {
    ...(on('drive') ? { distortion: { type: 'overdrive', level: unit(get(d, 'drive.gain')) } } : {}),
    ...(on('rotary') ? (type ? { modulation: { type: type === 1 ? 'phaser' : 'flanger', rate: unit(get(d, 'rotary.slow')), level: unit(get(d, 'rotary.fxDepth')) } } : { rotary: { type: 'rotary', level: unit(get(d, 'rotary.level')) } }) : {}),
    ...(on('reverb') ? (get(d, 'reverb.type') ? { delay: { type: 'delay', time: unit(get(d, 'reverb.timeCenter')), feedback: unit(get(d, 'reverb.feedback')), level: unit(get(d, 'reverb.levelCenter')) } } : { reverb: { type: 'reverb', time: unit(get(d, 'reverb.decay')), level: unit(get(d, 'reverb.level')) } }) : {}),
  };
  return {
    model: COMMON_MODEL, kind: 'patch', name: P.nameOf(d), voice: { mode: 'poly', bendUp: Math.min(24, get(d, 'upper.bend')), bendDown: Math.min(24, get(d, 'upper.bend')) }, osc,
    amp: { level: unit(get(d, 'upper.level')), env: { attack: unit(get(d, 't0.attack')), decay: 0, sustain: 1, release: unit(get(d, 't0.release')) } },
    ...(on('eq') ? { tone: { bass: eq('eq.low'), treble: eq('eq.high') } } : {}), effects, extra: { family: FAMILY, patch: toBase64(d), match: hashBytes(d) },
  };
}

const sourceOf = (wave) => { const t = String(wave).replace(/^\w+:/, ''); return [[/pipe|church/i, 2], [/organ.*bass|bass/i, 3], [/organ|drawb/i, 0], [/vib|marimba/i, 6], [/chime|bell/i, 7], [/pi?a?no|\bep\b|rhod|wurl/i, 5], [/saw|square|pulse|lead|synth/i, 4]].find(([re]) => re.test(t))?.[1] ?? -1; };

export function fromCommon(c, base) {
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.patch) { const d = fromBase64(c.extra.patch); if (d.length === P.SIZE) { r.mapped.push('the whole patch and its tones (same unit)'); return { data: d, report: r, choices: [] }; } }
  const d = Uint8Array.from(base?.length === P.SIZE ? base : P.first()), { set } = paramIO(P.PARAMS, r), n = (k, v, what) => { if (num(v)) set(d, k, clamp(v * 100, 0, 100), what); };
  const name = `${c.name || 'Sound'}`.replace(/[^ -z]/g, ' ').slice(0, P.NAME); for (const at of [0, P.toneAt(0)]) for (let i = 0; i < P.NAME; i++) d[at + i] = name.charCodeAt(i) || 32; r.mapped.push('Name');
  const all = (c.osc || []).filter((o) => o && o.on !== false), partial = all.filter((o) => o.wave !== 'noise'), sines = partial.length > 0 && partial.every((o) => o.wave === 'sine'), named = partial.find((o) => o.wave !== 'sine'), source = named ? sourceOf(named.wave) : 0;
  const bars = Array(9).fill(0); let far = !sines;
  if (sines) for (const o of partial) { const semi = (num(o.coarse) ? o.coarse : 0), near = SEMIS.map((s, i) => [Math.abs(s - semi), i]).sort((a, b) => a[0] - b[0])[0]; far ||= near[0] > 0; bars[near[1]] = Math.max(bars[near[1]], Math.min(1, o.level ?? 1)); }
  else [1, 1, 1].forEach((v, i) => { bars[i] = v; });
  set(d, 't0.source', source < 0 ? 0 : source); bars.forEach((v, i) => n(`t0.bar${i + 1}`, v));
  (far ? r.approximated : r.mapped).push(sines ? (far ? 'Oscillators as the nearest feet bars' : 'Feet bars') : named ? `${String(named.wave).replace(/^\w+:/, '')} as the source ${IO.param('t0.source').options[source < 0 ? 0 : source][1]}` : 'No oscillators: a plain organ');
  if (all.length > partial.length) r.dropped.push('Noise');
  if (num(partial[0]?.fine)) set(d, 't0.tune', clamp(50 + partial[0].fine, 0, 100), 'Fine tune');
  if (num(c.voice?.bendUp)) set(d, 'upper.bend', clamp(c.voice.bendUp, 0, 48), 'Bend range');
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('Mono and unison');
  n('upper.level', c.amp?.level, 'Level'); n('t0.attack', c.amp?.env?.attack, 'Attack'); n('t0.release', c.amp?.env?.release, 'Release');
  if (c.amp?.env && (c.amp.env.sustain ?? 1) < 0.95) r.dropped.push('Decay and sustain');
  if (c.tone && (num(c.tone.bass) || num(c.tone.treble))) { set(d, 'eq.on', 1); n('eq.low', ((c.tone.bass ?? 0) + 1) / 2, 'Bass'); n('eq.high', ((c.tone.treble ?? 0) + 1) / 2, 'Treble'); } else set(d, 'eq.on', 0);
  for (const k of ['wah', 'drive', 'rotary', 'reverb']) set(d, `${k}.on`, 0);
  let reverb = false;
  for (const [k, e] of Object.entries(c.effects || {})) {
    if (!e || (e.level ?? 0) <= 0) continue; const t = String(e.type || k).toLowerCase(), lv = Math.min(1, e.level);
    if (/rotary|leslie/.test(t)) { set(d, 'rotary.on', 1); set(d, 'rotary.type', 0); r.mapped.push('Rotary speaker'); }
    else if (/phas|flang/.test(t) && !get(d, 'rotary.on')) { set(d, 'rotary.on', 1); set(d, 'rotary.type', /phas/.test(t) ? 1 : 2); set(d, 'rotary.speed', 1); n('rotary.slow', e.rate); n('rotary.fxDepth', lv, t); }
    else if (/dist|drive|fuzz/.test(t)) { set(d, 'drive.on', 1); n('drive.gain', lv, 'Overdrive'); }
    else if (/wah/.test(t)) { set(d, 'wah.on', 1); set(d, 'wah.mode', /auto|touch/.test(t) ? 0 : 1); r.mapped.push('Wah'); }
    else if (k === 'reverb' || /reverb|hall|room|plate/.test(t)) { set(d, 'reverb.on', 1); set(d, 'reverb.type', 0); n('reverb.decay', e.time); n('reverb.level', lv, 'Reverb'); reverb = true; }
    else if ((k === 'delay' || /delay|echo/.test(t)) && !reverb && !(c.effects.reverb?.level > 0)) { set(d, 'reverb.on', 1); set(d, 'reverb.type', 1); n('reverb.timeCenter', e.time); n('reverb.feedback', e.feedback); n('reverb.levelCenter', lv, 'Delay'); }
    else r.dropped.push(`Effect ${t}`);
  }
  if (c.filter && (c.filter.cutoff ?? 1) < 1) r.dropped.push('Filter');
  if (c.lfo?.some?.(Boolean)) r.dropped.push('LFOs');
  return { data: d, report: tidy(r), choices: [] };
}
