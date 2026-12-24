// DVP-1 programs to and from the common sound format. A voice processor has no oscillator and no filter of the usual kind: what
// another instrument can use is the Int Wave mode's stored voice, the two envelopes, the MG, bend, portamento, chorus and unison.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy as tidyReport, hashBytes, clamp, nearestName } from './translate-helpers.js';
import { PARAMS, SIZE, WAVES, MODES, OFF, tidy, modeOf } from './korg-dvp1-params.js';

export const FAMILY = 'korg-dvp1';
const num = (x) => Number.isFinite(x), waveId = (w) => `rom:DVP-1 ${WAVES[w]}`;

export function toCommon(d) {
  const { get } = paramIO(PARAMS), v = (k) => get(d, k), u = (k, m = 15) => v(k) / m, mode = modeOf(d);
  const notes = [1, 2, 3, 4, 5].map((n) => v(`note${n}`)).filter((x) => x !== OFF);
  const osc = mode === 1 ? notes.map((semis) => ({ wave: 'rom:DVP-1 input', coarse: semis }))
    : [{ wave: mode === 2 ? waveId(v('wave')) : 'rom:DVP-1 input', coarse: mode === 3 ? v('coarse') : 0, fine: mode === 3 ? v('fine') : 0 }];
  return {
    model: COMMON_MODEL, kind: 'patch', name: '',
    voice: { mode: v('unisonOn') ? 'unison' : 'poly', portamento: { on: v('porta') > 0, time: u('porta') }, bendUp: v('bendPitch'), bendDown: v('bendPitch') },
    osc,
    pitch: { lfo1: u('mgPitch'), envDepth: (v('pPolarity') ? 1 : -1) * u('pInt'), env: { attack: u('pAttack'), decay: u('pDecay') } },
    amp: { lfo1: u('mgDca'), env: { attack: u('aAttack'), decay: 0, sustain: 1, release: u('aRelease') } },
    lfo: [{ wave: 'triangle', rate: u('mgRate'), fade: u('mgDelay') }],
    ...(v('chorusOn') ? { effects: { modulation: { type: 'Chorus', level: v('cEffect') / 3 } } } : {}),
    velocity: { on: false, depths: {} },
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}

export function fromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null;
  if (mine?.length === SIZE) { r.mapped.push('the whole program (the same kind of instrument)'); return { data: tidy(mine), report: r }; }
  const { set } = paramIO(PARAMS, r), u = (k, x, what, m = 15) => { if (num(x)) set(d, k, clamp(m * x, 0, m), what); };
  // it plays without an input only in Int Wave mode
  set(d, 'mode', 2);
  const [one, ...more] = (c?.osc || []).filter((o) => o?.wave && o.wave !== 'noise' && o.level !== 0);
  if (one) {
    const own = WAVES.findIndex((w) => one.wave === waveId(w)), w = own >= 0 ? own : Math.max(0, nearestName(String(one.wave).replace(/^rom:/, ''), WAVES));
    set(d, 'wave', w);
    if (own >= 0) r.mapped.push('the waveform'); else r.approximated.push(`${String(one.wave).replace(/^rom:/, '')} as the stored voice ${w + 1} (${MODES[2]} mode)`);
  }
  if (more.length) r.dropped.push(`${more.length} more oscillator${more.length > 1 ? 's' : ''}`);
  if (c?.filter) r.dropped.push('the filter (the DVP-1 shapes the sound by formants)');
  const voice = c?.voice || {};
  set(d, 'unisonOn', voice.mode === 'unison' ? 1 : 0, 'the voice mode');
  if (voice.mode === 'mono' || voice.mode === 'legato') r.approximated.push('one voice as five voices');
  if (voice.portamento) u('porta', voice.portamento.on === false ? 0 : voice.portamento.time, 'portamento');
  if (num(voice.bendUp)) { set(d, 'bendPitch', clamp(voice.bendUp, 0, 12), 'the bend range'); if (voice.bendUp > 12 || (num(voice.bendDown) && voice.bendDown !== voice.bendUp)) r.approximated.push('the bend range (one value, 12 semitones at most)'); }
  const pitch = c?.pitch || {}, amp = c?.amp || {}, lfo = c?.lfo?.[0];
  u('mgPitch', Math.abs(pitch.lfo1 ?? NaN), 'vibrato'); u('mgDca', Math.abs(amp.lfo1 ?? NaN), 'tremolo');
  if (num(pitch.envDepth)) { set(d, 'pPolarity', pitch.envDepth < 0 ? 0 : 1, 'the pitch envelope'); u('pInt', Math.abs(pitch.envDepth)); u('pAttack', pitch.env?.attack); u('pDecay', pitch.env?.decay); }
  if (amp.env) {
    u('aAttack', amp.env.attack, 'the level envelope'); u('aRelease', amp.env.release);
    if (num(amp.env.sustain) && amp.env.sustain < 1) r.approximated.push('the level envelope (attack and release only)');
  }
  if (lfo) { u('mgRate', lfo.rate, 'the modulation rate'); u('mgDelay', lfo.fade); if (lfo.wave && lfo.wave !== 'triangle' && lfo.wave !== 'sine') r.approximated.push(`the ${lfo.wave} modulation as the DVP-1's one shape`); }
  const fx = c?.effects?.modulation;
  set(d, 'chorusOn', fx && /chorus|ensemble/i.test(fx.type || '') ? 1 : 0, 'the chorus');
  if (fx && num(fx.level)) set(d, 'cEffect', clamp(1 + 2 * fx.level, 1, 3));
  if (fx && !/chorus|ensemble/i.test(fx.type || '')) r.dropped.push(`the ${String(fx.type || 'modulation').toLowerCase()} effect`);
  if (c?.effects?.delay) r.dropped.push('the delay');
  if (c?.velocity?.on) r.dropped.push('velocity (the DVP-1 has none)');
  return { data: tidy(d), report: tidyReport(r) };
}
