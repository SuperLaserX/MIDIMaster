// minilogue xd programs <-> the shared model (core/mainlib/common.js). The multi engine is oscillator 3 or the noise. `extra`
// keeps the unit's own bytes, so another minilogue xd takes the program back exactly, sequence and motion included.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy } from './translate-helpers.js';
import { pitchCents, egPercent, nearest } from './korg-logue-params.js';
import { unisonCents, MOD_FX } from './korg-prologue-params.js';
import { read, put as write, initProgram, nameAt, isProgram, modern, ENGINE, UNISON, POLY } from './korg-minilogue-xd-params.js';

const ID = 'korg-minilogue-xd', WAVE = ['square', 'triangle', 'saw'], FOOT = [-12, 0, 12, 24], CUTOFF = 0, PITCH2 = 1, PITCH = 2, LFO_PITCH = 2, OPEN = 0.004;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v))), signed = (v) => Math.max(-511, v - 512) / 511;

export function toCommon(d) {
  const g = (k) => read(d, k), u = (k) => g(k) / 1023, to = g('lfotarget'), lfo = signed(g('lfoint')), mode = g('mode'), engine = g('engine'), target = g('egtarget'), eg = egPercent(g('egint')) / 100, env = { attack: u('egA'), decay: u('egD') };
  const osc = (n) => ({ wave: WAVE[g(`v${n}wave`)] ?? 'saw', coarse: FOOT[g(`v${n}oct`)], fine: pitchCents(g(`v${n}pitch`)), control1: u(`v${n}shape`), level: u(`v${n}level`), ...(n === 2 && g('sync') ? { sync: true } : {}) });
  const multi = { wave: ['noise', 'sine'][engine] ?? `rom:User ${g('user') + 1}`, coarse: FOOT[g('moct')], control1: u(['nshape', 'vshape', 'ushape'][engine] ?? 'nshape'), level: u('mlevel') };
  const wet = (k) => Math.max(0, Math.min(1, 1 - g(k) / 1023)), effects = {};
  if (g('modon')) effects.modulation = { type: (MOD_FX.find(([v]) => v === g('modtype'))?.[1] ?? 'chorus').toLowerCase(), rate: u('modtime'), level: u('moddepth') };
  if (g('delayon')) effects.delay = { type: 'delay', time: u('delaytime'), feedback: u('delaydepth'), level: wet('delaywet') };
  if (g('reverbon')) effects.reverb = { type: 'reverb', time: u('reverbtime'), level: wet('reverbwet') };
  if (g('drive')) effects.drive = { type: 'drive', level: g('drive') / 2 };
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameAt(d),
    voice: { mode: mode === UNISON ? 'unison' : 'poly', ...(mode === UNISON ? { unisonDetune: unisonCents(g('depth')) } : {}), portamento: { on: g('porta') > 0, time: g('porta') / 127 }, bendUp: g('bendup'), bendDown: -g('benddown'), octave: g('octave') - 2 },
    osc: [osc(1), osc(2), ...(g('mlevel') ? [multi] : [])], mix: { crossMod: u('xmod'), ring: !!g('ring') },
    pitch: { lfo1: to === LFO_PITCH ? lfo : 0, envDepth: target === CUTOFF ? 0 : eg, ...(target !== CUTOFF && Math.abs(eg) > OPEN ? { env } : {}), target: target === PITCH2 ? 'osc2' : 'osc1+2' },
    filter: { type: 'lpf', slope: 12, cutoff: u('cutoff'), resonance: u('resonance'), envDepth: target === CUTOFF ? eg : 0, keyTrack: g('keytrack') / 2, velocity: g('egvel') / 127, lfo1: to === CUTOFF ? lfo : 0, env: { ...env, sustain: 0, release: env.decay } },
    amp: { level: 1, env: { attack: u('ampA'), decay: u('ampD'), sustain: u('ampS'), release: u('ampR') } }, lfo: [{ wave: WAVE[g('lfowave')] ?? 'triangle', rate: u('lforate') }],
    ...(Object.keys(effects).length ? { effects } : {}), extra: { family: ID, model: ID, program: toBase64(d) },
  };
}

export function fromCommon(c) {
  const r = emptyReport(), done = (what) => what && r.mapped.push(what), near = (what) => r.approximated.push(what), lost = (what) => r.dropped.push(what);
  if (c?.extra?.family === ID && c.extra.program) { const b = fromBase64(c.extra.program); if (isProgram(b)) { done('the whole program'); return { data: modern(b), report: r }; } }
  const d = initProgram(c?.name || 'Init'), f = c?.filter, v = c?.voice || {}, pitch = c?.pitch || {};
  const put = (k, x, what) => { if (Number.isFinite(x)) { write(d, k, Math.round(x)); done(what); } }, full = (k, x, what) => { if (Number.isFinite(x)) put(k, clamp(x * 1023, 0, 1023), what); }, both = (k, x, what) => { if (Number.isFinite(x)) put(k, clamp(512 + x * 511, 0, 1023), what); };
  const all = (c?.osc || []).filter(Boolean), isNoise = (o) => /noise/.test(o.wave), noises = all.filter(isNoise), tones = all.filter((o) => !isNoise(o));
  if (all.length) {
    const bal = c.mix?.balance;
    for (const i of [0, 1]) {
      const o = tones[i], n = i + 1; if (!o) { put(`v${n}level`, 0); continue; }
      const wave = String(o.wave || 'saw'), plain = { supersaw: 'saw', pulse: 'square', sine: 'triangle', 'triangle-mod': 'triangle' }[wave] ?? wave, w = WAVE.indexOf(plain);
      put(`v${n}wave`, w < 0 ? 2 : w, `VCO ${n} Wave`); if (plain !== wave || w < 0) near(`VCO ${n} Wave ${wave.replace(/^rom:/, '')} as ${WAVE[w < 0 ? 2 : w]}`);
      const total = (typeof o.coarse === 'number' ? o.coarse * 100 : 0) + (Number.isFinite(o.fine) ? o.fine : 0), oct = clamp(total / 1200, -1, 2), rest = total - 1200 * oct;
      put(`v${n}oct`, oct + 1); put(`v${n}pitch`, nearest(pitchCents, rest), `VCO ${n} Pitch`); if (Math.abs(rest) > 1200) near(`VCO ${n} Pitch (out of range)`);
      full(`v${n}shape`, Number.isFinite(o.pulseWidth) && plain === 'square' ? Math.min(1, Math.abs(o.pulseWidth - 0.5) * 2) : o.control1, `VCO ${n} Shape`);
      full(`v${n}level`, o.level ?? (Number.isFinite(bal) ? Math.min(1, i ? 1 + bal : 1 - bal) : 1), `VCO ${n} Level`);
    }
    // the multi engine has the noise, or else a third oscillator
    const level = c.mix?.noise ?? noises[0]?.level ?? (noises.length ? 1 : 0), third = tones[2];
    if (level > 0.02) { put('engine', ENGINE.noise); full('nshape', noises[0]?.control1 ?? 1); full('mlevel', level, 'Noise'); if (third) lost(`oscillators 3-${tones.length}`); } else if (third && (third.level ?? 1) > 0.02) {
      put('engine', ENGINE.vpm); full('vshape', third.wave === 'sine' ? third.control1 ?? 0 : 0.2); put('moct', clamp((typeof third.coarse === 'number' ? third.coarse : 0) / 12, -1, 2) + 1); full('mlevel', third.level ?? 1, 'Multi Engine'); if (third.wave !== 'sine') near(`oscillator 3 (${String(third.wave).replace(/^rom:/, '')}) as VPM`); if (tones.length > 3) lost(`oscillators 4-${tones.length}`);
    }
    put('sync', +tones.slice(0, 2).some((o) => o.sync), 'Sync'); if (c.mix && 'ring' in c.mix) put('ring', +!!c.mix.ring, 'Ring'); full('xmod', c.mix?.crossMod, 'Cross Mod Depth');
  }
  if (v.mode) { put('mode', v.mode === 'poly' ? POLY : UNISON, 'Voice Mode'); put('depth', v.mode === 'unison' ? clamp(((v.unisonDetune ?? 10) * 1023) / 50, 0, 1023) : 0); if (!/poly|unison/.test(v.mode)) near(`Voice Mode ${v.mode} as Unison without detune`); }
  if (v.portamento) put('porta', v.portamento.on === false ? 0 : clamp((v.portamento.time ?? 0) * 127, 0, 127), 'Portamento');
  if (Number.isFinite(v.bendUp)) put('bendup', clamp(Math.abs(v.bendUp), 0, 12), 'Bend Range'); if (Number.isFinite(v.bendDown)) put('benddown', clamp(Math.abs(v.bendDown), 0, 12)); if (Math.max(Math.abs(v.bendUp ?? 0), Math.abs(v.bendDown ?? 0)) > 12) near('Bend Range (12 at most)');
  if (Number.isFinite(v.octave)) put('octave', clamp(v.octave, -2, 2) + 2, 'Octave');
  if (f) {
    if (f.type === 'off' || f.type === 'hpf') { full('cutoff', 1); full('resonance', 0); if (f.type === 'hpf') lost('the high pass filter'); } else { full('cutoff', f.cutoff, 'Cutoff'); full('resonance', f.resonance, 'Resonance'); if (f.type && f.type !== 'lpf') near(`filter type ${f.type} as a low pass`); }
    if (f.slope > 12) near(`filter slope ${f.slope} dB as 12 dB`);
    if (Number.isFinite(f.keyTrack)) put('keytrack', clamp(f.keyTrack * 2, 0, 2), 'Keyboard Track'); if (Number.isFinite(f.velocity)) put('egvel', clamp(f.velocity * 127, 0, 127), 'EG Velocity');
  }
  if (c?.filter2?.type && c.filter2.type !== 'off') lost('filter 2');
  // one EG with attack and decay, for the cutoff or the pitch
  const toPitch = Math.abs(pitch.envDepth ?? 0) > OPEN && Math.abs(f?.envDepth ?? 0) <= OPEN, e = toPitch ? pitch.env : f?.env, depth = toPitch ? pitch.envDepth : f?.envDepth;
  if (Number.isFinite(depth)) { put('egtarget', !toPitch ? CUTOFF : pitch.target === 'osc2' ? PITCH2 : PITCH, 'EG Target'); put('egint', nearest(egPercent, depth * 100), 'EG Int'); }
  if (e) { full('egA', e.attack ?? 0); full('egD', e.decay ?? 0, 'EG'); if ((e.sustain ?? 0) > 0.02) near('the filter envelope: this EG has no sustain'); }
  if (!toPitch && Math.abs(pitch.envDepth ?? 0) > OPEN) lost('the pitch envelope (one EG)');
  const a = c?.amp?.env; if (a) { full('ampA', a.attack ?? 0); full('ampD', a.decay ?? 0); full('ampS', a.sustain ?? 1); full('ampR', a.release ?? 0, 'Amp EG'); }
  const l = c?.lfo?.[0]; if (l) { let w = WAVE.indexOf(l.wave); if (w < 0) { w = l.wave === 'saw-down' ? 2 : 1; if (l.wave) near(`LFO Wave ${l.wave} as ${WAVE[w]}`); } put('lfowave', w, 'LFO Wave'); full('lforate', l.rate, 'LFO Rate'); }
  const to = [[LFO_PITCH, pitch.lfo1, 'pitch'], [CUTOFF, f?.lfo1, 'cutoff']].filter(([, x]) => Number.isFinite(x) && Math.abs(x) > OPEN).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]));
  if (to.length) { put('lfotarget', to[0][0], 'LFO Target'); both('lfoint', to[0][1], 'LFO Int'); if (to[1]) lost(`LFO to ${to[1][2]} (one target)`); }
  if (c?.lfo?.[1] && (pitch.lfo2 || f?.lfo2 || c.amp?.lfo2)) lost('LFO 2');
  if (c?.layers?.length) lost(c.layers.length > 1 ? `layers 1-${c.layers.length} (one timbre)` : 'the second layer (one timbre)');
  const wet = (k, x) => put(k, clamp((1 - Math.max(0, Math.min(1, x ?? 0.4))) * 1023, 0, 1023));
  for (const [k, x] of Object.entries(c?.effects || {})) {
    if (!x) continue; const kind = `${k} ${x.type ?? ''}`.toLowerCase();
    if (/drive|dist/.test(kind)) put('drive', clamp((x.level ?? 0.5) * 2, 0, 2), 'Drive');
    else if (/delay|echo/.test(kind)) { put('delayon', 1); full('delaytime', x.time ?? 0.5); full('delaydepth', x.feedback ?? 0.3, 'Delay'); wet('delaywet', x.level); }
    else if (/reverb/.test(kind)) { put('reverbon', 1); full('reverbtime', x.time ?? 0.5, 'Reverb'); wet('reverbwet', x.level); }
    else if (k === 'modulation' || /chorus|ensemble|phas|flang/.test(kind)) { const t = /ensemble/.test(kind) ? 2 : /phas/.test(kind) ? 3 : /flang/.test(kind) ? 4 : 1; put('modon', 1); put('modtype', t, 'Mod Effect'); full('modtime', x.rate ?? 0.4); full('moddepth', x.level ?? 0.5); if (t === 1 && !/chorus/.test(kind)) near(`effect ${x.type || k} as Chorus`); }
    else lost(`effect ${x.type || k}`);
  }
  return { data: d, report: tidy(r) };
}
