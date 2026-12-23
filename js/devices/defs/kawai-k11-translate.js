// Kawai K11 / GMega sounds <-> the shared model of the Head Library (core/mainlib/common.js).
//
// Single: its sources become oscillators; filter, envelopes and velocity are those of the first source heard, the vibrato LFO 1.
// Waves have numbers only (the program holds no names for them), so a sound from elsewhere keeps the wave that is there.
// Drum sound: a patch of one oscillator. Drum kit: another unit's drums become the sounds the factory kit DR1 has on the same keys.
// Sections and performances: parts with channel, zone, level and pan; the numbers of their sounds mean something on these units only.
// The bytes travel along (family "kawai-k11") and come back whole on both units.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, tidy } from './translate-helpers.js';
import { PC_NAMES, FACTORY_KITS } from './kawai-k11-data.js';

const FAMILY = 'kawai-k11', SRC = 36, NAME = 72, TWO = 80, SEC = 19, PCV = 22, STANDARD_KIT = FACTORY_KITS[0], MUTED = 26;
const SHAPES = ['triangle', 'saw', 'square', 'random'];
const SHAPE_FROM = { triangle: 0, sine: 0, 'triangle-mod': 0, saw: 1, 'saw-up': 1, 'saw-down': 1, square: 2, pulse: 2, random: 3, 'sample-hold': 3, 'sample-glide': 3, noise: 3 };
const half = (v, c, span) => Math.max(-1, Math.min(1, (v - c) / span)), unit = (v, m) => clamp(v * m, 0, m);

export function k11Translator({ id, init, fitSingle, tidySingle, nameAt, putName }) {
  const extra = (key, d) => ({ family: FAMILY, model: id, [key]: toBase64(d), match: hashBytes(d) });
  function own(c, key, size, r) {
    if (c?.extra?.family !== FAMILY || !c.extra[key]) return null;
    const d = fromBase64(c.extra[key]);
    if (d.length !== size) return null;
    r.mapped.push('all values (K11 and GMega)');
    return { data: Uint8Array.from(d), report: r };
  }
  const start = (key, base, size) => Uint8Array.from(base?.length === size ? base : init[key]());

  // ---------------------------------------------------------------- single
  function singleToCommon(d) {
    const used = d[TWO] ? [0, 1] : [0], o = (s) => s * SRC;
    const osc = used.map((s) => ({ wave: `rom:K11 wave ${d[o(s) + 1]}`, on: d[o(s)] === 1, coarse: d[o(s) + 2] ? d[o(s) + 4] - 36 : 0, fine: Math.round((d[o(s) + 5] - 128) * 50 / 128), level: d[o(s) + 27] / 63 }));
    const at = o(used.find((s) => osc[s].on) ?? 0), v = (n) => d[at + n];
    return {
      model: COMMON_MODEL, kind: 'patch', name: nameAt(d, NAME), voice: { mode: 'poly' }, osc,
      mix: { ring: d[TWO] && d[10] ? 1 : 0 },
      pitch: { lfo1: half(v(7), 128, 127) },
      filter: { type: v(12) ? 'hpf' : 'lpf', cutoff: v(13) / 255, resonance: v(14) / 3, keyTrack: v(15), envDepth: v(19) / 63, env: { attack: v(21) / 63, decay: v(22) / 63, sustain: v(25) / 127, release: v(26) / 63 } },
      amp: { level: 1, env: { attack: v(30) / 63, decay: v(31) / 63, sustain: v(34) / 63, release: v(35) / 63 } },
      lfo: [{ wave: SHAPES[v(8)], rate: v(9) / 15, fade: 0 }],
      velocity: { on: v(29) > 0 || v(17) > 0, depths: { amp: v(29) / 63, cutoff: v(17) / 63 } },
      extra: extra('single', d),
    };
  }
  function singleFromCommon(c, base) {
    const r = emptyReport(), same = own(c, 'single', 81, r);
    if (same) return same;
    const all = (c.osc || []).filter((o) => o && o.on !== false); if (!all.length) all.push({});
    let d = start('single', base, 81);
    if (all.length > 1 && !d[TWO]) d = fitSingle(d, 2);
    if (all.length > 2) r.dropped.push(`${all.length - 2} oscillator(s) beyond the two sources`);
    if (c.name) putName(d, NAME, [...String(c.name)].filter((x) => x >= ' ' && x <= '~').join(''));
    const f = c.filter, a = c.amp || {}, z = c.velocity, l = c.lfo?.[0];
    for (let s = 0; s < (d[TWO] ? 2 : 1); s++) {
      const o = all[s], at = s * SRC, set = (n, v, max) => { if (Number.isFinite(v)) d[at + n] = clamp(v, 0, max); };
      d[at] = o ? 1 : 0; if (!o) continue;
      d[at + 2] = 1; const coarse = typeof o.coarse === 'number' ? o.coarse : 0;
      if (Math.abs(coarse) > 36) r.approximated.push(`Source ${s + 1}: ${coarse} semitones → ±36`);
      set(4, 36 + coarse, 72); set(5, 128 + (Number(o.fine) || 0) * 128 / 50, 255);
      if (o.sync) r.dropped.push('Oscillator sync');
      const balance = all.length === 2 ? c.mix?.balance ?? 0 : 0;
      set(27, 63 * (o.level ?? 1) * (s ? Math.min(1, 1 + balance) : Math.min(1, 1 - balance)), 63);
      if (a.env) { set(30, unit(a.env.attack ?? 0, 63), 63); set(31, unit(a.env.decay ?? 0.5, 63), 63); set(33, unit(a.env.decay ?? 0.5, 63), 63); for (const n of [32, 34]) set(n, d[at + 27] * (a.env.sustain ?? 1), 63); set(35, unit(a.env.release ?? 0.2, 63), 63); }
      if (f) {
        d[at + 12] = f.type === 'hpf' ? 1 : 0; set(13, (f.cutoff ?? 1) * 255, 255); set(14, (f.resonance ?? 0) * 3, 3); d[at + 15] = (f.keyTrack ?? 0) >= 0.5 ? 1 : 0; set(19, Math.max(0, f.envDepth ?? 0) * 63, 63);
        if (f.env) { d[at + 20] = 127; set(21, (f.env.attack ?? 0) * 63, 63); set(22, (f.env.decay ?? 0.5) * 63, 63); set(24, (f.env.decay ?? 0.5) * 63, 63); for (const n of [23, 25]) set(n, (f.env.sustain ?? 1) * 127, 127); set(26, (f.env.release ?? 0.2) * 63, 63); }
      }
      if (z) { set(29, z.on === false ? 0 : Math.abs(z.depths?.amp ?? 0) * 63, 63); set(17, z.on === false ? 0 : Math.abs(z.depths?.cutoff ?? z.depths?.filter ?? 0) * 63, 63); d[at + 18] = 0; }
      if (l) { d[at + 8] = SHAPE_FROM[l.wave] ?? 0; set(9, (l.rate ?? 0.5) * 15, 15); }
      set(7, 128 + (c.pitch?.lfo1 ?? 0) * 127, 255);
    }
    r.approximated.push('Waves left as they are: the unit has numbers for them, no names');
    r.mapped.push('Pitch');
    if (f) { r.mapped.push('Filter'); if (f.type && !['lpf', 'hpf'].includes(f.type)) r.approximated.push(`Filter ${f.type} → LPF`); if (f.resonance) r.approximated.push('Resonance → four steps'); if ((f.envDepth ?? 0) < 0) r.dropped.push('Negative filter envelope'); if (f.lfo1) r.dropped.push('LFO 1 to the filter'); }
    if (a.env) r.mapped.push('Amplifier envelope');
    if (z) r.mapped.push('Velocity');
    if (l) { r.mapped.push('LFO 1 → vibrato'); if (l.fade) r.dropped.push('LFO fade in'); }
    if (a.lfo1) r.dropped.push('LFO 1 to the level');
    if (d[TWO]) { d[10] = c.mix?.ring ? 1 : 0; if (d[10]) r.approximated.push('Ring modulation → AM S1~S2'); }
    if (c.mix?.crossMod) r.dropped.push('Cross modulation');
    if (c.pitch?.envDepth) r.dropped.push('Pitch envelope');
    if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push(`${c.voice.mode} mode (the unit has none)`);
    if (c.voice?.portamento?.on) r.dropped.push('Portamento');
    if (Object.values(c.effects || {}).some((e) => e && e.type && (e.level ?? 1) > 0)) r.dropped.push('Effects (one reverb for the whole unit)');
    return { data: tidySingle(d), report: tidy(r) };
  }

  // ---------------------------------------------------------------- drum sound and kit
  function pcToCommon(d) {
    return {
      model: COMMON_MODEL, kind: 'patch', name: nameAt(d, PCV), osc: [{ wave: `rom:K11 wave ${d[3]}`, on: true, coarse: d[4] - 60, fine: Math.round((d[5] - 128) * 50 / 128), level: 1 }],
      filter: { type: d[21] ? 'hpf' : 'lpf', cutoff: d[6] / 255, resonance: d[7] / 3, envDepth: d[20] / 63, env: { attack: d[11] / 63, decay: d[12] / 63, sustain: d[19] / 127, release: 0 } },
      amp: { level: d[0] / 127, env: { attack: d[15] / 63, decay: d[16] / 63, sustain: 0, release: 0 } },
      velocity: { on: d[14] > 0 || d[9] > 0, depths: { amp: d[14] / 63, cutoff: d[9] / 63 } }, extra: extra('pc', d),
    };
  }
  function pcFromCommon(c, base) {
    const r = emptyReport(), same = own(c, 'pc', 30, r);
    if (same) return same;
    const d = start('pc', base, 30), set = (n, v, max) => { if (Number.isFinite(v)) d[n] = clamp(v, 0, max); }, o = (c.osc || []).find((x) => x && x.on !== false), f = c.filter, e = c.amp?.env;
    if (c.name) putName(d, PCV, [...String(c.name)].filter((x) => x >= ' ' && x <= '~').join(''));
    if (o) { set(4, 60 + (typeof o.coarse === 'number' ? o.coarse : 0), 127); set(5, 128 + (Number(o.fine) || 0) * 128 / 50, 255); }
    r.approximated.push('Wave left as it is: the unit has numbers for them, no names');
    if (f) { d[21] = f.type === 'hpf' ? 1 : 0; set(6, (f.cutoff ?? 1) * 255, 255); set(7, (f.resonance ?? 0) * 3, 3); set(20, Math.max(0, f.envDepth ?? 0) * 63, 63); if (f.env) { set(11, (f.env.attack ?? 0) * 63, 63); set(12, (f.env.decay ?? 0) * 63, 63); set(19, (f.env.sustain ?? 0) * 127, 127); } r.mapped.push('Filter'); }
    if (typeof c.amp?.level === 'number') set(0, c.amp.level * 127, 127);
    if (e) { set(15, (e.attack ?? 0) * 63, 63); set(16, (e.decay ?? 0.5) * 63, 63); r.mapped.push('Attack and decay'); if (e.sustain) r.dropped.push('Sustain and release (a drum sound has none)'); }
    if (c.velocity) { set(14, c.velocity.on === false ? 0 : Math.abs(c.velocity.depths?.amp ?? 0) * 63, 63); set(9, c.velocity.on === false ? 0 : Math.abs(c.velocity.depths?.cutoff ?? 0) * 63, 63); r.mapped.push('Velocity'); }
    if ((c.osc || []).length > 1) r.dropped.push('Further oscillators: a drum sound has one');
    return { data: d, report: tidy(r) };
  }
  function kitToCommon(d) {
    const notes = []; for (let n = 0; n < 128; n++) if (d[n] !== MUTED) notes.push({ note: n, wave: `rom:K11 ${PC_NAMES[d[n]]}`, coarse: 0, fine: 0, level: 1, pan: 0 });
    return { model: COMMON_MODEL, kind: 'rhythm', name: '', level: 1, notes, extra: extra('kit', d) };
  }
  function kitFromCommon(c, base) {
    const r = emptyReport(), same = own(c, 'kit', 128, r);
    if (same) return same;
    const d = Uint8Array.from(base?.length === 128 ? base : STANDARD_KIT); let n = 0, out = 0;
    for (const x of c.notes || []) { if (!(x?.note >= 0 && x.note < 128)) continue; if (STANDARD_KIT[x.note] === MUTED) out++; else { d[x.note] = STANDARD_KIT[x.note]; n++; } }
    if (n) r.approximated.push(`${n} key(s): the drum sounds of the factory kit DR1 on the same keys`);
    if (out) r.dropped.push(`${out} key(s) where the factory kit has no drum sound`);
    if (c.name) r.dropped.push('The name (the kits have fixed ones)');
    return { data: d, report: tidy(r) };
  }

  // ---------------------------------------------------------------- sections and performances
  function partsOf(d, count) {
    return Array.from({ length: count }, (_, s) => { const v = (n) => d[s * SEC + n]; return { on: v(3) !== 0, rhythm: v(0) > 127, channel: v(1) & 15, program: v(0) & 127, low: v(12), high: v(13), level: v(2) / 127, pan: v(4) === 128 ? 0 : half(v(4), 64, 64), transpose: v(5) - 24, fine: Math.round((v(6) - 128) * 50 / 128) }; });
  }
  function putParts(c, d, count, r) {
    const parts = (c.parts || []).filter((p) => p && p.on !== false);
    if (parts.length > count) r.dropped.push(`${parts.length - count} part(s) beyond the ${count} sections`);
    if (!parts.length) return;
    for (let s = 0; s < count; s++) {
      const p = parts[s], at = s * SEC; d[at + 3] = p ? 1 : 0; if (!p) continue;
      if (Number.isInteger(p.channel) && p.channel >= 0 && p.channel < 32) d[at + 1] = p.channel;
      if (p.rhythm) d[at] = 128; else if (d[at] > 127) d[at] = 0;
      d[at + 12] = clamp(p.low ?? 0, 0, 127); d[at + 13] = clamp(p.high ?? 127, 0, 127);
      if (typeof p.level === 'number') d[at + 2] = clamp(p.level * 127, 0, 127);
      if (typeof p.pan === 'number') d[at + 4] = clamp(64 + p.pan * 64, 0, 127);
      if (typeof p.transpose === 'number') d[at + 5] = clamp(p.transpose + 24, 0, 48);
      if (typeof p.fine === 'number') d[at + 6] = clamp(128 + p.fine * 128 / 50, 0, 255);
    }
    r.mapped.push('Sections: channel, zone, level, pan, transpose, tune'); r.approximated.push('Sounds left to choose (another instrument\'s program numbers do not apply)');
  }
  const perfToCommon = (d) => ({ model: COMMON_MODEL, kind: 'performance', name: nameAt(d, 4 * SEC), keyMode: 'multi', parts: partsOf(d, 4), extra: extra('perf', d) });
  function perfFromCommon(c, base) {
    const r = emptyReport(), same = own(c, 'perf', 84, r);
    if (same) return same;
    const d = start('perf', base, 84);
    if (c.name) putName(d, 4 * SEC, [...String(c.name)].filter((x) => x >= ' ' && x <= '~').join(''));
    putParts(c, d, 4, r); return { data: d, report: tidy(r) };
  }
  const sectionsToCommon = (d) => ({ model: COMMON_MODEL, kind: 'performance', name: '', keyMode: 'multi', parts: partsOf(d, 32), extra: extra('sections', d) });
  function sectionsFromCommon(c, base) {
    const r = emptyReport(), same = own(c, 'sections', 32 * SEC, r);
    if (same) return same;
    const d = start('sections', base, 32 * SEC);
    putParts(c, d, 32, r); if (c.name) r.dropped.push('The name (the sections have none)');
    return { data: d, report: tidy(r) };
  }
  return { singleToCommon, singleFromCommon, pcToCommon, pcFromCommon, kitToCommon, kitFromCommon, perfToCommon, perfFromCommon, sectionsToCommon, sectionsFromCommon };
}
