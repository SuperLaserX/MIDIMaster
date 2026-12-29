// Akai EWI4000s <-> the shared synth model (core/mainlib/common.js). The breath does the work of the envelopes here: their
// depth on the filter becomes the breath depth. A sound carries its own bytes in extra.sound, so it comes back as it was.
import { emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, paramIO, tidy, hashBytes } from './translate-helpers.js';
import * as D from './akai-ewi4000s-data.js';
import { SOUND } from './akai-ewi4000s-params.js';

const FAMILY = 'akai-ewi4000s', WAVES = [['Saw', 'saw'], ['Triangle', 'triangle'], ['Square', 'square']], TYPES = ['lpf', 'hpf', 'bpf', 'notch', null];
const ok = (v) => typeof v === 'number' && Number.isFinite(v);
const { get } = paramIO(SOUND);

export function toCommon(data) {
  const d = Uint8Array.from(data), v = (k) => get(d, k), u = (k) => v(k) / 127, both = (k) => clamp(((v(k) - 64) / 63) * 1000, -1000, 1000) / 1000;
  const osc = [1, 2].map((o) => {
    const [k, wave] = WAVES.reduce((a, b) => (v(`osc${o}${b[0]}`) > v(`osc${o}${a[0]}`) ? b : a)), strong = u(`osc${o}${k}`) * u(`osc${o}Level`);
    return { on: strong > 0, wave, level: strong, coarse: 12 * (v(`osc${o}Octave`) - 64) + v(`osc${o}Semi`) - 64, fine: v(`osc${o}Fine`) - 64, pulseWidth: 0.5 + u(`osc${o}Width`) / 2, pwmDepth: u(`osc${o}PwmDepth`) };
  });
  const noise = u('noiseLevel'); if (noise) osc.push({ on: true, wave: 'noise', level: noise });
  const type = TYPES[v('f1Type')], fx = {};
  if (v('chorusOn')) fx.modulation = { type: 'chorus', level: Math.max(Math.abs(both('chorusWet1')), Math.abs(both('chorusWet2'))) };
  if (v('delayLevel')) fx.delay = { type: 'delay', time: u('delayTime'), feedback: u('delayFeedback'), level: u('delayLevel') };
  if (v('reverbLevel')) fx.reverb = { type: 'reverb', time: (v('reverbTime') - 10) / 40, level: u('reverbLevel') };
  return {
    model: 1, kind: 'patch', name: D.name(d), voice: { mode: 'mono', bendUp: v('bendRange'), bendDown: v('bendRange') }, osc,
    ...(type ? { filter: { type, slope: 12, cutoff: (v('f1Cutoff') - 36) / 88, resonance: (v('f1Q') - 5) / 122, keyTrack: (v('f1Key') - 64) / 12, envDepth: u('f1Breath') } } : {}),
    amp: { level: u('ampLevel') }, ...(Object.keys(fx).length ? { effects: fx } : {}),
    extra: { family: FAMILY, model: FAMILY, sound: toBase64(d), match: hashBytes(d.slice(D.NAME_AT + D.NAME_LENGTH)) },
  };
}
export function fromCommon(c) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.sound ? fromBase64(c.extra.sound) : null;
  if (mine && D.isSound(mine)) { r.mapped.push('the whole sound (EWI4000s)'); return { data: Uint8Array.from(mine), report: r, choices: [] }; }
  const d = D.initSound(c?.name || 'Init'), { set } = paramIO(SOUND, r), to = (v, max = 127) => clamp((ok(v) ? v : 0) * max, 0, max);
  const all = (c?.osc ?? []).filter((o) => o && o.on !== false), noise = all.find((o) => o.wave === 'noise'), oscs = all.filter((o) => o !== noise).slice(0, 2);
  if (all.length > oscs.length + (noise ? 1 : 0)) r.dropped.push('the oscillators after the second');
  if (oscs.length || noise) for (const o of [1, 2]) {
    const s = oscs[o - 1]; for (const [k] of WAVES) set(d, `osc${o}${k}`, 0);
    if (!s) { set(d, `osc${o}Level`, 0); continue; }
    const k = { saw: 'Saw', supersaw: 'Saw', square: 'Square', pulse: 'Square', triangle: 'Triangle', sine: 'Triangle' }[s.wave];
    if (!k || ['supersaw', 'sine'].includes(s.wave)) r.approximated.push(`the wave ${s.wave ?? ''} as ${k ? k.toLowerCase() : 'a sawtooth'}`);
    set(d, `osc${o}${k ?? 'Saw'}`, 127, 'the oscillators'); set(d, `osc${o}Level`, ok(s.level) ? to(Math.min(1, s.level)) : 110);
    if (ok(s.coarse)) { let semi = Math.round(s.coarse), oct = 0; while (semi > 12 && oct < 2) { semi -= 12; oct++; } while (semi < -12 && oct > -2) { semi += 12; oct--; } if (Math.abs(semi) > 12) r.approximated.push('the pitch, moved by octaves'); while (Math.abs(semi) > 12) semi -= 12 * Math.sign(semi); set(d, `osc${o}Octave`, 64 + oct); set(d, `osc${o}Semi`, 64 + semi); }
    if (ok(s.fine)) set(d, `osc${o}Fine`, 64 + clamp(s.fine, -50, 50));
    if (k === 'Square' && ok(s.pulseWidth)) set(d, `osc${o}Width`, to(Math.abs(s.pulseWidth - 0.5) * 2)); if (ok(s.pwmDepth)) set(d, `osc${o}PwmDepth`, to(Math.min(1, s.pwmDepth)));
  }
  if (noise) set(d, 'noiseLevel', ok(noise.level) ? to(Math.min(1, noise.level)) : 60, 'the noise');
  const f = c?.filter;
  if (f && ok(f.cutoff)) {
    const t = TYPES.indexOf(f.type); if (t < 0) r.approximated.push('the filter type as low pass');
    set(d, 'f1Type', Math.max(0, t), 'the filter'); set(d, 'f1Cutoff', 36 + to(Math.min(1, f.cutoff), 88)); set(d, 'f1Q', 5 + to(Math.min(1, f.resonance ?? 0), 122)); set(d, 'f1Key', 64 + clamp((f.keyTrack ?? 0) * 12, -12, 24));
    if (ok(f.envDepth)) { set(d, 'f1Breath', to(Math.min(1, Math.max(0, f.envDepth)))); if (f.envDepth) r.approximated.push('the filter envelope as breath'); }
  }
  if (ok(c?.voice?.bendUp)) set(d, 'bendRange', clamp(c.voice.bendUp, 0, 12), 'the bend range');
  const fx = c?.effects ?? {};
  if (fx.modulation?.level) { set(d, 'chorusOn', 1, 'the chorus'); if (fx.modulation.type && fx.modulation.type !== 'chorus') r.approximated.push('the modulation effect as chorus'); }
  if (fx.delay?.level) { set(d, 'delayLevel', to(Math.min(1, fx.delay.level)), 'the delay'); if (ok(fx.delay.time)) set(d, 'delayTime', to(Math.min(1, fx.delay.time))); if (ok(fx.delay.feedback)) set(d, 'delayFeedback', to(Math.min(1, fx.delay.feedback))); }
  if (fx.reverb?.level) { set(d, 'reverbLevel', to(Math.min(1, fx.reverb.level)), 'the reverb'); if (ok(fx.reverb.time)) set(d, 'reverbTime', 10 + to(Math.min(1, fx.reverb.time), 40)); }
  if (c?.amp?.env) r.dropped.push('the envelope of the level (the breath plays it)');
  if (c?.lfo?.length || c?.pitch?.lfo1) r.dropped.push('the vibrato LFO (the bite does it)');
  if (c?.voice?.mode === 'poly') r.dropped.push('playing chords (one note, and one more from the OCT button)');
  return { data: d, report: tidy(r), choices: [] };
}
