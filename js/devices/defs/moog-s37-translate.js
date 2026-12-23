// Moog Sub 37 / Subsequent 37 preset <-> the shared synth model (core/mainlib/common.js).
//
// Two oscillators whose wave knob goes triangle - sawtooth - square - narrow pulse, a square sub oscillator and noise, a ladder
// low-pass with 1-4 poles, two envelopes, two LFOs with an amount each for pitch and filter. Of an amount that the mod wheel or
// another controller brings in, the part heard with the wheel where the preset puts it goes across. A preset comes back exactly within the family.

import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp, paramIO } from './translate-helpers.js';
import { FULL } from './moog-codebox.js';
import { PSIZE, presetName, putName, initPreset, presetParams, osc2Span } from './moog-s37-format.js';

const FAMILY = 'moog-sub-37';
const SQUARE = 10922;
const WAVES = [['triangle', 0], ['saw', 5461], ['square', 10922], ['pulse', FULL]];
const WAVE_AT = { triangle: 0, sine: 0, 'triangle-mod': 0, saw: 5461, supersaw: 5461, 'saw-down': 5461, square: 10922, pulse: 13700, feedback: 5461 };
const LFO = ['triangle', 'square', 'saw', 'saw-down', 'sample-hold'];
const LFO_AT = { triangle: 0, sine: 0, square: 1, saw: 2, 'saw-up': 2, 'saw-down': 3, 'sample-hold': 4, random: 4 };
const ENV = { filter: ['p69', 'p6a', 'p6b', 'p6c'], amp: ['p7f', 'p80', 'p81', 'p82'] };
const STAGES = ['attack', 'decay', 'sustain', 'release'];
const EG = 5; // the modulation source F EG / PGM
/** Each modulation: source, PGM source, rate, range, sync, pitch amount, pitch destination, filter amount, the four controllers. */
const MODS = [{ src: 'p28', pgm: 'p29', rate: 'p17', range: 'p18', sync: 'p19', pitch: 'p2d', to: 'p2f', filter: 'p2e', ctl: ['p23', 'p24', 'p25', 'p26'] },
  { src: 'p41', pgm: 'p42', rate: 'p30', range: 'p31', sync: 'p32', pitch: 'p46', to: 'p48', filter: 'p47', ctl: ['p3c', 'p3d', 'p3e', 'p3f'] }];
const DECADE = Math.log(10) / 0.00041973; // ranges are a factor of ten apart: this far along the rate knob
/** Between square and the narrow end the knob sets the pulse width. */
const width = (v) => (v > SQUARE ? { pulseWidth: (0.5 * (FULL - v)) / (FULL - SQUARE) } : {});
/** What is left of a modulation's depth with a controller at x: 1 - |amount| (1 - x), the other way round for a negative amount. */
const rest = (amount, x) => 1 - Math.abs(amount) * (amount < 0 ? x : 1 - x);
const nearestWave = (v) => WAVES.reduce((a, b) => (Math.abs(b[1] - v) < Math.abs(a[1] - v) ? b : a))[0];

export function toCommon(d) {
  const io = paramIO(presetParams);
  const g = (k) => io.get(d, k), u = (k) => unit(g(k), FULL), b = (k) => bipolar(g(k), 8192, 8191);
  const env = (kind) => { const e = Object.fromEntries(STAGES.map((s, i) => [s, u(ENV[kind][i])])); return kind === 'amp' && !g('p99') ? { ...e, release: 0 } : e; };
  const tune = b('p57') * osc2Span(d), coarse = Math.round(tune);
  const one = (g('p4f') - 1) * 12, on = (sw, level) => (g(sw) ? u(level) : 0);
  const depth = MODS.map((m) => { const c = rest(b(m.ctl[0]), u('p02')) * rest(b(m.ctl[2]), 0) * rest(b(m.ctl[3]), 0); return { eg: g(m.src) === EG, own: g(m.src) !== EG || g(m.pgm) === 0, pitch: b(m.pitch) * c, filter: b(m.filter) * c }; });
  const lfo = (i, k) => (depth[i].eg ? 0 : depth[i][k]), eg = depth.find((x) => x.eg && x.own && x.pitch);
  const heard = depth.findIndex((x) => x.pitch);
  return {
    model: COMMON_MODEL, kind: 'patch', name: presetName(d),
    voice: { mode: 'mono', portamento: { on: !!g('p16'), time: u('p11') }, bendUp: g('p9a'), bendDown: g('p9b'), octave: g('p97') - 2, transpose: g('p9d') - 12 },
    osc: [
      { wave: nearestWave(g('p50')), coarse: one, fine: 0, control1: u('p50'), ...width(g('p50')), level: on('p5a', 'p59') },
      { wave: nearestWave(g('p54')), coarse: (g('p53') - 1) * 12 + coarse, fine: Math.round((tune - coarse) * 100), control1: u('p54'), ...width(g('p54')), level: on('p5e', 'p5d'), sync: !!g('p51') },
      ...(on('p5b', 'p5c') ? [{ wave: 'square', coarse: one - 12, fine: 0, level: u('p5c') }] : []),
      ...(on('p5f', 'p60') ? [{ wave: 'noise', level: u('p60') }] : []),
    ],
    pitch: { lfo1: lfo(0, 'pitch'), lfo2: lfo(1, 'pitch'), target: heard >= 0 && g(MODS[heard].to) === 2 ? 'osc2' : 'osc1+2', ...(eg ? { envDepth: eg.pitch } : {}) },
    filter: { type: 'lpf', slope: 6 * (g('p66') + 1), cutoff: u('p63'), resonance: u('p64'), keyTrack: Math.min(1, u('p68') * 2), envDepth: b('p67'), lfo1: lfo(0, 'filter'), lfo2: lfo(1, 'filter'), env: env('filter') },
    amp: { env: env('amp') },
    lfo: MODS.map((m) => ({ wave: LFO[g(m.src)] ?? null, rate: unit(g(m.rate) + (g(m.range) - 1) * DECADE, FULL) })),
    velocity: { on: g('p6f') > 0 || g('p85') > 0, depths: { level: u('p85'), cutoff: u('p6f') } },
    extra: { family: FAMILY, model: FAMILY, preset: toBase64(d), match: hashBytes(d.slice(24, PSIZE - 2)) },
  };
}

export function fromCommon(c, base) {
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.preset) {
    const d = Uint8Array.from(base);
    d.set(fromBase64(c.extra.preset).subarray(0, PSIZE));
    r.mapped.push('the whole preset (the same instrument)');
    return { data: d, report: r };
  }
  let d = initPreset();
  const io = paramIO(presetParams, r);
  const put = (k, v, what) => { if (Number.isFinite(v)) io.set(d, k, v, what); };
  const level = (k, v, what) => { if (Number.isFinite(v)) put(k, fromUnit(Math.min(1, Math.abs(v)), FULL), what); };
  const both = (k, v, what) => { if (Number.isFinite(v)) put(k, fromBipolar(Math.max(-1, Math.min(1, v)), 8192, 8191, FULL), what); };
  const semisOf = (o) => (o.coarse === 'wide-' ? -12 : o.coarse === 'wide+' ? 12 : Number(o.coarse) || 0) + (Number(o.fine) || 0) / 100;
  const oscs = (c.osc || []).filter((o) => o && o.on !== false), noise = oscs.find((o) => o.wave === 'noise');
  let tones = oscs.filter((o) => o.wave !== 'noise');
  // a third oscillator that is a square an octave below the first is the sub oscillator
  const sub = tones.length > 2 ? tones.find((o, i) => i > 0 && ['square', 'pulse'].includes(o.wave) && Math.abs(semisOf(o) - semisOf(tones[0]) + 12) < 0.5) : null;
  if (sub) { tones = tones.filter((o) => o !== sub); level('p5c', sub.level ?? 1, 'Sub oscillator'); }
  put('p5b', sub ? 1 : 0);
  if (noise) level('p60', noise.level ?? 1, 'Noise');
  put('p5f', noise ? 1 : 0);
  const balance = Number.isFinite(c.mix?.balance) ? c.mix.balance : 0;
  [['p50', 'p4f', 'p59', 'p5a'], ['p54', 'p53', 'p5d', 'p5e']].forEach(([wave, octave, vol, on], i) => {
    const o = tones[i], what = `Oscillator ${i + 1}`;
    put(on, o ? 1 : 0);
    if (!o) return;
    const w = String(o.wave ?? 'saw'), at = WAVE_AT[w] ?? 5461;
    put(wave, ['pulse', 'square'].includes(w) && Number.isFinite(o.pulseWidth) ? FULL - fromUnit(Math.min(1, 2 * Math.min(o.pulseWidth, 1 - o.pulseWidth)), FULL - SQUARE) : at, `${what} wave`);
    if (!WAVES.some(([n]) => n === w)) r.approximated.push(`${what}: ${w.replace(/^rom:/, '')} → ${nearestWave(at)}`);
    const semis = semisOf(o), oct = clamp(Math.round(semis / 12), -1, 2), rest = semis - oct * 12, span = tones[1]?.sync ? 36 : 7;
    put(octave, oct + 1, `${what} octave`);
    if (i === 1) {
      both('p57', rest / span, 'Oscillator 2 tuning');
      if (Math.abs(rest) > span) r.approximated.push('Oscillator 2 tuning: beyond the unit\'s fifth');
    } else if (Math.abs(rest) >= 0.5) r.dropped.push('Oscillator 1 tuning (it has octaves only)');
    level(vol, (o.level ?? 1) * (i ? Math.min(1, 1 + balance) : Math.min(1, 1 - balance)), `${what} level`);
  });
  if (tones[1]?.sync) put('p51', 1, 'Oscillator sync');
  if (tones.length > 2) r.dropped.push(`${tones.length - 2} oscillator(s) beyond two and the sub`);
  if (c.mix?.ring) r.dropped.push('Ring modulation');
  const f = c.filter || {};
  if (f.type && f.type !== 'lpf') r.approximated.push(`Filter: ${f.type} → low-pass`);
  if (Number.isFinite(f.slope)) put('p66', clamp(f.slope / 6, 1, 4) - 1, 'Filter slope');
  level('p63', f.cutoff, 'Cutoff'); level('p64', f.resonance, 'Resonance');
  if (Number.isFinite(f.keyTrack)) level('p68', Math.max(0, f.keyTrack) / 2, 'Filter key tracking');
  both('p67', f.envDepth, 'Filter envelope amount');
  for (const [kind, name] of [['filter', 'Filter'], ['amp', 'Amplifier']]) STAGES.forEach((s, i) => level(ENV[kind][i], c[kind]?.env?.[s], `${name} envelope`));
  put('p99', 1);
  const pitch = c.pitch || {};
  MODS.forEach((m, i) => {
    const l = c.lfo?.[i], what = `LFO ${i + 1}`;
    m.ctl.forEach((k) => put(k, 8192)); // the shared model's amounts are constant
    put(m.sync, 0); put(m.range, 1);
    if (Number.isFinite(l?.rate)) level(m.rate, l.rate, `${what} rate`);
    if (l?.wave) {
      put(m.src, LFO_AT[l.wave] ?? 0, `${what} wave`);
      if (LFO_AT[l.wave] === undefined || l.wave === 'sine') r.approximated.push(`${what}: ${l.wave} → triangle`);
    }
    both(m.pitch, pitch[`lfo${i + 1}`], `${what} to pitch`); both(m.filter, f[`lfo${i + 1}`], `${what} to filter`);
    if (pitch.target === 'osc2') put(m.to, 2, 'Modulation of oscillator 2 only');
  });
  if (pitch.envDepth) {
    // the filter envelope moves the pitch through a modulation that is not in use
    const i = [1, 0].find((k) => !pitch[`lfo${k + 1}`] && !f[`lfo${k + 1}`]);
    if (i === undefined) r.dropped.push('Pitch envelope (both modulations are in use)');
    else { const m = MODS[i]; put(m.src, EG); put(m.pgm, 0); both(m.pitch, pitch.envDepth, 'Pitch envelope amount'); r.approximated.push('Pitch envelope: the filter envelope'); }
  }
  if (c.lfo?.length > 2) r.dropped.push(`${c.lfo.length - 2} LFO(s) beyond two`);
  const v = c.voice || {};
  if (v.portamento) { put('p16', v.portamento.on ? 1 : 0, 'Glide'); level('p11', v.portamento.time, 'Glide time'); }
  for (const [k, n] of [['p9a', v.bendUp], ['p9b', v.bendDown]]) if (Number.isFinite(n)) put(k, clamp(Math.abs(n), 0, 24), 'Pitch bend range');
  if (Number.isFinite(v.octave)) put('p97', clamp(v.octave, -2, 2) + 2, 'Octave');
  if (Number.isFinite(v.transpose)) put('p9d', clamp(v.transpose, -12, 12) + 12, 'Transpose');
  if (v.mode === 'poly' || v.mode === 'unison') r.approximated.push('Played with one voice');
  const vel = c.velocity;
  if (vel && vel.on !== false) { level('p85', vel.depths?.level ?? 0, 'Velocity to volume'); level('p6f', vel.depths?.cutoff ?? 0, 'Velocity to cutoff'); }
  if (vel && vel.on === false) { put('p85', 0); put('p6f', 0); }
  if (c.effects && Object.values(c.effects).some((e) => e?.level)) r.dropped.push('Effects');
  d = putName(d, c.name || 'New');
  return { data: d, report: tidy(r) };
}
