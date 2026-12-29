// OB-8 programs to and from the common sound format: two oscillators (sawtooth and pulse can sound together, neither is a
// triangle), a 12 or 24 dB low-pass, two envelopes (filter, loudness) and one LFO for pitch, filter, level and pulse width.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, adsr, hashBytes, clamp } from './translate-helpers.js';
import * as D from './oberheim-ob8-data.js';

const FAMILY = 'oberheim-ob8', num = Number.isFinite, unitRange = (x) => Math.max(0, Math.min(1, x));
const WAVE = [['triangle'], ['saw'], ['square'], ['saw', 'square']];
const LFO = ['triangle', 'triangle', 'square', 'saw', 'sample-hold', 'triangle', 'saw-down', 'sample-hold'], LFO_OF = { triangle: 1, sine: 1, square: 2, saw: 3, 'saw-up': 3, 'saw-down': 6, 'sample-hold': 4, random: 4, noise: 4 };

export function toCommon(d) {
  const { get } = paramIO(D.PARAMS), g = (k) => get(d, k), u = (k) => g(k) / 63, env = (a, dc, s, r) => adsr(u(a), u(dc), u(s), u(r));
  const osc = (n, level) => WAVE[g(`wave${n}`)].map((wave) => ({ on: level > 0, wave, level, coarse: g(n === 1 ? 'k18' : 'k17'), fine: n === 1 ? 0 : Math.round(D.detuneCents(g('k15'))), pulseWidth: u(n === 1 ? 'k10' : 'pw2'), pwmDepth: g(n === 1 ? 's50' : 's51') ? u('k13') : 0, sync: n === 2 && !!g('s111') }));
  const fm = u('k12'), one = g('s110'), two = g('s20');
  return {
    model: COMMON_MODEL, kind: 'patch', name: '',
    voice: { mode: g('s10') ? 'unison' : 'poly', portamento: { on: g('k14') > 0, time: u('k14') } },
    osc: [...osc(1, g('s81') ? 1 : 0), ...osc(2, g('s71') ? 1 : g('s70') ? 0.5 : 0), ...(g('s61') ? [{ on: true, wave: 'noise', level: 1 }] : [])],
    pitch: { lfo1: one || two ? fm : 0, envDepth: g('s100') ? u('k8') : 0, env: { attack: u('k4'), decay: u('k2') }, target: one && !two ? 'osc1' : !one && two ? 'osc2' : 'osc1+2' },
    filter: { type: 'lpf', slope: g('s60') ? 24 : 12, cutoff: u('k16'), resonance: u('k9'), keyTrack: g('s80'), envDepth: u('k8'), lfo1: g('s21') ? fm : 0, env: env('k4', 'k2', 'k6', 'k0') },
    amp: { level: u('volume'), lfo1: g('s101') ? fm : 0, pan: 'off', env: env('k5', 'k3', 'k7', 'k1') },
    lfo: [{ wave: LFO[g('lfoWave') === 5 ? g('retrig') : g('lfoWave')], rate: u('k11'), fade: g('s210') ? 0 : u('k23') }],
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}

export function fromCommon(c, base) {
  const r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null;
  if (mine?.length === D.SIZE) { r.mapped.push('the whole program'); return { data: mine, report: r }; }
  const d = base?.length === D.SIZE ? Uint8Array.from(base) : D.initProgram(), { set } = paramIO(D.PARAMS, r);
  const k = (key, v, what) => { if (num(v)) set(d, key, clamp(v, 0, 63), what); }, u = (key, v, what) => { if (num(v)) k(key, 63 * unitRange(v), what); }, s = (key, on, what) => set(d, key, on ? 1 : 0, what);
  if (c.name) r.dropped.push('the name (programs have numbers only)');
  const v = c.voice || {}, f = c.filter || {}, q = c.pitch || {}, a = c.amp || {};
  s('s10', v.mode === 'unison', v.mode && 'voice mode'); if (v.mode === 'mono' || v.mode === 'legato') { s('s10', 1); s('s180', v.mode === 'legato'); r.approximated.push(`${v.mode} mode as unison`); }
  if (v.portamento) u('k14', v.portamento.on ? v.portamento.time ?? 0 : 0, 'portamento');
  // a sawtooth and a pulse of one pitch are one oscillator
  const pitchOf = (o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (v.octave || 0), bit = (o) => (/square|pulse/.test(o.wave) ? 2 : /triangle|sine/.test(o.wave) ? 0 : 1);
  const all = (c.osc || []).filter((o) => o && o.on !== false && o.level !== 0), groups = [];
  for (const o of all.filter((x) => x.wave !== 'noise')) {
    const w = bit(o), same = w && groups.find((x) => x.wave && x.pitch === pitchOf(o) && x.fine === (o.fine ?? 0) && !(x.wave & w));
    if (same) { same.wave |= w; same.level = Math.max(same.level, o.level ?? 1); if (w === 2) same.pulse = o; same.sync ||= !!o.sync; } else groups.push({ wave: w, pitch: pitchOf(o), fine: o.fine ?? 0, level: o.level ?? 1, pulse: w === 2 ? o : null, sync: !!o.sync });
    if (!/^(saw|square|triangle)$/.test(o.wave ?? 'saw')) r.approximated.push(`waveform ${String(o.wave).replace(/^rom:/, '')} as ${['triangle', 'sawtooth', 'pulse'][w]}`);
  }
  if (groups.length > 2) r.dropped.push(`${groups.length - 2} more oscillator${groups.length > 3 ? 's' : ''}`);
  // oscillator 1 has no detune and no softer level: the one that needs them becomes oscillator 2
  if (groups.length > 1 && !groups[0].sync && !groups[1].sync && ((groups[0].fine && !groups[1].fine) || (!groups[1].fine && groups[0].level < groups[1].level))) groups.splice(0, 2, groups[1], groups[0]);
  const low = Math.min(0, ...groups.slice(0, 2).map((x) => x.pitch)), up = low < 0 ? 12 * Math.ceil(-low / 12) : 0; if (up) r.approximated.push(`pitch: ${up / 12} octave${up > 12 ? 's' : ''} higher, the oscillators cannot go lower`);
  const top = Math.max(0.01, ...groups.slice(0, 2).map((x) => x.level)), [one, two] = groups;
  s('s81', !!one && one.level > 0.2 * top, 'oscillators on'); const l2 = two ? two.level / top : 0; s('s71', l2 > 0.75); s('s70', l2 > 0.2 && l2 <= 0.75);
  if (one) { k('k18', one.pitch + up, 'oscillator pitch'); set(d, 'wave1', one.wave, 'oscillator waves'); if (one.pulse) u('k10', one.pulse.pulseWidth ?? 0.5, 'pulse width'); if (one.fine && !two) r.dropped.push('detune of oscillator 1'); }
  if (two) { k('k17', two.pitch + up); set(d, 'wave2', two.wave); if (two.pulse) u('pw2', two.pulse.pulseWidth ?? 0.5); k('k15', D.nearest(D.detuneCents, two.fine - (one.fine || 0)), 'detune'); }
  s('s111', !!two?.sync, two?.sync && 'oscillator sync'); s('s61', all.some((o) => o.wave === 'noise'), all.some((o) => o.wave === 'noise') && 'noise');
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('ring and cross modulation');
  if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
  if (num(f.slope)) s('s60', f.slope >= 18, 'filter slope'); u('k16', f.cutoff, 'filter cutoff'); u('k9', f.resonance, 'resonance'); if (num(f.keyTrack)) s('s80', f.keyTrack >= 0.5, 'filter key track');
  if (num(f.envDepth)) { u('k8', Math.abs(f.envDepth), 'filter envelope depth'); if (f.envDepth < 0) r.approximated.push('a negative filter envelope as a positive one'); }
  const env = (keys, e, what) => { if (e) [e.attack, e.decay, e.sustain, e.release].forEach((x, i) => u(keys[i], x, what)); };
  env(['k4', 'k2', 'k6', 'k0'], f.env, 'filter envelope'); env(['k5', 'k3', 'k7', 'k1'], a.env, 'loudness envelope'); u('volume', a.level, 'level');
  s('s100', Math.abs(q.envDepth ?? 0) > 0.05 && q.target !== 'osc1', q.envDepth && 'pitch envelope'); if (q.envDepth) r.approximated.push('pitch envelope: oscillator 2 follows the filter envelope');
  // one LFO and one FM amount for pitch, filter and level
  const uses = [['pitch', q], ['filter', f], ['level', a]].map(([name, x]) => ({ name, one: Math.abs(x.lfo1 || 0), two: Math.abs(x.lfo2 || 0) })), sum = (i) => uses.reduce((t, x) => t + x[i], 0), from = sum('two') > sum('one') ? 1 : 0, amount = (n) => uses.find((x) => x.name === n)[from ? 'two' : 'one'], most = Math.max(...uses.map((x) => x[from ? 'two' : 'one']));
  u('k12', most, most && 'LFO depth'); s('s110', amount('pitch') > 0 && q.target !== 'osc2'); s('s20', amount('pitch') > 0 && q.target !== 'osc1'); s('s21', amount('filter') > 0); s('s101', amount('level') > 0);
  if (uses.filter((x) => x[from ? 'two' : 'one'] > 0).length > 1) r.approximated.push('LFO depths: one amount for pitch, filter and level'); if (sum('one') && sum('two')) r.dropped.push('the other LFO');
  const pwm = [one, two].map((x) => Math.abs(x?.pulse?.pwmDepth ?? 0)); u('k13', Math.max(...pwm), Math.max(...pwm) && 'pulse width modulation'); s('s50', pwm[0] > 0); s('s51', pwm[1] > 0);
  const l = c.lfo?.[from] ?? c.lfo?.[0]; if (l) { set(d, 'lfoWave', LFO_OF[l.wave] ?? 1, 'LFO wave'); if (l.wave && !(l.wave in LFO_OF)) r.approximated.push('LFO wave as triangle'); u('k11', l.rate, 'LFO rate'); u('k23', l.fade ?? 0); u('k24', l.fade ?? 0); }
  if (c.velocity?.on !== false && Object.values(c.velocity?.depths || {}).some(Boolean)) r.dropped.push('velocity (the unit has none)');
  if (Object.values(c.effects || {}).some((e) => (e?.level ?? 0) > 0)) r.dropped.push('effects');
  return { data: d, report: tidy(r) };
}
