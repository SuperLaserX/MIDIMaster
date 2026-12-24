// Moog Minitaur preset <-> the shared synth model (core/mainlib/common.js).
//
// One voice: two oscillators, sawtooth or square, the first without a tuning of its own; a ladder low-pass of 24 dB, two
// envelopes, one LFO with an amount each for pitch and filter. A preset comes back exactly within the family.

import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp, paramIO } from './translate-helpers.js';
import { FULL } from './moog-codebox.js';
import { PSIZE, presetName, putName, initPreset, presetParams } from './moog-mini-format.js';

const FAMILY = 'moog-minitaur';
const LFO = ['triangle', 'square', 'saw', 'saw-down', 'sample-hold'];
const LFO_AT = { triangle: 0, sine: 0, square: 1, saw: 2, 'saw-up': 2, 'saw-down': 3, 'sample-hold': 4, random: 4 };
const ENV = { filter: ['p05', 'p06', 'p07', 'p08'], amp: ['p01', 'p02', 'p03', 'p04'] };
const STAGES = ['attack', 'decay', 'sustain', 'release'];
const BEND = [0, 2, 3, 4, 5, 7, 12, 24];
const nearestBend = (n) => BEND.reduce((a, b, i) => (Math.abs(b - Math.abs(n)) < Math.abs(BEND[a] - Math.abs(n)) ? i : a), 0);
const span = (d, io) => (io.get(d, 'p0f') ? 36 : 12.05);

export function toCommon(d) {
  const io = paramIO(presetParams);
  const g = (k) => io.get(d, k);
  const u = (k) => unit(g(k), FULL);
  const vel = (k) => unit(g(k), g(k) > 127 ? FULL : 127); // up to 127: made before firmware 2.2
  const byEnv = g('p1a') > 4;
  const env = (kind) => { const e = Object.fromEntries(STAGES.map((s, i) => [s, u(ENV[kind][i])])); return kind === 'amp' && !g('p18') ? { ...e, release: 0 } : e; };
  const tune = bipolar(g('p0d'), 8192, 8191) * span(d, io), coarse = Math.round(tune);
  return {
    model: COMMON_MODEL, kind: 'patch', name: presetName(d),
    voice: { mode: 'mono', portamento: { on: !!g('p26'), time: u('p28') }, bendUp: BEND[g('p24')] ?? 2, bendDown: BEND[g('p25')] ?? 2 },
    osc: [
      { wave: g('p0b') ? 'square' : 'saw', coarse: 0, fine: 0, level: u('p09') },
      { wave: g('p0c') ? 'square' : 'saw', coarse, fine: Math.round((tune - coarse) * 100), level: u('p0a'), ...(g('p0f') ? { sync: true } : {}) },
    ],
    pitch: { lfo1: byEnv ? 0 : u('p23'), ...(byEnv && g('p23') ? { envDepth: u('p23'), env: { attack: u('p05'), decay: u('p06') } } : {}) },
    filter: { type: 'lpf', slope: 24, cutoff: u('p11'), resonance: u('p12'), keyTrack: Math.min(1, u('p14') * 2), envDepth: bipolar(g('p13'), 8192, 8191), lfo1: byEnv ? 0 : u('p22'), env: env('filter') },
    amp: { env: env('amp') },
    lfo: [{ wave: LFO[g('p1a')] ?? null, rate: u('p1b') }],
    velocity: { on: g('p15') > 0 || g('p16') > 0, depths: { level: vel('p16'), cutoff: vel('p15') } },
    extra: { family: FAMILY, model: FAMILY, preset: toBase64(d), match: hashBytes(d.slice(2, PSIZE - 2)) },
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
  const level = (k, v, what, full = FULL) => { if (Number.isFinite(v)) put(k, fromUnit(Math.min(1, Math.abs(v)), full), what); };
  const semisOf = (o) => (o.coarse === 'wide-' ? -12 : o.coarse === 'wide+' ? 12 : Number(o.coarse) || 0) + (Number(o.fine) || 0) / 100;
  const oscs = (c.osc || []).filter((o) => o && o.on !== false), tones = oscs.filter((o) => o.wave !== 'noise');
  if (oscs.some((o) => o.wave === 'noise' && o.level !== 0)) r.dropped.push('Noise');
  const balance = Number.isFinite(c.mix?.balance) ? c.mix.balance : 0;
  const base1 = tones[0] ? semisOf(tones[0]) : 0;
  if (Math.abs(base1) >= 0.5) r.dropped.push('Oscillator 1 tuning (it has none); oscillator 2 keeps its interval');
  [['p0b', 'p09'], ['p0c', 'p0a']].forEach(([wave, vol], i) => {
    const o = tones[i], what = `Oscillator ${i + 1}`;
    if (!o) { put(vol, 0); return; }
    const w = String(o.wave ?? 'saw'), square = ['square', 'pulse'].includes(w);
    put(wave, square ? 1 : 0, `${what} wave`);
    if (w !== 'saw' && w !== 'square') r.approximated.push(`${what}: ${w.replace(/^rom:/, '')} → ${square ? 'square' : 'saw'}`);
    level(vol, (o.level ?? 1) * (i ? Math.min(1, 1 + balance) : Math.min(1, 1 - balance)), `${what} level`);
    if (!i) return;
    const semis = semisOf(o) - base1, full = o.sync ? 36 : 12.05; // the wide range comes with hard sync
    put('p0f', o.sync ? 1 : 0, 'Oscillator sync');
    put('p0d', fromBipolar(clamp(semis * 1000, -full * 1000, full * 1000) / (full * 1000), 8192, 8191, FULL), 'Oscillator 2 tuning');
    if (Math.abs(semis) > full) r.approximated.push(`Oscillator 2 tuning: beyond the unit's ${full === 36 ? 'three octaves' : 'octave'}`);
  });
  if (tones.length > 2) r.dropped.push(`${tones.length - 2} oscillator(s) beyond two`);
  if (c.mix?.ring) r.dropped.push('Ring modulation');
  const f = c.filter || {};
  if (f.type && f.type !== 'lpf') r.approximated.push(`Filter: ${f.type} → low-pass`);
  if (Number.isFinite(f.slope) && f.slope !== 24) r.approximated.push(`Filter slope: ${f.slope} → 24 dB`);
  level('p11', f.cutoff, 'Cutoff'); level('p12', f.resonance, 'Resonance');
  if (Number.isFinite(f.keyTrack)) level('p14', Math.max(0, f.keyTrack) / 2, 'Filter key tracking');
  if (Number.isFinite(f.envDepth)) put('p13', fromBipolar(f.envDepth, 8192, 8191, FULL), 'Filter envelope amount');
  for (const [kind, name] of [['filter', 'Filter'], ['amp', 'Amplifier']]) STAGES.forEach((s, i) => level(ENV[kind][i], c[kind]?.env?.[s], `${name} envelope`));
  put('p18', 1);
  put('p1d', 0); // the shared model has a rate, no clock
  const l = c.lfo?.[0];
  if (l) {
    level('p1b', l.rate, 'LFO rate');
    if (l.wave) {
      put('p1a', LFO_AT[l.wave] ?? 0, 'LFO wave');
      if (LFO_AT[l.wave] === undefined || l.wave === 'sine') r.approximated.push(`LFO wave ${l.wave} → triangle`);
    }
  }
  for (const [k, v, what] of [['p23', c.pitch?.lfo1, 'LFO to pitch'], ['p22', f.lfo1, 'LFO to filter']]) {
    level(k, v, what);
    if (v < 0) r.approximated.push(`${what}: the unit has no negative amount`);
  }
  if (c.lfo?.length > 1 && c.lfo[1]?.rate != null) r.dropped.push('LFO 2');
  if (c.pitch?.envDepth) r.dropped.push('Pitch envelope');
  const v = c.voice || {};
  if (v.portamento) { put('p26', v.portamento.on ? 1 : 0, 'Glide'); level('p28', v.portamento.time, 'Glide rate'); }
  for (const [k, n] of [['p24', v.bendUp], ['p25', v.bendDown]]) if (Number.isFinite(n)) {
    const i = nearestBend(n);
    put(k, i, 'Pitch bend range');
    if (BEND[i] !== Math.abs(n)) r.approximated.push(`Pitch bend range: ${Math.abs(n)} → ${BEND[i]} semitones`);
  }
  if (v.octave || v.transpose) r.dropped.push('Transpose (a setting of the unit, not of a preset)');
  if (v.mode === 'poly' || v.mode === 'unison') r.approximated.push('Played with one voice');
  const vel = c.velocity;
  if (vel && vel.on !== false) { level('p16', vel.depths?.level ?? 0, 'Velocity to volume'); level('p15', vel.depths?.cutoff ?? 0, 'Velocity to cutoff'); }
  if (vel && vel.on === false) { put('p16', 0); put('p15', 0); }
  if (c.effects && Object.values(c.effects).some((e) => e?.level)) r.dropped.push('Effects');
  d = putName(d, c.name || 'New');
  return { data: d, report: tidy(r) };
}
