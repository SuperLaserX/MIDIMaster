// Peavey DPM-SP tone <-> the shared synth model (core/mainlib/common.js): one wave of the sample memory, a low pass filter, envelope 1 and
// 2, the LFO. A tone carries its own bytes in extra.sound, so it comes back as it was.
import { emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, paramIO, tidy, hashBytes, featureChoice } from './translate-helpers.js';
import * as D from './peavey-dpmsp-data.js';
import { tone as params } from './peavey-dpmsp-params.js';

const ID = 'peavey-dpmsp', ok = (v) => typeof v === 'number' && Number.isFinite(v), LFOS = ['triangle', 'square', 'saw', 'sine', 'sine', 'sample-hold', 'random', 'random'];
const io = paramIO(params), byKey = new Map(params.map((p) => [p.key, p]));
export function toCommon(data) {
  const d = Uint8Array.from(data), v = (k) => io.get(d, k), u = (k) => v(k) / 99;
  const env = (n) => { const gate = !v(`env${n}Sustain`); return { attack: Math.abs(u(`env${n}Attack`)), decay: gate ? u(`env${n}Decay`) : u(`env${n}Sustain`), sustain: gate && v(`env${n}Decay`) < 99 ? 0 : 1, release: u(`env${n}Release`) }; };
  const amp = v('dcaEnv'), filter = v('dcfEnv');
  return {
    model: 1, kind: 'patch', name: D.nameOf(d), voice: { mode: 'poly' }, osc: [{ on: true, wave: `sample:${v('wave')}`, level: 1, coarse: 0, fine: 0 }],
    pitch: { lfo1: u('dcoLfo') }, filter: { type: 'lpf', cutoff: u('cutoff'), resonance: u('res'), envDepth: filter ? u('dcfEnvAmt') : 0, lfo1: u('dcfLfo'), ...(filter ? { env: env(filter) } : {}) },
    amp: { level: 1, ...(amp ? { env: env(amp) } : {}) }, lfo: [{ wave: LFOS[v('lfoShape')], rate: u('lfoSpeed') }], velocity: { on: !!(v('dcaVel') || v('dcfVel')) },
    extra: { family: ID, model: ID, sound: toBase64(d), match: hashBytes(d.slice(D.NAME)) },
  };
}
export function fromCommon(c) {
  const r = emptyReport(), mine = c?.extra?.family === ID && c.extra.sound ? fromBase64(c.extra.sound) : null, choices = [];
  if (mine?.length === D.SIZE.tone) { r.mapped.push('the whole tone (DPM-SP)'); return { data: Uint8Array.from(mine), report: r, choices }; }
  const d = D.init.tone(c?.name || 'Init tone'), { set } = paramIO(params, r), to = (v) => clamp((ok(v) ? v : 0) * 99, 0, 99), both = (v) => clamp((ok(v) ? v : 0) * 99, -99, 99);
  const oscs = (c?.osc ?? []).filter((o) => o && o.on !== false), wave = String(oscs[0]?.wave ?? 'saw');
  r.approximated.push(`the wave ${wave.replace(/^\w+:/, '')}: the DPM-SP plays only the waves in its memory`); choices.push(featureChoice('the wave', 'osc-wave', wave, byKey.get('wave').options, 0, { param: 'wave' }));
  if (oscs.length > 1) r.dropped.push('the oscillators after the first'); if (c?.mix?.ring || c?.mix?.crossMod) r.dropped.push('ring and cross modulation');
  const envelope = (n, e, what) => { const hold = (e.sustain ?? 1) >= 0.5; set(d, `env${n}Attack`, to(e.attack), what); set(d, `env${n}Sustain`, 0); set(d, `env${n}Decay`, hold ? 99 : Math.min(98, to(e.decay))); set(d, `env${n}Release`, to(e.release)); if (e.sustain > 0 && e.sustain < 1) r.approximated.push(`the sustain level of ${what} as ${hold ? 'full' : 'none'}`); };
  if (c?.amp?.env) { envelope(1, c.amp.env, 'the envelope of the level'); set(d, 'dcaEnv', 1); }
  const f = c?.filter;
  if (f && ok(f.cutoff)) {
    if (f.type && f.type !== 'lpf') r.approximated.push('the filter type as low pass'); set(d, 'cutoff', to(Math.min(1, f.cutoff)), 'the filter');
    if (f.resonance) r.dropped.push('the resonance (only an SP+ has it: set it by hand)');
    if (f.envDepth) { set(d, 'dcfEnv', 2); set(d, 'dcfEnvAmt', both(f.envDepth)); } if (f.env) envelope(2, f.env, 'the envelope of the filter'); if (f.lfo1) set(d, 'dcfLfo', both(f.lfo1)); if (f.keyTrack) r.dropped.push('the key tracking of the filter (it is a setting of the preset)');
  }
  if (c?.pitch?.lfo1) set(d, 'dcoLfo', both(c.pitch.lfo1), 'the vibrato'); if (c?.pitch?.envDepth) r.dropped.push('the envelope of the pitch');
  const l = c?.lfo?.[0]; if (l) { const w = LFOS.indexOf(l.wave); if (w >= 0) set(d, 'lfoShape', w); if (ok(l.rate)) set(d, 'lfoSpeed', to(Math.min(1, l.rate)), 'the LFO'); set(d, 'lfoAmt', 99); } if (c?.lfo?.[1]) r.dropped.push('the second LFO');
  if (c?.velocity?.on) { set(d, 'dcaVel', 60); r.approximated.push('the velocity, on the level'); }
  if (Object.values(c?.effects ?? {}).some((x) => x?.level)) r.dropped.push('the effects'); if (['mono', 'legato', 'unison'].includes(c?.voice?.mode)) r.dropped.push('playing one note at a time');
  return { data: d, report: tidy(r), choices };
}
