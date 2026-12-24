// Monomachine kits <-> the shared model (core/mainlib/common.js): a kit is a performance of six parts, each a synth
// sound; everything else travels in `extra`, so another Monomachine gets every byte. A single sound of another
// instrument goes on track 1.
import { COMMON_MODEL, emptyReport, unit, bipolar, fromUnit, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { KIT } from './elektron-mnm-format.js';
import { at, isFx, machineOf, machineText, nameOf, newKit, paramName, putName, setMachine } from './elektron-mnm-params.js';

const FAMILY = 'elektron-mnm', num = (v) => typeof v === 'number' && Number.isFinite(v);
const AMP = 1, FLT = 2, EFF = 3, LFO = 4;
// the wave a machine plays, in the shared model's words; the others go by their own name
const WAVE = { 1: 'sine', 2: 'noise', 4: 'saw', 5: 'square', 14: 'saw' }, SID = ['triangle', 'saw', 'square', 'saw', 'noise'];
const LFO_WAVES = ['triangle', 'triangle', 'saw', 'saw', 'square', 'square', 'saw', 'saw', 'saw', 'saw', 'sample-hold'];
const machineWave = (id, d, t) => WAVE[id] ?? (id === 3 ? SID[Math.floor((d[at(t, 0, 3)] * 5) / 128)] : `rom:${machineText(id).replace(' (MKII)', '')}`);

/** One track as a synth sound. */
export function trackToCommon(d, t) {
  const id = machineOf(d, t), v = (page, i) => d[at(t, page, i)], pw = [3, 5].includes(id) ? v(0, id === 3 ? 0 : 4) : null;
  const osc = [{ wave: machineWave(id, d, t), ...(pw === null ? {} : { pulseWidth: unit(pw) }) }];
  if (id === 5 || id === 4) for (const [i, coarse] of [[id === 4 ? 5 : 2, -12], [id === 4 ? 6 : 3, -24]]) if (v(0, i)) osc.push({ wave: 'square', coarse, level: unit(v(0, i)) });
  return {
    model: COMMON_MODEL, kind: 'patch', name: `${nameOf(d)} ${t + 1}`,
    voice: { mode: 'mono', portamento: { on: v(AMP, 7) > 0, time: unit(v(AMP, 7)) } }, osc,
    filter: {
      type: 'lpf', slope: 24, cutoff: unit(Math.min(127, v(FLT, 0) + v(FLT, 1))), resonance: unit(v(FLT, 3)), envDepth: bipolar(v(FLT, 7)),
      env: { attack: unit(v(FLT, 4)), decay: unit(v(FLT, 5)), sustain: 0, release: unit(v(FLT, 5)) },
    },
    amp: { level: unit(v(AMP, 5)), pan: 'manual', env: { attack: unit(v(AMP, 0)), decay: unit(v(AMP, 2)), sustain: v(AMP, 1) === 127 || v(AMP, 2) === 127 ? 1 : 0, release: unit(v(AMP, 3)) } },
    lfo: [0, 1, 2].filter((k) => v(LFO + k, 7) > 0).map((k) => ({ wave: LFO_WAVES[Math.floor((v(LFO + k, 3) * 11) / 128)], rate: unit(v(LFO + k, 5)), depth: unit(v(LFO + k, 7)), target: targetOf(d, t, k) })),
    effects: {
      ...(v(EFF, 4) ? { delay: { type: 'Delay', time: unit(v(EFF, 3)), feedback: unit(v(EFF, 5)), level: unit(Math.abs(v(EFF, 4) - 64), 64) } } : {}),
      ...(v(AMP, 4) !== 64 ? { distortion: { type: 'Distortion', drive: Math.abs(bipolar(v(AMP, 4))), level: 1 } } : {}),
    },
  };
}
function targetOf(d, t, k) {
  const page = Math.floor((d[at(t, LFO + k, 0)] * 9) / 128), i = d[at(t, LFO + k, 1)] >> 4;
  if (page === 0) return 'pitch';
  if (page === 2 && i === 5) return 'amp';
  if (page === 2 && i === 6) return 'pan';
  if (page === 3 && i < 4) return 'filter';
  return `${paramName(machineOf(d, t), page - 1, i) ?? 'nothing'}`;
}

export function kitToCommon(d) {
  const parts = [0, 1, 2, 3, 4, 5].map((t) => ({ on: machineOf(d, t) !== 0 && !isFx(machineOf(d, t)), channel: t, level: unit(d[KIT.level + t]), pan: bipolar(d[at(t, AMP, 6)]), name: machineText(machineOf(d, t)), patch: trackToCommon(d, t) }));
  const first = parts.find((p) => p.on)?.patch ?? parts[0].patch, { osc, voice, filter, amp, lfo, effects } = first;
  return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', name: nameOf(d), parts, osc, voice, filter, amp, lfo, effects, extra: { family: FAMILY, model: FAMILY, what: 'kit', data: toBase64(d), match: hashBytes(d) } };
}

/** A synth sound on a track: the machine nearest to its first oscillator, filter, envelopes, LFOs, delay. */
export function soundToTrack(d, t, c, r) {
  const list = (c.osc ?? []).filter((o) => o?.wave), wave = String(list[0]?.wave ?? 'saw'), text = wave.replace(/^rom:/, '').toUpperCase();
  const own = [6, 7, 8, 9, 10, 11, 32, 33].find((id) => machineText(id).toUpperCase().startsWith(text));
  const id = own ?? (/super/.test(wave) ? 14 : /sine/.test(wave) ? 1 : /noise/.test(wave) ? 2 : /square|pulse/.test(wave) ? 5 : /triangle/.test(wave) ? 3 : 4);
  setMachine(d, t, id, true);
  const put = (page, i, v) => { if (v !== undefined && !Number.isNaN(v)) d[at(t, page, i)] = v; };
  if (own !== undefined || ['sine', 'noise', 'square', 'triangle', 'saw'].includes(wave)) r.mapped.push('oscillator wave'); else r.approximated.push(`oscillator wave ${wave.replace(/^rom:/, '')} as ${machineText(id)}`);
  const width = list[0]?.pulseWidth;
  if (num(width)) { if (id === 5) put(0, 4, fromUnit(width)); if (id === 3) put(0, 0, fromUnit(width)); }
  if (list.length > 1) { const low = list.slice(1).find((o) => num(o.coarse) && o.coarse <= -12); if (low && (id === 4 || id === 5)) { put(0, id === 4 ? 5 : 2, fromUnit(low.level ?? 0.8)); r.approximated.push('a lower oscillator as the sub oscillator'); } else r.dropped.push(`${list.length - 1} more oscillator(s): a track plays one machine`); }
  const e = c.amp?.env;
  if (e) { put(AMP, 0, fromUnit(e.attack)); put(AMP, 1, (e.sustain ?? 0) > 0.05 ? 127 : 0); put(AMP, 2, fromUnit(e.decay)); put(AMP, 3, fromUnit(e.release)); r.mapped.push('amplifier attack, decay, release'); if ((e.sustain ?? 0) > 0.05 && e.sustain < 0.95) r.approximated.push('sustain level as a held note'); }
  if (num(c.amp?.level)) put(AMP, 5, fromUnit(c.amp.level));
  const f = c.filter;
  if (f) {
    if (f.type === 'hpf') { put(FLT, 0, fromUnit(f.cutoff ?? 0)); put(FLT, 2, fromUnit(f.resonance ?? 0)); } else if (f.type === 'bpf') { put(FLT, 0, Math.max(0, fromUnit(f.cutoff ?? 1) - 10)); put(FLT, 1, 20); put(FLT, 3, fromUnit(f.resonance ?? 0)); } else { put(FLT, 1, fromUnit(f.cutoff ?? 1)); put(FLT, 3, fromUnit(f.resonance ?? 0)); }
    put(FLT, f.type === 'hpf' ? 6 : 7, fromBipolar(f.envDepth ?? 0));
    if (f.env) { put(FLT, 4, fromUnit(f.env.attack)); put(FLT, 5, fromUnit(f.env.decay)); }
    r.mapped.push('filter cutoff, resonance, envelope');
  }
  if (c.voice?.portamento) put(AMP, 7, c.voice.portamento.on ? fromUnit(c.voice.portamento.time) : 0);
  (c.lfo ?? []).slice(0, 3).forEach((l, k) => {
    const depth = l.depth ?? 0, target = String(l.target ?? ''), page = /filter|cutoff/.test(target) ? [3, 1] : /amp|volume/.test(target) ? [2, 5] : /pan/.test(target) ? [2, 6] : [0, 0], w = Math.max(0, LFO_WAVES.indexOf(l.wave));
    put(LFO + k, 0, Math.ceil((page[0] * 128) / 9)); put(LFO + k, 1, page[1] * 16); put(LFO + k, 3, Math.ceil((w * 128) / 11)); if (num(l.rate)) put(LFO + k, 5, fromUnit(l.rate)); put(LFO + k, 7, fromUnit(Math.abs(depth)));
    r.approximated.push(`LFO ${k + 1}: its speed follows the tempo here`);
  });
  const delay = c.effects?.delay;
  if (delay) { put(EFF, 3, fromUnit(delay.time ?? 0.5)); put(EFF, 5, fromUnit(delay.feedback ?? 0.2)); put(EFF, 4, Math.min(127, 64 + fromUnit(delay.level ?? 0.3, 63))); r.mapped.push('delay'); }
  if (c.effects?.distortion) put(AMP, 4, fromBipolar(c.effects.distortion.drive ?? 0));
  for (const k of Object.keys(c.effects ?? {})) if (!['delay', 'distortion'].includes(k)) r.dropped.push(`${k}: a track has distortion, EQ and delay`);
}

export function kitFromCommon(c) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.what === 'kit') { const d = fromBase64(c.extra.data); if (d.length === KIT.size) { r.mapped.push('the whole kit'); return { data: d, report: r }; } }
  const d = newKit(), parts = c?.kind === 'performance' ? (c.parts ?? []).filter((p) => p && p.on !== false && p.patch) : [];
  if (c?.name) putName(d, c.name);
  for (let t = 0; t < 6; t++) setMachine(d, t, 0, true);
  const sounds = parts.length ? parts : (c?.osc?.length || c?.filter || c?.amp ? [{ patch: c }] : []);
  sounds.slice(0, 6).forEach((p, t) => {
    soundToTrack(d, t, p.patch, r);
    if (num(p.level)) d[KIT.level + t] = fromUnit(p.level);
    if (num(p.pan)) d[at(t, AMP, 6)] = fromBipolar(p.pan);
  });
  if (sounds.length > 6) r.dropped.push(`${sounds.length - 6} part(s): the unit has six tracks`);
  if (!sounds.length) r.dropped.push('no synth sound in the source');
  return { data: d, report: tidy(r) };
}
