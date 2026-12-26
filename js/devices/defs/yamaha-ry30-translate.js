// Yamaha RY30 voices and memories <-> the shared model (core/mainlib/common.js).
//
// A voice is two ROM waves, each with its pitch, decay and filter, and one pitch envelope for both. Assumptions: decay and envelope rates
// run evenly from 0 to 63, levels and depths are taken as fractions; a filter envelope starts at its level and goes to the cutoff.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, nearestName, hashBytes, optionFeatures, placeFeatureReported } from './translate-helpers.js';
import { WAVES } from './yamaha-ry30-data.js';
import * as F from './yamaha-ry30-format.js';

const FAMILY = 'yamaha-ry30', norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const PLAIN = { 77: 'noise', 87: 'square', 88: 'saw', 89: 'triangle' };
const FEATS = optionFeatures('osc-wave', WAVES.map((n, i) => [i, n]), FAMILY).map((f) => ({ ...f, id: PLAIN[f.value] ?? null }));
const signed = (b) => ((b & 8) ? -(b & 7) : b & 7) / 7, toSigned = (x) => { const v = clamp((x ?? 0) * 7, -7, 7); return v < 0 ? 8 | -v : v; };
const hash = (d) => { const x = Uint8Array.from(d); x.set(F.nameOut('', 8), 5); x.fill(255, 13, 16); return hashBytes(x); };
const waveId = (n) => PLAIN[n] ?? `rom:${WAVES[n] ?? `Card ${n - WAVES.length}`}`;

export function voiceToCommon(d) {
  const on = [0, 1].filter((n) => n === 0 || d[F.WAVE[1]] !== 255), at = F.WAVE[0], type = d[at + 6];
  return {
    model: COMMON_MODEL, kind: 'patch', name: F.nameIn(d), voice: { mode: d[3] & 0x80 ? 'poly' : 'mono' },
    osc: on.map((n) => { const a = F.WAVE[n]; return { wave: waveId(d[a]), coarse: d[a + 3] - 36, fine: d[a + 4], level: d[a + 1] / 63 }; }),
    pitch: { lfo1: 0, envDepth: (d[1] - 72) / 72, env: { attack: 0, decay: d[2] / 63 } },
    filter: { type: type > 2 ? 'hpf' : 'lpf', slope: type === 2 || type === 4 ? 24 : 12, cutoff: type ? d[at + 7] / 127 : 1, resonance: type ? d[at + 8] / 99 : 0, envDepth: type ? (d[at + 9] - 63) / 63 : 0, env: { attack: 0, decay: d[at + 10] / 63, sustain: 0 } },
    amp: { level: d[0] / 63, pan: (d[at + 2] - 16) / 16, env: { attack: 0, decay: d[at + 5] / 63, sustain: 0, release: d[at + 5] / 63 } },
    velocity: { on: (d[at + 11] & 7) !== 0, depths: { amp: signed(d[at + 11]), cutoff: signed(d[at + 14]) } },
    extra: { family: FAMILY, model: FAMILY, voice: toBase64(d), match: hash(d) },
  };
}
export function voiceFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport(), choices = [];
  if (c.extra?.family === FAMILY && c.extra.voice) { d.set(fromBase64(c.extra.voice).subarray(0, F.VOICE_SIZE)); r.mapped.push('the whole voice'); return { data: d, report: r, choices }; }
  const f = c.filter || {}, a = c.amp || {}, ph = c.pitch || {}, depths = c.velocity?.depths || {}, bal = c.mix?.balance ?? 0, time = (t) => clamp((t ?? 0) * 63, 0, 63);
  const on = (c.osc || []).filter((o) => o && o.on !== false), levelOf = (o, i) => o.level ?? (i === 0 ? Math.min(1, 1 - bal) : i === 1 ? Math.min(1, 1 + bal) : 1);
  const two = on.map((o, i) => [o, levelOf(o, i), i]).sort((x, y) => y[1] - x[1]).slice(0, 2).sort((x, y) => x[2] - y[2]);
  if (!two.length) two.push([{ wave: 'saw' }, 1, 0]);
  if (on.length > 2) r.dropped.push(`${on.length - 2} oscillator(s): a voice has two waves`);
  const type = !c.filter || ((f.cutoff ?? 1) >= 1 && !f.envDepth) ? 0 : (f.type === 'hpf' ? 3 : 1) + ((f.slope ?? 12) >= 24 ? 1 : 0);
  for (const n of [0, 1]) {
    const w = F.WAVE[n], [o, level] = two[n] ?? [];
    if (!o) { d[w] = 255; continue; }
    const id = String(o.wave || 'saw'), name = id.startsWith('rom:') ? id.slice(4) : null, near = name ? nearestName(name, WAVES) : -1;
    d[w + 1] = clamp(level * 63, 0, 63);
    if (near >= 0 && norm(WAVES[near]) === norm(name)) { d[w] = near; r.mapped.push(`Wave ${n + 1}`); } else {
      const all = near >= 0 ? FEATS.map((x) => (x.value === near ? { ...x, id: x.id ?? 'relative' } : x)) : FEATS;
      d[w] = Number(placeFeatureReported(r, choices, `Wave ${n + 1}`, 'osc-wave', id, all, near >= 0 ? all.find((x) => x.value === near).id : 'saw', { apply: (x, v) => { x[w] = Number(v ?? 88); } }) ?? 88);
    }
    const coarse = typeof o.coarse === 'number' ? o.coarse : o.coarse === 'wide+' ? 24 : o.coarse ? -24 : 0, cents = clamp(100 * coarse + (o.fine ?? 0) + 3600, 0, 7200);
    if (typeof o.coarse === 'string') r.approximated.push(`Range ${o.coarse} → two octaves`);
    d[w + 3] = Math.floor(cents / 100); d[w + 4] = cents % 100;
    if (typeof a.pan === 'number') d[w + 2] = clamp(16 + a.pan * 16, 0, 32);
    if (a.env) { d[w + 5] = (a.env.sustain ?? 0) > 0.5 ? 63 : time(a.env.decay); r.mapped.push('Decay'); if ((a.env.attack ?? 0) > 0.02) r.dropped.push('Attack (a voice starts at once)'); if ((a.env.sustain ?? 0) > 0) r.approximated.push('Sustain → the longest decay'); }
    d[w + 6] = type;
    if (type) { d[w + 7] = clamp((f.cutoff ?? 1) * 127, 0, 127); d[w + 8] = clamp((f.resonance ?? 0) * 99, 0, 99); d[w + 9] = 63 + clamp((f.envDepth ?? 0) * 63, -63, 63); d[w + 10] = time(f.env?.decay); r.mapped.push('Filter'); }
    if (typeof depths.amp === 'number') d[w + 11] = toSigned(depths.amp);
    if (typeof depths.cutoff === 'number') d[w + 14] = toSigned(depths.cutoff);
  }
  if (ph.envDepth) { d[1] = 72 + clamp(ph.envDepth * 72, -72, 72); d[2] = time(ph.env?.decay); r.approximated.push('Pitch envelope'); }
  if (f.type && !['lpf', 'hpf'].includes(f.type)) r.approximated.push(`Filter ${f.type} → low pass`);
  if (f.keyTrack) r.dropped.push('Filter key tracking');
  if (ph.lfo1 || ph.lfo2 || f.lfo1 || f.lfo2 || a.lfo1 || a.lfo2) r.dropped.push('LFO (there is none)');
  if (a.level !== undefined) d[0] = clamp(a.level * 63, 0, 63);
  if (c.voice?.mode) d[3] = (d[3] & 0x7f) | (c.voice.mode === 'poly' ? 0x80 : 0);
  if (c.voice?.bendUp !== undefined) r.dropped.push('Pitch bend range (Setup page: WHEEL)');
  if (c.voice?.portamento?.on) r.dropped.push('Portamento (there is none)');
  if (on.some((o) => o.sync)) r.dropped.push('Oscillator sync');
  if (on.some((o) => o.pulseWidth !== undefined || o.pwmDepth)) r.dropped.push('Pulse width');
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring / cross modulation');
  if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
  if (Object.values(c.effects || {}).some((e) => e && e.on !== false && (e.level ?? 1) > 0)) r.dropped.push('Effects (there are none)');
  if (c.name) d.set(F.nameOut(c.name, 8), 5);
  return { data: d, report: tidy(r), choices };
}

const MEMORY = `${FAMILY}-memory`;
export const memoryTitle = (d) => { const m = F.parseMemory(d); return `${m.patterns.filter((p) => p.data).length} patterns, ${m.songs.filter((s) => s.data).length} songs`; };
export const memoryToCommon = (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: memoryTitle(d), extra: { family: MEMORY, model: FAMILY, memory: toBase64(d), match: hashBytes(d) } });
export function memoryFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === MEMORY && c.extra.memory) { r.mapped.push('the whole memory'); return { data: fromBase64(c.extra.memory), report: r }; }
  r.dropped.push('patterns and songs of another model (they do not translate)');
  return { data: Uint8Array.from(base), report: r };
}
