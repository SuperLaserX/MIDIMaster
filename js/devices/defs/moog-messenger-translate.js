// Moog Messenger preset <-> the shared synth model (core/mainlib/common.js).
//
// Two oscillators whose wave knob goes folded triangle - triangle - sawtooth - square - narrow pulse, a sub oscillator (triangle - square -
// narrow pulse) and noise, a filter with four modes, two envelopes, LFO 1 with one destination and LFO 2 with switches.
// LFO 2 is heard as far as the mod wheel is up: its depth goes across as the depth of the wheel. A preset comes back exactly here.

import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp, paramIO } from './translate-helpers.js';
import { PSIZE, SOUND, presetName, putName, initPreset, presetParams, BEND, TARGET_LIST, closed } from './moog-messenger-data.js';

const FAMILY = 'moog-messenger', FULL = 8191;
// the places of the panel: triangle at 11 o'clock, sawtooth at noon, square at 1 o'clock
const WAVES = [['triangle', 3277], ['saw', 4096], ['square', 4915], ['pulse', 7000]], SQUARE = 4915, SUB_SQUARE = 3277;
const WAVE_AT = { triangle: 3277, sine: 3277, 'triangle-mod': 1600, saw: 4096, supersaw: 4096, 'saw-down': 4096, square: SQUARE, pulse: 5700, feedback: 4096 };
const LFO = ['triangle', 'saw-down', 'saw', 'square'], LFO_AT = { triangle: 0, sine: 0, 'saw-down': 1, saw: 2, 'saw-up': 2, square: 3 };
const MODES = [['lpf', 24], ['lpf', 12], ['bpf', 12], ['hpf', 24]];
const ENV = { filter: ['f15', 'f16', 'f17', 'f18'], amp: ['f19', 'f20', 'f21', 'f22'] }, STAGES = ['attack', 'decay', 'sustain', 'release'];
const LFO1_TO = { cutoff: 0, osc2: 1 }, DECADE = 0.42; // the ranges of LFO 1 are a factor of ten apart: this far along its rate knob
const target = (v) => TARGET_LIST.findIndex(([x]) => x === v), TO = { pitch: target(1), osc2: target(2), cutoff: target(12) }, NONE = 0;
const width = (v, sq) => (v > sq ? { pulseWidth: (0.5 * (FULL - v)) / (FULL - sq) } : {});
const nearestWave = (v) => WAVES.reduce((a, b) => (Math.abs(b[1] - v) < Math.abs(a[1] - v) ? b : a))[0];
const nearest = (list, n) => list.reduce((a, x, i) => (Math.abs(x - n) < Math.abs(list[a] - n) ? i : a), 0);

export function toCommon(d) {
  const io = paramIO(presetParams), g = (k) => io.get(d, k), u = (k) => unit(g(k), FULL), b = (k) => g(k) / FULL;
  const tune = b('f3') * 7, coarse = Math.round(tune), oct = (k) => (g(k) - 1) * 12;
  const env = (kind) => Object.fromEntries(STAGES.map((s, i) => [s, u(ENV[kind][i])]));
  const extra = (w, f, to) => (g(w) === to ? b(f) : 0), to = g('w6'), lfo2 = u('f29');
  const cut1 = (to === 0 ? b('f25') : 0) + extra('w7', 'f26', TO.cutoff), pitch1 = extra('w7', 'f26', TO.pitch), only2 = (to === 1 ? b('f25') : 0) + extra('w7', 'f26', TO.osc2);
  const cut2 = (g('b11') ? lfo2 : 0) + extra('w27', 'f42', TO.cutoff), pitch2 = (g('b10') ? lfo2 : 0) + extra('w27', 'f42', TO.pitch), own = !pitch1 && !!only2 && !pitch2;
  const eg = extra('w4', 'f23', TO.pitch), within = (v) => Math.max(-1, Math.min(1, v)), [type, slope] = MODES[g('w3')];
  return {
    model: COMMON_MODEL, kind: 'patch', name: presetName(d),
    voice: { mode: 'mono', portamento: { on: g('f28') > 0, time: u('f28') }, bendUp: BEND.up[g('w16')], bendDown: BEND.down[g('w17')], octave: g('w8') - 2 },
    osc: [
      { wave: nearestWave(g('f1')), coarse: oct('w0'), fine: Math.round(b('f0') * 700), control1: u('f1'), ...width(g('f1'), SQUARE), level: u('f2') },
      { wave: nearestWave(g('f4')), coarse: oct('w1') + coarse, fine: Math.round((tune - coarse) * 100 + b('f0') * 700), control1: u('f4'), ...width(g('f4'), SQUARE), level: u('f5'), sync: !!g('b0') },
      ...(g('f7') ? [{ wave: g('f6') < 1600 ? 'triangle' : g('f6') < 4500 ? 'square' : 'pulse', coarse: oct('w0') - 12, fine: Math.round(b('f0') * 700), ...width(g('f6'), SUB_SQUARE), level: u('f7') }] : []),
      ...(g('f9') ? [{ wave: 'noise', level: u('f9') }] : []),
    ],
    pitch: { lfo1: within(own ? only2 : pitch1), lfo2: within(pitch2), target: own ? 'osc2' : 'osc1+2', ...(eg ? { envDepth: eg } : {}) },
    filter: { type, slope, cutoff: u('f11'), resonance: u('f12'), keyTrack: g('b1') ? 1 : 0, envDepth: b('f13'), lfo1: within(cut1), lfo2: within(cut2), env: env('filter') },
    amp: { env: env('amp') },
    lfo: [{ wave: LFO[g('w5')], rate: Math.max(0, Math.min(1, u('f24') + (g('w15') - 1) * DECADE)) }, { wave: 'triangle', rate: u('f27') }],
    velocity: { on: !!(g('b4') || g('b6')), depths: { level: g('b6'), cutoff: g('b4') } },
    extra: { family: FAMILY, model: FAMILY, preset: toBase64(d), match: hashBytes(d.slice(2 * SOUND.boolAt, 2 * SOUND.length)) },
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
  const d = initPreset(), io = paramIO(presetParams, r);
  const put = (k, v, what) => { if (Number.isFinite(v)) io.set(d, k, v, what); };
  const level = (k, v, what) => { if (Number.isFinite(v)) put(k, fromUnit(Math.min(1, Math.abs(v)), FULL), what); };
  const both = (k, v, what) => { if (Number.isFinite(v)) put(k, Math.max(-1, Math.min(1, v)) * FULL, what); };
  const semisOf = (o) => (o.coarse === 'wide-' ? -12 : o.coarse === 'wide+' ? 12 : Number(o.coarse) || 0) + (Number(o.fine) || 0) / 100;
  const narrow = (o, sq) => FULL - fromUnit(Math.min(1, 2 * Math.min(o.pulseWidth, 1 - o.pulseWidth)), FULL - sq);
  const oscs = (c.osc || []).filter((o) => o && o.on !== false), noise = oscs.find((o) => o.wave === 'noise');
  let tones = oscs.filter((o) => o.wave !== 'noise');
  // a third oscillator an octave below the first is the sub oscillator
  const sub = tones.length > 2 ? tones.find((o, i) => i > 0 && ['square', 'pulse', 'triangle', 'sine'].includes(o.wave) && Math.abs(semisOf(o) - semisOf(tones[0]) + 12) < 0.5) : null;
  level('f7', 0); level('f9', 0);
  if (sub) {
    tones = tones.filter((o) => o !== sub); level('f7', sub.level ?? 1, 'Sub oscillator');
    put('f6', ['triangle', 'sine'].includes(sub.wave) ? 0 : Number.isFinite(sub.pulseWidth) ? narrow(sub, SUB_SQUARE) : SUB_SQUARE);
  }
  if (noise) level('f9', noise.level ?? 1, 'Noise');
  const balance = Number.isFinite(c.mix?.balance) ? c.mix.balance : 0;
  // what oscillator 1 has beside whole octaves goes to the tune of both
  const semis1 = tones[0] ? semisOf(tones[0]) : 0, oct1 = clamp(semis1 / 12, -1, 2), all = semis1 - oct1 * 12, tuned = Math.max(-7, Math.min(7, all));
  both('f0', tuned / 7, 'Tune'); if (Math.abs(all - tuned) >= 0.5) r.approximated.push('Oscillator 1 tuning: more than a fifth from an octave');
  [['f1', 'w0', 'f2'], ['f4', 'w1', 'f5']].forEach(([wave, octave, vol], i) => {
    const o = tones[i], what = `Oscillator ${i + 1}`;
    if (!o) { put(vol, 0); return; }
    const w = String(o.wave ?? 'saw'), at = WAVE_AT[w] ?? 4096;
    put(wave, ['pulse', 'square'].includes(w) && Number.isFinite(o.pulseWidth) ? narrow(o, SQUARE) : at, `${what} wave`);
    if (!WAVES.some(([n]) => n === w)) r.approximated.push(`${what}: ${w.replace(/^rom:/, '')} → ${nearestWave(at)}`);
    if (i) {
      const semis = semisOf(o) - tuned, oct = clamp(semis / 12, -1, 2), rest = semis - oct * 12;
      put(octave, oct + 1, `${what} octave`); both('f3', rest / 7, 'Oscillator 2 tuning');
      if (Math.abs(rest) > 7) r.approximated.push('Oscillator 2 tuning: more than a fifth from an octave');
    } else put(octave, oct1 + 1, `${what} octave`);
    level(vol, (o.level ?? 1) * (i ? Math.min(1, 1 + balance) : Math.min(1, 1 - balance)), `${what} level`);
  });
  put('b0', tones[1]?.sync ? 1 : 0, tones[1]?.sync ? 'Oscillator sync' : undefined);
  if (tones.length > 2) r.dropped.push(`${tones.length - 2} oscillator(s) beyond two and the sub`);
  if (c.mix?.ring) r.dropped.push('Ring modulation');
  const f = c.filter || {}, slope = Number.isFinite(f.slope) ? f.slope : 24;
  if (f.type) {
    const mode = f.type === 'hpf' ? 3 : /^bp/.test(f.type) ? 2 : slope < 18 ? 1 : 0;
    put('w3', mode, 'Filter mode');
    if (MODES[mode][0] !== f.type || (Number.isFinite(f.slope) && MODES[mode][1] !== f.slope)) r.approximated.push(`Filter: ${f.type} ${Number.isFinite(f.slope) ? `${f.slope} dB ` : ''}→ ${MODES[mode][0]} ${MODES[mode][1]} dB`);
  }
  level('f11', f.cutoff, 'Cutoff'); level('f12', f.resonance, 'Resonance'); both('f13', f.envDepth, 'Filter envelope amount');
  if (Number.isFinite(f.keyTrack)) { put('b1', f.keyTrack >= 0.5 ? 1 : 0, 'Filter key tracking'); if (![0, 1].includes(f.keyTrack)) r.approximated.push('Filter key tracking: on or off only'); }
  for (const [kind, name] of [['filter', 'Filter'], ['amp', 'Amplifier']]) STAGES.forEach((s, i) => level(ENV[kind][i], c[kind]?.env?.[s], `${name} envelope`));
  const pitch = c.pitch || {}, [one, two] = c.lfo || [], pitchTo = pitch.target === 'osc2' ? TO.osc2 : TO.pitch;
  // LFO 1: the cutoff on its own knob, the pitch through its assigned modulation
  if (Number.isFinite(one?.rate)) level('f24', one.rate, 'LFO 1 rate');
  if (one?.wave) { put('w5', LFO_AT[one.wave] ?? 0, 'LFO 1 wave'); if (!LFO.includes(one.wave)) r.approximated.push(`LFO 1: ${one.wave} → ${LFO[LFO_AT[one.wave] ?? 0]}`); }
  put('w15', 1); put('w6', LFO1_TO.cutoff); both('f25', f.lfo1 || 0, f.lfo1 ? 'LFO 1 to filter' : undefined);
  put('w7', pitch.lfo1 ? pitchTo : NONE); both('f26', pitch.lfo1 || 0, pitch.lfo1 ? 'LFO 1 to pitch' : undefined);
  // LFO 2: one depth for its switches; two depths that differ need its assigned modulation, which the mod wheel does not move
  if (Number.isFinite(two?.rate)) level('f27', two.rate, 'LFO 2 rate');
  if (two?.wave && two.wave !== 'triangle') r.approximated.push(`LFO 2: ${two.wave} → triangle`);
  const p2 = pitch.lfo2 || 0, f2 = f.lfo2 || 0, same = p2 === f2 || !p2 || !f2;
  put('b10', p2 && pitchTo === TO.pitch ? 1 : 0); put('b11', f2 && (same || pitchTo === TO.osc2) ? 1 : 0); put('b12', 0);
  level('f29', pitchTo === TO.pitch ? p2 || f2 : f2, p2 || f2 ? 'LFO 2 depth (mod wheel)' : undefined);
  const second = pitchTo === TO.osc2 && p2 ? [TO.osc2, p2] : !same ? [TO.cutoff, f2] : [NONE, 0];
  put('w27', second[0]); both('f42', second[1]);
  if (c.lfo?.length > 2) r.dropped.push(`${c.lfo.length - 2} LFO(s) beyond two`);
  put('w4', pitch.envDepth ? TO.pitch : NONE); both('f23', pitch.envDepth || 0, pitch.envDepth ? 'Pitch envelope amount' : undefined);
  if (pitch.envDepth) r.approximated.push('Pitch envelope: the filter envelope');
  const v = c.voice || {};
  if (v.portamento) level('f28', v.portamento.on ? v.portamento.time : 0, 'Glide');
  for (const [k, n, l] of [['w16', v.bendUp, BEND.up], ['w17', v.bendDown, BEND.down]]) if (Number.isFinite(n)) { const i = nearest(l, Math.abs(n)); put(k, i, 'Pitch bend range'); if (l[i] !== Math.abs(n)) r.approximated.push(`Pitch bend: ${Math.abs(n)} → ${l[i]} semitones`); }
  if (Number.isFinite(v.octave)) put('w8', clamp(v.octave, -2, 2) + 2, 'Octave');
  if (v.transpose) r.dropped.push('Transpose');
  if (v.mode === 'poly' || v.mode === 'unison') r.approximated.push('Played with one voice');
  const vel = c.velocity;
  if (vel) { const on = (x) => (vel.on !== false && x > 0 ? 1 : 0); put('b6', on(vel.depths?.level), 'Velocity to volume'); put('b4', on(vel.depths?.cutoff), 'Velocity to cutoff'); }
  if (c.effects && Object.values(c.effects).some((e) => e?.level)) r.dropped.push('Effects');
  return { data: closed(putName(d, c.name || 'New')), report: tidy(r) };
}
