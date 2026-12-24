// DSS-1 programs to and from the common sound format. A program plays two multisounds (samples in the unit's memory): they are
// named by their numbers only, so another instrument's waveforms keep the multisounds the program had.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy as tidyReport, adsr, hashBytes, clamp, effectKind } from './translate-helpers.js';
import { PARAMS, SIZE, tidy, nameOf, withName, NAME_LEN } from './korg-dss1-params.js';

export const FAMILY = 'korg-dss1';
const MODES = ['poly', 'poly', 'unison'], waveId = (n) => `sample:DSS-1 multisound ${n + 1}`;
/** The values that make the sound: without the name and the range limit, which is the unit's own. */
const values = (d) => { const e = Uint8Array.from(d.subarray(0, 80)); e[62] = 0; return e; };

export function toCommon(d, model = FAMILY) {
  const { get } = paramIO(PARAMS), v = (k) => get(d, k), u = (k, m = 63) => v(k) / m;
  // six stages as four: the way from the peak to the sustain level is the decay
  const eg = (e) => { const b = u(`${e}b`), s = u(`${e}u`); return adsr(u(`${e}a`), b > s + 0.05 ? Math.max(u(`${e}d`), u(`${e}s`)) : u(`${e}d`), s, u(`${e}r`)); };
  const mix = v('mix') / 100;
  const osc = [
    { wave: waveId(v('ms1')), coarse: 12 * (v('oct1') - 1), fine: 0, level: mix },
    { wave: waveId(v('ms2')), coarse: 12 * (v('oct2') - 1) + v('interval'), fine: Math.round((v('detune') / 63) * 50), level: 1 - mix, ...(v('sync') ? { sync: true } : {}) },
  ];
  if (v('noise')) osc.push({ wave: 'noise', level: u('noise') });
  const slides = v('abSelect') && v('abInt'), vib = v('mgSelect') ? u('mgInt', 15) : 0;
  // one delay line as the echo; a short, modulated one as a chorus
  const line = (n) => ({ on: v(`fx${n}`) > 0, time: v(`time${n}`), moved: v(`mgA${n}`) + v(`mgB${n}`) > 0, level: u(`fx${n}`, 15), feedback: u(`feedback${n}`, 15) });
  const lines = [line(1), line(2)].filter((l) => l.on), echo = lines.find((l) => !(l.moved && l.time < 40)), chorus = lines.find((l) => l !== echo && l.moved);
  const effects = { ...(echo ? { delay: { type: 'Delay', time: echo.time / 500, feedback: echo.feedback, level: echo.level } } : {}), ...(chorus ? { modulation: { type: chorus.feedback > 0.5 ? 'Flanger' : 'Chorus', level: chorus.level } } : {}) };
  const vel = { 'amp level': u('velLevel'), 'filter cutoff': u('velCutoff') };
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d),
    voice: { mode: MODES[v('assign')], bendUp: v('bendRange'), bendDown: v('bendRange'), ...(v('assign') === 2 ? { unisonDetune: 5 * v('uniDetune') } : {}) },
    osc,
    pitch: { lfo1: vib, envDepth: slides ? (v('abPolarity') ? 1 : -1) * u('abInt', 127) : 0, env: { attack: 0, decay: u('abTime', 31) }, ...(slides && v('abSelect') === 2 ? { target: 'osc2' } : {}) },
    filter: { type: 'lpf', slope: v('vcfMode') ? 24 : 12, cutoff: u('cutoff', 127), resonance: u('reso'), keyTrack: u('track'), envDepth: (v('vcfPolarity') ? 1 : -1) * u('egInt'), lfo2: u('fmgInt'), env: eg('f') },
    amp: { level: u('level'), env: eg('a') },
    lfo: [{ wave: 'triangle', rate: u('mgFreq', 31), fade: u('mgDelay', 15) }, { rate: u('fmgFreq'), target: 'filter' }],
    tone: { bass: v('bass') / 8, treble: v('treble') / 8 },
    ...(echo || chorus ? { effects } : {}),
    velocity: { on: Object.values(vel).some(Boolean), depths: vel },
    extra: { family: FAMILY, model, program: toBase64(d), match: hashBytes(values(d)) },
  };
}

export function fromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null;
  if (mine?.length === SIZE) { r.mapped.push('the whole program'); return { data: tidy(mine), report: r }; }
  const { set } = paramIO(PARAMS, r), num = (x) => Number.isFinite(x);
  const u = (k, x, what, m = 63) => { if (num(x)) set(d, k, clamp(m * x, 0, m), what); };
  const eg = (e, x, what) => { if (!x) return; u(`${e}a`, x.attack, what); u(`${e}d`, x.decay); u(`${e}b`, x.sustain); u(`${e}s`, x.decay); u(`${e}u`, x.sustain); u(`${e}r`, x.release); };
  // oscillators: pitch and balance go over; the samples are the unit's own
  const oscs = (c.osc || []).filter((o) => o?.wave && o.level !== 0), noise = oscs.find((o) => o.wave === 'noise'), [one, two, ...more] = oscs.filter((o) => o.wave !== 'noise');
  const pitchOf = (o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0) + (Number(o.fine) || 0) / 100;
  const own = (o) => { const m = /^sample:DSS-1 multisound (\d+)$/.exec(o.wave); return m && m[1] >= 1 && m[1] <= 16 ? m[1] - 1 : null; };
  const wave = (n, o) => { const ms = own(o); if (ms !== null) set(d, `ms${n}`, ms, 'the multisounds by number'); else r.approximated.push(`waveform ${o.wave.replace(/^(rom|sample):/, '')}: the multisound the program had`); if (o.pwmDepth) r.dropped.push('pulse width modulation'); };
  if (one) {
    wave(1, one);
    const oct = clamp(pitchOf(one) / 12, -1, 1), off = pitchOf(one) - 12 * oct;
    set(d, 'oct1', oct + 1, 'oscillator pitch');
    if (Math.abs(off) >= 0.5) r.approximated.push('the tuning of OSC 1 (octaves only)');
    if (two) {
      wave(2, two);
      // OSC 2: an octave, 0 to 11 semitones up and a detune upwards
      const p = pitchOf(two) - off, options = [-1, 0, 1].flatMap((o) => Array.from({ length: 12 }, (_, i) => ({ o, i, off: p - 12 * o - i })));
      const best = options.filter((x) => x.off >= -0.01).reduce((x, y) => (y.off < x.off ? y : x), { o: 1, i: 11, off: 99 });
      set(d, 'oct2', best.o + 1); set(d, 'interval', best.i, 'oscillator pitch'); set(d, 'detune', clamp((Math.max(0, Math.min(0.5, best.off)) * 100 / 50) * 63, 0, 63), 'detune');
      if (best.off > 0.55) r.approximated.push('OSC 2 pitch: the nearest it reaches');
      set(d, 'sync', two.sync ? 1 : 0, two.sync && 'oscillator sync');
      const a = one.level ?? 1, b = two.level ?? 1;
      set(d, 'mix', a + b > 0 ? clamp((100 * a) / (a + b), 0, 100) : 50, 'oscillator levels');
    } else set(d, 'mix', 100, 'oscillator levels');
  }
  if (num(c.mix?.balance) && one && two && one.level == null && two.level == null) set(d, 'mix', clamp(50 - 50 * c.mix.balance, 0, 100), 'oscillator levels');
  u('noise', noise ? noise.level ?? 1 : 0, noise && 'noise');
  if (more.length) r.dropped.push(`${more.length} more oscillator${more.length > 1 ? 's' : ''}`);
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('ring and cross modulation');
  // voice
  const vo = c.voice || {};
  if (vo.mode) { set(d, 'assign', vo.mode === 'poly' ? 1 : 2, 'key assign'); if (vo.mode === 'mono' || vo.mode === 'legato') r.approximated.push(`${vo.mode} as Unison`); }
  if (num(vo.unisonDetune)) set(d, 'uniDetune', clamp(vo.unisonDetune / 5, 0, 7), 'unison detune');
  if (vo.portamento?.on) r.dropped.push('portamento (the unit has none)');
  if (num(vo.bendUp)) set(d, 'bendRange', clamp(vo.bendUp, 0, 12), 'bend range');
  // filter and envelopes
  const f = c.filter;
  if (f) {
    u('cutoff', f.cutoff, 'filter cutoff', 127); u('reso', f.resonance, 'resonance'); u('track', num(f.keyTrack) ? Math.max(0, Math.min(1, f.keyTrack)) : undefined, 'filter key follow');
    if (num(f.slope)) set(d, 'vcfMode', f.slope >= 18 ? 1 : 0, 'filter slope');
    if (num(f.envDepth)) { u('egInt', Math.abs(f.envDepth), 'filter envelope depth'); set(d, 'vcfPolarity', f.envDepth < 0 ? 0 : 1); }
    eg('f', f.env, 'filter envelope');
    if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
  }
  if (num(c.amp?.level)) u('level', c.amp.level, 'level');
  eg('a', c.amp?.env, 'amplifier envelope');
  // auto bend: a slide into the pitch
  const p = c.pitch, depth = p?.envDepth || 0;
  set(d, 'abSelect', depth ? (p.target === 'osc2' ? 2 : 3) : 0, depth && 'pitch envelope as auto bend');
  if (depth) { set(d, 'abPolarity', depth > 0 ? 1 : 0); u('abInt', Math.abs(depth), null, 127); u('abTime', p.env?.decay ?? 0.3, null, 31); }
  // two modulation generators: one for the pitch, one for the filter
  const pick = (x) => (Math.abs(x?.lfo2 || 0) > Math.abs(x?.lfo1 || 0) ? 1 : 0), pl = pick(p), fl = pick(f), pAmt = Math.abs(p?.[`lfo${pl + 1}`] || 0), fAmt = Math.abs(f?.[`lfo${fl + 1}`] || 0);
  set(d, 'mgSelect', pAmt ? 3 : 0); u('mgInt', pAmt, pAmt && 'pitch LFO depth', 15); u('fmgInt', fAmt, fAmt && 'filter LFO depth');
  const lp = c.lfo?.[pl] || c.lfo?.[0], lf = c.lfo?.[fl] || c.lfo?.[0];
  if (lp) { u('mgFreq', lp.rate, 'LFO speed', 31); u('mgDelay', lp.fade ?? 0, null, 15); }
  if (lf) { u('fmgFreq', lf.rate, 'LFO speed'); u('fmgDelay', lf.fade ?? 0); }
  for (const l of [lp, lf]) if (l?.wave && !['triangle', 'sine'].includes(l.wave)) r.dropped.push(`LFO waveform ${l.wave} (the unit has a triangle)`);
  if (c.amp?.lfo1 || c.amp?.lfo2) r.dropped.push('tremolo (no LFO on the VCA)');
  if (c.tone) { if (num(c.tone.bass)) set(d, 'bass', clamp(c.tone.bass * 8, -4, 8), 'tone'); if (num(c.tone.treble)) set(d, 'treble', clamp(c.tone.treble * 8, -4, 8), 'tone'); }
  // two delay lines: DDL-1 the echo, DDL-2 a chorus or flanger
  const fx = Object.entries(c.effects || {}).filter(([, e]) => e?.level > 0).map(([key, e]) => ({ key, e, kind: effectKind(e.type || key) }));
  const echo = fx.find((x) => x.kind === 'delay'), moved = fx.find((x) => x.kind === 'chorus' || x.kind === 'flanger');
  u('fx1', echo?.e.level ?? 0, echo && 'delay', 15);
  if (echo) { set(d, 'time1', clamp((echo.e.time ?? 0.5) * 500, 0, 500)); u('feedback1', echo.e.feedback ?? 0.3, null, 15); set(d, 'mgA1', 0); set(d, 'mgB1', 0); }
  u('fx2', moved?.e.level ?? 0, moved && `${moved?.kind} on DDL-2`, 15);
  if (moved) { const flange = moved.kind === 'flanger'; set(d, 'input2', 0); set(d, 'time2', flange ? 4 : 18); set(d, 'feedback2', flange ? 10 : 0); set(d, 'mgA2', 30); set(d, 'mgB2', 0); r.approximated.push(`${moved.kind}: a short delay, modulated`); }
  for (const x of fx) if (x !== echo && x !== moved) r.dropped.push(x.e.type ? `${x.key}: ${x.e.type}` : x.key);
  if (c.velocity) {
    const vel = c.velocity.on === false ? {} : c.velocity.depths || {}, of = (n) => Math.abs(Number(vel[n]) || 0);
    u('velLevel', of('amp level'), 'velocity'); u('velCutoff', Math.max(of('filter cutoff'), of('filter envelope')), 'velocity');
    if (Object.entries(vel).some(([n, x]) => x && !['amp level', 'filter cutoff', 'filter envelope'].includes(n))) r.dropped.push('velocity on other settings');
  }
  const e = c.name ? withName(d, String(c.name).slice(0, NAME_LEN)) : d;
  if (c.name) { r.mapped.push('name'); if (String(c.name).trim().length > NAME_LEN) r.approximated.push('the name (8 characters)'); }
  return { data: tidy(e), report: tidyReport(r) };
}
