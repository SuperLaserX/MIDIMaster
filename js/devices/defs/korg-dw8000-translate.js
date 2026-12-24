// DW-8000 and EX-8000 programs to and from the common sound format. Both hold the same 51 values, so between them (and back) a
// sound is exact. dwTranslator(P, X) also makes the DW-6000's (korg-dw6000-translate.js): what a unit does not have is left out.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy as tidyReport, adsr, hashBytes, clamp, effectKind } from './translate-helpers.js';
import * as DW8 from './korg-dw8000-params.js';

const INTERVAL = [0, 3, 4, 5, 7], LFOS = ['triangle', 'saw-down', 'saw', 'square'], WAVES = { 0: 'saw', 1: 'square', 15: 'sine' };
const near = (list, v) => list.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(list[best] - v) ? i : best), 0);

const DW8000 = {
  family: 'korg-dw8000', same: 'the DW-8000 and EX-8000 share their sounds', cents: [0, 1.6, 4.7, 7.8, 12.5, 15.6, 25], modes: ['poly', 'poly', 'unison', 'unison'], track: [0, 0.25, 0.5, 1],
  waveId: (v) => WAVES[v] ?? `rom:DW-8000 wave ${v + 1}`,
  /** The wave for a name of the shared model: [wave, exact]. */
  waveFor: (id) => { const own = /^rom:DW-8000 wave (\d+)$/.exec(id); return [own ? Math.min(15, own[1] - 1) : /square|pulse/.test(id) ? 1 : /^(sine|triangle)/.test(id) ? 15 : 0, !!own || /^(saw|square|sine)$/.test(id)]; },
};

/** P: the unit's module of settings; X: family, cents, modes, track, waveId, waveFor. */
export function dwTranslator(P, X) {
  const { PARAMS, SIZE, BY_KEY, tidy } = P, FAMILY = X.family, has = (k) => BY_KEY.has(k), TRACK = X.track, CENTS = X.cents;

  function toCommon(d, model = FAMILY) {
    const { get } = paramIO(PARAMS), v = (k) => get(d, k), u = (k, m = 31) => v(k) / m;
    // six stages as four: the way from the peak to the sustain level is the decay
    const eg = (e) => { const b = u(`${e}b`), s = u(`${e}u`); return adsr(u(`${e}a`), b > s + 0.05 && s < b ? Math.max(u(`${e}d`), u(`${e}s`)) : u(`${e}d`), s, u(`${e}r`)); };
    const osc = [1, 2].map((n) => ({
      wave: X.waveId(v(`wave${n}`)), coarse: 12 * (v(`oct${n}`) - 1) + (n === 2 ? INTERVAL[v('interval')] : 0), fine: n === 2 ? CENTS[v('detune')] : 0, level: u(`level${n}`),
    }));
    if (v('noise')) osc.push({ wave: 'noise', level: u('noise') });
    const slides = has('abSelect') && v('abSelect') && v('abInt'), sign = slides && v('abMode') ? 1 : -1; // up: it starts below the pitch
    const delay = has('dLevel'), short = delay && v('dTime') < 5 && v('dInt') > 0, fx = delay && v('dLevel') ? { level: u('dLevel', 15) } : null;
    return {
      model: COMMON_MODEL, kind: 'patch', name: '',
      voice: { mode: X.modes[v('assign')], portamento: { on: v('porta') > 0, time: u('porta') }, bendUp: v('bendOsc'), bendDown: v('bendOsc') },
      osc,
      pitch: { lfo1: u('mgOsc'), ...(has('abSelect') ? { envDepth: slides ? sign * u('abInt') : 0, env: { attack: 0, decay: u('abTime') } } : {}), ...(slides && v('abSelect') === 2 ? { target: 'osc2' } : {}) },
      filter: { type: 'lpf', slope: 24, cutoff: u('cutoff', 63), resonance: u('reso'), keyTrack: TRACK[v('track')], envDepth: (v('polarity') ? -1 : 1) * u('egInt'), lfo1: u('mgVcf'), env: eg('f') },
      amp: { env: eg('a') },
      lfo: [{ wave: has('mgWave') ? LFOS[v('mgWave')] : 'triangle', rate: u('mgRate'), fade: u('mgDelay') }],
      ...(fx ? { effects: short ? { modulation: { type: v('dFeedback') > 5 ? 'Flanger' : 'Chorus', ...fx } } : { delay: { type: 'Delay', time: (v('dTime') + v('dFactor') / 16) / 8, feedback: u('dFeedback', 15), ...fx } } } : {}),
      ...(has('chorus') && v('chorus') ? { effects: { modulation: { type: 'Chorus', level: 0.5 } } } : {}),
      velocity: !has('av') ? { on: false, depths: {} } : { on: !!(v('fv') || v('av')), depths: { 'amp level': u('av', 7), 'filter envelope': u('fv', 7) } },
      extra: { family: FAMILY, model, program: toBase64(d), match: hashBytes(d) },
    };
  }

  function fromCommon(c, base) {
    const d = Uint8Array.from(base), r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null;
    if (mine?.length === SIZE) { r.mapped.push(`the whole program (${X.same})`); return { data: tidy(mine), report: r }; }
    const { set } = paramIO(PARAMS, r), num = (v) => Number.isFinite(v);
    const u = (k, v, what, m = 31) => { if (num(v)) set(d, k, clamp(m * v, 0, m), what); };
    const eg = (e, x, what) => { if (!x) return; u(`${e}a`, x.attack, what); u(`${e}d`, x.decay); u(`${e}b`, x.sustain); u(`${e}s`, x.decay); u(`${e}u`, x.sustain); u(`${e}r`, x.release); };
    // oscillators
    const oscs = (c.osc || []).filter((o) => o?.wave && o.level !== 0), noise = oscs.find((o) => o.wave === 'noise'), [one, two, ...more] = oscs.filter((o) => o.wave !== 'noise');
    const pitchOf = (o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0) + (Number(o.fine) || 0) / 100;
    const wave = (n, o) => {
      const [w, exact] = X.waveFor(o.wave);
      set(d, `wave${n}`, w, 'oscillator waveforms');
      if (!exact) r.approximated.push(`waveform ${o.wave.replace(/^rom:/, '')} as wave ${X.names?.[w] ?? w + 1}`);
      u(`level${n}`, o.level ?? 1, 'oscillator levels');
      if (o.sync) r.dropped.push('oscillator sync'); if (o.pwmDepth) r.dropped.push('pulse width modulation');
    };
    const octave = (n, p) => { const oct = clamp(p / 12, -1, 1); set(d, `oct${n}`, oct + 1, 'oscillator pitch'); return p - 12 * oct; };
    if (one) {
      // the unit tunes OSC 2 only, upwards: the lower of the two is OSC 1 when their distance is an interval it has
      let [a, b] = [one, two];
      const fits = (x, y) => { const rest = (((pitchOf(y) - pitchOf(x)) % 12) + 12) % 12; return Math.min(...INTERVAL.map((i) => Math.abs(rest - i))); };
      if (b && fits(b, a) < fits(a, b) - 0.01) [a, b] = [b, a];
      wave(1, a); const off = octave(1, pitchOf(a));
      if (Math.abs(off) >= 0.5) r.approximated.push('the tuning of OSC 1 (octaves only)');
      if (b) {
        wave(2, b);
        const p = pitchOf(b) - off, options = [-1, 0, 1].flatMap((o) => INTERVAL.map((i, k) => ({ o, k, off: p - 12 * o - i })));
        const best = options.reduce((x, y) => (Math.abs(y.off) < Math.abs(x.off) ? y : x));
        set(d, 'oct2', best.o + 1); set(d, 'interval', best.k, 'oscillator pitch'); set(d, 'detune', best.off > 0 ? near(CENTS, best.off * 100) : 0, 'detune');
        if (Math.abs(best.off) > 0.3) r.approximated.push('OSC 2 pitch: the nearest interval');
      } else set(d, 'level2', 0);
    }
    u('noise', noise ? noise.level ?? 1 : 0, noise && 'noise');
    if (more.length) r.dropped.push(`${more.length} more oscillator${more.length > 1 ? 's' : ''}`);
    if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('ring and cross modulation');
    if (num(c.mix?.balance) && one && two && one.level == null && two.level == null) { u('level1', Math.min(1, 1 - c.mix.balance)); u('level2', Math.min(1, 1 + c.mix.balance)); }
    // voice
    const v = c.voice || {};
    if (v.mode) { set(d, 'assign', v.mode === 'poly' ? 0 : 2, 'key assign'); if (v.mode === 'mono' || v.mode === 'legato') r.approximated.push(`${v.mode} as Unison${has('av') ? ' 1' : ''}`); }
    u('porta', v.portamento?.on ? Math.max(1 / 31, v.portamento.time ?? 0) : 0, v.portamento?.on && 'portamento');
    if (num(v.bendUp)) set(d, 'bendOsc', clamp(v.bendUp, 0, 12), 'bend range');
    // filter and envelopes
    const f = c.filter;
    if (f) {
      u('cutoff', f.cutoff, 'filter cutoff', 63); u('reso', f.resonance, 'resonance');
      if (num(f.keyTrack)) set(d, 'track', near(TRACK, Math.max(0, f.keyTrack)), 'filter key follow');
      if (num(f.envDepth)) { u('egInt', Math.abs(f.envDepth), 'filter envelope depth'); set(d, 'polarity', f.envDepth < 0 ? 1 : 0); }
      eg('f', f.env, 'filter envelope');
      if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
    }
    eg('a', c.amp?.env, 'amplifier envelope');
    // auto bend: a slide into the pitch
    const p = c.pitch, depth = p?.envDepth || 0;
    if (depth && !has('abSelect')) r.dropped.push('the pitch envelope');
    if (has('abSelect')) set(d, 'abSelect', depth ? (p.target === 'osc2' ? 2 : 3) : 0, depth && 'pitch envelope as auto bend');
    if (depth && has('abMode')) { set(d, 'abMode', depth > 0 ? 1 : 0); u('abInt', Math.abs(depth)); u('abTime', p.env?.decay ?? 0.3); }
    // the one LFO
    const sum = (k) => Math.abs(p?.[k] || 0) + Math.abs(f?.[k] || 0), from = sum('lfo2') > sum('lfo1') ? 1 : 0, k = `lfo${from + 1}`, l = c.lfo?.[from] || c.lfo?.[0];
    u('mgOsc', Math.abs(p?.[k] || 0), 'pitch LFO depth'); u('mgVcf', Math.abs(f?.[k] || 0), 'filter LFO depth');
    if (sum(from ? 'lfo1' : 'lfo2') > 0) r.dropped.push('the second LFO (the unit has one)');
    if (c.amp?.lfo1 || c.amp?.lfo2) r.dropped.push('tremolo (no LFO on the VCA)');
    if (l) {
      const w = LFOS.indexOf(l.wave === 'sine' ? 'triangle' : l.wave);
      if (!has('mgWave')) { if (w > 0) r.dropped.push(`LFO waveform ${l.wave} (the unit has one)`); } else if (w >= 0) set(d, 'mgWave', w, 'LFO waveform');
      if (w >= 0) { /* placed */ } else if (l.wave) r.dropped.push(`LFO waveform ${l.wave}`);
      if (l.wave === 'sine') r.approximated.push('LFO: a sine as a triangle');
      u('mgRate', l.rate, 'LFO speed'); u('mgDelay', l.fade ?? 0);
    }
    // one digital delay: an echo, or with modulation a chorus or flanger
    const fx = Object.entries(c.effects || {}).filter(([, e]) => e?.level > 0).map(([key, e]) => ({ key, e, kind: effectKind(e.type || key) }));
    const echo = fx.find((x) => x.kind === 'delay'), moved = fx.find((x) => x.kind === 'chorus' || x.kind === 'flanger'), use = !has('dLevel') ? moved : echo && (!moved || echo.e.level >= moved.e.level) ? echo : moved;
    if (has('chorus')) { set(d, 'chorus', use ? 1 : 0, use && 'the chorus'); if (use?.kind === 'flanger') r.approximated.push('flanger as the chorus'); }
    else u('dLevel', use?.e.level ?? 0, use && 'the digital delay', 15);
    if (has('chorus')) { /* on or off only */ } else if (use && use === echo) { const t = clamp((use.e.time ?? 0.6) * 128, 0, 127); set(d, 'dTime', t >> 4); set(d, 'dFactor', t & 15); u('dFeedback', use.e.feedback ?? 0.3, null, 15); set(d, 'dInt', 0); }
    else if (use) { const flange = use.kind === 'flanger'; set(d, 'dTime', flange ? 1 : 3); set(d, 'dFactor', 8); set(d, 'dFeedback', flange ? 9 : 0); set(d, 'dRate', 8); set(d, 'dInt', 14); r.approximated.push(`${use.kind}: the delay, modulated`); }
    for (const x of fx) if (x !== use) r.dropped.push(x.e.type ? `${x.key}: ${x.e.type}` : x.key);
    if (c.velocity && !has('av')) { if (c.velocity.on !== false && Object.values(c.velocity.depths || {}).some(Boolean)) r.dropped.push('velocity (the unit has none)'); } else if (c.velocity) {
      const vel = c.velocity.on === false ? {} : c.velocity.depths || {}, of = (n) => Math.abs(Number(vel[n]) || 0);
      u('av', of('amp level'), 'velocity', 7); u('fv', of('filter envelope'), 'velocity', 7);
      if (Object.entries(vel).some(([n, x]) => x && !['amp level', 'filter envelope'].includes(n))) r.dropped.push('velocity on other settings');
    }
    if (c.name) r.dropped.push('the name (programs have numbers only)');
    return { data: tidy(d), report: tidyReport(r) };
  }
  return { toCommon, fromCommon };
}
export const { toCommon, fromCommon } = dwTranslator(DW8, DW8000);
