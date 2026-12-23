// Moog Little Phatty preset <-> the shared synth model (core/mainlib/common.js).
//
// One voice of two oscillators whose wave knob goes triangle - sawtooth - square - narrow pulse, a ladder low-pass with
// 1-4 poles, two envelopes, one LFO to one destination (a second one in "Mod dest2"), glide and an arpeggiator. The places
// of the four waves on the knob and oscillator 2's range of a fifth up and down are the panel's. A preset comes back
// exactly within the family.

import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp, paramIO } from './translate-helpers.js';
import { PSIZE, MAX_BPM, presetName, putName, initPreset, presetParams } from './moog-lp-format.js';

const FAMILY = 'moog-little-phatty';
const FULL = 4095;
const SEMIS = 7; // oscillator 2's knob, each way
const WAVES = [['triangle', 0], ['saw', 1365], ['square', 2730], ['pulse', FULL]];
const WAVE_AT = { triangle: 0, sine: 0, 'triangle-mod': 0, saw: 1365, supersaw: 1365, 'saw-down': 1365, square: 2730, pulse: 3300, feedback: 1365 };
const EXACT = new Set(['triangle', 'saw', 'square', 'pulse']);
const LFO = ['triangle', 'square', 'saw', 'saw-down'];
const LFO_AT = { triangle: 0, sine: 0, square: 1, saw: 2, 'saw-up': 2, 'saw-down': 3 };
const ENV = { filter: ['p33', 'p35', 'p37', 'p39'], amp: ['p2b', 'p2d', 'p2f', 'p31'] };
const STAGES = ['attack', 'decay', 'sustain', 'release'];
const BEND = [0, 2, 3, 4, 5, 7, 12];
const closest = (list, v) => list.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(list[best] - v) ? i : best), 0);

export function toCommon(d) {
  const io = paramIO(presetParams);
  const g = (k) => io.get(d, k);
  const u = (k) => unit(g(k), FULL);
  const wave = (v) => WAVES.reduce((a, b) => (Math.abs(b[1] - v) < Math.abs(a[1] - v) ? b : a))[0];
  const amount = u('p5b');
  const to = (n) => (g('p11_0') === n ? amount : 0);
  const env = (kind) => Object.fromEntries(STAGES.map((s, i) => [s, u(ENV[kind][i])]));
  const tune = bipolar(g('p49'), 2048, 2047) * SEMIS;
  const coarse = Math.round(tune);
  const source = g('p10_0');
  return {
    model: COMMON_MODEL, kind: 'patch', name: presetName(d),
    voice: { mode: 'mono', portamento: { on: !!g('pf_0'), time: u('p41') }, bendUp: BEND[g('p24_5')] ?? 2, bendDown: BEND[g('p25_0')] ?? 2, octave: clamp(g('p14_0') - 2, -2, 2) },
    osc: [
      { wave: wave(g('p3d')), coarse: (g('p12_0') - 1) * 12, fine: 0, control1: u('p3d'), level: u('p3f') },
      { wave: wave(g('p45')), coarse: (g('p13_0') - 1) * 12 + coarse, fine: Math.round((tune - coarse) * 100), control1: u('p45'), level: u('p47'), sync: !!g('pf_1') },
    ],
    pitch: { lfo1: to(0), target: 'osc1+2' },
    filter: { type: 'lpf', slope: 6 * (g('pf_3') + 1), cutoff: u('p4b'), resonance: u('p4d'), keyTrack: u('p4f'), envDepth: bipolar(g('p51'), 2048, 2047), lfo1: to(1), env: env('filter') },
    amp: { env: env('amp') },
    lfo: [{ wave: LFO[source] ?? (source === 4 && d[0x0e] & 0x80 ? 'sample-hold' : null), rate: u('p19') }],
    velocity: { on: g('p24_1') > 0 || g('p0e_1') !== 8, depths: { level: unit(g('p24_1'), 15), cutoff: bipolar(g('p0e_1'), 8, 8) } },
    tempo: g('p61') / 10,
    extra: { family: FAMILY, model: FAMILY, preset: toBase64(d), match: hashBytes(d.slice(1)) },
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
  const level = (k, v, what) => { if (Number.isFinite(v)) put(k, fromUnit(v, FULL), what); };
  const oscs = (c.osc || []).filter((o) => o && o.on !== false);
  const tones = oscs.filter((o) => o.wave !== 'noise');
  if (tones.length < oscs.length) r.dropped.push('Noise (the unit has it as a modulation source only)');
  const balance = Number.isFinite(c.mix?.balance) ? c.mix.balance : 0;
  const KEYS = [['p3d', 'p12_0', 'p3f'], ['p45', 'p13_0', 'p47']];
  KEYS.forEach(([wave, octave, vol], i) => {
    const o = tones[i];
    const what = `Oscillator ${i + 1}`;
    if (!o) { put(vol, 0); return; }
    const w = String(o.wave ?? 'saw');
    put(wave, w === 'pulse' && Number.isFinite(o.pulseWidth) ? FULL - fromUnit(Math.min(1, 2 * Math.min(o.pulseWidth, 1 - o.pulseWidth)), 1365) : WAVE_AT[w] ?? 1365, `${what} wave`);
    if (!EXACT.has(w)) r.approximated.push(`${what}: ${w.replace(/^rom:/, '')} → ${WAVES.reduce((a, b) => (Math.abs(b[1] - (WAVE_AT[w] ?? 1365)) < Math.abs(a[1] - (WAVE_AT[w] ?? 1365)) ? b : a))[0]}`);
    const semis = (o.coarse === 'wide-' ? -12 : o.coarse === 'wide+' ? 12 : Number(o.coarse) || 0) + (Number(o.fine) || 0) / 100;
    const oct = clamp(Math.round(semis / 12), -1, 2);
    put(octave, oct + 1, `${what} octave`);
    const rest = semis - oct * 12;
    if (i === 1) {
      put('p49', fromBipolar(rest / SEMIS, 2048, 2047, FULL), 'Oscillator 2 tuning');
      if (Math.abs(rest) > SEMIS) r.approximated.push('Oscillator 2 tuning: beyond the unit\'s fifth');
    } else if (Math.abs(rest) >= 0.5) r.dropped.push('Oscillator 1 tuning (it has octaves only)');
    level(vol, (o.level ?? 1) * (i ? Math.min(1, 1 + balance) : Math.min(1, 1 - balance)), `${what} level`);
  });
  if (tones[1]?.sync) put('pf_1', 1, 'Oscillator sync');
  if (tones.length > 2) r.dropped.push(`${tones.length - 2} oscillator(s) beyond two`);
  if (c.mix?.ring) r.dropped.push('Ring modulation');
  const f = c.filter || {};
  if (f.type && f.type !== 'lpf') r.approximated.push(`Filter: ${f.type} → low-pass`);
  if (Number.isFinite(f.slope)) put('pf_3', clamp(f.slope / 6, 1, 4) - 1, 'Filter poles');
  level('p4b', f.cutoff, 'Cutoff'); level('p4d', f.resonance, 'Resonance'); level('p4f', f.keyTrack, 'Filter key tracking');
  if (Number.isFinite(f.envDepth)) put('p51', fromBipolar(f.envDepth, 2048, 2047, FULL), 'Filter envelope amount');
  for (const [kind, name] of [['filter', 'Filter'], ['amp', 'Volume']]) STAGES.forEach((s, i) => level(ENV[kind][i], c[kind]?.env?.[s], `${name} envelope`));
  const l = c.lfo?.[0];
  if (l) {
    level('p19', l.rate, 'LFO rate');
    if (l.wave === 'sample-hold' || l.wave === 'random') { put('p10_0', 4); put('pe_7', 1, 'LFO wave'); } else if (l.wave) {
      put('p10_0', LFO_AT[l.wave] ?? 0, 'LFO wave');
      if (LFO_AT[l.wave] === undefined || l.wave === 'sine') r.approximated.push(`LFO wave ${l.wave} → triangle`);
    }
  }
  const depths = [[0, c.pitch?.lfo1], [1, f.lfo1]].filter(([, v]) => Number.isFinite(v) && v !== 0).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  if (depths.length) {
    put('p11_0', depths[0][0], 'LFO destination'); level('p5b', Math.abs(depths[0][1]), 'LFO amount');
    if (depths[0][1] < 0) r.approximated.push('LFO amount: the unit has no negative one');
    if (depths.length > 1) { put('p25_3', depths[1][0] + 1); r.approximated.push('The second LFO destination has the first one\'s amount'); }
  }
  if (c.lfo?.length > 1 && c.lfo[1]?.rate != null) r.dropped.push('LFO 2');
  if (c.pitch?.envDepth) r.dropped.push('Pitch envelope');
  const v = c.voice || {};
  if (v.portamento) { put('pf_0', v.portamento.on ? 1 : 0, 'Glide'); level('p41', v.portamento.time, 'Glide rate'); }
  if (Number.isFinite(v.bendUp)) put('p24_5', closest(BEND, Math.abs(v.bendUp)), 'Pitch bend range');
  if (Number.isFinite(v.bendDown)) put('p25_0', closest(BEND, Math.abs(v.bendDown)), 'Pitch bend range');
  if (Number.isFinite(v.octave)) put('p14_0', clamp(v.octave, -2, 2) + 2, 'Octave');
  if (v.mode === 'poly' || v.mode === 'unison') r.approximated.push('Played with one voice');
  const vel = c.velocity;
  if (vel && vel.on !== false) {
    if (Number.isFinite(vel.depths?.level)) put('p24_1', fromUnit(Math.abs(vel.depths.level), 15), 'Velocity to volume');
    if (Number.isFinite(vel.depths?.cutoff)) put('p0e_1', fromBipolar(vel.depths.cutoff, 8, 8, 16), 'Velocity to cutoff');
  }
  if (Number.isFinite(c.tempo)) put('p61', clamp(c.tempo * 10, 200, MAX_BPM), 'Tempo');
  if (c.effects && Object.values(c.effects).some((e) => e?.level)) r.dropped.push('Effects');
  d = putName(d, c.name || 'NEW');
  return { data: d, report: tidy(r) };
}
