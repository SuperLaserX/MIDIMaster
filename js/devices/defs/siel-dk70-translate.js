// DK-70 programs to and from the common sound format. One wave (saw or square) for both oscillators; the second one is there in Double
// mode, a fixed interval above the first, with its own amplifier envelope.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy as tidyReport, adsr, hashBytes, clamp, effectKind } from './translate-helpers.js';
import { BY_KEY, SIZE, initProgram, progName, lowest, highest } from './siel-dk70-data.js';

const FAMILY = 'siel-dk70', FEET = [64, 65, 66, 67], TRACK = [0, 0.5, 1], MOVE = 2; // the fine tune is the speed of a slow up and down movement; the unit's own chorus is the same movement at speed 2
const near = (list, v) => list.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(list[best] - v) ? i : best), 0);

export function toCommon(d) {
  const g = (n) => BY_KEY.get(`p${progName(n)}`).get(d), u = (n) => g(n) / 15;
  const env = (at) => { const [a, dec, bp, sl, su, r] = [0, 1, 2, 3, 4, 5].map((i) => u(at + i)); return adsr(a, bp > su + 0.05 && su < bp ? Math.max(dec, sl) : dec, su, r); };
  const saw = g(62) === 2, levels = FEET.map(g), top = saw ? g(63) - 1 : levels.indexOf(Math.max(...levels)), osc = [];
  if (g(62)) {
    const one = { wave: saw ? 'saw' : 'square', coarse: 12 * (top - 1), fine: 0, level: g(82) / 15 };
    osc.push(one); if (g(8) === 2) osc.push({ ...one, coarse: one.coarse + g(21), fine: 0 });
  }
  if (g(23)) osc.push({ wave: 'noise', level: u(23) });
  const lfo = (n) => (g(n * 10 + 5) === 2 ? Math.max(u(n * 10 + 2), u(n * 10 + 3)) : u(n * 10 + 3)), fade = (n) => (g(n * 10 + 5) === 2 ? u(n * 10 + 4) : 0);
  return {
    model: COMMON_MODEL, kind: 'patch', name: '',
    voice: { mode: 'poly' }, osc,
    pitch: { lfo1: lfo(5) },
    filter: { type: 'lpf', slope: 24, cutoff: g(71) / 99, resonance: u(72), keyTrack: TRACK[g(73)] ?? 1, envDepth: u(75), lfo2: lfo(4), env: env(31) },
    amp: { env: env(1) },
    lfo: [{ wave: 'triangle', rate: u(51), fade: fade(5) }, { wave: g(46) === 2 ? 'square' : 'triangle', rate: u(41), fade: fade(4) }],
    ...(g(81) || g(22) ? { effects: { modulation: { type: 'Chorus', level: 0.5 } } } : {}),
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}

export function fromCommon(c, base) {
  const r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null;
  if (mine?.length === SIZE) { r.mapped.push('the whole program'); return { data: mine, report: r }; }
  const d = base?.length === SIZE ? Uint8Array.from(base) : initProgram(), num = Number.isFinite;
  const set = (n, v, what) => { if (!num(v)) return; const p = BY_KEY.get(`p${progName(n)}`); p.set(d, clamp(v, lowest(p), highest(p))); if (what) r.mapped.push(what); }, u = (n, v, what, m = 15) => { if (num(v)) set(n, m * v, what); };
  // the oscillators: the lower one first
  const oscs = (c.osc || []).filter((o) => o?.wave && o.on !== false && o.level !== 0), noise = oscs.find((o) => o.wave === 'noise');
  let [one, two, ...more] = oscs.filter((o) => o.wave !== 'noise');
  const pitchOf = (o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0) + (Number(o.fine) || 0) / 100, squareOf = (o) => /square|pulse/.test(o.wave);
  if (one && two && pitchOf(two) < pitchOf(one)) [one, two] = [two, one];
  if (one) {
    const square = squareOf(one), foot = clamp(Math.floor((pitchOf(one) + 12.01) / 12), 0, square ? 3 : 2), off = pitchOf(one) - 12 * (foot - 1);
    set(62, square ? 1 : 2, 'oscillator waveforms'); if (square) FEET.forEach((n, i) => set(n, i === foot ? 15 : 0)); else set(63, foot + 1);
    set(82, Math.max(1, 12 * Math.max(one.level ?? 1, two?.level ?? 0)), 'oscillator levels');
    for (const o of [one, two].filter(Boolean)) {
      if (!/^(saw|square)$/.test(o.wave)) r.approximated.push(`waveform ${String(o.wave).replace(/^rom:/, '')} as ${square ? 'square' : 'saw'}`); else if (squareOf(o) !== square) r.approximated.push(`the ${o.wave} of the second oscillator as ${square ? 'square' : 'saw'}`);
      if (o.sync) r.dropped.push('oscillator sync'); if (o.pwmDepth) r.dropped.push('pulse width modulation');
    }
    if (Math.abs(off) >= 0.5) r.approximated.push('the tuning of the first oscillator (octaves only)');
    set(8, two ? 2 : 1); set(21, 0); set(22, 0);
    if (two) { const p = Math.max(0, pitchOf(two) - pitchOf(one)), semi = clamp(Math.round(p), 0, 61); set(21, semi, 'oscillator pitch'); if (Math.abs(p - semi) >= 0.01 && Math.abs(p - semi) <= 0.3) { set(22, MOVE); r.approximated.push('the detune: a slow movement'); } if (Math.abs(p - semi) > 0.3) r.approximated.push('the pitch of the second oscillator: the nearest interval'); }
  }
  set(23, 15 * (noise ? noise.level ?? 1 : 0), noise && 'noise');
  if (more.length) r.dropped.push(`${more.length} more oscillator${more.length > 1 ? 's' : ''}`);
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('ring and cross modulation');
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push(`${c.voice.mode} mode (the unit is polyphonic only)`);
  if (c.voice?.portamento?.on) r.dropped.push('portamento');
  // the filter and the envelopes
  const eg = (at, e, what) => { if (!e) return; [e.attack, e.decay, e.sustain, e.decay, e.sustain, e.release].forEach((v, i) => u(at + i, v, i ? null : what)); }, f = c.filter;
  if (f) {
    u(71, f.cutoff, 'filter cutoff', 99); u(72, f.resonance, 'resonance');
    if (num(f.keyTrack)) set(73, near(TRACK, Math.max(0, f.keyTrack)), 'filter key track');
    if (num(f.envDepth)) { u(75, Math.max(0, f.envDepth), 'filter envelope depth'); if (f.envDepth < 0) r.dropped.push('negative filter envelope'); }
    eg(31, f.env, 'filter envelope');
    if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
  }
  eg(1, c.amp?.env, 'amplifier envelope'); eg(11, c.amp?.env);
  // two LFOs with fixed tasks: one for the pitch, one for the filter
  const lfo = (at, from, what) => {
    const n = Math.abs(from?.lfo2 || 0) > Math.abs(from?.lfo1 || 0) ? 2 : 1, depth = Math.abs(from?.[`lfo${n}`] || 0), l = c.lfo?.[n - 1];
    u(at + 2, depth, depth ? what : null); u(at + 3, l?.fade ? 0 : depth); set(at + 5, 2);
    if (!l) return; u(at + 1, l.rate); u(at + 4, l.fade ?? 0);
    if (!depth || !l.wave) return;
    const square = l.wave === 'square'; if (at === 40) set(46, square ? 2 : 1);
    if (l.wave !== 'triangle' && !(at === 40 && square)) r.approximated.push(`LFO waveform ${l.wave} as triangle`);
  };
  lfo(50, c.pitch, 'LFO to pitch'); lfo(40, f, 'LFO to filter');
  if (c.pitch?.envDepth) r.dropped.push('the pitch envelope');
  if (c.amp?.lfo1 || c.amp?.lfo2) r.dropped.push('tremolo');
  let chorus = 0; // one chorus
  for (const [key, e] of Object.entries(c.effects || {})) {
    if (!(e?.level > 0)) continue;
    const kind = effectKind(e.type || key);
    if (['chorus', 'flanger', 'ensemble'].includes(kind) && !chorus) { chorus = 1; r[kind === 'chorus' ? 'mapped' : 'approximated'].push(kind === 'chorus' ? 'the chorus' : `${kind} as the chorus`); } else r.dropped.push(e.type ? `${key}: ${e.type}` : key);
  }
  set(81, chorus); if (chorus) set(22, 0); // the chorus takes the place of the fine tune
  if (c.velocity?.on !== false && Object.values(c.velocity?.depths || {}).some(Boolean)) r.dropped.push('velocity depths (the unit has one switch for all programs)');
  if (c.name) r.dropped.push('the name (programs have numbers only)');
  return { data: d, report: tidyReport(r) };
}
