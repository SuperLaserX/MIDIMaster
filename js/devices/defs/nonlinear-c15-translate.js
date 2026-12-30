// Nonlinear Labs C15 <-> the shared synth model (core/mainlib/common.js). The C15 makes its sound from two sine oscillators that shape and modulate each
// other, so waves are near at best: a self modulation stands for a saw. The same instrument comes back exactly from `extra`.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import * as S from './nonlinear-c15-sound.js';

const FAMILY = 'nonlinear-c15', num = (v) => typeof v === 'number' && Number.isFinite(v), clip = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
// the numbers of part I: envelopes [attack, decay 1, breakpoint, decay 2, sustain, release], oscillators [pitch, self modulation, level in the output]
const ENV = { A: [0, 2, 4, 6, 8, 10], B: [19, 21, 23, 25, 27, 29], C: [38, 40, 42, 44, 297, 46] }, OSC = [[53, 60, 169], [83, 90, 172]], F = { mix: 136, cutoff: 140, track: 142, env: 143, reso: 144, shape: 150, level: 178 }, FX = { flanger: 223, echo: [233, 225, 229], reverb: 241 }, V = { voices: 249, detune: 250, mono: 364, legato: 366, glide: 367, tune: 360 };
const at = (n) => S.at(`I-${n}`);
export function toCommon(d) {
  const g = (n) => S.get(d, at(n)), env = ([a, d1, , d2, s, r]) => ({ attack: g(a), decay: clip(Math.max(g(d1), g(d2))), sustain: g(s), release: clip(g(r)) }), filterOn = g(F.level) > 0, bal = g(F.mix);
  const level = ([, , out], i) => clip(Math.max(g(out), filterOn ? g(F.level) * (i ? (1 + bal) / 2 : (1 - bal) / 2) : 0) * 2), wave = (x) => (Math.abs(x) > 0.25 ? 'saw' : 'sine'), shape = g(F.shape);
  return {
    model: COMMON_MODEL, kind: 'patch', name: S.nameOf(d), voice: { mode: g(V.mono) === 1 ? (g(V.legato) > 0 ? 'legato' : 'mono') : g(V.voices) > 0 ? 'unison' : 'poly', portamento: { on: g(V.mono) === 1 && g(V.glide) > 0, time: g(V.glide) }, unisonDetune: Math.round(g(V.detune) * 2400) },
    osc: OSC.map((o, i) => { const st = g(o[0]) * 150 - 80, coarse = Math.round(st); return { on: level(o, i) > 0, wave: wave(g(o[1])), coarse, fine: Math.round((st - coarse) * 100), level: level(o, i) }; }), mix: { balance: filterOn ? clip(bal, -1, 1) : 0 },
    ...(filterOn ? { filter: { type: shape < -0.33 ? 'lpf' : shape > 0.33 ? 'hpf' : 'bpf', slope: 24, cutoff: g(F.cutoff), resonance: g(F.reso), keyTrack: g(F.track) * 2, envDepth: g(F.env), env: env(ENV.C) } } : {}),
    amp: { level: 0.8, env: env(ENV.A) }, effects: { ...(g(FX.flanger) ? { modulation: { type: 'flanger', level: Math.abs(g(FX.flanger)) } } : {}), ...(g(FX.echo[0]) ? { delay: { time: g(FX.echo[1]), feedback: Math.abs(g(FX.echo[2])), level: g(FX.echo[0]) } } : {}), ...(g(FX.reverb) ? { reverb: { level: g(FX.reverb) } } : {}) },
    extra: { family: FAMILY, model: FAMILY, match: hashBytes(d), patch: toBase64(d) },
  };
}
export function fromCommon(c) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && x.patch) { const d = fromBase64(x.patch); if (hashBytes(d) === x.match) { r.mapped.push('Every setting (the same instrument)'); return { data: d, report: tidy(r) }; } }
  const d = S.init(S.clean(c.name || 'Init')), put = (n, v) => { if (num(v)) S.set(d, at(n), v); }, sound = (c.osc ?? []).filter((o) => o.on !== false && (o.level ?? 1) > 0), list = sound.slice(0, 2); if (sound.length > 2) r.dropped.push(`${sound.length - 2} oscillator(s) beyond two`);
  const env = (n, e, what) => { if (!e) return; const [a, d1, bp, d2, s, rel] = ENV[n]; put(a, clip(e.attack ?? 0)); put(d1, clip(e.decay ?? 0.5)); put(d2, clip(e.decay ?? 0.5)); put(s, clip(e.sustain ?? 1)); put(bp, (1 + clip(e.sustain ?? 1)) / 2); put(rel, clip(e.release ?? 0.3)); if (what) r.mapped.push(what); };
  list.forEach((o, i) => { put(OSC[i][0], clip((80 + (num(o.coarse) ? o.coarse : 0) + (o.fine ?? 0) / 100) / 150)); const self = { sine: 0, triangle: 0.1, saw: 0.5, supersaw: 0.6, square: 0.5, pulse: 0.5, feedback: 0.5 }[o.wave]; put(OSC[i][1], self ?? 0.4); (o.wave === 'sine' ? r.mapped : r.approximated).push(o.wave === 'sine' ? `Oscillator ${i + 1}: sine` : `Oscillator ${i + 1}: ${o.wave ?? 'unknown wave'}, made with self modulation`); });
  const f = c.filter, level = (i) => clip(list[i]?.level ?? (list[i] ? 1 : 0)), a = level(0), b = level(1), bal = a + b ? (b - a) / (a + b) : -1;
  if (f) { put(F.level, 0.5); put(F.mix, clip(bal, -1, 1)); put(OSC[0][2], 0); put(OSC[1][2], 0); put(F.cutoff, clip(f.cutoff ?? 1)); put(F.reso, clip(f.resonance ?? 0)); put(F.track, clip((f.keyTrack ?? 0) / 2)); put(F.env, clip(f.envDepth ?? 0, -1, 1)); put(F.shape, { lpf: -1, bpf: 0, hpf: 1 }[f.type] ?? -1); if (f.type && !['lpf', 'bpf', 'hpf'].includes(f.type)) r.approximated.push(`Filter type ${f.type}: low pass`); r.mapped.push('Filter'); env('C', f.env, 'Filter envelope'); } else { put(OSC[0][2], a * 0.5); put(OSC[1][2], b * 0.5); }
  if (c.amp?.env) { env('A', c.amp.env, 'Amplifier envelope'); env('B', c.amp.env); }
  const v = c.voice ?? {}; if (v.mode === 'mono' || v.mode === 'legato') { put(V.mono, 1); put(V.legato, v.mode === 'legato' ? 1 / 3 : 0); r.mapped.push('Mono'); if (v.portamento?.on) { put(V.glide, clip(v.portamento.time ?? 0)); if (v.mode === 'legato') put(V.legato, 1); } } else if (v.portamento?.on) r.dropped.push('Glide (the C15 glides in Mono only)'); if (v.mode === 'unison') { put(V.voices, 3 / 23); put(V.detune, clip((v.unisonDetune ?? 10) / 2400)); r.approximated.push('Unison: 4 voices'); }
  const e = c.effects ?? {}; if (e.modulation?.level > 0) { put(FX.flanger, clip(e.modulation.level)); r.approximated.push(`${e.modulation.type ?? 'Modulation effect'}: flanger`); } if (e.delay?.level > 0) { put(FX.echo[0], clip(e.delay.level)); put(FX.echo[1], clip(e.delay.time ?? 0.4)); put(FX.echo[2], clip(e.delay.feedback ?? 0)); r.mapped.push('Echo'); } if (e.reverb?.level > 0) { put(FX.reverb, clip(e.reverb.level)); r.mapped.push('Reverb'); }
  if ((c.lfo ?? []).length) r.dropped.push('LFOs (the C15 has none; Envelope C can loop)'); if (c.arp?.on) r.dropped.push('Arpeggiator'); return { data: d, report: tidy(r) };
}
