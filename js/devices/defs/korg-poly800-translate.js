// Programs of the Poly-800 family to and from the common sound format. The first 21 bytes mean the same on all three units (the old ones have a
// chorus there, the Poly-800 II a delay and an equalizer after them): between them a sound is exact but for those.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { adsr, clamp, effectKind, hashBytes, paramIO, tidy } from './translate-helpers.js';
import * as P from './korg-poly800-params.js';

const { FAMILY } = P, FEET = [-12, 0, 12, 24], TRACK = [0, 0.5, 1], num = (v) => Number.isFinite(v), CENT = 20 / 3; // Detune lowers DCO 2: 20 cents at 3 (Korg's manuals)

export function programToCommon(L, d) {
  const { get } = paramIO(P.programParams(L)), v = (k) => get(d, k), u = (k, m = 31) => v(k) / m, both = v('mode') === 1;
  // six stages as four: the way from the peak to the sustain level is the decay
  const eg = (n) => { const b = u(`bp${n}`), s = u(`sustain${n}`), a = u(`decay${n}`), sl = u(`slope${n}`); return adsr(u(`attack${n}`), b > s + 0.05 ? Math.max(a, sl) : a, s, u(`release${n}`)); };
  const osc = [1, 2].slice(0, both ? 2 : 1).flatMap((n) => {
    const on = FEET.filter((_, k) => v(`f${n}${k}`));
    return on.length && v(`level${n}`) ? [{ wave: v(`wave${n}`) ? 'saw' : 'square', coarse: 12 * (v(`oct${n}`) - 1) + on[0] + (n === 2 ? v('interval') : 0), fine: n === 2 ? 0 - Math.round(CENT * v('detune')) : 0, level: u(`level${n}`) }] : [];
  });
  if (v('noise')) osc.push({ wave: 'noise', level: u('noise', 15) });
  const effects = {};
  if (L.two && v('effect')) effects[v('time') < 6 && v('modInt') ? 'modulation' : 'delay'] = { type: v('time') < 6 && v('modInt') ? 'Chorus' : 'Delay', time: u('time', 99), feedback: u('feedback', 15), level: u('effect', 15) };
  if (!L.two && v('chorus')) effects.modulation = { type: 'Chorus', level: 0.5 };
  return {
    model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: 'poly' }, osc,
    pitch: { lfo1: u('mgDco', 15) },
    filter: { type: 'lpf', slope: 24, cutoff: u('cutoff', 99), resonance: u('reso', 15), keyTrack: TRACK[v('track')], envDepth: (v('polarity') ? 1 : -1) * u('egInt', 15), lfo1: u('mgVcf', 15), env: eg(3) },
    amp: { env: eg(1) },
    lfo: [{ wave: 'triangle', rate: u('mgFreq', 15), fade: u('mgDelay', 15) }],
    ...(L.two ? { tone: { bass: u('bass', 12), treble: u('treble', 12) } } : {}),
    ...(Object.keys(effects).length ? { effects } : {}),
    extra: { family: FAMILY, model: L.key, program: toBase64(d), match: hashBytes(d) },
  };
}

export function programFromCommon(L, c, base) {
  const r = emptyReport(), from = c?.extra?.family === FAMILY && c.extra.program ? P.MODELS[c.extra.model] : null, mine = from && fromBase64(c.extra.program);
  if (mine?.length === from?.one && mine) {
    if (from.two === L.two) { r.mapped.push('the whole program (the same settings)'); return { data: P.tidyProgram(L, mine), report: r }; }
    const g = paramIO(P.programParams(from)).get;
    r.mapped.push('all settings of the DCOs, VCF, MG and envelopes');
    if (from.two) { if (g(mine, 'effect')) r.dropped.push('the digital delay'); if (g(mine, 'treble') !== 6 || g(mine, 'bass') !== 6) r.dropped.push('the equalizer'); } else if (g(mine, 'chorus')) r.dropped.push('the chorus (the Poly-800 II has a digital delay)');
    return { data: P.convertProgram(from, L, mine), report: r };
  }
  const d = Uint8Array.from(base), { set } = paramIO(P.programParams(L), r);
  const u = (k, v, what, m = 31) => { if (num(v)) set(d, k, clamp(m * v, 0, m), what); };
  const eg = (n, x, what) => { if (!x) return; u(`attack${n}`, x.attack, what); u(`decay${n}`, x.decay); u(`bp${n}`, x.sustain); u(`slope${n}`, 0); u(`sustain${n}`, x.sustain); u(`release${n}`, x.release); };
  // oscillators: the lower one is DCO 1, the unit tunes DCO 2 upwards only
  const oscs = (c.osc || []).filter((o) => o?.wave && o.level !== 0), noise = oscs.find((o) => o.wave === 'noise'), tuned = oscs.filter((o) => o.wave !== 'noise');
  const pitchOf = (o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0) + (Number(o.fine) || 0) / 100;
  let [one, two] = tuned.slice(0, 2).sort((a, b) => pitchOf(a) - pitchOf(b));
  const apart = two ? pitchOf(two) - pitchOf(one) : 0, over = apart - Math.floor(apart + 0.001);
  if (over > 0.001 && over < 0.4) [one, two] = [two, one]; // a detuned pair: DCO 2 is the one a little lower
  const place = (n, o, pitch) => { // the octave switch and one footage
    const oct = clamp(pitch / 12, -2, 3), at = clamp(oct, -1, 2);
    P.upTo(4).forEach((k) => set(d, `f${n}${k}`, FEET[k] === 12 * at ? 1 : 0)); set(d, `oct${n}`, 1 + clamp(oct - at, -1, 1), 'oscillator pitch');
    const saw = !/square|pulse/.test(o.wave); set(d, `wave${n}`, saw ? 1 : 0, 'oscillator waveforms');
    if (!/^(saw|square)$/.test(o.wave)) r.approximated.push(`waveform ${String(o.wave).replace(/^rom:/, '')} as a ${saw ? 'sawtooth' : 'square'}`);
    u(`level${n}`, o.level ?? 1, 'oscillator levels');
    if (o.sync) r.dropped.push('oscillator sync'); if (o.pwmDepth) r.dropped.push('pulse width modulation');
    return pitch - 12 * oct;
  };
  if (one) {
    const off = place(1, one, pitchOf(one)); if (Math.abs(off) >= 0.5) r.approximated.push('the tuning of DCO 1 (octaves only)');
    set(d, 'mode', two ? 1 : 0, two && 'both oscillators (DOUBLE, 4 voices)');
    if (two) {
      const p = pitchOf(two) - off, whole = Math.ceil(p - 0.4), step = ((whole % 12) + 12) % 12, cents = Math.round(100 * (whole - p)), detune = clamp(cents / CENT, 0, 3);
      place(2, two, whole - step); set(d, 'interval', step); set(d, 'detune', detune, cents > 0 ? 'detune' : undefined);
      if (Math.abs(cents - CENT * detune) > 4) r.approximated.push('the detune of DCO 2');
    }
  } else if (noise) { set(d, 'mode', 0); set(d, 'level1', 0); }
  u('noise', noise ? noise.level ?? 1 : 0, noise && 'noise', 15);
  if (tuned.length > 2) r.dropped.push(`${tuned.length - 2} more oscillator${tuned.length > 3 ? 's' : ''}`);
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('ring and cross modulation');
  if (num(c.mix?.balance) && one && two && one.level == null && two.level == null) { const b = tuned[0] === one ? c.mix.balance : -c.mix.balance; u('level1', Math.min(1, 1 - b)); u('level2', Math.min(1, 1 + b)); }
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('mono or unison (a play mode of the unit, not of a program)');
  if (c.voice?.portamento?.on) r.dropped.push('portamento');
  const f = c.filter;
  if (f) {
    u('cutoff', f.cutoff, 'filter cutoff', 99); u('reso', f.resonance, 'resonance', 15); if (num(f.keyTrack)) set(d, 'track', clamp(2 * f.keyTrack, 0, 2), 'filter key follow');
    if (num(f.envDepth)) { u('egInt', Math.abs(f.envDepth), 'filter envelope depth', 15); set(d, 'polarity', f.envDepth < 0 ? 0 : 1); }
    eg(3, f.env, 'filter envelope');
    if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
  }
  eg(1, c.amp?.env, 'amplifier envelope'); eg(2, c.amp?.env);
  if (one) r.approximated.push('one filter for all voices');
  if (c.pitch?.envDepth) r.dropped.push('the pitch envelope');
  const sum = (k) => Math.abs(c.pitch?.[k] || 0) + Math.abs(f?.[k] || 0), from2 = sum('lfo2') > sum('lfo1'), k = from2 ? 'lfo2' : 'lfo1', l = c.lfo?.[from2 ? 1 : 0] || c.lfo?.[0];
  u('mgDco', Math.abs(c.pitch?.[k] || 0), 'pitch LFO depth', 15); u('mgVcf', Math.abs(f?.[k] || 0), 'filter LFO depth', 15);
  if (sum(from2 ? 'lfo1' : 'lfo2') > 0) r.dropped.push('the second LFO (the unit has one)');
  if (c.amp?.lfo1 || c.amp?.lfo2) r.dropped.push('tremolo');
  if (l) { u('mgFreq', l.rate, 'LFO speed', 15); u('mgDelay', l.fade ?? 0, null, 15); if (l.wave && l.wave !== 'triangle') r.approximated.push(`LFO waveform ${l.wave} as the unit's own`); }
  if (L.two && c.tone) { u('bass', c.tone.bass, 'bass and treble', 12); u('treble', c.tone.treble, null, 12); } else if (c.tone && (Math.abs((c.tone.bass ?? 0.5) - 0.5) > 0.05 || Math.abs((c.tone.treble ?? 0.5) - 0.5) > 0.05)) r.dropped.push('bass and treble');
  const fx = Object.entries(c.effects || {}).filter(([, e]) => e?.level > 0).map(([key, e]) => ({ key, e, kind: effectKind(e.type || key) })), of = (...kinds) => fx.find((x) => kinds.includes(x.kind));
  const moved = of('chorus', 'flanger'), use = L.two ? of('delay') ?? moved : moved;
  if (L.two) {
    u('effect', use?.e.level ?? 0, use && 'the digital delay', 15);
    if (use && use !== moved) { u('time', use.e.time ?? 0.5, null, 99); u('feedback', use.e.feedback ?? 0.3, null, 15); set(d, 'modInt', 0); }
    else if (use) { set(d, 'time', 2); set(d, 'feedback', use.kind === 'flanger' ? 8 : 0); set(d, 'modFreq', 8); set(d, 'modInt', 16); r.approximated.push(`${use.kind} as the delay, modulated`); }
  } else set(d, 'chorus', use ? 1 : 0, use && 'chorus');
  for (const x of fx) if (x !== use) r.dropped.push(x.e.type ? `${x.key}: ${x.e.type}` : x.key);
  if (c.velocity && c.velocity.on !== false && Object.values(c.velocity.depths || {}).some(Boolean)) r.dropped.push('velocity (the unit has none)');
  if (c.name) r.dropped.push('the name (programs have numbers only)');
  return { data: P.tidyProgram(L, d), report: tidy(r) };
}
