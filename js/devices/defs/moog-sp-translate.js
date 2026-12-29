// Moog Sub Phatty and Subsequent 25 preset <-> the shared synth model (core/mainlib/common.js).
//
// One voice: two oscillators whose wave knob goes triangle - sawtooth - square - narrow pulse, a square sub oscillator and noise,
// a ladder low-pass with 1-4 poles, two envelopes, one LFO with an amount each for pitch, filter and wave. The places of the
// waves on the knob are the panel's. A preset comes back exactly within the family.

import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp, paramIO } from './translate-helpers.js';
import { FULL, presetName, putName } from './moog-codebox.js';

const FAMILY = 'moog-sub-phatty';
const WAVES = [['triangle', 0], ['saw', 5461], ['square', 10922], ['pulse', FULL]];
const WAVE_AT = { triangle: 0, sine: 0, 'triangle-mod': 0, saw: 5461, supersaw: 5461, 'saw-down': 5461, square: 10922, pulse: 13200, feedback: 5461 };
const LFO = ['triangle', 'square', 'saw', 'saw-down', 'sample-hold'];
const LFO_AT = { triangle: 0, sine: 0, square: 1, saw: 2, 'saw-up': 2, 'saw-down': 3, 'sample-hold': 4, random: 4 };
const ENV = { filter: ['p05', 'p06', 'p07', 'p08'], amp: ['p01', 'p02', 'p03', 'p04'] };
const STAGES = ['attack', 'decay', 'sustain', 'release'];
const nearestWave = (v) => WAVES.reduce((a, b) => (Math.abs(b[1] - v) < Math.abs(a[1] - v) ? b : a))[0];

/** The two ways for one unit of the family; F: its spFormat(). A preset of the other unit is the same words. */
export function spTranslator({ U, PSIZE, initPreset, presetParams }) {
  /** Word 60h is the Sub Phatty's delayed transpose, words 73h and 74h the Subsequent 25's duo mode. */
  function forUnit(d, from, r) {
    const same = (from ?? FAMILY) === U.id;
    r.mapped.push(same ? 'the whole preset (the same instrument)' : 'the whole preset (the same words)');
    if (same) return;
    const w = (i) => (d[2 * i] << 8) | d[2 * i + 1], put = (i, v) => { d[2 * i] = 0; d[2 * i + 1] = v; };
    if (U.duo) { put(0x73, 0); put(0x74, 0); }
    else { if (w(0x73)) r.dropped.push('Duo mode'); put(0x60, 2); put(0x73, 0); put(0x74, 0); }
    put(0x82, U.duo ? 0 : 7);
  }
  function toCommon(d) {
    const io = paramIO(presetParams);
    const g = (k) => io.get(d, k);
    const u = (k) => unit(g(k), FULL);
    const env = (kind) => Object.fromEntries(STAGES.map((s, i) => [s, u(ENV[kind][i])]));
    const tune = bipolar(g('p0f'), 8192, 8191) * (g('p11') ? 36 : 7);
    const coarse = Math.round(tune);
    const transpose = g('p50') - 12, one = (g('p49') - 1) * 12, second = !!g('p45');
    return {
      model: COMMON_MODEL, kind: 'patch', name: presetName(d),
      voice: { mode: U.duo && g('p62') ? 'poly' : 'mono', portamento: { on: !!g('p2a'), time: u('p2c') }, bendUp: g('p28'), bendDown: g('p29'), octave: clamp(g('p3f') - 2, -2, 2), transpose },
      osc: [
        { wave: nearestWave(g('p0d')), coarse: one, fine: 0, control1: u('p0d'), level: u('p09') },
        { wave: nearestWave(g('p0e')), coarse: (g('p4a') - 1) * 12 + coarse, fine: Math.round((tune - coarse) * 100), control1: u('p0e'), level: u('p0a'), sync: !!g('p11') },
        ...(g('p0c') ? [{ wave: 'square', coarse: one - 12, fine: 0, level: u('p0c') }] : []),
        ...(g('p0b') ? [{ wave: 'noise', level: u('p0b') }] : []),
      ],
      pitch: { lfo1: g('p1d') === 5 ? 0 : u('p26'), target: second ? 'osc2' : 'osc1+2', ...(g('p1d') === 5 ? { envDepth: u('p26') } : {}) },
      filter: { type: 'lpf', slope: 6 * (g('p4b') + 1), cutoff: u('p13'), resonance: u('p14'), keyTrack: Math.min(1, u('p16') * 2), envDepth: bipolar(g('p15'), 8192, 8191), lfo1: g('p1d') === 5 ? 0 : u('p25'), env: env('filter') },
      amp: { env: env('amp') },
      lfo: [{ wave: LFO[g('p1d')] ?? null, rate: u('p1e') }],
      velocity: { on: g('p18') > 0 || g('p19') > 0, depths: { level: u('p19'), cutoff: u('p18') } },
      extra: { family: FAMILY, model: U.id, preset: toBase64(d), match: hashBytes(d.slice(2, PSIZE - 2)) },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.preset) {
      const d = Uint8Array.from(base);
      d.set(fromBase64(c.extra.preset).subarray(0, PSIZE));
      forUnit(d, c.extra.model, r);
      return { data: d, report: r };
    }
    let d = initPreset();
    const io = paramIO(presetParams, r);
    for (const k of ['p25', 'p26']) io.set(d, k, 0); // the plain preset has a vibrato on the mod wheel
    const put = (k, v, what) => { if (Number.isFinite(v)) io.set(d, k, v, what); };
    const level = (k, v, what) => { if (Number.isFinite(v)) put(k, fromUnit(Math.min(1, Math.abs(v)), FULL), what); };
    const semisOf = (o) => (o.coarse === 'wide-' ? -12 : o.coarse === 'wide+' ? 12 : Number(o.coarse) || 0) + (Number(o.fine) || 0) / 100;
    const oscs = (c.osc || []).filter((o) => o && o.on !== false);
    const noise = oscs.find((o) => o.wave === 'noise');
    let tones = oscs.filter((o) => o.wave !== 'noise');
    // a third oscillator that is a square an octave below the first is the sub oscillator
    const sub = tones.length > 2 ? tones.find((o, i) => i > 0 && ['square', 'pulse'].includes(o.wave) && Math.abs(semisOf(o) - semisOf(tones[0]) + 12) < 0.5) : null;
    if (sub) { tones = tones.filter((o) => o !== sub); level('p0c', sub.level ?? 1, 'Sub oscillator'); }
    if (noise) level('p0b', noise.level ?? 1, 'Noise');
    const balance = Number.isFinite(c.mix?.balance) ? c.mix.balance : 0;
    [['p0d', 'p49', 'p09'], ['p0e', 'p4a', 'p0a']].forEach(([wave, octave, vol], i) => {
      const o = tones[i], what = `Oscillator ${i + 1}`;
      if (!o) { put(vol, 0); return; }
      const w = String(o.wave ?? 'saw'), place = WAVE_AT[w] ?? 5461;
      put(wave, w === 'pulse' && Number.isFinite(o.pulseWidth) ? FULL - fromUnit(Math.min(1, 2 * Math.min(o.pulseWidth, 1 - o.pulseWidth)), 5461) : place, `${what} wave`);
      if (!WAVES.some(([n]) => n === w)) r.approximated.push(`${what}: ${w.replace(/^rom:/, '')} → ${nearestWave(place)}`);
      const semis = semisOf(o), oct = clamp(Math.round(semis / 12), -1, 2), rest = semis - oct * 12, span = tones[1]?.sync ? 36 : 7;
      put(octave, oct + 1, `${what} octave`);
      if (i === 1) {
        put('p0f', fromBipolar(clamp(rest * 1000, -span * 1000, span * 1000) / (span * 1000), 8192, 8191, FULL), 'Oscillator 2 tuning');
        if (Math.abs(rest) > span) r.approximated.push('Oscillator 2 tuning: beyond the unit\'s fifth');
      } else if (Math.abs(rest) >= 0.5) r.dropped.push('Oscillator 1 tuning (it has octaves only)');
      level(vol, (o.level ?? 1) * (i ? Math.min(1, 1 + balance) : Math.min(1, 1 - balance)), `${what} level`);
    });
    if (tones[1]?.sync) put('p11', 1, 'Oscillator sync');
    if (tones.length > 2) r.dropped.push(`${tones.length - 2} oscillator(s) beyond two and the sub`);
    if (c.mix?.ring) r.dropped.push('Ring modulation');
    const f = c.filter || {};
    if (f.type && f.type !== 'lpf') r.approximated.push(`Filter: ${f.type} → low-pass`);
    if (Number.isFinite(f.slope)) put('p4b', clamp(f.slope / 6, 1, 4) - 1, 'Filter poles');
    level('p13', f.cutoff, 'Cutoff'); level('p14', f.resonance, 'Resonance');
    if (Number.isFinite(f.keyTrack)) level('p16', Math.max(0, f.keyTrack) / 2, 'Filter key tracking');
    if (Number.isFinite(f.envDepth)) put('p15', fromBipolar(f.envDepth, 8192, 8191, FULL), 'Filter envelope amount');
    for (const [kind, name] of [['filter', 'Filter'], ['amp', 'Amplifier']]) STAGES.forEach((s, i) => level(ENV[kind][i], c[kind]?.env?.[s], `${name} envelope`));
    const l = c.lfo?.[0];
    if (l) {
      level('p1e', l.rate, 'LFO rate');
      if (l.wave) {
        put('p1d', LFO_AT[l.wave] ?? 0, 'LFO wave');
        if (LFO_AT[l.wave] === undefined || l.wave === 'sine') r.approximated.push(`LFO wave ${l.wave} → triangle`);
      }
    }
    put('p46', FULL);
    for (const [k, v, what] of [['p26', c.pitch?.lfo1, 'LFO to pitch'], ['p25', f.lfo1, 'LFO to filter']]) {
      level(k, v, what);
      if (v < 0) r.approximated.push(`${what}: the unit has no negative amount`);
    }
    if (c.pitch?.target === 'osc2') put('p45', 1, 'LFO to oscillator 2 only');
    if (c.lfo?.length > 1 && c.lfo[1]?.rate != null) r.dropped.push('LFO 2');
    if (c.pitch?.envDepth) r.dropped.push('Pitch envelope');
    const v = c.voice || {};
    if (v.portamento) { put('p2a', v.portamento.on ? 1 : 0, 'Glide'); level('p2c', v.portamento.time, 'Glide rate'); }
    if (Number.isFinite(v.bendUp)) put('p28', clamp(Math.abs(v.bendUp), 0, 24), 'Pitch bend range');
    if (Number.isFinite(v.bendDown)) put('p29', clamp(Math.abs(v.bendDown), 0, 24), 'Pitch bend range');
    if (Number.isFinite(v.octave)) put('p3f', clamp(v.octave, -2, 2) + 2, 'Octave');
    if (Number.isFinite(v.transpose)) put('p50', clamp(v.transpose, -12, 12) + 12, 'Transpose');
    if (U.duo && v.mode === 'poly') { put('p62', 1, 'Duo mode'); r.approximated.push('Played with two notes'); } else if (v.mode === 'poly' || v.mode === 'unison') r.approximated.push('Played with one voice');
    const vel = c.velocity;
    if (vel && vel.on !== false) { level('p19', vel.depths?.level, 'Velocity to volume'); level('p18', vel.depths?.cutoff, 'Velocity to cutoff'); }
    if (c.effects && Object.values(c.effects).some((e) => e?.level)) r.dropped.push('Effects');
    d = putName(d, c.name || 'New');
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}
