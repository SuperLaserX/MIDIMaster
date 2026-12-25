// Favorites of the VR-700 in the shared sound model (core/mainlib/common.js). docs/devices/roland-vr700.md
// The drawbars of the upper part are nine sine partials; an ensemble part that is on is a sampled tone by its name.
import { COMMON_MODEL, emptyReport, unit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, nearestName, effectKind, hashBytes } from './translate-helpers.js';

const FAMILY = 'roland-vr700', num = Number.isFinite;
const SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36];
const INS = { eq: 1, enhancer: 7, wah: 8, phaser: 11, ring: 15, tremolo: 17, pan: 18, slicer: 20, rotary: 21, chorus: 23, flanger: 24, overdrive: 35, distortion: 36, compressor: 40, limiter: 41, delay: 43, lofi: 57, pitch: 61, reverb: 64 };
/** A plain wave from another synthesizer as the tone nearest to it. */
const PLAIN = { saw: 'Saw Lead', supersaw: 'SuperSawSlow', square: 'Square Lead', pulse: 'Square Lead', triangle: 'Sine Lead', noise: 'Burst Noise' };

export function vr700Translator({ built, defaults, safe, ORGAN, COMMON, BARS, ENSEMBLE, REV, TONES, TONE_AT, FX_NAMES, FX, fxFirst, REVERB }) {
  const names = TONES.map((t) => t[2]), o = (n) => ORGAN.offset + n, b = (n) => BARS.offset + n;
  const typeOf = (d, e) => d[e.offset + FX.type] * 16 + d[e.offset + FX.type + 1];
  const toneOf = (d, e) => TONE_AT.get(d[e.offset + 3] * 16384 + d[e.offset + 4] * 128 + d[e.offset + 5]);

  function toCommon(d) {
    const organ = !!d[o(0)], level = unit(d[COMMON.offset + 9]);
    const bars = organ ? SEMIS.map((s, i) => ({ on: d[b(i)] > 0, wave: 'sine', coarse: s, fine: d[o(5)] - 64, level: d[b(i)] / 8 })) : [];
    const parts = ENSEMBLE.filter((e) => d[e.offset]), tones = parts.map((e) => ({ on: true, wave: `rom:${toneOf(d, e)?.[2] ?? 'Tone'}`, coarse: 12 * (d[e.offset + 2] - 64), fine: d[e.offset + 9] - 64, level }));
    const [one] = parts, type = one && d[one.offset + 24] ? typeOf(d, one) : 0, vib = d[o(17)], reverb = organ ? d[o(4)] : one ? d[one.offset + 21] : 0;
    return {
      model: COMMON_MODEL, kind: 'patch', name: organ ? 'Organ' : one ? toneOf(d, one)?.[2] ?? 'Tone' : 'VR-700', osc: [...bars, ...tones],
      voice: { mode: one && !organ ? ['mono', 'poly', 'legato'][d[one.offset + 10]] : 'poly', ...(one ? { bendUp: d[one.offset + 11], bendDown: d[one.offset + 11], portamento: { on: !!d[one.offset + 12], time: unit(d[one.offset + 13] * 16 + d[one.offset + 14]) } } : {}) },
      amp: { level: organ ? unit(d[o(3)]) : level },
      ...(organ ? { tone: { bass: (d[o(42)] - 64) / 5, treble: (d[o(44)] - 64) / 5 } } : {}),
      effects: {
        ...(organ && vib ? { modulation: { type: vib === 1 ? 'vibrato' : 'chorus', rate: 0.5, level: (d[o(17 + vib)] + 1) / 3 } } : type ? { modulation: { type: FX_NAMES[type], level: 1 } } : {}),
        ...(organ && d[o(21)] ? { distortion: { type: 'overdrive', level: unit(d[o(21)]) } } : {}),
        ...(organ && d[o(22)] ? { rotary: { type: 'rotary', level: 1, rate: d[b(24)] >= 64 ? 1 : 0.2 } } : {}),
        ...(reverb && d[REV.offset] ? { reverb: { type: REVERB[d[REV.offset]], level: unit(reverb) * unit(d[REV.offset + 1]) } } : {}),
      },
      extra: { family: FAMILY, model: FAMILY, match: hashBytes(d), favorite: toBase64(d) },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport();
    if (c?.extra?.family === FAMILY && c.extra.favorite) {
      const d = fromBase64(c.extra.favorite);
      if (d.length === built.size) { r.mapped.push('the whole favorite (the same instrument)'); return { data: safe(d), report: tidy(r), choices: [] }; }
    }
    const d = base?.length === built.size ? safe(base) : defaults(built), put = (at, v, max = 127) => { if (num(v)) d[at] = clamp(v, 0, max); };
    const all = (c?.osc ?? []).filter((x) => x && x.on !== false && (x.level ?? 1) > 0), sampled = (x) => /^(rom|sample):/.test(x.wave ?? '');
    const organTone = (x) => sampled(x) && /organ|drawb|b-?3|tonewheel/i.test(x.wave) && nearest(x) < 0;
    const sines = all.filter((x) => x.wave === 'sine'), bars = Array(9).fill(0), isOrgan = sines.length > 1 || all.some(organTone);
    if (isOrgan) {
      let far = sines.length < 2;
      for (const x of sines) {
        const semi = num(x.coarse) ? x.coarse : 0, [off, n] = SEMIS.map((s, i) => [Math.abs(s - semi), i]).sort((p, q) => p[0] - q[0])[0];
        if (off) far = true;
        bars[n] = Math.max(bars[n], clamp(8 * Math.min(1, x.level ?? 1), 0, 8));
      }
      if (sines.length < 2) bars.fill(8, 0, 3);
      bars.forEach((v, i) => { d[b(i)] = v; });
      (far ? r.approximated : r.mapped).push(far ? 'Oscillators > drawbars (sine tones at fixed pitches)' : 'Drawbars');
    }
    d.set([isOrgan ? 1 : 0, 0, 0], o(0));
    const rest = isOrgan ? all.filter((x) => x.wave !== 'sine' && !organTone(x)) : all, want = rest.length || isOrgan ? rest : [{ wave: 'saw' }];
    ENSEMBLE.forEach((e, i) => {
      const x = want[i];
      d[e.offset] = x ? 1 : 0;
      if (!x) return;
      let n = sampled(x) ? nearest(x) : -1;
      const text = x.wave?.replace(/^\w+:/, '') ?? 'saw', exact = n >= 0 && names[n].toLowerCase() === text.toLowerCase();
      if (n < 0) n = names.indexOf(PLAIN[x.wave] ?? 'Saw Lead');
      const v = TONES[n][0];
      d.set([v >> 14, (v >> 7) & 127, v & 127], e.offset + 3);
      (exact ? r.mapped : r.approximated).push(exact ? `Tone ${names[n]}` : `${text} > tone ${names[n]}`);
      const semi = (num(x.coarse) ? x.coarse : 0) + 12 * (c?.voice?.octave ?? 0), oct = clamp(semi / 12, -2, 2);
      d[e.offset + 2] = 64 + oct;
      if (oct * 12 !== semi) r.approximated.push('Tuning > octaves');
      if (num(x.fine)) d[e.offset + 9] = 64 + clamp(x.fine, -50, 50);
      if (c?.voice?.mode) d[e.offset + 10] = { mono: 0, unison: 0, legato: 2 }[c.voice.mode] ?? 1;
      if (num(c?.voice?.bendUp)) put(e.offset + 11, c.voice.bendUp, 24);
      if (c?.voice?.portamento) { d[e.offset + 12] = c.voice.portamento.on ? 1 : 0; if (num(c.voice.portamento.time)) { const t = clamp(127 * c.voice.portamento.time, 0, 127); d.set([t >> 4, t & 15], e.offset + 13); } }
      setType(e, 0);
    });
    if (want.length > 2) r.dropped.push(`${want.length - 2} oscillator(s) beyond the two ensemble parts`);
    if (num(c?.amp?.level)) { put(isOrgan ? o(3) : COMMON.offset + 9, 127 * c.amp.level); r.mapped.push('Level'); }
    if (isOrgan && (num(c?.tone?.bass) || num(c?.tone?.treble))) { d[o(42)] = 64 + clamp(5 * (c.tone.bass || 0), -5, 5); d[o(44)] = 64 + clamp(5 * (c.tone.treble || 0), -5, 5); r.mapped.push('Bass and treble'); }
    effects(isOrgan, want.length > 0);
    if (c?.filter) r.dropped.push('Filter');
    if (c?.amp?.env && ((c.amp.env.attack ?? 0) > 0.05 || (c.amp.env.sustain ?? 1) < 0.95)) r.dropped.push('Envelopes');
    if (c?.lfo?.length) r.dropped.push('LFOs');
    return { data: safe(d), report: tidy(r), choices: [] };

    function nearest(x) { return nearestName(String(x.wave).replace(/^\w+:/, ''), names); }
    function setType(e, t) { d.set([t >> 4, t & 15, ...fxFirst(t)], e.offset + FX.type); d[e.offset + 24] = t ? 1 : 0; }
    function effects(organ, ensemble) {
      d[o(17)] = 0; d[o(21)] = 0; d[o(22)] = 0; d[o(4)] = 0; for (const e of ENSEMBLE) d[e.offset + 21] = 0;
      let used = false;
      for (const [k, e] of Object.entries(c?.effects ?? {})) {
        if (!e || (e.level ?? 0) <= 0) continue;
        const t = String(e.type || k), level = Math.min(1, e.level), exact = FX_NAMES.findIndex((s) => s.toLowerCase() === t.toLowerCase());
        const kind = /^(reverb|delay|rotary)$/.test(k) ? k : /vibr/i.test(t) ? 'vibrato' : effectKind(t) || effectKind(k);
        if (k === 'reverb' || (kind === 'reverb' && exact < 0)) {
          d[REV.offset] = /room/i.test(t) ? 2 : /spring/i.test(t) ? 9 : /church|cathed/i.test(t) ? 6 : 3;
          put(REV.offset + 1, 127 * level); if (organ) d[o(4)] = 127; if (ensemble) for (const x of ENSEMBLE) d[x.offset + 21] = 127;
          r.mapped.push('Reverb');
        } else if (organ && (kind === 'rotary' || /leslie/i.test(t))) { d[o(22)] = 1; d[b(24)] = num(e.rate) && e.rate > 0.5 ? 127 : 0; r.mapped.push('Rotary'); }
        else if (organ && (kind === 'overdrive' || kind === 'distortion')) { put(o(21), 127 * level); r.mapped.push('Overdrive'); }
        else if (organ && (kind === 'vibrato' || kind === 'chorus')) { const n = kind === 'vibrato' ? 1 : 2; d[o(17)] = n; d[o(17 + n)] = clamp(3 * level - 1, 0, 2); r.approximated.push('Vibrato and chorus > the three strengths of the unit'); }
        else if (ensemble && !used && (exact > 0 || INS[kind])) { const n = exact > 0 ? exact : INS[kind]; used = true; for (const x of ENSEMBLE) if (d[x.offset]) setType(x, n); (exact > 0 ? r.mapped : r.approximated).push(exact > 0 ? `Effect ${FX_NAMES[n]}` : `Effect ${t} > ${FX_NAMES[n]} (its settings at their first values)`); }
        else r.dropped.push(`Effect ${t}`);
      }
    }
  }
  return { toCommon, fromCommon };
}
